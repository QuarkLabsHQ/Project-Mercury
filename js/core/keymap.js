/* Persistent Remote Button Mapper Store (Chromium 69 / Tizen 4–10 safe) */
window.Mercury = window.Mercury || {};

(function () {
  var STORAGE_KEY = "mercury_button_map_v1";

  // Protected keys that always navigate so users can never lock themselves out
  var PROTECTED_ACTIONS = { left: true, right: true, up: true, down: true, enter: true };

  // All assignable target actions inside Mercury
  var TARGET_ACTIONS = [
    { id: "toggle_proxy", label: "Start / Stop Proxy", shortLabel: "Start / Stop" },
    { id: "kill_all", label: "Kill All Sessions", shortLabel: "Kill All" },
    { id: "enter_idle", label: "Open Idle Screen", shortLabel: "Idle Screen" },
    { id: "probe_sdb", label: "Test Local TV", shortLabel: "Test TV" },
    { id: "run_diagnostics", label: "Run All Checks", shortLabel: "Run Checks" },
    { id: "copy_address", label: "Copy IP:Port", shortLabel: "Copy Address" },
    { id: "clear_logs", label: "Clear Logs", shortLabel: "Clear Logs" },
    { id: "tab_proxy", label: "Open Proxy", shortLabel: "Proxy" },
    { id: "tab_devices", label: "Open Devices", shortLabel: "Devices" },
    { id: "tab_logs", label: "Open Logs", shortLabel: "Logs" },
    { id: "tab_diagnostics", label: "Open Diagnostics", shortLabel: "Diagnostics" },
    { id: "tab_remote", label: "Open Remote Tester", shortLabel: "Remote" },
    { id: "tab_mapper", label: "Open Button Mapper", shortLabel: "Mapper" },
    { id: "tab_settings", label: "Open Settings", shortLabel: "Settings" },
    { id: "exit_app", label: "Exit Mercury", shortLabel: "Exit" },
    { id: "none", label: "Disabled (No action)", shortLabel: "Off" }
  ];

  // Default bindings match Mercury's color-key shortcuts out of the box
  var DEFAULT_BINDINGS = [
    { keyId: "red", label: "Red Button", keyCode: 403, target: "toggle_proxy", builtIn: true },
    { keyId: "green", label: "Green Button", keyCode: 404, target: "enter_idle", builtIn: true },
    { keyId: "yellow", label: "Yellow Button", keyCode: 405, target: "probe_sdb", builtIn: true },
    { keyId: "blue", label: "Blue Button", keyCode: 406, target: "tab_proxy", builtIn: true },
    { keyId: "info", label: "Info Button", keyCode: 457, target: "tab_diagnostics", builtIn: true },
    { keyId: "playpause", label: "Play / Pause", keyCode: 10252, target: "none", builtIn: true },
    { keyId: "stop", label: "Stop Media", keyCode: 413, target: "none", builtIn: true },
    { keyId: "rewind", label: "Rewind", keyCode: 412, target: "none", builtIn: true },
    { keyId: "ff", label: "Fast Forward", keyCode: 417, target: "none", builtIn: true }
  ];

  function cloneList(list) {
    return JSON.parse(JSON.stringify(list));
  }

  function loadBindings() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {}
    return cloneList(DEFAULT_BINDINGS);
  }

  var bindings = loadBindings();

  function saveBindings() {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
      }
    } catch (e) {}
  }

  function getTargetInfo(targetId) {
    for (var i = 0; i < TARGET_ACTIONS.length; i++) {
      if (TARGET_ACTIONS[i].id === targetId) return TARGET_ACTIONS[i];
    }
    return TARGET_ACTIONS[TARGET_ACTIONS.length - 1];
  }

  function getBindings() {
    return cloneList(bindings);
  }

  function setTarget(keyId, targetId) {
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === keyId) {
        bindings[i].target = targetId;
        saveBindings();
        return true;
      }
    }
    return false;
  }

  function addOrUpdateCustom(keyName, keyCode, targetId) {
    var normId = "custom:" + (keyName || ("code_" + keyCode));
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === normId || (keyCode && bindings[i].keyCode === keyCode && bindings[i].builtIn)) {
        if (targetId) bindings[i].target = targetId;
        saveBindings();
        return bindings[i];
      }
    }
    var entry = {
      keyId: normId,
      label: keyName || ("Key " + keyCode),
      keyCode: keyCode || 0,
      target: targetId || "none",
      builtIn: false
    };
    bindings.push(entry);
    saveBindings();
    return entry;
  }

  function removeBinding(keyId) {
    var next = [];
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === keyId && !bindings[i].builtIn) continue;
      next.push(bindings[i]);
    }
    bindings = next;
    saveBindings();
  }

  function resetDefaults() {
    bindings = cloneList(DEFAULT_BINDINGS);
    saveBindings();
  }

  function resolveTarget(info) {
    if (!info) return null;
    var action = info.action || "";
    var name = info.keyName || "";
    var code = info.keyCode || 0;
    if (PROTECTED_ACTIONS[action]) return null;

    // Exact custom keyName match first
    if (name) {
      var cid = "custom:" + name;
      for (var c = 0; c < bindings.length; c++) {
        if (bindings[c].keyId === cid) {
          return bindings[c].target === "none" ? null : bindings[c].target;
        }
      }
    }
    // Normalized built-in action match
    for (var i = 0; i < bindings.length; i++) {
      var b = bindings[i];
      if (b.keyId === action) {
        return b.target === "none" ? null : b.target;
      }
    }
    // Fallback keyCode match for custom bindings
    if (code > 0) {
      for (var k = 0; k < bindings.length; k++) {
        if (!bindings[k].builtIn && bindings[k].keyCode === code) {
          return bindings[k].target === "none" ? null : bindings[k].target;
        }
      }
    }
    return null;
  }

  function getShortLabelForKey(keyId) {
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === keyId) {
        return getTargetInfo(bindings[i].target).shortLabel;
      }
    }
    return "Off";
  }

  Mercury.keymap = {
    PROTECTED_ACTIONS: PROTECTED_ACTIONS,
    TARGET_ACTIONS: TARGET_ACTIONS,
    getBindings: getBindings,
    getTargetInfo: getTargetInfo,
    getShortLabelForKey: getShortLabelForKey,
    setTarget: setTarget,
    addOrUpdateCustom: addOrUpdateCustom,
    removeBinding: removeBinding,
    resetDefaults: resetDefaults,
    resolveTarget: resolveTarget
  };
})();
