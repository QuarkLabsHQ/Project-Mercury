/* Desktop-only mock backend for `python3 -m http.server 8080`
 * Excluded from Tizen .tpk builds (never staged by GitHub Actions).
 */
window.Mercury = window.Mercury || {};

(function () {
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function emit(type, payload) {
    if (window.Mercury && window.Mercury.app && typeof window.Mercury.app.onNativeEvent === "function") {
      window.Mercury.app.onNativeEvent(type, payload);
    }
  }

  var nextLogId = 9;
  var nextAprId = 1;
  var timer = null;

  var st = {
    running: true,
    listenPort: 26102,
    targetHost: "127.0.0.1",
    targetPort: 26101,
    maxSessions: 8,
    mode: "whitelist",
    autoOffMinutes: 30,
    autoOffRemainingSec: 1582,
    uptimeSec: 218,
    totalAllowed: 14,
    totalBlocked: 3,
    totalBytes: 2483920,
    lastError: "",
    localIps: [
      { name: "wlan0", ip: "192.168.1.42", type: "Wireless80211" },
      { name: "eth0", ip: "192.168.1.43", type: "Ethernet" }
    ],
    devices: [
      { ip: "192.168.1.15", label: "Workstation", rule: "allow", enabled: true, addedAtUtc: "2026-12-26T14:10:00Z", lastSeenUtc: "2026-12-26T15:46:12Z" },
      { ip: "192.168.1.28", label: "MacBook Pro", rule: "allow", enabled: true, addedAtUtc: "2026-12-26T14:12:00Z", lastSeenUtc: "2026-12-26T15:44:05Z" },
      { ip: "192.168.1.64", label: "Pixel 9", rule: "allow", enabled: false, addedAtUtc: "2026-12-26T14:30:00Z", lastSeenUtc: "" },
      { ip: "192.168.1.99", label: "Guest Laptop", rule: "block", enabled: true, addedAtUtc: "2026-12-26T15:02:00Z", lastSeenUtc: "2026-12-26T15:18:40Z" }
    ],
    sessions: [
      { id: 12, ip: "192.168.1.15", label: "Workstation", port: 54122, durationSec: 184, rxBytes: 428190, txBytes: 1124080 },
      { id: 13, ip: "192.168.1.28", label: "MacBook Pro", port: 58910, durationSec: 62, rxBytes: 91240, txBytes: 348210 }
    ],
    pendingApprovals: [],
    logs: [
      { id: 1, time: "18:42:01", action: "INFO", ip: "-", detail: "Proxy standing by (Whitelist mode)." },
      { id: 2, time: "18:42:18", action: "INFO", ip: "-", detail: "Listening on 0.0.0.0:26102 -> 127.0.0.1:26101." },
      { id: 3, time: "18:43:04", action: "ALLOW", ip: "192.168.1.15", detail: "Session #12 connected." },
      { id: 4, time: "18:43:52", action: "BLOCK", ip: "192.168.1.99", detail: "Blocked by rule (Guest Laptop)." },
      { id: 5, time: "18:44:21", action: "DROP", ip: "203.0.113.17", detail: "Rejected non-LAN address." },
      { id: 6, time: "18:45:06", action: "APPROVE", ip: "192.168.1.28", detail: "Always allowed on TV." },
      { id: 7, time: "18:45:06", action: "ALLOW", ip: "192.168.1.28", detail: "Session #13 connected." },
      { id: 8, time: "18:46:11", action: "DISCONNECT", ip: "192.168.1.64", detail: "Session #11 closed (82.6 KB)." }
    ]
  };

  var mockApi = {
    running: true,
    port: 26105,
    popupOnRequest: true,
    totalRequests: 42,
    grants: [
      { token: "mocktok1", name: "Home Assistant", ip: "192.168.1.20", scopes: "read,apps,proxy,system", enabled: true, lastUsedUtc: "" }
    ],
    pending: []
  };

  var mockApps = [
    { id: "xvvl3S1TT1.TizenTubeStandalone", name: "TizenTube", installed: true },
    { id: "111299001912", name: "YouTube (Stock)", installed: true },
    { id: "11101200001", name: "Netflix", installed: true },
    { id: "3201512006785", name: "Prime Video", installed: true },
    { id: "3201901017640", name: "Disney+", installed: true },
    { id: "com.apple.appletv", name: "Apple TV", installed: true },
    { id: "org.tizen.browser", name: "Web Browser", installed: true },
    { id: "com.samsung.tv.settings", name: "TV Settings", installed: true },
    { id: "com.samsung.tv.source", name: "Source / Inputs", installed: true },
    { id: "com.samsung.tv.home", name: "Smart Hub", installed: true }
  ];

  var mockRedirects = {
    enabled: false,
    status: "Paused",
    rules: []
  };
  var nextRdrId = 1;

  var mockPorts = [
    { port: 26101, service: "sdbd", open: true, latencyMs: 1 },
    { port: 26102, service: "Mercury proxy", open: true, latencyMs: 1 },
    { port: 8001, service: "SmartView WS", open: true, latencyMs: 2 },
    { port: 8002, service: "SmartView WSS", open: true, latencyMs: 2 },
    { port: 8080, service: "Local HTTP", open: false, latencyMs: 1 },
    { port: 9080, service: "DIAL / Cast", open: true, latencyMs: 3 }
  ];

  function pushLog(action, ip, detail) {
    var entry = { id: nextLogId++, time: Mercury.dom.nowTimeSec(), action: action, ip: ip || "-", detail: detail };
    st.logs.push(entry);
    if (st.logs.length > 240) st.logs.shift();
    emit("log", entry);
  }

  function ensureTicker() {
    if (timer) return;
    timer = setInterval(function () {
      if (!st.running) return;
      st.uptimeSec += 1;
      if (st.autoOffMinutes > 0 && st.autoOffRemainingSec > 0) st.autoOffRemainingSec -= 1;
      for (var i = 0; i < st.sessions.length; i++) {
        st.sessions[i].durationSec += 1;
        var rx = Math.floor(Math.random() * 1400) + 120;
        var tx = Math.floor(Math.random() * 3200) + 240;
        st.sessions[i].rxBytes += rx;
        st.sessions[i].txBytes += tx;
        st.totalBytes += rx + tx;
      }
      emit("state", clone(st));
    }, 1000);
  }

  function handle(msg) {
    if (!msg || !msg.action) return;
    var a = msg.action;
    if (a === "getState") {
      emit("state", clone(st));
      ensureTicker();
    } else if (a === "getSystemInfo") {
      emit("systemInfo", {
        isNative: false,
        hostTarget: "Tizen 10 (net8.0-tizen)",
        tizenVersion: "10.0",
        platformName: "Tizen",
        manufacturer: "Samsung",
        model: "Smart TV",
        screenWidth: 1920,
        screenHeight: 1080,
        runtime: ".NET 8.0 · arm",
        architecture: "arm",
        managedMemory: "18.4 MB",
        storage: "3.42 GB free / 8.00 GB",
        localIps: st.localIps
      });
    } else if (a === "startProxy") {
      st.running = true;
      st.uptimeSec = 0;
      st.autoOffRemainingSec = st.autoOffMinutes * 60;
      pushLog("INFO", "-", "Listening on 0.0.0.0:" + st.listenPort + " -> " + st.targetHost + ":" + st.targetPort + ".");
      emit("state", clone(st));
    } else if (a === "stopProxy") {
      st.running = false;
      st.sessions = [];
      st.pendingApprovals = [];
      pushLog("INFO", "-", "Proxy stopped.");
      emit("state", clone(st));
    } else if (a === "killAll") {
      var n = st.sessions.length;
      for (var i = 0; i < n; i++) pushLog("DISCONNECT", st.sessions[i].ip, "Disconnected manually.");
      st.sessions = [];
      emit("toast", { message: "Disconnected " + n + " session(s).", level: "info" });
      emit("state", clone(st));
    } else if (a === "disconnectSession") {
      st.sessions = st.sessions.filter(function (s) {
        if (s.id === msg.sessionId) { pushLog("DISCONNECT", s.ip, "Session #" + s.id + " closed."); return false; }
        return true;
      });
      emit("state", clone(st));
    } else if (a === "setMode") {
      st.mode = msg.mode || "whitelist";
      pushLog("INFO", "-", "Mode switched to " + st.mode + ".");
      emit("state", clone(st));
    } else if (a === "setPort") {
      var p = parseInt(msg.port, 10);
      if (!p || p < 1024 || p > 65535 || p === st.targetPort) {
        emit("toast", { message: "Choose a port between 1024 and 65535.", level: "error" });
        return;
      }
      st.listenPort = p;
      pushLog("INFO", "-", "Listen port set to " + p + ".");
      emit("state", clone(st));
    } else if (a === "setUpstream") {
      st.targetHost = (msg.host || "127.0.0.1").trim();
      st.targetPort = parseInt(msg.port, 10) || 26101;
      pushLog("INFO", "-", "Upstream set to " + st.targetHost + ":" + st.targetPort + ".");
      emit("state", clone(st));
    } else if (a === "setMaxSessions") {
      st.maxSessions = parseInt(msg.limit, 10) || 0;
      pushLog("INFO", "-", "Max sessions set to " + (st.maxSessions === 0 ? "Unlimited" : st.maxSessions) + ".");
      emit("state", clone(st));
    } else if (a === "setAutoOff") {
      st.autoOffMinutes = parseInt(msg.minutes, 10) || 0;
      st.autoOffRemainingSec = st.autoOffMinutes * 60;
      pushLog("INFO", "-", "Auto-off set to " + (st.autoOffMinutes === 0 ? "Never" : st.autoOffMinutes + "m") + ".");
      emit("state", clone(st));
    } else if (a === "upsertDevice") {
      if (!Mercury.dom.isValidIpv4(msg.ip)) {
        emit("toast", { message: "Enter a valid IPv4 address.", level: "error" });
        return;
      }
      var found = null;
      for (var d = 0; d < st.devices.length; d++) { if (st.devices[d].ip === msg.ip) found = st.devices[d]; }
      if (found) {
        found.label = msg.label || msg.ip;
        found.rule = msg.rule === "block" ? "block" : "allow";
        found.enabled = msg.enabled !== false;
      } else {
        st.devices.push({ ip: msg.ip, label: msg.label || msg.ip, rule: msg.rule === "block" ? "block" : "allow", enabled: msg.enabled !== false, addedAtUtc: new Date().toISOString(), lastSeenUtc: "" });
      }
      emit("state", clone(st));
    } else if (a === "toggleDevice") {
      for (var t = 0; t < st.devices.length; t++) { if (st.devices[t].ip === msg.ip) st.devices[t].enabled = !!msg.enabled; }
      emit("state", clone(st));
    } else if (a === "removeDevice") {
      st.devices = st.devices.filter(function (x) { return x.ip !== msg.ip; });
      pushLog("INFO", msg.ip, "Removed device.");
      emit("state", clone(st));
    } else if (a === "resolveApproval") {
      var match = null;
      st.pendingApprovals = st.pendingApprovals.filter(function (r) { if (r.requestId === msg.requestId) { match = r; return false; } return true; });
      if (match) {
        if (msg.decision === "always_allow") {
          handle({ action: "upsertDevice", ip: match.ip, label: msg.label || "Approved device", rule: "allow", enabled: true });
          pushLog("APPROVE", match.ip, "Always allowed.");
        } else if (msg.decision === "allow_once") {
          pushLog("APPROVE", match.ip, "Allowed once.");
        } else if (msg.decision === "block") {
          handle({ action: "upsertDevice", ip: match.ip, label: msg.label || "Blocked device", rule: "block", enabled: true });
          pushLog("BLOCK", match.ip, "Blocked.");
        } else {
          pushLog("DROP", match.ip, "Dismissed.");
        }
      }
      emit("approvalResolved", { requestId: msg.requestId });
      emit("state", clone(st));
    } else if (a === "clearLogs") {
      st.logs = [];
      pushLog("INFO", "-", "Logs cleared.");
      emit("state", clone(st));
    } else if (a === "resetConfig") {
      st.running = false;
      st.listenPort = 26102;
      st.targetHost = "127.0.0.1";
      st.targetPort = 26101;
      st.maxSessions = 8;
      st.mode = "whitelist";
      st.autoOffMinutes = 30;
      st.devices = [];
      st.sessions = [];
      st.logs = [];
      pushLog("INFO", "-", "Reset to defaults.");
      emit("toast", { message: "Settings reset.", level: "info" });
      emit("state", clone(st));
    } else if (a === "probeSdb") {
      setTimeout(function () {
        emit("sdbProbe", { reachable: true, latencyMs: 2, detail: st.targetHost + ":" + st.targetPort + " accepted connection" });
      }, 200);
    } else if (a === "getInstalledApps") {
      emit("installedApps", clone(mockApps));
    } else if (a === "getApiState") {
      emit("apiState", clone(mockApi));
    } else if (a === "startApi") {
      mockApi.running = true;
      emit("apiState", clone(mockApi));
    } else if (a === "stopApi") {
      mockApi.running = false;
      emit("apiState", clone(mockApi));
    } else if (a === "setApiPopup") {
      mockApi.popupOnRequest = !!msg.enabled;
      emit("apiState", clone(mockApi));
    } else if (a === "toggleApiGrant") {
      for (var gi = 0; gi < mockApi.grants.length; gi++) {
        if (mockApi.grants[gi].token === msg.token) mockApi.grants[gi].enabled = !!msg.enabled;
      }
      emit("apiState", clone(mockApi));
    } else if (a === "revokeApiGrant") {
      mockApi.grants = mockApi.grants.filter(function (x) { return x.token !== msg.token; });
      emit("apiState", clone(mockApi));
    } else if (a === "getRedirects") {
      emit("redirects", clone(mockRedirects));
    } else if (a === "setRedirectEnabled") {
      mockRedirects.enabled = !!msg.enabled;
      mockRedirects.status = mockRedirects.enabled ? "Watching port 8001" : "Paused";
      emit("redirects", clone(mockRedirects));
    } else if (a === "upsertRedirect") {
      var exist = null;
      for (var ri = 0; ri < mockRedirects.rules.length; ri++) {
        if ((msg.id && mockRedirects.rules[ri].id === msg.id) || mockRedirects.rules[ri].sourceAppId === msg.sourceAppId) {
          exist = mockRedirects.rules[ri];
          break;
        }
      }
      if (exist) {
        exist.label = msg.label || (msg.sourceAppId + " -> " + msg.targetAppId);
        exist.sourceAppId = msg.sourceAppId;
        exist.targetAppId = msg.targetAppId;
        exist.enabled = msg.enabled !== false;
      } else {
        mockRedirects.rules.push({
          id: "rdr-" + (nextRdrId++),
          label: msg.label || (msg.sourceAppId + " -> " + msg.targetAppId),
          sourceAppId: msg.sourceAppId,
          targetAppId: msg.targetAppId,
          enabled: msg.enabled !== false,
          redirectCount: 0,
          lastTriggeredUtc: ""
        });
      }
      emit("redirects", clone(mockRedirects));
    } else if (a === "toggleRedirect") {
      for (var rt = 0; rt < mockRedirects.rules.length; rt++) {
        if (mockRedirects.rules[rt].id === msg.id) mockRedirects.rules[rt].enabled = !!msg.enabled;
      }
      emit("redirects", clone(mockRedirects));
    } else if (a === "removeRedirect") {
      mockRedirects.rules = mockRedirects.rules.filter(function (x) { return x.id !== msg.id; });
      emit("redirects", clone(mockRedirects));
    } else if (a === "clearRedirects") {
      mockRedirects.rules = [];
      emit("redirects", clone(mockRedirects));
    } else if (a === "testRedirect") {
      for (var rx = 0; rx < mockRedirects.rules.length; rx++) {
        if (mockRedirects.rules[rx].id === msg.id) {
          mockRedirects.rules[rx].redirectCount += 1;
          pushLog("ALLOW", "-", "Redirected " + mockRedirects.rules[rx].label + " -> " + mockRedirects.rules[rx].targetAppId + ".");
        }
      }
      emit("toast", { message: "Redirect test triggered", level: "ok" });
      emit("redirects", clone(mockRedirects));
    } else if (a === "runDiagnostics") {
      setTimeout(function () {
        emit("diagnostics", {
          checkedAt: Mercury.dom.nowTimeSec(),
          sdb: { reachable: true, latencyMs: 2, detail: st.targetHost + ":" + st.targetPort + " reachable" },
          dns: { ok: true, latencyMs: 19, host: "www.samsung.com", detail: "Resolved to 23.206.14.82" },
          httpPing: { ok: true, latencyMs: 31, status: 204, detail: "HTTP 204" },
          speed: { ok: true, mbps: 184.6, bytes: 1048576, durationMs: 45, detail: "1.00 MB in 45 ms" },
          ports: mockPorts
        });
      }, 300);
    }
  }

  Mercury.desktopMock = {
    handle: handle,
    simulateApproval: function (ip) {
      var req = { requestId: "apr-mock-" + (nextAprId++), ip: ip || "192.168.1.73", requestedAt: Mercury.dom.nowTimeSec(), timeoutSec: 45 };
      st.pendingApprovals.push(req);
      pushLog("INFO", req.ip, "Waiting for approval.");
      emit("approvalRequest", req);
      emit("state", clone(st));
    },
    applyQueryHooks: function () {
      var q = window.location.search || "";
      if (q.indexOf("previewApproval=1") !== -1) Mercury.desktopMock.simulateApproval("192.168.1.73");
      if (q.indexOf("previewDiag=1") !== -1) {
        emit("diagnostics", {
          checkedAt: Mercury.dom.nowTimeSec(),
          sdb: { reachable: true, latencyMs: 2, detail: "127.0.0.1:26101 reachable" },
          dns: { ok: true, latencyMs: 19, host: "www.samsung.com", detail: "Resolved to 23.206.14.82" },
          httpPing: { ok: true, latencyMs: 31, status: 204, detail: "HTTP 204" },
          speed: { ok: true, mbps: 184.6, bytes: 1048576, durationMs: 45, detail: "1.00 MB in 45 ms" },
          ports: mockPorts
        });
      }
      if (q.indexOf("previewKeys=1") !== -1 && Mercury.views && Mercury.views.remote) {
        Mercury.views.remote.recordKey({ keyName: "Right", keyCode: 39, action: "right", state: "down", source: "native-nui" });
        Mercury.views.remote.recordKey({ keyName: "XF86Back", keyCode: 10009, action: "back", state: "down", source: "native-nui" });
        Mercury.views.remote.recordKey({ keyName: "XF86Red", keyCode: 403, action: "red", state: "down", source: "native-nui" });
        Mercury.views.remote.recordKey({ keyName: "Return", keyCode: 13, action: "enter", state: "down", source: "native-nui" });
      }
      if (q.indexOf("previewMapper=1") !== -1) {
        mockRedirects.enabled = true;
        mockRedirects.status = "Watching port 8001";
        mockRedirects.rules = [
          { id: "rdr-1", label: "YouTube -> TizenTube", sourceAppId: "111299001912", targetAppId: "xvvl3S1TT1.TizenTubeStandalone", enabled: true, redirectCount: 14, lastTriggeredUtc: "" },
          { id: "rdr-2", label: "Netflix -> Web Browser", sourceAppId: "11101200001", targetAppId: "org.tizen.browser", enabled: true, redirectCount: 3, lastTriggeredUtc: "" },
          { id: "rdr-3", label: "Prime Video -> TV Settings", sourceAppId: "3201512006785", targetAppId: "com.samsung.tv.settings", enabled: false, redirectCount: 0, lastTriggeredUtc: "" }
        ];
        emit("redirects", clone(mockRedirects));
        if (Mercury.keymap) {
          Mercury.keymap.resetDefaults();
          Mercury.keymap.addOrUpdateCustom("XF86Info", 457, "url:https://github.com", "Info");
        }
        if (Mercury.app && typeof Mercury.app.setTab === "function") Mercury.app.setTab("mapper");
      }
    }
  };
})();
