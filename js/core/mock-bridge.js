/* Unified Native TV / Desktop Python-Preview Bridge (Chromium 69 safe)
 * On real Samsung Tizen TV (window.mercuryBridge present or file:// protocol),
 * zero mock/demo data is ever activated.
 */
window.Mercury = window.Mercury || {};

(function () {
  var hasNative = !!(window.mercuryBridge && typeof window.mercuryBridge.postMessage === "function");
  var isDesktopPreview = !hasNative && window.location && (window.location.protocol === "http:" || window.location.protocol === "https:");

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function send(msg) {
    if (hasNative) {
      try {
        window.mercuryBridge.postMessage(JSON.stringify(msg));
      } catch (e) {}
      return;
    }
    if (isDesktopPreview) {
      mockHandle(msg);
    }
  }

  // ---- Desktop-only mock backend for `python3 -m http.server 8080` ----
  var mockTimer = null;
  var mockNextLogId = 9;
  var mockNextAprId = 1;
  var mockState = null;

  function ensureMockState() {
    if (mockState) return mockState;
    mockState = {
      running: true,
      listenPort: 26102,
      targetHost: "127.0.0.1",
      targetPort: 26101,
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
        { ip: "192.168.1.15", label: "Workstation PC", rule: "allow", enabled: true, addedAtUtc: "2026-12-26T14:10:00Z", lastSeenUtc: "2026-12-26T15:46:12Z" },
        { ip: "192.168.1.28", label: "MacBook Pro", rule: "allow", enabled: true, addedAtUtc: "2026-12-26T14:12:00Z", lastSeenUtc: "2026-12-26T15:44:05Z" },
        { ip: "192.168.1.64", label: "Pixel 9 (Termux)", rule: "allow", enabled: false, addedAtUtc: "2026-12-26T14:30:00Z", lastSeenUtc: "" },
        { ip: "192.168.1.99", label: "Guest Laptop", rule: "block", enabled: true, addedAtUtc: "2026-12-26T15:02:00Z", lastSeenUtc: "2026-12-26T15:18:40Z" }
      ],
      sessions: [
        { id: 12, ip: "192.168.1.15", label: "Workstation PC", port: 54122, durationSec: 184, rxBytes: 428190, txBytes: 1124080 },
        { id: 13, ip: "192.168.1.28", label: "MacBook Pro", port: 58910, durationSec: 62, rxBytes: 91240, txBytes: 348210 }
      ],
      pendingApprovals: [],
      logs: [
        { id: 1, time: "18:42:01", action: "INFO", ip: "-", detail: "Mercury proxy initialized in safe standby (OFF, Whitelist mode)." },
        { id: 2, time: "18:42:18", action: "INFO", ip: "-", detail: "Proxy started on 0.0.0.0:26102 -> 127.0.0.1:26101 (whitelist)." },
        { id: 3, time: "18:43:04", action: "ALLOW", ip: "192.168.1.15", detail: "Session #12 connected (:54122 -> 127.0.0.1:26101)." },
        { id: 4, time: "18:43:52", action: "BLOCK", ip: "192.168.1.99", detail: "Explicitly blocked (Guest Laptop)." },
        { id: 5, time: "18:44:21", action: "DROP", ip: "203.0.113.17", detail: "Rejected non-LAN address." },
        { id: 6, time: "18:45:06", action: "APPROVE", ip: "192.168.1.28", detail: "Always allowed by TV user." },
        { id: 7, time: "18:45:06", action: "ALLOW", ip: "192.168.1.28", detail: "Session #13 connected (:58910 -> 127.0.0.1:26101)." },
        { id: 8, time: "18:46:11", action: "DISCONNECT", ip: "192.168.1.64", detail: "Session #11 closed (RX 18.4 KB, TX 64.2 KB)." }
      ]
    };
    return mockState;
  }

  function emit(type, payload) {
    if (window.Mercury && window.Mercury.app && typeof window.Mercury.app.onNativeEvent === "function") {
      window.Mercury.app.onNativeEvent(type, payload);
    }
  }

  function mockLog(action, ip, detail) {
    var st = ensureMockState();
    var entry = {
      id: mockNextLogId++,
      time: Mercury.dom.nowTimeSec(),
      action: action,
      ip: ip || "-",
      detail: detail
    };
    st.logs.push(entry);
    if (st.logs.length > 200) st.logs.shift();
    emit("log", entry);
  }

  function startMockTicker() {
    if (mockTimer) return;
    mockTimer = setInterval(function () {
      var st = ensureMockState();
      if (!st.running) return;
      st.uptimeSec += 1;
      if (st.autoOffMinutes > 0 && st.autoOffRemainingSec > 0) {
        st.autoOffRemainingSec -= 1;
      }
      var added = 0;
      for (var i = 0; i < st.sessions.length; i++) {
        st.sessions[i].durationSec += 1;
        var rxInc = Math.floor(Math.random() * 1400) + 120;
        var txInc = Math.floor(Math.random() * 3200) + 240;
        st.sessions[i].rxBytes += rxInc;
        st.sessions[i].txBytes += txInc;
        added += rxInc + txInc;
      }
      st.totalBytes += added;
      emit("state", clone(st));
    }, 1000);
  }

  function mockSystemInfo() {
    var st = ensureMockState();
    return {
      isNative: false,
      hostTarget: "Desktop Preview (HTTP)",
      tizenVersion: "10.0 · UA65U8000FUXTW",
      platformName: "Tizen",
      manufacturer: "Samsung",
      model: "UA65U8000FUXTW",
      screenWidth: window.screen ? window.screen.width : 1920,
      screenHeight: window.screen ? window.screen.height : 1080,
      runtime: ".NET 8.0 · arm",
      architecture: "arm",
      managedMemory: "18.4 MB",
      storage: "3.42 GB free / 8.00 GB",
      localIps: st.localIps
    };
  }

  function mockHandle(msg) {
    if (!msg || !msg.action) return;
    var st = ensureMockState();
    var a = msg.action;
    if (a === "getState") {
      emit("state", clone(st));
      startMockTicker();
    } else if (a === "getSystemInfo") {
      emit("systemInfo", mockSystemInfo());
    } else if (a === "startProxy") {
      st.running = true;
      st.uptimeSec = 0;
      st.autoOffRemainingSec = st.autoOffMinutes * 60;
      mockLog("INFO", "-", "Proxy started on 0.0.0.0:" + st.listenPort + " -> 127.0.0.1:26101 (" + st.mode + ").");
      emit("state", clone(st));
    } else if (a === "stopProxy") {
      st.running = false;
      st.sessions = [];
      st.pendingApprovals = [];
      mockLog("INFO", "-", "Proxy stopped manually.");
      emit("state", clone(st));
    } else if (a === "killAll") {
      var n = st.sessions.length;
      for (var i = 0; i < n; i++) {
        mockLog("DISCONNECT", st.sessions[i].ip, "Session #" + st.sessions[i].id + " terminated manually.");
      }
      st.sessions = [];
      emit("toast", { message: "Disconnected " + n + " active session(s).", level: "info" });
      emit("state", clone(st));
    } else if (a === "disconnectSession") {
      st.sessions = st.sessions.filter(function (s) {
        if (s.id === msg.sessionId) {
          mockLog("DISCONNECT", s.ip, "Session #" + s.id + " disconnected.");
          return false;
        }
        return true;
      });
      emit("state", clone(st));
    } else if (a === "setMode") {
      st.mode = msg.mode || "whitelist";
      mockLog("INFO", "-", "Access mode switched to " + st.mode + ".");
      emit("state", clone(st));
    } else if (a === "setPort") {
      var p = parseInt(msg.port, 10);
      if (!p || p < 1024 || p > 65535 || p === 26101) {
        emit("toast", { message: "Port must be 1024-65535 and cannot be 26101.", level: "error" });
        return;
      }
      st.listenPort = p;
      mockLog("INFO", "-", "Listen port set to " + p + ".");
      emit("state", clone(st));
    } else if (a === "setAutoOff") {
      st.autoOffMinutes = parseInt(msg.minutes, 10) || 0;
      st.autoOffRemainingSec = st.autoOffMinutes * 60;
      mockLog("INFO", "-", "Auto-off timer set to " + (st.autoOffMinutes === 0 ? "Never" : st.autoOffMinutes + "m") + ".");
      emit("state", clone(st));
    } else if (a === "upsertDevice") {
      if (!Mercury.dom.isValidIpv4(msg.ip)) {
        emit("toast", { message: "Enter a valid IPv4 address.", level: "error" });
        return;
      }
      var found = null;
      for (var d = 0; d < st.devices.length; d++) {
        if (st.devices[d].ip === msg.ip) found = st.devices[d];
      }
      if (found) {
        found.label = msg.label || msg.ip;
        found.rule = msg.rule === "block" ? "block" : "allow";
        found.enabled = msg.enabled !== false;
      } else {
        st.devices.push({
          ip: msg.ip,
          label: msg.label || msg.ip,
          rule: msg.rule === "block" ? "block" : "allow",
          enabled: msg.enabled !== false,
          addedAtUtc: new Date().toISOString(),
          lastSeenUtc: ""
        });
      }
      emit("state", clone(st));
    } else if (a === "toggleDevice") {
      for (var t = 0; t < st.devices.length; t++) {
        if (st.devices[t].ip === msg.ip) st.devices[t].enabled = !!msg.enabled;
      }
      emit("state", clone(st));
    } else if (a === "removeDevice") {
      st.devices = st.devices.filter(function (x) { return x.ip !== msg.ip; });
      mockLog("INFO", msg.ip, "Removed from device list.");
      emit("state", clone(st));
    } else if (a === "resolveApproval") {
      var match = null;
      st.pendingApprovals = st.pendingApprovals.filter(function (r) {
        if (r.requestId === msg.requestId) { match = r; return false; }
        return true;
      });
      if (match) {
        if (msg.decision === "always_allow") {
          mockHandle({ action: "upsertDevice", ip: match.ip, label: msg.label || "Approved device", rule: "allow", enabled: true });
          mockLog("APPROVE", match.ip, "Always allowed by TV user.");
          st.totalAllowed += 1;
        } else if (msg.decision === "allow_once") {
          mockLog("APPROVE", match.ip, "Allowed once by TV user.");
          st.totalAllowed += 1;
        } else if (msg.decision === "block") {
          mockHandle({ action: "upsertDevice", ip: match.ip, label: msg.label || "Blocked device", rule: "block", enabled: true });
          mockLog("BLOCK", match.ip, "Blocked permanently by TV user.");
          st.totalBlocked += 1;
        } else {
          mockLog("DROP", match.ip, "Approval dismissed or timed out.");
          st.totalBlocked += 1;
        }
      }
      emit("approvalResolved", { requestId: msg.requestId });
      emit("state", clone(st));
    } else if (a === "clearLogs") {
      st.logs = [];
      mockLog("INFO", "-", "Connection log cleared.");
      emit("state", clone(st));
    } else if (a === "resetConfig") {
      st.running = false;
      st.listenPort = 26102;
      st.mode = "whitelist";
      st.autoOffMinutes = 30;
      st.autoOffRemainingSec = 0;
      st.devices = [];
      st.sessions = [];
      st.logs = [];
      mockLog("INFO", "-", "Reset to safe defaults (OFF, Whitelist, port 26102).");
      emit("toast", { message: "Reset to safe defaults.", level: "info" });
      emit("state", clone(st));
    } else if (a === "probeSdb") {
      setTimeout(function () {
        emit("sdbProbe", {
          reachable: true,
          latencyMs: 2,
          detail: "sdbd accepted TCP handshake on 127.0.0.1:26101"
        });
      }, 220);
    } else if (a === "runDiagnostics") {
      setTimeout(function () {
        emit("diagnostics", {
          checkedAt: Mercury.dom.nowTimeSec(),
          sdb: { reachable: true, latencyMs: 2, detail: "sdbd accepted TCP handshake on 127.0.0.1:26101" },
          dns: { ok: true, latencyMs: 19, host: "www.samsung.com", detail: "Resolved to 23.206.14.82" },
          httpPing: { ok: true, latencyMs: 31, status: 204, detail: "HTTP 204" },
          speed: { ok: true, mbps: 184.6, bytes: 1048576, durationMs: 45, detail: "1.00 MB in 45 ms" }
        });
      }, 360);
    }
  }

  Mercury.bridge = {
    isNative: hasNative,
    isMock: isDesktopPreview,
    send: send
  };

  // Desktop-only helpers (never registered on real Samsung TV)
  if (isDesktopPreview) {
    Mercury.desktopPreview = {
      simulateApproval: function (ip) {
        var st = ensureMockState();
        var req = {
          requestId: "apr-mock-" + (mockNextAprId++),
          ip: ip || "192.168.1.73",
          requestedAt: Mercury.dom.nowTimeSec(),
          timeoutSec: 45
        };
        st.pendingApprovals.push(req);
        mockLog("INFO", req.ip, "Unknown LAN IP waiting for on-TV approval (" + req.requestId + ").");
        emit("approvalRequest", req);
        emit("state", clone(st));
      },
      applyQueryHooks: function () {
        var q = window.location.search || "";
        if (q.indexOf("previewApproval=1") !== -1) {
          Mercury.desktopPreview.simulateApproval("192.168.1.73");
        }
        if (q.indexOf("previewDiag=1") !== -1) {
          emit("diagnostics", {
            checkedAt: Mercury.dom.nowTimeSec(),
            sdb: { reachable: true, latencyMs: 2, detail: "sdbd accepted TCP handshake on 127.0.0.1:26101" },
            dns: { ok: true, latencyMs: 19, host: "www.samsung.com", detail: "Resolved to 23.206.14.82" },
            httpPing: { ok: true, latencyMs: 31, status: 204, detail: "HTTP 204" },
            speed: { ok: true, mbps: 184.6, bytes: 1048576, durationMs: 45, detail: "1.00 MB in 45 ms" }
          });
        }
        if (q.indexOf("previewKeys=1") !== -1 && Mercury.views && Mercury.views.remote) {
          Mercury.views.remote.recordKey({ keyName: "Right", keyCode: 39, action: "right", state: "down", source: "native-nui" });
          Mercury.views.remote.recordKey({ keyName: "XF86Back", keyCode: 10009, action: "back", state: "down", source: "native-nui" });
          Mercury.views.remote.recordKey({ keyName: "XF86Red", keyCode: 403, action: "red", state: "down", source: "native-nui" });
          Mercury.views.remote.recordKey({ keyName: "Return", keyCode: 13, action: "enter", state: "down", source: "native-nui" });
        }
      }
    };
  }
})();
