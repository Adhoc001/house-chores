/* =========================================================
   Backend — where data is saved
   - LocalBackend: demo mode, this browser only (localStorage)
   - CloudBackend: Firebase (Google sign-in + Firestore realtime sync)

   Firestore layout:
     households/home                 { members:[email,email], people:[name,name], rooms:[...], chores:[...] }
     households/home/days/YYYY-MM-DD { choreId: { by: 0|1, at: timestamp }, ... }
     households/home/tasks/{id}      "Others" to-dos  { name, created, by, deadline, firstDeadline, extended, done:{by,at}|null }
     households/home/groceries/{id}  { name, qty, created, by, bought:{by,at}|null }
     households/home/projects/{id}   { name, started, status: planned|progress|hold|done, doneOn, notes, created, by }
     households/home/presence/0|1    { at: serverTimestamp, active: bool }   (last time each person had the site open)
     households/home/finance/config|YYYY-MM   salary & bills (person 1 only — see finance.js)

   The app (app.js) owns the in-memory state (rooms, chores, people, log).
   It updates that state first (instant UI) and then asks the backend to save.
   ========================================================= */

const HOUSEHOLD_ID = "home";
const FIREBASE_VERSION = "10.12.2";

const Store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem("chores:" + key)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) { localStorage.setItem("chores:" + key, JSON.stringify(value)); },
};

/* ---------- Starter rooms & chores (used the first time) ---------- */
function defaultHome(created) {
  const rooms = [
    { id: "master", icon: "👶", name: "Qillian Room" },
    { id: "bedroom", icon: "🛏️", name: "Bedroom" },
    { id: "living", icon: "🛋️", name: "Living Room" },
    { id: "cr1", icon: "🚽", name: "CRQ" },
    { id: "cr2", icon: "🚿", name: "CRV" },
    { id: "lutuan", icon: "🍳", name: "Dirty Kitchen" },
    { id: "entry", icon: "🚪", name: "Entryway" },
  ];
  const chores = [
    { room: "master", icon: "🛏️", name: "Make the bed", freq: "daily" },
    { room: "master", icon: "🧺", name: "Change bedsheets", freq: "weekly", day: 6 },
    { room: "master", icon: "🪶", name: "Dust furniture", freq: "weekly", day: 3 },
    { room: "bedroom", icon: "🛌", name: "Make the bed", freq: "daily" },
    { room: "bedroom", icon: "🧹", name: "Sweep floor", freq: "weekly", day: 4 },
    { room: "living", icon: "🧸", name: "Tidy up", freq: "daily" },
    { room: "living", icon: "🌱", name: "Water plants", freq: "daily" },
    { room: "living", icon: "🧹", name: "Vacuum / sweep", freq: "weekly", day: 3 },
    { room: "cr1", icon: "🧽", name: "Clean toilet", freq: "weekly", day: 6 },
    { room: "cr1", icon: "🧻", name: "Refill tissue & soap", freq: "weekly", day: 1 },
    { room: "cr2", icon: "🧽", name: "Clean toilet", freq: "weekly", day: 0 },
    { room: "cr2", icon: "🪣", name: "Scrub floor", freq: "weekly", day: 0 },
    { room: "lutuan", icon: "🍽️", name: "Wash dishes", freq: "daily" },
    { room: "lutuan", icon: "🧴", name: "Wipe counters", freq: "daily" },
    { room: "lutuan", icon: "🗑️", name: "Take out trash", freq: "daily" },
    { room: "lutuan", icon: "🧊", name: "Clean fridge", freq: "weekly", day: 5 },
    { room: "entry", icon: "🧹", name: "Sweep entryway", freq: "daily" },
    { room: "entry", icon: "👟", name: "Arrange shoes", freq: "weekly", day: 1 },
  ].map((c, i) => ({ id: "c" + i, created, ...c }));
  return { rooms, chores };
}

/* ---------- One-time room rename (Dec 2026) ----------
   Only touches a room if it still has its original starter name/emoji,
   so anything you've edited yourself is left alone. Room ids stay the same,
   so every chore and all history stay attached. */
const ROOM_RENAMES = {
  master: { from: ["Master's Bedroom", "🛏️"], to: ["Qillian Room", "👶"] },
  bedroom: { from: ["Bedroom", "🧸"], to: ["Bedroom", "🛏️"] },
  cr1: { from: ["CR 1", "🚽"], to: ["CRQ", "🚽"] },
  cr2: { from: ["CR 2", "🚿"], to: ["CRV", "🚿"] },
  lutuan: { from: ["Lutuan", "🍳"], to: ["Dirty Kitchen", "🍳"] },
};
function renameRooms(list) {
  return list.map((r) => {
    const m = ROOM_RENAMES[r.id];
    if (!m) return r;
    const name = r.name === m.from[0] ? m.to[0] : r.name;
    const icon = r.icon === m.from[1] ? m.to[1] : r.icon;
    return { ...r, name, icon };
  });
}

const cloudConfigured = () =>
  !!window.FIREBASE_CONFIG && !!FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.startsWith("PASTE");

/* =========================================================
   Demo mode — this browser only
   ========================================================= */
const LocalBackend = {
  mode: "local",
  start(app) {
    let r = Store.get("rooms", null), c = Store.get("chores", null);
    let l = Store.get("log", {}), p = Store.get("people", ["Me", "Wife"]);
    if (!r || !c || c.some((x) => !x.room)) ({ rooms: r, chores: c, log: l } = demoData());
    if (!Store.get("roomsV2", false)) { r = renameRooms(r); Store.set("roomsV2", true); }
    app.onConfig({ rooms: r, chores: c, people: p });
    app.onLog(l);
    app.onTasks(Store.get("tasks", []));
    app.onProjects(Store.get("projects", []));
    app.onGroceries(Store.get("groceries", []));
    app.onFinance(Store.get("finance", { config: { salary: 0, paydays: [15, 30], bills: [] }, months: {} }));
    app.onUser({ index: Store.get("me", 0) });
    this.saveConfig(); this.setEntry();
  },
  saveConfig() { Store.set("rooms", rooms); Store.set("chores", chores); Store.set("people", people); },
  setEntry() { Store.set("log", log); },
  async clearHistory() { log = {}; Store.set("log", log); },
  setMe(i) { Store.set("me", i); },
  saveTask() { Store.set("tasks", tasks); },
  deleteTask() { Store.set("tasks", tasks); },
  saveProject() { Store.set("projects", projects); },
  saveGrocery() { Store.set("groceries", groceries); },
  deleteGrocery() { Store.set("groceries", groceries); },
  deleteProject() { Store.set("projects", projects); },
  saveFinance() { Store.set("finance", finance); },
  resetDemo() { const d = demoData(); rooms = d.rooms; chores = d.chores; log = d.log; people = ["Me", "Wife"]; tasks = []; projects = []; groceries = [];
    this.saveConfig(); this.setEntry(); this.saveTask(); this.saveProject(); this.saveGrocery(); },
};

// sample rooms/chores + 60 days of random history, so the demo has something to show
function demoData() {
  const start = keyOf(addDays(today(), -60));
  const { rooms: r, chores: c } = defaultHome(start);
  const l = {};
  for (let i = 60; i >= 1; i--) {
    const d = addDays(today(), -i), k = keyOf(d);
    for (const ch of c) {
      if (ch.freq === "weekly" && ch.day !== d.getDay()) continue;
      if (Math.random() < 0.82) {
        const at = new Date(d);
        at.setHours(7 + Math.floor(Math.random() * 14), Math.floor(Math.random() * 60));
        (l[k] ??= {})[ch.id] = { by: Math.random() < 0.5 ? 0 : 1, at: at.getTime() };
      }
    }
  }
  return { rooms: r, chores: c, log: l };
}

/* =========================================================
   Cloud mode — Firebase
   ========================================================= */
const CloudBackend = {
  mode: "cloud",
  fs: null, authApi: null, auth: null, db: null, hh: null, unsubs: [], presence: null,

  async start(app) {
    this.app = app;
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
    const [appMod, authApi, fs] = await Promise.all([
      import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js"),
    ]);
    this.fs = fs; this.authApi = authApi;
    const fbApp = appMod.initializeApp(FIREBASE_CONFIG);
    this.auth = authApi.getAuth(fbApp);
    // offline cache: the list still opens (and saves) with no signal, then syncs when back online
    try {
      this.db = fs.initializeFirestore(fbApp, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    } catch { this.db = fs.getFirestore(fbApp); }
    this.hh = fs.doc(this.db, "households", HOUSEHOLD_ID);
    authApi.onAuthStateChanged(this.auth, (user) => this.onAuth(user));
  },

  async signIn() {
    const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = this.authApi;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(this.auth, provider); }
    catch (e) {
      if (["auth/popup-blocked", "auth/operation-not-supported-in-environment"].includes(e.code)) return signInWithRedirect(this.auth, provider);
      if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") this.app.onAuthState("error", e.message);
    }
  },
  async signOut() {
    // mark offline, but don't hang sign-out if there's no connection
    if (this.presence) await Promise.race([this.presence.beat(false), new Promise((r) => setTimeout(r, 1500))]);
    return this.authApi.signOut(this.auth);
  },

  stopListening() {
    this.unsubs.forEach((u) => u()); this.unsubs = [];
    if (this.presence) { this.presence.stop(); this.presence = null; }
  },

  // "Last seen": save a heartbeat while the site is open, and listen for the other person's
  startPresence(index) {
    const { doc, setDoc, onSnapshot, collection, serverTimestamp } = this.fs;
    const ref = doc(this.hh, "presence", String(index));
    const visible = () => document.visibilityState === "visible";
    const beat = (active) => setDoc(ref, { at: serverTimestamp(), active }).catch(() => {});
    const onVis = () => beat(visible());
    const onHide = () => beat(false);
    const timer = setInterval(() => { if (visible()) beat(true); }, 15000);   // keeps "online" accurate to ~30s
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    const unsub = onSnapshot(collection(this.hh, "presence"), (qs) => {
      const p = {};
      qs.forEach((d) => {
        const v = d.data({ serverTimestamps: "estimate" });
        if (v.at) p[d.id] = { at: v.at.toMillis(), active: !!v.active };
      });
      this.app.onPresence(p);
    }, () => {});
    beat(visible());
    this.presence = {
      beat,
      stop() {
        clearInterval(timer); unsub();
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("pagehide", onHide);
      },
    };
  },

  onAuth(user) {
    this.stopListening();
    if (!user) { this.app.onAuthState("signed-out"); return; }
    this.app.onAuthState("loading");
    const { onSnapshot, setDoc, updateDoc, arrayUnion } = this.fs;
    const email = (user.email || "").toLowerCase();
    const firstName = (user.displayName || email.split("@")[0]).split(" ")[0];
    let listeningDays = false;

    const denied = (err) => {
      this.stopListening();
      if (err.code === "permission-denied") this.app.onAuthState("denied", user.email);
      else this.app.onAuthState("error", err.message);
    };

    this.unsubs.push(onSnapshot(this.hh, async (snap) => {
      if (!snap.exists()) {
        // very first sign-in: create the household with the starter rooms & chores
        const home = defaultHome(keyOf(today()));
        await setDoc(this.hh, { members: [email], people: [firstName, "Partner"], ...home }).catch(denied);
        return;
      }
      const data = snap.data();
      const members = data.members || [];
      let index = members.indexOf(email);
      if (index < 0) {
        if (members.length >= 2) { this.app.onAuthState("full", user.email); return; }
        // second person joins: claim the second spot and use their first name
        const ppl = [...(data.people || ["Me", "Partner"])];
        ppl[members.length] = firstName;
        await updateDoc(this.hh, { members: arrayUnion(email), people: ppl }).catch(denied);
        return;
      }
      if (!data.roomsV2) {
        // one-time rename of the starter rooms; the snapshot fires again with the new names
        await updateDoc(this.hh, { rooms: renameRooms(data.rooms || []), roomsV2: true }).catch(denied);
        return;
      }
      this.app.onConfig({ rooms: data.rooms || [], chores: data.chores || [], people: data.people || ["Me", "Partner"] });
      this.app.onUser({ index, name: data.people?.[index], email: user.email, photo: user.photoURL });

      if (!listeningDays) {
        listeningDays = true;
        this.startPresence(index);
        const listen = (name, cb) => this.unsubs.push(onSnapshot(this.fs.collection(this.hh, name), (qs) => {
          const out = [];
          qs.forEach((d) => out.push({ ...d.data(), id: d.id }));
          cb(out);
        }, denied));
        listen("tasks", (l) => this.app.onTasks(l));
        listen("projects", (l) => this.app.onProjects(l));
        listen("groceries", (l) => this.app.onGroceries(l));
        // finance is private to person 1 (the rules block person 2 from reading it)
        if (index === 0) listen("finance", (l) => {
          const f = { config: { salary: 0, paydays: [15, 30], bills: [] }, months: {} };
          for (const { id, ...d } of l) {
            if (id === "config") f.config = { ...f.config, ...d };
            else f.months[id] = d;
          }
          this.app.onFinance(f);
        });
        this.unsubs.push(onSnapshot(this.fs.collection(this.hh, "days"), { includeMetadataChanges: true }, (qs) => {
          const l = {};
          qs.forEach((d) => { const v = d.data(); if (Object.keys(v).length) l[d.id] = v; });
          this.app.onLog(l);
          this.app.onSync(qs.metadata.fromCache ? "offline" : qs.metadata.hasPendingWrites ? "saving" : "live");
        }, denied));
      }
    }, denied));
  },

  saveConfig() {
    return this.fs.setDoc(this.hh, { rooms, chores, people }, { merge: true }).catch((e) => this.app.onAuthState("error", e.message));
  },
  saveTask(t) { return this.saveDoc("tasks", t); },
  deleteTask(id) { return this.removeDoc("tasks", id); },
  saveProject(p) { return this.saveDoc("projects", p); },
  deleteProject(id) { return this.removeDoc("projects", id); },
  saveGrocery(g) { return this.saveDoc("groceries", g); },
  deleteGrocery(id) { return this.removeDoc("groceries", id); },
  saveFinance(key, data) { return this.saveDoc("finance", { id: key, ...data }); },
  saveDoc(col, item) {
    const { id, ...data } = item;
    return this.fs.setDoc(this.fs.doc(this.hh, col, id), data).catch((e) => this.app.onAuthState("error", e.message));
  },
  removeDoc(col, id) {
    return this.fs.deleteDoc(this.fs.doc(this.hh, col, id)).catch((e) => this.app.onAuthState("error", e.message));
  },
  setEntry(k, id, entry) {
    const { doc, setDoc, deleteField } = this.fs;
    const ref = doc(this.hh, "days", k);
    // merge so two people checking different chores at the same moment never overwrite each other
    return setDoc(ref, { [id]: entry ?? deleteField() }, { merge: true }).catch((e) => this.app.onAuthState("error", e.message));
  },
  async clearHistory() {
    const { getDocs, collection, writeBatch } = this.fs;
    const qs = await getDocs(collection(this.hh, "days"));
    for (let i = 0; i < qs.docs.length; i += 400) {
      const b = writeBatch(this.db);
      qs.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  },
};
