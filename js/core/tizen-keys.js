/* Samsung Tizen TV remote key codes & full normalization (Chromium 69 safe) */
window.Mercury = window.Mercury || {};

(function () {
  var KEYS = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    RETURN: 10009, ESC: 27, BACKSPACE: 8,
    HOME: 10071, MENU: 10133, TOOLS: 10135, SOURCE: 10072, GUIDE: 458, EXIT: 10182, INFO: 457,
    SEARCH: 10225, VOICE: 10226,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAY: 415, PAUSE: 19, PLAY_PAUSE: 10252, STOP: 413, REWIND: 412, FF: 417,
    PREV: 10232, NEXT: 10233, RECORD: 416,
    VOL_UP: 447, VOL_DOWN: 448, MUTE: 449,
    CH_UP: 427, CH_DOWN: 428, CH_LIST: 10073, PREV_CH: 10190,
    CAPTION: 10221, AMBIENT: 10248, E_MANUAL: 10146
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
    var key = (e.key || "").toLowerCase();

    if (code === KEYS.LEFT) return "left";
    if (code === KEYS.RIGHT) return "right";
    if (code === KEYS.UP) return "up";
    if (code === KEYS.DOWN) return "down";
    if (code === KEYS.ENTER) return "enter";
    if (code === KEYS.RETURN || code === KEYS.ESC) return "back";
    if (code === KEYS.HOME) return "home";
    if (code === KEYS.MENU) return "menu";
    if (code === KEYS.TOOLS) return "tools";
    if (code === KEYS.SOURCE) return "source";
    if (code === KEYS.GUIDE) return "guide";
    if (code === KEYS.EXIT) return "exit";
    if (code === KEYS.INFO) return "info";
    if (code === KEYS.SEARCH) return "search";
    if (code === KEYS.VOICE) return "voice";
    if (code === KEYS.RED) return "red";
    if (code === KEYS.GREEN) return "green";
    if (code === KEYS.YELLOW) return "yellow";
    if (code === KEYS.BLUE) return "blue";
    if (code === KEYS.PLAY_PAUSE || code === KEYS.PLAY || code === KEYS.PAUSE) return "playpause";
    if (code === KEYS.STOP) return "stop";
    if (code === KEYS.REWIND) return "rewind";
    if (code === KEYS.FF) return "ff";
    if (code === KEYS.PREV) return "prev";
    if (code === KEYS.NEXT) return "next";
    if (code === KEYS.RECORD) return "record";
    if (code === KEYS.VOL_UP) return "volup";
    if (code === KEYS.VOL_DOWN) return "voldown";
    if (code === KEYS.MUTE) return "mute";
    if (code === KEYS.CH_UP) return "chup";
    if (code === KEYS.CH_DOWN) return "chdown";
    if (code === KEYS.CH_LIST) return "chlist";
    if (code === KEYS.PREV_CH) return "prevch";
    if (code === KEYS.CAPTION) return "caption";
    if (code === KEYS.AMBIENT) return "ambient";
    if (code === KEYS.E_MANUAL) return "emanual";

    if (key.indexOf("netflix") !== -1) return "netflix";
    if (key.indexOf("prime") !== -1 || key.indexOf("amazon") !== -1) return "prime";
    if (key.indexOf("youtube") !== -1) return "youtube";
    if (key.indexOf("disney") !== -1) return "disney";
    if (key.indexOf("tvplus") !== -1 || key.indexOf("samsungtv") !== -1) return "tvplus";
    if (key.indexOf("hulu") !== -1) return "hulu";
    if (key.indexOf("apple") !== -1) return "appletv";
    if (key.indexOf("rakuten") !== -1) return "rakuten";
    if (key.indexOf("shodan") !== -1) return "shodan";
    if (key.indexOf("browser") !== -1 || key.indexOf("internet") !== -1) return "browser";

    if (!isTextInput(document.activeElement) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (key === "r") return "red";
      if (key === "g") return "green";
      if (key === "y") return "yellow";
      if (key === "b") return "blue";
      if (key === "i") return "info";
      if (key.length === 1 && key >= "0" && key <= "9") return "num" + key;
    }
    if (code === KEYS.BACKSPACE && !isTextInput(document.activeElement)) return "back";
    return null;
  }

  function exitApp() {
    if (Mercury.bridge && typeof Mercury.bridge.send === "function") {
      Mercury.bridge.send({ action: "exit" });
    }
  }

  Mercury.keys = {
    CODES: KEYS,
    isTextInput: isTextInput,
    normalizeAction: normalizeAction,
    exitApp: exitApp
  };
})();
