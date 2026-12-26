/* Devices Access List View — 10-foot TV optimized */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var devices = st.devices || [];

    var root = el("div", { className: "proxy-layout" });

    var headerCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("div", {}, [
          el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-laptop" }), "Saved LAN Devices"]),
          el("p", {
            className: "hg-card-sub",
            text: "Persisted labels, allow/block rules, and enable toggles. Active mode: " + (st.mode || "whitelist").toUpperCase() + "."
          })
        ]),
        el("div", { className: "hg-row-actions" }, [
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-filled",
            "data-focusable": true,
            onClick: function () { ctx.openDeviceModal(null); }
          }, [el("i", { className: "fa-solid fa-plus" }), "Add Device"])
        ])
      ])
    ]);
    root.appendChild(headerCard);

    var listCard = el("section", { className: "hg-card" });
    var list = el("div", { className: "hg-list" });

    if (!devices.length) {
      list.appendChild(el("div", {
        className: "empty-compact",
        text: "No devices saved yet. In Whitelist mode, unknown LAN IPs prompt an on-TV approval popup."
      }));
    } else {
      for (var i = 0; i < devices.length; i++) {
        (function (d) {
          var isBlock = d.rule === "block";
          var toggleBtn = el("button", {
            type: "button",
            className: "m3-switch",
            role: "switch",
            "aria-checked": d.enabled ? "true" : "false",
            "aria-label": "Toggle " + (d.label || d.ip),
            "data-focusable": true,
            onClick: function () {
              Mercury.bridge.send({ action: "toggleDevice", ip: d.ip, enabled: !d.enabled });
            }
          });

          list.appendChild(el("div", { className: "hg-row" }, [
            el("div", { className: "hg-row-left" }, [
              el("div", { className: "hg-row-icon" }, [
                el("i", { className: isBlock ? "fa-solid fa-ban" : "fa-solid fa-laptop" })
              ]),
              el("div", { className: "hg-row-info" }, [
                el("div", { style: "display:flex;align-items:center;gap:0.65rem;" }, [
                  el("span", { className: "hg-row-title", text: d.label || d.ip }),
                  el("span", {
                    className: "badge " + (d.enabled ? (isBlock ? "error" : "ok") : "neutral"),
                    text: d.enabled ? (isBlock ? "BLOCK" : "ALLOW") : "DISABLED"
                  })
                ]),
                el("span", {
                  className: "hg-row-sub",
                  text: d.ip + (d.lastSeenUtc ? " · last seen " + d.lastSeenUtc.slice(11, 19) + " UTC" : " · never seen")
                })
              ])
            ]),
            el("div", { className: "hg-row-actions" }, [
              toggleBtn,
              el("button", {
                type: "button",
                className: "m3-btn m3-btn-tonal m3-btn-sm",
                "data-focusable": true,
                onClick: function () { ctx.openDeviceModal(d); }
              }, [el("i", { className: "fa-solid fa-pen" }), "Edit"]),
              el("button", {
                type: "button",
                className: "m3-icon-btn sm",
                title: "Remove device",
                "aria-label": "Remove " + (d.label || d.ip),
                "data-focusable": true,
                onClick: function () { Mercury.bridge.send({ action: "removeDevice", ip: d.ip }); }
              }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(devices[i]);
      }
    }

    listCard.appendChild(list);
    root.appendChild(listCard);
    container.appendChild(root);
  }

  Mercury.views.devices = {
    title: "Devices",
    subtitle: "Manage friendly labels, whitelist/blacklist rules, and per-IP enable toggles",
    render: render
  };
})();
