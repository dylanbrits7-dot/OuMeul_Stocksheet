/* The managers' dashboard: what to order today, the shift handover, the order log and the learned week.
   Records: orderLog/{id} (orders), handovers/{id} (notes between shifts) and orderSheets/{id} (suppliers and their
   templates, shared with the staff hub's Order tab, so only this page's own fields are written). */
window.OM_MANAGERS = function (backend) {
  "use strict";
  const { db, user, signOut } = backend;
  const E = window.OM_ORDERS, $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MON = [1, 2, 3, 4, 5, 6, 0];
  const now = () => new Date(), today = () => E.ymd(now());
  const nice = d => { const [y, m, n] = d.split("-").map(Number); return new Date(y, m - 1, n).toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" }); };
  const near = d => d === today() ? "Today" : d === E.addDays(today(), -1) ? "Yesterday" : d === E.addDays(today(), 1) ? "Tomorrow" : nice(d);
  const soon = d => near(d).replace(/^(Today|Yesterday|Tomorrow)$/, x => x.toLowerCase());
  const clock = ms => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const mins = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(Math.round(m % 60)).padStart(2, "0");
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let orders = [], notes = [], suppliers = [], ready = { orders: false, notes: false, suppliers: false }, tab = location.hash.slice(1), search = "", suggestions = [];
  if (!["today", "hub", "handover", "orders", "suppliers", "week"].includes(tab)) tab = "today";

  let toastTimer;
  function toast(t) { $("#toast").textContent = t; $("#toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("#toast").hidden = true; }, 4000); }
  // Offline, a write only finishes once the server has it, so say so instead of waiting in silence.
  async function save(work, done) {
    const slow = setTimeout(() => toast("Still saving. Keep this page open until you're back online."), 4000);
    try { await work; toast(done); return true; }
    catch (e) { toast(e.code === "permission-denied" ? "You don't have access to save this. Ask the owner." : "Couldn't save. Check your internet and try again."); return false; }
    finally { clearTimeout(slow); }
  }
  const list = lines => lines.length ? `<ul class="lines">${lines.map(l => `<li><b>${l.q == null ? "?" : esc(l.q)}</b><span>${esc(l.unit)}</span>${esc(l.name)}</li>`).join("")}</ul>` : `<p class="muted">No items recorded yet.</p>`;
  // The first version only knew "daily".
  const fixedDays = o => Array.isArray(o.days) ? MON.filter(d => o.days.includes(d)) : o.daily ? MON : [];
  const orderDays = days => days.length === 7 ? "Ordered every day" : days.length === 6 ? "Ordered every day except " + DAYS[MON.find(d => !days.includes(d))] : "Ordered every " + days.map(d => DAYS[d]).join(", ").replace(/, (?=\w+$)/, " and ");
  const VIA = { whatsapp: "WhatsApp", email: "Email", phone: "Phone", site: "Their own website" };
  // Suppliers with their own ordering website only need a reminder and a tick, not a message.
  const isSite = name => findSupplier(name)?.via === "site";
  const siteLink = name => { const c = findSupplier(name)?.contact || ""; return /^https?:\/\//.test(c) ? `<a class="btn" href="${esc(c)}" target="_blank" rel="noopener">Open their website</a>` : ""; };
  const w = html => user.canWrite ? html : "";

  const info = name => { const t = findSupplier(name)?.info; return t ? `<p class="info">${esc(t)}</p>` : ""; };

  /* ---- screens ---- */
  function viewToday() {
    const t = E.today(orders, today(), suppliers.filter(s => s.days.length)), note = notes[0], first = orders.length ? orders.reduce((a, o) => o.date < a ? o.date : a, today()) : null;
    const coming = orders.filter(o => o.deliver && !o.arrived && o.deliver <= today()).sort((a, b) => a.deliver < b.deliver ? -1 : 1);
    suggestions = [...t.missed, ...t.due];
    const seen = first ? Math.round((new Date(today()) - new Date(first)) / 864e5) : 0;
    const card = (s, i) => {
      const phone = findSupplier(s.supplier)?.via === "phone", site = isSite(s.supplier);
      const why = s.why === "daily" ? `${orderDays(findSupplier(s.supplier).days)}${s.last ? ", last logged " + soon(s.last) : ", nothing logged yet"}`
        : s.why === "missed" ? `Usually ordered on ${DAYS[E.weekday(s.day)]}, but nothing was logged`
        : s.why === "gap" ? `Usually every ${s.every} days, last ordered ${soon(s.last)}`
          : s.sure ? `Ordered on ${s.hits} of the last ${s.chances} ${DAYS[E.weekday(today())]}s` : "Seen once so far, so please check";
      return `<article class="card ${s.why === "missed" ? "late" : ""}"><header><h3>${esc(s.supplier)}</h3>${s.time != null ? `<span class="time">usually by ${mins(s.time)}</span>` : ""}</header>
        <p class="muted">${esc(why)}</p>${info(s.supplier)}${s.items.length && !site ? list(s.items) : `<p>${site ? "Order on their own website, then tick it off here." : s.why === "daily" ? "Fill in what you order today." : "The items differ each time. Pick them from the template."}</p>`}
        <footer>${site ? w(`<button class="btn primary" data-act="ticked" data-name="${esc(s.supplier)}">I've ordered</button>`) + siteLink(s.supplier) : w(`<button class="btn primary" data-act="log" data-i="${i}">${phone ? "Log this phone order" : "Write this order"}</button>`)}</footer></article>`;
    };
    return `${seen < 14 ? `<p class="note">${first ? `Learning since ${esc(nice(first))}: ${seen} of 14 days. ` : "Nothing logged yet. "}Suggestions get better as every order is logged.</p>` : ""}
      ${note ? `<section class="hand"><h2>From ${esc(note.byName)}, ${esc(note.shift.toLowerCase())} shift</h2><p class="muted">${esc(near(note.date))} at ${clock(note.at)}</p>${noteBody(note)}${readLine(note)}</section>` : ""}
      ${t.missed.length ? `<h2>May have been missed</h2><div class="cards">${t.missed.map(card).join("")}</div>` : ""}
      <h2>Order today</h2>${t.due.length ? `<div class="cards">${t.due.map((s, i) => card(s, i + t.missed.length)).join("")}</div>`
        : `<p class="empty">${orders.length ? "No usual orders are left for today." : "Log orders for a week or two and this fills in by itself."}</p>`}
      ${t.done.length ? `<h2>Already ordered today</h2><p>${t.done.map(s => `<span class="tick">${esc(s.name)}</span>`).join(" ")}</p>` : ""}
      ${coming.length ? `<h2>Deliveries to check in</h2><div class="rows">${coming.map(o => `<div class="r"><div><b>${esc(o.supplier)}</b><p class="muted">Due ${esc(soon(o.deliver))} · ${o.lines.length} item${o.lines.length === 1 ? "" : "s"}</p></div>${w(`<button class="btn" data-act="arrived" data-id="${esc(o.id)}">It arrived</button>`)}</div>`).join("")}</div>` : ""}`;
  }
  const FIELDS = [["low", "Running low"], ["coming", "Deliveries expected"], ["issues", "Problems"], ["todo", "Next shift must do"]];
  const noteBody = n => `<dl>${FIELDS.filter(([k]) => n[k]).map(([k, l]) => `<div><dt>${l}</dt><dd>${esc(n[k])}</dd></div>`).join("")}</dl>`;
  const readLine = n => {
    const r = n.readBy || {}, names = Object.values(r);
    return `<p class="read">${names.length ? "Read by " + esc(names.join(", ")) : "Not read yet"}${user.canWrite && !r[user.id] && n.by !== user.id ? ` <button class="btn" data-act="read" data-id="${esc(n.id)}">I've read this</button>` : ""}</p>`;
  };
  const viewHandover = () => `${w(`<button class="btn primary" data-act="note">Write a handover</button>`)}
    ${notes.length ? notes.map(n => `<section class="hand"><h2>${esc(near(n.date))}, ${esc(n.shift.toLowerCase())} shift</h2><p class="muted">${esc(n.byName)} at ${clock(n.at)}</p>${noteBody(n)}${readLine(n)}</section>`).join("") : `<p class="empty">No handovers yet. Write one at the end of your shift.</p>`}`;
  function orderRows() {
    const q = E.key(search), hit = orders.filter(o => !q || E.key(o.supplier + " " + o.lines.map(l => l.name).join(" ")).includes(q));
    return hit.length ? hit.slice(0, 200).map(o => `<details class="r"><summary><b>${esc(o.supplier)}</b><span class="muted">${esc(near(o.date))} ${o.source === "sheet" ? "· from the paper order file" : clock(o.at) + " · " + esc(o.byName || "Someone") + (o.source === "whatsapp" ? " · from WhatsApp" : "")}</span></summary>
      ${list(o.lines)}${o.note ? `<p>${esc(o.note)}</p>` : ""}${o.deliver ? `<p class="muted">Delivery ${esc(soon(o.deliver))}${o.arrived ? ", arrived" : ""}</p>` : ""}
      ${w(`<footer><button class="btn" data-act="edit" data-id="${esc(o.id)}">Change</button><button class="btn danger" data-act="del" data-id="${esc(o.id)}">Delete</button></footer>`)}</details>`).join("")
      : `<p class="empty">${orders.length ? "No orders match." : "No orders logged yet."}</p>`;
  }
  const viewSuppliers = () => `<div class="bar">${w(`<button class="btn primary" data-act="newsup">Add a supplier</button><button class="btn" data-act="load">Load a file</button>`)}</div><div class="rows">${suppliers.map(s => `<details class="r"><summary><b>${esc(s.name)}</b><span class="muted">${VIA[s.via] || "WhatsApp"} · ${s.items.length ? s.items.length + " item" + (s.items.length === 1 ? "" : "s") : "no template yet"}</span></summary>
      ${s.contact ? `<p>${esc(s.contact)}</p>` : ""}${info(s.name)}${s.via === "site" ? siteLink(s.name) : ""}${s.items.length ? `<ul class="lines cols">${s.items.map(l => `<li>${esc(l.name)} <span>${esc(l.unit)}</span></li>`).join("")}</ul>` : ""}
      ${s.photo ? `<img src="${s.photo}" alt="Order sheet photo for ${esc(s.name)}">` : ""}${w(`<footer><button class="btn primary" data-act="ordersup" data-id="${esc(s.id)}">${s.via === "site" ? "Log an order" : s.via === "phone" ? "Log a phone order" : "Write an order"}</button><button class="btn" data-act="editsup" data-id="${esc(s.id)}">Change template</button></footer>`)}</details>`).join("") || `<p class="empty">No suppliers yet. Add one with its order template.</p>`}</div>`;
  const viewOrders = () => `<div class="bar">${w(`<button class="btn primary" data-act="add">Write an order</button>`)}<input id="find" type="search" placeholder="Find a supplier or item" aria-label="Find a supplier or item" value="${esc(search)}"></div><div class="rows" id="orderRows">${orderRows()}</div>`;
  function viewWeek() {
    const s = E.learn(orders, today());
    if (!s.length) return `<p class="empty">The usual week shows here once orders are logged.</p>`;
    return `<p class="muted">What the dashboard has learned from your orders. A filled day is a regular order. An outlined day has been seen once.</p>
      <div class="scroll"><table class="week"><thead><tr><th>Supplier</th>${MON.map(d => `<th${d === now().getDay() ? ' class="now"' : ""}>${DAYS[d].slice(0, 3)}</th>`).join("")}</tr></thead><tbody>${s.map(x => `<tr><th>${esc(x.name)}${x.every ? `<small>about every ${x.every} days</small>` : ""}</th>${MON.map(d => { const p = x.plan[d]; return `<td>${p ? `<span class="dot ${p.sure ? "sure" : ""}" title="${p.hits} of ${p.chances}">${p.time != null ? mins(p.time) : "yes"}</span>` : ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>
      ${s.map(x => `<details class="r"><summary><b>${esc(x.name)}</b><span class="muted">${x.count} order day${x.count === 1 ? "" : "s"} logged</span></summary>${MON.filter(d => x.plan[d]).map(d => `<h3>${DAYS[d]}</h3>${list(x.plan[d].items)}`).join("") || list(x.usual)}</details>`).join("")}`;
  }
  // The staff hub is on the same site with the same accounts, so it opens signed in. It opens in this tab, and Back returns here.
  const HUB = "../ou-meul-roster/";
  const viewHub = () => `<p>Rosters and every other hub section you have access to. You stay signed in, and Back on your phone or browser brings you back here.</p>
    <footer><a class="btn primary" href="${HUB}">Open the hub</a>${user.roster ? `<a class="btn" href="${HUB}#roster">Open the roster</a>` : ""}</footer>`;
  function draw() {
    document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
    $("#title").textContent = { today: now().toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" }), handover: "Shift handover", hub: "Ou Meul hub", orders: "Orders", suppliers: "Suppliers", week: "Our usual week" }[tab];
    if (tab === "hub") { $("#view").innerHTML = viewHub(); return; }
    if (!ready.orders || !ready.notes || !ready.suppliers) { $("#view").innerHTML = `<p class="empty">Loading…</p>`; return; }
    // Keep the cursor in the search box when another manager's change redraws the list.
    if (tab === "orders" && $("#orderRows")) { const open = [...document.querySelectorAll("#orderRows details[open] [data-id]")].map(b => b.dataset.id); $("#orderRows").innerHTML = orderRows(); document.querySelectorAll("#orderRows details").forEach(d => { if (open.includes(d.querySelector("[data-id]")?.dataset.id)) d.open = true; }); return; }
    $("#view").innerHTML = { today: viewToday, handover: viewHandover, orders: viewOrders, suppliers: viewSuppliers, week: viewWeek }[tab]();
  }

  /* ---- forms ---- */
  const dlg = $("#dialog");
  let submit = null, lines = [];
  function openForm(title, body, onSubmit, buttons) {
    $("#form").innerHTML = `<h2>${title}</h2>${body}<p id="formError" class="error" hidden></p><footer>${buttons || `<button class="btn primary" type="submit">Save</button>`}<button class="btn" type="button" data-act="close">Cancel</button></footer>`;
    $("#form").oninput = null;
    submit = onSubmit; dlg.showModal();
  }
  const formError = t => { $("#formError").textContent = t; $("#formError").hidden = false; };
  const drawLines = () => { $("#lines").innerHTML = lines.map((l, i) => `<div class="line"><input data-l="${i}" data-k="q" inputmode="decimal" aria-label="Amount" placeholder="Qty" value="${esc(l.q ?? "")}"><input data-l="${i}" data-k="unit" aria-label="Unit" placeholder="Unit" value="${esc(l.unit)}"><input data-l="${i}" data-k="name" aria-label="Item" placeholder="Item" value="${esc(l.name)}"><button class="btn x" type="button" data-act="rm" data-i="${i}" aria-label="Remove ${esc(l.name || "item")}">×</button></div>`).join(""); findItem(); };
  // Long templates get a search box. Hidden rows keep their amounts.
  const findItem = () => { const f = $("#fItem"), q = E.key(f.value); f.hidden = lines.length < 20; document.querySelectorAll("#lines .line").forEach((d, i) => { d.hidden = !f.hidden && !!q && !!lines[i].name && !E.key(lines[i].name).includes(q); }); };
  const findSupplier = name => suppliers.find(x => E.key(x.name) === E.key(name));
  // Every template item gets a row. Rows left without an amount are not ordered.
  function withTemplate(name, mine) {
    const t = findSupplier(name)?.items || [], used = new Set();
    const rows = t.map(l => { const i = mine.findIndex((m, n) => !used.has(n) && E.itemKey(m.name) === E.itemKey(l.name)); if (i < 0) return { q: null, unit: l.unit, name: l.name, tpl: true }; used.add(i); return { ...mine[i], unit: mine[i].unit || l.unit, tpl: true }; });
    return [...rows, ...mine.filter((m, n) => !used.has(n) && m.name.trim())];
  }
  function message(rec) {
    const s = findSupplier(rec.supplier), when = rec.deliver ? `\nDelivery: ${nice(rec.deliver)}` : "";
    return `Good day,\n\nOrder for Ou Meul Pinelands${s?.account ? " (account " + s.account + ")" : ""}:\n${rec.lines.map(l => "- " + E.lineText(l)).join("\n")}\n${when}${rec.note ? "\n" + rec.note : ""}\n\nThank you,\n${user.name}`.replace(/\n{3,}/g, "\n\n");
  }
  async function logOrder(rec, old, source) {
    dlg.close();
    if (old) await save(db.doc("orderLog/" + old).update(rec), "Order changed.");
    else await save(db.doc("orderLog/" + id()).set({ ...rec, arrived: false, by: user.id, byName: user.name, source: source || "manual" }), "Order logged.");
  }
  function draftForm(rec) {
    const s = findSupplier(rec.supplier), email = s?.via === "email", call = s?.via === "phone", phone = String(s?.contact || "").replace(/\D/g, "").replace(/^0/, "27");
    $("#form").innerHTML = `<h2>${call ? "Phone" : email ? "Email to" : "WhatsApp to"} ${esc(rec.supplier)}</h2><p class="muted">${call ? "Call the supplier and read out this order." : "Check the message and send it yourself. Nothing is sent from here."}</p>${info(rec.supplier)}
      ${email ? `<label>Subject<input id="dSubject" value="Order for Ou Meul Pinelands, ${esc(nice(rec.date))}"></label>` : ""}<label>Message<textarea id="dText" rows="12">${esc(message(rec))}</textarea></label>
      <footer><a class="btn" id="dOpen" target="_blank" rel="noopener">${call ? "Call" + (s.contact ? " " + esc(s.contact) : "") : email ? "Open in email" : "Open in WhatsApp"}</a><button class="btn" type="button" data-act="copy">Copy message</button></footer>
      ${email && s.from ? `<p class="info">Send it from ${esc(s.from)}.</p>` : ""}${email && !s.contact ? `<p class="muted">No email address is saved for this supplier, so fill it in yourself.</p>` : !email && !call ? `<p class="muted">${phone ? "Opens the chat with " + esc(s.contact) + "." : "WhatsApp asks which chat or group to use."}</p>` : ""}
      <footer><button class="btn primary" type="submit">I've ${call ? "called" : "sent it"}, log the order</button><button class="btn" type="button" data-act="close">Cancel</button></footer>`;
    const link = () => { const t = encodeURIComponent($("#dText").value); $("#dOpen").href = call ? `tel:${String(s.contact || "").replace(/[^\d+]/g, "")}` : email ? `mailto:${encodeURIComponent(s.contact || "").replace(/%40/g, "@")}?subject=${encodeURIComponent($("#dSubject").value)}&body=${t.replace(/%0A/g, "%0D%0A")}` : `https://wa.me/${phone}?text=${t}`; };
    link(); $("#form").oninput = link; dlg.scrollTop = 0;
    submit = () => logOrder({ ...rec, at: Date.now() });
  }
  function orderForm(o, old) {
    lines = (o.lines || []).map(l => ({ ...l })); if (!old) lines = withTemplate(o.supplier || "", lines); if (!lines.length) lines.push({ q: null, unit: "", name: "" });
    const names = [...new Map([...orders.map(x => x.supplier), ...suppliers.map(x => x.name)].map(n => [E.key(n), n])).values()].sort(), at = o.at || Date.now();
    openForm(old ? "Change order" : "Write an order", `
      <label>Supplier<input id="fSup" list="sups" required autocomplete="off" value="${esc(o.supplier || "")}"></label><datalist id="sups">${names.map(n => `<option value="${esc(n)}">`).join("")}</datalist>
      <div><span class="lab">Items</span><p class="muted">Fill in an amount for everything you want. Items without an amount are left out.</p><input id="fItem" type="search" placeholder="Find an item" aria-label="Find an item" hidden><div id="lines"></div><button class="btn" type="button" data-act="more">Add an item</button></div>
      <details class="paste"><summary>Paste an order that was already sent</summary><textarea id="fPaste" rows="5" aria-label="Order text" placeholder="30 x croissant&#10;2 ciabatta&#10;tomatoes 5kg"></textarea><button class="btn" type="button" data-act="parse">Fill in the items</button></details>
      <div class="two"><label>Ordered on<input id="fDate" type="date" required max="${today()}" value="${esc(o.date || today())}"></label><label>At<input id="fTime" type="time" required value="${clock(at)}"></label></div>
      <label>Delivery expected (optional)<input id="fDel" type="date" value="${esc(o.deliver || "")}"></label>
      <label>Note to the supplier (optional)<input id="fNote" maxlength="300" value="${esc(o.note || "")}"></label>`, e => {
      const keep = lines.filter(l => l.name.trim() && !(l.tpl && (l.q == null || l.q === ""))).map(l => ({ name: l.name.trim(), unit: (l.unit || "").trim(), q: l.q === "" || l.q == null ? null : Number(String(l.q).replace(",", ".")) }));
      if (!$("#fSup").value.trim()) return formError("Fill in the supplier.");
      if (!keep.length && !isSite($("#fSup").value)) return formError("Fill in an amount for at least one item.");
      if (keep.some(l => l.q != null && !(l.q > 0))) return formError("Amounts must be numbers above 0.");
      if (!$("#fDate").value || !$("#fTime").value) return formError("Fill in the date and time.");
      const date = $("#fDate").value, sup = $("#fSup").value.trim().replace(/\s+/g, " "), supplier = names.find(n => E.key(n) === E.key(sup)) || sup;
      const rec = { supplier, name: supplier, date, at: new Date(date + "T" + $("#fTime").value).getTime(), lines: keep, deliver: $("#fDel").value, note: $("#fNote").value.trim() };
      return !old && e.submitter?.id === "write" && !isSite(supplier) ? draftForm(rec) : logOrder(rec, old, o.source);
    }, old ? "" : `<button class="btn primary" type="submit" id="write"></button><button class="btn" type="submit" id="justLog"></button>`);
    // A phone order is usually logged straight away, so that button comes first.
    const buttons = () => { if (old) return; const site = isSite($("#fSup").value), call = site || findSupplier($("#fSup").value)?.via === "phone", a = $("#write"), b = $("#justLog"); a.hidden = site; a.textContent = call ? "Show a list to read out" : "Write the message"; b.textContent = site ? "I've ordered, log it" : call ? "I've phoned it in, log it" : "Already sent, just log it"; a.classList.toggle("primary", !call); b.classList.toggle("primary", call); (call ? b : a).after(call ? a : b); };
    buttons(); drawLines();
    $("#fSup").onchange = e => { buttons(); if (!old) { lines = withTemplate(e.target.value, lines.filter(l => !l.tpl || l.q)); if (!lines.length) lines.push({ q: null, unit: "", name: "" }); drawLines(); } };
  }
  function supplierForm(s) {
    openForm(s ? "Change " + esc(s.name) : "Add a supplier", `
      ${s ? "" : `<label>Supplier name<input id="sName" maxlength="100"></label>`}
      <label>Orders go by<select id="sVia"><option value="whatsapp">WhatsApp</option><option value="email"${s?.via === "email" ? " selected" : ""}>Email</option><option value="phone"${s?.via === "phone" ? " selected" : ""}>Phone</option><option value="site"${s?.via === "site" ? " selected" : ""}>Their own website</option></select></label>
      <label>Phone number, email address or website link (leave empty for a WhatsApp group)<input id="sContact" maxlength="200" value="${esc(s?.contact || "")}"></label>
      <div><span class="lab">Always ordered on (leave empty if the days change)</span><div class="days">${MON.map(d => `<label class="check"><input name="sDay" value="${d}" type="checkbox"${s?.days.includes(d) ? " checked" : ""}> ${DAYS[d].slice(0, 3)}</label>`).join("")}</div></div>
      <label>For email orders: send from (optional)<input id="sFrom" maxlength="200" value="${esc(s?.from || "")}"></label>
      <label>Account number (optional)<input id="sAccount" maxlength="60" value="${esc(s?.account || "")}"></label>
      <label>Delivery days, cut-off time and other tips (optional)<input id="sInfo" maxlength="300" placeholder="Delivers Monday and Friday. Order before 13:00." value="${esc(s?.info || "")}"></label>
      <label>Order template: one item per line, with the unit after a |<textarea id="sItems" rows="12" placeholder="Tomatoes | kg&#10;Avocado | box&#10;Milk 2L">${esc((s?.items || []).map(l => l.name + (l.unit ? " | " + l.unit : "")).join("\n"))}</textarea></label>`, async () => {
      const name = s ? s.name : $("#sName").value.trim().replace(/\s+/g, " "), via = $("#sVia").value, contact = $("#sContact").value.trim();
      if (!name) return formError("Fill in the supplier name.");
      if (!s && findSupplier(name)) return formError("That supplier is already on the list.");
      if (contact && via === "email" && !/^\S+@\S+\.\S+$/.test(contact)) return formError("That email address doesn't look right.");
      if (contact && via === "site" && !/^https?:\/\/\S+$/.test(contact)) return formError("Start the website link with https://");
      if (contact && via !== "email" && via !== "site" && contact.replace(/\D/g, "").length < 9) return formError("That phone number looks too short.");
      const seen = new Set(), template = $("#sItems").value.split("\n").map(x => { const [n, u] = x.split("|"); return { name: n.trim(), unit: (u || "").trim() }; }).filter(l => l.name && !seen.has(E.key(l.name)) && seen.add(E.key(l.name)));
      dlg.close();
      await save(db.doc("orderSheets/" + (s ? s.id : "supplier-" + encodeURIComponent(E.key(name)))).set({ name, via, contact, account: $("#sAccount").value.trim(), info: $("#sInfo").value.trim(), from: $("#sFrom").value.trim(), days: [...document.querySelectorAll("[name=sDay]:checked")].map(x => Number(x.value)), template }, { merge: true }), "Supplier saved.");
    });
  }
  // Loads suppliers and past orders from a file. Loading twice is safe: nothing that is already here is changed.
  function loadForm() {
    openForm("Load suppliers and orders", `<p class="muted">Choose the file, or paste its text. Suppliers with a template and orders that are already here stay as they are.</p>
      <label>File<input id="lFile" type="file" accept=".json,application/json"></label><label>Or paste the text<textarea id="lText" rows="5"></textarea></label>`, async () => {
      let data;
      try { data = JSON.parse($("#lFile").files[0] ? await $("#lFile").files[0].text() : $("#lText").value); } catch (e) { return formError("That isn't a file this page can read."); }
      const str = (v, n) => String(v ?? "").slice(0, n), sups = Array.isArray(data?.suppliers) ? data.suppliers.filter(x => E.key(x?.name)) : [], logs = Array.isArray(data?.orders) ? data.orders.filter(x => /^[\w-]{1,120}$/.test(x?.id) && E.key(x.supplier) && /^\d{4}-\d\d-\d\d$/.test(x.date) && x.at > 0 && Array.isArray(x.lines)) : [];
      if (!sups.length && !logs.length) return formError("No suppliers or orders found in that file.");
      const addSups = sups.filter(x => !findSupplier(x.name)?.own), have = new Set(orders.map(o => o.id));
      // An order that a manager logged here on the same day is the same order, so it isn't added twice.
      const logged = new Set(orders.filter(o => o.source === "manual").map(o => E.key(o.supplier) + o.date)), addLogs = logs.filter(x => !have.has(x.id) && !logged.has(E.key(x.supplier) + x.date));
      dlg.close();
      const work = [
        ...addSups.map(x => db.doc("orderSheets/" + (findSupplier(x.name)?.id || "supplier-" + encodeURIComponent(E.key(x.name)))).set({ name: findSupplier(x.name)?.name || str(x.name, 100).trim(), via: VIA[x.via] ? x.via : "whatsapp", contact: str(x.contact, 200), account: str(x.account, 60), info: str(x.info, 300), from: str(x.from, 200), days: fixedDays(x), template: (x.template || []).map(l => ({ name: str(l.name, 120), unit: str(l.unit, 20) })) }, { merge: true })),
        ...addLogs.map(x => db.doc("orderLog/" + x.id).set({ supplier: str(x.supplier, 100), name: str(x.supplier, 100), date: x.date, at: x.at, by: "", byName: str(x.byName, 100), source: x.source === "sheet" ? "sheet" : "whatsapp", lines: x.lines.map(l => ({ name: str(l.name, 120), unit: str(l.unit, 20), q: typeof l.q === "number" ? l.q : null })), note: str(x.note, 300), deliver: str(x.deliver, 10), arrived: true }))];
      await save(Promise.all(work), `Added ${addSups.length} supplier${addSups.length === 1 ? "" : "s"} and ${addLogs.length} order${addLogs.length === 1 ? "" : "s"}.`);
    });
  }
  const noteForm = () => openForm("Handover to the next shift", `
      <label>Your shift<select id="nShift"><option>Opening</option><option${now().getHours() >= 13 ? " selected" : ""}>Closing</option></select></label>
      ${FIELDS.map(([k, l]) => `<label>${l}<textarea id="n_${k}" rows="2" maxlength="1000"></textarea></label>`).join("")}`, async () => {
    const n = Object.fromEntries(FIELDS.map(([k]) => [k, $("#n_" + k).value.trim()]));
    if (!Object.values(n).some(Boolean)) return formError("Fill in at least one part.");
    const rec = { ...n, shift: $("#nShift").value, at: Date.now(), date: today(), by: user.id, byName: user.name, readBy: {} };
    dlg.close();
    await save(db.doc("handovers/" + id()).set(rec), "Handover saved for the next manager.");
  });

  const acts = {
    log: b => { const s = suggestions[b.dataset.i]; orderForm({ supplier: s.supplier, lines: s.items }); },
    ticked: b => { b.disabled = true; logOrder({ supplier: b.dataset.name, name: b.dataset.name, date: today(), at: Date.now(), lines: [], deliver: "", note: "" }); },
    copy: async () => { try { await navigator.clipboard.writeText($("#dText").value); toast("Copied."); } catch (e) { $("#dText").select(); toast("Couldn't copy. The text is selected, so copy it yourself."); } },
    load: loadForm, newsup: () => supplierForm(), editsup: b => supplierForm(suppliers.find(x => x.id === b.dataset.id)),
    ordersup: b => orderForm({ supplier: suppliers.find(x => x.id === b.dataset.id).name }),
    arrived: b => save(db.doc("orderLog/" + b.dataset.id).update({ arrived: true }), "Delivery checked in."),
    read: b => { const n = notes.find(x => x.id === b.dataset.id); return save(db.doc("handovers/" + n.id).update({ readBy: { ...n.readBy, [user.id]: user.name } }), "Marked as read."); },
    note: noteForm, add: () => orderForm({}),
    edit: b => orderForm(orders.find(o => o.id === b.dataset.id), b.dataset.id),
    del: b => { if (b.dataset.sure) return save(db.doc("orderLog/" + b.dataset.id).delete(), "Order deleted."); b.dataset.sure = 1; b.textContent = "Tap again to delete"; },
    close: () => dlg.close(), more: () => { $("#fItem").value = ""; lines.push({ q: null, unit: "", name: "" }); drawLines(); },
    rm: b => { lines.splice(b.dataset.i, 1); drawLines(); },
    parse: () => { const p = E.parse($("#fPaste").value); if (!p.length) return formError("No items found in that text."); lines = [...lines.filter(l => l.name.trim()), ...p]; drawLines(); $("#fPaste").value = ""; $("#formError").hidden = true; }
  };
  document.addEventListener("click", e => {
    const t = e.target.closest("nav button"); if (t) { tab = t.dataset.tab; history.replaceState(null, "", "#" + tab); $("#view").innerHTML = ""; draw(); scrollTo(0, 0); return; }
    const b = e.target.closest("[data-act]"); if (b) acts[b.dataset.act](b);
  });
  $("#form").addEventListener("submit", e => { e.preventDefault(); submit(e); });
  $("#form").addEventListener("input", e => { const d = e.target.dataset; if (d.l) lines[d.l][d.k] = e.target.value; if (e.target.id === "fItem") findItem(); });
  $("#view").addEventListener("input", e => { if (e.target.id === "find") { search = e.target.value; $("#orderRows").innerHTML = orderRows(); } });
  $("#who").textContent = user.name;
  if (signOut) $("#out").onclick = signOut; else $("#out").hidden = true;

  const fail = what => e => { ready[what] = true; draw(); toast(e.code === "permission-denied" ? "The database hasn't been opened for " + (what === "notes" ? "handovers" : what) + " yet." : "Couldn't load " + what + ". Check your internet."); };
  db.collection("orderLog").orderBy("at", "desc").limit(1000).onSnapshot(s => {
    // Older hub records have no date or supplier field.
    orders = s.docs.map(d => { const o = d.data(); return { ...o, id: d.id, supplier: o.supplier || o.name || "", date: o.date || E.ymd(new Date(o.at)), lines: (o.lines || []).map(l => ({ name: l.name || "", unit: l.unit ?? l.size ?? "", q: l.q ?? null })) }; });
    ready.orders = true; draw();
  }, fail("orders"));
  db.collection("handovers").orderBy("at", "desc").limit(60).onSnapshot(s => { notes = s.docs.map(d => ({ ...d.data(), id: d.id })); ready.notes = true; draw(); }, fail("notes"));
  db.collection("orderSheets").onSnapshot(s => {
    const by = new Map();
    s.docs.forEach(d => {
      const o = d.data(), k = E.key(o.name); if (!k) return;
      // Sheets from the older hub keep their items in "lines", with the pack size.
      const items = (o.template || o.lines || []).map(l => ({ name: String(l.name || ""), unit: String(l.unit ?? l.size ?? "") })).filter(l => l.name);
      const it = { id: d.id, name: o.name.trim(), via: o.via || "whatsapp", contact: o.contact || "", account: o.account || "", info: o.info || "", from: o.from || "", days: fixedDays(o), own: !!o.template, items, photo: /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(o.supplierPhoto || "") ? o.supplierPhoto : "" };
      if (!by.has(k) || items.length > by.get(k).items.length) by.set(k, it);
    });
    suppliers = [...by.values()].sort((a, b) => a.name.localeCompare(b.name)); const first = !ready.suppliers; ready.suppliers = true; if (first || tab === "suppliers" || tab === "today") draw();
  }, fail("suppliers"));
  let day = today(); setInterval(() => { if (day !== today()) { day = today(); draw(); } }, 60000);
  draw();
};
