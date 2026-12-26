/* Devices View — Clean Hairline Rows */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var devices = st.devices || [];

    var root = el("div", { className: "stack" });

    var panel = el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", {}, [
          el("h3", { className: "panel-title", text: "Saved Devices" }),
          el("p", { className: "panel-sub", text: devices.length + " saved · Active mode: " + (st.mode || "whitelist").toUpperCase() })
        ]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-primary",
          "data-focusable": true,
          onClick: function () { ctx.openDeviceModal(null); }
        }, [el("i", { className: "fa-solid fa-plus" }), "Add Device"])
      ])
    ]);

    var list = el("div", { className: "row-list" });
    if (!devices.length) {
      list.appendChild(el("div", {
        className: "empty-line",
        text: "No devices yet. Unknown devices on your network will ask for approval on TV."
      }));
    } else {
      for (var i = 0; i < devices.length; i++) {
        (function (d) {
          var isBlock = d.rule === "block";
          list.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("div", { className: "list-row-title-line" }, [
                el("span", { className: "list-row-title", text: d.label || d.ip }),
                el("span", {
                  className: "tag " + (d.enabled ? (isBlock ? "err" : "ok") : "muted"),
                  text: d.enabled ? (isBlock ? "Blocked" : "Allowed") : "Off"
                })
              ]),
              el("span", {
                className: "list-row-sub",
                text: d.ip + (d.lastSeenUtc ? " · Last seen " + d.lastSeenUtc.slice(11, 19) + " UTC" : " · Not connected yet")
              })
            ]),
            el("div", { className: "list-row-actions" }, [
              el("button", {
                type: "button",
                className: "m3-switch",
                role: "switch",
                "aria-checked": d.enabled ? "true" : "false",
                "aria-label": "Toggle " + (d.label || d.ip),
                "data-focusable": true,
                onClick: function () { Mercury.bridge.send({ action: "toggleDevice", ip: d.ip, enabled: !d.enabled }); }
              }),
              el("button", {
                type: "button",
                className: "m3-btn m3-btn-ghost m3-btn-sm",
                "data-focusable": true,
                onClick: function () {
                  Mercury.bridge.send({
                    action: "upsertDevice",
                    ip: d.ip,
                    label: d.label || d.ip,
                    rule: isBlock ? "allow" : "block",
                    enabled: d.enabled
                  });
                }
              }, isBlock ? "Allow" : "Block"),
              el("button", {
                type: "button",
                className: "m3-btn m3-btn-sm",
                "data-focusable": true,
                onClick: function () { ctx.openDeviceModal(d); }
              }, "Edit"),
              el("button", {
                type: "button",
                className: "m3-icon-btn sm",
                title: "Remove",
                "aria-label": "Remove " + (d.label || d.ip),
                "data-focusable": true,
                onClick: function () { Mercury.bridge.send({ action: "removeDevice", ip: d.ip }); }
              }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(devices[i]);
      }
    }

    panel.appendChild(list);
    root.appendChild(panel);
    container.appendChild(root);
  }

  Mercury.views.devices = {
    title: "Devices",
    subtitle: "Label, allow, or block devices on your local network",
    render: render
  };
})();
