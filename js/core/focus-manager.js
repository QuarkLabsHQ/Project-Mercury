/* Spatial 2D D-pad Focus Engine (Zero smooth-scroll for TV performance) */
window.Mercury = window.Mercury || {};

(function () {
  var current = null;

  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (el.offsetParent === null) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getScopeRoot() {
    var modal = document.getElementById("modal-layer");
    if (modal && modal.className.indexOf("hidden") === -1) {
      return modal;
    }
    return document.getElementById("app") || document.body;
  }

  function getCandidates() {
    var root = getScopeRoot();
    var nodes = root.querySelectorAll("[data-focusable]");
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) out.push(nodes[i]);
    }
    return out;
  }

  function setFocus(el, keepInputCaret) {
    if (!el || !isVisible(el)) return false;
    if (current && current !== el) {
      current.classList.remove("is-focused");
    }
    current = el;
    current.classList.add("is-focused");
    try {
      if (keepInputCaret || !Mercury.keys.isTextInput(el)) {
        el.focus();
      }
    } catch (e) {}

    // Instant scroll adjustment for TV frame pacing
    var container = document.getElementById("view-container");
    if (container && container.contains(el)) {
      var cRect = container.getBoundingClientRect();
      var eRect = el.getBoundingClientRect();
      var pad = 28;
      if (eRect.bottom > cRect.bottom - pad) {
        container.scrollTop += (eRect.bottom - cRect.bottom + pad);
      } else if (eRect.top < cRect.top + pad) {
        container.scrollTop -= (cRect.top + pad - eRect.top);
      }
    }
    return true;
  }

  function clearFocus() {
    if (current) {
      current.classList.remove("is-focused");
      current = null;
    }
  }

  function getCurrent() {
    if (current && isVisible(current) && getScopeRoot().contains(current)) {
      return current;
    }
    return null;
  }

  function focusFirstIn(rootEl) {
    var root = rootEl || getScopeRoot();
    var nodes = root.querySelectorAll("[data-focusable]");
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) {
        return setFocus(nodes[i], false);
      }
    }
    return false;
  }

  function move(dir) {
    var candidates = getCandidates();
    if (!candidates.length) return false;

    var cur = getCurrent();
    if (!cur) {
      return setFocus(candidates[0], false);
    }

    // If inside text input and pressing left/right, let cursor move inside input.
    if (Mercury.keys.isTextInput(cur) && document.activeElement === cur && (dir === "left" || dir === "right")) {
      return false;
    }

    var curRect = cur.getBoundingClientRect();
    var cx = curRect.left + curRect.width / 2;
    var cy = curRect.top + curRect.height / 2;

    var best = null;
    var bestScore = Infinity;

    for (var i = 0; i < candidates.length; i++) {
      var cand = candidates[i];
      if (cand === cur) continue;
      var r = cand.getBoundingClientRect();
      var tx = r.left + r.width / 2;
      var ty = r.top + r.height / 2;
      var dx = tx - cx;
      var dy = ty - cy;

      if (dir === "left" && dx >= -4) continue;
      if (dir === "right" && dx <= 4) continue;
      if (dir === "up" && dy >= -4) continue;
      if (dir === "down" && dy <= 4) continue;

      var primary = (dir === "left" || dir === "right") ? Math.abs(dx) : Math.abs(dy);
      var cross = (dir === "left" || dir === "right") ? Math.abs(dy) : Math.abs(dx);

      // Prefer aligned items in the same lane
      var score = primary + cross * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (best) {
      return setFocus(best, false);
    }
    return false;
  }

  function activate() {
    var cur = getCurrent();
    if (!cur) return false;
    if (Mercury.keys.isTextInput(cur)) {
      try { cur.focus(); } catch (e) {}
      return true;
    }
    try { cur.click(); } catch (e) {}
    return true;
  }

  // Keep hover/click focus visually synchronized without blue rings
  document.addEventListener("mouseover", function (e) {
    var target = e.target && e.target.closest ? e.target.closest("[data-focusable]") : null;
    if (target && isVisible(target) && getScopeRoot().contains(target)) {
      setFocus(target, false);
    }
  });

  Mercury.focus = {
    setFocus: setFocus,
    clearFocus: clearFocus,
    getCurrent: getCurrent,
    focusFirstIn: focusFirstIn,
    move: move,
    activate: activate
  };
})();
