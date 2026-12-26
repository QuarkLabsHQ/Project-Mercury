/* Persistent Remote Button Mapper Store — Empty by default, TV actions only */
window.Mercury = window.Mercury || {};

(function () {
  var STORAGE_KEY = "mercury_button_map_v5";
  var PROTECTED_ACTIONS = { left: true, right: true, up: true, down: true, enter: true };

  // Full list of buttons on a standard Samsung TV remote (for Pick Button dialog)
  var SAMSUNG_REMOTE_BUTTONS = [
    { keyName: "XF86Red", keyCode: 403, label: "Red" },
    { keyName: "XF86Green", keyCode: 404, label: "Green" },
    { keyName: "XF86Yellow", keyCode: 405, label: "Yellow" },
    { keyName: "XF86Blue", keyCode: 406, label: "Blue" },
    { keyName: "XF86YouTube", keyCode: 0, label: "YouTube" },
    { keyName: "XF86Netflix", keyCode: 0, label: "Netflix" },
    { keyName: "XF86PrimeVideo", keyCode: 0, label: "Prime Video" },
    { keyName: "XF86DisneyPlus", keyCode: 0, label: "Disney+" },
    { keyName: "XF86SamsungTVPlus", keyCode: 0, label: "Samsung TV Plus" },
    { keyName: "XF86AppleTV", keyCode: 0, label: "Apple TV" },
    { keyName: "XF86Hulu", keyCode: 0, label: "Hulu" },
    { keyName: "XF86RakutenTV", keyCode: 0, label: "Rakuten TV" },
    { keyName: "XF86WWW", keyCode: 0, label: "Internet / Browser" },
    { keyName: "XF86Info", keyCode: 457, label: "Info" },
    { keyName: "XF86Guide", keyCode: 458, label: "Guide / EPG" },
    { keyName: "XF86Menu", keyCode: 10133, label: "Menu" },
    { keyName: "XF86Tools", keyCode: 10135, label: "Tools / Settings" },
    { keyName: "XF86Source", keyCode: 10072, label: "Source / Input" },
    { keyName: "XF86Home", keyCode: 10071, label: "Home / Smart Hub" },
    { keyName: "XF86Search", keyCode: 10225, label: "Search" },
    { keyName: "XF86Voice", keyCode: 10226, label: "Voice / Bixby" },
    { keyName: "XF86Ambient", keyCode: 10248, label: "Ambient Mode" },
    { keyName: "XF86Caption", keyCode: 10221, label: "Caption / Subtitle" },
    { keyName: "XF86AudioPlayPause", keyCode: 10252, label: "Play / Pause" },
    { keyName: "XF86AudioStop", keyCode: 413, label: "Stop" },
    { keyName: "XF86AudioRewind", keyCode: 412, label: "Rewind" },
    { keyName: "XF86AudioForward", keyCode: 417, label: "Fast Forward" },
    { keyName: "XF86AudioPrev", keyCode: 10232, label: "Previous Track" },
    { keyName: "XF86AudioNext", keyCode: 10233, label: "Next Track" },
    { keyName: "XF86AudioRecord", keyCode: 416, label: "Record" },
    { keyName: "XF86AudioRaiseVolume", keyCode: 447, label: "Volume Up" },
    { keyName: "XF86AudioLowerVolume", keyCode: 448, label: "Volume Down" },
    { keyName: "XF86AudioMute", keyCode: 449, label: "Mute" },
    { keyName: "XF86RaiseChannel", keyCode: 427, label: "Channel Up" },
    { keyName: "XF86LowerChannel", keyCode: 428, label: "Channel Down" },
    { keyName: "XF86ChannelList", keyCode: 10073, label: "Channel List" },
    { keyName: "XF86PreviousChannel", keyCode: 10190, label: "Previous Channel" },
    { keyName: "XF86Emanual", keyCode: 10146, label: "E-Manual" },
    { keyName: "XF86Exit", keyCode: 10182, label: "Exit" },
    { keyName: "0", keyCode: 48, label: "0" },
    { keyName: "1", keyCode: 49, label: "1" },
    { keyName: "2", keyCode: 50, label: "2" },
    { keyName: "3", keyCode: 51, label: "3" },
    { keyName: "4", keyCode: 52, label: "4" },
    { keyName: "5", keyCode: 53, label: "5" },
    { keyName: "6", keyCode: 54, label: "6" },
    { keyName: "7", keyCode: 55, label: "7" },
    { keyName: "8", keyCode: 56, label: "8" },
    { keyName: "9", keyCode: 57, label: "9" }
  ];

  // Exact TV actions requested by the user
  var TARGET_ACTIONS = [
    { id: "pick_app", label: "Open App", shortLabel: "Open App" },
    { id: "app:com.samsung.tv.settings", label: "Open TV Settings", shortLabel: "TV Settings" },
    { id: "app:com.samsung.tv.source", label: "Open Source / Inputs", shortLabel: "Source" },
    { id: "app:com.samsung.tv.home", label: "Go to Smart Hub", shortLabel: "Smart Hub" },
    { id: "open_url", label: "Open Website", shortLabel: "Website" },
    { id: "power_restart", label: "Restart TV", shortLabel: "Restart TV" },
    { id: "power_off", label: "Power Off TV", shortLabel: "Power Off" },
    { id: "none", label: "Disabled", shortLabel: "Disabled" }
  ];

  var DEFAULT_BINDINGS = [];

  function cloneList(list) { return JSON.parse(JSON.stringify(list)); }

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
    try { if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings)); } catch (e) {}
  }

  function getTargetInfo(targetId, targetLabel) {
    for (var i = 0; i < TARGET_ACTIONS.length; i++) {
      if (TARGET_ACTIONS[i].id === targetId) return TARGET_ACTIONS[i];
    }
    if (targetId && targetId.indexOf("app:") === 0) {
      var lbl = targetLabel || targetId.slice(4);
      return { id: targetId, label: "Open " + lbl, shortLabel: lbl };
    }
    if (targetId && targetId.indexOf("url:") === 0) {
      var u = targetId.slice(4);
      return { id: targetId, label: "Open " + u, shortLabel: "Website" };
    }
    return TARGET_ACTIONS[TARGET_ACTIONS.length - 1];
  }

  function getBindings() { return cloneList(bindings); }

  function setTarget(keyId, targetId, targetLabel) {
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === keyId) {
        bindings[i].target = targetId;
        bindings[i].targetLabel = targetLabel || "";
        saveBindings();
        return true;
      }
    }
    return false;
  }

  function addOrUpdateCustom(keyName, keyCode, targetId, label, targetLabel) {
    var normId = "custom:" + (keyName || ("code_" + keyCode));
    for (var i = 0; i < bindings.length; i++) {
      if (bindings[i].keyId === normId) {
        if (targetId !== undefined) bindings[i].target = targetId;
        if (targetLabel !== undefined) bindings[i].targetLabel = targetLabel;
        if (label) bindings[i].label = label;
        saveBindings();
        return bindings[i];
      }
    }
    var entry = {
      keyId: normId,
      label: label || keyName || ("Key " + keyCode),
      keyCode: keyCode || 0,
      target: targetId || "none",
      targetLabel: targetLabel || ""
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
    SAMSUNG_REMOTE_BUTTONS: SAMSUNG_REMOTE_BUTTONS,
    getBindings: getBindings,
    getTargetInfo: getTargetInfo,
    setTarget: setTarget,
    addOrUpdateCustom: addOrUpdateCustom,
    removeBinding: removeBinding,
    resetDefaults: clearAll,
    resolveTarget: resolveTarget
  };
})();
