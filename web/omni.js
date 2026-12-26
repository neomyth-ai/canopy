/* ==================== CANOPY OMNI — SPOTLIGHT + RAYCAST COMMAND & LAUNCHER ENGINE ====================
   Shared by both in-app ⌘K (#global-search across Studio & Pulse) and the system-wide ⌥Space Floating Panel.
   Zero external dependencies · 100% Real macOS Execution · Full 5-Theme Native Craft.
======================================================================================================== */
(function() {
  "use strict";

  const IS_STANDALONE = !!window.CANOPY_SPOTLIGHT_STANDALONE;
  const IS_WIN = Boolean(
    window.IS_WINDOWS ||
    window.__CANOPY_PLATFORM__ === "windows" ||
    /Win(32|64|dows)/i.test((navigator && (navigator.platform || navigator.userAgent)) || "")
  );
  const thumbUrl = (kind, query) => window.canopyThumbUrl
    ? window.canopyThumbUrl(kind, query)
    : (IS_WIN ? `http://canopy-thumb.localhost/${kind}?${query}` : `canopy-thumb://${kind}?${query}`);

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const fmtBytes = (bytes) => {
    if (window.formatBytes) return window.formatBytes(bytes, false);
    const b = Math.max(0, Number(bytes) || 0);
    if (b === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1000)));
    const val = b / Math.pow(1000, i);
    return `${val >= 100 || i === 0 ? Math.round(val) : val.toFixed(val >= 10 ? 1 : 2)} ${units[i]}`;
  };

  function bridgeCall(action, args = {}) {
    if (window.CanopyBridge && typeof window.CanopyBridge.call === "function") {
      return window.CanopyBridge.call(action, args);
    }
    if (typeof window.__canopyInvoke === "function") {
      return window.__canopyInvoke("canopy", { cmd: action, action, args }).then(raw => {
        try { return typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) { return {}; }
      });
    }
    if (window.webkit?.messageHandlers?.canopy) {
      return window.webkit.messageHandlers.canopy.postMessage({ action, args });
    }
    return Promise.resolve({ ok: false });
  }

  function showNotice(msg, isErr = false) {
    if (!msg) return;
    if (typeof window.toast === "function") {
      window.toast(msg, isErr);
    } else {
      const el = document.getElementById("spotlight-toast");
      if (el) {
        el.textContent = msg;
        el.classList.remove("hidden");
        el.classList.toggle("err", !!isErr);
        clearTimeout(el.__t);
        el.__t = setTimeout(() => el.classList.add("hidden"), 2400);
      }
    }
  }

  /* ==================== 1. SAFE RECURSIVE-DESCENT MATH, UNIT, CURRENCY, TIMECODE & COLOR ENGINE ==================== */

  const CURRENCY_PER_USD = {
    USD: 1.0,
    INR: 84.65,
    EUR: 0.948,
    GBP: 0.792,
    AED: 3.6725,
    JPY: 153.4,
    CAD: 1.402,
    AUD: 1.545,
    SGD: 1.344,
    CHF: 0.886,
    CNY: 7.24
  };

  // Optional silent live rate refresh once per session (falls back cleanly offline)
  let currencyFetched = false;
  function maybeRefreshRates() {
    if (currencyFetched) return;
    currencyFetched = true;
    fetch("https://open.er-api.com/v6/latest/USD")
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d && d.rates) {
          Object.keys(CURRENCY_PER_USD).forEach(k => {
            if (typeof d.rates[k] === "number" && d.rates[k] > 0) CURRENCY_PER_USD[k] = d.rates[k];
          });
        }
      })
      .catch(() => {});
  }

  const UNIT_DEFS = {
    // Digital Storage (decimal & binary)
    b: { fam: "data", f: 1, lbl: "Bytes" }, byte: { fam: "data", f: 1, lbl: "Bytes" }, bytes: { fam: "data", f: 1, lbl: "Bytes" },
    kb: { fam: "data", f: 1e3, lbl: "KB" }, kilobytes: { fam: "data", f: 1e3, lbl: "KB" },
    mb: { fam: "data", f: 1e6, lbl: "MB" }, megabytes: { fam: "data", f: 1e6, lbl: "MB" },
    gb: { fam: "data", f: 1e9, lbl: "GB" }, gigabytes: { fam: "data", f: 1e9, lbl: "GB" },
    tb: { fam: "data", f: 1e12, lbl: "TB" }, terabytes: { fam: "data", f: 1e12, lbl: "TB" },
    pb: { fam: "data", f: 1e15, lbl: "PB" },
    kib: { fam: "data", f: 1024, lbl: "KiB" },
    mib: { fam: "data", f: 1048576, lbl: "MiB" },
    gib: { fam: "data", f: 1073741824, lbl: "GiB" },
    tib: { fam: "data", f: 1099511627776, lbl: "TiB" },

    // Data Rate
    bps: { fam: "rate", f: 1, lbl: "bps" },
    kbps: { fam: "rate", f: 1e3, lbl: "Kbps" },
    mbps: { fam: "rate", f: 1e6, lbl: "Mbps" },
    gbps: { fam: "rate", f: 1e9, lbl: "Gbps" },
    "kb/s": { fam: "rate", f: 8e3, lbl: "KB/s" },
    "mb/s": { fam: "rate", f: 8e6, lbl: "MB/s" },
    "gb/s": { fam: "rate", f: 8e9, lbl: "GB/s" },

    // Length
    mm: { fam: "len", f: 0.001, lbl: "mm" }, millimeter: { fam: "len", f: 0.001, lbl: "mm" }, millimeters: { fam: "len", f: 0.001, lbl: "mm" },
    cm: { fam: "len", f: 0.01, lbl: "cm" }, centimeter: { fam: "len", f: 0.01, lbl: "cm" }, centimeters: { fam: "len", f: 0.01, lbl: "cm" },
    m: { fam: "len", f: 1, lbl: "m" }, meter: { fam: "len", f: 1, lbl: "m" }, meters: { fam: "len", f: 1, lbl: "m" },
    km: { fam: "len", f: 1000, lbl: "km" }, kilometer: { fam: "len", f: 1000, lbl: "km" }, kilometers: { fam: "len", f: 1000, lbl: "km" },
    in: { fam: "len", f: 0.0254, lbl: "in" }, inch: { fam: "len", f: 0.0254, lbl: "in" }, inches: { fam: "len", f: 0.0254, lbl: "in" },
    ft: { fam: "len", f: 0.3048, lbl: "ft" }, foot: { fam: "len", f: 0.3048, lbl: "ft" }, feet: { fam: "len", f: 0.3048, lbl: "ft" },
    yd: { fam: "len", f: 0.9144, lbl: "yd" }, yard: { fam: "len", f: 0.9144, lbl: "yd" }, yards: { fam: "len", f: 0.9144, lbl: "yd" },
    mi: { fam: "len", f: 1609.344, lbl: "mi" }, mile: { fam: "len", f: 1609.344, lbl: "mi" }, miles: { fam: "len", f: 1609.344, lbl: "mi" },

    // Weight
    mg: { fam: "mass", f: 0.001, lbl: "mg" },
    g: { fam: "mass", f: 1, lbl: "g" }, gram: { fam: "mass", f: 1, lbl: "g" }, grams: { fam: "mass", f: 1, lbl: "g" },
    kg: { fam: "mass", f: 1000, lbl: "kg" }, kilogram: { fam: "mass", f: 1000, lbl: "kg" }, kilograms: { fam: "mass", f: 1000, lbl: "kg" },
    oz: { fam: "mass", f: 28.349523125, lbl: "oz" }, ounce: { fam: "mass", f: 28.349523125, lbl: "oz" }, ounces: { fam: "mass", f: 28.349523125, lbl: "oz" },
    lb: { fam: "mass", f: 453.59237, lbl: "lb" }, lbs: { fam: "mass", f: 453.59237, lbl: "lb" }, pound: { fam: "mass", f: 453.59237, lbl: "lb" }, pounds: { fam: "mass", f: 453.59237, lbl: "lb" },

    // Time
    ms: { fam: "time", f: 0.001, lbl: "ms" },
    s: { fam: "time", f: 1, lbl: "sec" }, sec: { fam: "time", f: 1, lbl: "sec" }, secs: { fam: "time", f: 1, lbl: "sec" }, second: { fam: "time", f: 1, lbl: "sec" }, seconds: { fam: "time", f: 1, lbl: "sec" },
    min: { fam: "time", f: 60, lbl: "min" }, mins: { fam: "time", f: 60, lbl: "min" }, minute: { fam: "time", f: 60, lbl: "min" }, minutes: { fam: "time", f: 60, lbl: "min" },
    h: { fam: "time", f: 3600, lbl: "hr" }, hr: { fam: "time", f: 3600, lbl: "hr" }, hrs: { fam: "time", f: 3600, lbl: "hr" }, hour: { fam: "time", f: 3600, lbl: "hr" }, hours: { fam: "time", f: 3600, lbl: "hr" },
    d: { fam: "time", f: 86400, lbl: "days" }, day: { fam: "time", f: 86400, lbl: "days" }, days: { fam: "time", f: 86400, lbl: "days" },
    wk: { fam: "time", f: 604800, lbl: "weeks" }, week: { fam: "time", f: 604800, lbl: "weeks" }, weeks: { fam: "time", f: 604800, lbl: "weeks" }
  };

  function formatSmartNumber(n) {
    if (!Number.isFinite(n)) return "Undefined";
    if (Math.abs(n) >= 1e12 || (Math.abs(n) > 0 && Math.abs(n) < 1e-5)) {
      return n.toExponential(4);
    }
    const rounded = Math.round(n * 1e8) / 1e8;
    if (Number.isInteger(rounded)) return rounded.toLocaleString("en-US");
    return rounded.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }

  // Safe Recursive-Descent Math Parser (Zero eval!)
  function evalSafeMath(exprRaw) {
    let s = exprRaw
      .replace(/,/g, "")
      .replace(/×/g, "*")
      .replace(/÷/g, "/")
      .replace(/−/g, "-")
      .replace(/\bpi\b/gi, String(Math.PI))
      .trim();

    // Percentage natural phrasing: "18% of 24500" or "2500 + 18%" or "2500 - 15%"
    const pctOf = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%\s*(?:of)\s*([+-]?\d+(?:\.\d+)?)$/i);
    if (pctOf) {
      return (parseFloat(pctOf[1]) / 100) * parseFloat(pctOf[2]);
    }
    const pctAddSub = s.match(/^([+-]?\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/);
    if (pctAddSub) {
      const base = parseFloat(pctAddSub[1]);
      const delta = base * (parseFloat(pctAddSub[3]) / 100);
      return pctAddSub[2] === "+" ? base + delta : base - delta;
    }

    // Must contain at least one operator or math function call so plain numbers/filenames don't false-trigger
    const hasOp = /[+\-*/^%]/.test(s.replace(/^[+-]/, "")) || /\b(sqrt|sin|cos|tan|log|ln|abs|round|floor|ceil|pow)\s*\(/i.test(s) || /^0x[0-9a-f]+$/i.test(s);
    if (!hasOp) return null;
    if (/[^0-9a-zA-Z_+\-*/^%().\s]/.test(s)) return null;

    // Tokenize
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if ("+-*/^%(),".includes(ch)) { tokens.push({ t: "op", v: ch }); i++; continue; }
      if (s.slice(i, i + 2).toLowerCase() === "0x") {
        let j = i + 2;
        while (j < s.length && /[0-9a-fA-F]/.test(s[j])) j++;
        if (j === i + 2) return null;
        tokens.push({ t: "num", v: parseInt(s.slice(i, j), 16) });
        i = j;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < s.length && /[0-9.]/.test(s[j])) j++;
        const num = Number(s.slice(i, j));
        if (!Number.isFinite(num)) return null;
        tokens.push({ t: "num", v: num });
        i = j;
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let j = i;
        while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
        tokens.push({ t: "id", v: s.slice(i, j).toLowerCase() });
        i = j;
        continue;
      }
      return null;
    }
    if (!tokens.length) return null;

    let pos = 0;
    const peek = () => tokens[pos] || null;
    const next = () => tokens[pos++];

    function parseExpr() {
      let left = parseTerm();
      if (left === null) return null;
      while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = next().v;
        const right = parseTerm();
        if (right === null) return null;
        left = op === "+" ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parsePower();
      if (left === null) return null;
      while (peek() && peek().t === "op" && (peek().v === "*" || peek().v === "/" || peek().v === "%")) {
        const op = next().v;
        const right = parsePower();
        if (right === null) return null;
        if (op === "*") left *= right;
        else if (op === "/") { if (right === 0) return NaN; left /= right; }
        else left %= right;
      }
      return left;
    }

    function parsePower() {
      let base = parseUnary();
      if (base === null) return null;
      if (peek() && peek().t === "op" && peek().v === "^") {
        next();
        const exp = parsePower();
        if (exp === null) return null;
        return Math.pow(base, exp);
      }
      return base;
    }

    function parseUnary() {
      if (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = next().v;
        const val = parseUnary();
        if (val === null) return null;
        return op === "-" ? -val : val;
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) return null;
      if (tok.t === "num") {
        next();
        let val = tok.v;
        if (peek() && peek().t === "op" && peek().v === "%" && (!tokens[pos + 1] || (tokens[pos + 1].t === "op" && tokens[pos + 1].v !== "("))) {
          next();
          val = val / 100;
        }
        return val;
      }
      if (tok.t === "id") {
        next();
        if (tok.v === "e") return Math.E;
        if (!peek() || peek().v !== "(") return null;
        next(); // (
        const a = parseExpr();
        if (a === null) return null;
        let b = null;
        if (peek() && peek().v === ",") {
          next();
          b = parseExpr();
          if (b === null) return null;
        }
        if (!peek() || peek().v !== ")") return null;
        next(); // )
        switch (tok.v) {
          case "sqrt": return Math.sqrt(a);
          case "sin": return Math.sin(a);
          case "cos": return Math.cos(a);
          case "tan": return Math.tan(a);
          case "log": return Math.log10(a);
          case "ln": return Math.log(a);
          case "abs": return Math.abs(a);
          case "round": return Math.round(a);
          case "floor": return Math.floor(a);
          case "ceil": return Math.ceil(a);
          case "pow": return b !== null ? Math.pow(a, b) : null;
          default: return null;
        }
      }
      if (tok.t === "op" && tok.v === "(") {
        next();
        const inner = parseExpr();
        if (inner === null || !peek() || peek().v !== ")") return null;
        next();
        return inner;
      }
      return null;
    }

    const res = parseExpr();
    if (res === null || pos !== tokens.length || !Number.isFinite(res)) return null;
    return res;
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) { const t = b; b = a % b; a = t; }
    return a || 1;
  }

  function parseColorToken(q) {
    const t = q.trim();
    const hexM = t.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
    let r, g, b;
    if (hexM) {
      let h = hexM[1];
      if (h.length === 3) h = h.split("").map(c => c + c).join("");
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    } else {
      const rgbM = t.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i);
      if (!rgbM) return null;
      r = Math.min(255, parseInt(rgbM[1], 10));
      g = Math.min(255, parseInt(rgbM[2], 10));
      b = Math.min(255, parseInt(rgbM[3], 10));
    }
    const hex = `#${[r, g, b].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)); break;
        case gn: h = ((bn - rn) / d + 2); break;
        case bn: h = ((rn - gn) / d + 4); break;
      }
      h /= 6;
    }
    const hsl = `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
    const swift = `NSColor(srgbRed: ${(r / 255).toFixed(3)}, green: ${(g / 255).toFixed(3)}, blue: ${(b / 255).toFixed(3)}, alpha: 1.0)`;
    return {
      kind: "color",
      title: `${hex} · rgb(${r}, ${g}, ${b})`,
      subtitle: `${hsl} · Press ↵ to copy HEX`,
      copyValue: hex,
      colorHex: hex,
      rows: [
        ["HEX", hex],
        ["RGB", `rgb(${r}, ${g}, ${b})`],
        ["HSL", hsl],
        ["Swift / AppKit", swift]
      ]
    };
  }

  /** Evaluates Spotlight / Raycast instant smart cards (Math, Units, Currency, Cinema Timecode, Aspect Ratio, Color, UUID, Time, Base64). */
  function evaluateSmartInstantQuery(rawQuery) {
    const q = (rawQuery || "").trim();
    if (!q) return null;
    const low = q.toLowerCase();

    // 1. Color Swatch (#HEX or rgb())
    const colorHit = parseColorToken(q);
    if (colorHit) return colorHit;

    // 2. Cinema Frame & Timecode Calculator ("360 frames at 24fps", "148f @ 24")
    const frameM = low.match(/^(\d+(?:\.\d+)?)\s*(?:frames?|f)\s*(?:at|@|in)?\s*(\d+(?:\.\d+)?)?\s*(?:fps)?$/);
    if (frameM && (low.includes("frame") || low.includes("fps") || low.includes("@"))) {
      const frames = Math.round(parseFloat(frameM[1]));
      const fps = parseFloat(frameM[2] || "24") || 24;
      const totalSec = frames / fps;
      const wholeSec = Math.floor(totalSec);
      const remFrames = Math.round(frames % fps);
      const hh = String(Math.floor(wholeSec / 3600)).padStart(2, "0");
      const mm = String(Math.floor((wholeSec % 3600) / 60)).padStart(2, "0");
      const ss = String(wholeSec % 60).padStart(2, "0");
      const ff = String(remFrames).padStart(2, "0");
      const tc = `${hh}:${mm}:${ss}:${ff}`;
      return {
        kind: "calc",
        badge: "Timecode",
        expression: `${frames.toLocaleString()} frames @ ${fps} fps`,
        answer: tc,
        subtitle: `${totalSec.toFixed(2)} seconds · Press ↵ to copy SMPTE timecode`,
        copyValue: tc,
        rows: [
          [`SMPTE @ ${fps} fps`, tc],
          ["Exact Duration", `${totalSec.toFixed(3)} sec`],
          ["@ 24.000 fps (Cinema)", `${(frames / 24).toFixed(2)}s`],
          ["@ 25.000 fps (PAL)", `${(frames / 25).toFixed(2)}s`],
          ["@ 30.000 fps (Broadcast)", `${(frames / 30).toFixed(2)}s`]
        ]
      };
    }

    // 3. Resolution & Aspect Ratio Calculator ("1080x1920", "3840x1600 aspect")
    const resM = low.match(/^(\d{3,5})\s*[x×]\s*(\d{3,5})(?:\s*(?:aspect|ratio|px))?$/);
    if (resM) {
      const w = parseInt(resM[1], 10);
      const h = parseInt(resM[2], 10);
      if (w > 0 && h > 0) {
        const g = gcd(w, h);
        const rw = w / g, rh = h / g;
        const dec = (w / h).toFixed(4);
        const mp = ((w * h) / 1e6).toFixed(2);
        const orient = h > w ? "Vertical (Portrait)" : (w > h ? "Horizontal (Landscape)" : "Square");
        const rawFrameMB = ((w * h * 4) / (1024 * 1024)).toFixed(1);
        const ans = `${rw}:${rh} (${dec}:1)`;
        return {
          kind: "calc",
          badge: "Resolution",
          expression: `${w} × ${h} px`,
          answer: ans,
          subtitle: `${orient} · ${mp} MP · Press ↵ to copy ratio`,
          copyValue: `${rw}:${rh}`,
          rows: [
            ["Exact Aspect Ratio", `${rw}:${rh}`],
            ["Decimal Ratio", `${dec} : 1`],
            ["Orientation", orient],
            ["Total Pixels", `${(w * h).toLocaleString()} (${mp} MP)`],
            ["Uncompressed RGBA Frame", `${rawFrameMB} MB / frame`]
          ]
        };
      }
    }

    // 4. Data Transfer Duration ("50 gb at 800 mbps")
    const xferM = low.match(/^([\d,.]+)\s*(kb|mb|gb|tb)\s*(?:at|@)\s*([\d,.]+)\s*(kbps|mbps|gbps|kb\/s|mb\/s|gb\/s)$/);
    if (xferM) {
      const amt = parseFloat(xferM[1].replace(/,/g, ""));
      const uData = UNIT_DEFS[xferM[2]];
      const spd = parseFloat(xferM[3].replace(/,/g, ""));
      const uRate = UNIT_DEFS[xferM[4]];
      if (amt > 0 && spd > 0 && uData && uRate) {
        const totalBits = amt * uData.f * 8;
        const bps = spd * uRate.f;
        const sec = totalBits / bps;
        const mins = Math.floor(sec / 60);
        const hrs = Math.floor(mins / 60);
        const human = hrs > 0
          ? `${hrs}h ${mins % 60}m ${Math.round(sec % 60)}s`
          : (mins > 0 ? `${mins}m ${Math.round(sec % 60)}s` : `${sec.toFixed(1)}s`);
        return {
          kind: "calc",
          badge: "Transfer ETA",
          expression: `${amt} ${uData.lbl} @ ${spd} ${uRate.lbl}`,
          answer: human,
          subtitle: `Sustained throughput ${(bps / 8e6).toFixed(1)} MB/s · Press ↵ to copy`,
          copyValue: human,
          rows: [
            ["Estimated Time", human],
            ["Throughput", `${(bps / 8e6).toFixed(2)} MB/s`],
            ["Payload Size", fmtBytes(amt * uData.f)]
          ]
        };
      }
    }

    // 5. Currency Conversion ("250 usd to inr", "50000 inr in usd")
    const curM = low.match(/^([\d,.]+)\s*([a-z]{3})\s+(?:to|in|as|=)\s+([a-z]{3})$/);
    if (curM) {
      const val = parseFloat(curM[1].replace(/,/g, ""));
      const fromC = curM[2].toUpperCase();
      const toC = curM[3].toUpperCase();
      if (Number.isFinite(val) && CURRENCY_PER_USD[fromC] && CURRENCY_PER_USD[toC]) {
        maybeRefreshRates();
        const inUSD = val / CURRENCY_PER_USD[fromC];
        const out = inUSD * CURRENCY_PER_USD[toC];
        const formatted = `${out.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${toC}`;
        const rate = CURRENCY_PER_USD[toC] / CURRENCY_PER_USD[fromC];
        return {
          kind: "calc",
          badge: "Currency",
          expression: `${val.toLocaleString()} ${fromC} → ${toC}`,
          answer: formatted,
          subtitle: `1 ${fromC} = ${rate.toFixed(4)} ${toC} · Press ↵ to copy`,
          copyValue: out.toFixed(2),
          rows: [
            [`${fromC} → ${toC}`, formatted],
            ["Exchange Rate", `1 ${fromC} = ${rate.toFixed(4)} ${toC}`],
            ["Inverse Rate", `1 ${toC} = ${(1 / rate).toFixed(4)} ${fromC}`],
            ["USD Equivalent", `${inUSD.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`]
          ]
        };
      }
    }

    // 6. Temperature Conversion ("72 f to c", "38c in f")
    const tempM = low.match(/^([+-]?\d+(?:\.\d+)?)\s*°?\s*(c|celsius|f|fahrenheit|k|kelvin)\s+(?:to|in|as)\s+°?\s*(c|celsius|f|fahrenheit|k|kelvin)$/);
    if (tempM) {
      const v = parseFloat(tempM[1]);
      const u1 = tempM[2][0];
      const u2 = tempM[3][0];
      let c = u1 === "c" ? v : (u1 === "f" ? (v - 32) * (5 / 9) : v - 273.15);
      const res = u2 === "c" ? c : (u2 === "f" ? c * (9 / 5) + 32 : c + 273.15);
      const unitSym = u2 === "k" ? "K" : `°${u2.toUpperCase()}`;
      const ans = `${res.toFixed(2).replace(/\.00$/, "")} ${unitSym}`;
      return {
        kind: "calc",
        badge: "Temperature",
        expression: `${v} °${u1.toUpperCase()} → ${unitSym}`,
        answer: ans,
        subtitle: "Press ↵ to copy converted temperature",
        copyValue: ans,
        rows: [
          ["Celsius", `${c.toFixed(2)} °C`],
          ["Fahrenheit", `${(c * 9 / 5 + 32).toFixed(2)} °F`],
          ["Kelvin", `${(c + 273.15).toFixed(2)} K`]
        ]
      };
    }

    // 7. Physical / Storage / Data-Rate / Time Unit Conversion ("245 gb to tb", "6 ft in cm")
    const unitM = low.match(/^([\d,.]+)\s*([a-z/]+)\s+(?:to|in|as)\s+([a-z/]+)$/);
    if (unitM) {
      const v = parseFloat(unitM[1].replace(/,/g, ""));
      const d1 = UNIT_DEFS[unitM[2]];
      const d2 = UNIT_DEFS[unitM[3]];
      if (Number.isFinite(v) && d1 && d2 && d1.fam === d2.fam) {
        const base = v * d1.f;
        const out = base / d2.f;
        const ans = `${formatSmartNumber(out)} ${d2.lbl}`;
        const extraRows = [[`${d1.lbl} → ${d2.lbl}`, ans]];
        if (d1.fam === "data") {
          extraRows.push(["Decimal GB / TB", `${formatSmartNumber(base / 1e9)} GB · ${formatSmartNumber(base / 1e12)} TB`]);
          extraRows.push(["Binary GiB / TiB", `${formatSmartNumber(base / 1073741824)} GiB · ${formatSmartNumber(base / 1099511627776)} TiB`]);
          extraRows.push(["Exact Bytes", `${Math.round(base).toLocaleString()} B`]);
        }
        return {
          kind: "calc",
          badge: "Unit Convert",
          expression: `${formatSmartNumber(v)} ${d1.lbl} → ${d2.lbl}`,
          answer: ans,
          subtitle: "Press ↵ to copy converted measurement",
          copyValue: String(Math.round(out * 1e6) / 1e6),
          rows: extraRows
        };
      }
    }

    // 8. Developer Generators & Text Utilities (uuid, now/timestamp, base64, wc)
    if (low === "uuid" || low === "guid") {
      const id = (crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
            const r = Math.random() * 16 | 0;
            return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
          });
      return {
        kind: "calc",
        badge: "UUID v4",
        expression: "Cryptographic UUID v4 Generator",
        answer: id,
        subtitle: "Press ↵ to copy fresh UUID to clipboard",
        copyValue: id,
        rows: [
          ["Lowercase", id],
          ["Uppercase", id.toUpperCase()],
          ["Compact (No Hyphens)", id.replace(/-/g, "")]
        ]
      };
    }

    if (low === "now" || low === "timestamp" || low === "epoch" || low === "unix" || low === "utc") {
      const d = new Date();
      const epochSec = Math.floor(d.getTime() / 1000);
      const iso = d.toISOString();
      return {
        kind: "calc",
        badge: "Time & Epoch",
        expression: "Live System Clock & Unix Timestamp",
        answer: String(epochSec),
        subtitle: `${iso} · Press ↵ to copy Unix timestamp`,
        copyValue: String(epochSec),
        rows: [
          ["Unix Seconds", String(epochSec)],
          ["Unix Milliseconds", String(d.getTime())],
          ["ISO-8601 (UTC)", iso],
          ["Local Time", d.toLocaleString()]
        ]
      };
    }

    if (low.startsWith("base64 ") && q.length > 7) {
      const payload = q.slice(7);
      try {
        const enc = btoa(unescape(encodeURIComponent(payload)));
        return {
          kind: "calc",
          badge: "Base64 Encode",
          expression: `base64("${payload.slice(0, 36)}")`,
          answer: enc,
          subtitle: "Press ↵ to copy Base64 string",
          copyValue: enc,
          rows: [["Base64 Output", enc], ["Input Length", `${payload.length} chars`]]
        };
      } catch (_) {}
    }

    if ((low.startsWith("decode64 ") || low.startsWith("atob ")) && q.indexOf(" ") > 0) {
      const payload = q.slice(q.indexOf(" ") + 1).trim();
      try {
        const dec = decodeURIComponent(escape(atob(payload)));
        return {
          kind: "calc",
          badge: "Base64 Decode",
          expression: "Decoded UTF-8 String",
          answer: dec,
          subtitle: "Press ↵ to copy decoded text",
          copyValue: dec,
          rows: [["Decoded Text", dec]]
        };
      } catch (_) {}
    }

    // 9. General Math Expression
    const mathVal = evalSafeMath(q);
    if (mathVal !== null) {
      const formatted = formatSmartNumber(mathVal);
      const rows = [
        ["Decimal", formatted],
        ["Exact Raw", String(Math.round(mathVal * 1e10) / 1e10)]
      ];
      if (Number.isInteger(mathVal) && Math.abs(mathVal) <= 0xFFFFFFFF && mathVal >= 0) {
        rows.push(["Hexadecimal", "0x" + mathVal.toString(16).toUpperCase()]);
        rows.push(["Binary", "0b" + mathVal.toString(2)]);
      }
      if (mathVal >= 1024) {
        rows.push(["As Data Size", fmtBytes(mathVal)]);
      }
      return {
        kind: "calc",
        badge: "Calculator",
        expression: q,
        answer: `= ${formatted}`,
        subtitle: "Instant Math · Press ↵ to copy result",
        copyValue: String(Math.round(mathVal * 1e8) / 1e8),
        rows
      };
    }

    return null;
  }

  /* ==================== 2. FUZZY + ACRONYM SCORER (RAYCAST-GRADE APP & COMMAND RANKING) ==================== */

  function scoreMatch(queryLower, title, acronym = "", keywords = "", allowAppAcronymFuzzy = false) {
    if (!queryLower) return 10;
    const tLow = (title || "").toLowerCase();
    const aLow = (acronym || "").toLowerCase();
    const kLow = (keywords || "").toLowerCase();

    if (tLow === queryLower) return 1000;
    if (aLow && aLow === queryLower) return 940;
    if (tLow.startsWith(queryLower)) return 880 - Math.min(40, tLow.length);
    if (aLow && aLow.startsWith(queryLower) && queryLower.length >= 2) return 820;

    // Word-boundary prefix match (e.g. "fx" matches "Search FX", "mon" matches "Activity Monitor")
    const words = tLow.split(/[\s\-_./]+/);
    for (let i = 0; i < words.length; i++) {
      if (words[i].startsWith(queryLower)) return 760 - i * 15;
    }

    const subIdx = tLow.indexOf(queryLower);
    if (subIdx >= 0) return 620 - Math.min(80, subIdx * 4);

    if (kLow && queryLower.length >= 3) {
      const kwWords = kLow.split(/[\s\-_./]+/);
      if (kwWords.some(w => w.startsWith(queryLower))) return 460;
    }

    // App-friendly cross-word acronym/subsequence (e.g. "sfx" -> "Search FX", "fcpx" -> "Final Cut Pro")
    // Strictly enabled ONLY for Applications so multi-word system commands never false-match!
    if (allowAppAcronymFuzzy && queryLower.length >= 2 && queryLower.length <= 6 && tLow[0] === queryLower[0]) {
      let qi = 0;
      let boundaryHits = 0;
      for (let ti = 0; ti < tLow.length && qi < queryLower.length; ti++) {
        if (tLow[ti] === queryLower[qi]) {
          if (ti === 0 || " -_.".includes(tLow[ti - 1]) || (title[ti] >= "A" && title[ti] <= "Z")) {
            boundaryHits++;
          }
          qi++;
        }
      }
      if (qi === queryLower.length && boundaryHits >= Math.min(2, queryLower.length)) {
        return 420 + boundaryHits * 25;
      }
    }

    return 0;
  }

  /* ==================== 3. BUILT-IN SYSTEM & CANOPY STUDIO / PULSE COMMAND CATALOG ==================== */

  function getBuiltInCommands(locations = []) {
    const runInMainOrLocal = (mainAction, mainPayload, localFn) => {
      if (IS_STANDALONE) {
        return bridgeCall("omniOpenInMainApp", { targetAction: mainAction, ...mainPayload });
      }
      return localFn && localFn();
    };

    const cmds = [
      // Raycast-Class macOS System Controls
      { id: "sys_color",     cat: "System Utility",   icon: "spark",    title: "Pick Color from Screen (Magnifying Eyedropper)", sub: "Sample any pixel on macOS & copy #HEX to clipboard", keywords: "eyedropper color picker hex rgb pixel", sysCmd: "pick_color" },
      { id: "sys_clip",      cat: "Clipboard",        icon: "documents",title: "Clipboard History Manager", sub: "Browse, search, pin & paste recent copied text, links & files · ⇧⌥⌘V", keywords: "clipboard paste history copy", switchTab: "clipboard" },
      { id: "sys_ram",       cat: "Performance",      icon: "vitals",   title: "Purify Unified RAM & Clear Inactive Cache", sub: "1-Click macOS Mach VM memory pressure relief", keywords: "free memory ram optimize speed", sysCmd: "purify_ram" },
      { id: "sys_shot_clip", cat: "Screen Capture",   icon: "photo",    title: "Take Interactive Screenshot to Clipboard", sub: "Drag crosshair on screen & copy capture directly to pasteboard", keywords: "capture snip grab screen", sysCmd: "screenshot_clipboard" },
      { id: "sys_shot_desk", cat: "Screen Capture",   icon: "photo",    title: "Take Interactive Screenshot to Desktop", sub: "Save PNG selection directly to Desktop", keywords: "capture snip png desktop", sysCmd: "screenshot_desktop" },
      { id: "sys_mac_dark",  cat: "macOS Control",    icon: "sun",      title: "Toggle macOS System Dark / Light Mode", sub: "Switch system-wide Aqua / Dark appearance across all apps", keywords: "appearance night day mode", sysCmd: "toggle_mac_dark_mode" },
      { id: "sys_mute",      cat: "Audio Control",    icon: "music",    title: "Mute / Unmute macOS Audio Output", sub: "Instant system speaker & headphone mute toggle", keywords: "sound speaker volume quiet", sysCmd: "volume_mute_toggle" },
      { id: "sys_vol_up",    cat: "Audio Control",    icon: "music",    title: "Volume Up (+12%)", sub: "Raise macOS output volume", keywords: "louder audio speaker", sysCmd: "volume_up" },
      { id: "sys_vol_down",  cat: "Audio Control",    icon: "music",    title: "Volume Down (-12%)", sub: "Lower macOS output volume", keywords: "quieter audio speaker", sysCmd: "volume_down" },
      { id: "sys_desk_ico",  cat: "Desktop Control",  icon: "desktop",  title: "Toggle Show / Hide Desktop Icons", sub: "Instant clean Desktop presentation mode", keywords: "clean desktop hide clutter presentation", sysCmd: "toggle_desktop_icons" },
      { id: "sys_dotfiles",  cat: "Finder Control",   icon: "folder",   title: "Toggle Hidden Dotfiles in Finder", sub: "Show or hide .env, .git, and hidden Library files", keywords: "hidden files dotfiles", sysCmd: "toggle_finder_hidden" },
      { id: "sys_dns",       cat: "Network",          icon: "cloud",    title: "Flush macOS DNS Resolver Cache", sub: "Reset dscacheutil & mDNSResponder lookup cache", keywords: "network wifi internet dns", sysCmd: "flush_dns" },
      { id: "sys_ip",        cat: "Network",          icon: "cloud",    title: "Copy Local LAN IP Address", sub: "Detect active en0/en1 IPv4 address & copy to clipboard", keywords: "my ip network wifi address", sysCmd: "copy_ip" },
      { id: "sys_eject_all", cat: "Drives",           icon: "bootssd",  title: "Safely Eject All External Drives", sub: "Unmounts idle USB/Thunderbolt volumes while protecting active Home", keywords: "unmount external usb ssd eject", sysCmd: "eject_all" },
      { id: "sys_trash",     cat: "Storage",          icon: "trash",    title: "Empty macOS Trash", sub: "Permanently clear items currently in Trash", keywords: "clean delete bin empty trash", sysCmd: "empty_trash" },
      { id: "sys_hide_oth",  cat: "Focus Mode",       icon: "apps",     title: "Hide All Background Applications", sub: "Declutter screen for single-app focus", keywords: "focus clean hide others", sysCmd: "hide_others" },
      { id: "sys_lock",      cat: "Security",         icon: "shield",   title: "Lock Mac Screen", sub: "Engage macOS lock screen immediately", keywords: "lock away security password", sysCmd: "lock_screen" },
      { id: "sys_sleep_disp",cat: "Power",            icon: "moon",     title: "Sleep Display Now", sub: "Turn off monitor panels without sleeping background tasks", keywords: "screen off monitor dark", sysCmd: "sleep_display" },
      { id: "sys_saver",     cat: "Power",            icon: "photo",    title: "Start Screen Saver", sub: "Launch macOS ScreenSaverEngine", keywords: "screensaver idle", sysCmd: "start_screensaver" },
      { id: "sys_finder",    cat: "System Utility",   icon: "recents",  title: "Relaunch macOS Finder", sub: "Restart Finder cleanly if unresponsive", keywords: "killall finder restart", sysCmd: "restart_finder" },
      { id: "sys_dock",      cat: "System Utility",   icon: "apps",     title: "Relaunch macOS Dock & Mission Control", sub: "Restart Dock cleanly", keywords: "killall dock spaces", sysCmd: "restart_dock" },

      // Raycast Window Snapping & Management
      { id: "win_left",      cat: "Window Layout",    icon: "spacemap", title: "Window: Snap Left Half", sub: "Tile Canopy window to left 50% of display", keywords: "tile split left window magnet", sysCmd: "window_left" },
      { id: "win_right",     cat: "Window Layout",    icon: "spacemap", title: "Window: Snap Right Half", sub: "Tile Canopy window to right 50% of display", keywords: "tile split right window magnet", sysCmd: "window_right" },
      { id: "win_max",       cat: "Window Layout",    icon: "spacemap", title: "Window: Maximize to Screen", sub: "Fill visible desktop workspace cleanly", keywords: "zoom full maximize window", sysCmd: "window_maximize" },
      { id: "win_center",    cat: "Window Layout",    icon: "spacemap", title: "Window: Center Studio Frame (80%)", sub: "Balanced centered workstation frame", keywords: "center resize window", sysCmd: "window_center" },
      { id: "win_top",       cat: "Window Layout",    icon: "spacemap", title: "Window: Snap Top Half", sub: "Tile window to upper 50% of display", keywords: "tile top half", sysCmd: "window_top" },
      { id: "win_bottom",    cat: "Window Layout",    icon: "spacemap", title: "Window: Snap Bottom Half", sub: "Tile window to lower 50% of display", keywords: "tile bottom half", sysCmd: "window_bottom" },

      // Canopy Pulse & Spatial Studio Deep Commands
      { id: "cp_pulse",      cat: "Canopy Pulse",     icon: "pulse",    title: "Open Canopy Pulse — Hardware, Drives & Sweep Deck", sub: "Live M-series telemetry, volumes & verified cleanup · ⇧⌘I", keywords: "health dashboard storage care", run: () => runInMainOrLocal("openPulse", { tab: "overview" }, () => window.openCanopyStudio?.("overview", null, false)) },
      { id: "cp_sweep",      cat: "Canopy Pulse",     icon: "sweep",    title: "Open Pulse Sweep — Installers, Caches & ~/.cache", sub: "Reclaim disk space from .dmg files, logs & developer caches", keywords: "cleanup junk dmg cache purify", run: () => runInMainOrLocal("openPulse", { tab: "purify" }, () => window.openCanopyStudio?.("purify", null, false)) },
      { id: "cp_apps",       cat: "Canopy Pulse",     icon: "apps",     title: "Open Complete Application Uninstaller", sub: "Remove apps together with linked ~/Library folders", keywords: "uninstall remove app leftovers", run: () => runInMainOrLocal("openPulse", { tab: "curator" }, () => window.openCanopyStudio?.("curator", null, false)) },
      { id: "cp_cloud",      cat: "Canopy Pulse",     icon: "cloud",    title: "Open Cloud & Drives Manager", sub: "Inspect Google Drive, iCloud, OneDrive & external SSDs (0 B pull)", keywords: "gdrive onedrive icloud external ssd", run: () => runInMainOrLocal("openPulse", { tab: "cloud" }, () => window.openCanopyStudio?.("cloud", null, false)) },
      { id: "cp_toolbox",    cat: "Canopy Pulse",     icon: "toolbox",  title: "Open 16-Tool Precision Toolbox", sub: "Drive Speed Benchmark, Duplicates, Large Archives, LaunchAgents & Shield", keywords: "tools utilities duplicates snapshots benchmark speed", run: () => runInMainOrLocal("openPulse", { tab: "atelier" }, () => window.openCanopyStudio?.("atelier", null, false)) },
      { id: "cp_bench",      cat: "Canopy Pulse",     icon: "vitals",   title: "Run Drive & I/O Speed Benchmark", sub: "Uncached sequential Read/Write MB/s, small-file burst & 10k listing latency", keywords: "speed test disk ssd nvme benchmark mb/s", run: () => runInMainOrLocal("openBench", {}, () => window.openDriveSpeedBenchmarkModal?.()) },
      { id: "cp_ai_hub",     cat: "AI Co-Pilot",      icon: "spacemap", title: "AI Agent Hub — Connect Claude, ChatGPT & Gemini", sub: "1-click MCP server, canopy CLI, OpenAPI 127.0.0.1 bridge & Undo-safe guardrails · ⇧⌘M", keywords: "ai agent mcp claude chatgpt gemini codex cli openapi", run: () => runInMainOrLocal("openAgentHub", {}, () => window.openAIAgentHubModal?.()) },
      { id: "cp_tour",       cat: "Canopy Studio",    icon: "spacemap", title: "Interactive App Tour & Permissions Setup", sub: "Guided spotlight walkthrough + macOS permissions checklist", keywords: "tour onboarding welcome guide tutorial finder permissions", run: () => runInMainOrLocal("openTour", {}, () => window.startCanopyInteractiveTour?.(0)) },
      { id: "cp_permissions",cat: "Canopy Studio",    icon: "shield",   title: "Permissions & Disk Access Checklist", sub: "Verify Full Disk Access, Folders, External Drives, Cloud, Finder & Accessibility", keywords: "permissions privacy full disk access fda trash tcc accessibility", run: () => runInMainOrLocal("openPermissions", {}, () => window.openCanopyPlaybookModal?.("permissions")) },
      { id: "cp_playbook",   cat: "Canopy Studio",    icon: "documents",title: "Finder → Canopy 10× Playbook, Pro Tips & Hacks", sub: "Complete transition cheatsheet, hidden power hacks & keyboard shortcuts · ⌘/", keywords: "tips hacks shortcuts help playbook cheatsheet finder", run: () => runInMainOrLocal("openPlaybook", {}, () => window.openCanopyPlaybookModal?.("vsfinder")) },
      { id: "cp_studio",     cat: "Canopy Studio",    icon: "spacemap", title: "Switch to Canopy Studio — 2D Spatial Canvas", sub: "Interactive node-connected folder graph", keywords: "canvas folders workspace", run: () => runInMainOrLocal("openCanvas", {}, () => window.switchToCanvasPage?.()) },
      { id: "cp_organize",   cat: "Canopy Studio",    icon: "sweep",    title: "Smart Organize Active Folder — Rules & Dry-Run", sub: "Sort by Kind, Year-Month, or custom rules with 1-click Undo · ⌃⌘O", keywords: "organize tidy rules auto sort downloads", run: () => runInMainOrLocal("openOrganizer", {}, () => window.openSmartOrganizerModal?.()) },
      { id: "cp_quickcmd",   cat: "Canopy Studio",    icon: "dev",      title: "Run Command or Jump Path in Active Folder", sub: "Execute code ., git status, zsh commands or path jump · ⌘G", keywords: "address bar command shell git code path", run: () => runInMainOrLocal("openQuickCmd", {}, () => window.openQuickFolderCommandModal?.()) },
      { id: "cp_undo",       cat: "Canopy Studio",    icon: "clock",    title: "Undo Last Action (Canvas Layout, Group or File)", sub: "Revert layout, group, move, resize, close, note, rename, trash or organize · ⌘Z", keywords: "undo revert layout grid group put back trash", run: () => runInMainOrLocal("undoFileOp", {}, () => window.undoLastOperation?.()) },
      { id: "cp_redo",       cat: "Canopy Studio",    icon: "clock",    title: "Redo Last Action (Canvas Layout, Group or File)", sub: "Re-apply undone spatial layout, group or file transaction · ⇧⌘Z", keywords: "redo reapply layout group", run: () => runInMainOrLocal("redoFileOp", {}, () => window.redoLastOperation?.()) },
      { id: "cp_group",      cat: "Canopy Studio",    icon: "spacemap", title: "Group Folders on Spatial Canvas", sub: "Wrap selected folders or connected branch into a movable Spatial Group · ⌥⌘G", keywords: "group folders container frame bundle canvas", run: () => runInMainOrLocal("createGroup", {}, () => { window.switchToCanvasPage?.(); window.createSpatialGroup?.(); }) },
      { id: "cp_spotlock",   cat: "Canopy Studio",    icon: "shield",   title: "Lock / Unlock Group or Folder in Spot", sub: "Anchor a Spatial Group or folder card in spot on the canvas · ⇧⌘L", keywords: "lock pin spot anchor freeze group folder", run: () => runInMainOrLocal("lockSpot", {}, () => { window.switchToCanvasPage?.(); window.toggleActiveGroupOrCardSpotLock?.(); }) },
      { id: "cp_note",       cat: "Canopy Studio",    icon: "documents",title: "Add Spatial Sticky Note to Canvas", sub: "Drop an annotation card on the spatial workspace · ⌥⌘N", keywords: "sticky note memo canvas", run: () => runInMainOrLocal("addNote", {}, () => { window.switchToCanvasPage?.(); window.addSpatialNote?.({ style: "note" }); }) },
      { id: "cp_compare",    cat: "Canopy Studio",    icon: "dupes",    title: "Compare & 2-Way Sync Folders / Audit SHA-256 Duplicates", sub: "Side-by-side directory diff, 2s exFAT tolerance & verified sync · ⇧⌘K", keywords: "diff duplicate folders compare sync", run: () => runInMainOrLocal("openCompare", {}, () => window.openCompareModal?.()) },

      // Instant 5-Theme Architecture Switches (Applies Each Theme's Signature Default Font)
      { id: "th_brutal",     cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Neo-Brutalism (Light Risograph)", sub: "2.4px ink borders, hard offset shadows & SF Mono", keywords: "theme neobrutalism brutal light", run: () => runInMainOrLocal("setTheme", { theme: "neobrutalism", mode: "light" }, () => window.applyCanopyThemeChoice?.("neobrutalism", { mode: "light" })) },
      { id: "th_brutal_d",   cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Neo-Brutalism (Dark Ink)", sub: "High-contrast obsidian cards with electric yellow shadows & SF Mono", keywords: "theme neobrutalism dark", run: () => runInMainOrLocal("setTheme", { theme: "neobrutalism", mode: "dark" }, () => window.applyCanopyThemeChoice?.("neobrutalism", { mode: "dark" })) },
      { id: "th_glass",      cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Frosted Liquid Glass + Wallpaper", sub: "Translucent macOS blur refraction & SF Rounded", keywords: "theme glassmorphism liquid glass wallpaper", run: () => runInMainOrLocal("setTheme", { theme: "glassmorphism", mode: "dark" }, () => window.applyCanopyThemeChoice?.("glassmorphism", { mode: "dark" })) },
      { id: "th_bento",      cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Editorial Swiss Bento", sub: "Dieter Rams drafting grid & Helvetica Neue", keywords: "theme swiss bento light editorial", run: () => runInMainOrLocal("setTheme", { theme: "bento", mode: "light" }, () => window.applyCanopyThemeChoice?.("bento", { mode: "light" })) },
      { id: "th_aurora",     cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Canopy Aurora (Spatial Dark)", sub: "Bioluminescent emerald-cyan spatial palette & Avenir Next", keywords: "theme aurora dark emerald", run: () => runInMainOrLocal("setTheme", { theme: "aurora", mode: "dark" }, () => window.applyCanopyThemeChoice?.("aurora", { mode: "dark" })) },
      { id: "th_cinema",     cat: "Theme Engine",     icon: "toolbox",  title: "Theme: Cinema Grading Console", sub: "OLED charcoal bays, tungsten-amber & New York Serif", keywords: "theme cinema dark oled film", run: () => runInMainOrLocal("setTheme", { theme: "cinema", mode: "dark" }, () => window.applyCanopyThemeChoice?.("cinema", { mode: "dark" })) },
      { id: "th_flip",       cat: "Theme Engine",     icon: "sun",      title: "Flip Canopy Dark / Light Polarity", sub: "Toggle current Canopy theme between Dark and Light mode", keywords: "dark light mode toggle", run: () => runInMainOrLocal("flipMode", {}, () => window.toggleDarkLightMode?.()) },

      // 5 Curated Typography Pairings (Mix & Match Across Any Theme)
      { id: "fn_avenir",     cat: "Typography",       icon: "documents",title: "Font: Avenir Next (Spatial Geometric)", sub: "Signature default for Canopy Aurora · Mix onto any theme", keywords: "font typography avenir geometric sans", run: () => runInMainOrLocal("setFont", { font: "avenir" }, () => window.applyCanopyFontChoice?.("avenir")) },
      { id: "fn_rounded",    cat: "Typography",       icon: "documents",title: "Font: SF Rounded (Apple Optical Rounded)", sub: "Signature default for Frosted Liquid Glass · Mix onto any theme", keywords: "font typography sf rounded apple optical", run: () => runInMainOrLocal("setFont", { font: "rounded" }, () => window.applyCanopyFontChoice?.("rounded")) },
      { id: "fn_swiss",      cat: "Typography",       icon: "documents",title: "Font: Helvetica Neue (Swiss Grotesk)", sub: "Signature default for Editorial Swiss Bento · Mix onto any theme", keywords: "font typography helvetica neue swiss grotesk", run: () => runInMainOrLocal("setFont", { font: "swiss" }, () => window.applyCanopyFontChoice?.("swiss")) },
      { id: "fn_mono",       cat: "Typography",       icon: "documents",title: "Font: SF Mono (Technical Brutalist Mono)", sub: "Signature default for Neo-Brutalism · Mix onto any theme", keywords: "font typography sf mono monospace brutal", run: () => runInMainOrLocal("setFont", { font: "mono" }, () => window.applyCanopyFontChoice?.("mono")) },
      { id: "fn_editorial",  cat: "Typography",       icon: "documents",title: "Font: New York Serif (Editorial Cinema)", sub: "Signature default for Cinema Console · Mix onto any theme", keywords: "font typography new york serif charter editorial cinema", run: () => runInMainOrLocal("setFont", { font: "editorial" }, () => window.applyCanopyFontChoice?.("editorial")) }
    ];

    // Dynamically inject active Spatial Groups on the canvas so typing a group's name jumps straight to it!
    ((window.AppState && window.AppState.groups) || []).forEach(grp => {
      if (!grp || !grp.id) return;
      const cnt = window.getGroupMemberCards ? window.getGroupMemberCards(grp.id).length : 0;
      cmds.push({
        id: `focus_grp_${grp.id}`,
        cat: "Spatial Group",
        icon: "spacemap",
        title: `Jump to Group: ${grp.title || "Folder Group"}${grp.locked ? " (Locked)" : ""}`,
        sub: `${cnt} folder${cnt === 1 ? "" : "s"} on active canvas${grp.collapsed ? " · Collapsed" : ""}`,
        keywords: `group jump focus ${(grp.title || "").toLowerCase()}`,
        run: () => runInMainOrLocal("focusGroup", { groupId: grp.id }, () => window.centerOnGroup?.(grp.id))
      });
    });

    // Dynamically inject "Eject <Volume>" & "Open <Drive / Cloud>" commands for every mounted volume!
    (locations || []).forEach(loc => {
      if (!loc || !loc.path || loc.kind === "trash") return;
      if (loc.isOnline && loc.isEjectable) {
        cmds.push({
          id: `eject_${loc.path}`,
          cat: "External Drive",
          icon: "bootssd",
          title: `Eject ${loc.name}`,
          sub: `Safely unmount ${loc.path} (${fmtBytes(loc.freeBytes || 0)} free)`,
          keywords: `eject unmount external drive ${loc.name.toLowerCase()}`,
          run: async () => {
            const r = await bridgeCall("eject", { path: loc.path });
            showNotice(r?.error ? `Eject failed: ${r.error}` : `⏏ Safely ejected ${loc.name}`, !!r?.error);
          }
        });
      }
      if (loc.isOnline) {
        cmds.push({
          id: `open_vol_${loc.path}`,
          cat: loc.kind === "cloud" ? "Cloud Vault" : "Mounted Volume",
          icon: loc.icon || "bootssd",
          title: `Open Volume: ${loc.name}`,
          sub: `${loc.path}${loc.totalBytes ? ` · ${fmtBytes(loc.freeBytes)} free of ${fmtBytes(loc.totalBytes)}` : " · 0 B Cloud Auto-Pull"}`,
          keywords: `drive volume cloud open ${loc.name.toLowerCase()}`,
          run: () => runInMainOrLocal("openPath", { path: loc.path, name: loc.name, isDir: true }, () => {
            window.switchToCanvasPage?.();
            window.openOrFocusRootCard?.(loc.path, loc.name);
          })
        });
      }
    });

    return cmds;
  }

  /* ==================== 4. LIVE OMNI STATE, CATALOG CACHE & RENDERER ==================== */

  const OmniState = {
    bootstrapped: false,
    apps: [],
    panes: [],
    clipboard: [],
    locations: [],
    category: "all", // "all" | "apps" | "commands" | "files" | "clipboard" | "shell"
    query: "",
    items: [],
    activeIndex: 0,
    searchSeq: 0,
    lastShellOutput: null,
    lastAIAnswer: null
  };

  const CATEGORIES = ["all", "apps", "commands", "files", "clipboard", "shell"];

  async function ensureOmniCatalog(force = false) {
    if (OmniState.bootstrapped && !force) return;
    const res = await bridgeCall("omniBootstrap", { force });
    if (res && res.ok) {
      OmniState.apps = Array.isArray(res.apps) ? res.apps : [];
      OmniState.panes = Array.isArray(res.panes) ? res.panes : [];
      OmniState.clipboard = Array.isArray(res.clipboard) ? res.clipboard : [];
      if (Array.isArray(res.locations) && res.locations.length) {
        OmniState.locations = res.locations;
      } else if (window.AppState?.sidebar?.locations) {
        OmniState.locations = window.AppState.sidebar.locations;
      }
      OmniState.bootstrapped = true;
    }
  }

  async function refreshClipboardSilent() {
    const res = await bridgeCall("omniClipboardList");
    if (res && Array.isArray(res.entries)) {
      OmniState.clipboard = res.entries;
    }
  }

  function omniGlyph(kind) {
    if (typeof window.buildCanopyThemeIcon === "function") {
      const supported = ["pulse", "sweep", "apps", "vitals", "clutter", "spacemap", "cloud", "shield", "toolbox", "dev", "dupes", "photo", "clock"];
      if (supported.includes(kind)) return window.buildCanopyThemeIcon(kind);
    }
    const CI = window.CanopyIcons || {};
    return CI[kind] || CI.spark || "⌘";
  }

  function openPathInStudio(path, name, isDir, parentPath) {
    hideOmniPanel();
    if (IS_STANDALONE) {
      bridgeCall("omniOpenInMainApp", {
        targetAction: "openPath",
        path,
        name: name || path.split("/").pop(),
        isDir: !!isDir,
        parentPath: parentPath || path.split("/").slice(0, -1).join("/") || "/"
      });
      return;
    }
    window.switchToCanvasPage?.();
    if (isDir) {
      window.openOrFocusRootCard?.(path, name || path.split("/").pop());
    } else {
      const pDir = parentPath || path.split("/").slice(0, -1).join("/") || "/";
      window.openOrFocusRootCard?.(pDir, pDir.split("/").pop() || pDir).then(parentCard => {
        if (!parentCard || !window.AppState) return;
        window.AppState.selectedPaths.clear();
        window.AppState.selectedPaths.add(path);
        window.refreshSelectionHighlights?.();
        const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(parentCard.id)}"]`);
        const row = window.findEntryElement?.(cardEl, path);
        if (row) window.scrollEntryIntoCardView?.(cardEl, row, true);
      });
    }
  }

  function hideOmniPanel() {
    if (IS_STANDALONE) {
      bridgeCall("omniClose");
      return;
    }
    document.getElementById("search-results-panel")?.classList.add("hidden");
  }

  async function runOmniQuery(rawQ, opts = {}) {
    const panel = document.getElementById("search-results-panel");
    const listEl = document.getElementById("search-results-list");
    const titleEl = document.getElementById("search-results-title");
    if (!panel || !listEl) return;

    const q = (rawQ ?? "").trim();
    const low = q.toLowerCase();
    OmniState.query = q;

    if (!IS_STANDALONE && !q && !opts.keepOpenWhenEmpty) {
      panel.classList.add("hidden");
      return;
    }
    panel.classList.remove("hidden");

    const mySeq = ++OmniState.searchSeq;
    await ensureOmniCatalog(false);
    if (mySeq !== OmniState.searchSeq) return;

    if (!IS_STANDALONE && window.AppState?.sidebar?.locations) {
      OmniState.locations = window.AppState.sidebar.locations;
    }

    // Auto-detect explicit prefixes ("> cmd" => shell, "clip " => clipboard)
    const isShellPrefix = q.startsWith(">");
    const effectiveCat = isShellPrefix ? "shell" : OmniState.category;

    const builtItems = [];

    /* --- A. SHELL COMMAND RUNNER ("> uptime", or Shell tab) --- */
    if (effectiveCat === "shell" || isShellPrefix) {
      const shellCmd = isShellPrefix ? q.slice(1).trim() : q;
      const presets = IS_WIN ? [
        { cmd: "Get-PSDrive -PSProvider FileSystem", desc: "Mounted Windows drives & capacity table" },
        { cmd: "cmd /c ver", desc: "Windows build version & NT kernel" },
        { cmd: "ipconfig", desc: "Network adapters, IPv4/IPv6 & DNS gateways" },
        { cmd: "Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores", desc: "Processor model & core topology" },
        { cmd: "Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus", desc: "Power source & battery state" }
      ] : [
        { cmd: "df -h", desc: "Mounted disk & volume capacity table" },
        { cmd: "uptime", desc: "System uptime & kernel 1/5/15m load averages" },
        { cmd: "sw_vers && uname -m", desc: "macOS build version & Apple Silicon architecture" },
        { cmd: "pmset -g batt", desc: "Power source & battery state" },
        { cmd: "networksetup -listallhardwareports", desc: "Hardware network interfaces & MAC ports" }
      ];
      if (shellCmd) {
        builtItems.push({
          type: "shell",
          section: IS_WIN ? "Quick PowerShell Runner" : "Quick Zsh Runner",
          title: `Run: ${shellCmd}`,
          sub: IS_WIN
            ? "Executes locally via PowerShell (4.5s guard) · Output streams into preview pane"
            : "Executes locally via /bin/zsh (4.5s guard) · Output streams into preview pane",
          badge: "↵ Run Shell",
          shellCmd,
          primaryVerb: "Run Command",
          secondaryVerb: "Copy Output",
          primary: async () => {
            OmniState.lastShellOutput = { cmd: shellCmd, output: "Running…", ok: true };
            renderPreviewPane();
            const r = await bridgeCall("omniSystemCommand", { commandId: "run_shell", argument: shellCmd });
            OmniState.lastShellOutput = { cmd: shellCmd, output: r?.output || r?.message || "", exitCode: r?.exitCode ?? 0, ok: !!r?.ok };
            renderPreviewPane();
          },
          secondary: () => {
            if (OmniState.lastShellOutput?.output) {
              bridgeCall("copyToClipboard", { text: OmniState.lastShellOutput.output });
              showNotice("Copied shell output to clipboard");
            }
          }
        });
      }
      presets.filter(p => !shellCmd || p.cmd.includes(shellCmd.toLowerCase()) || p.desc.toLowerCase().includes(shellCmd.toLowerCase())).forEach(p => {
        builtItems.push({
          type: "shell",
          section: "Shell Quick Presets",
          title: `> ${p.cmd}`,
          sub: p.desc,
          badge: "Preset",
          shellCmd: p.cmd,
          primaryVerb: "Run Preset",
          secondaryVerb: "Copy Cmd",
          primary: async () => {
            OmniState.lastShellOutput = { cmd: p.cmd, output: "Running…", ok: true };
            renderPreviewPane();
            const r = await bridgeCall("omniSystemCommand", { commandId: "run_shell", argument: p.cmd });
            OmniState.lastShellOutput = { cmd: p.cmd, output: r?.output || "", exitCode: r?.exitCode ?? 0, ok: !!r?.ok };
            renderPreviewPane();
          },
          secondary: () => {
            bridgeCall("copyToClipboard", { text: p.cmd });
            showNotice(`Copied "${p.cmd}"`);
          }
        });
      });
    }

    /* --- B. INSTANT CALCULATOR / UNIT / CURRENCY / TIMECODE / COLOR CARD --- */
    if (effectiveCat === "all" && q && !isShellPrefix) {
      const smart = evaluateSmartInstantQuery(q);
      if (smart) {
        builtItems.push({
          type: "calc",
          section: "Instant Answer",
          title: smart.answer || smart.title,
          sub: smart.subtitle,
          badge: smart.badge || "Instant",
          smart,
          primaryVerb: "Copy Answer",
          secondaryVerb: "Copy Expression",
          primary: () => {
            bridgeCall("copyToClipboard", { text: smart.copyValue, close: IS_STANDALONE });
            showNotice(`Copied ${smart.copyValue} to clipboard`);
            if (!IS_STANDALONE) hideOmniPanel();
          },
          secondary: () => {
            const full = `${smart.expression || q} = ${smart.copyValue}`;
            bridgeCall("copyToClipboard", { text: full });
            showNotice(`Copied "${full}"`);
          }
        });
      }
    }

    /* --- C. DIRECT POSIX PATH JUMP ("~/...", "/Volumes/...", "/Applications/...") --- */
    if ((effectiveCat === "all" || effectiveCat === "files") && (q.startsWith("/") || q.startsWith("~/")) && q.length >= 2) {
      const homePath = window.AppState?.sidebar?.homePath || "";
      const resolved = q.startsWith("~/") && homePath ? homePath + q.slice(1) : q;
      builtItems.push({
        type: "pathjump",
        section: "Direct Path Jump",
        title: `Go to Path: ${resolved}`,
        sub: "Open directory directly on Canopy Studio canvas (or ⌥↵ in Finder)",
        badge: "Path",
        path: resolved,
        primaryVerb: "Open in Studio",
        secondaryVerb: "Open in Terminal",
        primary: () => openPathInStudio(resolved, resolved.split("/").pop() || resolved, true, resolved),
        secondary: () => { hideOmniPanel(); bridgeCall("openTerminal", { path: resolved }); },
        revealPath: resolved
      });
    }

    /* --- D. DYNAMIC PARAMETERIZED COMMANDS ("vol 45", "kill safari", "quit claude") --- */
    if ((effectiveCat === "all" || effectiveCat === "commands") && q) {
      const volM = low.match(/^(?:vol|volume)\s+(\d{1,3})%?$/);
      if (volM) {
        const lvl = Math.min(100, Math.max(0, parseInt(volM[1], 10)));
        builtItems.push({
          type: "command",
          section: "Instant Audio Control",
          iconKind: "music",
          title: `Set macOS Output Volume to ${lvl}%`,
          sub: "Applies immediately across active macOS audio output device",
          badge: "Audio",
          primaryVerb: "Set Volume",
          secondaryVerb: "Sound Settings",
          primary: async () => {
            const r = await bridgeCall("omniSystemCommand", { commandId: "volume_set", argument: String(lvl) });
            showNotice(r?.message || `Volume set to ${lvl}%`);
            hideOmniPanel();
          },
          secondary: () => {
            hideOmniPanel();
            bridgeCall("omniOpenPane", { uri: "x-apple.systempreferences:com.apple.Sound-Settings.extension" });
          }
        });
      }

      const quitM = low.match(/^(?:quit|kill|close|force quit)\s+(.+)$/);
      if (quitM) {
        const targetQ = quitM[1].trim();
        const isForce = low.startsWith("kill") || low.startsWith("force");
        OmniState.apps
          .filter(a => a.isRunning && scoreMatch(targetQ, a.name, a.acronym, a.bundleId) > 0)
          .slice(0, 5)
          .forEach(app => {
            builtItems.push({
              type: "app",
              section: isForce ? "Force Terminate Running App" : "Quit Running Application",
              app,
              title: `${isForce ? "Force Quit" : "Quit"} ${app.name}`,
              sub: `Running (PID ${app.pid}) · ${app.path}`,
              badge: isForce ? "Force Quit" : "Quit App",
              primaryVerb: isForce ? "Force Quit" : "Quit App",
              secondaryVerb: "Switch to App",
              primary: async () => {
                const r = await bridgeCall("omniQuitApp", { path: app.path, force: isForce });
                showNotice(r?.message || `Quit ${app.name}`, !r?.ok);
                await ensureOmniCatalog(true);
                runOmniQuery(OmniState.query, { keepOpenWhenEmpty: true });
              },
              secondary: () => { hideOmniPanel(); bridgeCall("omniLaunchApp", { path: app.path }); },
              revealPath: app.path
            });
          });
      }
    }

    /* --- E. APPLICATIONS LAUNCHER (INSTALLED + RUNNING APPS) --- */
    if (effectiveCat === "all" || effectiveCat === "apps") {
      let matchedApps = [];
      if (!q) {
        // Show running applications first + top signature apps when query is empty!
        const runningApps = OmniState.apps.filter(a => a.isRunning && !a.name.startsWith("Canopy"));
        const otherApps = OmniState.apps.filter(a => !a.isRunning).slice(0, Math.max(2, 8 - runningApps.length));
        matchedApps = [...runningApps.slice(0, 6), ...otherApps].slice(0, effectiveCat === "apps" ? 40 : 6);
      } else {
        matchedApps = OmniState.apps
          .map(a => {
            const s = scoreMatch(low, a.name, a.acronym, `${a.bundleName} ${a.category} ${a.bundleId}`, true);
            return s > 0 ? { app: a, score: s + (a.isRunning ? 22 : 0) } : null;
          })
          .filter(Boolean)
          .sort((a, b) => b.score - a.score)
          .slice(0, effectiveCat === "apps" ? 45 : 8)
          .map(x => x.app);
      }

      matchedApps.forEach(app => {
        builtItems.push({
          type: "app",
          section: q ? "Applications" : "Running & Installed Apps",
          app,
          title: app.name,
          sub: `${app.isRunning ? `● Running (PID ${app.pid}) · ` : ""}${app.category}${app.version ? ` · v${app.version}` : ""}`,
          badge: app.isRunning ? "Switch ↗" : "Launch",
          primaryVerb: app.isRunning ? "Switch to App" : "Launch App",
          secondaryVerb: "Open in Studio",
          primary: async () => {
            hideOmniPanel();
            const r = await bridgeCall("omniLaunchApp", { path: app.path });
            if (r && r.error) showNotice(r.error, true);
          },
          secondary: () => openPathInStudio(app.path, app.name, false, app.parentPath),
          revealPath: app.path
        });
      });
    }

    /* --- F. SYSTEM SETTINGS PANES & RAYCAST / STUDIO COMMANDS --- */
    if (effectiveCat === "all" || effectiveCat === "commands") {
      const allCmds = getBuiltInCommands(OmniState.locations);
      let matchedCmds = [];
      if (!q) {
        matchedCmds = allCmds.slice(0, effectiveCat === "commands" ? 35 : 6);
      } else {
        matchedCmds = allCmds
          .map(c => {
            const s = scoreMatch(low, c.title, "", `${c.cat} ${c.sub} ${c.keywords || ""}`);
            return s > 0 ? { cmd: c, score: s } : null;
          })
          .filter(Boolean)
          .sort((a, b) => b.score - a.score)
          .slice(0, effectiveCat === "commands" ? 35 : 6)
          .map(x => x.cmd);
      }

      matchedCmds.forEach(c => {
        builtItems.push({
          type: "command",
          section: "System & Studio Commands",
          cmd: c,
          iconKind: c.icon || "toolbox",
          title: c.title,
          sub: c.sub,
          badge: c.cat || "Command",
          primaryVerb: "Run Command",
          secondaryVerb: "Copy Name",
          primary: async () => {
            if (c.switchTab) {
              await setOmniCategory(c.switchTab);
              return;
            }
            if (c.sysCmd) {
              const keep = c.sysCmd === "purify_ram" || c.sysCmd === "flush_dns" || c.sysCmd === "copy_ip";
              if (!keep) hideOmniPanel();
              const r = await bridgeCall("omniSystemCommand", { commandId: c.sysCmd });
              if (r?.message && !r?.cancelled) showNotice(r.message, !r.ok);
              if (keep && !IS_STANDALONE) hideOmniPanel();
              return;
            }
            hideOmniPanel();
            if (c.run) await c.run();
          },
          secondary: () => {
            bridgeCall("copyToClipboard", { text: c.title });
            showNotice(`Copied "${c.title}"`);
          }
        });
      });

      // Match macOS System Settings Deep-Link Panes
      if (q || effectiveCat === "commands") {
        const matchedPanes = (OmniState.panes || [])
          .map(p => {
            const s = q ? scoreMatch(low, p.name, "", `settings preferences ${p.keywords || ""}`) : 100;
            return s > 0 ? { pane: p, score: s } : null;
          })
          .filter(Boolean)
          .sort((a, b) => b.score - a.score)
          .slice(0, effectiveCat === "commands" ? 18 : 4)
          .map(x => x.pane);

        matchedPanes.forEach(p => {
          builtItems.push({
            type: "pane",
            section: "macOS System Settings",
            pane: p,
            title: p.name,
            sub: "Open directly in macOS System Settings",
            badge: "Settings ↗",
            primaryVerb: "Open Settings",
            secondaryVerb: "Copy URI",
            primary: () => {
              hideOmniPanel();
              bridgeCall("omniOpenPane", { uri: p.uri });
            },
            secondary: () => {
              bridgeCall("copyToClipboard", { text: p.uri });
              showNotice("Copied System Settings URI");
            }
          });
        });
      }
    }

    /* --- G. CLIPBOARD HISTORY VAULT --- */
    const wantsClip = effectiveCat === "clipboard" || (effectiveCat === "all" && (low.startsWith("clip") || low.startsWith("paste")));
    if (wantsClip || (!q && effectiveCat === "all" && OmniState.clipboard.length > 0)) {
      await refreshClipboardSilent();
      if (mySeq !== OmniState.searchSeq) return;
      const clipFilter = (low.startsWith("clip ") ? q.slice(5) : (effectiveCat === "clipboard" ? q : "")).trim().toLowerCase();
      const clips = OmniState.clipboard
        .filter(c => !clipFilter || (c.text || "").toLowerCase().includes(clipFilter) || (c.sourceApp || "").toLowerCase().includes(clipFilter))
        .slice(0, effectiveCat === "clipboard" ? 40 : (wantsClip ? 8 : 2));

      clips.forEach(cb => {
        builtItems.push({
          type: "clipboard",
          section: "Clipboard History (Local & Password-Safe)",
          clip: cb,
          title: `${cb.pinned ? "📌 " : ""}${cb.preview || "(Clipboard item)"}`,
          sub: `From ${cb.sourceApp || "macOS"} · ${cb.kind === "files" ? `${(cb.paths || []).length} file(s)` : `${cb.charCount || 0} chars`}`,
          badge: cb.kind === "color" ? cb.text.trim() : "Copy ↵",
          primaryVerb: "Copy to Clipboard",
          secondaryVerb: cb.pinned ? "Unpin Item" : "Pin Item",
          primary: async () => {
            const r = await bridgeCall("omniClipboardActivate", { id: cb.id });
            showNotice(r?.ok ? `Copied to pasteboard: ${cb.preview.slice(0, 42)}` : "Could not restore clipboard item", !r?.ok);
            if (!IS_STANDALONE) hideOmniPanel();
          },
          secondary: async () => {
            const r = await bridgeCall("omniClipboardPin", { id: cb.id });
            if (r?.entries) OmniState.clipboard = r.entries;
            runOmniQuery(OmniState.query, { keepOpenWhenEmpty: true });
          }
        });
      });
    }

    /* --- H. HYBRID FILES, FOLDERS & UNPLUGGED OFFLINE VAULTS SEARCH --- */
    if ((effectiveCat === "all" || effectiveCat === "files") && q && !isShellPrefix && q.length >= 2) {
      if (titleEl) titleEl.textContent = `Searching “${q}”…`;
      const sRes = await bridgeCall("omniSearch", { query: q });
      if (mySeq !== OmniState.searchSeq) return;
      const fileHits = (sRes?.results || []).slice(0, effectiveCat === "files" ? 65 : 18);
      fileHits.forEach(h => {
        builtItems.push({
          type: "file",
          section: "Files, Drives & Offline Vaults",
          file: h,
          title: h.name,
          sub: h.path,
          badge: h.isOnline ? (h.volumeName || "Local") : `Offline: ${h.volumeName || "Vault"}`,
          isOffline: !h.isOnline,
          primaryVerb: "Open in Studio",
          secondaryVerb: h.isDir ? "Open in Finder" : "Open File",
          primary: () => openPathInStudio(h.path, h.name, !!h.isDir, h.parentPath),
          secondary: () => {
            hideOmniPanel();
            if (h.isDir) bridgeCall("reveal", { paths: [h.path] });
            else bridgeCall("open", { paths: [h.path] });
          },
          revealPath: h.isOnline ? h.path : null
        });
      });
    }

    /* --- I. QUICK WEB SEARCH & URL LAUNCH FALLBACK --- */
    if (effectiveCat === "all" && q && !isShellPrefix) {
      // Direct URL or domain (e.g., "https://neomyth.ai" or "github.com/neomyth-ai")
      const isDirectURL = /^https?:\/\/\S+$/i.test(q) || (/^[a-z0-9-]+(\.[a-z]{2,})+(\/\S*)?$/i.test(q) && !q.endsWith(".dmg") && !q.endsWith(".pkg") && !q.endsWith(".mov") && !q.endsWith(".mp4") && !q.endsWith(".png") && !q.endsWith(".jpg") && !q.endsWith(".pdf") && !q.endsWith(".zip"));
      if (isDirectURL) {
        const url = /^https?:\/\//i.test(q) ? q : `https://${q}`;
        builtItems.unshift({
          type: "web",
          section: "Open Web URL",
          title: `Open ${url}`,
          sub: "Launch directly in default macOS web browser",
          badge: "URL ↗",
          url,
          primaryVerb: "Open URL",
          secondaryVerb: "Copy URL",
          primary: () => { hideOmniPanel(); bridgeCall("openExternalURL", { url }); },
          secondary: () => { bridgeCall("copyToClipboard", { text: url }); showNotice("Copied URL"); }
        });
      }

      // Prefix quicklinks: "g ...", "gh ...", "yt ...", "ddg ..."
      const bangMap = {
        "g ":   ["Google",     u => `https://www.google.com/search?q=${encodeURIComponent(u)}`],
        "gh ":  ["GitHub",     u => `https://github.com/search?q=${encodeURIComponent(u)}`],
        "yt ":  ["YouTube",    u => `https://www.youtube.com/results?search_query=${encodeURIComponent(u)}`],
        "ddg ": ["DuckDuckGo", u => `https://duckduckgo.com/?q=${encodeURIComponent(u)}`]
      };
      for (const [pfx, [prov, buildU]] of Object.entries(bangMap)) {
        if (low.startsWith(pfx) && q.length > pfx.length) {
          const term = q.slice(pfx.length).trim();
          const url = buildU(term);
          builtItems.unshift({
            type: "web",
            section: "Quick Web Bang",
            title: `Search ${prov} for “${term}”`,
            sub: url,
            badge: `${prov} ↗`,
            url,
            primaryVerb: `Search ${prov}`,
            secondaryVerb: "Copy Link",
            primary: () => { hideOmniPanel(); bridgeCall("openExternalURL", { url }); },
            secondary: () => { bridgeCall("copyToClipboard", { text: url }); showNotice("Copied search URL"); }
          });
        }
      }

      const gUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
      builtItems.push({
        type: "web",
        section: "Web Quicklinks",
        title: `Search Google for “${q}”`,
        sub: "Open web search in default browser (Tip: prefix g, gh, yt, or ddg)",
        badge: "Web ↗",
        url: gUrl,
        primaryVerb: "Search Web",
        secondaryVerb: "Search GitHub",
        primary: () => { hideOmniPanel(); bridgeCall("openExternalURL", { url: gUrl }); },
        secondary: () => { hideOmniPanel(); bridgeCall("openExternalURL", { url: `https://github.com/search?q=${encodeURIComponent(q)}` }); }
      });
    }

    OmniState.items = builtItems;
    OmniState.activeIndex = 0;

    if (titleEl) {
      titleEl.textContent = q
        ? `${builtItems.length} result${builtItems.length === 1 ? "" : "s"}`
        : `${OmniState.apps.filter(a => a.isRunning).length} running · ${OmniState.apps.length} apps`;
    }

    renderResultsList();
    renderPreviewPane();
    syncFooterVerbs();
  }

  function renderIconForOmniItem(it) {
    if (it.type === "app" && it.app?.path) {
      return `
        <span class="omni-app-ico-wrap">
          <img class="omni-app-ico" src="${thumbUrl("icon", `path=${encodeURIComponent(it.app.path)}&size=64`)}" alt="" loading="lazy" />
          ${it.app.isRunning ? `<span class="omni-running-dot" title="Running"></span>` : ""}
        </span>`;
    }
    if (it.type === "pane") {
      if (IS_WIN) {
        return `<span class="omni-vec-ico">${omniGlyph("toolbox")}</span>`;
      }
      return `<span class="omni-app-ico-wrap"><img class="omni-app-ico" src="${thumbUrl("icon", `path=${encodeURIComponent("/System/Applications/System Settings.app")}&size=64`)}" alt="" /></span>`;
    }
    if (it.type === "calc") {
      if (it.smart?.kind === "color") {
        return `<span class="omni-color-chip" style="background:${esc(it.smart.colorHex)}"></span>`;
      }
      return `<span class="omni-vec-ico">${omniGlyph("toolbox")}</span>`;
    }
    if (it.type === "command") {
      return `<span class="omni-vec-ico">${omniGlyph(it.iconKind || "toolbox")}</span>`;
    }
    if (it.type === "clipboard") {
      if (it.clip?.kind === "color") {
        return `<span class="omni-color-chip" style="background:${esc(it.clip.text.trim())}"></span>`;
      }
      return `<span class="omni-vec-ico">${window.CanopyIcons?.documents || "📋"}</span>`;
    }
    if (it.type === "shell") {
      return `<span class="omni-vec-ico">${omniGlyph("dev")}</span>`;
    }
    if (it.type === "file" && it.file) {
      if (typeof window.iconForEntry === "function") {
        return `<span class="entry-icon">${window.iconForEntry(it.file)}</span>`;
      }
      return `<span class="omni-vec-ico">${it.file.isDir ? (window.CanopyIcons?.folderFill || "📁") : (window.CanopyIcons?.documents || "📄")}</span>`;
    }
    return `<span class="omni-vec-ico">${window.CanopyIcons?.search || "↗"}</span>`;
  }

  let pointerMovedSinceRender = false;
  window.addEventListener("mousemove", (ev) => {
    if (!OmniState.isOpen && !IS_STANDALONE) return;
    if (Math.abs(ev.movementX || 0) + Math.abs(ev.movementY || 0) > 1) {
      pointerMovedSinceRender = true;
    }
  }, { passive: true });

  function renderResultsList() {
    pointerMovedSinceRender = false;
    const listEl = document.getElementById("search-results-list");
    if (!listEl) return;

    if (!OmniState.items.length) {
      listEl.innerHTML = `<div class="omni-empty-state">No matches found for “${esc(OmniState.query)}”.<br/><span>Try an app acronym, math expression, unit conversion, or &gt; shell command.</span></div>`;
      return;
    }

    let html = "";
    let lastSection = "";
    OmniState.items.forEach((it, idx) => {
      if (it.section && it.section !== lastSection) {
        lastSection = it.section;
        html += `<div class="omni-section-hdr">${esc(it.section)}</div>`;
      }
      const activeCls = idx === OmniState.activeIndex ? " omni-active" : "";
      const dragAttr = (it.type === "file" && it.file?.isOnline && !IS_STANDALONE)
        ? ` data-drag-path="${esc(it.file.path)}"`
        : "";
      const badgeCls = it.isOffline ? "search-hit-vol offline" : "omni-cmd-badge";
      html += `
        <div class="search-hit omni-row${activeCls}" data-omni-idx="${idx}"${dragAttr}>
          ${renderIconForOmniItem(it)}
          <div class="search-hit-main">
            <div class="search-hit-name">${esc(it.title)}</div>
            <div class="search-hit-path">${esc(it.sub || "")}</div>
          </div>
          <span class="${badgeCls}">${esc(it.badge || "")}</span>
        </div>`;
    });

    listEl.innerHTML = html;

    listEl.querySelectorAll("[data-omni-idx]").forEach(row => {
      const idx = Number(row.dataset.omniIdx);
      if (row.dataset.dragPath && typeof window.bindPlainNativeDrag === "function") {
        window.bindPlainNativeDrag(row, () => [row.dataset.dragPath]);
      }
      row.addEventListener("mousemove", () => {
        if (!pointerMovedSinceRender) return;
        if (OmniState.activeIndex !== idx) {
          OmniState.activeIndex = idx;
          highlightActiveRow(false);
          renderPreviewPane();
          syncFooterVerbs();
        }
      });
      row.addEventListener("click", (ev) => {
        if (window.__suppressClickAfterDrag) return;
        const item = OmniState.items[idx];
        if (!item) return;
        if (ev.metaKey && item.secondary) item.secondary();
        else if (ev.altKey && item.revealPath) { hideOmniPanel(); bridgeCall("reveal", { paths: [item.revealPath] }); }
        else item.primary?.();
      });
    });
  }

  function highlightActiveRow(scrollIntoView = true) {
    const listEl = document.getElementById("search-results-list");
    if (!listEl) return;
    const rows = listEl.querySelectorAll("[data-omni-idx]");
    rows.forEach((r, i) => r.classList.toggle("omni-active", i === OmniState.activeIndex));
    if (scrollIntoView && rows[OmniState.activeIndex]) {
      rows[OmniState.activeIndex].scrollIntoView({ block: "nearest" });
    }
  }

  function syncFooterVerbs() {
    const cur = OmniState.items[OmniState.activeIndex];
    const pEl = document.getElementById("omni-primary-verb");
    const sEl = document.getElementById("omni-secondary-verb");
    if (pEl) pEl.textContent = cur?.primaryVerb || "Open";
    if (sEl) sEl.textContent = cur?.secondaryVerb || "Studio";
  }

  function renderPreviewPane() {
    const pane = document.getElementById("omni-preview-pane");
    if (!pane) return;
    const it = OmniState.items[OmniState.activeIndex];
    if (!it) {
      pane.innerHTML = `<div class="omni-pv-empty">Type an app name, math formula, unit/currency conversion, #HEX color, or &gt; shell command.</div>`;
      return;
    }

    // 1. Instant Calculator / Converter / Color Inspector Card
    if (it.type === "calc" && it.smart) {
      const sm = it.smart;
      pane.innerHTML = `
        <div class="omni-pv-card">
          <div class="omni-pv-kicker">${esc(sm.badge || "INSTANT ANSWER")}</div>
          ${sm.kind === "color"
            ? `<div class="omni-pv-swatch" style="background:${esc(sm.colorHex)}"><span>${esc(sm.colorHex)}</span></div>`
            : `<div class="omni-pv-expr">${esc(sm.expression || OmniState.query)}</div>
               <div class="omni-pv-bignum">${esc(sm.answer)}</div>`}
          <div class="omni-pv-table">
            ${(sm.rows || []).map(([k, v]) => `
              <div class="omni-pv-kv">
                <span>${esc(k)}</span>
                <strong data-copy-val="${esc(v)}" title="Click to copy">${esc(v)}</strong>
              </div>`).join("")}
          </div>
          <div class="omni-pv-actions">
            <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ Copy ${esc(sm.copyValue.slice(0, 18))}</button>
            <button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ Copy Full Formula</button>
          </div>
        </div>`;
      bindPreviewButtons(pane, it);
      return;
    }

    // 2. Application Inspector Card
    if (it.type === "app" && it.app) {
      const a = it.app;
      pane.innerHTML = `
        <div class="omni-pv-card">
          <div class="omni-pv-app-hero">
            <img class="omni-pv-app-icon" src="${thumbUrl("icon", `path=${encodeURIComponent(a.path)}&size=128`)}" alt="" />
            <div>
              <div class="omni-pv-kicker">${a.isRunning ? `● RUNNING · PID ${a.pid}` : esc(a.category || "APPLICATION")}</div>
              <div class="omni-pv-title">${esc(a.name)}</div>
              ${a.version ? `<div class="omni-pv-sub">Version ${esc(a.version)}</div>` : ""}
            </div>
          </div>
          <div class="omni-pv-table">
            <div class="omni-pv-kv"><span>Status</span><strong>${a.isRunning ? `Active (PID ${a.pid})` : "Installed · Ready"}</strong></div>
            ${a.bundleId ? `<div class="omni-pv-kv"><span>Bundle ID</span><strong>${esc(a.bundleId)}</strong></div>` : ""}
            ${a.acronym ? `<div class="omni-pv-kv"><span>Quick Acronym</span><strong>“${esc(a.acronym)}”</strong></div>` : ""}
            <div class="omni-pv-kv"><span>Location</span><strong style="word-break:break-all">${esc(a.path)}</strong></div>
          </div>
          <div class="omni-pv-actions">
            <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ ${a.isRunning ? "Switch to App" : "Launch Application"}</button>
            <button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ Show on Studio Canvas</button>
            <button type="button" class="omni-act-btn" id="pv-btn-reveal">⌥↵ Reveal in Finder</button>
            ${a.isRunning && !a.name.startsWith("Canopy") ? `<button type="button" class="omni-act-btn danger" id="pv-btn-quit-app">Quit ${esc(a.name)}</button>` : ""}
            ${!a.isSystem && !a.name.startsWith("Canopy") ? `<button type="button" class="omni-act-btn" id="pv-btn-uninstall-pulse">Inspect in Pulse Uninstaller →</button>` : ""}
          </div>
        </div>`;
      bindPreviewButtons(pane, it);
      pane.querySelector("#pv-btn-quit-app")?.addEventListener("click", async () => {
        const r = await bridgeCall("omniQuitApp", { path: a.path, force: false });
        showNotice(r?.message || `Quit ${a.name}`, !r?.ok);
        await ensureOmniCatalog(true);
        runOmniQuery(OmniState.query, { keepOpenWhenEmpty: true });
      });
      pane.querySelector("#pv-btn-uninstall-pulse")?.addEventListener("click", () => {
        hideOmniPanel();
        if (IS_STANDALONE) {
          bridgeCall("omniOpenInMainApp", { targetAction: "openPulse", tab: "curator" });
        } else {
          window.openCanopyStudio?.("curator", null, false);
        }
      });
      return;
    }

    // 3. File / Folder / Offline Vault Inspector Card
    if (it.type === "file" && it.file) {
      const f = it.file;
      const canThumb = f.isOnline && f.cloudState !== "cloud_stub" && ["image", "video", "pdf"].includes(f.kind);
      const modStr = f.mtime ? new Date(f.mtime * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
      pane.innerHTML = `
        <div class="omni-pv-card">
          <div class="omni-pv-kicker">${f.isOnline ? esc(f.volumeName || "MOUNTED VOLUME") : `OFFLINE VAULT · ${esc(f.volumeName || "UNPLUGGED")}`}</div>
          ${canThumb
            ? `<div class="omni-pv-media"><img src="${thumbUrl("ql", `path=${encodeURIComponent(f.path)}&size=320`)}" alt="" /></div>`
            : ""}
          <div class="omni-pv-title">${esc(f.name)}</div>
          <div class="omni-pv-table">
            <div class="omni-pv-kv"><span>Kind</span><strong>${f.isDir ? "Folder" : esc((f.ext || f.kind || "File").toUpperCase())}</strong></div>
            ${!f.isDir ? `<div class="omni-pv-kv"><span>Size</span><strong>${fmtBytes(f.size || 0)}</strong></div>` : ""}
            <div class="omni-pv-kv"><span>Modified</span><strong>${esc(modStr)}</strong></div>
            <div class="omni-pv-kv"><span>Storage State</span><strong>${!f.isOnline ? "Cataloged Offline" : (f.cloudState === "cloud_stub" ? "0 B Online-Only Cloud" : "On Local / Mounted Disk")}</strong></div>
            <div class="omni-pv-kv"><span>Path</span><strong style="word-break:break-all">${esc(f.path)}</strong></div>
          </div>
          <div class="omni-pv-actions">
            <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ Open on Studio Canvas</button>
            ${f.isOnline ? `<button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ ${f.isDir ? "Reveal in Finder" : "Open in Default App"}</button>` : ""}
            ${f.isOnline ? `<button type="button" class="omni-act-btn" id="pv-btn-ql">Space · Quick Look</button>` : ""}
            <button type="button" class="omni-act-btn" id="pv-btn-copypath">⌘C · Copy POSIX Path</button>
          </div>
        </div>`;
      bindPreviewButtons(pane, it);
      pane.querySelector("#pv-btn-ql")?.addEventListener("click", () => bridgeCall("quickLook", { paths: [f.path], toggle: true }));
      pane.querySelector("#pv-btn-copypath")?.addEventListener("click", () => {
        bridgeCall("copyToClipboard", { text: f.path });
        showNotice("Copied POSIX path");
      });
      return;
    }

    // 4. Clipboard History Entry Card
    if (it.type === "clipboard" && it.clip) {
      const cb = it.clip;
      const timeStr = cb.timestamp ? new Date(cb.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
      pane.innerHTML = `
        <div class="omni-pv-card">
          <div class="omni-pv-kicker">CLIPBOARD · ${esc(cb.sourceApp || "MACOS")} · ${esc(timeStr)}</div>
          ${cb.kind === "color" ? `<div class="omni-pv-swatch" style="background:${esc(cb.text.trim())}"><span>${esc(cb.text.trim())}</span></div>` : ""}
          <pre class="omni-pv-code">${esc((cb.text || "").slice(0, 2400))}</pre>
          <div class="omni-pv-actions">
            <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ Copy to Pasteboard</button>
            <button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ ${cb.pinned ? "Unpin" : "Pin Entry"}</button>
            <button type="button" class="omni-act-btn danger" id="pv-btn-clear-clip">Clear Unpinned History</button>
          </div>
        </div>`;
      bindPreviewButtons(pane, it);
      pane.querySelector("#pv-btn-clear-clip")?.addEventListener("click", async () => {
        const r = await bridgeCall("omniClipboardClear", { all: false });
        OmniState.clipboard = r?.entries || [];
        showNotice("Cleared unpinned clipboard history");
        runOmniQuery(OmniState.query, { keepOpenWhenEmpty: true });
      });
      return;
    }

    // 5. Shell Runner Live Output Card
    if (it.type === "shell") {
      const out = OmniState.lastShellOutput && OmniState.lastShellOutput.cmd === it.shellCmd
        ? OmniState.lastShellOutput
        : null;
      pane.innerHTML = `
        <div class="omni-pv-card">
          <div class="omni-pv-kicker">ZSH TERMINAL RUNNER · ~/</div>
          <div class="omni-pv-title" style="font-family:var(--cp-font-mono, monospace);font-size:13.5px">$ ${esc(it.shellCmd)}</div>
          <pre class="omni-pv-code">${esc(out ? out.output : "Press ↵ to run this command and inspect stdout/stderr right here.")}</pre>
          <div class="omni-pv-actions">
            <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ Execute in /bin/zsh</button>
            ${out ? `<button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ Copy Output</button>` : ""}
          </div>
        </div>`;
      bindPreviewButtons(pane, it);
      return;
    }

    // 7. Generic Command / System Settings / Web Preview Card
    pane.innerHTML = `
      <div class="omni-pv-card">
        <div class="omni-pv-kicker">${esc((it.badge || it.section || "COMMAND").toUpperCase())}</div>
        <div class="omni-pv-title">${esc(it.title)}</div>
        <div class="omni-pv-sub" style="line-height:1.45">${esc(it.sub || "")}</div>
        <div class="omni-pv-actions" style="margin-top:auto">
          <button type="button" class="omni-act-btn primary" id="pv-btn-primary">↵ ${esc(it.primaryVerb || "Run")}</button>
          ${it.secondary ? `<button type="button" class="omni-act-btn" id="pv-btn-secondary">⌘↵ ${esc(it.secondaryVerb || "Secondary")}</button>` : ""}
        </div>
      </div>`;
    bindPreviewButtons(pane, it);
  }

  function bindPreviewButtons(pane, it) {
    pane.querySelector("#pv-btn-primary")?.addEventListener("click", () => it.primary?.());
    pane.querySelector("#pv-btn-secondary")?.addEventListener("click", () => it.secondary?.());
    pane.querySelector("#pv-btn-reveal")?.addEventListener("click", () => {
      if (it.revealPath) {
        hideOmniPanel();
        bridgeCall("reveal", { paths: [it.revealPath] });
      }
    });
    pane.querySelectorAll("[data-copy-val]").forEach(el => {
      el.addEventListener("click", () => {
        const v = el.dataset.copyVal;
        bridgeCall("copyToClipboard", { text: v });
        showNotice(`Copied ${v}`);
      });
    });
  }

  async function setOmniCategory(cat) {
    OmniState.category = CATEGORIES.includes(cat) ? cat : "all";
    document.querySelectorAll("#omni-filter-chips [data-omni-cat]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.omniCat === OmniState.category);
    });
    const inp = document.getElementById("global-search");
    await runOmniQuery(inp ? inp.value : OmniState.query, { keepOpenWhenEmpty: true });
    inp?.focus({ preventScroll: true });
  }

  /* ==================== 5. WIRE INPUT, KEYBOARD NAVIGATION & NATIVE DISPATCH HOOKS ==================== */

  function installOmniBindings() {
    const inp = document.getElementById("global-search");
    const clearBtn = document.getElementById("btn-clear-search");
    const panel = document.getElementById("search-results-panel");
    const kbdHint = document.getElementById("omni-kbd-hint");
    if (!inp || !panel) return;

    // Clone/replace input listeners cleanly so legacy ops.js search handlers don't double-fire!
    const freshInp = inp.cloneNode(true);
    inp.parentNode.replaceChild(freshInp, inp);

    let debounceTimer = null;

    freshInp.addEventListener("focus", () => {
      runOmniQuery(freshInp.value, { keepOpenWhenEmpty: true });
    });

    freshInp.addEventListener("click", () => {
      if (panel.classList.contains("hidden")) {
        runOmniQuery(freshInp.value, { keepOpenWhenEmpty: true });
      }
    });

    freshInp.addEventListener("input", () => {
      clearBtn?.classList.toggle("hidden", !freshInp.value);
      clearTimeout(debounceTimer);
      // Instant 0ms update for math/apps/commands, short 60ms debounce for disk search!
      const v = freshInp.value;
      debounceTimer = setTimeout(() => runOmniQuery(v, { keepOpenWhenEmpty: true }), v.trim().length >= 2 ? 55 : 0);
    });

    freshInp.addEventListener("keydown", (ev) => {
      if (panel.classList.contains("hidden")) {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          runOmniQuery(freshInp.value, { keepOpenWhenEmpty: true });
        }
        return;
      }

      if (ev.key === "Tab") {
        ev.preventDefault();
        const curIdx = CATEGORIES.indexOf(OmniState.category);
        const nextIdx = ev.shiftKey
          ? (curIdx <= 0 ? CATEGORIES.length - 1 : curIdx - 1)
          : (curIdx + 1) % CATEGORIES.length;
        setOmniCategory(CATEGORIES[nextIdx]);
        return;
      }

      if (ev.key === "ArrowDown" || (ev.ctrlKey && ev.key.toLowerCase() === "n")) {
        ev.preventDefault();
        if (OmniState.items.length) {
          OmniState.activeIndex = (OmniState.activeIndex + 1) % OmniState.items.length;
          highlightActiveRow(true);
          renderPreviewPane();
          syncFooterVerbs();
        }
        return;
      }

      if (ev.key === "ArrowUp" || (ev.ctrlKey && ev.key.toLowerCase() === "p")) {
        ev.preventDefault();
        if (OmniState.items.length) {
          OmniState.activeIndex = (OmniState.activeIndex - 1 + OmniState.items.length) % OmniState.items.length;
          highlightActiveRow(true);
          renderPreviewPane();
          syncFooterVerbs();
        }
        return;
      }

      if (ev.key === "Enter") {
        ev.preventDefault();
        const item = OmniState.items[OmniState.activeIndex];
        if (!item) return;
        if (ev.metaKey && item.secondary) {
          item.secondary();
        } else if (ev.altKey && item.revealPath) {
          hideOmniPanel();
          bridgeCall("reveal", { paths: [item.revealPath] });
        } else {
          item.primary?.();
        }
        return;
      }

      if (ev.metaKey && ev.key.toLowerCase() === "c" && !freshInp.selectionStart && !freshInp.selectionEnd) {
        // Allow normal text copy if user selected input text; otherwise copy active answer/path!
      }

      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        if (freshInp.value) {
          freshInp.value = "";
          clearBtn?.classList.add("hidden");
          if (IS_STANDALONE) {
            runOmniQuery("", { keepOpenWhenEmpty: true });
          } else {
            hideOmniPanel();
            freshInp.blur();
          }
        } else {
          hideOmniPanel();
          if (!IS_STANDALONE) freshInp.blur();
        }
      }
    });

    if (clearBtn) {
      const freshClear = clearBtn.cloneNode(true);
      clearBtn.parentNode.replaceChild(freshClear, clearBtn);
      freshClear.addEventListener("click", () => {
        freshInp.value = "";
        freshClear.classList.add("hidden");
        runOmniQuery("", { keepOpenWhenEmpty: true });
        freshInp.focus({ preventScroll: true });
      });
    }

    kbdHint?.addEventListener("click", () => window.openOmniPalette());

    document.querySelectorAll("#omni-filter-chips [data-omni-cat]").forEach(btn => {
      btn.addEventListener("click", () => setOmniCategory(btn.dataset.omniCat));
    });

    document.getElementById("btn-omni-pop-spotlight")?.addEventListener("click", () => {
      const curVal = freshInp.value;
      hideOmniPanel();
      bridgeCall("omniToggleSpotlight", { query: curVal });
    });

    // Global ⌘K / Ctrl+K & ⇧⌥⌘V / Ctrl+Alt+Shift+V shortcut listener inside main window
    if (!IS_STANDALONE) {
      window.addEventListener("keydown", (e) => {
        const pMod = IS_WIN ? (e.ctrlKey || e.metaKey) : (e.metaKey && !e.ctrlKey);
        if (pMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
          window.openOmniPalette();
        } else if ((IS_WIN ? (e.ctrlKey || e.metaKey) : e.metaKey) && e.altKey && e.shiftKey && e.key.toLowerCase() === "v") {
          e.preventDefault();
          e.stopPropagation();
          window.openOmniPalette("", "clipboard");
        }
      }, true);
    }
  }

  // Public API overrides so menu bar items, ⌘K, and tests all route through the new Omni Engine!
  window.openOmniPalette = async function(initialQuery = null, category = "all") {
    const inp = document.getElementById("global-search");
    const clearBtn = document.getElementById("btn-clear-search");
    if (!inp) return;
    if (category) {
      OmniState.category = CATEGORIES.includes(category) ? category : "all";
      document.querySelectorAll("#omni-filter-chips [data-omni-cat]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.omniCat === OmniState.category);
      });
    }
    if (initialQuery !== null && initialQuery !== undefined) {
      inp.value = initialQuery;
      clearBtn?.classList.toggle("hidden", !initialQuery);
    }
    inp.focus({ preventScroll: true });
    inp.select();
    await runOmniQuery(inp.value, { keepOpenWhenEmpty: true });
  };

  window.evaluateCanopyOmniMath = evaluateSmartInstantQuery;
  window.CanopyOmniState = OmniState;

  // Handle cross-window dispatch from the system-wide `⌥Space` Floating Panel into Canopy's main window!
  if (!IS_STANDALONE) {
    window.__handleSpotlightDispatch = async function(payload) {
      if (!payload) return;
      const act = payload.targetAction;
      if (act === "openPath" && payload.path) {
        openPathInStudio(payload.path, payload.name, !!payload.isDir, payload.parentPath);
      } else if (act === "openPulse") {
        await window.openCanopyStudio?.(payload.tab || "overview", null, false);
      } else if (act === "openCanvas") {
        window.switchToCanvasPage?.();
      } else if (act === "addNote") {
        window.switchToCanvasPage?.();
        window.addSpatialNote?.({ style: "note" });
      } else if (act === "createGroup") {
        window.switchToCanvasPage?.();
        window.createSpatialGroup?.();
      } else if (act === "lockSpot") {
        window.switchToCanvasPage?.();
        window.toggleActiveGroupOrCardSpotLock?.();
      } else if (act === "focusGroup" && payload.groupId) {
        window.centerOnGroup?.(payload.groupId);
      } else if (act === "openCompare") {
        window.openCompareModal?.();
      } else if (act === "openOrganizer") {
        window.openSmartOrganizerModal?.();
      } else if (act === "openBench") {
        window.openDriveSpeedBenchmarkModal?.();
      } else if (act === "openQuickCmd") {
        window.openQuickFolderCommandModal?.();
      } else if (act === "undoFileOp") {
        window.undoLastOperation?.();
      } else if (act === "redoFileOp") {
        window.redoLastOperation?.();
      } else if (act === "openTour") {
        window.startCanopyInteractiveTour?.(0);
      } else if (act === "openPermissions") {
        window.openCanopyPlaybookModal?.("permissions");
      } else if (act === "openPlaybook") {
        window.openCanopyPlaybookModal?.("vsfinder");
      } else if (act === "setTheme") {
        if (window.applyCanopyThemeChoice) {
          window.applyCanopyThemeChoice(payload.theme || "aurora", {
            mode: payload.mode,
            explicitFont: payload.font || undefined
          });
        } else {
          window.AppState.theme = payload.theme || "aurora";
          if (payload.mode) window.AppState.colorMode = payload.mode;
          if (payload.font) window.AppState.fontFamily = payload.font;
          window.applyThemeAndStyle?.();
          window.scheduleSaveState?.();
        }
      } else if (act === "setFont") {
        window.applyCanopyFontChoice?.(payload.font || "avenir");
      } else if (act === "flipMode") {
        window.toggleDarkLightMode?.();
      }
    };
  } else {
    // Standalone `⌥Space` Floating Panel session hook
    window.__openSpotlightSession = async function(initialQuery) {
      await ensureOmniCatalog(false);
      await refreshClipboardSilent();
      await window.openOmniPalette(initialQuery !== undefined ? initialQuery : "", "all");
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      installOmniBindings();
      setTimeout(() => ensureOmniCatalog(false), 250);
    });
  } else {
    installOmniBindings();
    setTimeout(() => ensureOmniCatalog(false), 250);
  }
})();
