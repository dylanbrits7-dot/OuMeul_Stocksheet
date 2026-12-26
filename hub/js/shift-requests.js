(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const collection = "rosterShiftRequests";
  const department = r => r.department === "bar" ? "Bar" : "Waiters";
  const title = r => r.date + " · " + r.slot + " " + (r.index + 1);
  const availability = r => r.kind === "available" ? "Can work" : "Can’t work";
  function line(parent, text) {
    const p = document.createElement("p");
    p.textContent = text;
    parent.append(p);
    return p;
  }
  function owner(backend) {
    const inbox = el("requestInbox"), notice = el("requestNotice");
    const ref = backend.db.collection(collection);
    notice.onclick = () => {
      document.querySelector('.tabs [data-tab="roster"]').click();
      el("ownerShiftRequests").scrollIntoView({block:"start"});
    };
    ref.where("status", "==", "pending").onSnapshot(snap => {
      const docs = snap.docs.slice().sort((a,b) => (a.data().createdAt?.toMillis() || 0) - (b.data().createdAt?.toMillis() || 0));
      inbox.replaceChildren();
      el("ownerShiftRequests").hidden = notice.hidden = !docs.length;
      notice.textContent = docs.length + " pending shift request" + (docs.length === 1 ? "" : "s");
      docs.forEach(doc => {
        const r = doc.data(), group = document.createElement("article");
        line(group, department(r) + " · " + r.name + " · " + title(r) + " · " + availability(r));
        line(group, r.reason);
        const feedback = line(group, "");
        for (const [label,status] of [["Confirm","confirmed"],["Decline","declined"]]) {
          const button = document.createElement("button");
          button.className = "btn"; button.textContent = label;
          button.onclick = async () => {
            const buttons = group.querySelectorAll("button");
            buttons.forEach(b => b.disabled = true);
            try {
              await backend.db.runTransaction(async tx => {
                const current = await tx.get(doc.ref);
                if (current.data()?.status !== "pending") throw new Error("Already reviewed");
                tx.update(doc.ref, {status, reviewedAt:firebase.firestore.FieldValue.serverTimestamp(), reviewedBy:backend.user.id});
              });
            } catch { feedback.textContent = "Couldn’t save the decision. Check your connection and try again."; buttons.forEach(b => b.disabled = false); }
          };
          group.append(button);
        }
        inbox.append(group);
      });
    }, () => {
      notice.hidden = true; inbox.replaceChildren();
      el("ownerShiftRequests").hidden = false;
      line(inbox, "The request inbox is unavailable. Check Firestore access for shift requests.");
    });
  }

  function staff(backend, week, bar) {
    const dialog = el("requestDialog"), form = el("requestForm"), list = el("myShiftRequests");
    const grid = el("sharedRosterDays"), hint = el("requestHint");
    let active = true, enabled = false, target, stopList;
    const ref = backend.db.collection(collection);
    function enable(value) {
      enabled = value && !backend.user.isOwner;
      hint.hidden = !enabled;
      if (!enabled) {
        if (dialog.open) dialog.close();
        stopList?.(); stopList = null; list.replaceChildren();
        return;
      }
      if (stopList) return;
      stopList = ref.where("uid","==",backend.user.id).where("week","==",week).onSnapshot(snap => {
        if (!active || !enabled) return;
        list.replaceChildren();
        const rows = snap.docs.map(doc => doc.data()).filter(r => (r.department === "bar") === bar);
        if (!rows.length) return;
        const heading = document.createElement("h3");
        heading.textContent = "My requests"; list.append(heading);
        rows.sort((a,b) => title(a).localeCompare(title(b))).forEach(r => {
          line(list, title(r) + " · " + availability(r) + " · " + r.status);
        });
      }, () => { if (active && enabled) list.textContent = "Couldn’t load your requests. Ask the owner to check shift request access."; });
    }
    function open(event) {
      const cell = event.target.closest("[data-request-date]");
      if (!enabled || !cell) return;
      target = {date:cell.dataset.requestDate, slot:cell.dataset.slot, index:Number(cell.dataset.index)};
      form.reset(); el("requestTitle").textContent = "Request · " + title(target);
      el("requestMessage").textContent = ""; dialog.showModal();
    }
    async function submit(event) {
      event.preventDefault();
      const reason = form.elements.reason.value.trim(), kind = form.elements.kind.value;
      if (!enabled || !target) return;
      if (!reason || !kind) { el("requestMessage").textContent = "Choose your availability and enter a reason."; return; }
      const button = form.querySelector('[type="submit"]');
      const row = {...target, uid:backend.user.id, name:backend.user.name, week, reason, kind, status:"pending"};
      if (bar) row.department = "bar";
      const key = [row.uid, (bar ? "bar-" : "") + week, row.date, row.slot, row.index].join("_");
      button.disabled = true;
      try {
        await ref.doc(key).set({...row,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
        if (active) dialog.close();
      } catch {
        if (active) el("requestMessage").textContent = "Couldn’t send this request. Check My requests for an existing request, or ask the owner to check access.";
      } finally { button.disabled = false; }
    }
    el("requestClose").onclick = () => dialog.close();
    grid.addEventListener("click", open); form.addEventListener("submit", submit);
    enable(false);
    return {enable, enabled:() => enabled, stop() {
      active = false; enable(false); grid.removeEventListener("click",open); form.removeEventListener("submit",submit);
    }};
  }
  window.OM_REQUESTS = {owner,staff};
})();
