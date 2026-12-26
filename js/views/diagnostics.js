/* System & Network Diagnostics View — 10-foot TV optimized */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function kv(label, value) {
    return el("div", { className: "kv-tile" }, [
      el("span", { className: "kv-label", text: label }),
      el("span", { className: "kv-value", text: value })
    ]);
  }

  function probeCard(title, icon, badgeText, badgeCls, metricText, detailText) {
    return el("div", { className: "probe-card" }, [
      el("div", { className: "hg-row-left" }, [
        el("div", { className: "hg-row-icon" }, [el("i", { className: icon })]),
        el("div", { className: "hg-row-info" }, [
          el("div", { style: "display:flex;align-items:center;gap:0.6rem;" }, [
            el("span", { className: "hg-row-title", text: title }),
            el("span", { className: "badge " + badgeCls, text: badgeText })
          ]),
          el("span", { className: "hg-row-sub", text: detailText })
        ])
      ]),
      el("div", { className: "probe-metric", text: metricText })
    ]);
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var sys = ctx.systemInfo || {};
    var diag = ctx.diagnostics;
    var sdb = (diag && diag.sdb) || ctx.sdbProbe;

    var ips = (sys.localIps && sys.localIps.length) ? sys.localIps : (st.localIps || []);
    var ipSummary = ips.length
      ? ips.map(function (x) { return x.ip + " (" + x.name + ")"; }).join(", ")
      : "Unavailable";
    var primaryIp = ips.length ? ips[0].ip : "<TV_IP>";
    var cmd = "sdb connect " + primaryIp + ":" + (st.listenPort || 26102);

    var root = el("div", { className: "proxy-layout" });

    // Top command + Run All Checks bar
    root.appendChild(el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("div", { className: "command-box", style: "flex:1;" }, [
          el("span", { className: "command-code", text: cmd }),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-tonal m3-btn-sm",
            "data-focusable": true,
            onClick: function () {
              Mercury.dom.copyText(cmd, function (ok) {
                Mercury.toast.show(ok ? "Copied: " + cmd : cmd, ok ? "ok" : "info");
              });
            }
          }, [el("i", { className: "fa-regular fa-copy" }), "Copy"])
        ]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-filled",
          "data-focusable": true,
          onClick: function () {
            ctx.setDiagnosticsRunning(true);
            Mercury.bridge.send({ action: "runDiagnostics" });
          }
        }, [
          el("i", { className: ctx.diagnosticsRunning ? "fa-solid fa-spinner" : "fa-solid fa-stethoscope" }),
          ctx.diagnosticsRunning ? "Running..." : "Run All Checks"
        ])
      ])
    ]));

    var grid = el("div", { className: "diag-grid" });

    // Left: System & Display Info
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var dpr = window.devicePixelRatio || 1;
    var res = (sys.screenWidth || window.screen.width) + " × " + (sys.screenHeight || window.screen.height);

    var sysCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-tv" }), "System & Display Info"])
      ]),
      el("div", { className: "info-kv-grid" }, [
        kv("Tizen Version", sys.tizenVersion || "Unknown"),
        kv("Model", (sys.manufacturer ? sys.manufacturer + " " : "") + (sys.model || "Samsung TV")),
        kv("Local IP(s)", ipSummary),
        kv("Resolution", res),
        kv("CSS Viewport", vw + " × " + vh),
        kv("Pixel Ratio", dpr.toFixed(2) + "x"),
        kv("Memory", sys.managedMemory || "N/A"),
        kv("Storage", sys.storage || "Unavailable")
      ]),
      el("div", { className: "kv-tile" }, [
        el("span", { className: "kv-label", text: "User Agent" }),
        el("span", { className: "kv-value", style: "font-size:0.95rem;font-weight:500;", text: navigator.userAgent || "Unknown" })
      ])
    ]);
    grid.appendChild(sysCard);

    // Right: Network & SDB Check
    var probes = [];
    if (sdb) {
      probes.push(probeCard(
        "Loopback sdbd",
        "fa-solid fa-plug",
        sdb.reachable ? "REACHABLE" : "UNREACHABLE",
        sdb.reachable ? "ok" : "error",
        sdb.latencyMs + " ms",
        sdb.detail || "127.0.0.1:26101"
      ));
    } else {
      probes.push(probeCard("Loopback sdbd", "fa-solid fa-plug", "READY", "neutral", "--", "127.0.0.1:26101"));
    }

    if (diag && diag.httpPing) {
      probes.push(probeCard(
        "HTTP Latency",
        "fa-solid fa-signal",
        diag.httpPing.ok ? "OK" : "FAIL",
        diag.httpPing.ok ? "ok" : "error",
        diag.httpPing.latencyMs + " ms",
        diag.httpPing.detail || "HTTP 204"
      ));
    } else {
      probes.push(probeCard("HTTP Latency", "fa-solid fa-signal", "READY", "neutral", "--", "HTTPS latency check"));
    }

    if (diag && diag.speed) {
      probes.push(probeCard(
        "Download Speed",
        "fa-solid fa-gauge-high",
        diag.speed.ok ? "OK" : "FAIL",
        diag.speed.ok ? "ok" : "warn",
        diag.speed.ok ? diag.speed.mbps + " Mbps" : "ERR",
        diag.speed.detail || "1 MB transfer"
      ));
    } else {
      probes.push(probeCard("Download Speed", "fa-solid fa-gauge-high", "READY", "neutral", "--", "Quick 1 MB check"));
    }

    if (diag && diag.dns) {
      probes.push(probeCard(
        "DNS Reachability",
        "fa-solid fa-globe",
        diag.dns.ok ? "OK" : "FAIL",
        diag.dns.ok ? "ok" : "error",
        diag.dns.latencyMs + " ms",
        (diag.dns.host || "www.samsung.com") + " · " + (diag.dns.detail || "")
      ));
    } else {
      probes.push(probeCard("DNS Reachability", "fa-solid fa-globe", "READY", "neutral", "--", "Resolves www.samsung.com"));
    }

    var netCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-network-wired" }), "Network & SDB Check"]),
        el("span", { className: "badge neutral", text: diag && diag.checkedAt ? diag.checkedAt : "IDLE" })
      ]),
      el("div", { className: "probe-list" }, probes),
      el("div", { className: "controls-row" }, [
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-tonal m3-btn-sm",
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: "probeSdb" }); }
        }, [el("i", { className: "fa-solid fa-bolt" }), "Probe sdbd"]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-outlined m3-btn-sm",
          "data-focusable": true,
          onClick: function () {
            Mercury.bridge.send({ action: "getSystemInfo" });
            render(container, ctx);
          }
        }, [el("i", { className: "fa-solid fa-rotate" }), "Refresh"])
      ])
    ]);
    grid.appendChild(netCard);

    root.appendChild(grid);
    container.appendChild(root);
  }

  Mercury.views.diagnostics = {
    title: "Diagnostics",
    subtitle: "TV telemetry, viewport metrics, loopback sdbd probe, and network checks",
    render: render
  };
})();
