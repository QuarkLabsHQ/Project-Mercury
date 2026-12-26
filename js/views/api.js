/* Mercury Local REST API View — Scoped Token Auth + On-TV Approval */
window.Mercury = window.Mercury || {};
Mercury.views = Mercury.views || {};

(function () {
  var el = Mercury.dom.el;
  var clear = Mercury.dom.clear;

  function render(container, ctx) {
    clear(container);
    var api = ctx.apiState || { running: false, port: 26105, popupOnRequest: true, totalRequests: 0, grants: [], pending: [] };
    var st = ctx.state || {};
    var ip = (st.localIps && st.localIps.length) ? st.localIps[0].ip : "<TV_IP>";
    var baseUrl = "http://" + ip + ":" + (api.port || 26105) + "/api/v1";
    var grants = api.grants || [];

    var root = el("div", { className: "stack" });

    root.appendChild(el("section", { className: "hero-strip" + (api.running ? " is-on" : "") }, [
      el("div", { className: "hero-state-block" }, [
        el("div", { className: "hero-status-line" }, [
          el("span", { className: "status-dot" + (api.running ? " on" : "") }),
          el("span", { text: api.running ? "API Listening" : "API Stopped" })
        ]),
        el("div", { className: "hero-address", text: ip + ":" + (api.port || 26105) }),
        el("div", { className: "hero-meta", text: (api.totalRequests || 0) + " requests · " + grants.length + " authorized client(s)" })
      ]),
      el("div", { className: "hero-actions" }, [
        el("button", {
          type: "button",
          className: api.running ? "m3-btn m3-btn-ghost" : "m3-btn m3-btn-primary",
          "data-focusable": true,
          onClick: function () { Mercury.bridge.send({ action: api.running ? "stopApi" : "startApi" }); }
        }, [el("i", { className: api.running ? "fa-solid fa-stop" : "fa-solid fa-play" }), api.running ? "Stop API" : "Start API"]),
        el("button", {
          type: "button",
          className: "m3-btn m3-btn-ghost",
          "data-focusable": true,
          onClick: function () { Mercury.dom.copyText(baseUrl, function (ok) { Mercury.toast.show(ok ? "Copied " + baseUrl : baseUrl, ok ? "ok" : "info"); }); }
        }, "Copy URL")
      ])
    ]));

    // Controls + Permission Popup toggle
    var portInput = el("input", { type: "number", className: "m3-input port-box", value: String(api.port || 26105), min: "1024", max: "65535", "data-focusable": true });
    root.appendChild(el("section", { className: "panel" }, [
      el("div", { className: "row-list" }, [
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "API Port" }),
            el("span", { className: "list-row-sub", text: "Distinct from SDB proxy port (default 26105)" })
          ]),
          el("div", { className: "list-row-actions" }, [
            portInput,
            el("button", { type: "button", className: "m3-btn m3-btn-sm", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "setApiPort", port: parseInt(portInput.value, 10) }); } }, "Save")
          ])
        ]),
        el("div", { className: "list-row" }, [
          el("div", { className: "list-row-left" }, [
            el("span", { className: "list-row-title", text: "Show Permission Popup" }),
            el("span", { className: "list-row-sub", text: "Prompt on TV whenever a new app or device requests API access" })
          ]),
          el("button", {
            type: "button",
            className: "m3-switch",
            role: "switch",
            "aria-checked": api.popupOnRequest ? "true" : "false",
            "data-focusable": true,
            onClick: function () { Mercury.bridge.send({ action: "setApiPopup", enabled: !api.popupOnRequest }); }
          })
        ])
      ])
    ]));

    // Authorized Clients
    var gList = el("div", { className: "row-list" });
    if (!grants.length) {
      gList.appendChild(el("div", { className: "empty-line", text: "No authorized API clients yet. Devices call POST /api/v1/auth/request to ask for permission." }));
    } else {
      for (var i = 0; i < grants.length; i++) {
        (function (g) {
          gList.appendChild(el("div", { className: "list-row" }, [
            el("div", { className: "list-row-left" }, [
              el("div", { className: "list-row-title-line" }, [
                el("span", { className: "list-row-title", text: g.name }),
                el("span", { className: "tag " + (g.enabled ? "ok" : "muted"), text: g.enabled ? "Allowed" : "Paused" })
              ]),
              el("span", { className: "list-row-sub", text: g.ip + " · scopes: " + g.scopes })
            ]),
            el("div", { className: "list-row-actions" }, [
              el("button", { type: "button", className: "m3-switch", role: "switch", "aria-checked": g.enabled ? "true" : "false", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "toggleApiGrant", token: g.token, enabled: !g.enabled }); } }),
              el("button", { type: "button", className: "m3-icon-btn sm", title: "Revoke", "data-focusable": true, onClick: function () { Mercury.bridge.send({ action: "revokeApiGrant", token: g.token }); } }, [el("i", { className: "fa-solid fa-trash" })])
            ])
          ]));
        })(grants[i]);
      }
    }
    root.appendChild(el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "Authorized Clients" }),
      gList
    ]));

    // Endpoints reference
    var endpoints = [
      ["GET /api/v1/health", "Public status & uptime"],
      ["POST /api/v1/auth/request", "Request token approval on TV"],
      ["GET /api/v1/auth/status?id=", "Poll approval & retrieve token"],
      ["GET /api/v1/system", "Tizen info, IPs, memory, storage"],
      ["GET /api/v1/apps", "List installed TV apps"],
      ["POST /api/v1/apps/launch", "Launch appId or open URL"],
      ["POST /api/v1/apps/close", "Close app via port 8001"],
      ["GET /api/v1/proxy", "SDB proxy state & sessions"],
      ["POST /api/v1/proxy/start|stop|kill", "Control SDB proxy"],
      ["GET|POST /api/v1/redirects", "Read or create redirect rules"],
      ["GET /api/v1/diagnostics", "Run probes & port scan"],
      ["POST /api/v1/power", "Request power off / restart"]
    ];
    root.appendChild(el("section", { className: "panel" }, [
      el("h3", { className: "panel-title", text: "REST Endpoints" }),
      el("div", { className: "two-col-even" }, endpoints.map(function (ep) {
        return el("div", { className: "kv-row" }, [
          el("span", { className: "kv-v", style: "text-align:left;font-size:0.96rem;", text: ep[0] }),
          el("span", { className: "kv-k", style: "font-size:0.92rem;", text: ep[1] })
        ]);
      }))
    ]));

    container.appendChild(root);
  }

  Mercury.views.api = {
    title: "Mercury API",
    subtitle: "Token-authenticated local REST API with on-TV permission popups",
    render: render
  };
})();
