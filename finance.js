/* =========================================================
   Finance — salary (paid on the 15th and 30th) and monthly bills
   Person 2 sees the money cards on Stats, but can't open the Finance tab or change anything
   (firestore.rules only lets person 1 write it).

   Firestore layout:
     households/home/finance/config   { salary, paydays:[15,30], bills:[{ id, name, icon, amount, day, since:"YYYY-MM" }] }
     households/home/finance/YYYY-MM  { pay:   { "15": { amount, at|null }, "30": {...} },
                                        bills: { billId: { amount, at|null, name, icon, day } },
                                        extras: [{ id, name, amount, date:"YYYY-MM-DD" }] }
   `at` is set when the salary was received / the bill was paid.
   The 30th payday falls on the last day of the month when the month is shorter (Feb 28/29).
   ========================================================= */

let finance = { config: { salary: 0, paydays: [15, 30], bills: [] }, months: {} };
let finMonth = null;                    // "YYYY-MM" shown on the Finance tab

const PESO = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const PESO_CENTS = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PESO_SHORT = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 });
const money = (v) => { const n = Number(v) || 0; return (Number.isInteger(n) ? PESO : PESO_CENTS).format(n); };
const num = (v) => Number(v) || 0;
const MONEY_COLORS = { income: "#1f8a4c", bills: "#c25e00", extras: "#6b7389", left: "#1f8a4c" };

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

function getMonth(k) {
  const m = (finance.months[k] ??= {});
  m.pay ??= {}; m.bills ??= {}; m.extras ??= [];
  return m;
}

// bills that apply to a month: the current bill list (from the month they were added),
// plus any paid bill that has since been deleted (so old months keep their history)
function billsFor(k) {
  const m = getMonth(k), list = finance.config.bills || [];
  const active = list.filter((b) => (b.since || "0000-00") <= k).map((b) => ({ ...b, rec: m.bills[b.id] }));
  const removed = Object.entries(m.bills)
    .filter(([id, r]) => r.at && !list.some((b) => b.id === id))
    .map(([id, r]) => ({ id, name: r.name || "Bill", icon: r.icon || "🧾", day: r.day || 1, amount: r.amount, rec: r, removed: true }));
  return [...active, ...removed].sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
}

function monthTotals(k) {
  const m = getMonth(k), cfg = finance.config;
  let expected = 0, received = 0;
  for (const d of cfg.paydays) {
    const r = m.pay[d];
    expected += num(r?.amount ?? cfg.salary);
    if (r?.at) received += num(r.amount);
  }
  const bills = billsFor(k);
  const billTotal = bills.reduce((a, b) => a + num(b.rec?.amount ?? b.amount), 0);
  const billPaid = bills.reduce((a, b) => a + (b.rec?.at ? num(b.rec.amount) : 0), 0);
  const unpaid = bills.filter((b) => !b.rec?.at);
  const late = unpaid.filter((b) => keyOf(dayIn(k, b.day)) < keyOf(today())).length;
  const extras = m.extras.reduce((a, x) => a + num(x.amount), 0);
  return { expected, received, billTotal, billPaid, unpaid: unpaid.length, late, extras,
    left: received - billPaid - extras, plannedLeft: expected - billTotal - extras };
}

function whenText(dk, { late = false } = {}) {
  const n = daysBetween(keyOf(today()), dk);
  if (n === 0) return `<span class="due soon">${fmtKey(dk)} · today</span>`;
  if (n === 1) return `<span class="due soon">${fmtKey(dk)} · tomorrow</span>`;
  if (n > 1) return `<span class="due">${fmtKey(dk)} · in ${plural(n, "day")}</span>`;
  return late ? `<span class="due late">${fmtKey(dk)} · ${plural(-n, "day")} overdue</span>`
    : `<span class="due">${fmtKey(dk)} · ${plural(-n, "day")} ago</span>`;
}

/* ---------- Render: Finance tab ---------- */
function renderFinance() {
  finMonth ??= monthKey(today());
  const label = monthStart(finMonth).toLocaleDateString([], { month: "long", year: "numeric" });
  document.getElementById("finMonthLabel").textContent = label;
  document.getElementById("finMonthSub").textContent = finMonth === monthKey(today()) ? "This month" : "";
  document.getElementById("finToday").classList.toggle("hidden", finMonth === monthKey(today()));

  const t = monthTotals(finMonth);
  document.getElementById("finSummary").innerHTML = [
    kpiTile("Salary received", money(t.received), { cls: "muted", text: `of ${money(t.expected)} expected` }),
    kpiTile("Bills paid", money(t.billPaid), t.late ? { cls: "bad", text: `${t.late} overdue · ${money(t.billTotal - t.billPaid)} left` }
      : { cls: t.unpaid ? "muted" : "good", text: t.unpaid ? `${t.unpaid} unpaid · ${money(t.billTotal - t.billPaid)} left` : "All bills paid ✓" }),
    kpiTile("Other spending", money(t.extras), { cls: "muted", text: `${plural(getMonth(finMonth).extras.length, "item")}` }),
    kpiTile("Left over now", money(t.left), { cls: t.plannedLeft < 0 ? "bad" : "good", text: `${money(t.plannedLeft)} after everything` }),
  ].join("");

  keepTyping(document.getElementById("finBody"), renderFinanceBody);
}

function finRow({ key, icon, name, meta, amount, hint, paid, late, removed }) {
  const id = "amt-" + key.replace(":", "-");
  return `<li class="task fin-row ${paid ? "paid" : ""} ${late ? "late" : ""}" data-fin="${key}">
    <button class="box" data-fact="toggle" aria-label="${paid ? "Mark not paid" : "Mark paid"}">${paid ? "✓" : ""}</button>
    <div class="info">
      <div class="name">${esc(icon)} ${esc(name)}${removed ? `<span class="tag">removed</span>` : ""}</div>
      <div class="meta">${meta}</div>
    </div>
    <label class="amt"><span>₱</span><input id="${id}" type="number" inputmode="decimal" min="0" step="0.01"
      value="${amount == null || amount === "" ? "" : amount}" placeholder="${hint ? esc(String(hint)) : "Amount"}" data-famt="${key}" aria-label="Amount for ${esc(name)}" /></label>
  </li>`;
}

function renderFinanceBody() {
  const k = finMonth, m = getMonth(k), cfg = finance.config;
  const setUp = cfg.salary || (cfg.bills || []).length;

  const pays = cfg.paydays.map((d) => {
    const date = dayIn(k, d), r = m.pay[d], got = !!r?.at;
    return finRow({ key: `pay:${d}`, icon: "💵", name: `${ordinal(date.getDate())} payday`, paid: got,
      amount: r?.amount ?? "", hint: cfg.salary || "",
      meta: got ? `<span class="due ok">✓ Received ${fmtAt(r.at)}</span>` : whenText(keyOf(date)) });
  }).join("");

  const bills = billsFor(k).map((b) => {
    const dk = keyOf(dayIn(k, b.day)), paid = !!b.rec?.at;
    const late = !paid && dk < keyOf(today());
    return finRow({ key: `bill:${b.id}`, icon: b.icon || "🧾", name: b.name, paid, late, removed: b.removed,
      amount: b.rec?.amount ?? "", hint: b.amount || "",
      meta: paid ? `<span class="due ok">✓ Paid ${fmtAt(b.rec.at)}</span> · due ${fmtKey(dk)}` : `Due ${whenText(dk, { late: true })}` });
  }).join("");

  const inMonth = k === monthKey(today()) ? keyOf(today()) : keyOf(monthStart(k));
  const extras = [...m.extras].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((x) => `
    <li class="task fin-row extra" data-extra="${x.id}">
      <div class="info"><div class="name">${esc(x.name)}</div><div class="meta">${x.date ? fmtKey(x.date) : ""}</div></div>
      <span class="amt-text">${money(x.amount)}</span>
      <div class="task-btns"><button data-fact="delextra" class="del" aria-label="Delete">✕</button></div>
    </li>`).join("");

  const days = Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${ordinal(i + 1)}</option>`).join("");
  const billManage = (cfg.bills || []).map((b) => `
    <li class="manage-item" data-bill="${b.id}">
      <span>${esc(b.icon || "🧾")}</span>
      <span class="name">${esc(b.name)}<small class="when">Due every ${ordinal(b.day)} · usually ${money(b.amount)}</small></span>
      <button data-fact="delbill">Delete</button>
    </li>`).join("");

  document.getElementById("finBody").innerHTML = `
    ${setUp ? "" : `<p class="panel-hint fin-start">Start by entering your salary and your monthly bills in <b>Setup</b> at the bottom.</p>`}
    <p class="panel-hint">Type the amount you actually got (or paid), then tick ✓. You can fix an amount any time, even after ticking. A faded number is just your usual amount.</p>

    <h2 class="section-title">💵 Salary · ${money(monthTotals(k).received)} received</h2>
    <ul class="task-list">${pays}</ul>

    <h2 class="section-title">🧾 Bills · ${billsFor(k).length}</h2>
    <ul class="task-list">${bills || `<li class="empty">No bills yet. Add them in Setup below.</li>`}</ul>

    <h2 class="section-title">🛍️ Other spending</h2>
    <form id="extraForm" class="add-form">
      <input id="extraName" placeholder="What was it? e.g. Medicine" required />
      <input id="extraAmt" class="amt-field" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Amount" required />
      <input id="extraDate" type="date" value="${inMonth}" aria-label="Date" />
      <button type="submit" class="primary">Add</button>
    </form>
    <ul class="task-list">${extras || `<li class="empty">Nothing extra this month</li>`}</ul>

    <h2 class="section-title">⚙️ Setup</h2>
    <form id="salaryForm" class="add-form">
      <label class="date-field fin-grow"><span>Usual salary per cut-off (optional, used as an estimate until you enter the real amount)</span>
        <input id="salaryAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${cfg.salary || ""}" placeholder="e.g. 25000" /></label>
      <button type="submit" class="primary">Save</button>
    </form>
    <form id="billForm" class="add-form">
      <input id="billIcon" class="icon-input" maxlength="2" placeholder="🧾" aria-label="Bill emoji" />
      <input id="billName" placeholder="Bill, e.g. Electricity" required />
      <input id="billAmt" class="amt-field" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Usual amount" />
      <label class="date-field"><span>Due every</span><select id="billDay">${days}</select></label>
      <button type="submit" class="primary">Add bill</button>
    </form>
    <ul class="manage-list" style="margin-top:8px">${billManage || `<li class="empty">No bills yet</li>`}</ul>`;
}

/* ---------- Events ---------- */
function bindFinance() {
  const view = document.getElementById("view-finance");
  const saveMonth = () => { renderFinance(); Backend.saveFinance(finMonth, getMonth(finMonth)); };
  const saveConfig = () => { renderFinance(); Backend.saveFinance("config", finance.config); };
  const amountOf = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Math.max(0, Number(v)));
  let pending = null;                            // an amount typed but not saved yet
  const flush = () => { if (!pending) return; clearTimeout(pending.t); const f = pending.f; pending = null; f(); };
  const askAmount = (input) => {                 // nothing typed and no usual amount: point at the box
    const el = document.getElementById(input.id) || input;
    el.classList.add("need"); el.placeholder = "Enter amount"; el.focus();
  };

  document.getElementById("prevFinMonth").onclick = () => { flush(); finMonth = addMonths(finMonth, -1); renderFinance(); };
  document.getElementById("nextFinMonth").onclick = () => { flush(); finMonth = addMonths(finMonth, 1); renderFinance(); };
  document.getElementById("finToday").onclick = () => { flush(); finMonth = monthKey(today()); renderFinance(); };

  view.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-fact]"); if (!b) return;
    const m = getMonth(finMonth);
    if (b.dataset.fact === "toggle") {
      const li = b.closest("[data-fin]"), [type, id] = li.dataset.fin.split(":");
      const input = li.querySelector("input[data-famt]"), typed = amountOf(input.value);
      flush();                                         // save any amount typed just before this tap
      if (type === "pay") {
        const r = m.pay[id];
        if (r?.at) m.pay[id] = { amount: typed ?? r.amount, at: null };
        else {
          const amount = typed ?? (finance.config.salary || null);
          if (amount == null) return askAmount(input);
          m.pay[id] = { amount, at: Date.now() };
        }
      } else {
        const bill = billsFor(finMonth).find((x) => x.id === id); if (!bill) return;
        const r = m.bills[id];
        if (r?.at) m.bills[id] = { ...r, amount: typed ?? r.amount, at: null };
        else {
          const amount = typed ?? (num(bill.amount) || null);
          if (amount == null) return askAmount(input);
          m.bills[id] = { amount, at: Date.now(), name: bill.name, icon: bill.icon || "🧾", day: bill.day };
        }
      }
      saveMonth();
    } else if (b.dataset.fact === "delextra") {
      const id = b.closest("[data-extra]").dataset.extra, x = m.extras.find((y) => y.id === id);
      if (!x || !confirm(`Delete "${x.name}" (${money(x.amount)})?`)) return;
      m.extras = m.extras.filter((y) => y !== x); saveMonth();
    } else if (b.dataset.fact === "delbill") {
      const id = b.closest("[data-bill]").dataset.bill, bill = finance.config.bills.find((x) => x.id === id);
      if (!bill || !confirm(`Delete the bill "${bill.name}"? Months where it was already paid keep that record.`)) return;
      finance.config.bills = finance.config.bills.filter((x) => x !== bill); saveConfig();
    }
  });

  // amount typed on a payday / bill row (saved when you leave the field or press Enter)
  view.addEventListener("change", (e) => {
    const key = e.target.dataset.famt; if (!key) return;
    const k = finMonth, [type, id] = key.split(":"), amount = amountOf(e.target.value);
    e.target.classList.remove("need");
    flush();
    const f = () => {
      const m = getMonth(k);
      if (type === "pay") m.pay[id] = { amount, at: m.pay[id]?.at ?? null };
      else {
        const bill = billsFor(k).find((x) => x.id === id); if (!bill) return;
        m.bills[id] = { ...(m.bills[id] || { at: null }), amount, name: bill.name, icon: bill.icon || "🧾", day: bill.day };
      }
      if (k === finMonth) renderFinance();
      Backend.saveFinance(k, m);
    };
    pending = { f, t: setTimeout(flush, 350) };
  });
  // Enter in an amount box saves it
  view.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.famt) { e.preventDefault(); e.target.blur(); }
  });

  view.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = (id) => document.getElementById(id).value.trim();
    if (e.target.id === "extraForm") {
      const name = val("extraName"), amount = amountOf(val("extraAmt")); if (!name || amount == null) return;
      getMonth(finMonth).extras.push({ id: newId("x"), name, amount, date: val("extraDate") || keyOf(today()) });
      e.target.reset(); saveMonth(); document.getElementById("extraName").focus();
    } else if (e.target.id === "salaryForm") {
      finance.config.salary = amountOf(val("salaryAmt")) ?? 0; saveConfig();
    } else if (e.target.id === "billForm") {
      const name = val("billName"); if (!name) return;
      finance.config.bills = [...(finance.config.bills || []), { id: newId("b"), name, icon: val("billIcon") || "🧾",
        amount: amountOf(val("billAmt")) ?? 0, day: Number(document.getElementById("billDay").value), since: finMonth }];
      e.target.reset(); saveConfig();
    }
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
function renderFinanceStats(start, end) {
  renderSalaryHistory();
  // at least the last 6 months, or the whole selected range if it's longer
  const last = monthKey(end);
  let first = monthKey(start);
  if (first > addMonths(last, -5)) first = addMonths(last, -5);
  const months = [];
  for (let k = first; k <= last; k = addMonths(k, 1)) months.push(k);
  const tots = months.map(monthTotals);
  const label = (k) => monthStart(k).toLocaleDateString([], { month: "short" });
  const title = (k) => monthStart(k).toLocaleDateString([], { month: "long", year: "numeric" });
  document.getElementById("moneySub").textContent = `Salary received vs bills paid + other spending · last ${months.length} months`;
  drawOrTable("moneyChart",
    (el) => Charts.line(el, {
      labels: months.map(label), tipTitles: months.map(title), ariaLabel: "Money in vs out per month",
      yFormat: (v) => PESO_SHORT.format(v),
      series: [
        { name: "Salary received", color: MONEY_COLORS.income, values: tots.map((t) => t.received) },
        { name: "Bills + spending", color: MONEY_COLORS.bills, values: tots.map((t) => t.billPaid + t.extras) },
      ],
      extraTip: (i) => [{ color: "transparent", label: "left over", value: money(tots[i].left) }],
    }),
    [{ label: "Month" }, { label: "Received", align: "right" }, { label: "Bills", align: "right" },
     { label: "Other", align: "right" }, { label: "Left over", align: "right" }],
    months.map((k, i) => [title(k), money(tots[i].received), money(tots[i].billPaid), money(tots[i].extras), money(tots[i].left)]));

  const now = monthKey(today()), t = monthTotals(now);
  document.getElementById("moneyMonthSub").textContent =
    `${monthStart(now).toLocaleDateString([], { month: "long" })} · ${money(t.received)} received so far`;
  Charts.donut(document.getElementById("moneyDonut"), [
    { name: "Bills paid", value: t.billPaid, color: MONEY_COLORS.bills },
    { name: "Other spending", value: t.extras, color: MONEY_COLORS.extras },
    { name: "Left over", value: Math.max(0, t.left), color: MONEY_COLORS.left },
  ], { format: money, centerLabel: t.left < 0 ? "spent" : "received", empty: "Nothing recorded this month yet. Tick your payday in the Finance tab." });
}
