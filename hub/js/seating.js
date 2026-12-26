/* Seating map for the Pinelands host. */
(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const floor = byId("seatMap");
  const status = byId("seatStatus");
  const dialog = byId("seatDialog");
  const form = byId("seatForm");
  const fields = byId("seatFields");
  const actions = byId("seatActions");
  const error = byId("seatError");
  const clock = new Intl.DateTimeFormat("en-ZA", {
    hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg"
  });

  // Centres and dimensions on a 1000 × 660 drawing, traced from the Pinelands plan.
  const plan = [
    [65,130,140,48,84,4], [64,229,124,48,44,2], [63,343,48,42,39,2],
    [62,445,109,48,86,4], [61,445,237,55,55,4], [60,287,260,45,84,4],
    [57,114,329,45,50,2], [66,285,365,45,48,2], [40,465,325,44,44,4],
    [56,48,414,44,70,4], [54,163,427,45,49,2], [50,282,477,45,84,4],
    [53,162,502,45,44,2], [55,47,556,44,68,4], [52,149,609,78,42,4],
    [51,299,609,79,42,4], [41,465,405,44,44,4], [43,465,548,44,44,4],
    [3,535,54,44,58,2], [12,623,63,44,42,2], [13,688,63,44,42,2],
    [11,686,124,130,43,6], [4,820,49,44,41,2], [5,873,49,44,41,2],
    [6,830,105,47,46,2], [7,830,184,44,60,2], [2,535,163,44,75,4],
    [1,535,270,44,66,4], [10,681,242,132,47,6], [8,830,263,46,56,2],
    [9,830,342,46,53,2], [20,926,223,48,127,6], [23,978,331,39,39,2],
    [21,893,412,44,40,2], [22,950,412,44,40,2], [33,609,469,85,41,4],
    [32,544,532,44,45,2], [31,544,612,44,45,2], [30,681,612,80,42,4]
  ];
  const plannedNumber = label => String(label).trim().replace(/^table\s*/i, "");
  let installing = false;

  let collection, permissions, selected;
  let tables = [];
  let online = false;
  let unsubscribe, timer;
  let busy = false;
  let placement = null;
  const placementBar = byId("seatPlacement");
  const deletedList = byId("seatDeleted");
  const defaultSize = {width: 64, height: 46};

  function tableLayout(entry, template) {
    return {
      ...template,
      ...entry,
      x: entry?.mapX ?? template?.x,
      y: entry?.mapY ?? template?.y,
      width: template?.width ?? defaultSize.width,
      height: template?.height ?? defaultSize.height
    };
  }

  function layoutTables() {
    const matched = new Set();
    const preset = plan.map(([number, x, y, width, height, seats]) => {
      const template = {number, x, y, width, height, seats, label: String(number)};
      const entry = tables.find(t => t.id === "pinelands-" + number || t.planNumber === number)
        || tables.find(t => !matched.has(t.id) && t.planNumber == null && t.mapX == null
          && !t.id.startsWith("pinelands-") && plannedNumber(t.label) === String(number));
      if (entry) matched.add(entry.id);
      return tableLayout(entry, template);
    });
    return [...preset, ...tables.filter(t => !matched.has(t.id)).map(t => tableLayout(t))];
  }

  function duration(milliseconds) {
    const minutes = Math.max(0, Math.floor(milliseconds / 60000));
    return minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
  }

  function refreshTimers() {
    for (const timer of byId("view-seating").querySelectorAll("[data-start]")) {
      timer.textContent = duration(Date.now() - Number(timer.dataset.start));
    }
  }

  function render() {
    byId("seatAdd").hidden = !online || !permissions?.isOwner;
    floor.replaceChildren();
    const extra = byId("seatExtra");
    extra.replaceChildren();
    const layout = layoutTables();
    const missing = layout.filter(t => !t.id);
    renderDeleted(layout.filter(t => t.removed));
    renderPlacement();
    const install = byId("seatInstall");
    install.hidden = !permissions?.isOwner || !missing.length;
    install.disabled = !online || installing;
    install.onclick = async () => {
      installing = true;
      install.disabled = true;
      try {
        await collection.firestore.runTransaction(async tx => {
          const refs = missing.map(t => collection.doc("pinelands-" + t.number));
          const docs = await Promise.all(refs.map(ref => tx.get(ref)));
          missing.forEach((t, i) => {
            if (!docs[i].exists) {
              const index = plan.findIndex(entry => entry[0] === t.number);
              tx.set(refs[i], {label:String(t.number), seats:t.seats, row:1 + Math.floor(index / 8), column:1 + index % 8, revision:1});
            }
          });
        });
      } catch {
        status.textContent = "Couldn't activate the floor plan. Check the Firebase seating rule and your connection.";
      } finally {
        installing = false;
        render();
      }
    };
    for (const [label,x,y] of [["Play area",5,97],["Retail section",56,98],["Bar area",85,80],["Court yard",91,6]]) {
      const tag = document.createElement("span");
      tag.className = "seat-zone";
      tag.style.left = x + "%";
      tag.style.top = y + "%";
      tag.textContent = label;
      floor.append(tag);
    }
    for (const table of layout.filter(t => !t.removed)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "seat-table";
      const mapped = table.x != null && table.y != null;
      if (mapped) {
        button.style.left = table.x / 10 + "%";
        button.style.top = table.y / 6.6 + "%";
        button.style.width = table.width / 10 + "%";
        button.style.height = table.height / 6.6 + "%";
        if ([40,41,43,61].includes(table.number)) button.style.borderRadius = "50%";
      }
      button.disabled = !table.id;
      button.dataset.state = table.seatedAt ? "occupied" : table.reservedFor ? "reserved" : "open";
      const heading = document.createElement("strong");
      heading.textContent = table.label;
      const state = document.createElement("span");
      state.textContent = table.seatedAt ? "Occupied" : table.reservedFor ? "Reserved · " + table.reservedFor : "Open";
      button.title = "Table " + table.label + " · " + (table.id ? state.textContent : "Awaiting setup");
      button.setAttribute("aria-label", button.title);
      button.append(heading);
      if (!table.id) button.dataset.state = "planned";
      if (table.id && table.reservedFor) {
        state.textContent = table.reservedFor;
        button.append(state);
      }
      if (table.seatedAt) {
        const timer = document.createElement("span");
        timer.dataset.start = table.seatedAt.toMillis();
        button.append(timer);
      }
      button.addEventListener("click", () => open(table));
      (mapped ? floor : extra).append(button);
    }
    refreshTimers();
  }

  function renderDeleted(tables) {
    const list = byId("seatDeletedList");
    deletedList.hidden = !online || !permissions?.isOwner || !tables.length;
    list.replaceChildren();
    if (deletedList.hidden) return;
    for (const table of tables) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn";
      button.textContent = "Restore " + table.label;
      button.onclick = () => editLayout(table);
      list.append(button);
    }
  }

  function input(name, label, type, value, options = {}) {
    const wrapper = document.createElement("label");
    wrapper.className = "field";
    wrapper.textContent = label;
    const control = document.createElement("input");
    Object.assign(control, {name, type, value, required: true}, options);
    wrapper.append(control);
    fields.append(wrapper);
  }

  function action(label, handler, style = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = style ? "btn " + style : "btn";
    button.textContent = label;
    button.addEventListener("click", handler);
    actions.append(button);
  }

  function reset() {
    fields.replaceChildren();
    actions.replaceChildren();
    error.textContent = "";
  }

  function show() {
    if (!dialog.open) dialog.showModal();
  }

  async function save(change) {
    if (busy || !collection) return;
    if (!online) {
      error.textContent = "Reconnect to save your change.";
      return;
    }

    busy = true;
    for (const button of actions.querySelectorAll("button")) button.disabled = true;
    error.textContent = "";
    const table = selected;
    const target = collection;
    const ref = table ? target.doc(table.id) : target.doc();
    try {
      await target.firestore.runTransaction(async transaction => {
        if (table) {
          const snapshot = await transaction.get(ref);
          if (!snapshot.exists || (snapshot.data().revision || 0) !== (table.revision || 0)) {
            throw new Error("This table changed. Close it and open it again.");
          }
        }
        const patch = change(table);
        transaction.set(ref, {...patch, revision: (table?.revision || 0) + 1}, {merge: true});
      });
      if (collection === target) dialog.close();
    } catch (failure) {
      error.textContent = failure.code ? "Couldn't save. Check your connection and Seating access." : failure.message;
    } finally {
      busy = false;
      for (const button of actions.querySelectorAll("button")) button.disabled = false;
    }
  }

  function renderPlacement() {
    placementBar.hidden = !placement;
    floor.classList.toggle("placing", !!placement);
    floor.tabIndex = placement ? 0 : -1;
    let marker = floor.querySelector(".seat-placement-marker");
    if (!placement) { marker?.remove(); return; }
    if (!marker) {
      marker = document.createElement("span");
      marker.className = "seat-placement-marker";
      marker.setAttribute("aria-hidden", "true");
      floor.append(marker);
    }
    marker.style.left = placement.x / 10 + "%";
    marker.style.top = placement.y / 6.6 + "%";
  }

  function beginPlacement(table, values, position) {
    if (!online || !permissions?.isOwner) return;
    dialog.close();
    placement = {table, values, x: position?.mapX ?? table?.x ?? 500, y: position?.mapY ?? table?.y ?? 330};
    byId("seatPlacementMessage").textContent =
      "Tap the map to choose a spot, or use the arrow keys and press Enter.";
    renderPlacement();
    floor.focus({preventScroll: true});
  }

  function endPlacement() {
    placement = null;
    renderPlacement();
  }

  function setPosition(x, y) {
    const {width, height} = placement.table || defaultSize;
    placement.x = Math.round(Math.max(width / 2, Math.min(1000 - width / 2, x)));
    placement.y = Math.round(Math.max(height / 2, Math.min(660 - height / 2, y)));
    renderPlacement();
  }

  function overlaps(table, x, y) {
    const {width, height} = table || defaultSize;
    return layoutTables().some(other => !other.removed && other.x != null &&
      (!table || other.id !== table.id) && Math.abs(x - other.x) < (width + other.width) / 2
      && Math.abs(y - other.y) < (height + other.height) / 2);
  }

  function choosePosition() {
    const {table, values, x, y} = placement;
    if (overlaps(table, x, y)) {
      byId("seatPlacementMessage").textContent = "That spot overlaps a table. Choose another spot.";
      return;
    }
    endPlacement();
    editLayout(table, {mapX: x, mapY: y}, values);
  }

  function editLayout(table, position = null, values = null) {
    selected = table;
    reset();
    byId("seatTitle").textContent = table?.removed ? "Restore " + table.label : table ? "Edit " + table.label : "Add table";
    input("label", "Table name or number", "text", values?.label ?? table?.label ?? "", {maxLength: 24});
    input("seats", "Seats", "number", values?.seats ?? table?.seats ?? 4, {min: 1, max: 40});
    const readFields = () => {
      const data = new FormData(form);
      return {label: String(data.get("label")).trim(), seats: Number(data.get("seats"))};
    };
    action("Choose position on map", () => beginPlacement(table, readFields(), position));
    action(table?.removed ? "Restore and save" : "Save table", () => {
      if (!form.reportValidity()) return;
      const {label, seats} = readFields();
      if (!label || layoutTables().some(other => !other.removed && (!table || other.id !== table.id)
        && plannedNumber(other.label).toLowerCase() === plannedNumber(label).toLowerCase())) {
        error.textContent = "Use a unique table name or number.";
        return;
      }
      const x = position?.mapX ?? table?.x;
      const y = position?.mapY ?? table?.y;
      if ((position || table?.removed) && x != null && overlaps(table, x, y)) {
        error.textContent = "That spot overlaps a table. Choose another position on the map.";
        return;
      }
      const patch = {label, seats, row: table?.row ?? 1, column: table?.column ?? 1, ...position};
      if (table?.number) patch.planNumber = table.number;
      if (table?.removed) patch.removed = false;
      save(() => patch);
    }, "primary");
    show();
  }

  function confirmDelete(table) {
    reset();
    byId("seatTitle").textContent = "Delete " + table.label + "?";
    const message = document.createElement("p");
    message.textContent = "This removes the table from the live floor plan. You can restore it from Deleted tables.";
    fields.append(message);
    action("Delete table", () => save(() => ({removed: true, ...(table.number ? {planNumber: table.number} : {})})), "danger");
  }

  const canOperate = () => permissions?.canWrite || permissions?.rosterSeating;

  function open(table) {
    selected = table;
    reset();
    byId("seatTitle").textContent = table.label + " · " + table.seats + " seats";
    if (table.seatedAt) {
      const detail = document.createElement("p");
      detail.textContent = "Seated at " + clock.format(table.seatedAt.toDate());
      fields.append(detail);
      if (online && canOperate()) action("Clear table", () => save(current => ({
        seatedAt: null, lastDurationMs: Math.max(0, Date.now() - current.seatedAt.toMillis())
      })));
    } else {
      if (table.lastDurationMs != null) {
        const detail = document.createElement("p");
        detail.textContent = "Last seating · " + duration(table.lastDurationMs);
        fields.append(detail);
      }
      if (online && canOperate()) {
        action(table.reservedFor ? "Seat reservation" : "Seat guests", () => save(() => ({
          seatedAt: firebase.firestore.FieldValue.serverTimestamp(), reservedFor: null
        })));
        if (table.reservedFor) action("Cancel reservation", () => save(() => ({reservedFor: null})));
        action(table.reservedFor ? "Change time" : "Reserve table", () => {
          reset();
          byId("seatTitle").textContent = "Reserve " + table.label;
          input("time", "Booking time (Cape Town)", "time", table.reservedFor ?? "");
          action("Save reservation", () => {
            if (form.reportValidity()) save(() => ({reservedFor: new FormData(form).get("time")}));
          });
        });
      }
    }
    if (online && permissions.isOwner) {
      action("Edit table layout", () => editLayout(table));
      action("Delete table", () => confirmDelete(table), "danger");
    }
    show();
  }

  form.addEventListener("submit", event => event.preventDefault());
  byId("seatAdd").addEventListener("click", () => beginPlacement(null));
  byId("seatCancelPlacement").addEventListener("click", endPlacement);
  floor.addEventListener("click", event => {
    if (!placement) return;
    const bounds = floor.getBoundingClientRect();
    setPosition((event.clientX - bounds.left) * 1000 / bounds.width, (event.clientY - bounds.top) * 660 / bounds.height);
    choosePosition();
  });
  floor.addEventListener("keydown", event => {
    if (!placement || event.target !== floor) return;
    const arrows = {ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10]};
    if (event.key === "Escape") endPlacement();
    else if (event.key === "Enter") choosePosition();
    else if (arrows[event.key]) {
      const [dx, dy] = arrows[event.key];
      setPosition(placement.x + dx, placement.y + dy);
    } else return;
    event.preventDefault();
  });
  byId("seatClose").addEventListener("click", () => { if (!busy) dialog.close(); });
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });

  function init(backend) {
    permissions = backend.user;
    collection = backend.db.collection("seatingTables");
    render();
    status.textContent = "Connecting to the seating map…";
    const target = collection;
    unsubscribe = target.onSnapshot({includeMetadataChanges: true}, snapshot => {
      if (target !== collection) return;
      online = !snapshot.metadata.fromCache;
      if (!online && placement) endPlacement();
      if (!online && !permissions.isOwner) {
        tables = [];
        if (dialog.open) dialog.close();
        status.textContent = "Connecting to verify seating access…";
        render();
        return;
      }
      tables = snapshot.docs.map(doc => ({id: doc.id, ...doc.data({serverTimestamps: "estimate"})}))
        .sort((a, b) => a.row - b.row || a.column - b.column);
      status.textContent = online
        ? (tables.some(table => !table.removed) ? "Live" : "No tables set up yet.")
        : "Reconnecting. The map may show older table statuses.";
      render();
    }, failure => {
      if (target !== collection) return;
      online = false;
      if (dialog.open) dialog.close();
      endPlacement();
      tables = [];
      status.textContent = failure.code === "permission-denied"
        ? "Seating access is unavailable. Ask the Hub owner to check Firebase permissions."
        : "The seating map stopped updating. Reload the Hub to reconnect.";
      render();
    });
    timer = setInterval(refreshTimers, 1000);
  }

  function stop() {
    unsubscribe?.();
    unsubscribe = null;
    clearInterval(timer);
    collection = permissions = selected = null;
    online = false;
    tables = [];
    endPlacement();
    if (dialog.open) dialog.close();
    reset();
    floor.replaceChildren();
    byId("seatExtra").replaceChildren();
  }

  window.OM_SEATING = {init, render, stop};
})();
