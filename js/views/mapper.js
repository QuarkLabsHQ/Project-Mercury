/* Button Mapper View — App Redirects (:8001) + Direct Key Bindings (App List Picker) */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function openAppListPicker(title, apps, onSelect, onCancel) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var list = (apps && apps.length) ? apps : [];
    var first = null;
    var grid = el("div", { className: "picker-grid scroll-y" }, list.map(function (app) {
      var btn = el("button", {
        type: "button",
        className: "picker-item",
        "data-focusable": true,
        onClick: function () { if (onSelect) onSelect(app); }
      }, [
        el("span", { text: app.name || app.id }),
        app.installed ? el("span", { className: "tag ok", text: "Installed" }) : null
      ]);
      if (!first) first = btn;
      return btn;
    }));

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-ghost",
      "data-focusable": true,
      onClick: function () { if (onCancel) onCancel(); }
    }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog picker-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: title }),
        el("span", { className: "tag muted", text: list.length + " apps" })
      ]),
      list.length ? grid : el("div", { className: "empty-line", text: "Loading apps from TV..." }),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn])
    ]));
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(first || cancelBtn, false);
  }

  function openRemoteButtonPicker(onSelect, onCancel) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var first = null;
    var grid = el("div", { className: "picker-grid scroll-y" }, Mercury.keymap.SAMSUNG_REMOTE_BUTTONS.map(function (b) {
      var btn = el("button", {
        type: "button",
        className: "picker-item",
        "data-focusable": true,
        onClick: function () { if (onSelect) onSelect(b); }
      }, [
        el("span", { text: b.label }),
        b.keyCode ? el("span", { className: "tag muted", text: String(b.keyCode) }) : null
      ]);
      if (!first) first = btn;
      return btn;
    }));

    var cancelBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-ghost",
      "data-focusable": true,
      onClick: function () { if (onCancel) onCancel(); }
    }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog picker-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Choose Remote Button" })]),
      grid,
      el("div", { className: "m3-dialog-actions" }, [cancelBtn])
    ]));
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(first || cancelBtn, false);
  }

  function openUrlPrompt(binding, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var cur = (binding.target && binding.target.indexOf("url:") === 0) ? binding.target.slice(4) : "https://";
    var input = el("input", { type: "text", className: "m3-input", placeholder: "https://example.com", value: cur, "data-focusable": true });

    var saveBtn = el("button", {
      type: "button",
      className: "m3-btn m3-btn-primary",
      "data-focusable": true,
      onClick: function () {
        var u = input.value.trim();
        if (!u || (u.indexOf("http://") !== 0 && u.indexOf("https://") !== 0)) { Mercury.toast.show("Enter a valid http:// or https:// URL.", "warning"); return; }
        Mercury.keymap.setTarget(binding.keyId, "url:" + u, u);
        if (onPicked) onPicked({ id: "url:" + u, shortLabel: "Website", label: "Open " + u });
      }
    }, "Save");
    var cancelBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: function () { if (onPicked) onPicked(null); } }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [el("h3", { text: "Open Website" })]),
      el("div", { className: "form-field" }, [el("label", { text: "Website URL" }), input]),
      el("div", { className: "m3-dialog-actions" }, [cancelBtn, saveBtn])
    ]));
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(input, true);
  }

  function openActionPicker(binding, apps, onPicked) {
    var layer = document.getElementById("modal-layer");
    if (!layer) return;
    clear(layer);

    var first = null;
    var grid = el("div", { className: "picker-grid scroll-y" }, Mercury.keymap.TARGET_ACTIONS.map(function (opt) {
      var isActive = (opt.id === binding.target);
      var btn = el("button", {
        type: "button",
        className: "picker-item" + (isActive ? " active" : ""),
        "data-focusable": true,
        onClick: function () {
          if (opt.id === "pick_app") {
            openAppListPicker("Open App for " + binding.label, apps, function (app) {
              Mercury.keymap.setTarget(binding.keyId, "app:" + app.id, app.name || app.id);
              if (onPicked) onPicked({ id: "app:" + app.id, shortLabel: app.name || app.id, label: "Open " + (app.name || app.id) });
            }, function () {
              if (onPicked) onPicked(null);
            });
            return;
          }
          if (opt.id === "open_url") {
            openUrlPrompt(binding, onPicked);
            return;
          }
          Mercury.keymap.setTarget(binding.keyId, opt.id, opt.shortLabel);
          if (onPicked) onPicked(opt);
        }
      }, [el("span", { text: opt.label }), isActive ? el("i", { className: "fa-solid fa-check" }) : null]);
      if (isActive || !first) first = btn;
      return btn;
    }));

    var cancelBtn = el("button", { type: "button", className: "m3-btn m3-btn-ghost", "data-focusable": true, onClick: function () { if (onPicked) onPicked(null); } }, "Cancel");

    layer.appendChild(el("div", { className: "m3-dialog picker-dialog" }, [
      el("div", { className: "m3-dialog-header" }, [
        el("h3", { text: "Action for " + binding.label }),
        el("span", { className: "tag muted", text: binding.keyCode ? "Code " + binding.keyCode : "Any code" })
      ]),
      grid,
      el("div", { className: "m3-dialog-actions" }, [cancelBtn])
    ]));
    layer.classList.remove("hidden");
    Mercury.focus.setFocus(first || cancelBtn, false);
  }

  function startRedirectWizard(apps, onDone) {
    openAppListPicker("Step 1: When this app opens", apps, function (srcApp) {
      openAppListPicker("Step 2: Open this app instead", apps, function (dstApp) {
        if (srcApp.id === dstApp.id) {
          Mercury.toast.show("Choose two different apps.", "warning");
          if (onDone) onDone();
          return;
        }
        Mercury.bridge.send({
          action: "upsertRedirect",
          id: "",
          label: (srcApp.name || srcApp.id) + " -> " + (dstApp.name || dstApp.id),
          sourceAppId: srcApp.id,
          targetAppId: dstApp.id,
          enabled: true
        });
        if (onDone) onDone();
      }, onDone);
    }, onDone);
  }

  function render(container, ctx) {
    clear(container);
    var rdr = ctx.redirects || { enabled: false, status: "Paused", rules: [] };
    var rules = rdr.rules || [];
    var bindings = Mercury.keymap.getBindings();
    var root = el("div", { className: "stack" });

    // Section 1: App Redirect Watcher (:8001)
    var watchSwitch = el("button", {
      type: "button",
      className: "m3-switch",
      role: "switch",
      "aria-checked": rdr.enabled ? "true" : "false",
      "data-focusable": true,
      onClick: function () { Mercury.bridge.send({ action: "setRedirectEnabled", enabled: !rdr.enabled }); }
    });

    var rdrList = el("div", { className: "row-list" });
    if (!rules.length) {
      rdrList.appendChild(el("div", { className: "empty-line", text: "No app redirects yet. Pick a source and replacement app using Add Redirect." }));
    } else {
      for (var i = 0; i < rules.length; i++) {
        (function (r) {
          rdrList.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("div", { className: "list-row-title-line" }, [
                el("span", { className: "list-row-title", text: r.label }),
                el("span", { className: "tag " + (r.enabled ? "ok" : "muted"), text: r.enabled ? "Active" : "Paused" })
              ]),
              el("span", { className: "list-row-sub", text: r.sourceAppId + " -> " + r.targetAppId + (r.redirectCount ? " · " + r.redirectCount + " redirects" : "") })
            ]),
            el("div", { className: "list-row-actions" }, [
              el("button", { type: "button", className: "m3-switch", role: "switch", "aria-checked": r.enabled ? "true" : "false", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "toggleRedirect", id: r.id, enabled: !r.enabled }); } }),
              el("button", { type: "button", className: "m3-btn m3-btn-ghost m3-btn-sm", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "testRedirect", id: r.id }); } }, "Test"),
              el("button", { type: "button", className: "m3-icon-btn sm", title: "Delete", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "removeRedirect", id: r.id }); } }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(rules[i]);
      }
    }

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", {}, [
          el("div", { style: "display:flex;align-items:center;gap:0.75rem;" }, [
            el("h3", { className: "panel-title", text: "App Button Redirects" }),
            el("span", { className: "tag " + (rdr.enabled ? "ok" : "muted"), text: rdr.status || (rdr.enabled ? "Watching" : "Paused") })
          ]),
          el("p", { className: "panel-sub", text: "Closes the stock app launched by a remote button (port 8001) and opens your replacement app." })
        ]),
        el("div", { className: "list-row-actions" }, [
          watchSwitch,
          el("button", { type: "button", className: "m3-btn m3-btn-primary", "data-focusable": true, onClick: function () { ctx.startRedirectWizard(); } }, [el("i", { className: "fa-solid fa-plus" }), "Add Redirect"])
        ])
      ]),
      rdrList
    ]));

    // Section 2: Direct Key Bindings (empty by default, Bind Any Key OR Pick Button)
    var keyActions = [
      el("button", { type: "button", className: "m3-btn m3-btn-primary m3-btn-sm", "data-focusable": true, onClick: function () { ctx.startKeyCapture(); } }, [el("i", { className: "fa-solid fa-plus" }), "Bind Any Key"]),
      el("button", { type: "button", className: "m3-btn m3-btn-ghost m3-btn-sm", "data-focusable": true, onClick: function () { ctx.startButtonPicker(); } }, "Pick Button")
    ];
    if (bindings.length > 0) {
      keyActions.push(el("button", { type: "button", className: "m3-btn m3-btn-ghost m3-btn-sm", "data-focusable": true, onClick: function () { Mercury.keymap.resetDefaults(); render(container, ctx); } }, "Clear"));
    }

    var keyList = el("div", { className: "row-list" });
    if (!bindings.length) {
      keyList.appendChild(el("div", { className: "empty-line", text: "No buttons mapped yet. Press Bind Any Key or Pick Button to add one." }));
    } else {
      for (var k = 0; k < bindings.length; k++) {
        (function (b) {
          var target = Mercury.keymap.getTargetInfo(b.target, b.targetLabel);
          keyList.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("div", { className: "list-row-title-line" }, [
                el("span", { className: "list-row-title", text: b.label }),
                el("span", { className: "tag " + (b.target === "none" ? "muted" : "ok"), text: target.shortLabel })
              ]),
              el("span", { className: "list-row-sub", text: (b.keyCode ? "Code " + b.keyCode + " · " : "") + target.label })
            ]),
            el("div", { className: "list-row-actions" }, [
              el("button", { type: "button", className: "m3-btn m3-btn-sm", "data-focusable": true, onClick: function () { ctx.openActionPicker(b); } }, "Change"),
              el("button", { type: "button", className: "m3-icon-btn sm", title: "Remove", "data-focusable": true, onClick: function () { Mercury.keymap.removeBinding(b.keyId); render(container, ctx); } }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(bindings[k]);
      }
    }

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("h3", { className: "panel-title", text: "Button Bindings" }),
        el("div", { className: "list-row-actions" }, keyActions)
      ]),
      keyList
    ]));

    container.appendChild(root);
  }

  Mercury.views.mapper = {
    title: "Button Mapper",
    subtitle: "Redirect remote app buttons or bind keys to TV actions",
    render: render,
    startRedirectWizard: startRedirectWizard,
    openRemoteButtonPicker: openRemoteButtonPicker,
    openActionPicker: openActionPicker
  };
})();
