using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ProjectMercury
{
    public sealed class ApiClientGrant
    {
        public string Token { get; set; }
        public string Name { get; set; }
        public string Ip { get; set; }
        public string Scopes { get; set; } // comma-separated: read,apps,proxy,remote,power,system
        public bool Enabled { get; set; }
        public string CreatedAtUtc { get; set; }
        public string LastUsedUtc { get; set; }
    }

    internal sealed class ApiPendingRequest
    {
        public string RequestId;
        public string Name;
        public string Ip;
        public string Scopes;
        public string Status; // pending | allowed | denied
        public string Token;
        public string RequestedAt;
    }

    /// <summary>
    /// Mercury Local HTTP/1.1 JSON API Server (default port 26105, LAN-only RFC1918).
    /// Provides richer control than raw SDB: app listing/launch/close, proxy &amp; device control,
    /// redirect rules, diagnostics, logs, remote key dispatch, and power actions — all gated
    /// behind explicit on-TV user approval with token + scoped permissions.
    /// Compatible with tizen40, tizen50, tizen60, net6.0-tizen8.0, net6.0-tizen9.0, net8.0-tizen.
    /// </summary>
    public sealed class MercuryApiServer : IDisposable
    {
        public const int DefaultPort = 26105;

        private readonly object _lock = new object();
        private readonly string _configPath;
        private readonly SdbProxyServer _proxy;
        private readonly AppRedirectWatcher _watcher;
        private readonly Func<string> _systemInfoProvider;
        private readonly Action<string> _launchApp;
        private readonly Action<string> _openUrl;
        private readonly Action<string, string, string> _logCallback;

        private readonly List<ApiClientGrant> _grants = new List<ApiClientGrant>();
        private readonly Dictionary<string, ApiPendingRequest> _pending = new Dictionary<string, ApiPendingRequest>(StringComparer.Ordinal);
        private readonly HttpClient _http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };

        private TcpListener _listener;
        private CancellationTokenSource _cts;
        private bool _running;
        private int _port = DefaultPort;
        private bool _popupOnRequest = true;
        private string _lastError = "";
        private int _nextReqId = 1;
        private long _totalRequests;
        private DateTime? _startedAtUtc;

        public event Action<string> StateChanged;
        public event Action<string> PermissionRequested;

        public bool IsRunning { get { lock (_lock) return _running; } }
        public int Port { get { lock (_lock) return _port; } }

        public MercuryApiServer(
            string dataDir,
            SdbProxyServer proxy,
            AppRedirectWatcher watcher,
            Func<string> systemInfoProvider,
            Action<string> launchApp,
            Action<string> openUrl,
            Action<string, string, string> logCallback)
        {
            if (string.IsNullOrEmpty(dataDir)) dataDir = Path.GetTempPath();
            try { if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir); } catch { }
            _configPath = Path.Combine(dataDir, "mercury-api.json");
            _proxy = proxy;
            _watcher = watcher;
            _systemInfoProvider = systemInfoProvider;
            _launchApp = launchApp;
            _openUrl = openUrl;
            _logCallback = logCallback;
            LoadConfig();
        }

        public bool Start(out string error)
        {
            error = "";
            TcpListener listener = null;
            CancellationTokenSource cts = null;
            int port;
            lock (_lock)
            {
                if (_running) return true;
                port = _port;
                _lastError = "";
            }
            if (port < 1024 || port > 65535 || port == _proxy.ListenPort || port == _proxy.UpstreamPort)
            {
                error = "Choose a distinct API port (1024–65535).";
                lock (_lock) { _lastError = error; }
                RaiseStateChanged();
                return false;
            }
            try
            {
                cts = new CancellationTokenSource();
                listener = new TcpListener(IPAddress.Any, port);
                try { listener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true); } catch { }
                listener.Start(32);
            }
            catch (Exception ex)
            {
                error = "API bind failed on :" + port.ToString(CultureInfo.InvariantCulture) + ": " + ex.Message;
                try { if (listener != null) listener.Stop(); } catch { }
                try { if (cts != null) cts.Dispose(); } catch { }
                lock (_lock) { _lastError = error; }
                RaiseStateChanged();
                return false;
            }

            lock (_lock)
            {
                _listener = listener;
                _cts = cts;
                _running = true;
                _startedAtUtc = DateTime.UtcNow;
            }
            Log("INFO", "-", "Mercury API listening on 0.0.0.0:" + port.ToString(CultureInfo.InvariantCulture) + ".");
            RaiseStateChanged();
            var ignored = Task.Run(() => AcceptLoopAsync(listener, cts.Token));
            return true;
        }

        public void Stop()
        {
            TcpListener listener;
            CancellationTokenSource cts;
            bool wasRunning;
            lock (_lock)
            {
                wasRunning = _running;
                _running = false;
                _startedAtUtc = null;
                listener = _listener;
                cts = _cts;
                _listener = null;
                _cts = null;
            }
            try { if (cts != null) cts.Cancel(); } catch { }
            try { if (listener != null) listener.Stop(); } catch { }
            try { if (cts != null) cts.Dispose(); } catch { }
            if (wasRunning) Log("INFO", "-", "Mercury API stopped.");
            RaiseStateChanged();
        }

        public bool SetPort(int port, out string error)
        {
            error = "";
            if (port < 1024 || port > 65535 || port == _proxy.ListenPort || port == _proxy.UpstreamPort)
            {
                error = "API port must be 1024–65535 and not conflict with proxy or upstream port.";
                return false;
            }
            bool wasRunning;
            lock (_lock)
            {
                _port = port;
                wasRunning = _running;
                SaveConfigLocked();
            }
            if (wasRunning)
            {
                Stop();
                return Start(out error);
            }
            RaiseStateChanged();
            return true;
        }

        public void SetPopupOnRequest(bool enabled)
        {
            lock (_lock)
            {
                _popupOnRequest = enabled;
                SaveConfigLocked();
            }
            RaiseStateChanged();
        }

        public void ResolvePermission(string requestId, string decision, string scopes)
        {
            ApiPendingRequest req = null;
            lock (_lock)
            {
                if (!_pending.TryGetValue(requestId, out req)) return;
                if (decision == "allow_always" || decision == "allow_once")
                {
                    string token = GenerateToken();
                    req.Token = token;
                    req.Status = "allowed";
                    req.Scopes = string.IsNullOrWhiteSpace(scopes) ? req.Scopes : scopes.Trim();
                    _grants.Add(new ApiClientGrant
                    {
                        Token = token,
                        Name = req.Name,
                        Ip = req.Ip,
                        Scopes = req.Scopes,
                        Enabled = true,
                        CreatedAtUtc = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture),
                        LastUsedUtc = ""
                    });
                    if (decision == "allow_always") SaveConfigLocked();
                    Log("APPROVE", req.Ip, "API client approved: " + req.Name + " (" + req.Scopes + ").");
                }
                else
                {
                    req.Status = "denied";
                    Log("BLOCK", req.Ip, "API client denied: " + req.Name + ".");
                }
            }
            RaiseStateChanged();
        }

        public bool ToggleGrant(string token, bool enabled)
        {
            lock (_lock)
            {
                for (int i = 0; i < _grants.Count; i++)
                {
                    if (_grants[i].Token == token)
                    {
                        _grants[i].Enabled = enabled;
                        SaveConfigLocked();
                        RaiseStateChanged();
                        return true;
                    }
                }
            }
            return false;
        }

        public bool RevokeGrant(string token)
        {
            bool removed = false;
            lock (_lock)
            {
                for (int i = _grants.Count - 1; i >= 0; i--)
                {
                    if (_grants[i].Token == token)
                    {
                        _grants.RemoveAt(i);
                        removed = true;
                    }
                }
                if (removed) SaveConfigLocked();
            }
            if (removed)
            {
                Log("INFO", "-", "Revoked API client token.");
                RaiseStateChanged();
            }
            return removed;
        }

        public void ClearGrants()
        {
            lock (_lock)
            {
                _grants.Clear();
                _pending.Clear();
                SaveConfigLocked();
            }
            Log("INFO", "-", "Cleared all API client permissions.");
            RaiseStateChanged();
        }

        private async Task AcceptLoopAsync(TcpListener listener, CancellationToken ct)
        {
            while (!ct.IsCancellationRequested)
            {
                TcpClient client = null;
                try { client = await listener.AcceptTcpClientAsync().ConfigureAwait(false); }
                catch { if (ct.IsCancellationRequested) break; continue; }
                var c = client;
                var ignored = Task.Run(() => HandleHttpClientAsync(c, ct));
            }
        }

        private async Task HandleHttpClientAsync(TcpClient client, CancellationToken ct)
        {
            string ip = "unknown";
            try
            {
                var rep = client.Client.RemoteEndPoint as IPEndPoint;
                if (rep != null)
                {
                    var addr = rep.Address;
                    if (addr.IsIPv4MappedToIPv6) addr = addr.MapToIPv4();
                    ip = addr.ToString();
                    if (!IPAddress.IsLoopback(addr) && !SdbProxyServer.IsRfc1918PrivateIpv4(addr))
                    {
                        await WriteHttpAsync(client, 403, "{\"error\":\"lan_only\"}").ConfigureAwait(false);
                        return;
                    }
                }

                var stream = client.GetStream();
                var req = await ReadHttpRequestAsync(stream, ct).ConfigureAwait(false);
                if (req == null) return;

                Interlocked.Increment(ref _totalRequests);

                if (req.Method == "OPTIONS")
                {
                    await WriteHttpAsync(client, 204, "").ConfigureAwait(false);
                    return;
                }

                // Public endpoints (no token needed)
                if (req.Path == "/api/v1/health" && req.Method == "GET")
                {
                    int up = 0;
                    lock (_lock) { if (_startedAtUtc.HasValue) up = (int)Math.Max(0, (DateTime.UtcNow - _startedAtUtc.Value).TotalSeconds); }
                    await WriteHttpAsync(client, 200, "{\"ok\":true,\"service\":\"mercury-api\",\"version\":\"1.0\",\"uptimeSec\":" + up + ",\"authRequired\":true}").ConfigureAwait(false);
                    return;
                }

                if (req.Path == "/api/v1/auth/request" && req.Method == "POST")
                {
                    string name = SdbProxyServer.ExtractJsonString(req.Body, "name") ?? ("Client " + ip);
                    string scopes = SdbProxyServer.ExtractJsonString(req.Body, "scopes") ?? "read,apps,proxy,remote,system";
                    if (name.Length > 48) name = name.Substring(0, 48);
                    var pending = new ApiPendingRequest
                    {
                        RequestId = "api-" + Interlocked.Increment(ref _nextReqId).ToString(CultureInfo.InvariantCulture),
                        Name = name,
                        Ip = ip,
                        Scopes = scopes,
                        Status = "pending",
                        Token = "",
                        RequestedAt = DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture)
                    };
                    bool notify;
                    lock (_lock)
                    {
                        _pending[pending.RequestId] = pending;
                        notify = _popupOnRequest;
                    }
                    Log("INFO", ip, "API permission requested by " + name + " (" + scopes + ").");
                    if (notify && PermissionRequested != null)
                    {
                        try { PermissionRequested(BuildPendingJson(pending)); } catch { }
                    }
                    RaiseStateChanged();
                    await WriteHttpAsync(client, 202, "{\"requestId\":\"" + SdbProxyServer.EscapeJson(pending.RequestId) + "\",\"status\":\"pending\"}").ConfigureAwait(false);
                    return;
                }

                if (req.Path == "/api/v1/auth/status" && req.Method == "GET")
                {
                    string id = GetQueryParam(req.Query, "id");
                    ApiPendingRequest p = null;
                    lock (_lock) { if (!string.IsNullOrEmpty(id)) _pending.TryGetValue(id, out p); }
                    if (p == null)
                    {
                        await WriteHttpAsync(client, 404, "{\"error\":\"not_found\"}").ConfigureAwait(false);
                        return;
                    }
                    if (p.Status == "allowed")
                    {
                        await WriteHttpAsync(client, 200, "{\"status\":\"allowed\",\"token\":\"" + SdbProxyServer.EscapeJson(p.Token) + "\",\"scopes\":\"" + SdbProxyServer.EscapeJson(p.Scopes) + "\"}").ConfigureAwait(false);
                    }
                    else
                    {
                        await WriteHttpAsync(client, 200, "{\"status\":\"" + SdbProxyServer.EscapeJson(p.Status) + "\"}").ConfigureAwait(false);
                    }
                    return;
                }

                // All other endpoints require a valid approved token
                string token = "";
                req.Headers.TryGetValue("x-mercury-token", out token);
                if (string.IsNullOrEmpty(token))
                {
                    string auth = "";
                    req.Headers.TryGetValue("authorization", out auth);
                    if (!string.IsNullOrEmpty(auth) && auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                        token = auth.Substring(7).Trim();
                }

                ApiClientGrant grant = FindGrant(token);
                if (grant == null || !grant.Enabled)
                {
                    await WriteHttpAsync(client, 401, "{\"error\":\"unauthorized\",\"hint\":\"POST /api/v1/auth/request to request TV approval\"}").ConfigureAwait(false);
                    return;
                }
                lock (_lock) { grant.LastUsedUtc = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture); }

                var result = await RouteAuthedAsync(req, grant, ip).ConfigureAwait(false);
                await WriteHttpAsync(client, result.Status, result.Body).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                try { await WriteHttpAsync(client, 500, "{\"error\":\"" + SdbProxyServer.EscapeJson(ex.Message) + "\"}").ConfigureAwait(false); } catch { }
            }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private struct RouteResult
        {
            public int Status;
            public string Body;
            public RouteResult(int status, string body) { Status = status; Body = body; }
        }

        private async Task<RouteResult> RouteAuthedAsync(SimpleHttpRequest req, ApiClientGrant grant, string ip)
        {
            string p = req.Path;
            string m = req.Method;

            if (p == "/api/v1/system" && m == "GET")
            {
                if (!HasScope(grant, "system") && !HasScope(grant, "read")) return Err(403, "missing_scope:system");
                return new RouteResult(200, _systemInfoProvider != null ? _systemInfoProvider() : "{}");
            }
            if (p == "/api/v1/apps" && m == "GET")
            {
                if (!HasScope(grant, "apps") && !HasScope(grant, "read")) return Err(403, "missing_scope:apps");
                return new RouteResult(200, GetInstalledAppsJson());
            }
            if (p == "/api/v1/apps/launch" && m == "POST")
            {
                if (!HasScope(grant, "apps")) return Err(403, "missing_scope:apps");
                string url = SdbProxyServer.ExtractJsonString(req.Body, "url");
                string appId = SdbProxyServer.ExtractJsonString(req.Body, "appId");
                if (!string.IsNullOrEmpty(url)) { if (_openUrl != null) _openUrl(url); return new RouteResult(200, "{\"ok\":true,\"url\":\"" + SdbProxyServer.EscapeJson(url) + "\"}"); }
                if (!string.IsNullOrEmpty(appId)) { if (_launchApp != null) _launchApp(appId); return new RouteResult(200, "{\"ok\":true,\"appId\":\"" + SdbProxyServer.EscapeJson(appId) + "\"}"); }
                return Err(400, "missing_appId_or_url");
            }
            if (p == "/api/v1/apps/close" && m == "POST")
            {
                if (!HasScope(grant, "apps")) return Err(403, "missing_scope:apps");
                string appId = SdbProxyServer.ExtractJsonString(req.Body, "appId");
                if (string.IsNullOrEmpty(appId)) return Err(400, "missing_appId");
                bool closed = await CloseAppViaRestAsync(appId).ConfigureAwait(false);
                return new RouteResult(200, "{\"ok\":" + (closed ? "true" : "false") + ",\"appId\":\"" + SdbProxyServer.EscapeJson(appId) + "\"}");
            }
            if (p == "/api/v1/apps/state" && m == "GET")
            {
                if (!HasScope(grant, "apps") && !HasScope(grant, "read")) return Err(403, "missing_scope:apps");
                string appId = GetQueryParam(req.Query, "id");
                if (string.IsNullOrEmpty(appId)) return Err(400, "missing_id");
                string body = await GetAppStateViaRestAsync(appId).ConfigureAwait(false);
                return new RouteResult(200, body);
            }
            if (p == "/api/v1/proxy" && m == "GET")
            {
                if (!HasScope(grant, "proxy") && !HasScope(grant, "read")) return Err(403, "missing_scope:proxy");
                return new RouteResult(200, _proxy.GetStateJson());
            }
            if (p == "/api/v1/proxy/start" && m == "POST")
            {
                if (!HasScope(grant, "proxy")) return Err(403, "missing_scope:proxy");
                string err;
                bool ok = _proxy.Start(out err);
                return new RouteResult(ok ? 200 : 400, ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"" + SdbProxyServer.EscapeJson(err) + "\"}");
            }
            if (p == "/api/v1/proxy/stop" && m == "POST")
            {
                if (!HasScope(grant, "proxy")) return Err(403, "missing_scope:proxy");
                _proxy.Stop("Stopped via Mercury API (" + grant.Name + ").");
                return new RouteResult(200, "{\"ok\":true}");
            }
            if (p == "/api/v1/proxy/kill" && m == "POST")
            {
                if (!HasScope(grant, "proxy")) return Err(403, "missing_scope:proxy");
                int n = _proxy.KillAllSessions();
                return new RouteResult(200, "{\"ok\":true,\"disconnected\":" + n.ToString(CultureInfo.InvariantCulture) + "}");
            }
            if (p == "/api/v1/redirects" && m == "GET")
            {
                if (!HasScope(grant, "apps") && !HasScope(grant, "read")) return Err(403, "missing_scope:apps");
                return new RouteResult(200, _watcher.GetStateJson());
            }
            if (p == "/api/v1/redirects" && m == "POST")
            {
                if (!HasScope(grant, "apps")) return Err(403, "missing_scope:apps");
                string err;
                bool ok = _watcher.UpsertRule(
                    SdbProxyServer.ExtractJsonString(req.Body, "id"),
                    SdbProxyServer.ExtractJsonString(req.Body, "label"),
                    SdbProxyServer.ExtractJsonString(req.Body, "sourceAppId"),
                    SdbProxyServer.ExtractJsonString(req.Body, "targetAppId"),
                    SdbProxyServer.ExtractJsonBool(req.Body, "enabled", true),
                    out err);
                return new RouteResult(ok ? 200 : 400, ok ? _watcher.GetStateJson() : "{\"error\":\"" + SdbProxyServer.EscapeJson(err) + "\"}");
            }
            if (p == "/api/v1/diagnostics" && m == "GET")
            {
                if (!HasScope(grant, "system") && !HasScope(grant, "read")) return Err(403, "missing_scope:system");
                string diag = await SdbProxyServer.RunDiagnosticsAsync(_proxy.UpstreamHost, _proxy.UpstreamPort, _proxy.ListenPort).ConfigureAwait(false);
                return new RouteResult(200, diag);
            }
            if (p == "/api/v1/power" && m == "POST")
            {
                if (!HasScope(grant, "power")) return Err(403, "missing_scope:power");
                string act = SdbProxyServer.ExtractJsonString(req.Body, "action") ?? "";
                bool ok = SendPowerCommand(act == "restart");
                return new RouteResult(200, "{\"ok\":" + (ok ? "true" : "false") + ",\"action\":\"" + SdbProxyServer.EscapeJson(act) + "\"}");
            }
            return Err(404, "not_found");
        }

        private static RouteResult Err(int code, string msg)
        {
            return new RouteResult(code, "{\"error\":\"" + SdbProxyServer.EscapeJson(msg) + "\"}");
        }

        private async Task<bool> CloseAppViaRestAsync(string appId)
        {
            try
            {
                string url = "http://127.0.0.1:8001/api/v2/applications/" + Uri.EscapeDataString(appId);
                using (var req = new HttpRequestMessage(HttpMethod.Delete, url))
                using (var res = await _http.SendAsync(req).ConfigureAwait(false))
                {
                    return (int)res.StatusCode >= 200 && (int)res.StatusCode < 300;
                }
            }
            catch { return false; }
        }

        private async Task<string> GetAppStateViaRestAsync(string appId)
        {
            try
            {
                string url = "http://127.0.0.1:8001/api/v2/applications/" + Uri.EscapeDataString(appId);
                using (var res = await _http.GetAsync(url).ConfigureAwait(false))
                {
                    string body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                    return string.IsNullOrWhiteSpace(body) ? "{\"httpStatus\":" + (int)res.StatusCode + "}" : body;
                }
            }
            catch (Exception ex) { return "{\"error\":\"" + SdbProxyServer.EscapeJson(ex.Message) + "\"}"; }
        }

        /// <summary>
        /// Lists installed TV apps via safe reflection on Tizen.Applications.ApplicationManager,
        /// merged with common Samsung TV apps so the UI App Picker is always useful.
        /// </summary>
        public static string GetInstalledAppsJson()
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var sb = new StringBuilder(2048);
            sb.Append("[");
            int count = 0;

            try
            {
                var asms = AppDomain.CurrentDomain.GetAssemblies();
                Type mgrType = null;
                for (int i = 0; i < asms.Length; i++)
                {
                    mgrType = asms[i].GetType("Tizen.Applications.ApplicationManager");
                    if (mgrType != null) break;
                }
                if (mgrType != null)
                {
                    var meth = mgrType.GetMethod("GetInstalledApplications", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null);
                    if (meth != null)
                    {
                        var res = meth.Invoke(null, null) as System.Collections.IEnumerable;
                        if (res != null)
                        {
                            foreach (var item in res)
                            {
                                if (item == null) continue;
                                var t = item.GetType();
                                string id = GetPropStr(t, item, "ApplicationId");
                                string label = GetPropStr(t, item, "Label");
                                string pkg = GetPropStr(t, item, "PackageId");
                                if (string.IsNullOrWhiteSpace(id) || seen.Contains(id)) continue;
                                seen.Add(id);
                                if (string.IsNullOrWhiteSpace(label)) label = id;
                                if (count++ > 0) sb.Append(",");
                                sb.Append("{\"id\":\"").Append(SdbProxyServer.EscapeJson(id))
                                  .Append("\",\"name\":\"").Append(SdbProxyServer.EscapeJson(label))
                                  .Append("\",\"packageId\":\"").Append(SdbProxyServer.EscapeJson(pkg))
                                  .Append("\",\"installed\":true}");
                                if (count >= 120) break;
                            }
                        }
                    }
                }
            }
            catch { }

            // Ensure common Samsung TV apps are available even if platform restricts enumeration
            string[,] presets = new string[,]
            {
                { "xvvl3S1TT1.TizenTubeStandalone", "TizenTube" },
                { "111299001912", "YouTube (Stock)" },
                { "9Ur5IzDKqV.TizenYouTube", "YouTube" },
                { "11101200001", "Netflix (Stock)" },
                { "3201512006785", "Prime Video (Stock)" },
                { "3201901017640", "Disney+ (Stock)" },
                { "com.apple.appletv", "Apple TV" },
                { "org.tizen.tvplus", "Samsung TV Plus" },
                { "org.tizen.browser", "Web Browser" },
                { "com.samsung.tv.settings", "TV Settings" },
                { "com.samsung.tv.source", "Source / Inputs" },
                { "com.samsung.tv.store", "Samsung Apps" },
                { "com.samsung.tv.home", "Smart Hub / Home" }
            };
            for (int i = 0; i < presets.GetLength(0); i++)
            {
                string id = presets[i, 0];
                string nm = presets[i, 1];
                if (seen.Contains(id)) continue;
                seen.Add(id);
                if (count++ > 0) sb.Append(",");
                sb.Append("{\"id\":\"").Append(SdbProxyServer.EscapeJson(id))
                  .Append("\",\"name\":\"").Append(SdbProxyServer.EscapeJson(nm))
                  .Append("\",\"packageId\":\"\",\"installed\":false}");
            }
            sb.Append("]");
            return sb.ToString();
        }

        private static string GetPropStr(Type t, object obj, string name)
        {
            try
            {
                var p = t.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
                var v = p != null ? p.GetValue(obj, null) : null;
                return v != null ? v.ToString() : "";
            }
            catch { return ""; }
        }

        public static bool SendPowerCommand(bool restart)
        {
            // Attempt Tizen.System.Power via reflection (requires platform/power privilege on retail TVs)
            try
            {
                var asms = AppDomain.CurrentDomain.GetAssemblies();
                Type t = null;
                for (int i = 0; i < asms.Length; i++)
                {
                    t = asms[i].GetType("Tizen.System.Power");
                    if (t != null) break;
                }
                if (t != null)
                {
                    var mName = restart ? "Reboot" : "RequestLock";
                    var m = t.GetMethod(mName, BindingFlags.Public | BindingFlags.Static);
                    if (m != null && restart)
                    {
                        m.Invoke(null, new object[] { "mercury" });
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private ApiClientGrant FindGrant(string token)
        {
            if (string.IsNullOrEmpty(token)) return null;
            lock (_lock)
            {
                for (int i = 0; i < _grants.Count; i++)
                {
                    if (_grants[i].Token == token) return _grants[i];
                }
            }
            return null;
        }

        private static bool HasScope(ApiClientGrant grant, string scope)
        {
            if (grant == null || string.IsNullOrEmpty(grant.Scopes)) return false;
            var parts = grant.Scopes.Split(',');
            for (int i = 0; i < parts.Length; i++)
            {
                string s = parts[i].Trim();
                if (s == "*" || string.Equals(s, scope, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        public string GetStateJson()
        {
            var sb = new StringBuilder(1024);
            lock (_lock)
            {
                sb.Append("{\"running\":").Append(_running ? "true" : "false")
                  .Append(",\"port\":").Append(_port.ToString(CultureInfo.InvariantCulture))
                  .Append(",\"popupOnRequest\":").Append(_popupOnRequest ? "true" : "false")
                  .Append(",\"totalRequests\":").Append(Interlocked.Read(ref _totalRequests).ToString(CultureInfo.InvariantCulture))
                  .Append(",\"lastError\":\"").Append(SdbProxyServer.EscapeJson(_lastError)).Append("\"");

                sb.Append(",\"grants\":[");
                for (int i = 0; i < _grants.Count; i++)
                {
                    var g = _grants[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"token\":\"").Append(SdbProxyServer.EscapeJson(g.Token))
                      .Append("\",\"name\":\"").Append(SdbProxyServer.EscapeJson(g.Name))
                      .Append("\",\"ip\":\"").Append(SdbProxyServer.EscapeJson(g.Ip))
                      .Append("\",\"scopes\":\"").Append(SdbProxyServer.EscapeJson(g.Scopes))
                      .Append("\",\"enabled\":").Append(g.Enabled ? "true" : "false")
                      .Append(",\"lastUsedUtc\":\"").Append(SdbProxyServer.EscapeJson(g.LastUsedUtc)).Append("\"}");
                }
                sb.Append("]");

                sb.Append(",\"pending\":[");
                int pi = 0;
                foreach (var p in _pending.Values)
                {
                    if (p.Status != "pending") continue;
                    if (pi++ > 0) sb.Append(",");
                    sb.Append(BuildPendingJson(p));
                }
                sb.Append("]}");
            }
            return sb.ToString();
        }

        private static string BuildPendingJson(ApiPendingRequest p)
        {
            return "{\"requestId\":\"" + SdbProxyServer.EscapeJson(p.RequestId) +
                   "\",\"name\":\"" + SdbProxyServer.EscapeJson(p.Name) +
                   "\",\"ip\":\"" + SdbProxyServer.EscapeJson(p.Ip) +
                   "\",\"scopes\":\"" + SdbProxyServer.EscapeJson(p.Scopes) +
                   "\",\"requestedAt\":\"" + SdbProxyServer.EscapeJson(p.RequestedAt) + "\"}";
        }

        private static string GenerateToken()
        {
            var bytes = new byte[18];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            var sb = new StringBuilder(bytes.Length * 2);
            for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2", CultureInfo.InvariantCulture));
            return sb.ToString();
        }

        private sealed class SimpleHttpRequest
        {
            public string Method;
            public string Path;
            public string Query;
            public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public string Body = "";
        }

        private static async Task<SimpleHttpRequest> ReadHttpRequestAsync(NetworkStream stream, CancellationToken ct)
        {
            var buf = new byte[16384];
            var ms = new MemoryStream();
            int headerEnd = -1;
            while (headerEnd < 0 && ms.Length < 32768)
            {
                int n = await stream.ReadAsync(buf, 0, buf.Length, ct).ConfigureAwait(false);
                if (n <= 0) return null;
                ms.Write(buf, 0, n);
                string cur = Encoding.ASCII.GetString(ms.ToArray());
                headerEnd = cur.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            }
            if (headerEnd < 0) return null;

            byte[] all = ms.ToArray();
            string headerText = Encoding.ASCII.GetString(all, 0, headerEnd);
            string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0) return null;

            string[] start = lines[0].Split(' ');
            if (start.Length < 2) return null;

            var req = new SimpleHttpRequest { Method = start[0].ToUpperInvariant() };
            string target = start[1];
            int qIdx = target.IndexOf('?');
            if (qIdx >= 0) { req.Path = target.Substring(0, qIdx); req.Query = target.Substring(qIdx + 1); }
            else { req.Path = target; req.Query = ""; }

            int contentLength = 0;
            for (int i = 1; i < lines.Length; i++)
            {
                int c = lines[i].IndexOf(':');
                if (c <= 0) continue;
                string k = lines[i].Substring(0, c).Trim();
                string v = lines[i].Substring(c + 1).Trim();
                req.Headers[k] = v;
                if (string.Equals(k, "Content-Length", StringComparison.OrdinalIgnoreCase))
                {
                    int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out contentLength);
                }
            }

            int bodyStart = headerEnd + 4;
            int already = all.Length - bodyStart;
            if (contentLength > 0 && contentLength <= 65536)
            {
                var bodyBuf = new byte[contentLength];
                int copy = Math.Min(already, contentLength);
                if (copy > 0) Array.Copy(all, bodyStart, bodyBuf, 0, copy);
                int offset = copy;
                while (offset < contentLength)
                {
                    int n = await stream.ReadAsync(bodyBuf, offset, contentLength - offset, ct).ConfigureAwait(false);
                    if (n <= 0) break;
                    offset += n;
                }
                req.Body = Encoding.UTF8.GetString(bodyBuf, 0, offset);
            }
            return req;
        }

        private static async Task WriteHttpAsync(TcpClient client, int status, string jsonBody)
        {
            string reason = status == 200 ? "OK" : status == 202 ? "Accepted" : status == 204 ? "No Content" : status == 400 ? "Bad Request" : status == 401 ? "Unauthorized" : status == 403 ? "Forbidden" : status == 404 ? "Not Found" : "Error";
            byte[] body = Encoding.UTF8.GetBytes(jsonBody ?? "");
            string headers = "HTTP/1.1 " + status + " " + reason + "\r\n" +
                             "Content-Type: application/json; charset=utf-8\r\n" +
                             "Access-Control-Allow-Origin: *\r\n" +
                             "Access-Control-Allow-Headers: Content-Type, X-Mercury-Token, Authorization\r\n" +
                             "Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\n" +
                             "Content-Length: " + body.Length.ToString(CultureInfo.InvariantCulture) + "\r\n" +
                             "Connection: close\r\n\r\n";
            byte[] hBytes = Encoding.ASCII.GetBytes(headers);
            var stream = client.GetStream();
            await stream.WriteAsync(hBytes, 0, hBytes.Length).ConfigureAwait(false);
            if (body.Length > 0) await stream.WriteAsync(body, 0, body.Length).ConfigureAwait(false);
        }

        private static string GetQueryParam(string query, string key)
        {
            if (string.IsNullOrEmpty(query) || string.IsNullOrEmpty(key)) return "";
            var parts = query.Split('&');
            for (int i = 0; i < parts.Length; i++)
            {
                int eq = parts[i].IndexOf('=');
                if (eq <= 0) continue;
                if (string.Equals(parts[i].Substring(0, eq), key, StringComparison.OrdinalIgnoreCase))
                {
                    return Uri.UnescapeDataString(parts[i].Substring(eq + 1));
                }
            }
            return "";
        }

        private void LoadConfig()
        {
            try
            {
                if (!File.Exists(_configPath)) return;
                string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                int port = SdbProxyServer.ExtractJsonInt(raw, "port", DefaultPort);
                if (port >= 1024 && port <= 65535) _port = port;
                _popupOnRequest = SdbProxyServer.ExtractJsonBool(raw, "popupOnRequest", true);
                var block = Regex.Match(raw, "\"grants\"\\s*:\\s*\\[(.*?)\\]", RegexOptions.Singleline);
                if (block.Success)
                {
                    var objs = Regex.Matches(block.Groups[1].Value, "\\{(.*?)\\}", RegexOptions.Singleline);
                    foreach (Match m in objs)
                    {
                        var body = m.Groups[1].Value;
                        var tok = SdbProxyServer.ExtractJsonString(body, "token");
                        if (string.IsNullOrEmpty(tok)) continue;
                        _grants.Add(new ApiClientGrant
                        {
                            Token = tok,
                            Name = SdbProxyServer.ExtractJsonString(body, "name") ?? "Client",
                            Ip = SdbProxyServer.ExtractJsonString(body, "ip") ?? "-",
                            Scopes = SdbProxyServer.ExtractJsonString(body, "scopes") ?? "read",
                            Enabled = SdbProxyServer.ExtractJsonBool(body, "enabled", true),
                            CreatedAtUtc = SdbProxyServer.ExtractJsonString(body, "createdAtUtc") ?? "",
                            LastUsedUtc = SdbProxyServer.ExtractJsonString(body, "lastUsedUtc") ?? ""
                        });
                    }
                }
            }
            catch { }
        }

        private void SaveConfigLocked()
        {
            try
            {
                var sb = new StringBuilder(1024);
                sb.Append("{\"port\":").Append(_port.ToString(CultureInfo.InvariantCulture))
                  .Append(",\"popupOnRequest\":").Append(_popupOnRequest ? "true" : "false")
                  .Append(",\"grants\":[");
                for (int i = 0; i < _grants.Count; i++)
                {
                    var g = _grants[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"token\":\"").Append(SdbProxyServer.EscapeJson(g.Token))
                      .Append("\",\"name\":\"").Append(SdbProxyServer.EscapeJson(g.Name))
                      .Append("\",\"ip\":\"").Append(SdbProxyServer.EscapeJson(g.Ip))
                      .Append("\",\"scopes\":\"").Append(SdbProxyServer.EscapeJson(g.Scopes))
                      .Append("\",\"enabled\":").Append(g.Enabled ? "true" : "false")
                      .Append(",\"createdAtUtc\":\"").Append(SdbProxyServer.EscapeJson(g.CreatedAtUtc))
                      .Append("\",\"lastUsedUtc\":\"").Append(SdbProxyServer.EscapeJson(g.LastUsedUtc)).Append("\"}");
                }
                sb.Append("]}");
                string tmp = _configPath + ".tmp";
                File.WriteAllText(tmp, sb.ToString(), Encoding.UTF8);
                if (File.Exists(_configPath)) File.Delete(_configPath);
                File.Move(tmp, _configPath);
            }
            catch { }
        }

        private void Log(string action, string ip, string detail)
        {
            if (_logCallback != null) { try { _logCallback(action, ip, detail); } catch { } }
        }

        private void RaiseStateChanged()
        {
            var handler = StateChanged;
            if (handler != null) { try { handler(GetStateJson()); } catch { } }
        }

        public void Dispose()
        {
            Stop();
            try { _http.Dispose(); } catch { }
        }
    }
}
