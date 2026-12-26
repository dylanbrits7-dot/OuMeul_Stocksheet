/* Owner dashboard combining GAAP trading figures with stocktakes and estimated hourly wages. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const numeric = Number.isFinite;
  const rand = new Intl.NumberFormat("en-ZA", {style:"currency", currency:"ZAR"});
  const decimal = new Intl.NumberFormat("en-ZA", {maximumFractionDigits:1});
  const money = n => numeric(n) ? rand.format(n) : "—";
  const percentage = (amount, sales) => numeric(amount) && sales > 0 ? decimal.format(amount / sales * 100) + "%" : "—";
  const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(date).toJSON()?.slice(0,10) === date;
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  const reportTotal = (rows, key) => rows.length && rows.every(row => numeric(row[key])) ? sum(rows, key) : null;
  let source;

  function periodBounds(date, period) {
    const start = new Date(date);
    if (period === "month") start.setUTCDate(1);
    if (period === "week") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
    return {from:start.toISOString().slice(0,10), to:date};
  }

  function tile(label, value, description) {
    const tile = document.createElement("div");
    tile.className = "tile";
    for (const [className, text] of [["lbl",label],["v",value],["sub",description]]) {
      const child = document.createElement("div");
      child.className = className;
      child.textContent = text;
      tile.append(child);
    }
    return tile;
  }

  function wageSummary(labour, reports) {
    if (labour === null) return {description:"Staff hours or pay rates are unavailable."};
    const covered = labour.filter(day => day.basis !== "none");
    if (!covered.length) return {description:"No staff hours loaded for this period."};
    // A day with incomplete hourly rates may contribute a partial wage estimate,
    // but only matched days with complete rates contribute to the profit calculation.
    const hourly = covered.filter(day => day.hours > day.sal);
    const costed = hourly.filter(day => day.hours - day.sal > day.noRate);
    const cost = costed.length ? sum(costed, "cost") : null;
    const missingRateHours = sum(hourly, "noRate");
    const estimatedDays = covered.filter(day => day.basis === "est").length;
    const description = [
      covered.length + " days with staff hours",
      estimatedDays + " using GAAP role estimates",
      missingRateHours ? decimal.format(missingRateHours) + " hours missing rates" : "",
      "excludes salaries"
    ].filter(Boolean).join(" · ");
    const byDate = new Map(covered.map(day => [day.date, day]));
    const paired = reports.filter(report => {
      const wage = byDate.get(report.date);
      return wage && wage.hours > wage.sal && !wage.noRate &&
        !wage.sh.some(shift => !shift.out || !(Number(shift.hours) > 0)) &&
        numeric(report.gp) && numeric(report.actualSales);
    });
    const pairedWages = paired.reduce((total, report) => total + byDate.get(report.date).cost, 0);
    const pairedSales = reportTotal(paired, "actualSales");
    const afterWages = paired.length ? sum(paired, "gp") - pairedWages : null;
    return {cost, description, pairedSales, pairedWages, afterWages, pairedDays:paired.length};
  }

  function render() {
    if (!source) return;
    const root = $("dashKpis");
    const message = $("dashMessage");
    const coverage = $("dashCoverage");
    const input = $("dashDate");
    const {days,ready,failed} = source.reports();
    root.replaceChildren();
    const reports = failed ? [] : days.filter(day => validDate(day.date));
    if (!input.value && (ready || reports.length)) {
      input.value = reports.map(day => day.date).sort().at(-1) ||
        new Intl.DateTimeFormat("sv-SE", {timeZone:"Africa/Johannesburg", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date());
    }
    if (!validDate(input.value)) {
      message.hidden = false;
      message.textContent = "Loading GAAP daily reports…";
      coverage.textContent = "";
      return;
    }
    const {from,to} = periodBounds(input.value, $("dashPeriod").value);
    const selected = reports.filter(day => day.date >= from && day.date <= to);
    const expected = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    message.hidden = selected.length > 0;
    message.textContent = failed ? "Could not read GAAP daily reports." : "No GAAP daily reports loaded for this period.";
    coverage.textContent = selected.length + " of " + expected + " GAAP days loaded (" + from + " to " + to + ").";
    const sales = reportTotal(selected, "actualSales");
    const cost = reportTotal(selected, "cos");
    const profit = reportTotal(selected, "gp");
    const wages = wageSummary(source.labour(from,to), selected);
    const matched = (wages.pairedDays || 0) + " of " + expected + " days with GAAP profit and costed hourly wages";
    const counts = source.stocktakes(from,to);
    const variance = counts?.some(row => row.known) ? sum(counts,"value") : null;
    const unvalued = counts ? sum(counts,"missing") : 0;
    const stockNote = counts ? counts.length + " finalised stocktakes" +
      (unvalued ? " · " + unvalued + " item lines could not be valued" : "") : "Stocktakes unavailable";
    const hours = selected.map(day => (day.staff || []).find(row => row.role === "Total")?.hours).filter(numeric);
    [
      ["Net sales (excl. VAT)",money(sales),"GAAP actual sales"],
      ["GAAP cost of sales",money(cost),percentage(cost,sales) + " of net sales"],
      ["GAAP gross profit",money(profit),percentage(profit,sales) + " gross margin"],
      ["Estimated hourly wages",money(wages.cost),wages.description],
      ["Hourly wages % of sales",percentage(wages.pairedWages,wages.pairedSales),matched],
      ["Gross profit less hourly wages",money(wages.afterWages),matched],
      ...(source.stockCountingEnabled() ? [["Stocktake variance",money(variance),stockNote]] : []),
      ["GAAP stock adjustments",money(reportTotal(selected,"stockVar")),"Adjustments posted in GAAP"],
      ["GAAP wastage",money(reportTotal(selected,"wastage")),"Wastage recorded in GAAP"],
      ["GAAP staff hours",hours.length ? decimal.format(hours.reduce((total,n) => total+n,0)) : "—","From loaded daily reports"]
    ].forEach(args => root.append(tile(...args)));
  }

  function init(data) {
    if (source) return;
    source = data;
    $("dashPeriod").addEventListener("change",render);
    $("dashDate").addEventListener("change",render);
  }
  window.OM_DASHBOARD = {init,render,periodBounds};
})();
