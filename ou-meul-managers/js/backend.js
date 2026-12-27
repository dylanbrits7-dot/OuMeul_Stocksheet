/* Sign-in for the managers' dashboard. Same accounts and same Firebase project as the staff hub.
   Owners, and approved people with the Order tab, can open it. For tests, define window.OM_TEST_BACKEND. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const gate = (text, form) => { $("#gate").hidden = false; $("#app").hidden = true; $("#gateText").textContent = text; $("#login").hidden = !form; $("#gateOut").hidden = form; };
  const open = backend => { $("#gate").hidden = true; $("#app").hidden = false; window.OM_MANAGERS(backend); };
  if (window.OM_TEST_BACKEND) { open(window.OM_TEST_BACKEND()); return; }
  if (!window.firebase) { gate("Couldn't load the sign-in. Check your internet and reload.", false); return; }

  firebase.initializeApp(window.OM_FIREBASE_CONFIG);
  const auth = firebase.auth(), db = firebase.firestore();
  const out = async () => { await auth.signOut(); location.reload(); };
  const HELLO = "Sign in with your staff hub email and password.";
  $("#gateOut").onclick = out;
  $("#login").onsubmit = async e => {
    e.preventDefault();
    $("#gateText").textContent = "Signing in…";
    try { await auth.signInWithEmailAndPassword($("#email").value.trim(), $("#pass").value); }
    catch (x) {
      const c = x.code || "";
      gate(/network/.test(c) ? "No internet connection. Try again when you're online." : /too-many/.test(c) ? "Too many attempts. Wait a few minutes and try again."
        : "That email and password don't match. You can reset your password on the staff hub.", true);
    }
  };
  let access = null;
  auth.onAuthStateChanged(u => {
    if (!u) { gate(HELLO, true); return; }
    db.doc("users/" + u.uid).onSnapshot(s => {
      const d = s.data() || {}, owner = d.role === "owner";
      const ok = owner || (d.approved === true && (d.tabs || []).includes("order"));
      const now = JSON.stringify([ok, owner, !!d.readOnly]);
      if (access && access !== now) { location.reload(); return; }
      if (access) return;
      if (!ok) { gate("This dashboard is for managers. Ask the owner to tick the Order tab for you in Team.", false); return; }
      access = now;
      open({ db, signOut: out, user: { id: u.uid, name: d.name || u.email || "Manager", canWrite: owner || !d.readOnly, roster: owner || (d.tabs || []).includes("roster") } });
    }, () => gate("Couldn't load your account. Check your internet and reload.", false));
  });
})();
