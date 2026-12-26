/* Core DOM and formatting helpers (Chromium 69 / Tizen 5.5+ safe) */
window.Mercury = window.Mercury || {};

(function () {
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "className") {
          node.className = v;
        } else if (k === "text") {
          node.textContent = String(v);
        } else if (k === "html") {
          node.innerHTML = String(v);
        } else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "dataset" && typeof v === "object") {
          var dKeys = Object.keys(v);
          for (var j = 0; j < dKeys.length; j++) {
            node.dataset[dKeys[j]] = String(v[dKeys[j]]);
          }
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      for (var c = 0; c < list.length; c++) {
        var item = list[c];
        if (item === null || item === undefined || item === false) continue;
        if (typeof item === "string" || typeof item === "number") {
          node.appendChild(document.createTextNode(String(item)));
        } else {
          node.appendChild(item);
        }
      }
    }
    return node;
  }

  function clear(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(2) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  }

  function formatDuration(totalSec) {
    var s = Math.max(0, Math.floor(Number(totalSec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    var mm = (m < 10 ? "0" : "") + m;
    var ss = (sec < 10 ? "0" : "") + sec;
    if (h > 0) return h + ":" + mm + ":" + ss;
    return m + ":" + ss;
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function nowClock() {
    var d = new Date();
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function nowTimeSec() {
    var d = new Date();
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }

  function isValidIpv4(ip) {
    if (!ip || typeof ip !== "string") return false;
    var trimmed = ip.trim();
    var parts = trimmed.split(".");
    if (parts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      if (!/^\d+$/.test(parts[i])) return false;
      var num = parseInt(parts[i], 10);
      if (num < 0 || num > 255) return false;
    }
    return true;
  }

  function isRfc1918(ip) {
    if (!isValidIpv4(ip)) return false;
    var p = ip.trim().split(".").map(function (x) { return parseInt(x, 10); });
    if (p[0] === 10) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    return false;
  }

  function copyText(text, onDone) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(
        function () { if (onDone) onDone(true); },
        function () { fallbackCopy(text, onDone); }
      );
      return;
    }
    fallbackCopy(text, onDone);
  }

  function fallbackCopy(text, onDone) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (onDone) onDone(ok);
    } catch (err) {
      if (onDone) onDone(false);
    }
  }

  Mercury.dom = {
    el: el,
    clear: clear,
    formatBytes: formatBytes,
    formatDuration: formatDuration,
    nowClock: nowClock,
    nowTimeSec: nowTimeSec,
    isValidIpv4: isValidIpv4,
    isRfc1918: isRfc1918,
    copyText: copyText
  };
})();
