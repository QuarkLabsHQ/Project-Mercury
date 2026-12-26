/* Remote Button Mapper View — Clean Anodized-Titanium 10-Foot UI */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var COLOR_DOT = {
    red: "#ef4444",
    green: "#22c55e",
    yellow: "#eab308",
    blue: "#3b82f6"
  };

  function openActionPicker(binding, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var opts = Mercury.keymap.TARGET_ACTIONS;
    var firstFocus = null;

    var grid = el("div", { className: "picker-grid scroll-y" }, opts.map(function (opt) {
      var isActive = opt.id === binding.target;
      var btn = el("button", {
        type: "button",
        className: "picker-item" + (isActive ? " active" : ""),
        "data-focusable": true,
        onClick: function () {
          Mercury.keymap.setTarget(binding.keyId, opt.id);
          if (onPicked) onPicked(opt);
        }
      }, [
        el("span", { text: opt.label }),
        isActive ? el("i", { className: "fa-solid fa-check" }) : null
      ]);
      if (isActive || !firstFocus) firstFocus = btn;
      return btn;
    }));

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-ghost",
      "data-focusable": true,
      onClick: function () { if (onPicked) onPicked(null); }
    }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog picker-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: "Map " + binding.label }),
        el("span", { className: "tag muted", text: "Code " + (binding.keyCode || "—") })
      ]),
      grid,
      el("div", { className: "m3-dialog-actions" }, [cancelBtn])
    ]));

    layer.classList.remove("hidden");
    if (firstFocus) Mercury.focus.setFocus(firstFocus, false);
  }

  function render(container, ctx) {
    clear(container);
    var bindings = Mercury.keymap.getBindings();
    var root = el("div", { className: "stack" });

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", {}, [
          el("h3", { className: "panel-title", text: "Remote Button Mapper" }),
          el("p", { className: "panel-sub", text: "Assign shortcuts to color, media, or custom remote keys. D-pad and OK stay reserved." })
        ]),
        el("div", { className: "list-row-actions" }, [
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-primary",
            "data-focusable": true,
            onClick: function () { ctx.startKeyCapture(); }
          }, [el("i", { className: "fa-solid fa-plus" }), "Bind New Key"]),
          el("button", {
            type: "button",
            className: "m3-btn m3-btn-ghost m3-btn-sm",
            "data-focusable": true,
            onClick: function () {
              Mercury.keymap.resetDefaults();
              ctx.refreshHintBar();
              Mercury.toast.show("Button map reset to defaults", "info");
              render(container, ctx);
            }
          }, "Reset")
        ])
      ])
    ]));

    var list = el("div", { className: "row-list" });
    for (var i = 0; i < bindings.length; i++) {
      (function (b) {
        var target = Mercury.keymap.getTargetInfo(b.target);
        var dotColor = COLOR_DOT[b.keyId];
        list.appendChild(el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("div", { className: "list-row-title-line" }, [
              dotColor ? el("span", { className: "hint-dot", style: "background:" + dotColor + ";" }) : null,
              el("span", { className: "list-row-title", text: b.label }),
              el("span", { className: "tag " + (b.target === "none" ? "muted" : "ok"), text: target.shortLabel })
            ]),
            el("span", {
              className: "list-row-sub",
              text: (b.builtIn ? "Built-in" : "Custom") + " · KeyCode " + (b.keyCode || "—") + " · " + target.label
            })
          ]),
          el("div", { className: "list-row-actions" }, [
            el("button", {
              type: "button",
              className: "m3-btn m3-btn-sm",
              "data-focusable": true,
              onClick: function () {
                ctx.openActionPicker(b);
              }
            }, "Change Action"),
            !b.builtIn ? el("button", {
              type: "button",
              className: "m3-icon-btn sm",
              title: "Remove key binding",
              "aria-label": "Remove " + b.label,
              "data-focusable": true,
              onClick: function () {
                Mercury.keymap.removeBinding(b.keyId);
                ctx.refreshHintBar();
                render(container, ctx);
              }
            }, [el("i", { className: "fa-solid fa-trash" })]) : null
          ])
        ]));
      })(bindings[i]);
    }

    root.appendChild(el("section", { className: "panel" }, [list]));
    container.appendChild(root);
  }

  Mercury.views.mapper = {
    title: "Button Mapper",
    subtitle: "Remap Samsung TV remote buttons to Mercury actions",
    render: render,
    openActionPicker: openActionPicker
  };
})();
