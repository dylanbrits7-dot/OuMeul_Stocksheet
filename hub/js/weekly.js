/* Weekly GAAP sales and payroll review. Actual hours use the shared Staff Hours records. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const { mondayOf, addDays, dailyPlan } = window.OM_ROSTER;
  const numeric = value => Number.isFinite(value) ? value : null;
  const sum = (rows, field) => {
    const values = rows.map(row => row[field]).filter(value => value !== null);
    return values.length ? values.reduce((total, value) => total + value, 0) : null;
  };
  const ratio = (wages, sales) => wages !== null && sales > 0 ? 100 * wages / sales : null;
  const today = () => new Intl.DateTimeFormat("sv-SE", {timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
  const endOf = monday => addDays(monday, 6);

  let backend, api, week, roster, rates, selectedDate;
  let shifts = [], reports = [], stopWeek = [], shiftState, reportState, rosterState, rateState, saving = false;

  function dayActual(records, people) {
    if (!records.length) return { wages: null, waiters: null, missing: true };
    let wages = 0, waiters = 0, missing = false, waiterMissing = false, waiterRecorded = false;
    for (const shift of records) {
      const role = people[shift.staffId]?.role || shift.role;
      const waiter = /^waiters?$/i.test(role || "") || Boolean(rates?.hostPaid && /^hosts?$/i.test(role || ""));
      if (waiter) waiterRecorded = true;
      if (api.shiftSal(shift, people)) continue;
      const hours = numeric(shift.hours) ?? (typeof shift.hours === "string" && shift.hours.trim() ? numeric(Number(shift.hours)) : null);
      const wage = hours === 0 ? 0 : hours > 0 ? api.shiftPay(shift, people) : null;
      if (numeric(wage) === null) {
        missing = true;
        if (waiter || !role) waiterMissing = true;
        continue;
      }
      wages += wage;
      if (waiter) waiters += wage;
    }
    return { wages: missing ? null : wages, waiters: waiterMissing ? null : waiters, missing, waiterRecorded };
  }

  function rowFor(date, report, records, people) {
    const sales = numeric(report?.actualSales);
    const food = numeric(report?.foodSales);
    const drinks = numeric(report?.drinksSales ?? report?.beverageSales);
    const plan = rosterState === "ready" && rateState === "ready"
      ? dailyPlan(roster, date, rates) : { cost: null, issue: "Roster plan unavailable" };
    const payReady = shiftState === "ready" && api.available("staff") && api.available("pay");
    const actual = payReady ? dayActual(records, people) : { wages: null, waiters: null };
    const waiterHoursMissing = payReady && records.length > 0 && plan.cost > 0 && !actual.waiterRecorded;
    const waiters = waiterHoursMissing ? null : actual.waiters;
    const diff = plan.cost === null || plan.issue || waiters === null
      ? null : Math.round((waiters - plan.cost) * 100) / 100;
    const issues = [];
    if (sales === null) issues.push(reportState === "ready" ? "Sales missing" : "Sales unavailable");
    if (plan.issue) issues.push(plan.issue);
    if (!payReady) issues.push("Staff hours or rates unavailable");
    else if (!records.length) issues.push("Actual hours missing");
    else if (actual.missing) issues.push("Hours or pay rate missing");
    if (waiterHoursMissing) issues.push("Waiter hours missing");
    return { date, sales, food, drinks, plan: plan.cost, waiters, diff,
      wages: actual.wages, share: ratio(actual.wages, sales), issues };
  }

  let deskSummary
  window.addEventListener("message",e=>{
    const origin="https://dylan-desk.gloriousbun3.chatgpt.site"
    if(e.origin!==origin||!window.opener||e.source!==window.opener||e.data!=="desk-summary")return
    const active=backend?.user?.isOwner && week && !$("view-weekly").hidden
    e.source.postMessage({desk:active&&deskSummary?deskSummary:"Sign in as owner and open Weekly Sales & Wages."},origin)
  })
  function render() {
    deskSummary=null
    if (!week || $("view-weekly").hidden) return;
    const people = Object.fromEntries(api.people().map(person => [person.id, person]));
    const reportsByDate = new Map(reports.map(report => [report.date, report]));
    const rows = Array.from({length: 7}, (_, offset) => {
      const date = addDays(week, offset);
      return rowFor(date, reportsByDate.get(date), shifts.filter(shift => shift.date === date), people);
    });
    const money = value => value === null ? "—" : api.money(value);
    deskSummary=week+" · Recorded net sales "+money(sum(rows,"sales"))+" · Planned wages "+money(sum(rows,"plan"))+" · Actual wages "+money(sum(rows,"wages"))+" · Days with missing data or warnings "+rows.filter(r=>r.issues.length).length
    const percentage = value => value === null ? "—" : value.toLocaleString("en-ZA", {maximumFractionDigits: 1}) + "%";
    const asDiff = value => value > 0 ? "+" + money(value) : money(value);
    const numberCell = value => '<td class="n">' + value + '</td>';
    $("wsWeek").textContent = api.label(week) + " to " + api.label(endOf(week));
    $("wsRows").innerHTML = rows.map(row =>
      '<tr><th scope="row">' + api.escape(api.label(row.date)) + '</th>' +
      [money(row.sales), money(row.food), money(row.drinks), money(row.plan), money(row.waiters),
        asDiff(row.diff), money(row.wages), percentage(row.share)].map(numberCell).join("") +
      '<td>' + (row.issues.length ? api.escape(row.issues.join(" · ")) : row.diff > 0 ? "Over waiter plan" : "Ready") +
      (backend.user.canWrite && shiftState === "ready" && api.available("staff")
        ? '<br><button class="btn" type="button" data-hours-date="' + row.date + '">Edit hours</button>' : "") + '</td></tr>'
    ).join("");
    const paired = rows.filter(row => row.wages !== null && row.sales !== null);
    const comps = rows.filter(row => row.diff !== null);
    const salesDays = rows.filter(row => row.sales !== null).length;
    const wageDays = rows.filter(row => row.wages !== null).length;
    const splitDays = rows.filter(row => row.food !== null && row.drinks !== null).length;
    const incomplete = rows.some(row => row.issues.length);
    $("wsCoverage").textContent = (incomplete ? "Incomplete week. " : "") +
      salesDays + "/7 days with sales, " + wageDays + "/7 with costed wages, " +
      comps.length + "/7 with comparable waiter wages and " + splitDays + "/7 with a sales split. " +
      "The weekly wage percentage uses days with both sales and costed wages.";
    $("wsTotal").innerHTML = '<tr><th scope="row">Recorded totals</th>' +
      [money(sum(rows, "sales")), money(sum(rows, "food")), money(sum(rows, "drinks")),
        money(sum(rows, "plan")), money(sum(rows, "waiters")), asDiff(sum(comps, "diff")),
        money(sum(rows, "wages")), percentage(ratio(sum(paired, "wages"), sum(paired, "sales")))]
        .map(numberCell).join("") + '<td></td></tr>';
  }

  function goWeek(date) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date) return;
    const monday = mondayOf(date);
    $("wsDate").value = monday;
    if (week === monday) return;
    stopWeek.forEach(stop => stop());
    week = monday;
    shifts = [];
    reports = [];
    roster = null;
    shiftState = reportState = rosterState = "loading";
    const db = backend.db;
    const inWeek = collection => db.collection(collection).where("date", ">=", monday).where("date", "<=", endOf(monday));
    stopWeek = [
      inWeek("daily").onSnapshot(snapshot => {
        if (week !== monday) return;
        reports = snapshot.docs.map(doc => doc.data());
        reportState = "ready";
        render();
      }, () => { if (week === monday) { reportState = "error"; render(); } }),
      db.doc("rosters/" + monday).onSnapshot(snapshot => {
        if (week !== monday) return;
        roster = snapshot.data() || null;
        rosterState = "ready";
        render();
      }, () => { if (week === monday) { rosterState = "error"; render(); } }),
      inWeek("shifts").onSnapshot(snapshot => {
        if (week !== monday) return;
        shifts = snapshot.docs.map(doc => ({...doc.data(), id: doc.id}));
        shiftState = "ready";
        render();
      }, () => { if (week === monday) { shiftState = "error"; render(); } })
    ];
    render();
  }

  function fillHours() {
    const id = $("wsShift").value;
    const shift = shifts.find(shift => shift.id === id);
    $("wsHours").value = shift?.hours ?? "";
    $("wsPersonField").hidden = Boolean(shift);
    $("wsPerson").required = !shift;
    $("wsSave").disabled = Boolean(!shift && !$("wsPerson").options.length);
  }

  function editDay(date) {
    if (!backend.user.canWrite || !api.available("staff") || shiftState !== "ready") return;
    selectedDate = date;
    const options = shifts.filter(shift => shift.date === date)
      .sort((a, b) => (a.name || "").localeCompare(b.name || "") || (a.in || "").localeCompare(b.in || ""));
    const people = api.people().filter(person => person.active !== false)
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    $("wsShift").replaceChildren(...options.map(shift =>
      new Option([shift.name || "Staff member", shift.in, shift.out].filter(Boolean).join(" · "), shift.id)),
      new Option("Add shift", ""));
    $("wsPerson").replaceChildren(...people.map(person => new Option(person.name, person.id)));
    $("wsEditorTitle").textContent = "Actual hours · " + api.label(date);
    $("wsSaveStatus").textContent = people.length || options.length ? "" : "Add a person in Staff first.";
    fillHours();
    $("wsEditor").showModal();
  }

  async function saveHours(event) {
    event.preventDefault();
    if (!backend.user.canWrite || saving || shiftState !== "ready" || !api.available("staff")) return;
    const date = selectedDate;
    const hours = $("wsHours").valueAsNumber;
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) return;
    const shiftId = $("wsShift").value;
    const person = api.people().find(entry => entry.id === $("wsPerson").value);
    const existing = shifts.find(shift => shift.id === shiftId && shift.date === date);
    if ((shiftId && !existing) || (!shiftId && !person)) {
      $("wsSaveStatus").textContent = "The selected shift or person changed. Close and open this day again.";
      return;
    }
    if (!shiftId && shifts.some(shift => shift.date === date && shift.staffId === person.id && shift.source === "weekly-manual")) {
      $("wsSaveStatus").textContent = "This person already has a manually added shift for this day. Select it to change the hours.";
      return;
    }
    const db = backend.db;
    saving = true;
    $("wsSave").disabled = true;
    $("wsSaveStatus").textContent = "Saving hours…";
    try {
      if (existing) {
        await db.doc("shifts/" + existing.id).update({hours});
      } else {
        const ref = db.doc("shifts/weekly-" + date + "-" + person.id);
        await db.runTransaction(async transaction => {
          const snapshot = await transaction.get(ref);
          if (snapshot.exists) throw new Error("manual-shift-exists");
          transaction.set(ref, {date, staffId: person.id, name: person.name, role: person.role || "", hours, source: "weekly-manual"});
        });
      }
      $("wsEditor").close();
    } catch (error) {
      $("wsSaveStatus").textContent = error.message === "manual-shift-exists"
        ? "A manual shift already exists. Close and reopen this day to edit it."
        : "Couldn’t save hours. Check your connection or access and try again.";
    } finally {
      saving = false;
      $("wsSave").disabled = false;
    }
  }

  function init(connection, helpers) {
    backend = connection;
    api = helpers;
    $("wsDate").addEventListener("change", event => goWeek(event.target.value));
    $("wsPrev").addEventListener("click", () => goWeek(addDays(week, -7)));
    $("wsNext").addEventListener("click", () => goWeek(addDays(week, 7)));
    $("wsRows").addEventListener("click", event => {
      const button = event.target.closest("[data-hours-date]");
      if (button) editDay(button.dataset.hoursDate);
    });
    $("wsShift").addEventListener("change", fillHours);
    $("wsHoursForm").addEventListener("submit", saveHours);
    $("wsClose").addEventListener("click", () => { if (!saving) $("wsEditor").close(); });
    $("wsEditor").addEventListener("cancel", event => { if (saving) event.preventDefault(); });
    backend.db.doc("settings/roster").onSnapshot(snapshot => {
      rates = snapshot.data()?.pay;
      rateState = "ready";
      render();
    }, () => { rateState = "error"; render(); });
    goWeek(today());
  }

  window.OM_WEEKLY = {init, render};
})();
