/* The staff hub in ou-meul-roster/, with made-up names and no live connection. Run: node tests/hub.test.js */
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failed++; };

const server = http.createServer((q, r) => {
  const f = path.join(root, q.url.split("?")[0].replace(/\/$/, "/index.html"));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": types[path.extname(f)] || "text/plain" }); r.end(fs.readFileSync(f));
});

// Runs in the page before the app: a small stand-in for Firebase.
function mock({ tabs, owner, seating }) {
  const names = "Thandi Pieter Amara Lebo Chantal Sipho Marelize Johan Ayanda Ruan Naledi Bianca".split(" ");
  const writes = window.WRITES = [], store = {
    "settings/main": {},
    "settings/roster": { waiters: names.map(name => ({ name, canHost: true })), pay: { rate: 20, hours: 8, sundayX: 1.5 } }
  }, watchers = new Set();
  window.firebase = { firestore: { FieldValue: { serverTimestamp: () => "now", delete: () => null } } };
  const roster = (week, bar) => {
    const list = bar ? ["Barend", "Bongi"] : names, need = {}, dates = [...Array(7)].map((_, i) => OM_ROSTER.addDays(week, i));
    dates.forEach(d => { need[d] = bar ? { open: 1, mid: 0, close: 1, host: 0 } : { open: 3, mid: 0, close: 3, host: 0 }; });
    const cells = {};
    dates.forEach((d, n) => ["open", "close"].forEach((slot, s) => { for (let i = 0; i < need[d][slot]; i++) cells[OM_ROSTER_ENGINE.cellKey(d, slot, i)] = list[(n + s * 3 + i) % list.length]; }));
    return { [bar ? "barWeek" : "week"]: week, need, cells, pins: {}, avail: {}, requestsOpen: true };
  };
  const read = p => store[p] || (/^rosters\/(bar-)?\d{4}/.test(p) ? roster(p.slice(-10), p.includes("bar-")) : undefined);
  const meta = { fromCache: false, hasPendingWrites: false };
  const doc = p => ({
    id: p.split("/").pop(), path: p, firestore: db,
    get: async () => ({ id: p.split("/").pop(), ref: doc(p), exists: !!read(p), data: () => read(p), metadata: meta }),
    onSnapshot(a, b) { const cb = typeof a === "function" ? a : b; let on = true; doc(p).get().then(s => on && cb(s)); return () => { on = false; }; },
    set: async v => { writes.push([p, v]); store[p] = v; watchers.forEach(w => w()); },
    update: async v => { writes.push([p, v]); store[p] = { ...store[p], ...v }; watchers.forEach(w => w()); }
  });
  const query = (p, tests = []) => ({
    firestore: db, doc: id => doc(p + "/" + id), orderBy: () => query(p, tests), limit: () => query(p, tests),
    where: (f, op, v) => query(p, [...tests, d => op === "==" ? d[f] === v : op === ">=" ? d[f] >= v : true]),
    async get() {
      const docs = await Promise.all(Object.keys(store).filter(k => k.startsWith(p + "/") && tests.every(t => t(store[k]))).map(k => doc(k).get()));
      return { docs, size: docs.length, empty: !docs.length, metadata: meta, docChanges: () => [], forEach: f => docs.forEach(f) };
    },
    onSnapshot(a, b) { const cb = typeof a === "function" ? a : b, run = () => query(p, tests).get().then(s => watchers.has(run) && cb(s)); watchers.add(run); run(); return () => watchers.delete(run); }
  });
  const db = { collection: p => query(p), doc, runTransaction: async f => f({ get: r => r.get(), set: (r, v) => r.set(v), update: (r, v) => r.update(v) }) };
  window.OM_TEST_BACKEND = () => ({
    db, user: { id: "u1", name: "Thandi", tabs, isOwner: owner, canWrite: owner, rosterSeating: seating, rosterSummary: false, profiles: async () => ({}) },
    signOut() {}, downloads: { save() {} }
  });
}

server.listen(0, async () => {
  const browser = await chromium.launch(), url = "http://127.0.0.1:" + server.address().port + "/ou-meul-roster/";
  async function open(user, query = "", width = 390) {
    const page = await (await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: "block" })).newPage();
    page.errors = []; page.on("pageerror", e => page.errors.push(e.message));
    await page.route(u => u.hostname !== "127.0.0.1", r => r.abort());
    await page.addInitScript(mock, user);
    await page.goto(url + query); await page.waitForTimeout(800);
    return page;
  }
  const themed = p => p.evaluate(() => document.documentElement.classList.contains("rthemed") && !document.getElementById("rTheme").hidden);
  const shifts = p => p.locator("#sharedRosterDays td.rc").allInnerTexts();
  const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  let p = await open({ tabs: ["roster"], owner: false, seating: false });
  check((await shifts(p)).includes("Pieter"), "a waiter sees the roster");
  check(await themed(p) && await fits(p), "with the month's background and no sideways scroll");
  await p.click("#sharedRosterDays [data-request-date]");
  await p.locator('#requestForm [name="kind"]').first().evaluate(e => { if (e.type === "radio") e.checked = true; else e.value = e.options[e.options.length - 1].value; });
  await p.fill('#requestForm [name="reason"]', "Made-up reason");
  await p.click('#requestForm [type="submit"]'); await p.waitForTimeout(300);
  check(await p.evaluate(() => WRITES.length === 1 && WRITES[0][0].startsWith("rosterShiftRequests/u1_") && WRITES[0][1].status === "pending"), "a shift request is sent, and nothing else is saved");
  check(/My requests/.test(await p.innerText("#myShiftRequests")), "and is listed under My requests");
  await p.selectOption("#sharedDepartment", "bar"); await p.waitForTimeout(300);
  check((await shifts(p)).includes("Bongi") && await themed(p), "the bar roster opens, with the background");
  await p.emulateMedia({ media: "print" });
  check(await p.isHidden("#rTheme"), "the background is not printed");
  check(!p.errors.length, "no page errors " + p.errors.join("; "));

  p = await open({ tabs: ["roster"], owner: false, seating: false }, "?rosterWeek=2026-11-30");
  check(await p.inputValue("#sharedWeekPicker") === "2026-11-30" && (await shifts(p)).length > 0, "a ?rosterWeek= link opens that week");

  p = await open({ tabs: ["roster"], owner: false, seating: false }, "../hub/?rosterWeek=2026-11-30");
  check(new URL(p.url()).pathname === "/ou-meul-roster/" && await p.inputValue("#sharedWeekPicker") === "2026-11-30", "the earlier hub/ address forwards and keeps the week");

  p = await open({ tabs: ["roster", "seating"], owner: false, seating: true });
  check((await shifts(p)).length > 0 && await themed(p), "staff with the seating map see the roster with the background");
  await p.evaluate(() => { document.getElementById("view-shared-roster").hidden = true; }); await p.waitForTimeout(50);
  check(!await themed(p), "the background goes when the roster is not on screen");

  p = await open({ tabs: ["count", "variance", "order", "waste", "daily", "staff", "roster", "sheets", "invoices", "items", "payroll", "seating"], owner: true, seating: false }, "", 1300);
  for (const tab of await p.locator(".tabs [data-tab]:visible").evaluateAll(x => x.map(b => b.dataset.tab))) {
    await p.click(`.tabs [data-tab="${tab}"]`); await p.waitForTimeout(120);
    check(await p.isVisible("#view-" + tab) && !await themed(p), "owner tab opens, plain background: " + tab);
  }
  check(await p.inputValue("#payrollNormal") === "20" && await p.inputValue("#payrollSunday") === "30" && await p.inputValue("#payrollVacation") === "40", "payroll rates start from the saved pay settings");
  check(!p.errors.length, "no page errors for the owner " + p.errors.join("; "));

  p = await open({ tabs: ["roster"], owner: false, seating: false });
  await p.evaluate(() => { document.getElementById("appRoot").hidden = true; document.getElementById("authScreen").hidden = false; });
  await p.fill("#liPass", "made-up-password"); await p.click('[data-show="liPass"]');
  check(await p.getAttribute("#liPass", "type") === "text" && await p.inputValue("#liPass") === "made-up-password" && await fits(p), "Show reveals the typed password");
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('[data-show="liPass"]');
  check(await p.getAttribute("#liPass", "type") === "password", "Hide covers it again");

  await browser.close(); server.close();
  console.log(failed ? failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
});
