/* Pure Native Tizen TV Bridge — zero mock/simulate code ships inside the .tpk */
window.Mercury = window.Mercury || {};

(function () {
  var hasNative = !!(window.mercuryBridge && typeof window.mercuryBridge.postMessage === "function");

  function send(msg) {
    if (hasNative) {
      try {
        window.mercuryBridge.postMessage(JSON.stringify(msg));
      } catch (e) {}
      return;
    }
    if (Mercury.desktopMock && typeof Mercury.desktopMock.handle === "function") {
      Mercury.desktopMock.handle(msg);
    }
  }

  Mercury.bridge = {
    isNative: hasNative,
    send: send
  };

  // Load desktop-only preview mock ONLY when running over HTTP (e.g. python3 -m http.server 8080)
  if (!hasNative && window.location && (window.location.protocol === "http:" || window.location.protocol === "https:")) {
    document.write('<script src="preview/mock-bridge.js"><\/script>');
  }
})();
