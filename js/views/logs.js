/* Live Connection Logs View */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var activeFilter = "ALL";
  var autoScroll = true;

  var FILTERS = ["ALL", "ALLOW", "BLOCK", "DROP", "DISCONNECT", "APPROVE", "INFO"];

  function badgeClass(action) {
    if (action === "ALLOW" || action === "APPROVE") return "ok";
    if (action === "BLOCK") return "error";
    if (action === "DROP") return "warn";
    return "neutral";
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var logs = st.logs || [];

    var root = el("div", {});

    var chips = el("div", { className: "chips-row" }, FILTERS.map(function (f) {
      return el("button", {
        type: "button",
        className: "m3-chip" + (activeFilter === f ? " active" : ""),
        "data-focusable": true,
        onClick: function () {
          activeFilter = f;
          render(container, ctx);
        }
      }, f);
    }));

    var actions = el("div", { className: "hg-row-actions" }, [
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-tonal m3-btn-sm",
        "data-focusable": true,
        onClick: function () {
          autoScroll = !autoScroll;
          render(container, ctx);
        }
      }, [
        el("i", { className: autoScroll ? "fa-solid fa-arrow-down-short-wide" : "fa-solid fa-pause" }),
        autoScroll ? "Live Scroll: On" : "Live Scroll: Paused"
      ]),
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-outlined m3-btn-sm",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "clearLogs" }); }
      }, [el("i", { className: "fa-solid fa-broom" }), "Clear"])
    ]);

    root.appendChild(el("div", { className: "logs-toolbar" }, [chips, actions]));

    var panel = el("div", { className: "logs-panel scroll-y", id: "logs-scroll-panel" });
    var filtered = logs.filter(function (entry) {
      return activeFilter === "ALL" || entry.action === activeFilter;
    });

    if (!filtered.length) {
      panel.appendChild(el("div", {
        className: "empty-compact",
        text: "No log entries match filter: " + activeFilter
      }));
    } else {
      for (var i = 0; i < filtered.length; i++) {
        var row = filtered[i];
        panel.appendChild(el("div", { className: "log-line" }, [
          el("span", { className: "log-time", text: row.time || "--:--:--" }),
          el("span", { className: "badge " + badgeClass(row.action), text: row.action || "INFO" }),
          el("span", { className: "log-ip", text: row.ip || "-" }),
          el("span", { className: "log-detail", text: row.detail || "" })
        ]));
      }
    }

    root.appendChild(panel);
    container.appendChild(root);

    if (autoScroll) {
      panel.scrollTop = panel.scrollHeight;
    }
  }

  function appendLog(entry) {
    var panel = document.getElementById("logs-scroll-panel");
    if (!panel || !entry) return false;
    if (activeFilter !== "ALL" && entry.action !== activeFilter) return true;
    var empty = panel.querySelector(".empty-compact");
    if (empty) empty.parentNode.removeChild(empty);

    panel.appendChild(el("div", { className: "log-line" }, [
      el("span", { className: "log-time", text: entry.time || "--:--:--" }),
      el("span", { className: "badge " + badgeClass(entry.action), text: entry.action || "INFO" }),
      el("span", { className: "log-ip", text: entry.ip || "-" }),
      el("span", { className: "log-detail", text: entry.detail || "" })
    ]));
    if (autoScroll) panel.scrollTop = panel.scrollHeight;
    return true;
  }

  Mercury.views.logs = {
    title: "Connection Logs",
    subtitle: "Live scrolling stream of ALLOW, BLOCK, DROP, APPROVE, and DISCONNECT events",
    render: render,
    appendLog: appendLog
  };
})();
