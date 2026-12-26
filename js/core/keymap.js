/* Persistent Remote Button Mapper Store — TV Actions Only (Empty by default) */
window.Mercury = window.Mercury || {};

(function () {
  var STORAGE_KEY = "mercury_button_map_v4";
  var PROTECTED_ACTIONS = { left: true, right: true, up: true, down: true, enter: true };

  // TV-focused actions (no Mercury tab-switching clutter)
  var TARGET_ACTIONS = [
    { id: "launch_custom", label: "Open App (Custom App ID)...", shortLabel: "Open App" },
    { id: "app:org.tizen.browser", label: "Open Web Browser", shortLabel: "Browser" },
    { id: "app:9Ur5IzDKqV.TizenYouTube", label: "Open YouTube", shortLabel: "YouTube" },
    { id: "app:org.tizen.netflix-app", label: "Open Netflix", shortLabel: "Netflix" },
    { id: "app:org.tizen.ignition", label: "Open Prime Video", shortLabel: "Prime Video" },
    { id: "app:MCmYXNxgcu.DisneyPlus", label: "Open Disney+", shortLabel: "Disney+" },
    { id: "app:com.apple.appletv", label: "Open Apple TV", shortLabel: "Apple TV" },
    { id: "app:org.tizen.tvplus", label: "Open Samsung TV Plus", shortLabel: "TV Plus" },
    { id: "app:com.samsung.tv.settings", label: "Open TV Settings", shortLabel: "TV Settings" },
    { id: "app:com.samsung.tv.source", label: "Open Source / Inputs", shortLabel: "Source" },
    { id: "app:com.samsung.tv.store", label: "Open Samsung Apps", shortLabel: "Apps Store" },
    { id: "app:com.samsung.tv.home", label: "Go to Smart Hub / Home", shortLabel: "Home" },
    { id: "open_url", label: "Open Website URL...", shortLabel: "Open URL" },
    { id: "toggle_proxy", label: "Start / Stop SDB Proxy", shortLabel: "Proxy On/Off" },
    { id: "enter_idle", label: "Dim Screen (OLED Idle)", shortLabel: "Idle Screen" },
    { id: "exit_app", label: "Close Mercury", shortLabel: "Close App" },
    { id: "none", label: "Disabled (No action)", shortLabel: "Off" }
  ];

  // Empty by default — user adds every button via Bind Any Key
  var DEFAULT_BINDINGS = [];

  function cloneList(list) {
    return JSON.parse(JSON.stringify(list));
  }

  function loadBindings() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return cloneList(DEFAULT_BINDINGS);
  }

  var bindings = loadBindings();

  function saveBindings() {
    try {
      if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
    } catch (e) {}
  }

  function getTargetInfo(targetId) {
    for (var i = 0; i < TARGET_ACTIONS.length; i++) {
      if (TARGET_ACTIONS[i].id === targetId) return TARGET_ACTIONS[i];
    }
    if (targetId && targetId.indexOf("app:") === 0) {
      var aid = targetId.slice(4);
      return { id: targetId, label: "Open " + aid, shortLabel: "Open App" };
    }
    if (targetId && targetId.indexOf("url:") === 0) {
      var u = targetId.slice(4);
      return { id: targetId, label: "Open " + u, shortLabel: "Open URL" };
    }
    return TARGET_ACTIONS[TARGET_ACTIONS.length - 1];
  }

  function getBindings() { return cloneList(bindings); }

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

  function addOrUpdateCustom(keyName, keyCode, targetId, label) {
    var normId = "custom:" + (keyName || ("code_" + keyCode));
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === normId) {
        if (targetId) bindings[i].target = targetId;
        saveBindings();
        return bindings[i];
      }
    }
    var entry = {
      keyId: normId,
      label: label || keyName || ("Key " + keyCode),
      keyCode: keyCode || 0,
      target: targetId || "none"
    };
    bindings.push(entry);
    saveBindings();
    return entry;
  }

  function removeBinding(keyId) {
    bindings = bindings.filter(function (b) { return b.keyId !== keyId; });
    saveBindings();
  }

  function clearAll() {
    bindings = [];
    saveBindings();
  }

  function resolveTarget(info) {
    if (!info) return null;
    var action = info.action || "";
    var name = info.keyName || "";
    var code = info.keyCode || 0;
    if (PROTECTED_ACTIONS[action]) return null;

    if (name) {
      var cid = "custom:" + name;
      for (var c = 0; c < bindings.length; c++) {
        if (bindings[c].keyId === cid) return bindings[c].target === "none" ? null : bindings[c].target;
      }
    }
    if (code > 0) {
      for (var k = 0; k < bindings.length; k++) {
        if (bindings[k].keyCode === code) return bindings[k].target === "none" ? null : bindings[k].target;
      }
    }
    return null;
  }

  Mercury.keymap = {
    PROTECTED_ACTIONS: PROTECTED_ACTIONS,
    TARGET_ACTIONS: TARGET_ACTIONS,
    getBindings: getBindings,
    getTargetInfo: getTargetInfo,
    setTarget: setTarget,
    addOrUpdateCustom: addOrUpdateCustom,
    removeBinding: removeBinding,
    resetDefaults: clearAll,
    resolveTarget: resolveTarget
  };
})();
