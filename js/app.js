/* Mercury (Hg) Application Controller (Chromium 69 / Tizen 5.5–10 safe) */
window.Mercury = window.Mercury || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var state = null;
  var systemInfo = null;
  var sdbProbe = null;
  var diagnostics = null;
  var diagnosticsRunning = false;
  var activeTab = "proxy";
  var approvalQueue = [];
  var activeModalType = null; // null | "approval" | "device" | "reset"
  var activeApprovalId = null;

  var idleActive = false;
  var idleDriftTimer = null;
  var idleDriftIdx = 0;
  var IDLE_OFFSETS = [
    [0, 0], [42, -26], [-38, 22], [30, 34], [-46, -18], [18, -36]
  ];

  // Cross-source key deduplication (native WebView/Window + DOM keydown within 160ms)
  var lastKeySig = "";
  var lastKeyMs = 0;

  function isDeduped(action, keyCode) {
    var now = Date.now();
    var sig = (action || "") + ":" + (keyCode || 0);
    if (sig === lastKeySig && (now - lastKeyMs) < 160) {
      return true;
    }
    lastKeySig = sig;
    lastKeyMs = now;
    return false;
  }

  function updateClock() {
    var c = Mercury.dom.nowClock();
    var rc = document.getElementById("rail-clock");
    var ic = document.getElementById("idle-clock");
    if (rc) rc.textContent = c;
    if (ic) ic.textContent = c;
  }

  function updateChromeStatus() {
    var st = state || {};
    var pill = document.getElementById("rail-status-pill");
    var text = document.getElementById("rail-status-text");
    if (pill && text) {
      pill.className = "rail-status-pill " + (st.running ? "is-on" : "is-off");
      text.textContent = st.running ? "ON" : "OFF";
    }
    var idDot = document.getElementById("idle-dot");
    var idLbl = document.getElementById("idle-state-label");
    var idDet = document.getElementById("idle-detail");
    if (idDot) idDot.className = "status-dot" + (st.running ? " on" : "");
    if (idLbl) idLbl.textContent = st.running ? "PROXY ACTIVE" : "PROXY STOPPED";
    if (idDet) {
      var sCount = st.sessions ? st.sessions.length : 0;
      idDet.textContent = "Listening port :" + (st.listenPort || 26102) + " · " + sCount + " active session" + (sCount === 1 ? "" : "s");
    }
  }

  function setTab(tabName) {
    if (!Mercury.views[tabName]) return;
    activeTab = tabName;

    var navBtns = document.querySelectorAll("#rail-nav .rail-item");
    for (var i = 0; i < navBtns.length; i++) {
      var b = navBtns[i];
      if (b.dataset.tab === tabName) b.classList.add("active");
      else b.classList.remove("active");
    }

    var view = Mercury.views[tabName];
    var titleEl = document.getElementById("page-title");
    var subEl = document.getElementById("page-subtitle");
    if (titleEl) titleEl.textContent = view.title;
    if (subEl) subEl.textContent = view.subtitle;

    renderActiveView(true);
  }

  function getContext() {
    return {
      state: state,
      systemInfo: systemInfo,
      sdbProbe: sdbProbe,
      diagnostics: diagnostics,
      diagnosticsRunning: diagnosticsRunning,
      setDiagnosticsRunning: function (val) {
        diagnosticsRunning = !!val;
        if (activeTab === "diagnostics") renderActiveView(false);
      },
      enterIdle: enterIdle,
      openDeviceModal: openDeviceModal,
      openResetConfirm: openResetConfirm
    };
  }

  function renderActiveView(resetScroll) {
    var container = document.getElementById("view-container");
    if (!container) return;
    var view = Mercury.views[activeTab];
    if (!view) return;
    var prevScroll = container.scrollTop;
    view.render(container, getContext());
    container.scrollTop = resetScroll ? 0 : prevScroll;

    if (!activeModalType) {
      var cur = Mercury.focus.getCurrent();
      if (!cur) {
        var activeRail = document.querySelector("#rail-nav .rail-item.active");
        if (activeRail) Mercury.focus.setFocus(activeRail, false);
        else Mercury.focus.focusFirstIn(container);
      }
    }
  }

  // ---- OLED-Safe Idle Screen ----
  function enterIdle() {
    var ov = document.getElementById("idle-overlay");
    if (!ov) return;
    idleActive = true;
    ov.classList.remove("hidden");
    updateClock();
    updateChromeStatus();
    if (idleDriftTimer) clearInterval(idleDriftTimer);
    idleDriftTimer = setInterval(function () {
      idleDriftIdx = (idleDriftIdx + 1) % IDLE_OFFSETS.length;
      var drift = document.getElementById("idle-drift");
      if (drift) {
        var o = IDLE_OFFSETS[idleDriftIdx];
        drift.style.transform = "translate3d(" + o[0] + "px, " + o[1] + "px, 0)";
      }
    }, 30000);
  }

  function exitIdle() {
    var ov = document.getElementById("idle-overlay");
    if (!ov || !idleActive) return;
    idleActive = false;
    ov.classList.add("hidden");
    if (idleDriftTimer) {
      clearInterval(idleDriftTimer);
      idleDriftTimer = null;
    }
    var drift = document.getElementById("idle-drift");
    if (drift) drift.style.transform = "translate3d(0, 0, 0)";
  }

  // ---- Modals (Approval Popup, Add/Edit Device, Reset Confirm) ----
  function closeModal() {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);
    layer.classList.add("hidden");
    activeModalType = null;
    activeApprovalId = null;

    if (approvalQueue.length > 0) {
      showNextApproval();
    } else {
      var activeRail = document.querySelector("#rail-nav .rail-item.active");
      if (activeRail) Mercury.focus.setFocus(activeRail, false);
    }
  }

  function showNextApproval() {
    if (!approvalQueue.length || activeModalType) return;
    var req = approvalQueue[0];
    var layer = document.getElementById("modal-layer");
    if (!layer) return;

    activeModalType = "approval";
    activeApprovalId = req.requestId;
    clear(layer);

    var labelInput = el("input", {
      type: "text",
      className: "m3-input",
      placeholder: "Optional friendly label (e.g. Laptop)",
      maxlength: "40",
      "data-focusable": true
    });

    function decide(decision) {
      Mercury.bridge.send({
        action: "resolveApproval",
        requestId: req.requestId,
        decision: decision,
        label: labelInput.value.trim()
      });
      approvalQueue = approvalQueue.filter(function (x) { return x.requestId !== req.requestId; });
      closeModal();
    }

    var blockBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-danger",
      "data-focusable": true,
      onClick: function () { decide("block"); }
    }, [el("i", { className: "fa-solid fa-ban" }), "Block"]);

    var allowOnceBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-tonal",
      "data-focusable": true,
      onClick: function () { decide("allow_once"); }
    }, [el("i", { className: "fa-solid fa-check" }), "Allow once"]);

    var alwaysAllowBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-filled",
      "data-focusable": true,
      onClick: function () { decide("always_allow"); }
    }, [el("i", { className: "fa-solid fa-circle-check" }), "Always allow"]);

    var dialog = el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: "Unknown LAN Device Request" }),
        el("span", { className: "badge warn", text: approvalQueue.length > 1 ? "1 OF " + approvalQueue.length : "WHITELIST" })
      ]),
      el("div", { className: "approval-ip-card" }, [
        el("span", { className: "approval-ip", text: req.ip }),
        el("span", { className: "badge neutral", text: "AT " + (req.requestedAt || Mercury.dom.nowTimeSec()) })
      ]),
      el("p", {
        className: "m3-dialog-desc",
        text: "This LAN device is attempting to connect to your TV's Developer Mode SDB proxy. Allow access only if you recognize this device."
      }),
      el("div", { className: "form-field" }, [
        el("label", { text: "Device Label (saved on Always allow / Block)" }),
        labelInput
      ]),
      el("div", { className: "m3-dialog-actions" }, [allowOnceBtn, alwaysAllowBtn, blockBtn])
    ]);

    layer.appendChild(dialog);
    layer.classList.remove("hidden");
    // Safest default focus: Block (prevents accidental OK press from exposing sdbd)
    Mercury.focus.setFocus(blockBtn, false);
  }

  function openDeviceModal(existing) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "device";
    clear(layer);

    var rule = (existing && existing.rule === "block") ? "block" : "allow";
    var ipInput = el("input", {
      type: "text",
      className: "m3-input tabular",
      placeholder: "192.168.1.50",
      value: existing ? existing.ip : "",
      "data-focusable": true
    });
    var labelInput = el("input", {
      type: "text",
      className: "m3-input",
      placeholder: "Laptop, Desktop, Phone...",
      value: existing ? (existing.label || "") : "",
      maxlength: "48",
      "data-focusable": true
    });

    var allowRuleBtn = el("button", {
      type: "button",
      className: rule === "allow" ? "active" : "",
      "data-focusable": true,
      onClick: function () {
        rule = "allow";
        allowRuleBtn.classList.add("active");
        blockRuleBtn.classList.remove("active");
      }
    }, [el("i", { className: "fa-solid fa-check" }), "Allow"]);

    var blockRuleBtn = el("button", {
      type: "button",
      className: rule === "block" ? "active" : "",
      "data-focusable": true,
      onClick: function () {
        rule = "block";
        blockRuleBtn.classList.add("active");
        allowRuleBtn.classList.remove("active");
      }
    }, [el("i", { className: "fa-solid fa-ban" }), "Block"]);

    var saveBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-filled",
      "data-focusable": true,
      onClick: function () {
        var ip = ipInput.value.trim();
        if (!Mercury.dom.isValidIpv4(ip)) {
          Mercury.toast.show("Please enter a valid IPv4 address.", "error");
          return;
        }
        Mercury.bridge.send({
          action: "upsertDevice",
          ip: ip,
          label: labelInput.value.trim() || ip,
          rule: rule,
          enabled: existing ? existing.enabled !== false : true
        });
        closeModal();
      }
    }, existing ? "Save Changes" : "Add Device");

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-text",
      "data-focusable": true,
      onClick: closeModal
    }, "Cancel");

    var dialog = el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: existing ? "Edit Device" : "Add LAN Device" }),
        el("button", {
          type: "button",
          className: "m3-icon-btn sm",
          "aria-label": "Close",
          "data-focusable": true,
          onClick: closeModal
        }, [el("i", { className: "fa-solid fa-xmark" })])
      ]),
      el("div", { className: "form-field" }, [el("label", { text: "IPv4 Address (RFC1918 LAN)" }), ipInput]),
      el("div", { className: "form-field" }, [el("label", { text: "Friendly Label" }), labelInput]),
      el("div", { className: "form-field" }, [
        el("label", { text: "Rule" }),
        el("div", { className: "m3-btn-group" }, [allowRuleBtn, blockRuleBtn])
      ]),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, saveBtn])
    ]);

    layer.appendChild(dialog);
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(labelInput.value ? saveBtn : ipInput, !labelInput.value);
  }

  function openResetConfirm() {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "reset";
    clear(layer);

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-tonal",
      "data-focusable": true,
      onClick: closeModal
    }, "Cancel");

    var confirmBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-danger",
      "data-focusable": true,
      onClick: function () {
        Mercury.bridge.send({ action: "resetConfig" });
        closeModal();
      }
    }, [el("i", { className: "fa-solid fa-rotate-left" }), "Reset Everything"]);

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Reset Mercury Configuration?" })]),
      el("p", {
        className: "m3-dialog-desc",
        text: "Stops the proxy, clears all saved devices and logs, sets listen port back to 26102, and restores safe Whitelist mode."
      }),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, confirmBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(cancelBtn, false);
  }

  // ---- Native Events Router ----
  function onNativeEvent(type, payload) {
    if (type === "state") {
      var prev = state;
      state = payload;
      updateChromeStatus();

      // Avoid full re-render on 1s session byte ticks when DOM structure matches
      var sameStructure = prev &&
        prev.running === state.running &&
        prev.mode === state.mode &&
        prev.listenPort === state.listenPort &&
        prev.autoOffMinutes === state.autoOffMinutes &&
        prev.lastError === state.lastError &&
        (prev.devices ? prev.devices.length : 0) === (state.devices ? state.devices.length : 0) &&
        (prev.sessions ? prev.sessions.length : 0) === (state.sessions ? state.sessions.length : 0);

      if (activeTab === "proxy" && sameStructure && Mercury.views.proxy.updateLive(getContext())) {
        return;
      }
      if (activeTab === "logs" && sameStructure) {
        return;
      }
      if (activeTab === "remote" || activeTab === "settings") {
        if (sameStructure) return;
      }
      renderActiveView(false);
    } else if (type === "systemInfo") {
      systemInfo = payload;
      if (activeTab === "diagnostics") renderActiveView(false);
    } else if (type === "sdbProbe") {
      sdbProbe = payload;
      if (activeTab === "proxy" || activeTab === "diagnostics") renderActiveView(false);
      Mercury.toast.show(
        payload && payload.reachable
          ? "sdbd reachable on 127.0.0.1:26101 (" + payload.latencyMs + " ms)"
          : "sdbd unreachable on 127.0.0.1:26101",
        payload && payload.reachable ? "ok" : "error"
      );
    } else if (type === "diagnostics") {
      diagnostics = payload;
      diagnosticsRunning = false;
      if (payload && payload.sdb) sdbProbe = payload.sdb;
      if (activeTab === "diagnostics") renderActiveView(false);
      Mercury.toast.show("Diagnostics complete.", "ok");
    } else if (type === "log") {
      if (state && state.logs && payload) {
        state.logs.push(payload);
        if (state.logs.length > 240) state.logs.shift();
      }
      if (activeTab === "logs") {
        Mercury.views.logs.appendLog(payload);
      }
    } else if (type === "approvalRequest") {
      if (!payload || !payload.requestId) return;
      var exists = approvalQueue.some(function (x) { return x.requestId === payload.requestId; });
      if (!exists) approvalQueue.push(payload);
      if (idleActive) exitIdle();
      if (!activeModalType) showNextApproval();
    } else if (type === "approvalResolved") {
      if (!payload || !payload.requestId) return;
      approvalQueue = approvalQueue.filter(function (x) { return x.requestId !== payload.requestId; });
      if (activeModalType === "approval" && activeApprovalId === payload.requestId) {
        closeModal();
      }
    } else if (type === "toast") {
      if (payload && payload.message) {
        Mercury.toast.show(payload.message, payload.level || "info");
      }
    }
  }

  // ---- Unified Key Handler (Native + DOM, 160ms dedup) ----
  function handleKeyEvent(info) {
    var action = info.action;
    if (isDeduped(action, info.keyCode)) return;

    if (Mercury.views.remote && typeof Mercury.views.remote.recordKey === "function") {
      Mercury.views.remote.recordKey(info);
    }

    if (idleActive) {
      exitIdle();
      return;
    }

    if (action === "left" || action === "right" || action === "up" || action === "down") {
      Mercury.focus.move(action);
      return;
    }
    if (action === "enter") {
      Mercury.focus.activate();
      return;
    }
    if (action === "back") {
      if (activeModalType) {
        if (activeModalType === "approval" && activeApprovalId) {
          Mercury.bridge.send({ action: "resolveApproval", requestId: activeApprovalId, decision: "drop", label: "" });
        }
        closeModal();
        return;
      }
      if (activeTab !== "proxy") {
        setTab("proxy");
        return;
      }
      Mercury.keys.exitApp();
      return;
    }
    if (action === "red") {
      if (!activeModalType && state) {
        Mercury.bridge.send({ action: state.running ? "stopProxy" : "startProxy" });
      }
      return;
    }
    if (action === "green") {
      if (!activeModalType) enterIdle();
      return;
    }
    if (action === "yellow") {
      if (!activeModalType) {
        Mercury.bridge.send({ action: "probeSdb" });
      }
      return;
    }
    if (action === "blue") {
      if (!activeModalType) setTab("proxy");
      return;
    }
  }

  function handleNativeKey(payload) {
    if (!payload) return;
    handleKeyEvent(payload);
  }

  // ---- Bootstrap ----
  function init() {
    // Rail navigation clicks
    var navBtns = document.querySelectorAll("#rail-nav .rail-item");
    for (var i = 0; i < navBtns.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          setTab(btn.dataset.tab);
        });
      })(navBtns[i]);
    }

    var idleBtn = document.getElementById("header-idle-btn");
    if (idleBtn) idleBtn.addEventListener("click", enterIdle);

    var exitBtn = document.getElementById("header-exit-btn");
    if (exitBtn) exitBtn.addEventListener("click", Mercury.keys.exitApp);

    var idleOverlay = document.getElementById("idle-overlay");
    if (idleOverlay) idleOverlay.addEventListener("click", exitIdle);

    // DOM key listener (deduped against native echoes)
    document.addEventListener("keydown", function (e) {
      var code = e.keyCode || e.which || 0;
      var action = Mercury.keys.normalizeAction(e);
      if (action && !Mercury.keys.isTextInput(document.activeElement)) {
        if (action === "left" || action === "right" || action === "up" || action === "down" || action === "back") {
          e.preventDefault();
        }
      }
      handleKeyEvent({
        keyName: e.key || ("Key" + code),
        keyCode: code,
        action: action || "unmapped",
        state: "down",
        source: "dom"
      });
    });

    updateClock();
    setInterval(updateClock, 15000);

    setTab("proxy");
    Mercury.bridge.send({ action: "getState" });
    Mercury.bridge.send({ action: "getSystemInfo" });

    var firstRail = document.querySelector("#rail-nav .rail-item.active");
    if (firstRail) Mercury.focus.setFocus(firstRail, false);

    // Optional tab selection & desktop-only HTTP preview hooks (never active on TV)
    try {
      var q = window.location.search || "";
      var m = q.match(/[?&]tab=([a-z]+)/i);
      if (m && Mercury.views[m[1].toLowerCase()]) {
        setTab(m[1].toLowerCase());
        var newActiveRail = document.querySelector("#rail-nav .rail-item.active");
        if (newActiveRail) Mercury.focus.setFocus(newActiveRail, false);
      }
      if (Mercury.desktopPreview && typeof Mercury.desktopPreview.applyQueryHooks === "function") {
        Mercury.desktopPreview.applyQueryHooks();
      }
    } catch (err) {}
  }

  Mercury.app = {
    init: init,
    setTab: setTab,
    onNativeEvent: onNativeEvent,
    handleNativeKey: handleNativeKey
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
