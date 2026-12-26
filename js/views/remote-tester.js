/* Remote Keycode Tester — Physical TV Remote Monitor Only (No Digital Remote) */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var lastEvent = null;
  var history = [];

  function recordKey(info) {
    if (!info) return;
    lastEvent = {
      time: Mercury.dom.nowTimeSec(),
      keyName: info.keyName || "(unknown)",
      keyCode: info.keyCode !== undefined ? info.keyCode : 0,
      action: info.action || "unmapped",
      state: info.state || "down",
      source: info.source || "dom"
    };
    history.unshift(lastEvent);
    if (history.length > 24) history.pop();

    var kName = document.getElementById("rt-keyname");
    var kCode = document.getElementById("rt-keycode");
    var kAction = document.getElementById("rt-action");
    var kState = document.getElementById("rt-state");
    if (kName) kName.textContent = lastEvent.keyName;
    if (kCode) kCode.textContent = String(lastEvent.keyCode);
    if (kAction) kAction.textContent = lastEvent.action;
    if (kState) kState.textContent = lastEvent.state + " · " + lastEvent.source;

    var list = document.getElementById("rt-history-list");
    if (list) {
      renderHistoryRows(list);
    }
  }

  function renderHistoryRows(list) {
    clear(list);
    if (!history.length) {
      list.appendChild(el("div", {
        className: "empty-compact",
        text: "Press any button on your Samsung TV remote to inspect KeyPressedName, KeyCode, and normalized action."
      }));
      return;
    }
    for (var i = 0; i < history.length; i++) {
      var h = history[i];
      list.appendChild(el("div", { className: "key-history-row" }, [
        el("span", { style: "color:var(--md-sys-color-secondary);", text: h.time }),
        el("span", { style: "font-weight:700;font-variation-settings:'wght' 700;", text: h.keyName }),
        el("span", { style: "font-weight:700;font-variation-settings:'wght' 700;", text: String(h.keyCode) }),
        el("span", { className: "badge " + (h.action === "unmapped" ? "neutral" : "ok"), text: h.action }),
        el("span", { style: "color:var(--md-sys-color-on-surface-variant);", text: h.state + " · " + h.source })
      ]));
    }
  }

  function render(container) {
    clear(container);
    var root = el("div", { className: "remote-monitor" });

    var cur = lastEvent || { keyName: "—", keyCode: "—", action: "—", state: "waiting", source: "remote" };

    var heroCard = el("section", { className: "key-hero-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-wave-square" }), "Last Remote Key Event"]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-outlined m3-btn-sm",
          "data-focusable": true,
          onClick: function () {
            history = [];
            lastEvent = null;
            render(container);
          }
        }, [el("i", { className: "fa-solid fa-broom" }), "Clear History"])
      ]),
      el("div", { className: "key-hero-grid" }, [
        el("div", { className: "key-big-tile" }, [
          el("span", { className: "kv-label", text: "KeyPressedName" }),
          el("span", { className: "key-big-value", id: "rt-keyname", text: cur.keyName })
        ]),
        el("div", { className: "key-big-tile" }, [
          el("span", { className: "kv-label", text: "KeyCode" }),
          el("span", { className: "key-big-value", id: "rt-keycode", text: String(cur.keyCode) })
        ]),
        el("div", { className: "key-big-tile" }, [
          el("span", { className: "kv-label", text: "Normalized Action" }),
          el("span", { className: "key-big-value sub", id: "rt-action", text: cur.action })
        ]),
        el("div", { className: "key-big-tile" }, [
          el("span", { className: "kv-label", text: "Event State" }),
          el("span", { className: "key-big-value sub", id: "rt-state", text: cur.state + " · " + cur.source })
        ])
      ])
    ]);
    root.appendChild(heroCard);

    var histList = el("div", { className: "key-history-list scroll-y", id: "rt-history-list" });
    renderHistoryRows(histList);

    var histCard = el("section", { className: "hg-card" }, [
      el("div", { className: "hg-card-header" }, [
        el("h3", { className: "hg-card-title" }, [el("i", { className: "fa-solid fa-clock-rotate-left" }), "Recent Key Events"]),
        el("span", { className: "badge neutral", text: "160MS DEDUP" })
      ]),
      histList
    ]);
    root.appendChild(histCard);

    container.appendChild(root);
  }

  Mercury.views.remote = {
    title: "Remote Tester",
    subtitle: "Press any physical Samsung TV remote key to inspect its native event readout",
    render: render,
    recordKey: recordKey
  };
})();
