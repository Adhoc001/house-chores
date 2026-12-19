/* =========================================================
   Charts — tiny dependency-free SVG/HTML chart helpers
   - Line chart with crosshair + tooltip (hover, touch, keyboard)
   - Tall segmented bar (part-to-whole)
   - Meter list (one ratio per row)
   - Table view twin for any chart
   All text is inserted with textContent (names are user data).
   ========================================================= */

const Charts = (() => {
  const NS = "http://www.w3.org/2000/svg";
  // chart ink follows light/dark mode
  const dark = () => document.documentElement.dataset.theme === "dark";
  const INK = {
    get primary() { return dark() ? "#e6e9f2" : "#1d2433"; },
    get secondary() { return dark() ? "#b7bccb" : "#52514e"; },
    get muted() { return dark() ? "#8f97a9" : "#898781"; },
    get grid() { return dark() ? "#2a3244" : "#e1e0d9"; },
    get axis() { return dark() ? "#46506a" : "#c3c2b7"; },
    get surface() { return dark() ? "#1c2130" : "#e6ebf3"; },   // matches the card color
  };

  const svgEl = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const h = (tag, cls, text, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };

  /* ---------- Tooltip (one shared element) ---------- */
  let tip;
  function showTip(clientX, clientY, title, rows) {
    if (!tip) { tip = h("div", "viz-tip"); tip.setAttribute("role", "status"); document.body.appendChild(tip); }
    tip.replaceChildren();
    h("div", "viz-tip-title", title, tip);
    for (const r of rows) {
      const row = h("div", "viz-tip-row", null, tip);
      const key = h("span", "viz-key " + (r.kind || "line"), null, row);
      key.style.background = r.color;
      h("strong", null, r.value, row);
      h("span", "viz-tip-label", r.label, row);
    }
    tip.style.display = "block";
    const pad = 14, w = tip.offsetWidth, ht = tip.offsetHeight;
    let x = clientX + pad, y = clientY - ht - pad;
    if (x + w > window.innerWidth - 8) x = clientX - w - pad;
    if (y < 8) y = clientY + pad;
    tip.style.left = Math.max(8, x) + "px";
    tip.style.top = y + "px";
  }
  function hideTip() { if (tip) tip.style.display = "none"; }
  window.addEventListener("scroll", hideTip, { passive: true });

  /* ---------- Helpers ---------- */
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }
  function textOn(hex) {
    // white or near-black label inside a fill, whichever contrasts more
    const c = hex.replace("#", "").match(/../g).map((x) => {
      const v = parseInt(x, 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? "#ffffff" : "#0b0b0b";
  }

  /* ---------- Line chart ----------
     opts: { labels:[str], tipTitles:[str], series:[{name,color,values:[num|null]}],
             yMax?, yFormat(v), height?, area? } */
  function line(container, opts) {
    container.replaceChildren();
    const { labels, series, yFormat = (v) => String(v) } = opts;
    const W = Math.max(container.clientWidth, 260);
    const H = opts.height || (W < 500 ? 200 : 240);
    const m = { l: 44, r: 20, t: 14, b: 30 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const n = labels.length;
    const all = series.flatMap((s) => s.values).filter((v) => v != null);
    let yMax = opts.yMax ?? niceMax(Math.max(1, ...all));
    if (opts.integer) yMax = Math.max(4, Math.ceil(Math.max(1, ...all) / 4) * 4);   // whole-number ticks
    const x = (i) => m.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => m.t + ih - (v / yMax) * ih;

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "viz-svg", tabindex: 0,
      role: "img", "aria-label": opts.ariaLabel || "Line chart" }, container);

    // gridlines + y ticks
    const ticks = 4;
    for (let k = 0; k <= ticks; k++) {
      const v = (yMax / ticks) * k, yy = y(v);
      svgEl("line", { x1: m.l, x2: W - m.r, y1: yy, y2: yy, stroke: k === 0 ? INK.axis : INK.grid, "stroke-width": 1 }, svg);
      const t = svgEl("text", { x: m.l - 8, y: yy + 4, "text-anchor": "end", class: "viz-tick" }, svg);
      t.textContent = yFormat(v);
    }
    // x ticks (at most ~6, never colliding)
    const maxLabels = Math.max(2, Math.floor(iw / 70));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    for (let i = 0; i < n; i += step) {
      const t = svgEl("text", { x: x(i), y: H - 8, "text-anchor": n === 1 ? "middle" : i === 0 ? "start" : "middle", class: "viz-tick" }, svg);
      t.textContent = labels[i];
    }

    // series
    for (const s of series) {
      const segs = []; let cur = [];
      s.values.forEach((v, i) => { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([x(i), y(v)]); });
      if (cur.length) segs.push(cur);
      for (const seg of segs) {
        if (opts.area && series.length === 1 && seg.length > 1) {
          const d = `M${seg[0][0]},${y(0)} ` + seg.map((p) => `L${p[0]},${p[1]}`).join(" ") + ` L${seg[seg.length - 1][0]},${y(0)} Z`;
          svgEl("path", { d, fill: s.color, "fill-opacity": 0.1, stroke: "none" }, svg);
        }
        if (seg.length === 1) svgEl("circle", { cx: seg[0][0], cy: seg[0][1], r: 4, fill: s.color, stroke: INK.surface, "stroke-width": 2 }, svg);
        else svgEl("path", { d: "M" + seg.map((p) => p.join(",")).join(" L"), fill: "none", stroke: s.color,
          "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
      }
      // end dot + direct label on the last value (selective labelling)
      const lastI = s.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
      if (lastI != null) {
        svgEl("circle", { cx: x(lastI), cy: y(s.values[lastI]), r: 4, fill: s.color, stroke: INK.surface, "stroke-width": 2 }, svg);
        if (series.length === 1) {
          const t = svgEl("text", { x: Math.min(x(lastI), W - m.r), y: y(s.values[lastI]) - 10, "text-anchor": "end", class: "viz-endlabel" }, svg);
          t.textContent = yFormat(s.values[lastI]);
        }
      }
    }

    // crosshair layer
    const cross = svgEl("line", { y1: m.t, y2: m.t + ih, stroke: INK.axis, "stroke-width": 1, visibility: "hidden" }, svg);
    const dots = series.map((s) => svgEl("circle", { r: 5, fill: s.color, stroke: INK.surface, "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = svgEl("rect", { x: m.l - 10, y: 0, width: iw + 20, height: H, fill: "transparent" }, svg);
    let active = -1;
    const focusAt = (i, cx, cy) => {
      active = i;
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      series.forEach((s, k) => {
        const v = s.values[i];
        if (v == null) dots[k].setAttribute("visibility", "hidden");
        else { dots[k].setAttribute("cx", x(i)); dots[k].setAttribute("cy", y(v)); dots[k].setAttribute("visibility", "visible"); }
      });
      const rows = series.map((s) => ({ color: s.color, label: s.name, value: s.values[i] == null ? "—" : yFormat(s.values[i]) }));
      if (opts.extraTip) rows.push(...opts.extraTip(i));
      showTip(cx, cy, (opts.tipTitles || labels)[i], rows);
    };
    const clear = () => { active = -1; cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); hideTip(); };
    const onPointer = (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = n === 1 ? 0 : Math.round(((px - m.l) / iw) * (n - 1));
      focusAt(Math.max(0, Math.min(n - 1, i)), e.clientX, e.clientY);
    };
    hit.addEventListener("pointermove", onPointer);
    hit.addEventListener("pointerdown", onPointer);   // tap on phones/tablets
    hit.addEventListener("pointerleave", clear);
    svg.addEventListener("blur", clear);
    svg.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const i = active < 0 ? n - 1 : Math.max(0, Math.min(n - 1, active + (e.key === "ArrowRight" ? 1 : -1)));
      const r = svg.getBoundingClientRect();
      focusAt(i, r.left + (x(i) / W) * r.width, r.top + 20);
    });

    // legend (2+ series only)
    if (series.length > 1) {
      const lg = h("div", "viz-legend", null, container);
      for (const s of series) {
        const item = h("span", "viz-legend-item", null, lg);
        h("span", "viz-key line", null, item).style.background = s.color;
        h("span", null, s.name, item);
      }
    }
  }

  /* ---------- Tall segmented bar (one whole split into parts) ----------
     parts: [{ name, value, color }] */
  function segmented(container, parts, { format = (v) => v, unit = "" } = {}) {
    container.replaceChildren();
    const total = parts.reduce((a, p) => a + p.value, 0);
    if (!total) { h("p", "viz-empty", "No completed chores in this range.", container); return; }
    const bar = h("div", "seg-bar", null, container);
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", parts.map((p) => `${p.name} ${Math.round((p.value / total) * 100)}%`).join(", "));
    for (const p of parts) {
      if (!p.value) continue;
      const share = p.value / total;
      const block = h("div", "seg-block", null, bar);
      block.style.flex = `${share} 1 0`;
      block.style.background = p.color;
      block.style.color = textOn(p.color);
      block.tabIndex = 0;
      const label = h("span", null, Math.round(share * 100) + "%", block);
      // only print the label if it fits
      requestAnimationFrame(() => { if (label.offsetWidth + 16 > block.clientWidth) label.style.visibility = "hidden"; });
      const tipIt = (cx, cy) => showTip(cx, cy, p.name, [{ color: p.color, kind: "rect", label: `${Math.round(share * 100)}% of total`, value: format(p.value) + unit }]);
      block.addEventListener("pointermove", (e) => tipIt(e.clientX, e.clientY));
      block.addEventListener("pointerleave", hideTip);
      block.addEventListener("focus", () => { const r = block.getBoundingClientRect(); tipIt(r.left + r.width / 2, r.top); });
      block.addEventListener("blur", hideTip);
    }
    // legend with figures (names + counts, as a small list)
    const list = h("ul", "seg-list", null, container);
    for (const p of parts) {
      const li = h("li", null, null, list);
      h("span", "viz-key rect", null, li).style.background = p.color;
      h("span", "seg-name", p.name, li);
      h("strong", null, format(p.value), li);
      h("span", "seg-share", total ? Math.round((p.value / total) * 100) + "%" : "0%", li);
    }
  }

  /* ---------- Donut (one whole split into a few parts) ----------
     parts: [{ name, value, color }] — total shown in the middle */
  function donut(container, parts, { format = (v) => v, centerLabel = "total", empty = "No completed chores in this range." } = {}) {
    container.replaceChildren();
    const total = parts.reduce((a, p) => a + p.value, 0);
    if (!total) { h("p", "viz-empty", empty, container); return; }

    const wrap = h("div", "donut-wrap", null, container);
    const S = 200, cx = S / 2, cy = S / 2, R = 92, r = 62;   // outer / inner radius
    const svg = svgEl("svg", { viewBox: `0 0 ${S} ${S}`, class: "donut-svg", role: "img",
      "aria-label": parts.map((p) => `${p.name} ${format(p.value)} (${Math.round((p.value / total) * 100)}%)`).join(", ") }, wrap);

    const pt = (rad, a) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)];   // 0 = 12 o'clock, clockwise
    const live = parts.filter((p) => p.value > 0);
    const gap = live.length > 1 ? 2 / ((R + r) / 2) : 0;                       // ~2px surface gap between slices
    let a0 = 0;
    for (const p of live) {
      const share = p.value / total, sweep = share * Math.PI * 2;
      let seg;
      if (live.length === 1) {
        seg = svgEl("circle", { cx, cy, r: (R + r) / 2, fill: "none", stroke: p.color, "stroke-width": R - r }, svg);
      } else {
        const s0 = a0 + gap / 2, s1 = a0 + sweep - gap / 2, large = s1 - s0 > Math.PI ? 1 : 0;
        const [x1, y1] = pt(R, s0), [x2, y2] = pt(R, s1), [x3, y3] = pt(r, s1), [x4, y4] = pt(r, s0);
        seg = svgEl("path", { d: `M${x1},${y1} A${R},${R} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${r},${r} 0 ${large} 0 ${x4},${y4} Z`, fill: p.color }, svg);
      }
      seg.setAttribute("class", "donut-seg");
      seg.setAttribute("tabindex", "0");
      const tipIt = (x, y) => showTip(x, y, p.name, [{ color: p.color, kind: "rect", label: `${Math.round(share * 100)}% of ${format(total)}`, value: format(p.value) }]);
      seg.addEventListener("pointermove", (e) => tipIt(e.clientX, e.clientY));
      seg.addEventListener("pointerdown", (e) => tipIt(e.clientX, e.clientY));
      seg.addEventListener("pointerleave", hideTip);
      seg.addEventListener("focus", () => { const b = seg.getBoundingClientRect(); tipIt(b.left + b.width / 2, b.top); });
      seg.addEventListener("blur", hideTip);
      a0 += sweep;
    }
    const big = svgEl("text", { x: cx, y: cy + 4, "text-anchor": "middle", class: "donut-total" }, svg);
    big.textContent = format(total);
    const small = svgEl("text", { x: cx, y: cy + 24, "text-anchor": "middle", class: "donut-caption" }, svg);
    small.textContent = centerLabel;

    // legend with each person's count and share
    const list = h("ul", "seg-list donut-legend", null, wrap);
    for (const p of parts) {
      const li = h("li", null, null, list);
      h("span", "viz-key rect", null, li).style.background = p.color;
      h("span", "seg-name", p.name, li);
      h("strong", null, format(p.value), li);
      h("span", "seg-share", Math.round((p.value / total) * 100) + "%", li);
    }
  }

  /* ---------- Meter list (one ratio per named row) ----------
     rows: [{ name, value (0..1) | null, detail }] */
  function meters(container, rows, { color, track }) {
    container.replaceChildren();
    if (!rows.length) { h("p", "viz-empty", "Nothing scheduled in this range.", container); return; }
    const ul = h("ul", "meter-list", null, container);
    for (const r of rows) {
      const li = h("li", "meter-row", null, ul);
      li.tabIndex = 0;
      h("span", "meter-name", r.name, li);
      const tr = h("span", "meter-track", null, li);
      tr.style.background = track;
      const fill = h("span", "meter-fill", null, tr);
      fill.style.width = ((r.value ?? 0) * 100) + "%";
      fill.style.background = color;
      h("span", "meter-value", r.value == null ? "—" : Math.round(r.value * 100) + "%", li);
      const tipIt = (cx, cy) => showTip(cx, cy, r.name, [{ color, kind: "rect", label: r.detail, value: r.value == null ? "—" : Math.round(r.value * 100) + "%" }]);
      li.addEventListener("pointermove", (e) => tipIt(e.clientX, e.clientY));
      li.addEventListener("pointerleave", hideTip);
      li.addEventListener("focus", () => { const b = li.getBoundingClientRect(); tipIt(b.left + b.width / 2, b.top); });
      li.addEventListener("blur", hideTip);
    }
  }

  /* ---------- Table (table-view twin + breakdown table) ----------
     columns: [{ label, align? }], rows: [[cell...]] — cells are strings or {text, meter, color, cls?} */
  function table(container, columns, rows) {
    container.replaceChildren();
    if (!rows.length) { h("p", "viz-empty", "No data in this range.", container); return; }
    const t = h("table", "viz-table", null, container);
    const tr = h("tr", null, null, h("thead", null, null, t));
    for (const c of columns) { const th = h("th", c.align === "right" ? "num" : "", c.label, tr); th.scope = "col"; }
    const tb = h("tbody", null, null, t);
    for (const r of rows) {
      const row = h("tr", null, null, tb);
      r.forEach((cell, i) => {
        const td = h("td", columns[i].align === "right" ? "num" : "", null, row);
        if (cell && typeof cell === "object") {
          if (cell.cls) td.classList.add(cell.cls);
          if (cell.meter != null) {
            const w = h("span", "cell-meter", null, td);
            w.style.background = cell.track;
            const f = h("span", null, null, w);
            f.style.width = cell.meter * 100 + "%";
            f.style.background = cell.color;
          }
          if (cell.swatch) h("span", "viz-key rect", null, td).style.background = cell.swatch;
          td.appendChild(document.createTextNode(cell.text));
        } else td.textContent = cell;
      });
    }
  }

  return { line, segmented, donut, meters, table, hideTip };
})();
