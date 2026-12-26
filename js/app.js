/* Mercury (Hg) Application Controller */
window.Mercury = window.Mercury || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var state = null;
  var redirects = { enabled: false, status: "Paused", rules: [] };
  var apiState = { running: false, port: 26105, popupOnRequest: true, totalRequests: 0, grants: [], pending: [] };
  var installedApps = [];
  var systemInfo = null;
  var sdbProbe = null;
  var diagnostics = null;
  var diagnosticsRunning = false;
  var activeTab = "proxy";
  var approvalQueue = [];
  var activeModalType = null;
  var activeApprovalId = null;

  var idleActive = false;
  var idleDriftTimer = null;
  var idleDriftIdx = 0;
  var IDLE_OFFSETS = [[0, 0], [42, -26], [-38, 22], [30, 34], [-46, -18], [18, -36]];

  // Cross-source key deduplication by ACTION (handles differing native vs DOM keyCodes)
  var lastKeyAction = "";
  var lastKeySource = "";
  var lastKeyMs = 0;

  function isCrossSourceEcho(action, source) {
    var now = Date.now();
    if (action && action === lastKeyAction && source !== lastKeySource && (now - lastKeyMs) < 220) {
      return true;
    }
    lastKeyAction = action || "";
    lastKeySource = source || "";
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
      pill.className = "rail-status" + (st.running ? " is-on" : "");
      text.textContent = st.running ? "On" : "Off";
    }
    var idDot = document.getElementById("idle-dot");
    var idLbl = document.getElementById("idle-state-label");
    var idDet = document.getElementById("idle-detail");
    if (idDot) idDot.className = "status-dot" + (st.running ? " on" : "");
    if (idLbl) idLbl.textContent = st.running ? "Proxy listening" : "Proxy stopped";
    if (idDet) {
      var n = st.sessions ? st.sessions.length : 0;
      idDet.textContent = "Port " + (st.listenPort || 26102) + " · " + n + " active";
    }
  }

  function updateHintBar() {
    var bar = document.getElementById("hint-bar");
    if (!bar) return;
    if (activeTab === "remote") {
      bar.innerHTML =
        '<span class="hint-item"><span class="hint-key">D-pad + OK</span>Navigate</span>' +
        '<span class="hint-item">All other buttons are captured for testing</span>';
    } else {
      bar.innerHTML =
        '<span class="hint-item"><span class="hint-key">D-pad + OK</span>Navigate</span>' +
        '<span class="hint-item"><span class="hint-key">Return</span>Back</span>';
    }
  }

  function setTab(tabName) {
    if (!Mercury.views[tabName]) return;
    activeTab = tabName;

    var navBtns = document.querySelectorAll("#rail-nav .rail-item");
    for (var i = 0; i < navBtns.length; i++) {
      if (navBtns[i].dataset.tab === tabName) navBtns[i].classList.add("active");
      else navBtns[i].classList.remove("active");
    }

    var view = Mercury.views[tabName];
    var titleEl = document.getElementById("page-title");
    var subEl = document.getElementById("page-subtitle");
    if (titleEl) titleEl.textContent = view.title;
    if (subEl) subEl.textContent = view.subtitle;

    updateHintBar();
    renderActiveView(true);
  }

  function getContext() {
    return {
      state: state,
      redirects: redirects,
      apiState: apiState,
      installedApps: installedApps,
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
      openResetConfirm: openResetConfirm,
      refreshHintBar: updateHintBar,
      startRedirectWizard: startRedirectWizard,
      startButtonPicker: startButtonPicker,
      openActionPicker: openMapperActionPicker,
      startKeyCapture: startKeyCapture
    };
  }

  function startRedirectWizard() {
    if (!Mercury.views.mapper) return;
    activeModalType = "redirect";
    Mercury.views.mapper.startRedirectWizard(installedApps, function () { closeModal(); });
  }

  function startButtonPicker() {
    if (!Mercury.views.mapper) return;
    activeModalType = "button-picker";
    Mercury.views.mapper.openRemoteButtonPicker(function (btn) {
      var added = Mercury.keymap.addOrUpdateCustom(btn.keyName, btn.keyCode, "none", btn.label);
      openMapperActionPicker(added);
    }, function () { closeModal(); });
  }

  function openMapperActionPicker(binding) {
    if (!Mercury.views.mapper) return;
    activeModalType = "mapper-picker";
    Mercury.views.mapper.openActionPicker(binding, installedApps, function (picked) {
      closeModal();
      updateHintBar();
      if (picked) Mercury.toast.show(binding.label + " -> " + picked.shortLabel, "ok");
      if (activeTab === "mapper") renderActiveView(false);
    });
  }

  function startKeyCapture() {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "key-capture";
    clear(layer);

    var cancelBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: closeModal }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: "Bind Remote Key" }),
        el("span", { className: "tag warn", text: "Listening" })
      ]),
      el("div", { className: "capture-box", text: "Press any remote button now..." }),
      el("p", { className: "m3-dialog-desc", text: "D-pad and OK stay reserved for navigation. Press Cancel or Back to exit." }),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(cancelBtn, false);
  }

  function executeMappedTarget(targetId) {
    if (!targetId || targetId === "none") return false;
    if (targetId === "toggle_proxy" && state) {
      Mercury.bridge.send({ action: state.running ? "stopProxy" : "startProxy" });
      return true;
    }
    if (targetId === "kill_all") {
      Mercury.bridge.send({ action: "killAll" });
      if (state && state.running) Mercury.bridge.send({ action: "stopProxy" });
      return true;
    }
    if (targetId === "enter_idle") { enterIdle(); return true; }
    if (targetId === "probe_sdb") { Mercury.bridge.send({ action: "probeSdb" }); return true; }
    if (targetId === "run_diagnostics") {
      setTab("diagnostics");
      diagnosticsRunning = true;
      renderActiveView(false);
      Mercury.bridge.send({ action: "runDiagnostics" });
      return true;
    }
    if (targetId === "copy_address") {
      var ip = (state && state.localIps && state.localIps.length) ? state.localIps[0].ip : "<TV_IP>";
      var addr = ip + ":" + ((state && state.listenPort) ? state.listenPort : 26102);
      Mercury.dom.copyText(addr, function (ok) { Mercury.toast.show(ok ? "Copied " + addr : addr, ok ? "ok" : "info"); });
      return true;
    }
    if (targetId === "clear_logs") { Mercury.bridge.send({ action: "clearLogs" }); return true; }
    if (targetId === "power_restart") { Mercury.bridge.send({ action: "powerAction", mode: "restart" }); return true; }
    if (targetId === "power_off") { Mercury.bridge.send({ action: "powerAction", mode: "off" }); return true; }
    if (targetId === "exit_app") { Mercury.keys.exitApp(); return true; }
    if (targetId.indexOf("app:") === 0) {
      Mercury.bridge.send({ action: "launchApp", appId: targetId.slice(4) });
      return true;
    }
    if (targetId.indexOf("url:") === 0) {
      Mercury.bridge.send({ action: "openUrl", url: targetId.slice(4) });
      return true;
    }
    if (targetId.indexOf("tab_") === 0) {
      var t = targetId.slice(4);
      if (Mercury.views[t]) { setTab(t); return true; }
    }
    return false;
  }

  function renderActiveView(resetScroll) {
    var container = document.getElementById("view-container");
    if (!container) return;
    var view = Mercury.views[activeTab];
    if (!view) return;
    var prevScroll = container.scrollTop;
    view.render(container, getContext());
    container.scrollTop = resetScroll ? 0 : prevScroll;

    if (!activeModalType && !Mercury.focus.getCurrent()) {
      var activeRail = document.querySelector("#rail-nav .rail-item.active");
      if (activeRail) Mercury.focus.setFocus(activeRail, false);
    }
  }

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
    if (idleDriftTimer) { clearInterval(idleDriftTimer); idleDriftTimer = null; }
    var drift = document.getElementById("idle-drift");
    if (drift) drift.style.transform = "translate3d(0, 0, 0)";
  }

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

  function openApiPermissionModal(req) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "api-permission";
    clear(layer);

    function decide(decision) {
      Mercury.bridge.send({ action: "resolveApiPermission", requestId: req.requestId, decision: decision, scopes: req.scopes || "read,apps,proxy,remote,system" });
      closeModal();
    }

    var denyBtn = el("button", { type: "button", className: "m3-btn m3-btn-danger", "data-focusable": true, onClick: function () { decide("deny"); } }, "Deny");
    var onceBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: function () { decide("allow_once"); } }, "Allow once");
    var alwaysBtn = el("button", { type: "button", className: "m3-btn m3-btn-primary", "data-focusable": true, onClick: function () { decide("allow_always"); } }, "Always allow");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "API Access Request" }), el("span", { className: "tag warn", text: "Permission" })]),
      el("div", { className: "approval-ip-banner" }, [
        el("span", { className: "approval-ip", style: "font-size:1.7rem;", text: req.name || req.ip }),
        el("span", { className: "tag muted", text: req.ip })
      ]),
      el("p", { className: "m3-dialog-desc", text: "Requested scopes: " + (req.scopes || "read,apps,proxy,remote,system") }),
      el("div", { className: "m3-dialog-actions" }, [onceBtn, alwaysBtn, denyBtn])
    ]));
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(denyBtn, false);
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
      placeholder: "Label (e.g. Laptop)",
      maxlength: "40",
      "data-focusable": true
    });

    function decide(decision) {
      Mercury.bridge.send({ action: "resolveApproval", requestId: req.requestId, decision: decision, label: labelInput.value.trim() });
      approvalQueue = approvalQueue.filter(function (x) { return x.requestId !== req.requestId; });
      closeModal();
    }

    var blockBtn = el("button", { type: "button", className: "m3-btn m3-btn-danger", "data-focusable": true, onClick: function () { decide("block"); } }, "Block");
    var allowOnceBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: function () { decide("allow_once"); } }, "Allow once");
    var alwaysBtn = el("button", { type: "button", className: "m3-btn m3-btn-primary", "data-focusable": true, onClick: function () { decide("always_allow"); } }, "Always allow");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: "Connection Request" }),
        el("span", { className: "tag warn", text: approvalQueue.length > 1 ? "1 of " + approvalQueue.length : "New Device" })
      ]),
      el("div", { className: "approval-ip-banner" }, [
        el("span", { className: "approval-ip", text: req.ip }),
        el("span", { className: "tag muted", text: req.requestedAt || Mercury.dom.nowTimeSec() })
      ]),
      el("p", { className: "m3-dialog-desc", text: "A device on your network wants to connect to your TV. Allow it only if you recognize it." }),
      el("div", { className: "form-field" }, [el("label", { text: "Friendly name (optional)" }), labelInput]),
      el("div", { className: "m3-dialog-actions" }, [allowOnceBtn, alwaysBtn, blockBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(blockBtn, false);
  }

  function openDeviceModal(existing) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "device";
    clear(layer);

    var rule = (existing && existing.rule === "block") ? "block" : "allow";
    var ipInput = el("input", { type: "text", className: "m3-input", placeholder: "192.168.1.50", value: existing ? existing.ip : "", "data-focusable": true });
    var labelInput = el("input", { type: "text", className: "m3-input", placeholder: "Laptop, Desktop, Phone...", value: existing ? (existing.label || "") : "", maxlength: "48", "data-focusable": true });

    var allowBtn = el("button", { type: "button", className: "seg-btn" + (rule === "allow" ? " active" : ""), "data-focusable": true, onClick: function () { rule = "allow"; allowBtn.classList.add("active"); blockBtn.classList.remove("active"); } }, "Allow");
    var blockBtn = el("button", { type: "button", className: "seg-btn" + (rule === "block" ? " active" : ""), "data-focusable": true, onClick: function () { rule = "block"; blockBtn.classList.add("active"); allowBtn.classList.remove("active"); } }, "Block");

    var saveBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-primary",
      "data-focusable": true,
      onClick: function () {
        var ip = ipInput.value.trim();
        if (!Mercury.dom.isValidIpv4(ip)) { Mercury.toast.show("Enter a valid IPv4 address.", "error"); return; }
        Mercury.bridge.send({ action: "upsertDevice", ip: ip, label: labelInput.value.trim() || ip, rule: rule, enabled: existing ? existing.enabled !== false : true });
        closeModal();
      }
    }, existing ? "Save" : "Add Device");

    var cancelBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: closeModal }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: existing ? "Edit Device" : "Add Device" })]),
      el("div", { className: "form-field" }, [el("label", { text: "IP Address" }), ipInput]),
      el("div", { className: "form-field" }, [el("label", { text: "Name" }), labelInput]),
      el("div", { className: "form-field" }, [el("label", { text: "Rule" }), el("div", { className: "seg-track" }, [allowBtn, blockBtn])]),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, saveBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(existing ? labelInput : ipInput, true);
  }

  function openResetConfirm() {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    activeModalType = "reset";
    clear(layer);

    var cancelBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: closeModal }, "Cancel");
    var confirmBtn = el("button", { type: "button", className: "m3-btn m3-btn-danger", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "resetConfig" }); closeModal(); } }, "Reset");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Reset Mercury?" })]),
      el("p", { className: "m3-dialog-desc", text: "Stops the proxy, removes all saved devices and logs, and restores default settings." }),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, confirmBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(cancelBtn, false);
  }

  function onNativeEvent(type, payload) {
    if (type === "state") {
      var prev = state;
      state = payload;
      updateChromeStatus();

      var sameStructure = prev &&
        prev.running === state.running &&
        prev.mode === state.mode &&
        prev.listenPort === state.listenPort &&
        prev.targetHost === state.targetHost &&
        prev.targetPort === state.targetPort &&
        prev.maxSessions === state.maxSessions &&
        prev.autoOffMinutes === state.autoOffMinutes &&
        prev.lastError === state.lastError &&
        (prev.devices ? prev.devices.length : 0) === (state.devices ? state.devices.length : 0) &&
        (prev.sessions ? prev.sessions.length : 0) === (state.sessions ? state.sessions.length : 0);

      if (activeTab === "proxy" && sameStructure && Mercury.views.proxy.updateLive(getContext())) return;
      if (activeTab === "logs" || activeTab === "remote" || activeTab === "mapper" || activeTab === "api" || activeTab === "settings") {
        if (sameStructure) return;
      }
      renderActiveView(false);
    } else if (type === "redirects") {
      redirects = payload || { enabled: false, status: "Paused", rules: [] };
      if (activeTab === "mapper" && !activeModalType) renderActiveView(false);
    } else if (type === "apiState") {
      apiState = payload || apiState;
      if (activeTab === "api" && !activeModalType) renderActiveView(false);
    } else if (type === "installedApps") {
      installedApps = Array.isArray(payload) ? payload : [];
    } else if (type === "apiPermissionRequest") {
      if (!payload || !payload.requestId) return;
      if (idleActive) exitIdle();
      openApiPermissionModal(payload);
    } else if (type === "systemInfo") {
      systemInfo = payload;
      if (activeTab === "diagnostics" || activeTab === "settings") renderActiveView(false);
    } else if (type === "sdbProbe") {
      sdbProbe = payload;
      if (activeTab === "proxy" || activeTab === "diagnostics") renderActiveView(false);
      Mercury.toast.show(payload && payload.reachable ? "Local TV reachable (" + payload.latencyMs + " ms)" : "Local TV unreachable", payload && payload.reachable ? "ok" : "error");
    } else if (type === "diagnostics") {
      diagnostics = payload;
      diagnosticsRunning = false;
      if (payload && payload.sdb) sdbProbe = payload.sdb;
      if (activeTab === "diagnostics") renderActiveView(false);
      Mercury.toast.show("Checks finished", "ok");
    } else if (type === "log") {
      if (state && state.logs && payload) {
        state.logs.push(payload);
        if (state.logs.length > 240) state.logs.shift();
      }
      if (activeTab === "logs") Mercury.views.logs.appendLog(payload);
    } else if (type === "approvalRequest") {
      if (!payload || !payload.requestId) return;
      var exists = approvalQueue.some(function (x) { return x.requestId === payload.requestId; });
      if (!exists) approvalQueue.push(payload);
      if (idleActive) exitIdle();
      if (!activeModalType) showNextApproval();
    } else if (type === "approvalResolved") {
      if (!payload || !payload.requestId) return;
      approvalQueue = approvalQueue.filter(function (x) { return x.requestId !== payload.requestId; });
      if (activeModalType === "approval" && activeApprovalId === payload.requestId) closeModal();
    } else if (type === "toast") {
      if (payload && payload.message) Mercury.toast.show(payload.message, payload.level || "info");
    }
  }

  function handleKeyEvent(info) {
    if (!info) return;
    var action = info.action;
    if (isCrossSourceEcho(action, info.source)) return;

    if (Mercury.views.remote && typeof Mercury.views.remote.recordKey === "function") {
      Mercury.views.remote.recordKey(info);
    }

    if (idleActive) { exitIdle(); return; }

    // Interactive Button Mapper "Press key to bind" modal capture
    if (activeModalType === "key-capture") {
      if (action === "back") { closeModal(); return; }
      if (action === "left" || action === "right" || action === "up" || action === "down") {
        Mercury.focus.move(action);
        return;
      }
      if (action === "enter") {
        Mercury.focus.activate();
        return;
      }
      if (Mercury.keymap) {
        var added = Mercury.keymap.addOrUpdateCustom(info.keyName || ("Key " + info.keyCode), info.keyCode || 0, "none");
        closeModal();
        if (activeTab === "mapper") renderActiveView(false);
        openMapperActionPicker(added);
      }
      return;
    }

    // D-pad & OK always navigate cleanly everywhere
    if (action === "left" || action === "right" || action === "up" || action === "down") {
      Mercury.focus.move(action);
      return;
    }
    if (action === "enter") {
      Mercury.focus.activate();
      return;
    }

    // In Remote Tester, color, media & Back keys are captured ONLY (never exit or run mapped shortcuts)
    if (activeTab === "remote" && !activeModalType) {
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
      if (activeTab !== "proxy") { setTab("proxy"); return; }
      Mercury.keys.exitApp();
      return;
    }

    // Execute user-configured Button Mapper bindings
    if (!activeModalType && Mercury.keymap) {
      var target = Mercury.keymap.resolveTarget(info);
      if (target) {
        executeMappedTarget(target);
      }
    }
  }

  function handleNativeKey(payload) {
    if (payload) handleKeyEvent(payload);
  }

  function init() {
    var navBtns = document.querySelectorAll("#rail-nav .rail-item");
    for (var i = 0; i < navBtns.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          setTab(btn.dataset.tab);
          Mercury.focus.setFocus(btn, false);
        });
      })(navBtns[i]);
    }

    var idleBtn = document.getElementById("header-idle-btn");
    if (idleBtn) idleBtn.addEventListener("click", enterIdle);
    var exitBtn = document.getElementById("header-exit-btn");
    if (exitBtn) exitBtn.addEventListener("click", Mercury.keys.exitApp);
    var idleOverlay = document.getElementById("idle-overlay");
    if (idleOverlay) idleOverlay.addEventListener("click", exitIdle);

    document.addEventListener("keydown", function (e) {
      var code = e.keyCode || e.which || 0;
      var action = Mercury.keys.normalizeAction(e);
      if (action && !Mercury.keys.isTextInput(document.activeElement)) {
        if (action === "left" || action === "right" || action === "up" || action === "down" || action === "back") {
          e.preventDefault();
        }
      }
      handleKeyEvent({ keyName: e.key || ("Key" + code), keyCode: code, action: action || "unmapped", state: "down", source: "dom" });
    });

    updateClock();
    setInterval(updateClock, 15000);

    setTab("proxy");
    Mercury.bridge.send({ action: "getState" });
    Mercury.bridge.send({ action: "getRedirects" });
    Mercury.bridge.send({ action: "getApiState" });
    Mercury.bridge.send({ action: "getInstalledApps" });
    Mercury.bridge.send({ action: "getSystemInfo" });

    var firstRail = document.querySelector("#rail-nav .rail-item.active");
    if (firstRail) Mercury.focus.setFocus(firstRail, false);

    try {
      var q = window.location.search || "";
      var m = q.match(/[?&]tab=([a-z]+)/i);
      if (m && Mercury.views[m[1].toLowerCase()]) {
        setTab(m[1].toLowerCase());
        var ar = document.querySelector("#rail-nav .rail-item.active");
        if (ar) Mercury.focus.setFocus(ar, false);
      }
      if (Mercury.desktopMock && typeof Mercury.desktopMock.applyQueryHooks === "function") {
        Mercury.desktopMock.applyQueryHooks();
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
