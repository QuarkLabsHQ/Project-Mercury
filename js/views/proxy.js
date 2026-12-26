/* Proxy Home View — Clean Anodized-Titanium 10-Foot UI */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var MODE_DESC = {
    whitelist: "Only approved devices can connect. Unknown devices ask on screen.",
    passthrough: "Any device on your local Wi-Fi or Ethernet can connect.",
    blacklist: "Local devices can connect unless blocked in Devices."
  };

  function primaryIp(state) {
    return (state && state.localIps && state.localIps.length) ? state.localIps[0].ip : "—";
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var running = !!st.running;
    var port = st.listenPort || 26102;
    var upHost = st.targetHost || "127.0.0.1";
    var upPort = st.targetPort || 26101;
    var mode = st.mode || "whitelist";
    var ip = primaryIp(st);
    var addr = (ip === "—" ? "<TV_IP>" : ip) + ":" + port;
    var sdbCmd = "sdb connect " + addr;
    var sessions = st.sessions || [];

    var root = el("div", { className: "stack" });

    // Hero Strip — clean, commanding, single primary CTA
    root.appendChild(el("section", { className: "hero-strip" + (running ? " is-on" : "") }, [
      el("div", { className: "hero-state-block" }, [
        el("div", { className: "hero-status-line" }, [
          el("span", { className: "status-dot" + (running ? " on" : "") }),
          el("span", { text: running ? "Listening" : "Stopped" })
        ]),
        el("div", { className: "hero-address", text: addr }),
        el("div", {
          className: "hero-meta",
          text: "Forwarding to " + upHost + ":" + upPort + " · " + mode.charAt(0).toUpperCase() + mode.slice(1) + " mode"
        })
      ]),
      el("div", { className: "hero-actions" }, [
        el("button", {
          type: "button",
          className: running ? "m3-btn m3-btn-ghost" : "m3-btn m3-btn-primary",
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: running ? "stopProxy" : "startProxy" }); }
        }, [
          el("i", { className: running ? "fa-solid fa-stop" : "fa-solid fa-play" }),
          running ? "Stop Proxy" : "Start Proxy"
        ]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-danger",
          "data-focusable": true,
          onClick: function () {
            Mercury.bridge.send({ action: "killAll" });
            if (running) Mercury.bridge.send({ action: "stopProxy" });
          }
        }, [el("i", { className: "fa-solid fa-ban" }), "Kill All"])
      ])
    ]));

    // Clean typographic metrics bar (hairline column dividers, zero nested boxes)
    var autoOffStr = "Off";
    if (st.autoOffMinutes > 0) {
      autoOffStr = (running && st.autoOffRemainingSec > 0)
        ? Mercury.dom.formatDuration(st.autoOffRemainingSec)
        : st.autoOffMinutes + "m";
    }
    root.appendChild(el("section", { className: "metrics-bar" }, [
      el("div", { className: "metric-col" }, [
        el("span", { className: "metric-label", text: "Active" }),
        el("span", { className: "metric-value", id: "kpi-sessions", text: String(sessions.length) })
      ]),
      el("div", { className: "metric-col" }, [
        el("span", { className: "metric-label", text: "Allowed / Blocked" }),
        el("span", { className: "metric-value", id: "kpi-counts", text: (st.totalAllowed || 0) + " / " + (st.totalBlocked || 0) })
      ]),
      el("div", { className: "metric-col" }, [
        el("span", { className: "metric-label", text: "Relayed" }),
        el("span", { className: "metric-value", id: "kpi-bytes", text: Mercury.dom.formatBytes(st.totalBytes || 0) })
      ]),
      el("div", { className: "metric-col" }, [
        el("span", { className: "metric-label", text: "Auto-Off" }),
        el("span", { className: "metric-value", id: "kpi-autooff", text: autoOffStr })
      ])
    ]));

    // Two-column Controls + Connect Addresses
    var portInput = el("input", {
      type: "number",
      className: "m3-input port-box",
      value: String(port),
      min: "1024",
      max: "65535",
      "data-focusable": true,
      "aria-label": "Listen port"
    });

    var leftPanel = el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("h3", { className: "panel-title", text: "Access Control" }),
        el("span", { className: "tag muted", text: "LAN Only" })
      ]),
      el("div", { className: "seg-track", role: "group", "aria-label": "Access mode" }, [
        el("button", {
          type: "button",
          className: "seg-btn" + (mode === "whitelist" ? " active" : ""),
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "whitelist" }); }
        }, "Whitelist"),
        el("button", {
          type: "button",
          className: "seg-btn" + (mode === "passthrough" ? " active" : ""),
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "passthrough" }); }
        }, "Passthrough"),
        el("button", {
          type: "button",
          className: "seg-btn" + (mode === "blacklist" ? " active" : ""),
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "blacklist" }); }
        }, "Blacklist")
      ]),
      el("p", { className: "panel-sub", text: MODE_DESC[mode] || MODE_DESC.whitelist }),
      el("div", { className: "inline-ctrl" }, [
        el("span", { className: "kv-k", text: "Port" }),
        portInput,
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-sm",
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "setPort", port: parseInt(portInput.value, 10) }); }
        }, "Apply"),
        el("div", { className: "seg-track" }, [15, 30, 60, 0].map(function (mins) {
          var lbl = mins === 0 ? "Never" : (mins === 60 ? "1h" : mins + "m");
          return el("button", {
            type: "button",
            className: "seg-btn" + (st.autoOffMinutes === mins ? " active" : ""),
            style: "padding:0.35rem 0.85rem;min-height:2.35rem;font-size:0.95rem;",
            "data-focusable": true,
            onClick: function () { Mercury.bridge.send({ action: "setAutoOff", minutes: mins }); }
          }, lbl);
        }))
      ])
    ]);

    var probeTag = ctx.sdbProbe
      ? el("span", { className: "tag " + (ctx.sdbProbe.reachable ? "ok" : "err"), text: ctx.sdbProbe.reachable ? "Online · " + ctx.sdbProbe.latencyMs + "ms" : "Offline" })
      : el("span", { className: "tag muted", text: "Not checked" });

    var rightPanel = el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("h3", { className: "panel-title", text: "Connect From a Device" }),
        probeTag
      ]),
      el("div", {}, [
        el("div", { className: "cmd-row" }, [
          el("div", { style: "min-width:0;" }, [
            el("div", { className: "cmd-label", text: "Address for TV installer & dev tools" }),
            el("div", { className: "cmd-text", text: addr })
          ]),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-sm",
            "data-focusable": true,
            onClick: function () { Mercury.dom.copyText(addr, function (ok) { Mercury.toast.show(ok ? "Copied " + addr : addr, ok ? "ok" : "info"); }); }
          }, "Copy")
        ]),
        el("div", { className: "cmd-row" }, [
          el("div", { style: "min-width:0;" }, [
            el("div", { className: "cmd-label", text: "Terminal command" }),
            el("div", { className: "cmd-text", text: sdbCmd })
          ]),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-sm",
            "data-focusable": true,
            onClick: function () { Mercury.dom.copyText(sdbCmd, function (ok) { Mercury.toast.show(ok ? "Copied command" : sdbCmd, ok ? "ok" : "info"); }); }
          }, "Copy")
        ])
      ]),
      el("div", { className: "inline-ctrl" }, [
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-ghost m3-btn-sm",
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "probeSdb" }); }
        }, [el("i", { className: "fa-solid fa-plug-circle-check" }), "Test Local TV"])
      ])
    ]);

    root.appendChild(el("div", { className: "two-col" }, [leftPanel, rightPanel]));

    // Active Sessions
    var sessList = el("div", { className: "row-list", id: "sessions-list" });
    if (!sessions.length) {
      sessList.appendChild(el("div", {
        className: "empty-line",
        text: running ? "Waiting for connections on port " + port + "." : "Start the proxy to accept connections."
      }));
    } else {
      for (var i = 0; i < sessions.length; i++) {
        (function (s) {
          sessList.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("span", { className: "list-row-title tabular", text: (s.label ? s.label + " · " : "") + s.ip }),
              el("span", {
                className: "list-row-sub",
                text: "Port " + s.port + " · " + Mercury.dom.formatDuration(s.durationSec) + " · " + Mercury.dom.formatBytes((s.rxBytes || 0) + (s.txBytes || 0))
              })
            ]),
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-danger m3-btn-sm",
              "data-focusable": true,
              onClick: function () { Mercury.bridge.send({ action: "disconnectSession", sessionId: s.id }); }
            }, "Disconnect")
          ]));
        })(sessions[i]);
      }
    }

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("h3", { className: "panel-title", text: "Active Sessions" }),
        el("span", { className: "tag " + (sessions.length ? "ok" : "muted"), text: sessions.length + " Connected" })
      ]),
      sessList
    ]));

    if (st.lastError) {
      root.appendChild(el("section", { className: "panel", style: "border-color: rgba(242,107,107,0.45);" }, [
        el("span", { style: "color:var(--err);font-size:1.05rem;font-weight:600;", text: st.lastError })
      ]));
    }

    container.appendChild(root);
  }

  function updateLive(ctx) {
    var st = ctx.state || {};
    var sessions = st.sessions || [];
    var kS = document.getElementById("kpi-sessions");
    var kC = document.getElementById("kpi-counts");
    var kB = document.getElementById("kpi-bytes");
    var kA = document.getElementById("kpi-autooff");
    if (kS) kS.textContent = String(sessions.length);
    if (kC) kC.textContent = (st.totalAllowed || 0) + " / " + (st.totalBlocked || 0);
    if (kB) kB.textContent = Mercury.dom.formatBytes(st.totalBytes || 0);
    if (kA) {
      kA.textContent = st.autoOffMinutes > 0
        ? (st.running && st.autoOffRemainingSec > 0 ? Mercury.dom.formatDuration(st.autoOffRemainingSec) : st.autoOffMinutes + "m")
        : "Off";
    }
    var rows = document.querySelectorAll("#sessions-list .list-row-sub");
    if (rows.length === sessions.length) {
      for (var i = 0; i < sessions.length; i++) {
        var s = sessions[i];
        rows[i].textContent = "Port " + s.port + " · " + Mercury.dom.formatDuration(s.durationSec) + " · " + Mercury.dom.formatBytes((s.rxBytes || 0) + (s.txBytes || 0));
      }
      return true;
    }
    return false;
  }

  Mercury.views.proxy = {
    title: "Proxy",
    subtitle: "Share TV Developer Mode across your local network",
    render: render,
    updateLive: updateLive
  };
})();
