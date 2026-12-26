/* Settings View — Clean, Minimal, Developer-Capable */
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

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var sys = ctx.systemInfo || {};

    var portInput = el("input", {
      type: "number",
      className: "m3-input port-box",
      value: String(st.listenPort || 26102),
      min: "1024",
      max: "65535",
      "data-focusable": true
    });

    var upHostInput = el("input", {
      type: "text",
      className: "m3-input",
      style: "width:10.5rem;min-height:2.75rem;padding:0.36rem 0.75rem;",
      value: st.targetHost || "127.0.0.1",
      "data-focusable": true,
      "aria-label": "Upstream host"
    });

    var upPortInput = el("input", {
      type: "number",
      className: "m3-input port-box",
      value: String(st.targetPort || 26101),
      min: "1",
      max: "65535",
      "data-focusable": true,
      "aria-label": "Upstream port"
    });

    var root = el("div", { className: "stack" });

    var netPanel = el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "Proxy Settings" }),
      el("div", { className: "row-list" }, [
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "Listen Port" }),
            el("span", { className: "list-row-sub", text: "Port devices connect to (default 26102)" })
          ]),
          el("div", { className: "list-row-actions" }, [
            portInput,
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-sm",
              "data-focusable": true,
              onClick: function () { Mercury.bridge.send({ action: "setPort", port: parseInt(portInput.value, 10) }); }
            }, "Save")
          ])
        ]),
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "Upstream Target" }),
            el("span", { className: "list-row-sub", text: "Local destination host and port (default 127.0.0.1:26101)" })
          ]),
          el("div", { className: "list-row-actions" }, [
            upHostInput,
            upPortInput,
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-sm",
              "data-focusable": true,
              onClick: function () {
                Mercury.bridge.send({ action: "setUpstream", host: upHostInput.value.trim(), port: parseInt(upPortInput.value, 10) });
              }
            }, "Save")
          ])
        ]),
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "Max Concurrent Sessions" }),
            el("span", { className: "list-row-sub", text: "Limit simultaneous client connections" })
          ]),
          el("div", { className: "seg-track" }, [4, 8, 16, 0].map(function (lim) {
            return el("button", {
              type: "button",
              className: "seg-btn" + ((st.maxSessions === lim || (st.maxSessions === undefined && lim === 8)) ? " active" : ""),
              style: "padding:0.35rem 0.9rem;min-height:2.4rem;font-size:0.96rem;",
              "data-focusable": true,
              onClick: function () { Mercury.bridge.send({ action: "setMaxSessions", limit: lim }); }
            }, lim === 0 ? "Unlimited" : String(lim));
          }))
        ]),
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "Auto-Off Timer" }),
            el("span", { className: "list-row-sub", text: "Stops the proxy automatically when the timer ends" })
          ]),
          el("div", { className: "seg-track" }, [15, 30, 60, 0].map(function (mins) {
            var lbl = mins === 0 ? "Never" : (mins === 60 ? "1h" : mins + "m");
            return el("button", {
              type: "button",
              className: "seg-btn" + (st.autoOffMinutes === mins ? " active" : ""),
              style: "padding:0.35rem 0.9rem;min-height:2.4rem;font-size:0.96rem;",
              "data-focusable": true,
              onClick: function () { Mercury.bridge.send({ action: "setAutoOff", minutes: mins }); }
            }, lbl);
          }))
        ])
      ])
    ]);
    root.appendChild(netPanel);

    var bottomGrid = el("div", { className: "two-col-even" }, [
      el("section", { className: "panel" }, [
        el("h3", { className: "panel-title", text: "Display & Safety" }),
        el("div", { className: "row-list" }, [
          el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("span", { className: "list-row-title", text: "OLED Idle Screen" }),
              el("span", { className: "list-row-sub", text: "Keep Mercury open with a dimmed moving clock" })
            ]),
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-ghost m3-btn-sm",
              "data-focusable": true,
              onClick: function () { ctx.enterIdle(); }
            }, "Open")
          ]),
          el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("span", { className: "list-row-title", text: "Reset Configuration" }),
              el("span", { className: "list-row-sub", text: "Clears saved devices, logs, and restores defaults" })
            ]),
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-danger m3-btn-sm",
              "data-focusable": true,
              onClick: function () { ctx.openResetConfirm(); }
            }, "Reset")
          ])
        ])
      ]),
      el("section", { className: "panel" }, [
        el("h3", { className: "panel-title", text: "About Mercury" }),
        el("div", { className: "row-list" }, [
          kvRow("Package ID", "com.quarklabs.mercury"),
          kvRow("Build Target", sys.hostTarget || "Samsung Tizen TV"),
          kvRow("License", "MIT")
        ])
      ])
    ]);
    root.appendChild(bottomGrid);

    container.appendChild(root);
  }

  Mercury.views.settings = {
    title: "Settings",
    subtitle: "Ports, upstream target, session limits, and display options",
    render: render
  };
})();
