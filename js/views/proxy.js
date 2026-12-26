/* Proxy Control View — 10-foot TV optimized */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var MODE_INFO = {
    passthrough: "Allows any RFC1918 private LAN IPv4 device. Non-LAN and public IPs are always rejected.",
    whitelist: "Default & safest. Blocks all clients except explicitly allowed IPs. Unknown LAN IPs show an on-TV approval popup.",
    blacklist: "Allows RFC1918 private LAN devices except IPs explicitly blocked in the Devices list."
  };

  function getPrimaryIp(state) {
    if (state && state.localIps && state.localIps.length > 0) {
      return state.localIps[0].ip;
    }
    return "<TV_IP>";
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var running = !!st.running;
    var port = st.listenPort || 26102;
    var mode = st.mode || "whitelist";
    var tvIp = getPrimaryIp(st);
    var cmd = "sdb connect " + tvIp + ":" + port;
    var sessions = st.sessions || [];

    var root = el("div", { className: "proxy-layout" });

    // Hero Status Card
    var hero = el("section", { className: "proxy-hero" + (running ? " is-running" : "") }, [
      el("div", { className: "proxy-hero-left" }, [
        el("div", { className: "proxy-status-orb" }, [
          el("i", { className: running ? "fa-solid fa-tower-broadcast" : "fa-solid fa-shield-halved" })
        ]),
        el("div", { className: "proxy-hero-meta" }, [
          el("div", { className: "proxy-hero-title-row" }, [
            el("h2", { text: running ? "Proxy Active" : "Proxy Standby" }),
            el("span", {
              className: "badge " + (running ? "ok" : "neutral"),
              text: running ? "LISTENING :" + port : "OFF"
            })
          ]),
          el("div", {
            className: "proxy-hero-sub tabular",
            text: running
              ? "Relaying LAN clients to 127.0.0.1:26101 · " + mode.toUpperCase()
              : "Starts safely OFF. Choose mode & port, then start when ready."
          })
        ])
      ]),
      el("div", { className: "proxy-hero-actions" }, [
        el("button", {
          type: "button",
          className: "m3-btn " + (running ? "m3-btn-tonal" : "m3-btn-filled"),
          "data-focusable": true,
          onClick: function () {
            Mercury.bridge.send({ action: running ? "stopProxy" : "startProxy" });
          }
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
        }, [
          el("i", { className: "fa-solid fa-ban" }),
          "Kill All"
        ])
      ])
    ]);
    root.appendChild(hero);

    // KPI Strip
    var autoOffStr = "Off";
    if (st.autoOffMinutes > 0) {
      autoOffStr = running && st.autoOffRemainingSec > 0
        ? Mercury.dom.formatDuration(st.autoOffRemainingSec)
        : st.autoOffMinutes + "m";
    }
    var kpis = el("div", { className: "kpi-strip" }, [
      el("div", { className: "kpi-tile" }, [
        el("span", { className: "kpi-label", text: "Active Sessions" }),
        el("span", { className: "kpi-val", id: "kpi-sessions", text: String(sessions.length) })
      ]),
      el("div", { className: "kpi-tile" }, [
        el("span", { className: "kpi-label", text: "Allowed / Blocked" }),
        el("span", { className: "kpi-val", id: "kpi-counts", text: (st.totalAllowed || 0) + " / " + (st.totalBlocked || 0) })
      ]),
      el("div", { className: "kpi-tile" }, [
        el("span", { className: "kpi-label", text: "Data Relayed" }),
        el("span", { className: "kpi-val", id: "kpi-bytes", text: Mercury.dom.formatBytes(st.totalBytes || 0) })
      ]),
      el("div", { className: "kpi-tile" }, [
        el("span", { className: "kpi-label", text: "Auto-Off Timer" }),
        el("span", { className: "kpi-val", id: "kpi-autooff", text: autoOffStr })
      ])
    ]);
    root.appendChild(kpis);

    // Two-column bento grid
    var grid = el("div", { className: "proxy-grid" });

    // Left: Access Mode & Port Card
    var modeGroup = el("div", { className: "m3-btn-group", role: "group", "aria-label": "Access mode" }, [
      el("button", {
        type: "button",
        className: mode === "passthrough" ? "active" : "",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "passthrough" }); }
      }, [el("i", { className: "fa-solid fa-network-wired" }), "Passthrough"]),
      el("button", {
        type: "button",
        className: mode === "whitelist" ? "active" : "",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "whitelist" }); }
      }, [el("i", { className: "fa-solid fa-user-shield" }), "Whitelist"]),
      el("button", {
        type: "button",
        className: mode === "blacklist" ? "active" : "",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "setMode", mode: "blacklist" }); }
      }, [el("i", { className: "fa-solid fa-user-slash" }), "Blacklist"])
    ]);

    var portInput = el("input", {
      type: "number",
      className: "m3-input port-input",
      id: "proxy-port-input",
      value: String(port),
      min: "1024",
      max: "65535",
      "data-focusable": true,
      "aria-label": "Listen port"
    });

    var autoOffBtns = [15, 30, 60, 0].map(function (mins) {
      var lbl = mins === 0 ? "Never" : (mins === 60 ? "1h" : mins + "m");
      return el("button", {
        type: "button",
        className: (st.autoOffMinutes === mins) ? "active" : "",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "setAutoOff", minutes: mins }); }
      }, lbl);
    });

    var leftCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-lock" }), "Access Control"]),
        el("span", { className: "badge neutral", text: "LAN ONLY" })
      ]),
      modeGroup,
      el("div", { className: "mode-desc", text: MODE_INFO[mode] || MODE_INFO.whitelist }),
      el("div", { className: "controls-row" }, [
        el("div", { className: "port-inline" }, [
          el("span", { className: "kv-label", text: "Port" }),
          portInput,
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-tonal m3-btn-sm",
            "data-focusable": true,
            onClick: function () {
              var val = parseInt(portInput.value, 10);
              Mercury.bridge.send({ action: "setPort", port: val });
            }
          }, "Apply")
        ]),
        el("div", { className: "m3-btn-group" }, autoOffBtns)
      ])
    ]);
    grid.appendChild(leftCard);

    // Right: Connect Command & Quick Actions
    var cmdBox = el("div", { className: "command-box" }, [
      el("span", { className: "command-code", text: cmd }),
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-filled m3-btn-sm",
        "data-focusable": true,
        onClick: function () {
          Mercury.dom.copyText(cmd, function (ok) {
            Mercury.toast.show(ok ? "Copied: " + cmd : cmd, ok ? "ok" : "info");
          });
        }
      }, [el("i", { className: "fa-regular fa-copy" }), "Copy"])
    ]);

    var sdbStatus = ctx.sdbProbe
      ? (ctx.sdbProbe.reachable
        ? el("span", { className: "badge ok", text: "SDBD · " + ctx.sdbProbe.latencyMs + "ms" })
        : el("span", { className: "badge error", text: "UNREACHABLE" }))
      : el("span", { className: "badge neutral", text: "NOT PROBED" });

    var rightCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-terminal" }), "Connect Command"]),
        sdbStatus
      ]),
      cmdBox,
      el("div", {
        className: "hg-card-sub",
        text: "Set Developer Mode Host PC IP to 127.0.0.1 and reboot TV. Grants SDB access only — not Linux root."
      }),
      el("div", { className: "controls-row" }, [
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-tonal m3-btn-sm",
          "data-focusable": true,
          onClick: function () {
            Mercury.bridge.send({ action: "probeSdb" });
            Mercury.toast.show("Probing 127.0.0.1:26101...", "info", 1500);
          }
        }, [el("i", { className: "fa-solid fa-plug-circle-check" }), "Probe Loopback"]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-outlined m3-btn-sm",
          "data-focusable": true,
          onClick: function () { ctx.enterIdle(); }
        }, [el("i", { className: "fa-solid fa-moon" }), "OLED Idle"])
      ])
    ]);
    grid.appendChild(rightCard);

    root.appendChild(grid);

    // Active Sessions Card
    var sessList = el("div", { className: "hg-list", id: "sessions-list" });
    if (!sessions.length) {
      sessList.appendChild(el("div", {
        className: "empty-compact",
        text: running ? "No active SDB relay sessions yet." : "Start the proxy to accept LAN SDB connections."
      }));
    } else {
      for (var i = 0; i < sessions.length; i++) {
        (function (s) {
          sessList.appendChild(el("div", { className: "hg-row" }, [
            el("div", { className: "hg-row-left" }, [
              el("div", { className: "hg-row-icon" }, [el("i", { className: "fa-solid fa-laptop-code" })]),
              el("div", { className: "hg-row-info" }, [
                el("span", { className: "hg-row-title tabular", text: (s.label ? s.label + " · " : "") + s.ip }),
                el("span", {
                  className: "hg-row-sub",
                  text: "Session #" + s.id + " · :" + s.port + " · " + Mercury.dom.formatDuration(s.durationSec) +
                    " · RX " + Mercury.dom.formatBytes(s.rxBytes) + " · TX " + Mercury.dom.formatBytes(s.txBytes)
                })
              ])
            ]),
            el("div", { className: "hg-row-actions" }, [
              el("button", {
                type: "button",
                className: "m3-btn m3-btn-danger m3-btn-sm",
                "data-focusable": true,
                onClick: function () { Mercury.bridge.send({ action: "disconnectSession", sessionId: s.id }); }
              }, [el("i", { className: "fa-solid fa-xmark" }), "Disconnect"])
            ])
          ]));
        })(sessions[i]);
      }
    }

    var sessCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-bolt" }), "Active Sessions"]),
        el("span", { className: "badge " + (sessions.length ? "ok" : "neutral"), text: sessions.length + " LIVE" })
      ]),
      sessList
    ]);
    root.appendChild(sessCard);

    if (st.lastError) {
      root.appendChild(el("div", { className: "info-note", style: "border-color: rgba(255,163,158,0.5);" }, [
        el("i", { className: "fa-solid fa-triangle-exclamation", style: "color: var(--hg-error);" }),
        el("span", { text: st.lastError })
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
    var rows = document.querySelectorAll("#sessions-list .hg-row-sub");
    if (rows.length === sessions.length) {
      for (var i = 0; i < sessions.length; i++) {
        var s = sessions[i];
        rows[i].textContent = "Session #" + s.id + " · :" + s.port + " · " + Mercury.dom.formatDuration(s.durationSec) +
          " · RX " + Mercury.dom.formatBytes(s.rxBytes) + " · TX " + Mercury.dom.formatBytes(s.txBytes);
      }
      return true;
    }
    return false;
  }

  Mercury.views.proxy = {
    title: "SDB LAN Proxy",
    subtitle: "Controlled multi-device Developer Mode access on 127.0.0.1:26101",
    render: render,
    updateLive: updateLive
  };
})();
