/* Remote Button Mapper View — Empty by default, add any button via Bind Any Key */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function openAppIdPrompt(binding, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var curId = (binding.target && binding.target.indexOf("app:") === 0) ? binding.target.slice(4) : "";
    var input = el("input", {
      type: "text",
      className: "m3-input",
      placeholder: "e.g. org.tizen.browser",
      value: curId,
      "data-focusable": true
    });

    var saveBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-primary",
      "data-focusable": true,
      onClick: function () {
        var id = input.value.trim();
        if (!id) { Mercury.toast.show("Enter an App ID.", "warning"); return; }
        Mercury.keymap.setTarget(binding.keyId, "app:" + id);
        if (onPicked) onPicked({ id: "app:" + id, shortLabel: "App", label: "Launch " + id });
      }
    }, "Save");

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-ghost",
      "data-focusable": true,
      onClick: function () { if (onPicked) onPicked(null); }
    }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Launch App ID" })]),
      el("p", { className: "m3-dialog-desc", text: "Enter the Tizen App ID to launch when " + binding.label + " is pressed inside Mercury." }),
      el("div", { className: "form-field" }, [el("label", { text: "Tizen App ID" }), input]),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, saveBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(input, true);
  }

  function openUrlPrompt(binding, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var curUrl = (binding.target && binding.target.indexOf("url:") === 0) ? binding.target.slice(4) : "https://";
    var input = el("input", {
      type: "text",
      className: "m3-input",
      placeholder: "https://example.com",
      value: curUrl,
      "data-focusable": true
    });

    var saveBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-primary",
      "data-focusable": true,
      onClick: function () {
        var u = input.value.trim();
        if (!u || (u.indexOf("http://") !== 0 && u.indexOf("https://") !== 0)) {
          Mercury.toast.show("Enter a full http:// or https:// URL.", "warning");
          return;
        }
        Mercury.keymap.setTarget(binding.keyId, "url:" + u);
        if (onPicked) onPicked({ id: "url:" + u, shortLabel: "Open URL", label: "Open " + u });
      }
    }, "Save");

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-ghost",
      "data-focusable": true,
      onClick: function () { if (onPicked) onPicked(null); }
    }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Open Website URL" })]),
      el("p", { className: "m3-dialog-desc", text: "Opens this URL in the TV web browser when " + binding.label + " is pressed." }),
      el("div", { className: "form-field" }, [el("label", { text: "Website URL" }), input]),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, saveBtn])
    ]));

    layer.classList.remove("hidden");
    Mercury.focus.setFocus(input, true);
  }

  function openActionPicker(binding, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var opts = Mercury.keymap.TARGET_ACTIONS;
    var firstFocus = null;

    var grid = el("div", { className: "picker-grid scroll-y" }, opts.map(function (opt) {
      var isActive = (opt.id === binding.target);
      var btn = el("button", {
        type: "button",
        className: "picker-item" + (isActive ? " active" : ""),
        "data-focusable": true,
        onClick: function () {
          if (opt.id === "launch_custom") {
            openAppIdPrompt(binding, onPicked);
            return;
          }
          if (opt.id === "open_url") {
            openUrlPrompt(binding, onPicked);
            return;
          }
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
        el("span", { className: "tag muted", text: binding.keyCode ? "Code " + binding.keyCode : "Any code" })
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

    var actions = [
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-primary",
        "data-focusable": true,
        onClick: function () { ctx.startKeyCapture(); }
      }, [el("i", { className: "fa-solid fa-plus" }), "Bind Any Key"])
    ];
    if (bindings.length > 0) {
      actions.push(el("button", {
        type: "button",
        className: "m3-btn m3-btn-ghost m3-btn-sm",
        "data-focusable": true,
        onClick: function () {
          Mercury.keymap.resetDefaults();
          ctx.refreshHintBar();
          Mercury.toast.show("Cleared all bindings", "info");
          render(container, ctx);
        }
      }, "Clear All"));
    }

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", {}, [
          el("h3", { className: "panel-title", text: "Button Mapper" }),
          el("p", {
            className: "panel-sub",
            text: "Applies to buttons delivered to Mercury. Samsung firmware reserves system-wide remapping and dedicated partner app keys on retail TVs."
          })
        ]),
        el("div", { className: "list-row-actions" }, actions)
      ])
    ]));

    var list = el("div", { className: "row-list" });
    if (!bindings.length) {
      list.appendChild(el("div", {
        className: "empty-line",
        text: "No keys mapped yet. Press Bind Any Key and tap a remote button to add it."
      }));
    } else {
      for (var i = 0; i < bindings.length; i++) {
        (function (b) {
          var target = Mercury.keymap.getTargetInfo(b.target);
          list.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("div", { className: "list-row-title-line" }, [
                el("span", { className: "list-row-title", text: b.label }),
                el("span", { className: "tag " + (b.target === "none" ? "muted" : "ok"), text: target.shortLabel })
              ]),
              el("span", {
                className: "list-row-sub",
                text: (b.keyCode ? "Code " + b.keyCode + " · " : "") + target.label
              })
            ]),
            el("div", { className: "list-row-actions" }, [
              el("button", {
                type: "button",
                className: "m3-btn m3-btn-sm",
                "data-focusable": true,
                onClick: function () { ctx.openActionPicker(b); }
              }, "Change"),
              el("button", {
                type: "button",
                className: "m3-icon-btn sm",
                title: "Remove key",
                "aria-label": "Remove " + b.label,
                "data-focusable": true,
                onClick: function () {
                  Mercury.keymap.removeBinding(b.keyId);
                  ctx.refreshHintBar();
                  render(container, ctx);
                }
              }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(bindings[i]);
      }
    }

    root.appendChild(el("section", { className: "panel" }, [list]));
    container.appendChild(root);
  }

  Mercury.views.mapper = {
    title: "Button Mapper",
    subtitle: "Add any remote button and choose what it does in Mercury",
    render: render,
    openActionPicker: openActionPicker
  };
})();
