/* =========================================================
   Finance — a simple money tracker
   Salary comes in on the 15th and 30th (a different amount each cut-off),
   everything else is a quick entry: money spent (by category) or other money in.
   "Money left" carries over from month to month.

   Person 2 sees the money cards on Stats, but can't open the Finance tab or change anything
   (firestore.rules only lets person 1 write it).

   Firestore layout:
     households/home/finance/config   { paydays:[15,30] }
     households/home/finance/YYYY-MM  { pay:    { "15": { amount, at|null }, "30": {...} },
                                        extras: [{ id, name, amount, date:"YYYY-MM-DD", cat }] }
   `at` is set when the salary was received. `cat` is a key of CATS (money in or money out).
   The 30th payday falls on the last day of the month when the month is shorter (Feb 28/29).
   ========================================================= */

let finance = { config: { paydays: [15, 30] }, months: {} };
let finMonth = null;                    // "YYYY-MM" shown on the Finance tab

const PESO = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const PESO_CENTS = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PESO_SHORT = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 });
const money = (v) => { const n = Number(v) || 0; return (Number.isInteger(n) ? PESO : PESO_CENTS).format(n); };
const num = (v) => Number(v) || 0;
const MONEY_COLORS = { in: "#1f8a4c", out: "#c25e00" };

// categories: "out" = money spent, "in" = money received (other than salary)
const CATS = {
  bills:     { icon: "🧾", label: "Bills",            dir: "out", color: "#c25e00" },
  food:      { icon: "🍚", label: "Food & groceries", dir: "out", color: "#1f8a4c" },
  baby:      { icon: "👶", label: "Baby",             dir: "out", color: "#c2417a" },
  transport: { icon: "🚗", label: "Transport",        dir: "out", color: "#2f6fd6" },
  health:    { icon: "💊", label: "Health",           dir: "out", color: "#d92d2d" },
  home:      { icon: "🏠", label: "Home",             dir: "out", color: "#7a5cc7" },
  leisure:   { icon: "🎉", label: "Leisure",          dir: "out", color: "#0f7f7f" },
  other:     { icon: "📦", label: "Other",            dir: "out", color: "#6b7389" },
  income:    { icon: "💰", label: "Other money in (bonus, 13th month…)", dir: "in" },
  start:     { icon: "🏦", label: "Cash on hand / starting balance",     dir: "in" },
};
const catOf = (x) => CATS[x.cat] || CATS.other;
const isIn = (x) => catOf(x).dir === "in";

/* ---------- Month helpers ---------- */
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthStart = (k) => { const [y, m] = k.split("-").map(Number); return new Date(y, m - 1, 1); };
const addMonths = (k, n) => { const d = monthStart(k); return monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
function dayIn(k, day) {               // that day of the month, or the last day if the month is shorter
  const d = monthStart(k), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth(), Math.min(day, last));
}
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"));
const fmtAt = (ts) => new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
const paydays = () => finance.config.paydays || [15, 30];

function getMonth(k) {
  const m = (finance.months[k] ??= {});
  m.pay ??= {}; m.extras ??= [];
  return m;
}

// one month: salary received, other money in, money spent (and by category)
function monthTotals(k) {
  const m = getMonth(k);
  let salary = 0;
  for (const d of paydays()) if (m.pay[d]?.at) salary += num(m.pay[d].amount);
  let otherIn = 0, spent = 0;
  const byCat = {};
  for (const x of m.extras) {
    if (isIn(x)) otherIn += num(x.amount);
    else { const c = CATS[x.cat] ? x.cat : "other"; spent += num(x.amount); byCat[c] = (byCat[c] || 0) + num(x.amount); }
  }
  return { salary, otherIn, received: salary + otherIn, spent, net: salary + otherIn - spent, byCat };
}

// money left carried in from every month before `k`
function carriedInto(k) {
  return Object.keys(finance.months).filter((x) => x < k).reduce((a, x) => a + monthTotals(x).net, 0);
}

// next payday after today (or today, if it's a payday and the salary isn't ticked yet)
function nextPayday() {
  const t = today(), tk = keyOf(t);
  for (let i = 0; i < 3; i++) {
    const k = addMonths(monthKey(t), i);
    for (const d of paydays()) {
      const date = dayIn(k, d), dk = keyOf(date);
      if (dk > tk || (dk === tk && !getMonth(k).pay[d]?.at)) return date;
    }
  }
  return null;
}

/* ---------- Render: Finance tab ---------- */
function renderFinance() {
  finMonth ??= monthKey(today());
  const isNow = finMonth === monthKey(today());
  document.getElementById("finMonthLabel").textContent = monthStart(finMonth).toLocaleDateString([], { month: "long", year: "numeric" });
  document.getElementById("finMonthSub").textContent = isNow ? "This month" : "";
  document.getElementById("finToday").classList.toggle("hidden", isNow);

  const t = monthTotals(finMonth), carried = carriedInto(finMonth), left = carried + t.net;
  const available = Math.max(0, carried) + t.received;
  const usedPct = available ? Math.min(100, Math.round((t.spent / available) * 100)) : (t.spent ? 100 : 0);
  const prevName = monthStart(addMonths(finMonth, -1)).toLocaleDateString([], { month: "long" });

  let perDay = "";
  if (isNow) {
    const np = nextPayday();
    if (np) {
      const days = Math.max(1, daysBetween(keyOf(today()), keyOf(np)));
      const npText = keyOf(np) === keyOf(today()) ? "Payday is today" : `Next payday ${fmtKey(keyOf(np))} · ${plural(days, "day")}`;
      perDay = `<div class="fin-perday"><span>${npText}</span><b>${left > 0 ? money(Math.floor(left / days)) : "₱0"} / day</b></div>`;
    }
  }

  document.getElementById("finSummary").innerHTML = `
    <div class="fin-hero ${left < 0 ? "neg" : ""}">
      <div class="fin-hero-label">${isNow ? "Money left" : "Money left at the end of the month"}</div>
      <div class="fin-hero-value">${money(left)}</div>
      <div class="fin-hero-bar" role="img" aria-label="${usedPct}% of your money spent"><div style="width:${usedPct}%"></div></div>
      <div class="fin-hero-math">
        ${carried ? `<span>${money(carried)} from ${prevName}</span>` : ""}
        <span class="in">+ ${money(t.received)} in</span>
        <span class="out">− ${money(t.spent)} spent</span>
      </div>
      ${perDay}
    </div>`;

  keepTyping(document.getElementById("finBody"), renderFinanceBody);
}

function whenText(dk) {
  const n = daysBetween(keyOf(today()), dk);
  if (n === 0) return `<span class="due soon">${fmtKey(dk)} · today</span>`;
  if (n === 1) return `<span class="due soon">${fmtKey(dk)} · tomorrow</span>`;
  if (n > 1) return `<span class="due">${fmtKey(dk)} · in ${plural(n, "day")}</span>`;
  return `<span class="due">${fmtKey(dk)} · not ticked yet</span>`;
}

function renderFinanceBody() {
  const k = finMonth, m = getMonth(k), t = monthTotals(k);

  const pays = paydays().map((d) => {
    const date = dayIn(k, d), r = m.pay[d], got = !!r?.at, key = `pay:${d}`;
    return `<li class="task fin-row ${got ? "paid" : ""}" data-fin="${key}">
      <button class="box" data-fact="toggle" aria-label="${got ? "Mark not received" : "Mark received"}">${got ? "✓" : ""}</button>
      <div class="info">
        <div class="name">💵 ${ordinal(date.getDate())} payday</div>
        <div class="meta">${got ? `<span class="due ok">✓ Received ${fmtAt(r.at)}</span>` : whenText(keyOf(date))}</div>
      </div>
      <label class="amt"><span>₱</span><input id="amt-pay-${d}" type="number" inputmode="decimal" min="0" step="0.01"
        value="${r?.amount ?? ""}" placeholder="Amount" data-famt="${key}" aria-label="Salary received on the ${ordinal(date.getDate())}" /></label>
    </li>`;
  }).join("");

  const inMonth = k === monthKey(today()) ? keyOf(today()) : keyOf(monthStart(k));
  const opt = (dir) => Object.entries(CATS).filter(([, c]) => c.dir === dir)
    .map(([id, c]) => `<option value="${id}">${c.icon} ${c.label}</option>`).join("");
  const list = [...m.extras].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.id > a.id ? 1 : -1)).map((x) => {
    const c = catOf(x), inflow = isIn(x);
    return `<li class="task fin-row tx ${inflow ? "in" : "out"}" data-extra="${x.id}">
      <span class="tx-icon" aria-hidden="true">${c.icon}</span>
      <div class="info"><div class="name">${esc(x.name)}</div>
        <div class="meta">${x.date ? fmtKey(x.date) : ""} · ${inflow ? "Money in" : c.label}</div></div>
      <span class="amt-text">${inflow ? "+" : "−"} ${money(x.amount)}</span>
      <div class="task-btns"><button data-fact="delextra" class="del" aria-label="Delete">✕</button></div>
    </li>`;
  }).join("");

  const cats = Object.entries(t.byCat).sort((a, b) => b[1] - a[1]);
  const top = cats.length ? cats[0][1] : 0;
  const breakdown = cats.map(([id, v]) => {
    const c = CATS[id] || CATS.other;
    return `<li class="cat-row"><span class="cat-name">${c.icon} ${c.label}</span>
      <span class="cat-bar"><span style="width:${top ? (v / top) * 100 : 0}%;background:${c.color}"></span></span>
      <span class="cat-amt">${money(v)}</span><span class="cat-pct">${t.spent ? Math.round((v / t.spent) * 100) : 0}%</span></li>`;
  }).join("");

  document.getElementById("finBody").innerHTML = `
    <h2 class="section-title">💵 Salary · ${money(t.salary)} received</h2>
    <ul class="task-list">${pays}</ul>
    <p class="panel-hint fin-tip">Type the amount you got, then tick ✓.</p>

    <h2 class="section-title">➕ Add money spent or received</h2>
    <form id="extraForm" class="add-form fin-form">
      <select id="extraCat" aria-label="Category">
        <optgroup label="Money spent">${opt("out")}</optgroup>
        <optgroup label="Money in">${opt("in")}</optgroup>
      </select>
      <input id="extraName" placeholder="What for? e.g. Meralco, Diapers" required />
      <input id="extraAmt" class="amt-field" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Amount" required />
      <input id="extraDate" type="date" value="${inMonth}" aria-label="Date" />
      <button type="submit" class="primary">Add</button>
    </form>

    ${cats.length ? `<h2 class="section-title">📊 Where the money went · ${money(t.spent)}</h2>
    <ul class="cat-list">${breakdown}</ul>` : ""}

    <h2 class="section-title">🧾 This month's entries · ${m.extras.length}</h2>
    <ul class="task-list">${list || `<li class="empty">Nothing added this month yet</li>`}</ul>`;
}

/* ---------- Events ---------- */
function bindFinance() {
  const view = document.getElementById("view-finance");
  const saveMonth = () => { renderFinance(); Backend.saveFinance(finMonth, getMonth(finMonth)); };
  const amountOf = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Math.max(0, Number(v)));
  let pending = null;                            // a salary amount typed but not saved yet
  const flush = () => { if (!pending) return; clearTimeout(pending.t); const f = pending.f; pending = null; f(); };
  const askAmount = (input) => {                 // nothing typed: point at the box
    const el = document.getElementById(input.id) || input;
    el.classList.add("need"); el.placeholder = "Enter amount"; el.focus();
  };

  document.getElementById("prevFinMonth").onclick = () => { flush(); finMonth = addMonths(finMonth, -1); renderFinance(); };
  document.getElementById("nextFinMonth").onclick = () => { flush(); finMonth = addMonths(finMonth, 1); renderFinance(); };
  document.getElementById("finToday").onclick = () => { flush(); finMonth = monthKey(today()); renderFinance(); };

  view.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-fact]"); if (!b) return;
    if (b.dataset.fact === "toggle") {
      const li = b.closest("[data-fin]"), id = li.dataset.fin.split(":")[1];
      const input = li.querySelector("input[data-famt]"), typed = amountOf(input.value);
      flush();                                   // save any amount typed just before this tap
      const m = getMonth(finMonth), r = m.pay[id];
      if (r?.at) m.pay[id] = { amount: typed ?? r.amount, at: null };
      else {
        if (typed == null) return askAmount(input);
        m.pay[id] = { amount: typed, at: Date.now() };
      }
      saveMonth();
    } else if (b.dataset.fact === "delextra") {
      const m = getMonth(finMonth), id = b.closest("[data-extra]").dataset.extra, x = m.extras.find((y) => y.id === id);
      if (!x || !confirm(`Delete "${x.name}" (${money(x.amount)})?`)) return;
      m.extras = m.extras.filter((y) => y !== x); saveMonth();
    }
  });

  // salary amount typed (saved a moment later, so a tap on ✓ right after typing isn't lost to the redraw)
  view.addEventListener("change", (e) => {
    const key = e.target.dataset.famt; if (!key) return;
    const k = finMonth, id = key.split(":")[1], amount = amountOf(e.target.value);
    e.target.classList.remove("need");
    flush();
    const f = () => {
      const m = getMonth(k);
      m.pay[id] = { amount, at: m.pay[id]?.at ?? null };
      if (k === finMonth) renderFinance();
      Backend.saveFinance(k, m);
    };
    pending = { f, t: setTimeout(flush, 350) };
  });
  view.addEventListener("keydown", (e) => {     // Enter in a salary box saves it
    if (e.key === "Enter" && e.target.dataset.famt) { e.preventDefault(); e.target.blur(); }
  });

  view.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id !== "extraForm") return;
    const val = (id) => document.getElementById(id).value.trim();
    const name = val("extraName"), amount = amountOf(val("extraAmt")); if (!name || amount == null) return;
    const date = val("extraDate") || keyOf(today()), cat = val("extraCat");
    // filed under the month of its date
    const k = date.slice(0, 7), m = getMonth(k);
    m.extras.push({ id: newId("x"), name, amount, date, cat });
    if (k !== finMonth) { renderFinance(); Backend.saveFinance(k, m); } else saveMonth();
    document.getElementById("extraCat").value = cat;          // keep the same category for the next one
    document.getElementById("extraName").value = "";
    document.getElementById("extraAmt").value = "";
    document.getElementById("extraName").focus();
  });
}

/* ---------- Salary history: every cut-off received, newest first ---------- */
function salaryHistory() {
  const list = [];
  for (const [k, m] of Object.entries(finance.months)) {
    for (const [d, r] of Object.entries(m.pay || {})) {
      if (!r?.at) continue;
      const date = dayIn(k, Number(d));
      list.push({ key: keyOf(date), date, amount: num(r.amount), at: r.at });
    }
  }
  list.sort((a, b) => a.key.localeCompare(b.key));
  // change vs the previous cut-off, and running total within each year
  let ytd = 0, year = null;
  list.forEach((p, i) => {
    if (p.date.getFullYear() !== year) { year = p.date.getFullYear(); ytd = 0; }
    ytd += p.amount; p.ytd = ytd;
    p.change = i ? p.amount - list[i - 1].amount : null;
  });
  return list;
}

function renderSalaryHistory() {
  const el = document.getElementById("salaryTable"), list = salaryHistory();
  const yr = today().getFullYear(), thisYear = list.filter((p) => p.date.getFullYear() === yr);
  const total = thisYear.reduce((a, p) => a + p.amount, 0);
  document.getElementById("salarySub").textContent = thisYear.length
    ? `${yr}: ${money(total)} from ${plural(thisYear.length, "cut-off")} · average ${money(Math.round(total / thisYear.length))} per cut-off`
    : "Every payday you tick in the Finance tab, newest first";
  if (!list.length) {
    el.innerHTML = `<p class="viz-empty">No salary recorded yet. Enter the amount on a payday in the Finance tab and tick ✓.</p>`;
    return;
  }
  const change = (c) => c == null ? { text: "—", cls: "flat" }
    : c === 0 ? { text: "No change", cls: "flat" }
    : { text: `${c > 0 ? "▲" : "▼"} ${money(Math.abs(c))}`, cls: c > 0 ? "up" : "down" };
  Charts.table(el,
    [{ label: "Cut-off" }, { label: "Received on" }, { label: "Amount", align: "right" },
     { label: "vs previous", align: "right" }, { label: "Year to date", align: "right" }],
    [...list].reverse().map((p) => [
      p.date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }),
      new Date(p.at).toLocaleDateString([], { month: "short", day: "numeric" }),
      { text: money(p.amount), cls: "strong" }, change(p.change), money(p.ytd),
    ]));
}

/* ---------- Stats: money cards ---------- */
function renderFinanceStats() {
  renderSalaryHistory();
  // not tied to the Stats filters: from the first month with money recorded (at least 3, at most 12 months) up to this month
  const last = monthKey(today());
  const recorded = Object.keys(finance.months).filter((k) => k <= last).sort();
  let first = recorded[0] || last;
  if (first > addMonths(last, -2)) first = addMonths(last, -2);
  if (first < addMonths(last, -11)) first = addMonths(last, -11);
  const months = [];
  for (let k = first; k <= last; k = addMonths(k, 1)) months.push(k);
  const tots = months.map(monthTotals);
  let bal = carriedInto(first);
  const balances = tots.map((t) => (bal += t.net));
  const label = (k) => monthStart(k).toLocaleDateString([], { month: "short" });
  const title = (k) => monthStart(k).toLocaleDateString([], { month: "long", year: "numeric" });
  document.getElementById("moneySub").textContent = `Money in (salary + other) vs money spent · last ${months.length} months`;
  drawOrTable("moneyChart",
    (el) => Charts.line(el, {
      labels: months.map(label), tipTitles: months.map(title), ariaLabel: "Money in vs money spent per month",
      yFormat: (v) => PESO_SHORT.format(v),
      series: [
        { name: "Money in", color: MONEY_COLORS.in, values: tots.map((t) => t.received) },
        { name: "Spent", color: MONEY_COLORS.out, values: tots.map((t) => t.spent) },
      ],
      extraTip: (i) => [{ color: "transparent", label: "money left", value: money(balances[i]) }],
    }),
    [{ label: "Month" }, { label: "Money in", align: "right" }, { label: "Spent", align: "right" },
     { label: "Saved", align: "right" }, { label: "Money left", align: "right" }],
    months.map((k, i) => [title(k), money(tots[i].received), money(tots[i].spent), money(tots[i].net), money(balances[i])]));

  const now = monthKey(today()), t = monthTotals(now), left = carriedInto(now) + t.net;
  document.getElementById("moneyMonthSub").textContent =
    `${monthStart(now).toLocaleDateString([], { month: "long" })} · spending by category · ${money(left)} left`;
  Charts.donut(document.getElementById("moneyDonut"),
    Object.entries(t.byCat).sort((a, b) => b[1] - a[1])
      .map(([id, v]) => ({ name: (CATS[id] || CATS.other).label, value: v, color: (CATS[id] || CATS.other).color })),
    { format: money, centerLabel: "spent", empty: "Nothing spent this month yet." });
}
