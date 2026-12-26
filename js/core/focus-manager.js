/* Deterministic Group-Aware TV D-Pad Focus Manager
 * - Edge-to-edge band overlap scoring (no jumping right->left!)
 * - Clean Rail <-> Content handoff
 * - No mouseover hijacking on scaled buttons (requires real mousemove delta > 4px)
 * - Instant scroll (zero smooth scroll jitter on TV CPUs)
 */
window.Mercury = window.Mercury || {};

(function () {
  var current = null;
  var lastContentByTab = {};
  var lastMouseX = -1;
  var lastMouseY = -1;

  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (el.offsetParent === null) return false;
    var r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function isModalOpen() {
    var modal = document.getElementById("modal-layer");
    return !!(modal && modal.className.indexOf("hidden") === -1);
  }

  function listFocusable(root) {
    if (!root) return [];
    var nodes = root.querySelectorAll("[data-focusable]");
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) out.push(nodes[i]);
    }
    return out;
  }

  function getGroup(el) {
    if (!el) return "content";
    if (el.dataset && el.dataset.navGroup === "rail") return "rail";
    if (el.dataset && el.dataset.navGroup === "header") return "header";
    var modal = document.getElementById("modal-layer");
    if (modal && modal.contains(el)) return "modal";
    return "content";
  }

  function getActiveTabName() {
    var active = document.querySelector("#rail-nav .rail-item.active");
    return (active && active.dataset && active.dataset.tab) ? active.dataset.tab : "proxy";
  }

  function getActiveRailItem() {
    return document.querySelector("#rail-nav .rail-item.active") || document.querySelector("#rail-nav .rail-item");
  }

  function setFocus(el, keepCaret) {
    if (!el || !isVisible(el)) return false;
    if (current && current !== el) {
      current.classList.remove("is-focused");
    }
    current = el;
    current.classList.add("is-focused");

    var grp = getGroup(el);
    if (grp === "content") {
      lastContentByTab[getActiveTabName()] = el;
    }

    try {
      if (keepCaret || !Mercury.keys.isTextInput(el)) {
        el.focus({ preventScroll: true });
      }
    } catch (e) {
      try { if (keepCaret || !Mercury.keys.isTextInput(el)) el.focus(); } catch (e2) {}
    }

    var container = document.getElementById("view-container");
    if (container && container.contains(el)) {
      var cr = container.getBoundingClientRect();
      var er = el.getBoundingClientRect();
      var pad = 32;
      if (er.bottom > cr.bottom - pad) {
        container.scrollTop += (er.bottom - cr.bottom + pad);
      } else if (er.top < cr.top + pad) {
        container.scrollTop -= (cr.top + pad - er.top);
      }
    }
    return true;
  }

  function getCurrent() {
    if (current && isVisible(current)) {
      if (isModalOpen()) {
        var m = document.getElementById("modal-layer");
        return (m && m.contains(current)) ? current : null;
      }
      return current;
    }
    return null;
  }

  function clearFocus() {
    if (current) {
      current.classList.remove("is-focused");
      current = null;
    }
  }

  function focusFirstIn(rootEl) {
    var items = listFocusable(rootEl);
    if (items.length) return setFocus(items[0], false);
    return false;
  }

  function focusTabContent() {
    var tab = getActiveTabName();
    var saved = lastContentByTab[tab];
    if (saved && isVisible(saved)) return setFocus(saved, false);
    return focusFirstIn(document.getElementById("view-container"));
  }

  function findBestInDirection(cur, candidates, dir) {
    var a = cur.getBoundingClientRect();
    var ax = (a.left + a.right) / 2;
    var ay = (a.top + a.bottom) / 2;

    var bestOverlap = null;
    var bestOverlapScore = Infinity;
    var bestFallback = null;
    var bestFallbackScore = Infinity;

    for (var i = 0; i < candidates.length; i++) {
      var cand = candidates[i];
      if (cand === cur) continue;
      var b = cand.getBoundingClientRect();
      var bx = (b.left + b.right) / 2;
      var by = (b.top + b.bottom) / 2;

      var primaryDist = -1;
      var overlap = 0;
      var crossDist = 0;

      if (dir === "right") {
        // Must strictly start further right or center significantly right
        if (bx <= ax + 8 || b.left < a.left + 8) continue;
        primaryDist = Math.max(0, b.left - a.right);
        overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        crossDist = Math.abs(by - ay);
      } else if (dir === "left") {
        if (bx >= ax - 8 || b.right > a.right - 8) continue;
        primaryDist = Math.max(0, a.left - b.right);
        overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        crossDist = Math.abs(by - ay);
      } else if (dir === "down") {
        if (by <= ay + 8 || b.top < a.top + 8) continue;
        primaryDist = Math.max(0, b.top - a.bottom);
        overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        crossDist = Math.abs(bx - ax);
      } else if (dir === "up") {
        if (by >= ay - 8 || b.bottom > a.bottom - 8) continue;
        primaryDist = Math.max(0, a.top - b.bottom);
        overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        crossDist = Math.abs(bx - ax);
      }

      if (overlap > -8) {
        // Strongly prefer items sharing the exact row/column band
        var oScore = primaryDist * 1.4 + crossDist * 0.65;
        if (oScore < bestOverlapScore) {
          bestOverlapScore = oScore;
          bestOverlap = cand;
        }
      } else {
        var fScore = primaryDist + crossDist * 2.2;
        if (fScore < bestFallbackScore) {
          bestFallbackScore = fScore;
          bestFallback = cand;
        }
      }
    }

    return bestOverlap || bestFallback;
  }

  function move(dir) {
    // 1. Modal trap
    if (isModalOpen()) {
      var modal = document.getElementById("modal-layer");
      var mItems = listFocusable(modal);
      if (!mItems.length) return false;
      var curM = getCurrent();
      if (!curM) return setFocus(mItems[0], false);
      if (Mercury.keys.isTextInput(curM) && document.activeElement === curM && (dir === "left" || dir === "right")) return false;
      var nextM = findBestInDirection(curM, mItems, dir);
      return nextM ? setFocus(nextM, false) : false;
    }

    var cur = getCurrent();
    if (!cur) {
      var railActive = getActiveRailItem();
      return railActive ? setFocus(railActive, false) : focusTabContent();
    }

    if (Mercury.keys.isTextInput(cur) && document.activeElement === cur && (dir === "left" || dir === "right")) {
      return false;
    }

    var grp = getGroup(cur);

    // 2. Rail group: strict linear Up/Down, deterministic Right into content
    if (grp === "rail") {
      var railItems = listFocusable(document.getElementById("rail-nav"));
      var idx = railItems.indexOf(cur);
      if (dir === "up") {
        return idx > 0 ? setFocus(railItems[idx - 1], false) : false;
      }
      if (dir === "down") {
        return (idx >= 0 && idx < railItems.length - 1) ? setFocus(railItems[idx + 1], false) : false;
      }
      if (dir === "right") {
        if (focusTabContent()) return true;
        return focusFirstIn(document.querySelector(".stage-header-actions"));
      }
      return false; // Left on rail stays put!
    }

    // 3. Header actions group
    if (grp === "header") {
      var hItems = listFocusable(document.querySelector(".stage-header-actions"));
      if (dir === "left") {
        var hNextL = findBestInDirection(cur, hItems, "left");
        if (hNextL) return setFocus(hNextL, false);
        var ra = getActiveRailItem();
        return ra ? setFocus(ra, false) : false;
      }
      if (dir === "right") {
        var hNextR = findBestInDirection(cur, hItems, "right");
        return hNextR ? setFocus(hNextR, false) : false;
      }
      if (dir === "down") {
        return focusTabContent();
      }
      return false;
    }

    // 4. Main content group
    var contentItems = listFocusable(document.getElementById("view-container"));
    var nextC = findBestInDirection(cur, contentItems, dir);

    if (nextC) {
      return setFocus(nextC, false);
    }

    // Edge handoffs
    if (dir === "left") {
      var activeRail = getActiveRailItem();
      return activeRail ? setFocus(activeRail, false) : false;
    }
    if (dir === "up") {
      var headerBtns = listFocusable(document.querySelector(".stage-header-actions"));
      if (headerBtns.length) return setFocus(headerBtns[0], false);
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

  // Only update focus on genuine pointer movement (delta > 4px), never from button scale transforms
  document.addEventListener("mousemove", function (e) {
    if (lastMouseX >= 0 && Math.abs(e.clientX - lastMouseX) < 5 && Math.abs(e.clientY - lastMouseY) < 5) {
      return;
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    var target = e.target && e.target.closest ? e.target.closest("[data-focusable]") : null;
    if (!target || !isVisible(target)) return;
    if (isModalOpen()) {
      var m = document.getElementById("modal-layer");
      if (!m || !m.contains(target)) return;
    }
    if (target !== current) setFocus(target, false);
  });

  Mercury.focus = {
    setFocus: setFocus,
    clearFocus: clearFocus,
    getCurrent: getCurrent,
    focusFirstIn: focusFirstIn,
    focusTabContent: focusTabContent,
    move: move,
    activate: activate
  };
})();
