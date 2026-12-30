(() => {
  if (window.__snagviewInspectorLoaded) return;
  window.__snagviewInspectorLoaded = true;

  let viewportId = "desktop";
  let pinMode = false;
  let ignoreNextScroll = false;

  const originalTexts = new WeakMap();
  const originalImages = new WeakMap();

  const PSEUDO_SUFFIXES = [
    "extended",
    "localization",
    "verification",
    "configuration",
    "international",
  ];

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function capitalize(s) {
    return s.length ? s[0].toUpperCase() + s.slice(1) : s;
  }

  function expandText(input) {
    const trimmed = input.trim();
    if (!trimmed) return input;
    const leading = input.slice(0, input.indexOf(trimmed[0]));
    const trailing = input.slice(input.lastIndexOf(trimmed[trimmed.length - 1]) + 1);
    if (/^[\d\s.,:%$€£+\-/()]+$/.test(trimmed) || trimmed.length <= 1) return input;

    const words = trimmed.split(/\s+/);
    const hash = simpleHash(trimmed);
    const suffix = PSEUDO_SUFFIXES[hash % PSEUDO_SUFFIXES.length];

    if (words.length === 1) {
      const w = words[0];
      if (w.length <= 4) return leading + w + " " + suffix.slice(0, 6) + trailing;
      return leading + w + capitalize(suffix.slice(0, 8)) + trailing;
    }
    if (words.length <= 3) {
      const compound = words[words.length - 1] + capitalize(suffix);
      return leading + words.slice(0, -1).join(" ") + " " + compound + trailing;
    }
    const extraCount = Math.max(2, Math.round(words.length * 0.45));
    const extraWords = [];
    for (let i = 0; i < extraCount; i++) {
      extraWords.push(words[(i + hash) % words.length]);
    }
    return leading + trimmed + " — " + extraWords.join(" ") + " " + capitalize(suffix) + "OverviewSettings" + trailing;
  }

  function ensureSvgFilters() {
    if (document.getElementById("snagview-svg-filters")) return;
    const div = document.createElement("div");
    div.id = "snagview-svg-filters";
    div.setAttribute("data-snagview-ui", "1");
    div.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;pointer-events:none" aria-hidden="true">' +
      "<defs>" +
      '<filter id="snagview-deuteranopia"><feColorMatrix type="matrix" values="0.625 0.375 0 0 0  0.700 0.300 0 0 0  0 0.300 0.700 0 0  0 0 0 1 0"/></filter>' +
      '<filter id="snagview-protanopia"><feColorMatrix type="matrix" values="0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0"/></filter>' +
      '<filter id="snagview-tritanopia"><feColorMatrix type="matrix" values="0.950 0.050 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0"/></filter>' +
      "</defs></svg>";
    document.body.appendChild(div);
  }

  function ensureOverlayRoot() {
    let root = document.getElementById("snagview-overlay-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "snagview-overlay-root";
      root.setAttribute("data-snagview-ui", "1");
      root.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:2147483640;overflow:hidden;";
      document.body.appendChild(root);
    }
    return root;
  }

  function buildSelector(el) {
    if (el.id) return "#" + CSS.escape(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length > 0) {
        const cls = Array.from(cur.classList)
          .filter((c) => !c.startsWith("snagview-"))
          .slice(0, 2);
        if (cls.length) part += "." + cls.map((c) => CSS.escape(c)).join(".");
      }
      const parent = cur.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) {
          part += ":nth-of-type(" + (same.indexOf(cur) + 1) + ")";
        }
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(" > ") || el.tagName.toLowerCase();
  }

  function parseColor(val) {
    if (!val || val === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    const m = val.match(/rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*(\d+(?:\.\d+)?))?\)/);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
  }

  function luminance(r, g, b) {
    const f = (c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrastRatio(fg, bg) {
    const l1 = luminance(fg.r, fg.g, fg.b);
    const l2 = luminance(bg.r, bg.g, bg.b);
    return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  }

  function resolveEffectiveBackground(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== "none") {
        return { complex: true, color: null };
      }
      const parsed = parseColor(cs.backgroundColor);
      if (parsed && parsed.a > 0.85) {
        return { complex: false, color: cs.backgroundColor, parsed };
      }
      cur = cur.parentElement;
    }
    return { complex: false, color: "rgb(255, 255, 255)", parsed: { r: 255, g: 255, b: 255, a: 1 } };
  }

  function suggestFix(category, selector) {
    switch (category) {
      case "horizontal-overflow":
        return {
          label: "Wrap & constrain width",
          css: selector + " { max-width: 100% !important; min-width: 0 !important; overflow-wrap: anywhere !important; word-break: break-word !important; box-sizing: border-box !important; }",
        };
      case "clipped-text":
        return {
          label: "Allow multi-line wrap",
          css: selector + " { white-space: normal !important; overflow: visible !important; text-overflow: unset !important; overflow-wrap: anywhere !important; height: auto !important; max-height: none !important; }",
        };
      case "small-tap-target":
        return {
          label: "Expand tap target to 28×28 px",
          css: selector + " { min-width: 28px !important; min-height: 28px !important; padding: 6px 8px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; }",
        };
      case "low-contrast":
        return {
          label: "Darken text for ≥ 4.5:1 contrast",
          css: selector + " { color: #334155 !important; }",
        };
      case "broken-image":
        return {
          label: "Style missing-image fallback",
          css: selector + " { display: inline-flex !important; align-items: center !important; justify-content: center !important; min-height: 96px !important; background: #f1f5f9 !important; border: 1px dashed #94a3b8 !important; color: #475569 !important; padding: 12px !important; }",
        };
      default:
        return {
          label: "Prevent element overlap",
          css: selector + " { position: relative !important; z-index: 2 !important; margin-bottom: 8px !important; }",
        };
    }
  }

  function applyStress(state) {
    ensureSvgFilters();

    // 1. Long text via TreeWalker (lossless WeakMap restore)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest("[data-snagview-ui]")) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") return NodeFilter.FILTER_REJECT;
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      },
    });
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    for (const tn of textNodes) {
      if (!originalTexts.has(tn)) {
        originalTexts.set(tn, tn.nodeValue);
      }
      const orig = originalTexts.get(tn);
      tn.nodeValue = state.longText ? expandText(orig) : orig;
    }

    // 2. RTL
    document.documentElement.dir = state.rtl ? "rtl" : "ltr";

    // 3. Larger text
    let scaleStyle = document.getElementById("snagview-scale-style");
    if (!scaleStyle) {
      scaleStyle = document.createElement("style");
      scaleStyle.id = "snagview-scale-style";
      scaleStyle.setAttribute("data-snagview-ui", "1");
      document.head.appendChild(scaleStyle);
    }
    if (state.textScale && state.textScale !== 100) {
      const pct = state.textScale + "%";
      scaleStyle.textContent = "html { font-size: " + pct + " !important; } body, body * { zoom: 1; } body { font-size: " + pct + "; }";
    } else {
      scaleStyle.textContent = "";
    }

    // 4. Missing images
    const imgs = document.querySelectorAll("img");
    for (const img of imgs) {
      if (img.closest("[data-snagview-ui]")) continue;
      if (!originalImages.has(img)) {
        originalImages.set(img, img.getAttribute("src") || "");
      }
      if (state.missingImages) {
        img.setAttribute("src", "/target/__snagview_missing_image__.png");
      } else {
        img.setAttribute("src", originalImages.get(img));
      }
    }

    // 5. Color vision filter
    if (state.colorVision && state.colorVision !== "none") {
      document.documentElement.style.filter = "url(#snagview-" + state.colorVision + ")";
    } else {
      document.documentElement.style.filter = "";
    }
  }

  function applyFixes(cssText) {
    let styleEl = document.getElementById("snagview-fixes-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "snagview-fixes-style";
      styleEl.setAttribute("data-snagview-ui", "1");
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssText || "";
  }

  let latestFindings = [];

  function runScan() {
    const findings = [];
    const seen = new Set();
    let uncheckedContrastCount = 0;
    const vw = document.documentElement.clientWidth || window.innerWidth;

    const addFinding = (category, severity, el, selector, summary, measured, detail, rect) => {
      const key = viewportId + "::" + category + "::" + selector;
      if (seen.has(key)) return;
      seen.add(key);
      const fix = suggestFix(category, selector);
      findings.push({
        id: key,
        category,
        severity,
        viewport: viewportId,
        selector,
        summary,
        measured,
        detail,
        rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        fixId: category + "::" + selector,
        fixLabel: fix.label,
        fixCss: fix.css,
      });
    };

    const all = document.body.querySelectorAll("*");
    for (const el of all) {
      if (el.closest("[data-snagview-ui]")) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "svg" || tag === "path" || tag === "defs") continue;

      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0 && tag !== "img") continue;

      const selector = buildSelector(el);
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.nodeValue || "")
        .join("")
        .trim();

      if (tag === "img") {
        if (!el.complete || el.naturalWidth === 0) {
          const alt = el.getAttribute("alt");
          const altNote = alt && alt.trim() ? 'alt="' + alt.trim() + '"' : "missing alt text";
          addFinding("broken-image", "error", el, selector, "Broken or missing image", "naturalWidth: 0 (" + altNote + ")", "Image failed to load.", rect);
        }
        continue;
      }

      const clipsX = cs.overflowX === "hidden" || cs.overflowX === "clip";
      const clipsY = cs.overflowY === "hidden" || cs.overflowY === "clip";

      if (directText.length > 0) {
        if (clipsX && el.scrollWidth > el.clientWidth + 2) {
          const ex = Math.round(el.scrollWidth - el.clientWidth);
          addFinding("clipped-text", "error", el, selector, "Text clipped horizontally", "scrollWidth " + Math.round(el.scrollWidth) + "px > " + Math.round(el.clientWidth) + "px (+" + ex + "px)", "Text cut off horizontally.", rect);
        } else if (clipsY && el.scrollHeight > el.clientHeight + 3) {
          const ex = Math.round(el.scrollHeight - el.clientHeight);
          addFinding("clipped-text", "warning", el, selector, "Text clipped vertically", "scrollHeight " + Math.round(el.scrollHeight) + "px > " + Math.round(el.clientHeight) + "px (+" + ex + "px)", "Text cut off vertically.", rect);
        }
      }

      const overflowsViewport = rect.right > vw + 2 && rect.width < vw * 2;
      const overflowsSelf = !clipsX && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && directText.length > 0;
      if (overflowsViewport || overflowsSelf) {
        const ex = overflowsViewport ? Math.round(rect.right - vw) : Math.round(el.scrollWidth - el.clientWidth);
        if (ex > 2) {
          addFinding("horizontal-overflow", "error", el, selector, "Horizontal overflow", "+" + ex + "px past " + (overflowsViewport ? vw + "px viewport" : "container"), "Element overflows horizontally.", rect);
        }
      }

      const interactive = tag === "button" || tag === "a" || tag === "input" || tag === "select" || el.getAttribute("role") === "button";
      if (interactive && (rect.width < 24 || rect.height < 24)) {
        addFinding("small-tap-target", viewportId === "mobile" ? "error" : "warning", el, selector, "Tap target smaller than 24×24 px", Math.round(rect.width) + "×" + Math.round(rect.height) + " px", "Control smaller than 24×24 CSS px.", rect);
      }

      if (directText.length > 0) {
        const bgInfo = resolveEffectiveBackground(el);
        if (bgInfo.complex) {
          uncheckedContrastCount++;
        } else {
          const fg = parseColor(cs.color);
          if (fg && bgInfo.parsed && fg.a > 0.8) {
            const fs = parseFloat(cs.fontSize) || 14;
            const fw = parseInt(cs.fontWeight, 10) || 400;
            const threshold = fs >= 24 || (fs >= 18.66 && fw >= 700) ? 3.0 : 4.5;
            const ratio = contrastRatio(fg, bgInfo.parsed);
            if (ratio < threshold) {
              addFinding("low-contrast", ratio < 3.0 ? "error" : "warning", el, selector, "Low text contrast", ratio + ":1 (needs ≥ " + threshold + ":1)", "Low contrast text.", rect);
            }
          }
        }
      }
    }

    latestFindings = findings;
    renderOverlays(null);
    window.parent.postMessage(
      { type: "snagview:scan-result", viewport: viewportId, findings, uncheckedContrastCount },
      "*"
    );
  }

  function renderOverlays(selectedSelector) {
    const root = ensureOverlayRoot();
    root.innerHTML = "";
    for (const f of latestFindings) {
      let el = null;
      try { el = document.querySelector(f.selector); } catch {}
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) continue;
      const box = document.createElement("div");
      const isSelected = selectedSelector && f.selector === selectedSelector;
      const color = f.severity === "error" ? "#dc2626" : "#d97706";
      box.style.cssText =
        "position:fixed;" +
        "left:" + r.left + "px;" +
        "top:" + r.top + "px;" +
        "width:" + Math.max(r.width, 8) + "px;" +
        "height:" + Math.max(r.height, 8) + "px;" +
        "border:" + (isSelected ? "2.5px solid #2563eb" : "1.5px solid " + color) + ";" +
        "background:" + (isSelected ? "rgba(37,99,235,0.14)" : f.severity === "error" ? "rgba(220,38,38,0.08)" : "rgba(217,119,6,0.08)") + ";" +
        "border-radius:4px;box-sizing:border-box;pointer-events:none;";
      root.appendChild(box);
    }
  }

  window.addEventListener("scroll", () => {
    renderOverlays(null);
    if (ignoreNextScroll) {
      ignoreNextScroll = false;
      return;
    }
    const maxY = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.parent.postMessage(
      { type: "snagview:scroll", viewport: viewportId, ratio: window.scrollY / maxY },
      "*"
    );
  }, { passive: true });

  document.addEventListener("click", (e) => {
    if (!pinMode) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.target;
    if (!target || target.nodeType !== 1 || target.closest("[data-snagview-ui]")) return;
    const selector = buildSelector(target);
    const xPct = Math.round((e.clientX / Math.max(1, window.innerWidth)) * 100);
    const yPct = Math.round((e.clientY / Math.max(1, window.innerHeight)) * 100);
    window.parent.postMessage(
      { type: "snagview:pin-click", viewport: viewportId, selector, xPct, yPct },
      "*"
    );
  }, true);

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "snagview:init") {
      viewportId = msg.viewport;
      applyStress(msg.stress);
      applyFixes(msg.fixesCss);
      setTimeout(runScan, 80);
    } else if (msg.type === "snagview:update") {
      applyStress(msg.stress);
      applyFixes(msg.fixesCss);
      setTimeout(runScan, 90);
    } else if (msg.type === "snagview:highlight") {
      let el = null;
      try { el = document.querySelector(msg.selector); } catch {}
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => renderOverlays(msg.selector), 220);
      }
    } else if (msg.type === "snagview:pin-mode") {
      pinMode = Boolean(msg.enabled);
      document.documentElement.style.cursor = pinMode ? "crosshair" : "";
    } else if (msg.type === "snagview:sync-scroll") {
      const maxY = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      ignoreNextScroll = true;
      window.scrollTo(0, Math.round(msg.ratio * maxY));
    }
  });

  window.addEventListener("load", () => {
    window.parent.postMessage({ type: "snagview:ready" }, "*");
  });
})();
