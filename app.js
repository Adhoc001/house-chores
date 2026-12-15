/* =========================================================
   House Chores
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
// chores: [{ id, room, name, icon, freq: "daily"|"weekly", day: 0-6, created: "YYYY-MM-DD" }]
// log:    { "YYYY-MM-DD": { choreId: { by: 0|1, at: timestamp } } }
// people: ["Me", "Wife"]
let rooms = [], chores = [], log = {}, people = ["Me", "Wife"];
let me = 0;                             // which person is using this device (0 or 1)
let viewDate = today();                 // day shown on the checklist
let openRoom = null;                    // room being viewed (null = room grid)
let calMonth = new Date(today().getFullYear(), today().getMonth(), 1);
const Backend = cloudConfigured() ? CloudBackend : LocalBackend;

const roomName = (id) => rooms.find((r) => r.id === id)?.name ?? "No room";

/* ---------- Core logic ---------- */
function dueOn(date) {
  const k = keyOf(date);
  return chores.filter((c) => c.created <= k && (c.freq === "daily" || c.day === date.getDay()));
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
    const isDue = chore.freq === "daily" || chore.day === d.getDay();
    if (!isDue) continue;
    if (log[k]?.[chore.id]) n++;
    else if (i === 0) continue;   // today isn't over yet
    else break;
  }
  return n;
}

/* ---------- Render: who is using this device ---------- */
function renderWho() {
  const el = document.getElementById("whoToggle");
  if (Backend.mode === "cloud") {
    document.querySelector(".who-label").textContent = "Signed in as";
    el.className = "who-account";
    el.innerHTML = `<span class="me-chip p${me}">${esc(people[me] || "")}</span>
      <button class="signout-btn" id="signOutBtn" title="Sign out">Sign out</button>`;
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
function renderPresence() {
  const el = document.getElementById("partnerSeen");
  if (Backend.mode !== "cloud") { el.className = "partner-seen hidden"; return; }
  // person 1 (first to sign in) is the husband, person 2 is the wife
  const other = 1 - me, p = presence[other];
  const who = other === 1 ? "Your wife" : "Your husband";
  // online = their site is open and sent a heartbeat in the last ~2 minutes
  const online = !!p && p.active && Date.now() - p.at < 150000;
  el.className = `partner-seen p${other} ${online ? "online" : ""}`;
  el.innerHTML = `<i class="light"></i><span>${
    !p ? `${who} hasn't opened the app yet`
    : online ? `${who} is online`
    : `${who} was online ${ago(p.at)}`}</span>`;
  el.title = p ? `${people[other] || who} last opened the app ${new Date(p.at).toLocaleString()}` : "";
}
setInterval(renderPresence, 10000);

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
}

function renderChoreList(due, entries) {
  const list = document.getElementById("choreList");
  if (!due.length) { list.innerHTML = `<li class="empty">No chores here for this day 🎉</li>`; return; }

  // unchecked first, then checked
  const sorted = [...due].sort((a, b) => !!entries[a.id] - !!entries[b.id]);
  list.innerHTML = sorted.map((c) => {
    const e = entries[c.id];
    const tag = c.freq === "weekly" ? `<span class="tag">weekly</span>` : "";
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

  // 2. Who did the chores (part-to-whole)
  Charts.donut(document.getElementById("splitChart"),
    people.map((p, i) => ({ name: p, value: tot.by[i], color: VIZ.person[i] })),
    { format: (v) => v.toLocaleString(), centerLabel: "chores done" });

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

  // 4. Chores completed per person over time
  document.getElementById("peopleSub").textContent = `Chores checked off ${per}`;
  drawOrTable("peopleChart",
    (el) => Charts.line(el, {
      labels, tipTitles: titles, ariaLabel: "Chores completed per person over time", integer: true, yFormat: (v) => String(Math.round(v)),
      series: people.map((p, i) => ({ name: p, color: VIZ.person[i], values: buckets.map((b) => b.by[i]) })),
    }),
    [{ label: mode === "day" ? "Date" : mode === "week" ? "Week" : "Month" }, ...people.map((p) => ({ label: p, align: "right" })), { label: "Total", align: "right" }],
    buckets.map((b, i) => [titles[i], String(b.by[0]), String(b.by[1]), String(b.done)]));

  // 5. Chore breakdown table
  const rows = rooms.flatMap((r) => chores.filter((c) => c.room === r.id && perChore[c.id]).map((c) => {
    const s = perChore[c.id], v = s.due ? s.done / s.due : 0, st = streak(c);
    return [`${c.icon || ""} ${c.name}`, r.name, String(s.done), String(s.due),
      { text: pct(v), meter: v, color: VIZ.house, track: VIZ.houseTrack },
      { text: String(s.by[0]), swatch: VIZ.person[0] }, { text: String(s.by[1]), swatch: VIZ.person[1] },
      st ? `🔥 ${st}` : "—"];
  }));
  Charts.table(document.getElementById("choreTable"),
    [{ label: "Chore" }, { label: "Room" }, { label: "Done", align: "right" }, { label: "Scheduled", align: "right" },
     { label: "Rate" }, { label: people[0], align: "right" }, { label: people[1], align: "right" }, { label: "Streak", align: "right" }],
    rows);
}

function drawOrTable(id, draw, columns, rows) {
  const el = document.getElementById(id);
  const btn = document.querySelector(`.viz-toggle[data-target="${id}"]`);
  if (btn) btn.textContent = tableMode[id] ? "Chart" : "Table";
  if (tableMode[id]) { el.classList.add("table-wrap"); Charts.table(el, columns, rows); }
  else { el.classList.remove("table-wrap"); draw(el); }
}

/* ---------- Render: manage chores & rooms ---------- */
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
    return `<li class="group-title">${esc(r.icon || "")} ${esc(r.name)}</li>` + inRoom.map((c) => `
    <li class="manage-item">
      <span>${esc(c.icon || "•")}</span>
      <span class="name">${esc(c.name)}</span>
      <span class="tag">${c.freq === "daily" ? "Every day" : "Every " + DAY_NAMES[c.day]}</span>
      <button data-del="${c.id}">Delete</button>
    </li>`).join("");
  }).join("") || `<li class="empty">No chores yet</li>`;

  document.getElementById("roomManageList").innerHTML = rooms.map((r) => `
    <li class="manage-item">
      <span>${esc(r.icon || "🏠")}</span>
      <span class="name">${esc(r.name)}</span>
      <span class="tag">${chores.filter((c) => c.room === r.id).length} chores</span>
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
  ({ today: renderToday, history: renderHistory, stats: renderStats, chores: renderManage })[view]();
  window.scrollTo(0, 0);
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
    if (b.id === "signOutBtn") { if (confirm("Sign out of House Chores?")) Backend.signOut(); return; }
    me = Number(b.dataset.i); Backend.setMe(me); renderWho();
  });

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
  freq.onchange = () => document.getElementById("newDay").classList.toggle("hidden", freq.value !== "weekly");
  document.getElementById("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("newName").value.trim(); if (!name) return;
    const room = document.getElementById("newRoom").value;
    if (!room) { alert("Add a room first."); return; }
    const c = { id: "c" + Date.now(), room, name, icon: document.getElementById("newIcon").value.trim() || "•",
      freq: freq.value, created: keyOf(today()) };
    if (c.freq === "weekly") c.day = Number(document.getElementById("newDay").value);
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
    const id = e.target.dataset.delroom; if (!id) return;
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
  ({ today: renderToday, history: renderHistory, stats: renderStats, chores: renderManage }[v] || renderToday)();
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
  onLog(l) { log = l; if (!firstData) rerender(); },
  onUser(u) {
    me = u.index; renderWho(); renderPresence();
    if (firstData) { firstData = false; showAuth("ready"); rerender({ config: true }); }
  },
  onAuthState(state, detail) {
    if (state === "signed-out") { firstData = true; presence = {}; renderPresence(); }
    showAuth(state, detail);
  },
  onSync(state) {
    const el = document.getElementById("syncStatus");
    el.className = "sync " + state;
    el.textContent = { live: "Live", saving: "Saving…", offline: "Offline" }[state];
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
  b.textContent = dark ? "☀️" : "🌙";
  b.title = b.ariaLabel = dark ? "Switch to light mode" : "Switch to dark mode";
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
document.getElementById("signInBtn").onclick = () => Backend.signIn();
document.getElementById("switchAccountBtn").onclick = () => Backend.signOut();
document.getElementById("demoBanner").classList.toggle("hidden", Backend.mode !== "local");
if (Backend.mode === "cloud") {
  showAuth("loading");
  Backend.start(App).catch((e) => showAuth("error", "Couldn't load Firebase (" + e.message + ")"));
} else {
  Backend.start(App);
}
