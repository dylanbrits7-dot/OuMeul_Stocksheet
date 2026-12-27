/* Learns how the store orders. Pure functions, no screen and no database, so they can be tested with node.
   An order: { supplier, date: "YYYY-MM-DD", at: ms, source, lines: [{ name, q, unit }] }
   Orders copied from the paper order file (source "sheet") have a date but no real time. */
(function (root) {
  "use strict";
  const DAY = 864e5, WINDOW = 56, YEAR = 365;   // weekdays come from the last eight weeks, so old habits fade
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const num = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const addDays = (s, n) => new Date((num(s) + n) * DAY).toISOString().slice(0, 10);
  const weekday = s => new Date(num(s) * DAY).getUTCDay();
  const key = s => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
  // "Avocados" and "avocado" are the same item.
  const itemKey = s => key(s).split(" ").map(w => w.replace(/ies$/, "y").replace(/oes$/, "o").replace(/([^s])s$/, "$1")).join(" ");
  const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

  // Orders to one supplier on one day count as a single order day.
  function bySupplier(orders, today, back) {
    const out = new Map(), from = addDays(today, -back);
    orders.filter(o => o.supplier && o.date && o.date >= from && o.date <= today).forEach(o => {
      const k = key(o.supplier);
      if (!out.has(k)) out.set(k, { key: k, name: o.supplier.trim(), days: new Map() });
      const days = out.get(k).days;
      if (!days.has(o.date)) days.set(o.date, { date: o.date, times: [], items: new Map() });
      const day = days.get(o.date);
      if (o.at && o.source !== "sheet") { const t = new Date(o.at); day.times.push(t.getHours() * 60 + t.getMinutes()); }
      (o.lines || []).forEach(l => {
        const i = itemKey(l.name) + "|" + key(l.unit);
        if (!key(l.name)) return;
        const had = day.items.get(i);
        if (had) { if (l.q != null) had.q = (had.q || 0) + l.q; }
        else day.items.set(i, { name: l.name.trim(), unit: l.unit || "", q: l.q == null ? null : l.q });
      });
    });
    return [...out.values()];
  }

  function usualItems(days) {
    const pool = days.slice(-4), seen = new Map();
    pool.forEach(d => d.items.forEach((it, i) => { if (!seen.has(i)) seen.set(i, { ...it, all: [], n: 0 }); const s = seen.get(i); s.n++; if (it.q != null) s.all.push(it.q); }));
    return [...seen.values()].filter(s => s.n >= Math.min(2, pool.length) && s.n * 2 >= pool.length).map(s => {
      const whole = s.all.every(Number.isInteger), m = median(s.all);
      return { name: s.name, unit: s.unit, q: m == null ? null : whole ? Math.ceil(m) : m < 1 ? Math.ceil(m * 10 - 1e-9) / 10 : Math.ceil(m * 2) / 2 };
    });
  }

  // How each supplier is usually ordered. sure: seen at least twice on that weekday, and at least half the time.
  function learn(orders, today) {
    const past = orders.filter(o => o.date && o.date < today);
    if (!past.length) return [];
    const recent = addDays(today, -WINDOW);
    return bySupplier(orders, today, YEAR).map(s => {
      const byDate = [...s.days.values()].sort((a, b) => a.date < b.date ? -1 : 1), all = byDate.filter(d => d.date >= recent), before = all.filter(d => d.date < today);
      // Suppliers ordered from only now and then (gas, wood, packaging) need a longer look back to see the gap between orders.
      const spread = before.length < 4 ? byDate.filter(d => d.date < today).slice(-6) : before;
      const plan = {};
      // Count chances from this supplier's own first order, because history may reach back further for others.
      const start = before.length ? before[0].date : today;
      for (let w = 0; w < 7; w++) {
        let chances = 0;
        for (let d = start; d < today; d = addDays(d, 1)) if (weekday(d) === w) chances++;
        const hits = before.filter(d => weekday(d.date) === w);
        if (!hits.length) continue;
        const sure = hits.length >= 2 && hits.length * 2 >= chances;
        if (!sure && !(hits.length === 1 && chances === 1)) continue;
        plan[w] = { weekday: w, hits: hits.length, chances, sure, time: median(hits.flatMap(d => d.times)), items: usualItems(hits) };
      }
      const gaps = spread.slice(1).map((d, i) => num(d.date) - num(spread[i].date));
      const sureDay = Object.values(plan).some(p => p.sure);
      const every = !sureDay && gaps.length >= 2 ? Math.max(1, Math.round(median(gaps))) : null;
      return { key: s.key, name: s.name, plan, every, count: byDate.length, last: byDate.length ? byDate[byDate.length - 1].date : null, usual: usualItems(spread), ordered: s.days.has(today) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  // What to order today, what was usually ordered in the last three days but wasn't, and what is already done.
  // fixed: suppliers with set order days, as { name, days: [0-6] }. On those days they stay on the list until an order is logged, and on other days they are never suggested.
  function today(orders, date, fixed) {
    const due = [], missed = [], done = [], known = learn(orders, date), every = new Set((fixed || []).map(f => key(f.name)));
    (fixed || []).filter(f => f.days.includes(weekday(date))).forEach(({ name }) => {
      const s = known.find(x => x.key === key(name));
      if (!s?.ordered) due.push({ supplier: name, sure: true, why: "daily", last: s?.last || null, time: null, items: s && num(date) - num(s.last) <= WINDOW ? s.usual : [] });
    });
    known.forEach(s => {
      if (s.ordered) { done.push(s); return; }
      if (every.has(s.key)) return;
      const p = s.plan[weekday(date)];
      if (p) { due.push({ supplier: s.name, sure: p.sure, why: "weekday", hits: p.hits, chances: p.chances, time: p.time, items: p.items }); return; }
      if (s.every && s.last && num(date) - num(s.last) >= s.every && num(date) - num(s.last) < s.every * 3) { due.push({ supplier: s.name, sure: s.count > 3, why: "gap", every: s.every, last: s.last, time: null, items: s.usual }); return; }
      for (let n = 1; n <= 3; n++) {
        const d = addDays(date, -n), q = s.plan[weekday(d)];
        if (s.last >= d) break;
        if (q && q.sure) { missed.push({ supplier: s.name, day: d, items: q.items, time: null, sure: true, why: "missed" }); break; }
      }
    });
    const t = x => x.why === "daily" ? -1 : x.time == null ? 1440 : x.time;
    due.sort((a, b) => b.sure - a.sure || t(a) - t(b) || a.supplier.localeCompare(b.supplier));
    return { due, missed, done };
  }

  // Turns a pasted WhatsApp order into lines. People check the result before it is saved.
  const UNITS = "kg|g|l|lt|ltr|ml|boxes|box|bags|bag|packs|pack|pkts|pkt|trays|tray|crates|crate|cases|case|tins|tin|bottles|bottle|dozen|doz|loaves|loaf|bunches|bunch|punnets|punnet|each|ea|pcs|rolls|roll|tubs|tub";
  const N = "(\\d+(?:[.,]\\d+)?)";
  const tidyUnit = u => { u = (u || "").toLowerCase(); return { lt: "L", ltr: "L", l: "L", doz: "dozen", ea: "", each: "", pcs: "", boxes: "box", loaves: "loaf", bunches: "bunch" }[u] ?? u.replace(/([^s])s$/, "$1"); };
  function parse(text) {
    const out = [];
    String(text || "").split(/\r?\n/).forEach(raw => {
      let s = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/^\s*\[[^\]]*\d:\d\d[^\]]*\]\s*[^:]{1,40}:\s*/, "").replace(/^\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d\d[^-]*-\s*[^:]{1,40}:\s*/, "").replace(/^\s*[-*•·]+\s*/, "").trim();
      if (!s || /^(hi|hey|hello|hallo|good|goeie|more|morning|can i|can we|thanks|thank you|thank u|thx|dankie|please|pls|regards|order( for)?|bestelling|ou meul|<media)\b.{0,40}$/i.test(s) && !/\d/.test(s)) return;
      const n = x => Number(x.replace(",", "."));
      const add = (name, q, unit) => { name = name.replace(/^[\s:x×*–-]+|[\s:,;.–-]+$/g, ""); unit = tidyUnit(unit);
        if (unit === "g" && q != null) { q = q / 1000; unit = "kg"; } else if (!unit && q > 0 && q < 1) unit = "kg";   // "mint 200g" and "mint 0.200" are both 0.2 kg
        if (name) out.push({ name, q, unit }); };
      let m;
      if ((m = s.match(new RegExp("^(.*?\\D)\\s*[x×*]\\s*" + N + "\\s*(" + UNITS + ")?\\.?$", "i")))) return add(m[1], n(m[2]), m[3]);
      if ((m = s.match(new RegExp("^" + N + "\\s*(?:[x×*]\\s*)?(?:(" + UNITS + ")\\b\\.?\\s*(?:of\\s+)?)?(\\D.*)$", "i")))) return add(m[3], n(m[1]), m[2]);
      if ((m = s.match(new RegExp("^(.*?[^\\d.,])[\\s:=–-]+" + N + "\\s*(" + UNITS + ")?\\.?$", "i")))) return add(m[1], n(m[2]), m[3]);
      add(s, null, "");
    });
    return out;
  }
  const lineText = l => [l.q == null ? "" : l.q + (l.unit ? " " + l.unit : ""), l.name].filter(Boolean).join(l.unit || l.q == null ? " " : " x ");

  const api = { ymd, addDays, weekday, key, itemKey, learn, today, parse, lineText };
  if (typeof module !== "undefined") module.exports = api; else root.OM_ORDERS = api;
})(typeof window === "undefined" ? globalThis : window);
