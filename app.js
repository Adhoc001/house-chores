/* =========================================================
   Apartment-B3L13
   Data is saved through `Backend` (backend.js):
   Firebase when firebase-config.js is filled in, otherwise demo mode (this browser only).
   ========================================================= */

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* ---------- Date helpers ---------- */
const keyOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const fmtTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- State ---------- */
// rooms:  [{ id, name, icon }]
// chores: [{ id, room, name, icon, freq: "daily"|"weekly"|"once", day: 0-6, created: "YYYY-MM-DD" }]  ("once" = only on `date`, or its created day if no date)
// log:    { "YYYY-MM-DD": { choreId: { by: 0|1, at: timestamp } } }
// people: ["Me", "Wife"]
// tasks:    "Others" to-dos [{ id, name, created, by, deadline|null, firstDeadline|null, extended, done:{by,at}|null }]
// projects: [{ id, name, started:"YYYY-MM-DD", status, doneOn|null, notes, created, by }]
let rooms = [], chores = [], log = {}, people = ["Me", "Wife"];
// groceries: [{ id, name, qty, created, by, bought:{by,at}|null }]
let tasks = [], projects = [], groceries = [];
let me = 0;                             // which person is using this device (0 or 1)
let viewDate = today();                 // day shown on the checklist
let openRoom = null;                    // room being viewed (null = room grid; "@groceries" / "@others" / "@projects" = Planner boxes)
let calMonth = new Date(today().getFullYear(), today().getMonth(), 1);
const Backend = cloudConfigured() ? CloudBackend : LocalBackend;

const roomName = (id) => rooms.find((r) => r.id === id)?.name ?? "No room";

/* ---------- Core logic ---------- */
function isDue(c, date) {
  if (c.freq === "once") return keyOf(date) === (c.date || c.created);
  return c.freq === "daily" || c.day === date.getDay();
}
function dueOn(date) {
  const k = keyOf(date);
  return chores.filter((c) => c.created <= k && isDue(c, date));
}

function toggle(choreId) {
  const k = keyOf(viewDate);
  const day = (log[k] ??= {});
  const entry = day[choreId] ? null : { by: me, at: Date.now() };
  if (entry) day[choreId] = entry; else delete day[choreId];
  if (!Object.keys(day).length) delete log[k];
  renderToday();                          // update instantly…
  Backend.setEntry(k, choreId, entry);    // …then save (syncs to the other phone)
}

function dayScore(date) {
  const due = dueOn(date);
  const done = due.filter((c) => log[keyOf(date)]?.[c.id]).length;
  return { due: due.length, done };
}

function streak(chore) {
  let n = 0;
  let d = today();
  for (let i = 0; i < 730; i++, d = addDays(d, -1)) {
    const k = keyOf(d);
    if (k < chore.created) break;
    if (!isDue(chore, d)) continue;
    if (log[k]?.[chore.id]) n++;
    else if (i === 0) continue;   // today isn't over yet
    else break;
  }
  return n;
}

/* ---------- Render: who is using this device ---------- */
let myEmail = "";
function renderWho() {
  applyAccess();
  const el = document.getElementById("whoToggle");
  if (Backend.mode === "cloud") {
    // minimal: just a round initial; tap it for name, email, sync state and Sign out
    document.querySelector(".who-label").classList.add("hidden");
    el.classList.add("hidden");
    document.getElementById("userMenu").classList.remove("hidden");
    const name = people[me] || "";
    const btn = document.getElementById("avatarBtn");
    btn.className = `avatar p${me}`;
    btn.textContent = (name.trim()[0] || "?").toUpperCase();
    btn.title = name;
    document.getElementById("upName").textContent = name;
    document.getElementById("upEmail").textContent = myEmail;
    return;
  }
  el.innerHTML = people
    .map((p, i) => `<button class="p${i} ${i === me ? "active" : ""}" data-i="${i}">${esc(p)}</button>`)
    .join("");
}

/* ---------- Render: when the other person was last online ---------- */
let presence = {};                      // { "0": { at: ms, active: bool }, "1": {...} }
function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s} sec ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr${h > 1 ? "s" : ""} ${m % 60} min ago`;
  const d = new Date(ms);
  if (keyOf(d) === keyOf(addDays(today(), -1))) return `yesterday at ${fmtTime(ms)}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) + ` at ${fmtTime(ms)}`;
}
// short "last online" time: 45s ago · 12m ago · 3h ago · yesterday 1:41 AM · Dec 10
function agoShort(ms) {
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400 && keyOf(new Date(ms)) === keyOf(today())) return `${Math.floor(sec / 3600)}h ago`;
  if (keyOf(new Date(ms)) === keyOf(addDays(today(), -1))) return `yesterday ${fmtTime(ms)}`;
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}
const ONLINE_MS = 35000;                // heartbeat every 15s, so online within ~30s
function renderPresence() {
  const el = document.getElementById("partnerSeen");
  if (Backend.mode !== "cloud") { el.className = "partner-seen hidden"; return; }
  // person 1 (first to sign in) is the husband, person 2 is the wife
  const other = 1 - me, p = presence[other];
  const who = other === 1 ? "Wife" : "Husband";
  const online = !!p && p.active && Date.now() - p.at < ONLINE_MS;
  el.className = `partner-seen ${online ? "online" : ""}`;
  el.innerHTML = `<i class="light"></i><span>${who}</span>${online ? "" : `<span class="seen-time">${p ? agoShort(p.at) : "not yet"}</span>`}`;
  el.title = !p ? `${who} hasn't opened the app yet`
    : online ? `${who} is online` : `${who} was last online ${new Date(p.at).toLocaleString()}`;
}
setInterval(renderPresence, 5000);

/* ---------- Render: checklist for a day ---------- */
function renderToday() {
  const isToday = keyOf(viewDate) === keyOf(today());
  const diff = Math.round((today() - viewDate) / 86400000);
  document.getElementById("dayLabel").textContent =
    isToday ? "Today" : diff === 1 ? "Yesterday" : DAY_NAMES[viewDate.getDay()];
  document.getElementById("daySub").textContent =
    viewDate.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  document.getElementById("nextDay").disabled = isToday;
  document.getElementById("backToday").classList.toggle("hidden", isToday);

  const extra = ["@groceries", "@others", "@projects"].includes(openRoom) ? openRoom : null;
  document.querySelector("#view-today .day-nav").classList.toggle("hidden", !!extra);
  document.querySelector("#view-today .progress-card").classList.toggle("hidden", !!extra);
  document.getElementById("extraPanel").classList.toggle("hidden", !extra);
  if (extra) {
    document.getElementById("roomHeader").classList.remove("hidden");
    document.getElementById("roomGrid").classList.add("hidden");
    document.getElementById("choreList").classList.add("hidden");
    document.getElementById("backToday").classList.add("hidden");
    document.getElementById("roomTitle").textContent = { "@groceries": "🛒 Groceries", "@others": "📌 Others", "@projects": "🛠️ Projects" }[extra];
    keepTyping(document.getElementById("extraPanel"), { "@groceries": renderGroceries, "@others": renderOthers, "@projects": renderProjects }[extra]);
    return;
  }

  const entries = log[keyOf(viewDate)] || {};
  const room = openRoom && rooms.find((r) => r.id === openRoom);
  const due = dueOn(viewDate).filter((c) => !room || c.room === room.id);
  const done = due.filter((c) => entries[c.id]).length;
  const pct = due.length ? Math.round((done / due.length) * 100) : 0;
  document.getElementById("progressCount").textContent =
    `${room ? "" : "All rooms · "}${done} of ${due.length} done`;
  document.getElementById("progressPct").textContent = `${pct}%`;
  document.getElementById("progressFill").style.width = pct + "%";

  document.getElementById("roomHeader").classList.toggle("hidden", !room);
  document.getElementById("roomGrid").classList.toggle("hidden", !!room);
  document.getElementById("choreList").classList.toggle("hidden", !room);
  if (room) {
    document.getElementById("roomTitle").textContent = `${room.icon} ${room.name}`;
    renderChoreList(due, entries);
  } else {
    renderRoomGrid(entries);
  }
}

function renderRoomGrid(entries) {
  const dueToday = dueOn(viewDate);
  document.getElementById("roomGrid").innerHTML = rooms.map((r) => {
    const due = dueToday.filter((c) => c.room === r.id);
    const done = due.filter((c) => entries[c.id]).length;
    const pct = due.length ? (done / due.length) * 100 : 0;
    const cls = !due.length ? "idle" : done === due.length ? "full" : done ? "partial" : "";
    const count = !due.length ? "Nothing today" : done === due.length ? `All done ✓` : `${done} of ${due.length} done`;
    return `<button class="room-card ${cls}" data-room="${r.id}">
      <span class="r-icon">${esc(r.icon || "🏠")}</span>
      <span class="r-name">${esc(r.name)}</span>
      <span class="r-count">${count}</span>
      <span class="r-bar"><div style="width:${pct}%"></div></span>
    </button>`;
  }).join("") || `<p class="empty">No rooms yet — add some in the Chores tab.</p>`;
  document.getElementById("roomGrid").insertAdjacentHTML("beforeend", extraCards());
}

/* ---------- Others & Projects (not scheduled, so kept out of the completion rate) ---------- */
const STATUS = {
  planned: { label: "Planned", color: "#6b7389" },
  progress: { label: "In progress", color: "#0f7f7f" },
  hold: { label: "On hold", color: "#c25e00" },
  done: { label: "Done", color: "#1f8a4c" },
};
const TASK_COLORS = { done: "#1f8a4c", open: "#6b7389", overdue: "#d92d2d" };
const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
const fmtKey = (k) => fromKey(k).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const isOverdue = (t) => !t.done && t.deadline && t.deadline < keyOf(today());
const openTasks = () => tasks.filter((t) => !t.done).sort((a, b) =>
  (a.deadline ? 0 : 1) - (b.deadline ? 0 : 1) || (a.deadline || "").localeCompare(b.deadline || "") || a.created - b.created);
const doneTasks = () => tasks.filter((t) => t.done).sort((a, b) => b.done.at - a.done.at);
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let extendOpen = null, editProject = null;   // which item is showing its inline editor

function extraCards() {
  const open = tasks.filter((t) => !t.done), late = open.filter(isOverdue).length;
  const active = projects.filter((p) => p.status === "progress").length;
  const notDone = projects.filter((p) => p.status !== "done").length;
  const toBuy = groceries.filter((g) => !g.bought).length;
  return `<h3 class="grid-title">Planner</h3>
    <button class="room-card extra-card" data-room="@groceries">
      <span class="r-icon">🛒</span>
      <span class="r-name">Groceries</span>
      <span class="r-count">${toBuy ? plural(toBuy, "item") + " to buy" : "List is empty ✓"}</span>
    </button>
    <button class="room-card extra-card ${late ? "late" : ""}" data-room="@others">
      <span class="r-icon">📌</span>
      <span class="r-name">Others</span>
      <span class="r-count">${open.length ? plural(open.length, "thing") + " to do" : "Nothing to do ✓"}${late ? ` · <b class="late-text">${late} overdue</b>` : ""}</span>
    </button>
    <button class="room-card extra-card" data-room="@projects">
      <span class="r-icon">🛠️</span>
      <span class="r-name">Projects</span>
      <span class="r-count">${!projects.length ? "No projects yet" : active ? `${active} in progress` : `${notDone} not done`}${projects.length ? ` · ${projects.length} total` : ""}</span>
    </button>`;
}

// redraw a panel without losing what someone is in the middle of typing (data can arrive any time)
function keepTyping(panel, draw) {
  const keyOf_ = (el) => el.id || (el.dataset.f && el.closest("[data-project]") ? el.closest("[data-project]").dataset.project + ":" + el.dataset.f : null);
  const saved = {};
  panel.querySelectorAll("input, textarea, select").forEach((el) => { const k = keyOf_(el); if (k) saved[k] = el.value; });
  const active = document.activeElement && panel.contains(document.activeElement) ? keyOf_(document.activeElement) : null;
  const sel = active && "selectionStart" in document.activeElement ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  draw();
  panel.querySelectorAll("input, textarea, select").forEach((el) => { const k = keyOf_(el); if (k && k in saved) el.value = saved[k]; });
  if (active) {
    const el = [...panel.querySelectorAll("input, textarea, select")].find((x) => keyOf_(x) === active);
    if (el) { el.focus(); if (sel) try { el.setSelectionRange(...sel); } catch {} }
  }
}

function deadlineText(t) {
  if (!t.deadline) return `<span class="due none">No deadline</span>`;
  const n = daysBetween(keyOf(today()), t.deadline);
  const when = n === 0 ? "today" : n === 1 ? "tomorrow" : n > 1 ? `in ${n} days` : `${plural(-n, "day")} overdue`;
  const cls = n < 0 ? "late" : n <= 1 ? "soon" : "";
  return `<span class="due ${cls}">Due ${fmtKey(t.deadline)} · ${when}</span>`;
}

function renderOthers() {
  const open = openTasks(), done = doneTasks();
  const row = (t) => {
    const ext = t.extended ? ` · <span class="ext">extended ${t.extended}×${t.firstDeadline ? " (was " + fmtKey(t.firstDeadline) + ")" : ""}</span>` : "";
    const editor = extendOpen === t.id ? `
      <div class="extend-box">
        <span>Move deadline:</span>
        <button data-ext="1">+1 day</button><button data-ext="3">+3 days</button><button data-ext="7">+1 week</button>
        <input type="date" data-extdate value="${t.deadline || ""}" min="${keyOf(today())}" aria-label="Pick a new deadline" />
        ${t.deadline ? `<button data-ext="none">No deadline</button>` : ""}
      </div>` : "";
    return `<li class="task ${isOverdue(t) ? "late" : ""}" data-task="${t.id}">
      <button class="box" data-act="done" aria-label="Mark done"></button>
      <div class="info">
        <div class="name">${esc(t.name)}</div>
        <div class="meta">${deadlineText(t)}${ext} · added by ${esc(people[t.by] || "")}</div>
        ${editor}
      </div>
      <div class="task-btns">
        <button data-act="extend">${t.deadline ? "Extend" : "Set deadline"}</button>
        <button data-act="del" class="del" aria-label="Delete">✕</button>
      </div>
    </li>`;
  };
  const doneRow = (t) => `<li class="task done p${t.done.by}" data-task="${t.id}">
      <button class="box" data-act="undo" aria-label="Mark not done">✓</button>
      <div class="info">
        <div class="name">${esc(t.name)}</div>
        <div class="meta">✓ ${esc(people[t.done.by] || "")} · ${new Date(t.done.at).toLocaleDateString([], { month: "short", day: "numeric" })} at ${fmtTime(t.done.at)}${
          t.deadline ? (keyOf(new Date(t.done.at)) <= t.deadline ? " · on time" : " · late") : ""}</div>
      </div>
      <div class="task-btns"><button data-act="del" class="del" aria-label="Delete">✕</button></div>
    </li>`;

  document.getElementById("extraPanel").innerHTML = `
    <p class="panel-hint">Things to do soon with no fixed schedule. Add a deadline if you like, and extend it if you need more time.</p>
    <form id="taskForm" class="add-form">
      <input id="taskName" placeholder="What needs doing?" required />
      <label class="date-field"><span>Deadline (optional)</span><input id="taskDeadline" type="date" min="${keyOf(today())}" /></label>
      <button type="submit" class="primary">Add</button>
    </form>
    <h2 class="section-title">To do · ${open.length}</h2>
    <ul class="task-list">${open.map(row).join("") || `<li class="empty">Nothing to do 🎉</li>`}</ul>
    <h2 class="section-title">Done · ${done.length}</h2>
    <ul class="task-list">${done.map(doneRow).join("") || `<li class="empty">Nothing done yet</li>`}</ul>`;
}

function renderGroceries() {
  const need = groceries.filter((g) => !g.bought).sort((a, b) => a.created - b.created);
  const got = groceries.filter((g) => g.bought).sort((a, b) => b.bought.at - a.bought.at);
  const qty = (g) => (g.qty ? `<span class="qty">${esc(g.qty)}</span>` : "");
  const row = (g) => `<li class="task grocery" data-grocery="${g.id}">
      <button class="box" data-gact="buy" aria-label="Mark bought"></button>
      <div class="info"><div class="name">${esc(g.name)}${qty(g)}</div>
        <div class="meta">added by ${esc(people[g.by] || "")}</div></div>
      <div class="task-btns"><button data-gact="del" class="del" aria-label="Delete">✕</button></div>
    </li>`;
  const gotRow = (g) => `<li class="task grocery done p${g.bought.by}" data-grocery="${g.id}">
      <button class="box" data-gact="unbuy" aria-label="Put back on the list">✓</button>
      <div class="info"><div class="name">${esc(g.name)}${qty(g)}</div>
        <div class="meta">✓ ${esc(people[g.bought.by] || "")} · ${new Date(g.bought.at).toLocaleDateString([], { month: "short", day: "numeric" })} at ${fmtTime(g.bought.at)}</div></div>
      <div class="task-btns"><button data-gact="del" class="del" aria-label="Delete">✕</button></div>
    </li>`;
  document.getElementById("extraPanel").innerHTML = `
    <p class="panel-hint">Add what you need. Tick it when it's in the cart. Tap ✓ again to put it back on the list.</p>
    <form id="groceryForm" class="add-form">
      <input id="groceryName" placeholder="Item, e.g. Diapers" required />
      <input id="groceryQty" class="qty-input" placeholder="Qty, e.g. 2 packs" />
      <button type="submit" class="primary">Add</button>
    </form>
    <h2 class="section-title">To buy · ${need.length}</h2>
    <ul class="task-list">${need.map(row).join("") || `<li class="empty">Nothing to buy 🎉</li>`}</ul>
    <div class="section-row">
      <h2 class="section-title">Bought · ${got.length}</h2>
      ${got.length ? `<button class="clear-btn" data-gact="clear">Clear bought</button>` : ""}
    </div>
    <ul class="task-list">${got.map(gotRow).join("") || `<li class="empty">Nothing bought yet</li>`}</ul>`;
}

function projectDuration(p) {
  if (!p.started) return "";
  const end = p.status === "done" && p.doneOn ? p.doneOn : keyOf(today());
  const n = Math.max(0, daysBetween(p.started, end));
  if (p.status === "done") return n ? `took ${plural(n, "day")}` : "done the same day";
  return n ? `${plural(n, "day")} so far` : "started today";
}

function renderProjects() {
  const order = { progress: 0, hold: 1, planned: 2, done: 3 };
  const list = [...projects].sort((a, b) => order[a.status] - order[b.status] || (b.started || "").localeCompare(a.started || ""));
  const statusSel = (p) => `<select data-status aria-label="Status">${Object.entries(STATUS)
    .map(([k, v]) => `<option value="${k}" ${p.status === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>`;
  const card = (p) => {
    const st = STATUS[p.status] || STATUS.planned;
    if (editProject === p.id) return `<li class="project editing" data-project="${p.id}">
      <input data-f="name" value="${esc(p.name)}" aria-label="Project name" />
      <div class="proj-dates">
        <label><span>Started</span><input type="date" data-f="started" value="${p.started || ""}" /></label>
        ${p.status === "done" ? `<label><span>Done</span><input type="date" data-f="doneOn" value="${p.doneOn || ""}" /></label>` : ""}
      </div>
      <textarea data-f="notes" rows="3" placeholder="Notes">${esc(p.notes || "")}</textarea>
      <div class="proj-btns"><button class="primary" data-act="save">Save</button><button data-act="cancel">Cancel</button></div>
    </li>`;
    return `<li class="project" data-project="${p.id}" style="--st:${st.color}">
      <div class="proj-top">
        <div class="proj-name">${esc(p.name)}</div>
        <span class="status-pill">${st.label}</span>
      </div>
      <div class="proj-meta">
        <span>🟢 Started ${p.started ? fmtKey(p.started) : "—"}</span>
        ${p.status === "done" ? `<span>🏁 Done ${p.doneOn ? fmtKey(p.doneOn) : "—"}</span>` : ""}
        <span>⏱️ ${projectDuration(p)}</span>
      </div>
      ${p.notes ? `<p class="proj-notes">${esc(p.notes)}</p>` : ""}
      <div class="proj-btns">${statusSel(p)}<button data-act="edit">Edit</button><button data-act="del" class="del">Delete</button></div>
    </li>`;
  };
  document.getElementById("extraPanel").innerHTML = `
    <p class="panel-hint">House projects: when they started, where they're at, and when they were finished.</p>
    <form id="projectForm" class="add-form project-form">
      <input id="projName" placeholder="Project name, e.g. Paint Qillian Room" required />
      <label class="date-field"><span>Started</span><input id="projStart" type="date" value="${keyOf(today())}" /></label>
      <label class="date-field"><span>Status</span><select id="projStatus">${Object.entries(STATUS)
        .map(([k, v]) => `<option value="${k}" ${k === "progress" ? "selected" : ""}>${v.label}</option>`).join("")}</select></label>
      <textarea id="projNotes" rows="2" placeholder="Notes (optional)"></textarea>
      <button type="submit" class="primary">Add project</button>
    </form>
    <ul class="project-list">${list.map(card).join("") || `<li class="empty">No projects yet</li>`}</ul>`;
}

function bindExtraPanel() {
  const panel = document.getElementById("extraPanel");
  const findTask = (el) => tasks.find((t) => t.id === el.closest("[data-task]")?.dataset.task);
  const findProj = (el) => projects.find((p) => p.id === el.closest("[data-project]")?.dataset.project);
  const saveT = (t) => { renderToday(); Backend.saveTask(t); };
  const saveP = (p) => { renderToday(); Backend.saveProject(p); };
  const setDeadline = (t, k) => {
    if ((k || null) === (t.deadline || null)) { extendOpen = null; renderToday(); return; }
    if (t.deadline && k) { t.firstDeadline ??= t.deadline; t.extended = (t.extended || 0) + 1; }
    t.deadline = k || null; extendOpen = null; saveT(t);
  };

  panel.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "groceryForm") {
      const name = document.getElementById("groceryName").value.trim(); if (!name) return;
      const g = { id: newId("g"), name, qty: document.getElementById("groceryQty").value.trim(), created: Date.now(), by: me, bought: null };
      e.target.reset(); groceries.push(g); renderToday(); Backend.saveGrocery(g);
      document.getElementById("groceryName").focus();
    } else if (e.target.id === "taskForm") {
      const name = document.getElementById("taskName").value.trim(); if (!name) return;
      const t = { id: newId("t"), name, created: Date.now(), by: me, deadline: document.getElementById("taskDeadline").value || null,
        firstDeadline: null, extended: 0, done: null };
      e.target.reset(); tasks.push(t); saveT(t);
      document.getElementById("taskName").focus();
    } else if (e.target.id === "projectForm") {
      const name = document.getElementById("projName").value.trim(); if (!name) return;
      const status = document.getElementById("projStatus").value;
      const p = { id: newId("p"), name, started: document.getElementById("projStart").value || keyOf(today()), status,
        doneOn: status === "done" ? keyOf(today()) : null, notes: document.getElementById("projNotes").value.trim(), created: Date.now(), by: me };
      e.target.reset(); projects.push(p); saveP(p);
    }
  });

  panel.addEventListener("click", (e) => {
    const gb = e.target.closest("button[data-gact]");
    if (gb) {
      const act = gb.dataset.gact;
      if (act === "clear") {
        const got = groceries.filter((g) => g.bought);
        if (!confirm(`Remove ${plural(got.length, "bought item")} from the list?`)) return;
        groceries = groceries.filter((g) => !g.bought); renderToday();
        got.forEach((g) => Backend.deleteGrocery(g.id));
        return;
      }
      const g = groceries.find((x) => x.id === gb.closest("[data-grocery]")?.dataset.grocery); if (!g) return;
      if (act === "buy") { g.bought = { by: me, at: Date.now() }; renderToday(); Backend.saveGrocery(g); }
      else if (act === "unbuy") { g.bought = null; renderToday(); Backend.saveGrocery(g); }
      else if (act === "del") { groceries = groceries.filter((x) => x !== g); renderToday(); Backend.deleteGrocery(g.id); }
      return;
    }
    const b = e.target.closest("button[data-act], button[data-ext]"); if (!b) return;
    const t = findTask(b), p = findProj(b);
    if (t) {
      const act = b.dataset.act;
      if (b.dataset.ext) {
        if (b.dataset.ext === "none") return setDeadline(t, null);
        const base = t.deadline && t.deadline > keyOf(today()) ? fromKey(t.deadline) : today();
        return setDeadline(t, keyOf(addDays(base, Number(b.dataset.ext))));
      }
      if (act === "done") { t.done = { by: me, at: Date.now() }; extendOpen = null; saveT(t); }
      else if (act === "undo") { t.done = null; saveT(t); }
      else if (act === "extend") { extendOpen = extendOpen === t.id ? null : t.id; renderToday(); }
      else if (act === "del" && confirm(`Delete "${t.name}"?`)) {
        tasks = tasks.filter((x) => x !== t); renderToday(); Backend.deleteTask(t.id);
      }
    } else if (p) {
      const act = b.dataset.act, li = b.closest("[data-project]");
      if (act === "edit") { editProject = p.id; renderToday(); }
      else if (act === "cancel") { editProject = null; renderToday(); }
      else if (act === "save") {
        const f = (k) => li.querySelector(`[data-f="${k}"]`)?.value;
        p.name = f("name").trim() || p.name; p.started = f("started") || p.started; p.notes = f("notes").trim();
        if (p.status === "done") p.doneOn = f("doneOn") || p.doneOn;
        editProject = null; saveP(p);
      } else if (act === "del" && confirm(`Delete project "${p.name}"?`)) {
        projects = projects.filter((x) => x !== p); renderToday(); Backend.deleteProject(p.id);
      }
    }
  });

  panel.addEventListener("change", (e) => {
    if (e.target.matches("[data-extdate]")) { const t = findTask(e.target); if (t && e.target.value) setDeadline(t, e.target.value); }
    if (e.target.matches("[data-status]")) {
      const p = findProj(e.target); if (!p) return;
      p.status = e.target.value;
      p.doneOn = p.status === "done" ? (p.doneOn || keyOf(today())) : null;   // done date fills in automatically
      saveP(p);
    }
  });
}

function renderChoreList(due, entries) {
  const list = document.getElementById("choreList");
  if (!due.length) { list.innerHTML = `<li class="empty">No chores here for this day 🎉</li>`; return; }

  // unchecked first, then checked
  const sorted = [...due].sort((a, b) => !!entries[a.id] - !!entries[b.id]);
  list.innerHTML = sorted.map((c) => {
    const e = entries[c.id];
    const tag = c.freq === "weekly" ? `<span class="tag">weekly</span>` : c.freq === "once" ? `<span class="tag">one-time</span>` : "";
    const meta = e ? `✓ ${esc(people[e.by])} · ${fmtTime(e.at)}` : "Not done yet";
    return `<li class="chore ${e ? "done p" + e.by : ""}" data-id="${c.id}">
      <div class="box">${e ? "✓" : ""}</div>
      <div class="icon">${esc(c.icon || "•")}</div>
      <div class="info"><div class="name">${esc(c.name)}${tag}</div><div class="meta">${meta}</div></div>
    </li>`;
  }).join("");
}

/* ---------- Render: history calendar ---------- */
function renderHistory() {
  document.getElementById("monthLabel").textContent =
    calMonth.toLocaleDateString([], { month: "long", year: "numeric" });
  const now = today();
  document.getElementById("nextMonth").disabled =
    calMonth.getFullYear() === now.getFullYear() && calMonth.getMonth() === now.getMonth();

  const first = calMonth.getDay();
  const daysInMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
  let html = "";
  for (let i = 0; i < first; i++) html += `<div class="cal-day blank"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(calMonth.getFullYear(), calMonth.getMonth(), d);
    const k = keyOf(date);
    let cls = "", sub = "";
    if (date > now) cls = "future";
    else {
      const { due, done } = dayScore(date);
      if (due) {
        sub = `<small>${done}/${due}</small>`;
        if (k !== keyOf(now) || done) cls = done === due ? "full" : done ? "partial" : "none";
      }
    }
    if (k === keyOf(now)) cls += " today";
    html += `<button class="cal-day ${cls}" data-key="${k}">${d}${sub}</button>`;
  }
  document.getElementById("calendar").innerHTML = html;
}

/* ---------- Stats dashboard ---------- */
const VIZ = {
  person: ["#4f7cff", "#ff5fa2"],   // same colors the app uses for each person
  house: "#008300",                  // whole-household series (validated with both person colors)
  get houseTrack() {                 // lighter (or, in dark mode, darker) step of the same green for meter tracks
    return document.documentElement.dataset.theme === "dark" ? "#1c3a22" : "#dcefdc";
  },
};
const statsFilter = { range: "30", from: null, to: null, room: "all" };
const tableMode = {};                // chartId -> true when showing the table view
const fmtShort = (d) => d.toLocaleDateString([], { month: "short", day: "numeric" });
const fmtLong = (d) => d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
const pct = (v) => Math.round(v * 100) + "%";
const earliestKey = () => chores.reduce((m, c) => (c.created < m ? c.created : m), keyOf(today()));

function rangeBounds() {
  const t = today(), r = statsFilter.range;
  let start, end = t;
  if (/^\d+$/.test(r)) start = addDays(t, -(Number(r) - 1));
  else if (r === "week") start = addDays(t, -((t.getDay() + 6) % 7));
  else if (r === "month") start = new Date(t.getFullYear(), t.getMonth(), 1);
  else if (r === "lastmonth") { start = new Date(t.getFullYear(), t.getMonth() - 1, 1); end = new Date(t.getFullYear(), t.getMonth(), 0); }
  else if (r === "all") start = fromKey(earliestKey());
  else {
    start = fromKey(statsFilter.from); end = fromKey(statsFilter.to);
    if (start > end) [start, end] = [end, start];
    if (end > t) end = t;
  }
  const first = fromKey(earliestKey());          // don't show empty days before any chores existed
  if (start < first) start = first;
  if (end < start) end = start;
  return { start, end };
}

function collect(start, end) {
  const room = statsFilter.room, t = today();
  const days = [], perChore = {}, perRoom = {};
  const tot = { due: 0, done: 0, missed: 0, by: [0, 0], perfect: 0, activeDays: 0 };
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const entries = log[keyOf(d)] || {};
    const due = dueOn(d).filter((c) => room === "all" || c.room === room);
    const day = { date: new Date(d), due: due.length, done: 0, by: [0, 0] };
    for (const c of due) {
      const pc = (perChore[c.id] ??= { due: 0, done: 0, by: [0, 0] });
      const pr = (perRoom[c.room] ??= { due: 0, done: 0 });
      pc.due++; pr.due++;
      const e = entries[c.id];
      if (e) { day.done++; day.by[e.by]++; pc.done++; pc.by[e.by]++; pr.done++; }
    }
    tot.due += day.due; tot.done += day.done; tot.by[0] += day.by[0]; tot.by[1] += day.by[1];
    if (d < t) tot.missed += day.due - day.done;          // today isn't over, so not "missed" yet
    if (day.due) { tot.activeDays++; if (day.done === day.due) tot.perfect++; }
    days.push(day);
  }
  return { days, perChore, perRoom, tot };
}

// group days into weeks or months when the range is long, so lines stay readable
function bucketize(days) {
  const mode = days.length > 400 ? "month" : days.length > 62 ? "week" : "day";
  const map = new Map();
  for (const d of days) {
    const start = mode === "day" ? d.date
      : mode === "week" ? addDays(d.date, -((d.date.getDay() + 6) % 7))
      : new Date(d.date.getFullYear(), d.date.getMonth(), 1);
    const k = keyOf(start);
    const b = map.get(k) ?? { start, end: d.date, due: 0, done: 0, by: [0, 0] };
    b.end = d.date; b.due += d.due; b.done += d.done; b.by[0] += d.by[0]; b.by[1] += d.by[1];
    map.set(k, b);
  }
  const buckets = [...map.values()];
  const label = (b) => mode === "month" ? b.start.toLocaleDateString([], { month: "short" }) : fmtShort(b.start);
  const title = (b) => mode === "day"
    ? b.start.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
    : mode === "week" ? `Week of ${fmtShort(b.start)} – ${fmtShort(b.end)}`
    : b.start.toLocaleDateString([], { month: "long", year: "numeric" });
  return { mode, buckets, labels: buckets.map(label), titles: buckets.map(title) };
}

function renderFilters() {
  const sel = document.getElementById("fRoom");
  const cur = statsFilter.room;
  sel.replaceChildren(new Option("All rooms", "all"), ...rooms.map((r) => new Option(`${r.icon || ""} ${r.name}`, r.id)));
  sel.value = rooms.some((r) => r.id === cur) ? cur : "all";
  statsFilter.room = sel.value;
  const custom = statsFilter.range === "custom";
  document.querySelectorAll(".custom-date").forEach((el) => el.classList.toggle("hidden", !custom));
  const min = earliestKey(), max = keyOf(today());
  for (const id of ["fFrom", "fTo"]) Object.assign(document.getElementById(id), { min, max });
}

function kpiTile(label, value, delta) {
  const d = delta ? `<div class="kpi-delta ${delta.cls}">${delta.text}</div>` : `<div class="kpi-delta muted">&nbsp;</div>`;
  return `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${d}</div>`;
}
function delta(cur, prev, { upIsGood = true, unit = "", points = false, label }) {
  if (prev == null) return null;
  const diff = points ? Math.round((cur - prev) * 100) : cur - prev;
  if (diff === 0) return { cls: "muted", text: `No change vs ${label}` };
  const good = diff > 0 === upIsGood;
  return { cls: good ? "good" : "bad", text: `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)}${points ? " pts" : unit} vs ${label}` };
}

function renderStats() {
  renderFilters();
  const { start, end } = rangeBounds();
  const nDays = Math.round((end - start) / 86400000) + 1;
  const { days, perChore, perRoom, tot } = collect(start, end);
  const roomSel = statsFilter.room !== "all" ? rooms.find((r) => r.id === statsFilter.room) : null;

  document.getElementById("fSummary").textContent =
    `${fmtLong(start)} – ${fmtLong(end)} · ${nDays} day${nDays === 1 ? "" : "s"}${roomSel ? " · " + roomSel.name : ""}`;

  // previous period of equal length, for deltas
  const pEnd = addDays(start, -1), pStart = addDays(start, -nDays);
  const prev = statsFilter.range === "all" || keyOf(pEnd) < earliestKey() ? null : collect(pStart, pEnd).tot;
  const prevLabel = `previous ${nDays} day${nDays === 1 ? "" : "s"}`;
  const rate = tot.due ? tot.done / tot.due : 0;
  const prevRate = prev && prev.due ? prev.done / prev.due : null;

  document.getElementById("kpis").innerHTML = [
    kpiTile("Completion rate", tot.due ? pct(rate) : "—", prevRate != null && tot.due ? delta(rate, prevRate, { points: true, label: prevLabel }) : null),
    kpiTile("Chores completed", tot.done.toLocaleString(), prev ? delta(tot.done, prev.done, { label: prevLabel }) : null),
    kpiTile("Missed chores", tot.missed.toLocaleString(), prev ? delta(tot.missed, prev.missed, { upIsGood: false, label: prevLabel }) : null),
    kpiTile("Perfect days", `${tot.perfect}<span class="kpi-of"> / ${tot.activeDays}</span>`, prev ? delta(tot.perfect, prev.perfect, { label: prevLabel }) : null),
  ].join("");

  const { mode, buckets, labels, titles } = bucketize(days);
  const per = { day: "per day", week: "per week", month: "per month" }[mode];

  // 1. Completion rate over time
  document.getElementById("rateSub").textContent = `Done ÷ scheduled, ${per}`;
  drawOrTable("rateChart",
    (el) => Charts.line(el, {
      labels, tipTitles: titles, area: true, yMax: 1, yFormat: pct, ariaLabel: "Completion rate over time",
      series: [{ name: "Completion rate", color: VIZ.house, values: buckets.map((b) => (b.due ? b.done / b.due : null)) }],
      extraTip: (i) => [{ color: "transparent", label: "done of scheduled", value: `${buckets[i].done} / ${buckets[i].due}` }],
    }),
    [{ label: mode === "day" ? "Date" : mode === "week" ? "Week" : "Month" }, { label: "Done", align: "right" }, { label: "Scheduled", align: "right" }, { label: "Rate", align: "right" }],
    buckets.map((b, i) => [titles[i], String(b.done), String(b.due), b.due ? pct(b.done / b.due) : "—"]));

  // 2b. Others & Projects — their own donuts, never part of the completion rate
  const open = tasks.filter((t) => !t.done);
  Charts.donut(document.getElementById("othersChart"), [
    { name: "Done", value: tasks.length - open.length, color: TASK_COLORS.done },
    { name: "To do", value: open.filter((t) => !isOverdue(t)).length, color: TASK_COLORS.open },
    { name: "Overdue", value: open.filter(isOverdue).length, color: TASK_COLORS.overdue },
  ], { format: (v) => v.toLocaleString(), centerLabel: "to-dos", empty: "No to-dos yet. Add some in the Others box." });
  Charts.donut(document.getElementById("projectsChart"),
    Object.entries(STATUS).map(([k, v]) => ({ name: v.label, value: projects.filter((p) => p.status === k).length, color: v.color })),
    { format: (v) => v.toLocaleString(), centerLabel: "projects", empty: "No projects yet. Add some in the Projects box." });

  // 3. Completion by room (or by chore when one room is selected)
  const roomCard = document.getElementById("roomChart").closest(".viz-card");
  roomCard.querySelector("h3").textContent = roomSel ? `Completion by chore · ${roomSel.name}` : "Completion by room";
  const meterRows = (roomSel
    ? chores.filter((c) => c.room === roomSel.id && perChore[c.id]).map((c) => ({ name: c.name, ...perChore[c.id] }))
    : rooms.filter((r) => perRoom[r.id]).map((r) => ({ name: r.name, ...perRoom[r.id] }))
  ).map((r) => ({ name: r.name, value: r.due ? r.done / r.due : null, detail: `${r.done} of ${r.due} done`, done: r.done, due: r.due }))
   .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  drawOrTable("roomChart",
    (el) => Charts.meters(el, meterRows, { color: VIZ.house, track: VIZ.houseTrack }),
    [{ label: roomSel ? "Chore" : "Room" }, { label: "Done", align: "right" }, { label: "Scheduled", align: "right" }, { label: "Rate", align: "right" }],
    meterRows.map((r) => [r.name, String(r.done), String(r.due), r.value == null ? "—" : pct(r.value)]));

  // 5. Chore breakdown table
  const rows = rooms.flatMap((r) => chores.filter((c) => c.room === r.id && perChore[c.id]).map((c) => {
    const s = perChore[c.id], v = s.due ? s.done / s.due : 0, st = streak(c);
    return [`${c.icon || ""} ${c.name}`, r.name, String(s.done), String(s.due),
      { text: pct(v), meter: v, color: VIZ.house, track: VIZ.houseTrack },
      st ? `🔥 ${st}` : "—"];
  }));
  Charts.table(document.getElementById("choreTable"),
    [{ label: "Chore" }, { label: "Room" }, { label: "Done", align: "right" }, { label: "Scheduled", align: "right" },
     { label: "Rate" }, { label: "Streak", align: "right" }],
    rows);

  // 6. Money (person 1 only)
  renderFinanceStats(start, end);
}

function drawOrTable(id, draw, columns, rows) {
  const el = document.getElementById(id);
  const btn = document.querySelector(`.viz-toggle[data-target="${id}"]`);
  if (btn) btn.textContent = tableMode[id] ? "Chart" : "Table";
  if (tableMode[id]) { el.classList.add("table-wrap"); Charts.table(el, columns, rows); }
  else { el.classList.remove("table-wrap"); draw(el); }
}

/* ---------- Render: manage chores & rooms ---------- */
let editRoom = null;                    // room being renamed in the Chores tab
function renderManage() {
  const roomSel = document.getElementById("newRoom");
  const keep = roomSel.value || openRoom;
  roomSel.innerHTML = rooms
    .map((r) => `<option value="${r.id}">${esc(r.icon || "")} ${esc(r.name)}</option>`).join("");
  if (keep && rooms.some((r) => r.id === keep)) roomSel.value = keep;
  document.getElementById("resetDemo").classList.toggle("hidden", Backend.mode === "cloud");

  document.getElementById("manageList").innerHTML = rooms.map((r) => {
    const inRoom = chores.filter((c) => c.room === r.id);
    if (!inRoom.length) return "";
    return `<li class="group-title"><span class="g-icon">${esc(r.icon || "🏠")}</span>${esc(r.name)}<span class="g-count">${inRoom.length} chore${inRoom.length === 1 ? "" : "s"}</span></li>` + inRoom.map((c) => `
    <li class="manage-item">
      <span>${esc(c.icon || "•")}</span>
      <span class="name">${esc(c.name)}<small class="when">${c.freq === "daily" ? "Every day" : c.freq === "once" ? "Only on " + (c.date || c.created) : "Every " + DAY_NAMES[c.day]}</small></span>
      <button data-del="${c.id}">Delete</button>
    </li>`).join("");
  }).join("") || `<li class="empty">No chores yet</li>`;

  document.getElementById("roomManageList").innerHTML = rooms.map((r) => editRoom === r.id ? `
    <li class="manage-item editing" data-room-edit="${r.id}">
      <input class="icon-input" data-f="icon" maxlength="2" value="${esc(r.icon || "")}" aria-label="Room emoji" />
      <input class="room-name-input" data-f="name" value="${esc(r.name)}" aria-label="Room name" />
      <button data-saveroom="${r.id}" class="save">Save</button>
      <button data-cancelroom="1" class="plain">Cancel</button>
    </li>` : `
    <li class="manage-item">
      <span>${esc(r.icon || "🏠")}</span>
      <span class="name">${esc(r.name)}</span>
      <span class="tag">${chores.filter((c) => c.room === r.id).length} chores</span>
      <button data-editroom="${r.id}" class="plain">Edit</button>
      <button data-delroom="${r.id}">Delete</button>
    </li>`).join("");

  for (const i of [0, 1]) {
    const inp = document.getElementById("name" + i);
    if (document.activeElement !== inp) inp.value = people[i] || "";   // don't overwrite while typing
  }
}

/* ---------- Navigation ---------- */
function show(view) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  ({ today: renderToday, history: renderHistory, stats: renderStats, chores: renderManage, finance: renderFinance })[view]();
  window.scrollTo(0, 0);
}

/* ---------- Access: person 2 can only change Groceries & Others ----------
   Person 1 (the first account that signed in) can change everything.
   Person 2 can look at every screen, but any tap on something that changes data
   outside Groceries and Others shows the "Access restricted" pop-up instead.
   (firestore.rules enforces the same thing on the server.) */
const canEditAll = () => me === 0;
const LOCKED = [
  "#choreList .chore",                                   // ticking chores off
  "#view-chores button", "#view-chores input", "#view-chores select", "#view-chores textarea",   // Chores tab
  "#projectForm", ".project-list button", ".project-list select", ".project-list input", ".project-list textarea",  // Projects
  '.tabbar [data-view="finance"]',                       // Finance tab: can't open it at all
].join(", ");
const isLocked = (el) => !canEditAll() && el instanceof Element && !!el.closest(LOCKED);

const NOTICE_TEXT = "You can only add or update items in <b>Groceries</b> and <b>Others</b>. All other sections are view-only.";
const NOTICE_FINANCE = "You can only add or update items in <b>Groceries</b> and <b>Others</b>. The Finance section is restricted to the account owner.";
function showNotice(el) {
  const m = document.getElementById("noticeModal");
  if (!m.classList.contains("hidden")) return;
  document.getElementById("noticeText").innerHTML = el?.closest?.('[data-view="finance"]') ? NOTICE_FINANCE : NOTICE_TEXT;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  m.classList.remove("hidden");
  document.getElementById("noticeOk").focus();
}
// Both people see the Finance tab and the money cards on Stats;
// person 2 gets the pop-up instead of opening the Finance tab
function applyAccess() {
  document.querySelector('.tabbar [data-view="finance"]').classList.remove("hidden");
  document.querySelectorAll(".fin-card").forEach((c) => c.classList.remove("hidden"));
  if (!canEditAll() && document.getElementById("view-finance").classList.contains("active")) show("today");
}
function hideNotice() { document.getElementById("noticeModal").classList.add("hidden"); }

function bindAccess() {
  // capture phase: runs before the normal handlers, so nothing changes
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  document.addEventListener("mousedown", (e) => { if (isLocked(e.target)) stop(e); }, true);   // no focus / no dropdown
  document.addEventListener("click", (e) => { if (isLocked(e.target)) { stop(e); showNotice(e.target); } }, true);
  document.addEventListener("focusin", (e) => { if (isLocked(e.target)) { e.target.blur(); showNotice(); } }, true);
  for (const type of ["submit", "change", "input"]) document.addEventListener(type, (e) => {
    if (isLocked(e.target)) { stop(e); showNotice(); }
  }, true);
  const m = document.getElementById("noticeModal");
  document.getElementById("noticeOk").onclick = hideNotice;
  m.addEventListener("click", (e) => { if (e.target === m) hideNotice(); });   // tap outside the card
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideNotice(); });
}

/* ---------- Events ---------- */
function bind() {
  document.querySelector(".tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.view === "today") openRoom = null;   // tapping Today returns to the room grid
    show(b.dataset.view);
  });

  document.getElementById("roomGrid").addEventListener("click", (e) => {
    const b = e.target.closest(".room-card"); if (!b) return;
    openRoom = b.dataset.room; renderToday(); window.scrollTo(0, 0);
  });
  document.getElementById("backRooms").onclick = () => { openRoom = null; renderToday(); };

  document.getElementById("whoToggle").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    me = Number(b.dataset.i); Backend.setMe(me); renderWho();
  });
  // account menu
  const pop = document.getElementById("userPop"), avatar = document.getElementById("avatarBtn");
  const setPop = (open) => { pop.classList.toggle("hidden", !open); avatar.setAttribute("aria-expanded", String(open)); };
  avatar.onclick = (e) => { e.stopPropagation(); setPop(pop.classList.contains("hidden")); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#userMenu")) setPop(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setPop(false); });
  document.getElementById("signOutBtn").onclick = () => { setPop(false); if (confirm("Sign out of Apartment-B3L13?")) Backend.signOut(); };

  document.getElementById("choreList").addEventListener("click", (e) => {
    const li = e.target.closest(".chore"); if (li) toggle(li.dataset.id);
  });
  document.getElementById("prevDay").onclick = () => { viewDate = addDays(viewDate, -1); renderToday(); };
  document.getElementById("nextDay").onclick = () => { if (viewDate < today()) { viewDate = addDays(viewDate, 1); renderToday(); } };
  document.getElementById("backToday").onclick = () => { viewDate = today(); renderToday(); };

  document.getElementById("prevMonth").onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); renderHistory(); };
  document.getElementById("nextMonth").onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); renderHistory(); };
  document.getElementById("calendar").addEventListener("click", (e) => {
    const b = e.target.closest(".cal-day[data-key]");
    if (!b || b.classList.contains("future")) return;
    viewDate = fromKey(b.dataset.key); openRoom = null; show("today");
  });

  // stats filters
  const fRange = document.getElementById("fRange");
  fRange.onchange = () => {
    statsFilter.range = fRange.value;
    if (fRange.value === "custom" && !statsFilter.from) {
      statsFilter.to = keyOf(today()); statsFilter.from = keyOf(addDays(today(), -13));
      document.getElementById("fFrom").value = statsFilter.from;
      document.getElementById("fTo").value = statsFilter.to;
    }
    renderStats();
  };
  for (const id of ["fFrom", "fTo"]) document.getElementById(id).onchange = (e) => {
    if (!e.target.value) return;
    statsFilter[id === "fFrom" ? "from" : "to"] = e.target.value; renderStats();
  };
  document.getElementById("fRoom").onchange = (e) => { statsFilter.room = e.target.value; renderStats(); };
  document.querySelectorAll(".viz-toggle").forEach((b) => b.onclick = () => {
    tableMode[b.dataset.target] = !tableMode[b.dataset.target]; Charts.hideTip(); renderStats();
  });
  // redraw charts when the screen size changes (rotate tablet, resize window)
  let lastW = 0, rT;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w === lastW || !document.getElementById("view-stats").classList.contains("active")) return;
    lastW = w; clearTimeout(rT); rT = setTimeout(renderStats, 120);
  }).observe(document.querySelector("main"));

  const freq = document.getElementById("newFreq");
  const dateIn = document.getElementById("newDate");
  freq.onchange = () => {
    document.getElementById("newDay").classList.toggle("hidden", freq.value !== "weekly");
    dateIn.classList.toggle("hidden", freq.value !== "date");
    dateIn.required = freq.value === "date";
  };
  document.getElementById("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("newName").value.trim(); if (!name) return;
    const room = document.getElementById("newRoom").value;
    if (!room) { alert("Add a room first."); return; }
    const c = { id: "c" + Date.now(), room, name, icon: document.getElementById("newIcon").value.trim() || "•",
      freq: freq.value, created: keyOf(today()) };
    if (c.freq === "weekly") c.day = Number(document.getElementById("newDay").value);
    if (c.freq === "date") {               // one-time chore on a picked date
      c.freq = "once"; c.date = dateIn.value;
      if (c.date < c.created) c.created = c.date;   // past date: let history include it
    }
    chores.push(c); Backend.saveConfig(); e.target.reset(); freq.onchange(); renderManage();
    document.getElementById("newRoom").value = room;   // keep same room selected for the next one
  });

  document.getElementById("addRoomForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("newRoomName").value.trim(); if (!name) return;
    rooms.push({ id: "r" + Date.now(), name, icon: document.getElementById("newRoomIcon").value.trim() || "🏠" });
    Backend.saveConfig(); e.target.reset(); renderManage();
  });
  document.getElementById("roomManageList").addEventListener("click", (e) => {
    const d = e.target.dataset;
    if (d.editroom) { editRoom = d.editroom; renderManage(); document.querySelector('[data-room-edit] [data-f="name"]')?.focus(); return; }
    if (d.cancelroom) { editRoom = null; renderManage(); return; }
    if (d.saveroom) {
      const li = e.target.closest("[data-room-edit]"), r = rooms.find((x) => x.id === d.saveroom);
      const name = li.querySelector('[data-f="name"]').value.trim(), icon = li.querySelector('[data-f="icon"]').value.trim();
      if (r && name) { r.name = name; r.icon = icon || "🏠"; Backend.saveConfig(); }
      editRoom = null; renderManage(); return;
    }
    const id = d.delroom; if (!id) return;
    if (chores.some((c) => c.room === id)) { alert(`Delete the chores in "${roomName(id)}" first.`); return; }
    if (!confirm(`Delete room "${roomName(id)}"?`)) return;
    rooms = rooms.filter((r) => r.id !== id); Backend.saveConfig(); renderManage();
  });
  document.getElementById("manageList").addEventListener("click", (e) => {
    const id = e.target.dataset.del; if (!id) return;
    const c = chores.find((x) => x.id === id);
    if (!confirm(`Delete "${c.name}"? Its history will be hidden too.`)) return;
    chores = chores.filter((x) => x.id !== id); Backend.saveConfig(); renderManage();
  });

  ["name0", "name1"].forEach((id, i) => document.getElementById(id).addEventListener("change", (e) => {
    people[i] = e.target.value.trim() || people[i]; Backend.saveConfig(); renderWho();
  }));

  document.getElementById("clearHistory").onclick = () => {
    if (!confirm("Clear ALL checked-off history for both of you? This can't be undone.")) return;
    Backend.clearHistory().then(() => { log = {}; alert("History cleared."); }).catch((err) => alert("Couldn't clear: " + err.message));
  };
  document.getElementById("resetDemo").onclick = () => {
    if (confirm("Replace everything with demo data?")) { Backend.resetDemo(); renderWho(); renderManage(); }
  };
}

/* ---------- Start: connect the backend ---------- */
const currentView = () => document.querySelector(".view.active")?.id.replace("view-", "") || "today";
function rerender({ config = false } = {}) {
  const v = currentView();
  if (v === "chores" && !config) return;           // don't disturb the forms when only check-offs changed
  ({ today: renderToday, history: renderHistory, stats: renderStats, chores: renderManage, finance: renderFinance }[v] || renderToday)();
}

function showAuth(state, detail) {
  const screen = document.getElementById("authScreen");
  const msg = document.getElementById("authMsg");
  const signIn = document.getElementById("signInBtn");
  const other = document.getElementById("switchAccountBtn");
  screen.classList.toggle("hidden", state === "ready");
  signIn.classList.toggle("hidden", state !== "signed-out" && state !== "error");
  other.classList.toggle("hidden", state !== "denied" && state !== "full");
  msg.textContent = {
    "signed-out": "Sign in with your Google account to open your shared checklist.",
    loading: "Loading your checklist…",
    denied: `${detail} isn't allowed to open this checklist. Sign in with one of the two household accounts.`,
    full: `This checklist already has two members, and ${detail} isn't one of them.`,
    error: "Something went wrong: " + (detail || "unknown error"),
  }[state] || "";
}

let firstData = true;
const App = {
  onConfig(cfg) { rooms = cfg.rooms; chores = cfg.chores; people = cfg.people; renderWho(); renderPresence(); rerender({ config: true }); },
  onPresence(p) { presence = p; renderPresence(); },
  onTasks(l) { tasks = l; if (!firstData) rerender(); },
  onProjects(l) { projects = l; if (!firstData) rerender(); },
  onGroceries(l) { groceries = l; if (!firstData) rerender(); },
  onLog(l) { log = l; if (!firstData) rerender(); },
  onFinance(f) { finance = f; if (!firstData) rerender(); },
  onUser(u) {
    me = u.index; myEmail = u.email || ""; renderWho(); renderPresence();
    if (firstData) { firstData = false; showAuth("ready"); rerender({ config: true }); }
  },
  onAuthState(state, detail) {
    if (state === "signed-out") { firstData = true; presence = {}; renderPresence(); }
    showAuth(state, detail);
  },
  onSync(state) {
    const el = document.getElementById("syncStatus");
    el.className = "sync " + state;
    el.textContent = { live: "Synced", saving: "Saving…", offline: "Offline" }[state];
    el.title = { live: "Synced — changes appear on both devices instantly",
      saving: "Saving your change…", offline: "No connection — changes will sync when you're back online" }[state];
  },
};

/* ---------- Light / dark mode (light by default) ---------- */
function applyTheme(theme) {
  const dark = theme === "dark";
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  const b = document.getElementById("themeBtn");
  b.setAttribute("aria-checked", String(dark));
  b.title = dark ? "Switch to light mode" : "Switch to dark mode";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#1a2030" : "#4f7cff";
}
applyTheme(localStorage.getItem("chores:theme") === "dark" ? "dark" : "light");
document.getElementById("themeBtn").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("chores:theme", next);
  applyTheme(next);
  if (currentView() === "stats") renderStats();   // redraw charts in the new colors
};

bind();
bindExtraPanel();
bindAccess();
bindFinance();
document.getElementById("signInBtn").onclick = () => Backend.signIn();
document.getElementById("switchAccountBtn").onclick = () => Backend.signOut();
document.getElementById("demoBanner").classList.toggle("hidden", Backend.mode !== "local");
if (Backend.mode === "cloud") {
  showAuth("loading");
  Backend.start(App).catch((e) => showAuth("error", "Couldn't load Firebase (" + e.message + ")"));
} else {
  Backend.start(App);
}
