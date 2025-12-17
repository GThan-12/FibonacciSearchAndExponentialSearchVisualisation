(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- CSV parser (supports quotes) ----------
  function csvParse(text) {
    const rows = [];
    let row = [],
      field = "",
      inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else inQ = false;
        } else field += c;
      } else {
        if (c === '"') inQ = true;
        else if (c === ",") {
          row.push(field);
          field = "";
        } else if (c === "\n") {
          row.push(field);
          field = "";
          rows.push(row);
          row = [];
        } else if (c === "\r") {
          /*ignore*/
        } else field += c;
      }
    }
    row.push(field);
    rows.push(row);
    while (
      rows.length &&
      rows[rows.length - 1].every((x) => String(x).trim() === "")
    )
      rows.pop();
    return rows;
  }

  function escapeHtml(s) {
    return String(s).replace(
      /[&<>"']/g,
      (m) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[m])
    );
  }

  // ---------- State ----------
  const state = {
    headers: [],
    rows: [],
    colIndex: null,
    colName: "",
    colType: "numeric",
    raw: [],
    sorted: [],
    sortedIndexMap: [],
    sortedRowOrder: [],
    algo: "fibonacci",
    lastTarget: null,
    stop: false,
    sorting: false,
    searching: false,
  };

  // ---------- Elements ----------
  const navBtns = $$(".navitem");
  const themeBtn = $("#themeBtn");
  const resetAll = $("#resetAll");

  const csvFile = $("#csvFile");
  const readBtn = $("#readBtn");
  const readStatus = $("#readStatus");
  const previewKV = $("#previewKV");

  const algoName = $("#algoName");
  const globalStatus = $("#globalStatus");
  const speedSel = $("#speedSel");

  const colsList = $("#colsList");
  const colNum = $("#colNum");
  const processCol = $("#processCol");
  const colSummary = $("#colSummary");
  const nRows = $("#nRows");
  const colTypeEl = $("#colType");

  const sortRun = $("#sortRun");
  const sortReplay = $("#sortReplay");
  const sortStop = $("#sortStop");

  const canvasRaw = $("#canvasRaw");
  const canvasSorted = $("#canvasSorted");
  const canvasSearch = $("#canvasSearch");
  const tipRaw = $("#tipRaw");
  const tipSorted = $("#tipSorted");
  const tipSearch = $("#tipSearch");

  const targetInput = $("#targetInput");
  const searchRun = $("#searchRun");
  const searchReplay = $("#searchReplay");
  const searchStop = $("#searchStop");

  const outIter = $("#outIter");
  const outTime = $("#outTime");
  const outIndex = $("#outIndex");
  const traceBox = $("#traceBox");

  const downloadSorted = $("#downloadSorted");
  const showAll = $("#showAll");
  const hideAll = $("#hideAll");
  const sortedCount = $("#sortedCount");
  const tableWrap = $("#tableWrap");
  const tableHead = $("#tableHead");
  const tableBody = $("#tableBody");

  // ---------- Slide nav ----------
  const slideIds = ["s1", "s2", "s3", "s4", "s5", "s6"];
  function gotoSlide(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    navBtns.forEach((b) => b.classList.toggle("active", b.dataset.goto === id));
  }
  navBtns.forEach((b) =>
    b.addEventListener("click", () => gotoSlide(b.dataset.goto))
  );
  function currentSlideIndex() {
    const y = window.scrollY + 120;
    let best = 0;
    for (let i = 0; i < slideIds.length; i++) {
      const el = document.getElementById(slideIds[i]);
      if (el && el.offsetTop <= y) best = i;
    }
    return best;
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      stopAll();
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const idx = currentSlideIndex();
      const n =
        e.key === "ArrowRight"
          ? Math.min(slideIds.length - 1, idx + 1)
          : Math.max(0, idx - 1);
      gotoSlide(slideIds[n]);
    }
  });

  // ---------- Theme ----------
  const root = document.documentElement;
  if (localStorage.getItem("sa_theme") === "dark") root.classList.add("dark");
  themeBtn.addEventListener("click", () => {
    root.classList.toggle("dark");
    localStorage.setItem(
      "sa_theme",
      root.classList.contains("dark") ? "dark" : "light"
    );
    redrawAll();
  });

  // ---------- Page search (PDF-like) ----------
  const pageSearch = $("#pageSearch"),
    searchCounter = $("#searchCounter");
  const prevHit = $("#prevHit"),
    nextHit = $("#nextHit"),
    clearHit = $("#clearHit");
  let hits = [],
    hitIndex = -1;
  function clearHighlights() {
    $$(".hit").forEach((n) => {
      const p = n.parentNode;
      p.replaceChild(document.createTextNode(n.textContent), n);
      p.normalize();
    });
  }
  function collectTextNodes(rootEl) {
    const out = [];
    const w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim())
          return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (["SCRIPT", "STYLE", "TEXTAREA", "INPUT"].includes(p.tagName))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (w.nextNode()) out.push(w.currentNode);
    return out;
  }
  function updateCounter() {
    searchCounter.textContent = `${hits.length ? hitIndex + 1 : 0}/${
      hits.length
    }`;
  }
  function gotoHit(i) {
    if (!hits.length) return;
    hitIndex = (i + hits.length) % hits.length;
    hits.forEach(
      (h, idx) =>
        (h.style.background =
          idx === hitIndex ? "rgba(34,197,94,.35)" : "rgba(37,99,235,.22)")
    );
    hits[hitIndex].scrollIntoView({ behavior: "smooth", block: "center" });
    updateCounter();
  }
  function highlight(q) {
    clearHighlights();
    hits = [];
    hitIndex = -1;
    if (!q) {
      updateCounter();
      return;
    }
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    for (const node of collectTextNodes(document.querySelector("main"))) {
      const txt = node.nodeValue;
      let m,
        last = 0;
      if (!rx.test(txt)) continue;
      rx.lastIndex = 0;
      const frag = document.createDocumentFragment();
      while ((m = rx.exec(txt))) {
        const before = txt.slice(last, m.index);
        if (before) frag.appendChild(document.createTextNode(before));
        const span = document.createElement("span");
        span.className = "hit";
        span.textContent = txt.slice(m.index, m.index + m[0].length);
        frag.appendChild(span);
        hits.push(span);
        last = m.index + m[0].length;
      }
      const after = txt.slice(last);
      if (after) frag.appendChild(document.createTextNode(after));
      node.parentNode.replaceChild(frag, node);
    }
    updateCounter();
    gotoHit(0);
  }
  pageSearch.addEventListener("input", () =>
    highlight(pageSearch.value.trim())
  );
  nextHit.addEventListener("click", () => gotoHit(hitIndex + 1));
  prevHit.addEventListener("click", () => gotoHit(hitIndex - 1));
  clearHit.addEventListener("click", () => {
    pageSearch.value = "";
    highlight("");
  });

  // ---------- CSV read ----------
  csvFile.addEventListener("change", () => {
    readStatus.textContent = csvFile.files?.[0]
      ? csvFile.files[0].name
      : "No file yet.";
  });

  readBtn.addEventListener("click", async () => {
    const f = csvFile.files?.[0];
    if (!f) {
      readStatus.textContent = "Please choose a CSV file first.";
      return;
    }
    resetState(false);
    readStatus.textContent = "Reading file…";
    const text = (await f.text()).trim();
    const parsed = csvParse(text);
    if (parsed.length < 2) {
      readStatus.textContent = "Empty CSV / invalid format.";
      return;
    }
    state.headers = parsed[0].map((h) => String(h).trim());
    state.rows = parsed.slice(1);
    readStatus.textContent = `OK: ${state.rows.length} rows, ${state.headers.length} columns.`;
    globalStatus.textContent = "Dataset loaded. Choose a column.";
    renderColumns();
    renderPreview();
    gotoSlide("s2");
  });

  function renderPreview() {
    previewKV.innerHTML = "";
    const n = Math.min(5, state.rows.length);
    for (let i = 0; i < n; i++) {
      const row = state.rows[i];
      const box = document.createElement("div");
      box.className = "kv";
      const shown = state.headers.map((h, idx) => ({
        k: h,
        v: row[idx] ?? "",
      }));
      box.innerHTML = shown
        .map(
          (p) =>
            `<div class="k">${escapeHtml(p.k)}</div><div class="v">${escapeHtml(
              p.v
            )}</div>`
        )
        .join("");
      previewKV.appendChild(box);
    }
  }

  function renderColumns() {
    colsList.innerHTML = "";
    state.headers.forEach((h, idx) => {
      const item = document.createElement("div");
      item.className = "colItem";
      item.innerHTML = `<div class="badge">${idx + 1}</div>
        <div style="min-width:0">
          <div class="colName">${escapeHtml(h || "(tanpa nama)")}</div>
          <div class="colHint">click to select • #${idx + 1}</div>
        </div>
        <div class="spacer"></div>
        <div class="colHint">#${idx + 1}</div>`;
      item.addEventListener("click", () => {
        colNum.value = String(idx + 1);
        processCol.click();
      });
      colsList.appendChild(item);
    });
  }

  // ---------- Algo select ----------
  $$('input[name="algo"]').forEach((r) => {
    r.addEventListener("change", () => {
      if (r.checked) {
        state.algo = r.value;
        algoName.textContent =
          state.algo === "fibonacci"
            ? "Fibonacci Search"
            : "Exponential Search";
      }
    });
  });

  // ---------- Column process ----------
  function isNumericColumn(vals) {
    for (const v of vals) {
      const s = String(v).trim();
      if (s === "") continue;
      if (Number.isNaN(Number(s))) return false;
    }
    return true;
  }
  function normalize(vals, type) {
    if (type === "numeric")
      return vals.map((v) => {
        const s = String(v).trim();
        return s === "" ? NaN : Number(s);
      });
    return vals.map((v) => String(v));
  }
  function cmp(a, b, type) {
    if (type === "numeric") {
      const aa = Number(a),
        bb = Number(b);
      if (Number.isNaN(aa) && Number.isNaN(bb)) return 0;
      if (Number.isNaN(aa)) return 1;
      if (Number.isNaN(bb)) return -1;
      return aa - bb;
    }
    return String(a).localeCompare(String(b));
  }
  function fmtVal(v) {
    if (state.colType === "numeric") return Number.isNaN(v) ? "NaN" : String(v);
    return String(v);
  }

  processCol.addEventListener("click", () => {
    if (!state.rows.length) {
      globalStatus.textContent = "Upload CSV dulu.";
      return;
    }
    stopAll();
    const n = Number(colNum.value);
    if (!Number.isFinite(n) || n < 1 || n > state.headers.length) {
      colSummary.textContent = "[ERROR] Invalid column number.";
      return;
    }
    state.colIndex = n - 1;
    state.colName = state.headers[state.colIndex] ?? `Column ${n}`;
    const rawStrings = state.rows.map((r) => (r[state.colIndex] ?? "").trim());
    state.colType = isNumericColumn(rawStrings) ? "numeric" : "text";
    state.raw = normalize(rawStrings, state.colType);
    const idxs = Array.from({ length: state.raw.length }, (_, i) => i);
    idxs.sort((i, j) => {
      const c = cmp(state.raw[i], state.raw[j], state.colType);
      return c !== 0 ? c : i - j;
    });
    state.sorted = idxs.map((i) => state.raw[i]);
    state.sortedRowOrder = idxs;
    state.sortedIndexMap = Array(state.raw.length);
    idxs.forEach((rawIdx, pos) => (state.sortedIndexMap[rawIdx] = pos));

    globalStatus.textContent =
      "Column ready. Sorting & search animations can run.";
    nRows.textContent = String(state.raw.length);
    colTypeEl.textContent = state.colType;
    sortedCount.textContent = String(state.sorted.length);

    const top3 = state.sorted.slice(0, 3),
      bot3 = state.sorted.slice(-3),
      sample = state.raw.slice(0, 10);
    colSummary.textContent = `Column: ${state.colName}\nType: ${
      state.colType
    }\nTotal values: ${state.raw.length}\nTop 3: ${top3
      .map(fmtVal)
      .join(", ")}\nBottom 3: ${bot3
      .map(fmtVal)
      .join(", ")}\nSample (first 10 raw): ${sample.map(fmtVal).join(", ")}`;
    redrawAll();
    gotoSlide("s4");
  });

  // ---------- Canvas drawing ----------
  function fitCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const w = Math.max(10, Math.floor(r.width * dpr));
    const h = Math.max(10, Math.floor(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h };
  }
  function minMax(values) {
    if (state.colType !== "numeric") return { min: 0, max: 1 };
    let min = Infinity,
      max = -Infinity;
    for (const v of values) {
      if (Number.isNaN(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (min === Infinity) {
      min = 0;
      max = 1;
    }
    return { min, max };
  }
  function heightNorm(v, type, min, max) {
    if (type !== "numeric") return 0.6;
    if (Number.isNaN(v)) return 0;
    if (max === min) return 0.5;
    return clamp((v - min) / (max - min), 0, 1);
  }
  function drawBars(canvas, values, opts = {}) {
    const { range = null, probe = null, found = null, overlay = "" } = opts;
    const { w, h } = fitCanvas(canvas);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const dark = root.classList.contains("dark");
    ctx.fillStyle = dark ? "rgba(255,255,255,.03)" : "rgba(15,23,42,.03)";
    ctx.fillRect(0, 0, w, h);
    if (!values || !values.length) {
      ctx.fillStyle = dark ? "rgba(231,237,252,.7)" : "rgba(15,23,42,.55)";
      ctx.font = `${Math.max(12, Math.floor(h * 0.08))}px ui-sans-serif`;
      ctx.fillText("No data yet", 14, 28);
      return;
    }
    const n = values.length;
    const { min, max } = minMax(values);
    const pad = 12,
      innerW = w - pad * 2,
      innerH = h - pad * 2,
      baseY = pad + innerH;
    const barW = innerW / n;

    if (range) {
      const [l, r] = range;
      ctx.fillStyle = dark ? "rgba(37,99,235,.16)" : "rgba(37,99,235,.10)";
      ctx.fillRect(pad + l * barW, pad, (r - l + 1) * barW, innerH);
    }
    for (let i = 0; i < n; i++) {
      const t = heightNorm(values[i], state.colType, min, max);
      const bh = t * innerH;
      const x = pad + i * barW;
      const y = baseY - bh;
      let fill = dark ? "rgba(148,163,184,.85)" : "rgba(71,85,105,.65)";
      if (i === found) fill = "rgba(34,197,94,.90)";
      else if (i === probe) fill = "rgba(249,115,22,.90)";
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, Math.max(1, barW - 0.35), bh);
    }
    if (overlay) {
      ctx.fillStyle = dark ? "rgba(231,237,252,.75)" : "rgba(15,23,42,.6)";
      ctx.font = `${Math.max(12, Math.floor(h * 0.06))}px ui-sans-serif`;
      ctx.fillText(overlay, 14, h - 14);
    }
  }
  function redrawAll() {
    drawBars(canvasRaw, state.raw, { overlay: `${state.colName} (raw)` });
    drawBars(canvasSorted, state.sorted, {
      overlay: `${state.colName} (sorted)`,
    });
    drawBars(canvasSearch, state.sorted, { overlay: `sorted | ${state.algo}` });
  }
  window.addEventListener("resize", redrawAll);

  // ---------- Tooltip on hover ----------

  function attachTooltip(canvas, tip, getter) {
    canvas.addEventListener("mousemove", (e) => {
      const vals = getter();
      if (!vals || !vals.length) {
        tip.style.opacity = 0;
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const idx = Math.floor((x / rect.width) * vals.length);
      if (idx < 0 || idx >= vals.length) {
        tip.style.opacity = 0;
        return;
      }

      tip.innerHTML = `<b>Index</b>: ${idx}<br/><b>Value</b>: ${escapeHtml(
        fmtVal(vals[idx])
      )}`;
      tip.style.opacity = 1;

      // Place tooltip inside the chart bounds (fixes index 0 edge-case).
      // Temporarily move to (0,0) so offsetWidth/Height are correct.
      tip.style.left = "0px";
      tip.style.top = "0px";
      const tw = tip.offsetWidth || 0;
      const th = tip.offsetHeight || 0;

      const pad = 8;
      let left = x + 14;
      let top = y + 14;

      left = clamp(left, pad, Math.max(pad, rect.width - tw - pad));
      top = clamp(top, pad, Math.max(pad, rect.height - th - pad));

      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    });
    canvas.addEventListener("mouseleave", () => (tip.style.opacity = 0));
  }

  attachTooltip(canvasRaw, tipRaw, () => state.raw);
  attachTooltip(canvasSorted, tipSorted, () => state.sorted);
  attachTooltip(canvasSearch, tipSearch, () => state.sorted);

  // ---------- Stop / Reset ----------
  function stopAll() {
    state.stop = true;
    state.sorting = false;
    state.searching = false;
  }
  sortStop.addEventListener("click", stopAll);
  searchStop.addEventListener("click", stopAll);

  function resetState(keepFile = true) {
    stopAll();
    state.headers = [];
    state.rows = [];
    state.colIndex = null;
    state.colName = "";
    state.colType = "numeric";
    state.raw = [];
    state.sorted = [];
    state.sortedIndexMap = [];
    state.sortedRowOrder = [];
    colsList.innerHTML = "";
    previewKV.innerHTML = "";
    colSummary.textContent = "-";
    nRows.textContent = "-";
    colTypeEl.textContent = "-";
    outIter.textContent = "-";
    outTime.textContent = "-";
    outIndex.textContent = "-";
    traceBox.textContent = "";
    tableWrap.classList.add("hidden");
    tableBody.innerHTML = "";
    if (!keepFile) {
      csvFile.value = "";
      readStatus.textContent = "No file yet.";
    }
    globalStatus.textContent = "Upload a CSV first";
    redrawAll();
  }
  resetAll.addEventListener("click", () => {
    resetState(false);
    gotoSlide("s1");
  });

  // ---------- Sorting animation (mapping raw -> sorted) ----------
  async function runSortAnim() {
    if (!state.raw.length) return;
    stopAll();
    state.stop = false;
    state.sorting = true;
    const n = state.raw.length;
    const { min, max } = minMax(state.raw);
    const duration = 900 / Number(speedSel.value);
    const start = performance.now();

    const dark = () => root.classList.contains("dark");
    function drawInterpolated(t01) {
      const { w, h } = fitCanvas(canvasRaw);
      const ctx = canvasRaw.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = dark() ? "rgba(255,255,255,.03)" : "rgba(15,23,42,.03)";
      ctx.fillRect(0, 0, w, h);
      const pad = 12,
        innerW = w - pad * 2,
        innerH = h - pad * 2,
        baseY = pad + innerH;
      const barW = innerW / n;
      for (let rawIdx = 0; rawIdx < n; rawIdx++) {
        const v = state.raw[rawIdx];
        const bh = heightNorm(v, state.colType, min, max) * innerH;
        const xFrom = pad + rawIdx * barW;
        const xTo = pad + state.sortedIndexMap[rawIdx] * barW;
        const x = xFrom + (xTo - xFrom) * t01;
        ctx.fillStyle = dark()
          ? "rgba(148,163,184,.85)"
          : "rgba(71,85,105,.65)";
        ctx.fillRect(x, baseY - bh, Math.max(1, barW - 0.35), bh);
      }
      ctx.fillStyle = dark() ? "rgba(231,237,252,.75)" : "rgba(15,23,42,.6)";
      ctx.font = `${Math.max(12, Math.floor(h * 0.06))}px ui-sans-serif`;
      ctx.fillText("animation: raw → sorted", 14, h - 14);
    }

    while (true) {
      if (state.stop) {
        state.sorting = false;
        redrawAll();
        return;
      }
      const t = clamp((performance.now() - start) / duration, 0, 1);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      drawInterpolated(ease);
      if (t >= 1) break;
      await sleep(16);
    }
    state.sorting = false;
    redrawAll();
  }
  sortRun.addEventListener("click", runSortAnim);
  sortReplay.addEventListener("click", runSortAnim);

  // ---------- Search algorithms (step generators) ----------
  function parseTarget(s) {
    return state.colType === "numeric" ? Number(s) : String(s);
  }

  function* fibSteps(arr, x) {
    let iterations = 0;
    const n = arr.length;
    let a = 0,
      b = 1,
      c = 1;
    while (c < n) {
      a = b;
      b = c;
      c = a + b;
    }
    let offset = -1;
    while (c > 1) {
      iterations++;
      const i = Math.min(offset + a, n - 1);
      yield { kind: "probe", i, iterations };
      const r = cmp(arr[i], x, state.colType);
      if (r < 0) {
        c = b;
        b = a;
        a = c - b;
        offset = i;
        yield { kind: "moveR", offset, iterations };
      } else if (r > 0) {
        c = a;
        b = b - a;
        a = c - b;
        yield { kind: "moveL", iterations };
      } else return { index: i, iterations };
    }
    if (b && offset + 1 < n && cmp(arr[offset + 1], x, state.colType) === 0) {
      iterations++;
      yield { kind: "probe", i: offset + 1, iterations };
      return { index: offset + 1, iterations };
    }
    return { index: -1, iterations };
  }

  function* expSteps(arr, x) {
    let iterations = 0;
    const n = arr.length;
    if (n === 0) return { index: -1, iterations: 0 };
    let i = 1;
    while (i < n && cmp(arr[i], x, state.colType) < 0) {
      iterations++;
      yield { kind: "rangeProbe", i, iterations };
      i *= 2;
    }
    let left = Math.floor(i / 2),
      right = Math.min(i, n - 1);
    yield { kind: "rangeFixed", left, right, iterations };
    let l = left,
      r = right;
    while (l <= r) {
      iterations++;
      const mid = Math.floor((l + r) / 2);
      yield { kind: "probe", i: mid, iterations, l, r };
      const c = cmp(arr[mid], x, state.colType);
      if (c === 0) return { index: mid, iterations };
      if (c < 0) l = mid + 1;
      else r = mid - 1;
      yield { kind: "range", left: l, right: r, iterations };
    }
    return { index: -1, iterations };
  }

  // Benchmark time (warmup + adaptive repeat)
  function fibOnce(arr, x) {
    const n = arr.length;
    let a = 0,
      b = 1,
      c = 1;
    while (c < n) {
      a = b;
      b = c;
      c = a + b;
    }
    let offset = -1;
    while (c > 1) {
      const i = Math.min(offset + a, n - 1);
      const r = cmp(arr[i], x, state.colType);
      if (r < 0) {
        c = b;
        b = a;
        a = c - b;
        offset = i;
      } else if (r > 0) {
        c = a;
        b = b - a;
        a = c - b;
      } else return i;
    }
    if (b && offset + 1 < n && cmp(arr[offset + 1], x, state.colType) === 0)
      return offset + 1;
    return -1;
  }
  function expOnce(arr, x) {
    const n = arr.length;
    if (n === 0) return -1;
    let i = 1;
    while (i < n && cmp(arr[i], x, state.colType) < 0) i *= 2;
    let l = Math.floor(i / 2),
      r = Math.min(i, n - 1);
    while (l <= r) {
      const mid = Math.floor((l + r) / 2);
      const c = cmp(arr[mid], x, state.colType);
      if (c === 0) return mid;
      if (c < 0) l = mid + 1;
      else r = mid - 1;
    }
    return -1;
  }
  function bench(arr, x, algo) {
    const fn = algo === "fibonacci" ? fibOnce : expOnce;
    for (let i = 0; i < 100; i++) fn(arr, x);
    let repeat = 1000,
      total = 0;
    for (let t = 0; t < 6; t++) {
      const st = performance.now();
      for (let i = 0; i < repeat; i++) fn(arr, x);
      total = performance.now() - st;
      if (total >= 220) break;
      repeat *= 2;
    }
    return total / repeat;
  }

  async function runSearchAnim(rawTarget) {
    if (!state.sorted.length) {
      globalStatus.textContent = "Process a column first.";
      return;
    }
    stopAll();
    state.stop = false;
    state.searching = true;
    const arr = state.sorted;
    const target = parseTarget(rawTarget);
    state.lastTarget = rawTarget;

    outIter.textContent = "-";
    outIndex.textContent = "-";
    traceBox.textContent = "";
    outTime.textContent = bench(arr, target, state.algo).toFixed(6);

    let steps =
      state.algo === "fibonacci"
        ? fibSteps(arr, target)
        : expSteps(arr, target);
    let range = null,
      probe = null,
      iter = 0,
      found = -1;

    const stepDelay = 240 / Number(speedSel.value);
    drawBars(canvasSearch, arr, { overlay: `sorted | ${state.algo}` });

    while (true) {
      if (state.stop) {
        state.searching = false;
        drawBars(canvasSearch, arr, { overlay: `sorted | ${state.algo}` });
        return;
      }
      const nxt = steps.next();
      if (nxt.done) {
        found = nxt.value?.index ?? -1;
        iter = nxt.value?.iterations ?? iter;
        break;
      }
      const s = nxt.value;
      iter = s.iterations ?? iter;
      outIter.textContent = String(iter);

      if (s.kind === "rangeFixed") {
        range = [s.left, s.right];
        traceBox.textContent += `range fixed [${s.left}..${s.right}]\n`;
      }
      if (s.kind === "range") {
        range = [Math.max(0, s.left), Math.min(arr.length - 1, s.right)];
        traceBox.textContent += `range [${range[0]}..${range[1]}]\n`;
      }
      if (s.kind === "rangeProbe") {
        probe = s.i;
        traceBox.textContent += `range check i=${s.i} val=${fmtVal(
          arr[s.i]
        )} (i*=2)\n`;
      }
      if (s.kind === "probe") {
        probe = s.i;
        traceBox.textContent += `probe i=${s.i} val=${fmtVal(arr[s.i])}\n`;
      }
      if (s.kind === "moveR") {
        traceBox.textContent += `move right (offset=${s.offset})\n`;
      }
      if (s.kind === "moveL") {
        traceBox.textContent += `move left\n`;
      }
      traceBox.scrollTop = traceBox.scrollHeight;

      drawBars(canvasSearch, arr, {
        range,
        probe,
        overlay: `sorted | ${state.algo} | step ${iter}`,
      });
      await sleep(stepDelay);
    }

    state.searching = false;
    outIter.textContent = String(iter);
    outIndex.textContent = String(found);
    if (found !== -1) {
      drawBars(canvasSearch, arr, {
        range,
        found,
        overlay: `FOUND index ${found} value ${fmtVal(arr[found])}`,
      });
      traceBox.textContent += `\nRESULT: FOUND at index ${found} value=${fmtVal(
        arr[found]
      )}\n`;
    } else {
      drawBars(canvasSearch, arr, { range, overlay: `NOT FOUND` });
      traceBox.textContent += `\nRESULT: NOT FOUND\n`;
    }
    traceBox.scrollTop = traceBox.scrollHeight;
  }

  searchRun.addEventListener("click", async () => {
    const v = targetInput.value;
    if (v === "" || v == null) {
      traceBox.textContent = "[ERROR] Enter a target first.";
      return;
    }
    await runSearchAnim(v);
  });
  searchReplay.addEventListener("click", async () => {
    const v = state.lastTarget ?? targetInput.value;
    if (v === "" || v == null) {
      traceBox.textContent = "[ERROR] No target yet.";
      return;
    }
    targetInput.value = v;
    await runSearchAnim(v);
  });

  // ---------- Sorted CSV + full table (simple virtual) ----------
  function csvEscape(s) {
    const t = String(s);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }
  function makeSortedCsv() {
    // Full dataset sorted by the selected column
    const out = [state.headers.map(csvEscape).join(",")];
    const order =
      state.sortedRowOrder && state.sortedRowOrder.length
        ? state.sortedRowOrder
        : Array.from({ length: state.rows.length }, (_, i) => i);

    for (let pos = 0; pos < order.length; pos++) {
      const rawIdx = order[pos];
      const row = state.rows[rawIdx] || [];
      const line = state.headers
        .map((_, c) => csvEscape(row[c] ?? ""))
        .join(",");
      out.push(line);
    }
    return out.join("\n");
  }
  downloadSorted.addEventListener("click", () => {
    if (!state.sorted.length) return;
    const blob = new Blob([makeSortedCsv()], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const safe = String(state.colName || "column")
      .replace(/[^\w\-]+/g, "_")
      .slice(0, 60);
    a.download = `dataset_sorted_by_${safe}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 0);
  });

  // ---------- Full table render (all rows & all columns) ----------
  async function renderFullTable() {
    if (!state.rows.length || !state.headers.length) return;
    if (!(state.sortedRowOrder && state.sortedRowOrder.length)) return;

    tableWrap.classList.remove("hidden");
    tableWrap.classList.add("full");

    // 1 index + N columns
    const grid = `70px ${state.headers
      .map(() => "minmax(160px, 1fr)")
      .join(" ")}`;

    tableHead.style.gridTemplateColumns = grid;
    tableHead.innerHTML = "";
    tableBody.innerHTML = "";

    const mk = (t) => {
      const d = document.createElement("div");
      d.textContent = t;
      return d;
    };

    // Header
    const headFrag = document.createDocumentFragment();
    headFrag.appendChild(mk("#"));
    state.headers.forEach((h) => headFrag.appendChild(mk(String(h))));
    tableHead.appendChild(headFrag);

    // Rows
    const n = state.sortedRowOrder.length;
    const BATCH = 200;

    for (let start = 0; start < n; start += BATCH) {
      const frag = document.createDocumentFragment();
      for (let pos = start; pos < Math.min(n, start + BATCH); pos++) {
        const rawIdx = state.sortedRowOrder[pos];
        const row = state.rows[rawIdx] || [];
        const el = document.createElement("div");
        el.className = "rowItemStatic";
        el.style.gridTemplateColumns = grid;

        let html = `<div>${pos}</div>`;
        for (let c = 0; c < state.headers.length; c++) {
          const cell = row[c] ?? "";
          const safe = escapeHtml(cell);
          html += `<div title="${safe}">${safe}</div>`;
        }
        el.innerHTML = html;
        frag.appendChild(el);
      }
      tableBody.appendChild(frag);
      await sleep(0);
    }
  }

  showAll.addEventListener("click", async () => {
    if (!state.sorted.length) return;
    await renderFullTable();
  });

  hideAll.addEventListener("click", () => {
    tableWrap.classList.add("hidden");
    tableWrap.classList.remove("full");
    tableBody.innerHTML = "";
    tableHead.innerHTML = "";
  });

  // initial
  redrawAll();
})();
