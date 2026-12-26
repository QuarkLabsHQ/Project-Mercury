/* Settings & Safety View — 10-foot TV optimized */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function kvMini(label, value) {
    return el("div", { className: "kv-tile" }, [
      el("span", { className: "kv-label", text: label }),
      el("span", { className: "kv-value", style: "font-size:1.05rem;", text: value })
    ]);
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var portInput = el("input", {
      type: "number",
      className: "m3-input port-input",
      value: String(st.listenPort || 26102),
      min: "1024",
      max: "65535",
      "data-focusable": true
    });

    var root = el("div", { className: "settings-grid" });

    // Card 1: Proxy Defaults
    root.appendChild(el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-sliders" }), "Proxy Configuration"])
      ]),
      el("div", { className: "setting-row" }, [
        el("div", { className: "setting-meta" }, [
          el("span", { className: "setting-title", text: "Listen Port" }),
          el("span", { className: "setting-desc", text: "Default 26102. Port 26101 is bound by sdbd." })
        ]),
        el("div", { className: "port-inline" }, [
          portInput,
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-tonal m3-btn-sm",
            "data-focusable": true,
            onClick: function () { Mercury.bridge.send({ action: "setPort", port: parseInt(portInput.value, 10) }); }
          }, "Save")
        ])
      ]),
      el("div", { className: "setting-row" }, [
        el("div", { className: "setting-meta" }, [
          el("span", { className: "setting-title", text: "Auto-Off Timer" }),
          el("span", { className: "setting-desc", text: "Stops the proxy automatically after timer expires." })
        ]),
        el("div", { className: "m3-btn-group" }, [15, 30, 60, 0].map(function (mins) {
          var lbl = mins === 0 ? "Never" : (mins === 60 ? "1h" : mins + "m");
          return el("button", {
            type: "button",
            className: st.autoOffMinutes === mins ? "active" : "",
            "data-focusable": true,
            onClick: function () { Mercury.bridge.send({ action: "setAutoOff", minutes: mins }); }
          }, lbl);
        }))
      ]),
      el("div", { className: "setting-row" }, [
        el("div", { className: "setting-meta" }, [
          el("span", { className: "setting-title", text: "Safe Startup" }),
          el("span", { className: "setting-desc", text: "Boots OFF in Whitelist mode every launch." })
        ]),
        el("span", { className: "badge ok", text: "ENFORCED" })
      ])
    ]));

    // Card 2: OLED Idle & Background
    root.appendChild(el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-moon" }), "OLED Idle & Background"])
      ]),
      el("div", { className: "setting-row" }, [
        el("div", { className: "setting-meta" }, [
          el("span", { className: "setting-title", text: "OLED-Safe Idle Screen" }),
          el("span", { className: "setting-desc", text: "Near-black screen with slow clock drift." })
        ]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-tonal m3-btn-sm",
          "data-focusable": true,
          onClick: function () { ctx.enterIdle(); }
        }, "Launch")
      ]),
      el("div", { className: "info-note" }, [
        el("i", { className: "fa-solid fa-triangle-exclamation" }),
        el("span", {
          text: "Retail Samsung TVs suspend background .NET apps. Keep Mercury open (with OLED Idle) while relaying SDB."
        })
      ]),
      el("div", { className: "info-note" }, [
        el("i", { className: "fa-solid fa-layer-group" }),
        el("span", {
          text: "Coexists with other 127.0.0.1 tools as long as listen ports do not conflict."
        })
      ])
    ]));

    // Card 3: Security & Reset
    root.appendChild(el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-shield-halved" }), "Security & Data"])
      ]),
      el("div", {
        className: "hg-card-sub",
        text: "Host PC IP 127.0.0.1 grants Samsung Developer Mode (sdbd) access only — it does not grant Linux root on retail TVs."
      }),
      el("div", { className: "controls-row" }, [
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-danger m3-btn-sm",
          "data-focusable": true,
          onClick: function () { ctx.openResetConfirm(); }
        }, [el("i", { className: "fa-solid fa-rotate-left" }), "Reset All"]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-outlined m3-btn-sm",
          "data-focusable": true,
          onClick: function () { Mercury.keys.exitApp(); }
        }, [el("i", { className: "fa-solid fa-power-off" }), "Exit Mercury"])
      ])
    ]));

    // Card 4: About
    root.appendChild(el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-atom" }), "About Mercury (Hg)"]),
        el("span", { className: "badge neutral", text: "MIT" })
      ]),
      el("div", { className: "info-kv-grid" }, [
        kvMini("Ecosystem", "QuarkLabsHQ"),
        kvMini("Package ID", "com.quarklabs.mercury"),
        kvMini("Tested TV", "UA65U8000FUXTW"),
        kvMini("Sibling App", "project-xenon")
      ])
    ]));

    container.appendChild(root);
  }

  Mercury.views.settings = {
    title: "Settings",
    subtitle: "Safety defaults, OLED idle mode, loopback coexistence, and app details",
    render: render
  };
})();
