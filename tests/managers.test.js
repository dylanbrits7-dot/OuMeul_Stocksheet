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
same(E.today([], "2026-12-28"), { due: [], missed: [], done: [] }, "no orders, no suggestions");
const P = t => E.parse(t).map(l => [l.q, l.unit, l.name]);
same(P("Good morning\n30 x croissant\n2 ciabatta\ntomatoes 5kg\n- Milk 2L x 40\n3 boxes avo\nLemons - 1,5 kg\nThanks"), [[30, "", "croissant"], [2, "", "ciabatta"], [5, "kg", "tomatoes"], [40, "", "Milk 2L"], [3, "box", "avo"], [1.5, "kg", "Lemons"]], "reads a pasted WhatsApp order");
same(P("Can I please order\nBaby spinach 200g\nmint x0.300\nAvocados x 3boxes\nPotatoes 40 kg"), [[0.2, "kg", "Baby spinach"], [0.3, "kg", "mint"], [3, "box", "Avocados"], [40, "kg", "Potatoes"]], "reads grams, bare fractions and joined units");
same(E.today([o("V", "2026-12-14", [["Avocado", 2]]), o("V", "2026-12-21", [["Avocados", 4]]), o("Old", "2026-10-30", [["A", 1]])], "2026-12-28").due.map(d => [d.sure, d.items.map(i => i.q)]), [[true, [3]]], "plurals match, and another supplier's older history changes nothing");
same(E.today([14, 21].map((d, i) => ({ ...o("V", "2026-12-" + d, []), lines: [{ name: "Mint", unit: "kg", q: 0.2 + i / 10 }] })), "2026-12-28").due[0].items[0].q, 0.3, "small amounts stay small");
same(P("[27/12/2026, 08:14] Dylan: 6 Milk 2L\n12/27/26, 8:15 AM - Dylan: rocket"), [[6, "", "Milk 2L"], [null, "", "rocket"]], "drops WhatsApp's own date and name");

const root = path.join(__dirname, ".."), types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = http.createServer((q, s) => { const f = path.join(root, q.url.split("?")[0].replace(/\/$/, "/index.html")); if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": types[path.extname(f)] || "text/plain" }); s.end(fs.readFileSync(f)); });
server.listen(0, async () => {
  const browser = await chromium.launch(), url = "http://127.0.0.1:" + server.address().port + "/ou-meul-managers/";
  const sample = fs.readFileSync(path.join(root, "ou-meul-managers/js/sample.js"), "utf8");
  const shots = process.env.SHOTS;
  for (const [name, width, height, write] of [["phone", 390, 844, true], ["computer", 1280, 800, true], ["viewer", 360, 800, false]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 }), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route(u => u.hostname !== "127.0.0.1", x => x.abort());
    await page.addInitScript(sample + `;window.OM_TEST_BACKEND=()=>{const b=window.B=OM_SAMPLE();b.user.canWrite=${write};return b}`);
    await page.goto(url);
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
      await page.click("nav [data-tab=handover]"); await page.click("[data-act=note]"); await page.click("#form [type=submit]");
      check(await page.isVisible("#formError"), name + ": an empty handover is refused");
      await page.fill("#n_low", "Milk"); await page.click("#form [type=submit]"); check(await page.locator(".hand").count() === 2, name + ": a handover is saved");
    } else check(await page.locator("[data-act=log],[data-act=arrived],[data-act=read]").count() === 0, "view-only people get no save buttons");
    await page.click("nav [data-tab=week]"); check(await page.locator(".dot.sure").count() > 3 && await wide(), name + ": the usual week shows and fits");
    if (shots) await page.screenshot({ path: shots + "/" + name + "-week.png", fullPage: true });
    same(errors, [], name + ": no script errors");
    await page.close();
  }
  await browser.close(); server.close();
  console.log(failed ? "\n" + failed + " check(s) failed" : "\nAll checks passed"); process.exit(failed ? 1 : 0);
});
