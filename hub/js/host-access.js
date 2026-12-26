/* Cape Town host shift hours and server-verified seating access. */
(function () {
  "use strict";
  const dayMs = 86400000;
  const offsetMs = 2 * 60 * 60 * 1000;
  const checkInterval = 15000;
  const localDate = now => new Date(now + offsetMs).toISOString().slice(0, 10);
  const timeLabel = millis => new Date(millis + offsetMs).toISOString().slice(11, 16);

  function windowFor(date, start, end) {
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!time.test(start) || !time.test(end) || start === end) return null;
    const starts = Date.parse(date + "T" + start + ":00+02:00");
    const ends = Date.parse(date + "T" + end + ":00+02:00") + (end < start ? dayMs : 0);
    return {starts, ends};
  }

  function assignments(week, roster) {
    const {addDays} = window.OM_ROSTER;
    return Object.fromEntries(Array.from({length: 7}, (_, i) => {
      const date = addDays(week, i);
      const hosts = new Map();
      for (let index = 0; index < (roster.need?.[date]?.host || 0); index++) {
        const name = roster.cells?.[date + "|host|" + index];
        if (name && !hosts.has(name)) hosts.set(name, index);
      }
      return [date, Object.fromEntries(hosts)];
    }));
  }

  function watch(backend, onAccess) {
    const {db, user} = backend;
    const {mondayOf} = window.OM_ROSTER;
    const checks = db.doc("seatingHostChecks/" + user.id);
    const schedules = new Map();
    let timer, checked = 0, checkedUntil = 0, version = 0, stopped = false;
    let grantedUntil = 0;

    function grant(until) {
      if (!!grantedUntil !== !!until) onAccess(!!until);
      grantedUntil = until;
    }

    function check(refresh = false) {
      if (stopped) return;
      const now = Date.now();
      const today = localDate(now), yesterday = localDate(now - dayMs);
      const weeks = new Set([mondayOf(today), mondayOf(yesterday)]);
      for (const [week, entry] of schedules) {
        if (!weeks.has(week)) { entry.stop(); schedules.delete(week); }
      }
      for (const week of weeks) {
        if (schedules.has(week)) continue;
        const entry = {hours: {}};
        schedules.set(week, entry);
        entry.stop = db.doc("seatingHostHours/" + week).onSnapshot({includeMetadataChanges: true}, snapshot => {
          entry.hours = snapshot.metadata.fromCache ? {} : snapshot.data()?.hours || {};
          check(true);
        }, () => {
          entry.hours = {};
          check(true);
        });
      }

      clearTimeout(timer);
      const windows = [yesterday, today].map(date => schedules.get(mondayOf(date))?.hours[date]).filter(Boolean);
      const active = windows.filter(shift => shift.starts <= now && now < shift.ends);
      const end = Math.max(0, ...active.map(shift => shift.ends));
      const next = Math.min(Math.floor((now + offsetMs) / dayMs + 1) * dayMs - offsetMs,
        ...windows.flatMap(shift => [shift.starts, shift.ends]).filter(time => time > now),
        now + checkInterval);
      timer = setTimeout(() => check(), next - now);

      if (!end || !navigator.onLine) {
        version++;
        checked = 0;
        grant(0);
        return;
      }
      // Recheck when an overlapping shift ends, since it may belong to a different host.
      const cutoff = Math.min(...active.map(shift => shift.ends));
      if (grantedUntil && (grantedUntil <= now || cutoff < grantedUntil)) grant(0);
      if (!refresh && cutoff === checkedUntil && now - checked < checkInterval) return;

      const attempt = ++version;
      checked = now;
      checkedUntil = cutoff;
      checks.get({source: "server"}).then(() => {
        if (!stopped && attempt === version && Date.now() < cutoff) grant(cutoff);
      }, () => {
        if (!stopped && attempt === version) grant(0);
      });
    }

    const recheck = () => check(true);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    document.addEventListener("visibilitychange", recheck);
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
      schedules.forEach(entry => entry.stop());
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", recheck);
      document.removeEventListener("visibilitychange", recheck);
      grant(0);
    };
  }

  function setupEditor(backend, getWeek, labelDate, writeError) {
    const {db} = backend;
    const form = document.querySelector("#rHostHoursForm");
    const fields = document.querySelector("#rHostHoursDays");
    const status = document.querySelector("#rHostHoursStatus");
    const button = document.querySelector("#rHostHoursSave");
    const {addDays} = window.OM_ROSTER;
    let stop, current, loading = true;

    function show(week) {
      if (week === current) return;
      stop?.();
      current = week;
      form.hidden = !week;
      fields.replaceChildren();
      if (!week) return;
      loading = button.disabled = true;
      status.textContent = "Loading host hours…";
      stop = db.doc("seatingHostHours/" + week).onSnapshot({includeMetadataChanges: true}, snapshot => {
        if (current !== week || !loading || snapshot.metadata.fromCache) return;
        const hours = snapshot.data()?.hours || {};
        for (let i = 0; i < 7; i++) {
          const date = addDays(week, i);
          const row = document.createElement("tr");
          const heading = document.createElement("th");
          heading.scope = "row";
          heading.textContent = labelDate(date);
          row.append(heading);
          for (const [key, label] of [["starts", "Host starts"], ["ends", "Host ends"]]) {
            const input = document.createElement("input");
            input.type = "time";
            input.name = date + key;
            input.setAttribute("aria-label", label + " · " + labelDate(date));
            if (hours[date]) input.value = timeLabel(hours[date][key]);
            row.insertCell().append(input);
          }
          fields.append(row);
        }
        status.textContent = "";
        loading = button.disabled = false;
      }, error => {
        if (current === week) status.textContent = "Couldn’t load host hours (" + error.code + ").";
      });
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const week = getWeek();
      if (!week || current !== week || button.disabled) return;
      const data = new FormData(form);
      const hours = {};
      for (let i = 0; i < 7; i++) {
        const date = addDays(week, i);
        const start = data.get(date + "starts"), end = data.get(date + "ends");
        if (!start && !end) continue;
        const window = windowFor(date, start, end);
        if (!window) {
          status.textContent = "Enter a start and a different end time for " + labelDate(date) + ".";
          return;
        }
        hours[date] = window;
      }

      button.disabled = true;
      status.textContent = "Saving host hours…";
      const message = text => { if (current === week) status.textContent = text; };
      try {
        const accounts = await db.collection("users").get({source: "server"});
        const byName = new Map();
        for (const doc of accounts.docs) {
          const account = doc.data();
          if (account.role === "owner" || account.approved !== true || !account.tabs?.includes("seating") || !account.name) continue;
          byName.set(account.name, byName.has(account.name) ? null : doc.id);
        }
        const names = Object.fromEntries([...byName].filter(([, uid]) => uid));
        const hostCells = await db.runTransaction(async tx => {
          const roster = await tx.get(db.doc("rosters/" + week));
          const hostCells = assignments(week, roster.data() || {});
          tx.set(db.doc("seatingHostHours/" + week), {hours});
          tx.set(db.doc("seatingHostRoster/" + week), {names, hostCells});
          return hostCells;
        });
        const missing = [...new Set(Object.keys(hours).flatMap(date => Object.keys(hostCells[date])))]
          .filter(name => !Object.hasOwn(names, name));
        message(missing.length ? "Hours saved. Check the approved Seating accounts in Team for: " + missing.join(", ") + "."
          : "Host hours saved. Staff access follows the final roster.");
      } catch (error) {
        message("Couldn’t save host hours. Check your connection or Firebase permissions.");
        writeError(error);
      } finally {
        if (current === week) button.disabled = false;
      }
    });

    return show;
  }

  window.OM_HOST_ACCESS = {assignments, setupEditor, watch};
})();
