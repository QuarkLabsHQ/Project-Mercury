/* Physical Remote Keycode Tester — D-pad/OK navigate; color & Back keys captured only */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var lastEvent = null;
  var history = [];
  var totalCount = 0;

  function recordKey(info) {
    if (!info) return;
    totalCount += 1;
    lastEvent = {
      time: Mercury.dom.nowTimeSec(),
      keyName: info.keyName || "(unknown)",
      keyCode: info.keyCode !== undefined ? info.keyCode : 0,
      action: info.action || "unmapped",
      state: info.state || "down",
      source: info.source || "dom"
    };
    history.unshift(lastEvent);
    if (history.length > 30) history.pop();

    var kName = document.getElementById("rt-keyname");
    var kCode = document.getElementById("rt-keycode");
    var kAction = document.getElementById("rt-action");
    var kState = document.getElementById("rt-state");
    var kCount = document.getElementById("rt-count");
    if (kName) kName.textContent = lastEvent.keyName;
    if (kCode) kCode.textContent = String(lastEvent.keyCode);
    if (kAction) kAction.textContent = lastEvent.action;
    if (kState) kState.textContent = lastEvent.state + " · " + lastEvent.source;
    if (kCount) kCount.textContent = totalCount + " presses";

    var list = document.getElementById("rt-history-list");
    if (list) renderHistoryRows(list);
  }

  function renderHistoryRows(list) {
    clear(list);
    if (!history.length) {
      list.appendChild(el("div", {
        className: "empty-line",
        text: "Press any button on your TV remote. Color and Back keys are captured here without triggering shortcuts."
      }));
      return;
    }
    for (var i = 0; i < history.length; i++) {
      var h = history[i];
      list.appendChild(el("div", { className: "rt-hist-row" }, [
        el("span", { style: "color:var(--ink-muted);", text: h.time }),
        el("span", { style: "font-weight:700;font-variation-settings:'wght' 700;", text: h.keyName }),
        el("span", { style: "font-weight:650;font-variation-settings:'wght' 650;", text: String(h.keyCode) }),
        el("span", { className: "tag " + (h.action === "unmapped" ? "muted" : "ok"), text: h.action }),
        el("span", { style: "color:var(--ink-secondary);", text: h.state + " · " + h.source })
      ]));
    }
  }

  function render(container) {
    clear(container);
    var cur = lastEvent || { keyName: "—", keyCode: "—", action: "—", state: "waiting", source: "remote" };
    var root = el("div", { className: "stack" });

    root.appendChild(el("section", { className: "remote-hero" }, [
      el("div", { className: "rt-cell" }, [
        el("span", { className: "rt-lbl", text: "KeyPressedName" }),
        el("span", { className: "rt-val", id: "rt-keyname", text: cur.keyName })
      ]),
      el("div", { className: "rt-cell" }, [
        el("span", { className: "rt-lbl", text: "KeyCode" }),
        el("span", { className: "rt-val", id: "rt-keycode", text: String(cur.keyCode) })
      ]),
      el("div", { className: "rt-cell" }, [
        el("span", { className: "rt-lbl", text: "Action" }),
        el("span", { className: "rt-val mid", id: "rt-action", text: cur.action })
      ]),
      el("div", { className: "rt-cell" }, [
        el("span", { className: "rt-lbl", text: "State / Source" }),
        el("span", { className: "rt-val mid", id: "rt-state", text: cur.state + " · " + cur.source })
      ])
    ]));

    var list = el("div", { className: "row-list scroll-y", style: "max-height:24rem;", id: "rt-history-list" });
    renderHistoryRows(list);

    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "panel-head" }, [
        el("div", { style: "display:flex;align-items:center;gap:0.75rem;" }, [
          el("h3", { className: "panel-title", text: "Recent Key Events" }),
          el("span", { className: "tag muted", id: "rt-count", text: totalCount + " presses" })
        ]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-ghost m3-btn-sm",
          "data-focusable": true,
          onClick: function () {
            history = [];
            lastEvent = null;
            totalCount = 0;
            render(container);
          }
        }, "Clear")
      ]),
      list
    ]));

    container.appendChild(root);
  }

  Mercury.views.remote = {
    title: "Remote Tester",
    subtitle: "Color & Back keys are captured here — use D-pad + OK to navigate",
    render: render,
    recordKey: recordKey
  };
})();
