/* Connection Logs View — Clean Hairline Stream with Copy Support */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  var activeFilter = "ALL";
  var autoScroll = true;
  var FILTERS = ["ALL", "ALLOW", "BLOCK", "DROP", "APPROVE", "DISCONNECT", "INFO"];

  function tagCls(action) {
    if (action === "ALLOW" || action === "APPROVE") return "ok";
    if (action === "BLOCK") return "err";
    if (action === "DROP") return "warn";
    return "muted";
  }

  function render(container, ctx) {
    clear(container);
    var st = ctx.state || {};
    var logs = st.logs || [];

    var root = el("div", { className: "stack" });

    var chips = el("div", { className: "chips-row" }, FILTERS.map(function (f) {
      return el("button", {
        type: "button",
        className: "chip" + (activeFilter === f ? " active" : ""),
        "data-focusable": true,
        onClick: function () { activeFilter = f; render(container, ctx); }
      }, f === "ALL" ? "All" : f.charAt(0) + f.slice(1).toLowerCase());
    }));

    var actions = el("div", { className: "list-row-actions" }, [
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-ghost m3-btn-sm",
        "data-focusable": true,
        onClick: function () { autoScroll = !autoScroll; render(container, ctx); }
      }, autoScroll ? "Pause Scroll" : "Resume Scroll"),
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-ghost m3-btn-sm",
        "data-focusable": true,
        onClick: function () {
          var lines = logs.slice(-80).map(function (r) { return r.time + " [" + r.action + "] " + r.ip + " " + r.detail; }).join("\n");
          Mercury.dom.copyText(lines, function (ok) { Mercury.toast.show(ok ? "Copied recent logs" : "No logs copied", ok ? "ok" : "info"); });
        }
      }, "Copy"),
      el("button", {
        type: "button",
        className: "m3-btn m3-btn-danger m3-btn-sm",
        "data-focusable": true,
        onClick: function () { Mercury.bridge.send({ action: "clearLogs" }); }
      }, "Clear")
    ]);

    root.appendChild(el("div", { className: "logs-toolbar" }, [chips, actions]));

    var list = el("div", { className: "row-list scroll-y log-list", id: "logs-scroll-panel" });
    var filtered = logs.filter(function (e) { return activeFilter === "ALL" || e.action === activeFilter; });

    if (!filtered.length) {
      list.appendChild(el("div", { className: "empty-line", text: "No events matching this filter." }));
    } else {
      for (var i = 0; i < filtered.length; i++) {
        var r = filtered[i];
        list.appendChild(el("div", { className: "log-row" }, [
          el("span", { className: "log-time", text: r.time || "--:--:--" }),
          el("span", { className: "tag " + tagCls(r.action), text: r.action || "INFO" }),
          el("span", { className: "log-ip", text: r.ip || "—" }),
          el("span", { className: "log-detail", text: r.detail || "" })
        ]));
      }
    }

    root.appendChild(el("section", { className: "panel" }, [list]));
    container.appendChild(root);
    if (autoScroll) list.scrollTop = list.scrollHeight;
  }

  function appendLog(entry) {
    var panel = document.getElementById("logs-scroll-panel");
    if (!panel || !entry) return false;
    if (activeFilter !== "ALL" && entry.action !== activeFilter) return true;
    var empty = panel.querySelector(".empty-line");
    if (empty) empty.parentNode.removeChild(empty);
    panel.appendChild(el("div", { className: "log-row" }, [
      el("span", { className: "log-time", text: entry.time || "--:--:--" }),
      el("span", { className: "tag " + tagCls(entry.action), text: entry.action || "INFO" }),
      el("span", { className: "log-ip", text: entry.ip || "—" }),
      el("span", { className: "log-detail", text: entry.detail || "" })
    ]));
    if (autoScroll) panel.scrollTop = panel.scrollHeight;
    return true;
  }

  Mercury.views.logs = {
    title: "Logs",
    subtitle: "Live connection and access events",
    render: render,
    appendLog: appendLog
  };
})();
