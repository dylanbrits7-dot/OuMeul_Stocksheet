/* Made-up orders for the preview and the tests. Not loaded by the live page. */
window.OM_SAMPLE = function () {
  const E = OM_ORDERS, store = { orderLog: {}, handovers: {}, orderSheets: {} }, subs = [], t = E.ymd(new Date());
  const at = (d, h, m) => { const [y, mo, n] = d.split("-").map(Number); return new Date(y, mo - 1, n, h, m || 0).getTime(); };
  const wd = E.weekday(t), day = n => (wd + n + 7) % 7;
  const plan = [
    ["Sample Bakery", [day(0), day(2), day(4), day(-1)], 14, 10, [["Croissant", 30], ["Ciabatta", 4], ["Sourdough", 15], ["Burger buns", 48]]],
    ["Sample Fresh Produce", [day(0), day(3), day(5)], 9, 30, [["Tomatoes", 10, "kg"], ["Avocado", 2, "box"], ["Rocket", 3, "kg"], ["Lemons", 5, "kg"]]],
    ["Sample Dairy", [day(-1), day(3)], 10, 0, [["Milk 2L", 40], ["Cream", 6, "L"], ["Butter", 5, "kg"]]],
    ["Sample Coffee Co", [day(1)], 11, 15, [["Coffee beans 3kg", 8], ["Oat milk", 3, "case"], ["Takeaway cups", 1, "case"]]]];
  let k = 0;
  for (let n = 14; n >= 1; n--) { const d = E.addDays(t, -n); plan.forEach(([supplier, days, h, m, items], s) => { if (!days.includes(E.weekday(d)) || (s === 2 && n === 1)) return; store.orderLog["s" + k++] = { supplier, name: supplier, date: d, at: at(d, h, m + n % 7), lines: items.map(([name, q, unit]) => ({ name, q: q + (q > 9 ? n % 3 : 0), unit: unit || "" })), by: "m" + k % 2, byName: k % 2 ? "Manager A" : "Manager B", source: "whatsapp", arrived: n > 1, deliver: E.addDays(d, 1), note: "" }; }); }
  plan.forEach(([name, , , , items], i) => { store.orderSheets["p" + i] = { name, via: i === 3 ? "email" : "whatsapp", contact: i === 3 ? "orders@example.com" : "", template: [...items.map(([n, , unit]) => ({ name: n, unit: unit || "" })), { name: "Extra item " + (i + 1), unit: "box" }] }; });
  store.handovers.h1 = { shift: "Closing", date: E.addDays(t, -1), at: at(E.addDays(t, -1), 17, 20), by: "m1", byName: "Manager A", low: "Oat milk, 2 left\nBurger buns", coming: "Bakery before 07:00", issues: "Fridge 2 is running warm. Technician called.", todo: "Check the bakery delivery against the order", readBy: {} };
  const fire = () => subs.forEach(f => f());
  const coll = (c, dir) => ({ orderBy: (f, d) => coll(c, d), limit: () => coll(c, dir), onSnapshot: cb => { const f = () => cb({ docs: Object.entries(store[c]).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).map(([id, d]) => ({ id, data: () => structuredClone(d) })) }); subs.push(f); f(); } });
  const db = { collection: coll, doc: p => { const [c, id] = p.split("/"); return { set: async (v, o) => { store[c][id] = o && o.merge ? { ...store[c][id], ...v } : v; fire(); }, update: async v => { Object.assign(store[c][id], v); fire(); }, delete: async () => { delete store[c][id]; fire(); } }; } };
  return { db, store, user: { id: "me", name: "You", canWrite: true } };
};
