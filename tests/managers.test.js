/* The managers' dashboard, with made-up orders and no live connection. Run: node tests/managers.test.js */
const E = require("../ou-meul-managers/js/engine.js"), http = require("http"), fs = require("fs"), path = require("path"), { chromium } = require("playwright");
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failed++; };
const same = (a, b, what) => { const x = JSON.stringify(a), y = JSON.stringify(b); check(x === y, what + (x === y ? "" : "\n     got  " + x + "\n     want " + y)); };

// 2026-12-28 is a Monday.
const o = (supplier, date, lines) => ({ supplier, date, at: new Date(date + "T09:00").getTime(), lines: lines.map(([name, q]) => ({ name, q, unit: "" })) });
const log = [o("Bakery", "2026-12-14", [["Bread", 10], ["Pie", 1]]), o("Bakery", "2026-12-21", [["Bread", 14], ["Pie", 1]]), o("bakery ", "2026-12-21", [["Buns", 6]]), o("Dairy", "2026-12-18", [["Milk", 5]]), o("Dairy", "2026-12-25", [["Milk", 7]])];
let r = E.today(log, "2026-12-28");
same(r.due.map(d => [d.supplier, d.sure, d.time, d.items.map(i => [i.name, i.q])]), [["Bakery", true, 540, [["Bread", 12], ["Pie", 1]]]], "Monday supplier is due with its usual amounts");
same(r.missed, [], "a supplier ordered last Friday is not missed");
same(E.today([...log, o("Bakery", "2026-12-28", [["Bread", 1]])], "2026-12-28").done.map(d => d.name), ["Bakery"], "ordered today moves to done");
same(E.today(log, "2026-12-29").missed.map(m => [m.supplier, m.day]), [["Bakery", "2026-12-28"]], "Monday's forgotten order shows on Tuesday");
same(E.today(log.slice(0, 1), "2026-12-21").due.map(d => d.sure), [false], "seen once is only a guess");
same(E.today([o("X", "2026-12-07", [["A", 1]]), o("Y", "2026-12-08", [["A", 1]])], "2026-12-21").due, [], "seen once in two weeks is not suggested");
same(E.today(["01", "11", "21"].map(d => o("Gas", "2026-12-" + d, [["Gas", 2]])), "2026-12-31").due.map(d => [d.why, d.every]), [["gap", 10]], "a supplier without fixed days goes by the usual gap");
const paper = ["2026-09-01", "2026-10-13", "2026-11-24"].map(d => ({ ...o("Wood", d, [["Bags", 30]]), source: "sheet" }));
same(E.today(paper, "2027-01-05").due.map(d => [d.why, d.every, d.time, d.items.map(i => i.q)]), [["gap", 42, null, [30]]], "a rarely used supplier is learned from the paper order file, without a made-up time");
same(E.today(paper, "2026-12-28").due, [], "a rarely used supplier is not suggested too early");
const milk = [o("Milk Co", "2026-12-27", [["Milk", 2]])];
same(E.today(milk, "2026-12-28", ["Milk Co", "New Co"].map(name => ({ name, days: [0, 1] }))).due.map(d => [d.supplier, d.why, d.items.length]), [["Milk Co", "daily", 1], ["New Co", "daily", 0]], "a supplier with set days is on the list on those days");
same(E.today([0, 7].map(n => o("Milk Co", E.addDays("2026-12-15", n), [["Milk", 2]])), "2026-12-29", [{ name: "Milk Co", days: [1] }]), { due: [], missed: [], done: [] }, "and never suggested on other days");
same(E.today([...milk, o("Milk Co", "2026-12-28", [["Milk", 1]])], "2026-12-28", [{ name: "Milk Co", days: [1] }]).due, [], "and leaves it once today's order is logged");
same(E.today([], "2026-12-28"), { due: [], missed: [], done: [] }, "no orders, no suggestions");
const P = t => E.parse(t).map(l => [l.q, l.unit, l.name]);
same(P("Good morning\n30 x croissant\n2 ciabatta\ntomatoes 5kg\n- Milk 2L x 40\n3 boxes avo\nLemons - 1,5 kg\nThanks"), [[30, "", "croissant"], [2, "", "ciabatta"], [5, "kg", "tomatoes"], [40, "", "Milk 2L"], [3, "box", "avo"], [1.5, "kg", "Lemons"]], "reads a pasted WhatsApp order");
same(P("Can I please order\nBaby spinach 200g\nmint x0.300\nAvocados x 3boxes\nPotatoes 40 kg"), [[0.2, "kg", "Baby spinach"], [0.3, "kg", "mint"], [3, "box", "Avocados"], [40, "kg", "Potatoes"]], "reads grams, bare fractions and joined units");
same(E.today([o("V", "2026-12-14", [["Avocado", 2]]), o("V", "2026-12-21", [["Avocados", 4]]), o("Old", "2026-10-30", [["A", 1]])], "2026-12-28").due.map(d => [d.sure, d.items.map(i => i.q)]), [[true, [3]]], "plurals match, and another supplier's older history changes nothing");
same(E.today([14, 21].map((d, i) => ({ ...o("V", "2026-12-" + d, []), lines: [{ name: "Mint", unit: "kg", q: 0.2 + i / 10 }] })), "2026-12-28").due[0].items[0].q, 0.3, "small amounts stay small");
same(P("[27/12/2026, 08:14] Dylan: 6 Milk 2L\n12/27/26, 8:15 AM - Dylan: rocket"), [[6, "", "Milk 2L"], [null, "", "rocket"]], "drops WhatsApp's own date and name");

const root = path.join(__dirname, ".."), types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
// Each file's address carries a stamp of its content, so a normal refresh always gets the new version. Run with STAMP=1 to update the stamps.
const page0 = path.join(root, "ou-meul-managers/index.html"), html = fs.readFileSync(page0, "utf8");
const stamped = html.replace(/(href|src)="((?:css|js)\/[^"?]+|firebase-config\.js)(?:\?v=\w+)?"/g, (m, k, f) => `${k}="${f}?v=${require("crypto").createHash("sha1").update(fs.readFileSync(path.join(root, "ou-meul-managers", f))).digest("hex").slice(0, 8)}"`);
if (process.env.STAMP) fs.writeFileSync(page0, stamped);
check(process.env.STAMP || html === stamped, "the page asks for the latest files (if not, run with STAMP=1)");
const server = http.createServer((q, s) => { const f = path.join(root, q.url.split("?")[0].replace(/\/$/, "/index.html")); if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": types[path.extname(f)] || "text/plain" }); s.end(fs.readFileSync(f)); });
server.listen(0, async () => {
  const browser = await chromium.launch(), url = "http://127.0.0.1:" + server.address().port + "/ou-meul-managers/";
  const sample = fs.readFileSync(path.join(root, "ou-meul-managers/js/sample.js"), "utf8");
  const shots = process.env.SHOTS;
  for (const [name, width, height, write] of [["phone", 390, 844, true], ["computer", 1280, 800, true], ["viewer", 360, 800, false]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 }), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route(u => u.hostname !== "127.0.0.1", x => x.abort());
    await page.addInitScript(sample + `;window.OM_TEST_BACKEND=()=>{const b=window.B=OM_SAMPLE();b.user.canWrite=b.user.roster=${write};return b}`);
    await page.goto(url);
    await page.click("nav [data-tab=hub]"); check(await page.locator("#view a").count() === (write ? 2 : 1) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("nav [data-tab=hub]").getBoundingClientRect().right <= innerWidth), name + ": the hub section is on the screen");
    if (shots) await page.screenshot({ path: shots + "/" + name + "-hub.png" });
    await page.click("#view a >> nth=0"); check(/\/ou-meul-roster\/$/.test(page.url()) && await page.title() === "Ou Meul", name + ": it opens the staff hub");
    await page.goBack(); check(page.url().endsWith("#hub") && await page.isVisible("#view a"), name + ": Back returns to the dashboard"); await page.click("nav [data-tab=today]"); errors.length = 0;
    const text = () => page.innerText("#view"), wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    check(/Order today/.test(await text()) && /Sample Bakery/.test(await text()), name + ": today lists the usual orders");
    check(/Fridge 2/.test(await text()), name + ": the last handover is on the first screen");
    check(await wide(), name + ": today fits the screen");
    if (shots) await page.screenshot({ path: shots + "/" + name + "-today.png", fullPage: true });
    if (write) {
      await page.locator("article:not(.late) [data-act=log]").first().click();
      check(await page.inputValue(".line:nth-child(5) [data-k=name]") === "Extra item 2" && await page.inputValue(".line:nth-child(5) [data-k=q]") === "", name + ": the template lists items that aren't usually ordered");
      if (shots) await page.screenshot({ path: shots + "/" + name + "-order.png" });
      await page.click("#form [type=submit]");
      const href = decodeURIComponent(await page.getAttribute("#dOpen", "href"));
      check(/^https:\/\/wa\.me\/\?text=/.test(href) && /kg Tomatoes/.test(href) && !/Extra item/.test(href), name + ": the WhatsApp draft holds only marked items");
      check(await page.evaluate(() => Object.values(B.store.orderLog).every(o => o.source === "whatsapp")), name + ": writing a draft logs nothing yet");
      if (shots) await page.screenshot({ path: shots + "/" + name + "-draft.png" });
      await page.click("#form [type=submit]");
      check(await page.locator(".tick").count() === 1, name + ": a logged order moves to already ordered");
      await page.click("[data-act=read]"); check(/Read by You/.test(await text()), name + ": a handover can be marked as read");
      await page.click("nav [data-tab=orders]"); await page.click("[data-act=add]");
      await page.fill("#fSup", "<b>New</b> Butcher"); await page.click(".paste summary"); await page.fill("#fPaste", "5kg bacon\n2 x ham"); await page.click("[data-act=parse]");
      check(await page.locator(".line").count() === 2, name + ": pasted text fills in the items");
      check(await wide(), name + ": the order form fits the screen");
      await page.click("#justLog"); check((await text()).includes("<b>New</b> Butcher"), name + ": the new order is in the log, shown as plain text");
      await page.fill("#find", "bacon"); check(await page.locator("#orderRows details").count() === 1, name + ": search finds it");
      await page.click("#orderRows summary"); await page.click("[data-act=del]"); await page.click("[data-act=del]");
      check(await page.locator("#orderRows details").count() === 0, name + ": delete needs two taps");
      await page.click("nav [data-tab=suppliers]"); await page.click("[data-act=newsup]"); await page.fill("#sName", "Email Co"); await page.selectOption("#sVia", "email"); await page.fill("#sContact", "nope"); await page.click("#form [type=submit]");
      check(await page.isVisible("#formError"), name + ": a wrong email address is refused");
      await page.fill("#sContact", "a&b@example.com"); await page.fill("#sItems", "Flour | bag\nSalt\nflour"); await page.click("#form [type=submit]");
      await page.click("summary:has-text('Email Co')"); await page.click("details[open] [data-act=ordersup]");
      check(await page.locator(".line").count() === 2, name + ": a new template fills the order, without doubles");
      await page.fill(".line:first-child [data-k=q]", "3"); await page.click("#form [type=submit]");
      const mail = await page.getAttribute("#dOpen", "href"); check(mail.startsWith("mailto:a%26b@example.com?subject=") && decodeURIComponent(mail).includes("- 3 bag Flour"), name + ": email suppliers get an email draft");
      await page.click("[data-act=close]");
      await page.click("[data-act=newsup]"); await page.fill("#sName", "Phone Co"); await page.selectOption("#sVia", "phone"); await page.fill("#sContact", "021 000 0000"); await page.fill("#sInfo", "Order before 13:00."); for (const d of [0, 1, 2, 3, 4, 5, 6]) await page.check(`[name=sDay][value="${d}"]`); await page.fill("#sItems", Array.from({ length: 30 }, (_, i) => "Thing " + (i + 1)).join("\n")); await page.click("#form [type=submit]");
      await page.click("summary:has-text('Phone Co')"); await page.click("details[open]:has-text('Phone Co') [data-act=ordersup]");
      await page.fill(".line:nth-child(2) [data-k=q]", "4"); await page.fill("#fItem", "thing 30"); check(await page.locator(".line:visible").count() === 1, name + ": a long template can be searched");
      await page.fill(".line:visible [data-k=q]", "7"); await page.click("#write");
      const call = await page.inputValue("#dText"); check(await page.getAttribute("#dOpen", "href") === "tel:0210000000" && /4 x Thing 2\n- 7 x Thing 30/.test(call) && /Order before 13:00/.test(await page.innerText("#form")), name + ": phone suppliers get a list to read out, with their cut-off");
      await page.click("[data-act=close]");
      await page.click("nav [data-tab=today]"); await page.click("article:has-text('Phone Co') [data-act=log]"); await page.fill(".line:nth-child(1) [data-k=q]", "2");
      check(await page.locator("#form [type=submit]").first().innerText() === "I've phoned it in, log it" && await wide(), name + ": a phone order is logged in one step");
      if (shots) await page.screenshot({ path: shots + "/" + name + "-phone.png" });
      await page.locator("#form [type=submit]").first().click(); check(await page.locator(".tick:has-text('Phone Co')").count() === 1 && await page.locator("article:has-text('Phone Co')").count() === 0, name + ": then it is done for today");
      await page.click("nav [data-tab=suppliers]"); await page.click("[data-act=newsup]"); await page.fill("#sName", "Site Co"); await page.selectOption("#sVia", "site"); await page.fill("#sContact", "orders.example.com"); for (const d of [0, 1, 2, 3, 4, 5, 6]) await page.check(`[name=sDay][value="${d}"]`); await page.click("#form [type=submit]");
      check(await page.isVisible("#formError"), name + ": a website link needs https"); await page.fill("#sContact", "https://orders.example.com/"); await page.click("#form [type=submit]");
      await page.click("summary:has-text('Site Co')"); await page.click("details[open]:has-text('Site Co') [data-act=ordersup]");
      check(!await page.isVisible("#write") && await page.innerText("#justLog") === "I've ordered, log it", name + ": website suppliers get no message to send");
      await page.fill(".line [data-k=q]", "3"); await page.fill(".line [data-k=name]", "Old item"); await page.fill("#fDate", E.addDays(E.ymd(new Date()), -1)); await page.click("#justLog");
      await page.click("nav [data-tab=today]"); check(await page.getAttribute("article:has-text('Site Co') a", "href") === "https://orders.example.com/" && await wide(), name + ": website suppliers get a reminder with their link");
      check(!/Old item/.test(await page.innerText("article:has-text('Site Co')")), name + ": and no amounts, since the order is made there");
      if (shots) await page.locator("article:has-text('Site Co')").screenshot({ path: shots + "/" + name + "-site.png" });
      await page.click("article:has-text('Site Co') [data-act=ticked]"); await page.waitForSelector(".tick:has-text('Site Co')"); check(await page.locator("article:has-text('Site Co')").count() === 0, name + ": one tap ticks it off");
      await page.click("nav [data-tab=suppliers]"); await page.click("[data-act=load]"); await page.fill("#lText", "{}"); await page.click("#form [type=submit]");
      check(await page.isVisible("#formError"), name + ": a file without orders is refused");
      const d0 = E.ymd(new Date()), file = JSON.stringify({ suppliers: [{ name: "phone co", via: "email", template: [] }, { name: "Loaded Co", via: "email", contact: "x@example.com", daily: true, template: [{ name: "Thing", unit: "kg" }] }], orders: [{ id: "l1", supplier: "Loaded Co", date: "2026-01-05", at: 1767600000000, source: "sheet", lines: [{ name: "Thing", q: 2, unit: "kg" }] }, { id: "l2", supplier: "Phone Co", date: d0, at: Date.now(), lines: [] }, { id: "../x", supplier: "Bad", date: d0, at: 1, lines: [] }] });
      await page.fill("#lText", file); await page.click("#form [type=submit]"); await page.waitForSelector("#toast:has-text('Added 1 supplier and 1 order.')");
      await page.click("[data-act=load]"); await page.fill("#lText", file); await page.click("#form [type=submit]"); await page.waitForSelector("#toast:has-text('Added 0 suppliers and 0 orders.')");
      check(await page.evaluate(() => B.store.orderLog.l1.source === "sheet" && !B.store.orderLog.l2 && Object.values(B.store.orderSheets).find(s => s.name === "Phone Co").via === "phone"), name + ": loading adds only what is new and changes nothing");
      await page.click("nav [data-tab=handover]"); await page.click("[data-act=note]"); await page.click("#form [type=submit]");
      check(await page.isVisible("#formError"), name + ": an empty handover is refused");
      await page.fill("#n_low", "Milk"); await page.click("#form [type=submit]"); check(await page.locator(".hand").count() === 2, name + ": a handover is saved");
    } else check(await page.locator("[data-act=log],[data-act=arrived],[data-act=read]").count() === 0, "view-only people get no save buttons");
    await page.click("nav [data-tab=week]"); check(await page.locator(".dot.sure").count() > 3 && await wide(), name + ": the usual week shows and fits");
    if (shots) await page.screenshot({ path: shots + "/" + name + "-week.png", fullPage: true });
    same(errors, [], name + ": no script errors");
    await page.close();
  }
  // An older browser drops colours it doesn't know, and then the forms are see-through.
  for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({ colorScheme, viewport: { width: 1280, height: 800 } });
    await page.route(u => u.hostname !== "127.0.0.1", x => x.abort());
    await page.route("**/app.css*", async x => { const r = await x.fetch(); x.fulfill({ response: r, body: (await r.text()).replace(/light-dark\(|color-mix\(|oklch\(/g, "unknown(") }); });
    await page.addInitScript(sample + ";window.OM_TEST_BACKEND=()=>OM_SAMPLE()");
    await page.goto(url + "#orders"); await page.click("[data-act=add]");
    same(await page.evaluate(() => ["#dialog", "#dialog input", "#write"].map(q => getComputedStyle(document.querySelector(q)).backgroundColor)), ["rgb(18, 25, 22)", "rgb(18, 25, 22)", "rgb(95, 191, 159)"], "device set to " + colorScheme + ": the order form is solid and dark in an older browser");
    if (shots) await page.screenshot({ path: shots + "/old-" + colorScheme + ".png" });
    await page.close();
  }
  // The suppliers can arrive after everything else, on any page.
  for (const tab of ["today", "hub", "handover", "orders", "suppliers", "week"]) {
    const page = await browser.newPage();
    await page.route(u => u.hostname !== "127.0.0.1", x => x.abort());
    await page.addInitScript(sample + `;window.OM_TEST_BACKEND=()=>{const b=OM_SAMPLE(),c=b.db.collection;b.db.collection=n=>n==="orderSheets"?{onSnapshot:f=>setTimeout(()=>c(n).onSnapshot(f),100)}:c(n);return b}`);
    await page.goto(url + "#" + tab); await page.waitForTimeout(300);
    check(!/Loading/.test(await page.innerText("#view")), tab + ": opens when the suppliers load last");
    await page.close();
  }
  await browser.close(); server.close();
  console.log(failed ? "\n" + failed + " check(s) failed" : "\nAll checks passed"); process.exit(failed ? 1 : 0);
});
