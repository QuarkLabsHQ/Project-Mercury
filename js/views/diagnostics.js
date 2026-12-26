/* Diagnostics & Developer Toolbox View */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function kvRow(k, v) {
    return el("div", { className: "kv-row" }, [
      el("span", { className: "kv-k", text: k }),
      el("span", { className: "kv-v", text: v })
    ]);
  }

  function probeRow(title, tagText, tagCls, detail, metric) {
    return el("div", { className: "list-row" }, [
      el("div", { className: "list-row-left" }, [
        el("div", { className: "list-row-title-line" }, [
          el("span", { className: "list-row-title", text: title }),
          el("span", { className: "tag " + tagCls, text: tagText })
        ]),
        el("span", { className: "list-row-sub", text: detail })
      ]),
      el("span", { className: "probe-val", text: metric })
    ]);
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var sys = ctx.systemInfo || {};
    var diag = ctx.diagnostics;
    var sdb = (diag && diag.sdb) || ctx.sdbProbe;

    var ips = (sys.localIps && sys.localIps.length) ? sys.localIps : (st.localIps || []);
    var ipText = ips.length ? ips.map(function (x) { return x.ip + " (" + x.name + ")"; }).join(", ") : "Unavailable";
    var primaryIp = ips.length ? ips[0].ip : "<TV_IP>";
    var port = st.listenPort || 26102;
    var upHost = st.targetHost || "127.0.0.1";
    var upPort = st.targetPort || 26101;
    var addr = primaryIp + ":" + port;

    var root = el("div", { className: "stack" });

    // Top Run Checks bar
    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", {}, [
          el("h3", { className: "panel-title", text: "System & Network Health" }),
          el("p", { className: "panel-sub", text: diag && diag.checkedAt ? "Last checked at " + diag.checkedAt : "Probe local TV services, latency, DNS, speed, and dev ports." })
        ]),
        el("div", { className: "list-row-actions" }, [
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-ghost m3-btn-sm",
            "data-focusable": true,
            onClick: function () { Mercury.bridge.send({ action: "getSystemInfo" }); render(container, ctx); }
          }, "Refresh"),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-primary",
            "data-focusable": true,
            onClick: function () { ctx.setDiagnosticsRunning(true); Mercury.bridge.send({ action: "runDiagnostics" }); }
          }, [el("i", { className: ctx.diagnosticsRunning ? "fa-solid fa-spinner" : "fa-solid fa-play" }), ctx.diagnosticsRunning ? "Running..." : "Run Checks"])
        ])
      ])
    ]));

    // Display & System + Probes side by side
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var dpr = window.devicePixelRatio || 1;
    var gcd = function (a, b) { return b ? gcd(b, a % b) : a; };
    var g = gcd(vw || 16, vh || 9);
    var ratio = (vw && vh) ? ((vw / g) + ":" + (vh / g)) : "16:9";
    var gamutP3 = false;
    try { gamutP3 = !!(window.matchMedia && window.matchMedia("(color-gamut: p3)").matches); } catch (e) {}

    var sysPanel = el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "Device & Display" }),
      el("div", { className: "row-list" }, [
        kvRow("Tizen Version", sys.tizenVersion || "Unknown"),
        kvRow("Model", (sys.manufacturer ? sys.manufacturer + " " : "") + (sys.model || "Smart TV")),
        kvRow("Local IP", ipText),
        kvRow("Screen / Viewport", (sys.screenWidth || window.screen.width) + "×" + (sys.screenHeight || window.screen.height) + " · " + vw + "×" + vh),
        kvRow("Pixel Ratio / Aspect", dpr.toFixed(2) + "x · " + ratio),
        kvRow("Color Gamut", gamutP3 ? "Display P3" : "sRGB"),
        kvRow("Runtime", sys.runtime || ".NET"),
        kvRow("Memory / Storage", (sys.managedMemory || "—") + " · " + (sys.storage || "—"))
      ])
    ]);

    var netPanel = el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "Network & Loopback" }),
      el("div", { className: "row-list" }, [
        sdb
          ? probeRow("Local SDB", sdb.reachable ? "Reachable" : "Offline", sdb.reachable ? "ok" : "err", sdb.detail || (upHost + ":" + upPort), sdb.latencyMs + " ms")
          : probeRow("Local SDB", "Ready", "muted", upHost + ":" + upPort, "—"),
        diag && diag.httpPing
          ? probeRow("HTTP Latency", diag.httpPing.ok ? "OK" : "Fail", diag.httpPing.ok ? "ok" : "err", diag.httpPing.detail || "", diag.httpPing.latencyMs + " ms")
          : probeRow("HTTP Latency", "Ready", "muted", "HTTPS round-trip check", "—"),
        diag && diag.speed
          ? probeRow("Download Speed", diag.speed.ok ? "OK" : "Fail", diag.speed.ok ? "ok" : "warn", diag.speed.detail || "", diag.speed.ok ? diag.speed.mbps + " Mbps" : "ERR")
          : probeRow("Download Speed", "Ready", "muted", "1 MB quick throughput test", "—"),
        diag && diag.dns
          ? probeRow("DNS Lookup", diag.dns.ok ? "OK" : "Fail", diag.dns.ok ? "ok" : "err", (diag.dns.host || "www.samsung.com") + " · " + (diag.dns.detail || ""), diag.dns.latencyMs + " ms")
          : probeRow("DNS Lookup", "Ready", "muted", "Resolves www.samsung.com", "—")
      ])
    ]);

    root.appendChild(el("div", { className: "two-col-even" }, [sysPanel, netPanel]));

    // Local Port Scanner (Dev Tool)
    var ports = (diag && diag.ports) ? diag.ports : [
      { port: 26101, service: "sdbd", open: null },
      { port: port, service: "Mercury proxy", open: st.running },
      { port: 8001, service: "SmartView WS", open: null },
      { port: 8002, service: "SmartView WSS", open: null },
      { port: 8080, service: "Local HTTP", open: null },
      { port: 9080, service: "DIAL / Cast", open: null }
    ];
    var portGrid = el("div", { className: "ports-grid" }, ports.map(function (p) {
      var cls = p.open === true ? "ok" : (p.open === false ? "muted" : "muted");
      var lbl = p.open === true ? "Open" : (p.open === false ? "Closed" : "—");
      return el("div", { className: "port-scan-item" }, [
        el("div", {}, [
          el("div", { className: "port-num", text: ":" + p.port }),
          el("div", { className: "port-svc", text: p.service })
        ]),
        el("span", { className: "tag " + cls, text: lbl })
      ]);
    }));

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("h3", { className: "panel-title", text: "Local TV Ports (127.0.0.1)" }),
        el("span", { className: "tag muted", text: "Dev Check" })
      ]),
      portGrid
    ]));

    // Developer Quick-Copy Commands
    var cmds = [
      { label: "Connect", cmd: "sdb connect " + addr },
      { label: "Disconnect", cmd: "sdb disconnect " + addr },
      { label: "List Devices", cmd: "sdb devices" },
      { label: "Install TPK", cmd: "sdb install app.tpk" },
      { label: "Live Logs", cmd: "sdb dlog -v time" },
      { label: "Debug Launch", cmd: "sdb shell 0 debug com.example.app" }
    ];

    root.appendChild(el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "Quick SDB Commands" }),
      el("div", { className: "two-col-even" }, cmds.map(function (c) {
        return el("div", { className: "cmd-row" }, [
          el("div", { style: "min-width:0;" }, [
            el("div", { className: "cmd-label", text: c.label }),
            el("div", { className: "cmd-text", style: "font-size:1.05rem;", text: c.cmd })
          ]),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-ghost m3-btn-sm",
            "data-focusable": true,
            onClick: function () { Mercury.dom.copyText(c.cmd, function (ok) { Mercury.toast.show(ok ? "Copied" : c.cmd, ok ? "ok" : "info"); }); }
          }, "Copy")
        ]);
      }))
    ]));

    // User Agent
    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "kv-row", style: "padding:0;" }, [
        el("span", { className: "kv-k", text: "User Agent" }),
        el("span", { className: "kv-v", style: "font-size:0.94rem;font-weight:500;", text: navigator.userAgent || "Unknown" })
      ])
    ]));

    container.appendChild(root);
  }

  Mercury.views.diagnostics = {
    title: "Diagnostics",
    subtitle: "Display metrics, loopback checks, local ports, and SDB commands",
    render: render
  };
})();
