/* Samsung Tizen TV remote key codes & normalization (Chromium 69 safe) */
window.Mercury = window.Mercury || {};

(function () {
  var KEYS = {
    LEFT: 37,
    UP: 38,
    RIGHT: 39,
    DOWN: 40,
    ENTER: 13,
    RETURN: 10009,
    ESC: 27,
    BACKSPACE: 8,
    PLAY: 415,
    PAUSE: 19,
    PLAY_PAUSE: 10252,
    STOP: 413,
    REWIND: 412,
    FF: 417,
    RED: 403,
    GREEN: 404,
    YELLOW: 405,
    BLUE: 406,
    INFO: 457
  };

  function isTextInput(el) {
    if (!el) return false;
    var tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      var t = (el.type || "text").toLowerCase();
      return t !== "button" && t !== "checkbox" && t !== "radio" && t !== "submit";
    }
    return false;
  }

  function normalizeAction(e) {
    var code = e.keyCode || e.which || 0;
    if (code === KEYS.LEFT) return "left";
    if (code === KEYS.RIGHT) return "right";
    if (code === KEYS.UP) return "up";
    if (code === KEYS.DOWN) return "down";
    if (code === KEYS.ENTER) return "enter";
    if (code === KEYS.RETURN || code === KEYS.ESC) return "back";
    if (code === KEYS.PLAY_PAUSE || code === KEYS.PLAY || code === KEYS.PAUSE) return "playpause";
    if (code === KEYS.REWIND) return "rewind";
    if (code === KEYS.FF) return "ff";
    if (code === KEYS.STOP) return "stop";
    if (code === KEYS.RED) return "red";
    if (code === KEYS.GREEN) return "green";
    if (code === KEYS.YELLOW) return "yellow";
    if (code === KEYS.BLUE) return "blue";
    if (code === KEYS.INFO) return "info";
    if (!isTextInput(document.activeElement) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var k = (e.key || "").toLowerCase();
      if (k === "r") return "red";
      if (k === "g") return "green";
      if (k === "y") return "yellow";
      if (k === "b") return "blue";
      if (k === "i") return "info";
    }
    if (code === KEYS.BACKSPACE && !isTextInput(document.activeElement)) {
      return "back";
    }
    return null;
  }

  function exitApp() {
    if (Mercury.bridge && typeof Mercury.bridge.send === "function") {
      Mercury.bridge.send({ action: "exit" });
    }
    if (!Mercury.bridge || Mercury.bridge.isMock) {
      Mercury.toast.show("On Samsung TV, this closes Mercury cleanly.", "info");
    }
  }

  Mercury.keys = {
    CODES: KEYS,
    isTextInput: isTextInput,
    normalizeAction: normalizeAction,
    exitApp: exitApp
  };
})();
