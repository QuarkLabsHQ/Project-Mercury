/* Material 3 Snackbar / Toast Notifications */
window.Mercury = window.Mercury || {};

(function () {
  var MAX_TOASTS = 3;

  function show(message, level, durationMs) {
    var layer = document.getElementById("toast-layer");
    if (!layer || !message) return;

    while (layer.children.length >= MAX_TOASTS) {
      layer.removeChild(layer.firstChild);
    }

    var cls = "toast";
    if (level === "error") cls += " error";
    else if (level === "warning") cls += " warning";
    else if (level === "ok") cls += " ok";

    var node = document.createElement("div");
    node.className = cls;
    node.textContent = String(message);
    layer.appendChild(node);

    var ms = typeof durationMs === "number" ? durationMs : 2800;
    setTimeout(function () {
      node.className = cls + " leaving";
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 180);
    }, ms);
  }

  Mercury.toast = { show: show };
})();
