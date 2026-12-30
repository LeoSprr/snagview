(() => {
  const VIEWPORTS = ["desktop", "tablet", "mobile"];
  const PIN_STORAGE_KEY = "snagview_pins_v1";

  const state = {
    targetLabel: "",
    isExampleData: false,
    layout: "split",
    compareMode: "after",
    pinMode: false,
    filter: "all",
    selectedFindingId: null,
    stress: {
      longText: false,
      rtl: false,
      textScale: 100,
      missingImages: false,
      colorVision: "none",
    },
    findingsByViewport: { desktop: [], tablet: [], mobile: [] },
    uncheckedByViewport: { desktop: 0, tablet: 0, mobile: 0 },
    fixes: new Map(), // fixId -> { id, selector, category, label, css, active }
    pins: loadPins(),
    exportBundle: { markdown: "", fixesCss: "", json: "" },
    activeExportTab: "markdown",
    pendingPin: null,
  };

  function loadPins() {
    try {
      const raw = localStorage.getItem(PIN_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function savePins() {
    try {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(state.pins));
    } catch {}
  }

  function getActiveFixesCss() {
    if (state.compareMode === "before") return "";
    const parts = [];
    for (const fix of state.fixes.values()) {
      if (fix.active) parts.push(fix.css);
    }
    return parts.join("\n");
  }

  function broadcastUpdate() {
    const fixesCss = getActiveFixesCss();
    for (const vp of VIEWPORTS) {
      const frame = document.getElementById("frame-" + vp);
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(
          { type: "snagview:update", viewport: vp, stress: state.stress, fixesCss },
          "*"
        );
      }
    }
  }

  function scaleIframes() {
    document.querySelectorAll(".vp-frame-wrap").forEach((wrap) => {
      const w = Number(wrap.getAttribute("data-w"));
      const h = Number(wrap.getAttribute("data-h"));
      const iframe = wrap.querySelector("iframe");
      if (!iframe) return;
      const availW = wrap.clientWidth;
      const availH = wrap.clientHeight;
      if (availW <= 0 || availH <= 0) return;
      const scale = Math.min(availW / w, availH / h, 1);
      iframe.style.width = w + "px";
      iframe.style.height = Math.round(availH / scale) + "px";
      iframe.style.transform = "scale(" + scale + ")";
      const leftOffset = Math.max(0, Math.floor((availW - w * scale) / 2));
      iframe.style.left = leftOffset + "px";
    });
  }

  function getAllFindings() {
    return [
      ...state.findingsByViewport.mobile,
      ...state.findingsByViewport.tablet,
      ...state.findingsByViewport.desktop,
    ];
  }

  function renderFindings() {
    for (const vp of VIEWPORTS) {
      const count = state.findingsByViewport[vp].length;
      const el = document.getElementById("count-" + vp);
      el.textContent = count + (count === 1 ? " snag" : " snags");
      el.classList.toggle("has-snags", count > 0);
    }

    const all = getAllFindings();
    document.getElementById("total-findings").textContent = String(all.length);

    // Register fix patches
    for (const f of all) {
      if (!state.fixes.has(f.fixId)) {
        state.fixes.set(f.fixId, {
          id: f.fixId,
          selector: f.selector,
          category: f.category,
          label: f.fixLabel,
          css: f.fixCss,
          active: false,
        });
      }
    }

    const filtered = state.filter === "all" ? all : all.filter((f) => f.viewport === state.filter);
    const list = document.getElementById("findings-list");
    if (filtered.length === 0) {
      list.innerHTML = '<div class="empty-state">No UI snags detected in this view. Try toggling a stress scenario on the left.</div>';
      return;
    }

    list.innerHTML = "";
    for (const f of filtered) {
      const fix = state.fixes.get(f.fixId);
      const card = document.createElement("div");
      card.className = "finding-card" + (state.selectedFindingId === f.id ? " selected" : "");
      card.innerHTML =
        '<div class="finding-top">' +
          '<span class="cat-tag ' + f.severity + '">' + f.category + "</span>" +
          '<span class="vp-tag">' + f.viewport + "</span>" +
        "</div>" +
        '<div class="finding-summary">' + escapeHtml(f.summary) + "</div>" +
        '<div class="finding-selector">' + escapeHtml(f.selector) + "</div>" +
        '<div class="finding-measured">' + escapeHtml(f.measured) + "</div>" +
        '<button class="fix-btn ' + (fix && fix.active ? "active" : "") + '">' +
          (fix && fix.active ? "✓ Fix preview active (undo)" : "Try fix: " + escapeHtml(f.fixLabel)) +
        "</button>";

      card.addEventListener("click", (e) => {
        if (e.target.closest(".fix-btn")) return;
        state.selectedFindingId = f.id;
        renderFindings();
        for (const vp of VIEWPORTS) {
          const frame = document.getElementById("frame-" + vp);
          if (frame && frame.contentWindow) {
            frame.contentWindow.postMessage({ type: "snagview:highlight", selector: f.selector }, "*");
          }
        }
      });

      card.querySelector(".fix-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        if (!fix) return;
        fix.active = !fix.active;
        state.compareMode = "after";
        updateCompareButtons();
        broadcastUpdate();
        renderFindings();
      });

      list.appendChild(card);
    }
  }

  function renderPins() {
    document.getElementById("total-pins").textContent = String(state.pins.length);
    const list = document.getElementById("pins-list");
    if (state.pins.length === 0) {
      list.innerHTML = '<div class="empty-state-sm">Click "Pin feedback" to comment on any element.</div>';
      return;
    }
    list.innerHTML = "";
    for (const pin of state.pins) {
      const div = document.createElement("div");
      div.className = "pin-item";
      div.innerHTML =
        '<div class="pin-item-meta">[' + pin.viewport + "] " + escapeHtml(pin.selector) + "</div>" +
        "<div>" + escapeHtml(pin.comment) + "</div>";
      list.appendChild(div);
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function updateCompareButtons() {
    document.getElementById("btn-before").classList.toggle("active", state.compareMode === "before");
    document.getElementById("btn-after").classList.toggle("active", state.compareMode === "after");
  }

  // Event wiring
  document.getElementById("toggle-long-text").addEventListener("change", (e) => {
    state.stress.longText = e.target.checked;
    broadcastUpdate();
  });

  document.getElementById("toggle-rtl").addEventListener("change", (e) => {
    state.stress.rtl = e.target.checked;
    broadcastUpdate();
  });

  document.getElementById("toggle-missing-images").addEventListener("change", (e) => {
    state.stress.missingImages = e.target.checked;
    broadcastUpdate();
  });

  document.getElementById("select-color-vision").addEventListener("change", (e) => {
    state.stress.colorVision = e.target.value;
    broadcastUpdate();
  });

  document.querySelectorAll("#scale-group .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.stress.textScale = Number(btn.getAttribute("data-scale"));
      document.querySelectorAll("#scale-group .pill-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      broadcastUpdate();
    });
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    state.stress = { longText: false, rtl: false, textScale: 100, missingImages: false, colorVision: "none" };
    document.getElementById("toggle-long-text").checked = false;
    document.getElementById("toggle-rtl").checked = false;
    document.getElementById("toggle-missing-images").checked = false;
    document.getElementById("select-color-vision").value = "none";
    document.querySelectorAll("#scale-group .pill-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-scale") === "100");
    });
    for (const fix of state.fixes.values()) fix.active = false;
    state.compareMode = "after";
    updateCompareButtons();
    broadcastUpdate();
    renderFindings();
  });

  document.querySelectorAll("[data-layout]").forEach((btn) => {
    if (btn.id === "stage") return;
    btn.addEventListener("click", () => {
      state.layout = btn.getAttribute("data-layout");
      document.getElementById("stage").setAttribute("data-layout", state.layout);
      document.querySelectorAll(".header-center [data-layout]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      requestAnimationFrame(scaleIframes);
    });
  });

  document.getElementById("btn-before").addEventListener("click", () => {
    state.compareMode = "before";
    updateCompareButtons();
    broadcastUpdate();
  });

  document.getElementById("btn-after").addEventListener("click", () => {
    state.compareMode = "after";
    updateCompareButtons();
    broadcastUpdate();
  });

  document.querySelectorAll("#filter-row .filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filter = chip.getAttribute("data-filter");
      document.querySelectorAll("#filter-row .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      renderFindings();
    });
  });

  document.getElementById("btn-apply-all").addEventListener("click", () => {
    const anyInactive = Array.from(state.fixes.values()).some((f) => !f.active);
    for (const fix of state.fixes.values()) fix.active = anyInactive;
    state.compareMode = "after";
    updateCompareButtons();
    broadcastUpdate();
    renderFindings();
  });

  // Pin mode
  document.getElementById("btn-pin-mode").addEventListener("click", (e) => {
    state.pinMode = !state.pinMode;
    e.currentTarget.classList.toggle("active", state.pinMode);
    for (const vp of VIEWPORTS) {
      const frame = document.getElementById("frame-" + vp);
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: "snagview:pin-mode", enabled: state.pinMode }, "*");
      }
    }
  });

  document.getElementById("btn-clear-pins").addEventListener("click", () => {
    state.pins = [];
    savePins();
    renderPins();
  });

  function closePinModal() {
    document.getElementById("pin-modal").classList.add("hidden");
    state.pendingPin = null;
  }

  document.getElementById("btn-close-pin").addEventListener("click", closePinModal);
  document.getElementById("btn-cancel-pin").addEventListener("click", closePinModal);
  document.getElementById("btn-save-pin").addEventListener("click", () => {
    const input = document.getElementById("pin-comment-input");
    const comment = input.value.trim();
    if (!comment || !state.pendingPin) return;
    state.pins.push({
      id: "pin-" + Date.now(),
      viewport: state.pendingPin.viewport,
      selector: state.pendingPin.selector,
      xPct: state.pendingPin.xPct,
      yPct: state.pendingPin.yPct,
      comment,
      createdAt: new Date().toISOString(),
    });
    savePins();
    renderPins();
    input.value = "";
    closePinModal();
  });

  // Export modal
  document.getElementById("btn-export").addEventListener("click", async () => {
    const payload = {
      target: state.targetLabel,
      generatedAt: new Date().toISOString(),
      stress: state.stress,
      findings: getAllFindings(),
      fixes: Array.from(state.fixes.values()),
      pins: state.pins,
      uncheckedContrastCount:
        state.uncheckedByViewport.desktop +
        state.uncheckedByViewport.tablet +
        state.uncheckedByViewport.mobile,
    };
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    state.exportBundle = await res.json();
    state.activeExportTab = "markdown";
    updateExportPreview();
    document.getElementById("export-modal").classList.remove("hidden");
  });

  function updateExportPreview() {
    document.querySelectorAll(".modal-tabs .tab-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tab") === state.activeExportTab);
    });
    document.getElementById("export-preview").value = state.exportBundle[state.activeExportTab] || "";
  }

  document.querySelectorAll(".modal-tabs .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeExportTab = btn.getAttribute("data-tab");
      updateExportPreview();
    });
  });

  document.getElementById("btn-close-modal").addEventListener("click", () => {
    document.getElementById("export-modal").classList.add("hidden");
  });

  document.getElementById("btn-copy-export").addEventListener("click", async (e) => {
    const text = document.getElementById("export-preview").value;
    try {
      await navigator.clipboard.writeText(text);
      e.currentTarget.textContent = "Copied!";
      setTimeout(() => { e.currentTarget.textContent = "Copy to clipboard"; }, 1400);
    } catch {}
  });

  document.getElementById("btn-download-export").addEventListener("click", () => {
    const extMap = { markdown: "snagview-report.md", fixesCss: "snagview-fixes.css", json: "snagview-report.json" };
    const text = document.getElementById("export-preview").value;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = extMap[state.activeExportTab] || "snagview-export.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Drag & drop HTML file
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("file-input");
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("dragover"); });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) handleHtmlFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) handleHtmlFile(e.target.files[0]);
  });

  async function handleHtmlFile(file) {
    const html = await file.text();
    const res = await fetch("/api/upload-html", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name, html }),
    });
    const data = await res.json();
    if (data.ok) {
      state.targetLabel = data.targetLabel;
      state.isExampleData = false;
      document.getElementById("target-label").textContent = state.targetLabel;
      document.getElementById("example-badge").classList.add("hidden");
      state.fixes.clear();
      for (const vp of VIEWPORTS) {
        const f = document.getElementById("frame-" + vp);
        f.src = "/target/?t=" + Date.now();
      }
    }
  }

  // Receive messages from iframes
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "snagview:ready") {
      for (const vp of VIEWPORTS) {
        const frame = document.getElementById("frame-" + vp);
        if (frame && frame.contentWindow === event.source) {
          frame.contentWindow.postMessage(
            { type: "snagview:init", viewport: vp, stress: state.stress, fixesCss: getActiveFixesCss() },
            "*"
          );
        }
      }
    } else if (msg.type === "snagview:scan-result") {
      state.findingsByViewport[msg.viewport] = msg.findings || [];
      state.uncheckedByViewport[msg.viewport] = msg.uncheckedContrastCount || 0;
      renderFindings();
    } else if (msg.type === "snagview:scroll") {
      for (const vp of VIEWPORTS) {
        if (vp === msg.viewport) continue;
        const frame = document.getElementById("frame-" + vp);
        if (frame && frame.contentWindow) {
          frame.contentWindow.postMessage({ type: "snagview:sync-scroll", ratio: msg.ratio }, "*");
        }
      }
    } else if (msg.type === "snagview:pin-click") {
      state.pendingPin = msg;
      document.getElementById("pin-target-info").textContent = "[" + msg.viewport + "] " + msg.selector;
      document.getElementById("pin-modal").classList.remove("hidden");
      document.getElementById("pin-comment-input").focus();
    }
  });

  // Init
  window.addEventListener("resize", scaleIframes);
  scaleIframes();
  renderPins();

  fetch("/api/info")
    .then((r) => r.json())
    .then((info) => {
      state.targetLabel = info.targetLabel;
      state.isExampleData = Boolean(info.isExampleData);
      document.getElementById("target-label").textContent = state.targetLabel;
      document.getElementById("example-badge").classList.toggle("hidden", !state.isExampleData);
    })
    .catch(() => {});
})();
