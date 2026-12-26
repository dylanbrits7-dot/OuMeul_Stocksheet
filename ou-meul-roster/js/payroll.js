(function () {
  "use strict";

  const groups = ["Waiters", "Kitchen", "Bar"];
  const hourTypes = ["Normal hours", "Sunday hours", "Vacation hours"];
  const currency = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
  const hoursFormat = new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 4 });

  const payrollDate = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeZone: "UTC" });
  const isoDate = date => date.toISOString().slice(0, 10);

  function legacyPeriod(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
    const [year, number] = month.split("-").map(Number);
    if (year < 2000) return null;
    const lastDay = new Date(Date.UTC(year, number - 1, 0));
    const start = new Date(Date.UTC(year, number - 2, Math.min(30, lastDay.getUTCDate())));
    const end = new Date(Date.UTC(year, number - 1, 15));
    return { start, end };
  }

  function calculatePay(hours, rates) {
    return hours.reduce((total, value, index) => total + value * rates[index], 0);
  }

  function readPayrollRow(row, rates) {
    const entered = [...row.querySelectorAll('input[type="number"]')].map(input => input.value);
    const hours = entered.map(Number);
    const totalHours = hours.reduce((total, value) => total + value, 0);
    return {
      entered,
      totalHours,
      gross: calculatePay(hours, rates),
      hasHours: entered.some(value => value !== "")
    };
  }

  async function init(backend, offerXlsx) {
    const root = document.getElementById("view-payroll");
    const container = document.getElementById("payrollGroups");
    if (container.children.length) return;
    const profile = backend.db.doc("users/" + backend.user.id);
    const save = root.querySelector("#payrollSaveStaff");
    const status = root.querySelector("#payrollStaffStatus");
    save.hidden = !backend.user.isOwner;
    save.disabled = true;
    let names, accountPeriods = {}, profileLoaded = false;
    try {
      const snapshot = await profile.get();
      profileLoaded = true;
      accountPeriods = snapshot.data()?.payrollPeriods || {};
      names = snapshot.data()?.payrollStaffNames || {};
      save.disabled = !backend.user.isOwner;
    } catch {
      names = {};
      status.textContent = "Saved staff names could not be loaded. Reload to try again.";
    }
    save.addEventListener("click", async () => {
      const roster = {};
      for (const panel of container.children) {
        roster[panel.dataset.group] = [...panel.querySelectorAll('input[type="text"]')]
          .map(input => input.value.trim()).filter(Boolean);
      }
      save.disabled = true;
      status.textContent = "Saving staff names…";
      try {
        const accounts = await backend.db.collection("users").where("tabs", "array-contains", "payroll").get();
        await backend.db.runTransaction(async transaction => {
          const members = await Promise.all(accounts.docs.map(account => transaction.get(account.ref)));
          transaction.update(profile, { payrollStaffNames: roster });
          for (const member of members) {
            const account = member.data();
            if (account?.role !== "owner" && account?.approved && !account.readOnly && account.tabs?.includes("payroll")) {
              transaction.update(member.ref, { payrollStaffNames: roster });
            }
          }
        });
        names = roster;
        status.textContent = "Staff names saved.";
      } catch {
        status.textContent = "Staff names could not be saved.";
      } finally {
        save.disabled = false;
      }
    });
    const rates = ["payrollNormal", "payrollSunday", "payrollVacation"].map(id => document.getElementById(id));

    const download = root.querySelector("#payrollDownload");
    const from = root.querySelector("#payrollFrom");
    const to = root.querySelector("#payrollTo");
    const periodOutput = root.querySelector("#payrollPeriod");
    const draftStatus = root.querySelector("#payrollDraftStatus");
    const rowBuilders = new Map();
    // Starting rates come from the roster's pay settings: this code is public, so no rate is written in it.
    // If they can't be read the boxes stay empty, and the download stays off until they are filled in.
    try {
      const pay = (await backend.db.doc("settings/roster").get()).data()?.pay;
      if (pay?.rate > 0) {
        rates[0].defaultValue = pay.rate;
        rates[1].defaultValue = Math.floor(pay.rate * (pay.sundayX || 1.5) * 100 + 1e-6) / 100;
        rates[2].defaultValue = Math.round(pay.rate * 200) / 100; // vacation hours are double
      }
    } catch { /* typed in by hand */ }
    const defaultRates = rates.map(input => input.defaultValue);
    const rangeStorageKey = `ou-meul:payroll-range:${backend.user.id}`;
    const validRange = () => from.validity.valid && to.validity.valid && from.value && to.value && from.value <= to.value;
    const history = root.querySelector("#payrollHistory");
    const savePeriod = root.querySelector("#payrollSavePeriod");
    const owner = backend.user.isOwner;
    const prefix = "ou-meul:payroll-draft:" + backend.user.id + ":";
    const records = new Map();
    const timers = new Map();
    const key = () => from.value + "-to-" + to.value;
    const dateKey = /^\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d$/;
    function storeLocal(id, record) {
      try {
        localStorage.setItem(prefix + id, JSON.stringify(record));
        return true;
      } catch { return false; }
    }
    function listPeriods() {
      history.replaceChildren(new Option(records.size ? "Choose a saved period" : "No saved periods yet", ""));
      for (const id of [...records.keys()].sort().reverse()) {
        const [a,b] = id.split("-to-").map(date => payrollDate.format(new Date(date)));
        const suffix = owner && !records.get(id).synced ? " · Device" : "";
        history.add(new Option(a + " to " + b + suffix, id));
      }
      history.value = records.has(key()) ? key() : "";
      history.disabled = !records.size;
    }
    function readHistory() {
      try {
        for (let i=0; i<localStorage.length; i++) {
          const storageKey = localStorage.key(i);
          if (!storageKey?.startsWith(prefix)) continue;
          const suffix = storageKey.slice(prefix.length);
          const old = legacyPeriod(suffix);
          const id = old ? isoDate(old.start) + "-to-" + isoDate(old.end) : suffix;
          if (!dateKey.test(id) || (old && records.has(id))) continue;
          try {
            const record = JSON.parse(localStorage.getItem(storageKey));
            if (record?.sections) records.set(id, record);
          } catch { /* Skip a damaged entry without hiding other periods. */ }
        }
      } catch { /* Account history can still load. */ }
      if (owner) for (const [id, raw] of Object.entries(accountPeriods)) {
        if (!dateKey.test(id)) continue;
        try {
          const remote = JSON.parse(raw);
          const local = records.get(id);
          if (remote?.sections && (!local || local.synced || remote.updated >= local.updated)) {
            records.set(id, {...remote, synced:true});
          }
        } catch { /* Ignore unknown formats. */ }
      }
    }
    function report(id, record, message) {
      if (records.get(id) === record && key() === id) draftStatus.textContent = message;
    }
    async function sync(id, record) {
      timers.delete(id);
      if (!owner || records.get(id) !== record) return;
      const raw = JSON.stringify({rates:record.rates,sections:record.sections,updated:record.updated});
      report(id, record, "Saving payroll…");
      try {
        await profile.update({["payrollPeriods." + id]:raw});
        if (records.get(id) !== record) return;
        record.synced = true;
        storeLocal(id,record);
        listPeriods();
        report(id,record,"Payroll saved to your account.");
      } catch {
        report(id,record,(record.local ? "Saved on this device only." : "Payroll could not be saved.") + " Use Save payroll to retry.");
      }
    }
    function saveDraft(manual=false) {
      if (!validRange()) return;
      const id = key();
      const sections = {};
      for (const panel of container.children) {
        sections[panel.dataset.group] = [...panel.querySelectorAll("tbody tr")].map(row => ({
          name: row.querySelector('input[type="text"]').value,
          hours: [...row.querySelectorAll('input[type="number"]')].map(input => input.value)
        }));
      }
      const record = { rates:rates.map(input=>input.value), sections, updated:Date.now(), synced:false };
      records.set(id,record);
      record.local = storeLocal(id,record);
      listPeriods();
      draftStatus.textContent = record.local ? "Saved on this device." : "Device storage unavailable.";
      if (!owner) return;
      clearTimeout(timers.get(id));
      if (manual) sync(id,record);
      else timers.set(id,setTimeout(()=>sync(id,record),650));
    }
    function flush() {
      for (const [id,timer] of timers) {
        clearTimeout(timer);
        sync(id,records.get(id));
      }
    }
    window.addEventListener("pagehide",flush);
    document.addEventListener("visibilitychange",()=>{ if(document.hidden) flush(); });
    function retryPending() {
      if(owner) for(const [id,record] of records) {
        if(record.updated && !record.synced && !timers.has(id)) sync(id,record);
      }
    }
    window.addEventListener("online",retryPending);
    savePeriod.addEventListener("click",()=>saveDraft(true));
    history.addEventListener("change",()=>{
      if (!history.value) return;
      [from.value,to.value] = history.value.split("-to-");
      loadDraft();
    });
    function loadDraft() {
      flush();
      try { localStorage.setItem(rangeStorageKey, JSON.stringify({from:from.value,to:to.value})); } catch {}
      listPeriods();
      const draft = records.get(key());
      draftStatus.textContent = !draft ? "New period" : draft.synced ? "Saved to your account." :
        owner ? "Device draft. Select Save payroll to sync it." : "Saved on this device.";
      rates.forEach((input, index) => { input.value = draft?.rates?.[index] ?? defaultRates[index]; });
      for (const group of groups) {
        const { tbody, addRow } = rowBuilders.get(group);
        tbody.replaceChildren();
        const saved = Array.isArray(names[group]) ? names[group] : [];
        const rows = draft?.sections?.[group] ?? saved.map(name => ({ name }));
        for (const row of rows.length ? rows : [{}]) addRow(row.name, row.hours);
      }
      refresh();
    }
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Johannesburg" }).format(new Date());
    const [year, number, day] = today.split("-").map(Number);
    const initial = legacyPeriod(isoDate(new Date(Date.UTC(year, number - 1 + Number(day > 15), 1))).slice(0, 7));
    try {
      const remembered = JSON.parse(localStorage.getItem(rangeStorageKey));
      from.value = remembered?.from || "";
      to.value = remembered?.to || "";
    } catch { /* Use the initial period when storage is unavailable. */ }
    if (!validRange()) {
      from.value = isoDate(initial.start);
      to.value = isoDate(initial.end);
    }
    const currentRates = () => rates.map(input => Number(input.value));
    const money = value => Number(value.toFixed(2));
    download.addEventListener("click", async () => {
      if (!validRange()) return;
      const hourly = currentRates();
      const rows = [["Section", "Staff name", ...hourTypes, "Total hours", "Gross pay (R)"]];
      let grandHours = 0;
      let grandGross = 0;
      for (const panel of container.children) {
        let groupHours = 0;
        let groupGross = 0;
        for (const row of panel.querySelectorAll("tbody tr")) {
          const name = row.querySelector('input[type="text"]').value.trim();
          const { entered, totalHours, gross, hasHours } = readPayrollRow(row, hourly);
          if (!name && !hasHours) continue;
          rows.push([panel.dataset.group, name, ...entered.map(value => value === "" ? "" : Number(value)),
            hasHours ? totalHours : "", hasHours ? money(gross) : ""]);
          groupHours += totalHours;
          groupGross += gross;
        }
        rows.push([panel.dataset.group, "Section total", "", "", "", groupHours, money(groupGross)]);
        grandHours += groupHours;
        grandGross += groupGross;
      }
      rows.push(["", "Grand total", "", "", "", grandHours, money(grandGross)], [],
        ["Hourly rates (R)", "", ...hourly]);
      const start = from.value;
      const end = to.value;
      const summary = [["Payroll period", "Date"], ["Start", start], ["End", end]];
      await offerXlsx(`payroll-${start}-to-${end}.xlsx`, [["Period", summary], ["Payroll", rows]]);
    });

    function refresh() {
      let grandHours = 0;
      let grandGross = 0;
      const inputs = [...rates, ...container.querySelectorAll('input[type="number"]')];
      const invalid = inputs.some(input => !input.validity.valid || (rates.includes(input) && input.value === ""));
      root.querySelector("#payrollError").hidden = !invalid;
      const validPeriod = validRange();
      savePeriod.disabled = !validPeriod || invalid;
      periodOutput.textContent = validPeriod
        ? payrollDate.format(from.valueAsDate) + " to " + payrollDate.format(to.valueAsDate)
        : from.value && to.value && to.value < from.value ? "The end date must be on or after the start date." : "Choose both payroll dates.";
      for (const control of [...rates, ...container.querySelectorAll("input, button")]) control.disabled = !validPeriod;
      download.disabled = !validPeriod || invalid || !inputs.slice(rates.length).some(input => input.value !== "");
      const hourly = currentRates();

      for (const panel of container.children) {
        let groupHours = 0;
        let groupGross = 0;
        for (const row of panel.querySelectorAll("tbody tr")) {
          const { totalHours, gross, hasHours } = readPayrollRow(row, hourly);
          row.querySelector(".payroll-row-hours").textContent = invalid ? "—" : hoursFormat.format(totalHours);
          row.querySelector(".payroll-row-gross").textContent = invalid || !hasHours ? "—" : currency.format(gross);
          groupHours += totalHours;
          groupGross += gross;
        }
        panel.querySelector(".payroll-group-hours").textContent = invalid ? "—" : hoursFormat.format(groupHours);
        panel.querySelector(".payroll-group-gross").textContent = invalid ? "—" : currency.format(groupGross);
        grandHours += groupHours;
        grandGross += groupGross;
      }

      root.querySelector("#payrollHours").textContent = invalid ? "—" : hoursFormat.format(grandHours);
      root.querySelector("#payrollGross").textContent = invalid ? "—" : currency.format(grandGross);
    }

    for (const group of groups) {
      const panel = document.createElement("div");
      panel.className = "panel";
      panel.dataset.group = group;
      panel.innerHTML = `
        <h3>${group}</h3>
        <div class="tablewrap"><table aria-label="${group} payroll">
          <thead><tr><th>Staff name</th>${hourTypes.map(label => `<th class="n">${label}</th>`).join("")}<th class="n">Total hours</th><th class="n">Gross pay</th><th></th></tr></thead>
          <tbody></tbody>
          <tfoot><tr><th colspan="4" scope="row">Section total</th><td class="n payroll-group-hours"></td><td class="n payroll-group-gross"></td><td></td></tr></tfoot>
        </table></div>
        <div class="row"><button type="button" class="btn payroll-add">Add staff row</button></div>`;
      const tbody = panel.querySelector("tbody");
      const add = panel.querySelector(".payroll-add");

      function addRow(name = "", hours = []) {
        const row = tbody.insertRow();
        row.innerHTML = `
          <td><input type="text" aria-label="Staff name" autocomplete="off"></td>
          ${hourTypes.map(label => `<td class="n"><input type="number" aria-label="${label}" min="0" step="any" inputmode="decimal"></td>`).join("")}
          <td class="n payroll-row-hours"></td>
          <td class="n payroll-row-gross"></td>
          <td><button type="button" class="btn ghost">Remove</button></td>`;
        row.querySelector('input[type="text"]').value = name;
        row.querySelectorAll('input[type="number"]').forEach((input, index) => {
          input.value = hours[index] ?? "";
        });
        row.querySelector("button").addEventListener("click", () => {
          row.remove();
          refresh();
          saveDraft();
          add.focus();
        });
        return row;
      }

      add.addEventListener("click", () => {
        addRow().querySelector("input").focus();
        refresh();
        saveDraft();
      });
      rowBuilders.set(group, { tbody, addRow });
      container.append(panel);
    }

    root.addEventListener("input", event => {
      if (event.target === history) return;
      if (event.target === from || event.target === to) {
        if (validRange()) {
          loadDraft();
        } else {
          draftStatus.textContent = "";
          refresh();
        }
        return;
      }
      refresh();
      saveDraft();
    });
    readHistory();
    loadDraft();
    if (profileLoaded) retryPending();
  }

  window.OM_PAYROLL = { init, calculatePay };
})();
