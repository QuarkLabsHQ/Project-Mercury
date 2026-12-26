using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ProjectMercury
{
    public sealed class RedirectRule
    {
        public string Id { get; set; }
        public string Label { get; set; }
        public string SourceAppId { get; set; }
        public string TargetAppId { get; set; }
        public bool Enabled { get; set; }
        public int RedirectCount { get; set; }
        public string LastTriggeredUtc { get; set; }
    }

    internal sealed class RuleRuntimeState
    {
        public string Mode = "new"; // new | idle | handling | left
        public long LastHandledTicks;
    }

    /// <summary>
    /// Watches Samsung TV's local REST API (port 8001) every 500ms.
    /// When a configured source app (e.g. YouTube 111299001912 launched by the remote button)
    /// becomes running &amp; visible, closes it via DELETE :8001/api/v2/applications/{sourceId}
    /// and launches the target replacement app via AppControl / POST :8001.
    /// Compatible with tizen40, tizen50, tizen60, net6.0-tizen8.0, net6.0-tizen9.0, net8.0-tizen.
    /// </summary>
    public sealed class AppRedirectWatcher : IDisposable
    {
        private const int RestPort = 8001;
        private const int PollMs = 500;
        private const int CloseTimeoutMs = 6000;
        private const int CooldownMs = 6000;

        private readonly object _lock = new object();
        private readonly string _configPath;
        private readonly List<RedirectRule> _rules = new List<RedirectRule>();
        private readonly Dictionary<string, RuleRuntimeState> _runtime = new Dictionary<string, RuleRuntimeState>(StringComparer.OrdinalIgnoreCase);
        private readonly HttpClient _http;
        private readonly Action<string> _launchCallback;
        private readonly Action<string, string, string> _logCallback;

        private CancellationTokenSource _cts;
        private bool _enabled;
        private string _activeHost = "";
        private string _lastStatus = "Idle";
        private int _nextId = 1;

        public event Action<string> StateChanged;

        public bool IsEnabled
        {
            get { lock (_lock) return _enabled; }
        }

        public AppRedirectWatcher(
            string dataDir,
            Action<string> launchCallback,
            Action<string, string, string> logCallback)
        {
            if (string.IsNullOrEmpty(dataDir)) dataDir = Path.GetTempPath();
            try { if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir); } catch { }
            _configPath = Path.Combine(dataDir, "mercury-redirects.json");
            _launchCallback = launchCallback;
            _logCallback = logCallback;

            _http = new HttpClient
            {
                Timeout = TimeSpan.FromMilliseconds(3000)
            };

            LoadConfig();
        }

        public void SetEnabled(bool enabled)
        {
            bool changed = false;
            lock (_lock)
            {
                if (_enabled != enabled)
                {
                    _enabled = enabled;
                    changed = true;
                    SaveConfigLocked();
                }
            }
            if (changed)
            {
                if (enabled) StartLoop();
                else StopLoop();
                Log("INFO", "-", "App redirect watcher " + (enabled ? "started" : "paused") + ".");
                RaiseStateChanged();
            }
        }

        public void StartIfEnabled()
        {
            bool shouldStart;
            lock (_lock) { shouldStart = _enabled && _rules.Count > 0; }
            if (shouldStart) StartLoop();
        }

        public bool UpsertRule(string id, string label, string sourceAppId, string targetAppId, bool enabled, out string error)
        {
            error = "";
            string src = (sourceAppId ?? "").Trim();
            string dst = (targetAppId ?? "").Trim();
            if (string.IsNullOrEmpty(src) || string.IsNullOrEmpty(dst))
            {
                error = "Both source and target App IDs are required.";
                return false;
            }
            if (string.Equals(src, dst, StringComparison.OrdinalIgnoreCase))
            {
                error = "Source and target App IDs cannot be identical.";
                return false;
            }
            string safeLabel = string.IsNullOrWhiteSpace(label) ? (src + " -> " + dst) : label.Trim();
            if (safeLabel.Length > 60) safeLabel = safeLabel.Substring(0, 60);

            bool shouldStart = false;
            lock (_lock)
            {
                RedirectRule existing = null;
                if (!string.IsNullOrEmpty(id))
                {
                    for (int i = 0; i < _rules.Count; i++)
                    {
                        if (string.Equals(_rules[i].Id, id, StringComparison.Ordinal))
                        {
                            existing = _rules[i];
                            break;
                        }
                    }
                }
                if (existing == null)
                {
                    for (int i = 0; i < _rules.Count; i++)
                    {
                        if (string.Equals(_rules[i].SourceAppId, src, StringComparison.OrdinalIgnoreCase))
                        {
                            existing = _rules[i];
                            break;
                        }
                    }
                }
                if (existing != null)
                {
                    existing.Label = safeLabel;
                    existing.SourceAppId = src;
                    existing.TargetAppId = dst;
                    existing.Enabled = enabled;
                    _runtime[src] = new RuleRuntimeState();
                }
                else
                {
                    _rules.Add(new RedirectRule
                    {
                        Id = "rdr-" + (_nextId++).ToString(CultureInfo.InvariantCulture),
                        Label = safeLabel,
                        SourceAppId = src,
                        TargetAppId = dst,
                        Enabled = enabled,
                        RedirectCount = 0,
                        LastTriggeredUtc = ""
                    });
                    _runtime[src] = new RuleRuntimeState();
                }
                SaveConfigLocked();
                shouldStart = _enabled;
            }

            if (shouldStart) StartLoop();
            Log("INFO", "-", "Saved redirect rule: " + safeLabel + " (" + src + " -> " + dst + ").");
            RaiseStateChanged();
            return true;
        }

        public bool ToggleRule(string id, bool enabled)
        {
            lock (_lock)
            {
                for (int i = 0; i < _rules.Count; i++)
                {
                    if (string.Equals(_rules[i].Id, id, StringComparison.Ordinal))
                    {
                        _rules[i].Enabled = enabled;
                        _runtime[_rules[i].SourceAppId] = new RuleRuntimeState();
                        SaveConfigLocked();
                        RaiseStateChanged();
                        return true;
                    }
                }
            }
            return false;
        }

        public bool RemoveRule(string id)
        {
            bool removed = false;
            lock (_lock)
            {
                for (int i = _rules.Count - 1; i >= 0; i--)
                {
                    if (string.Equals(_rules[i].Id, id, StringComparison.Ordinal))
                    {
                        _runtime.Remove(_rules[i].SourceAppId);
                        _rules.RemoveAt(i);
                        removed = true;
                    }
                }
                if (removed) SaveConfigLocked();
            }
            if (removed)
            {
                Log("INFO", "-", "Removed redirect rule.");
                RaiseStateChanged();
            }
            return removed;
        }

        public void ClearRules()
        {
            lock (_lock)
            {
                _rules.Clear();
                _runtime.Clear();
                SaveConfigLocked();
            }
            Log("INFO", "-", "Cleared all redirect rules.");
            RaiseStateChanged();
        }

        public void TestRule(string id)
        {
            RedirectRule rule = null;
            lock (_lock)
            {
                for (int i = 0; i < _rules.Count; i++)
                {
                    if (string.Equals(_rules[i].Id, id, StringComparison.Ordinal))
                    {
                        rule = _rules[i];
                        break;
                    }
                }
            }
            if (rule == null) return;
            var r = rule;
            var ignored = Task.Run(() => ExecuteRedirectAsync(r, CancellationToken.None));
        }

        private void StartLoop()
        {
            CancellationTokenSource cts;
            lock (_lock)
            {
                if (_cts != null) return;
                cts = new CancellationTokenSource();
                _cts = cts;
                _lastStatus = "Watching port 8001";
            }
            var ignored = Task.Run(() => PollLoopAsync(cts.Token));
        }

        private void StopLoop()
        {
            CancellationTokenSource cts;
            lock (_lock)
            {
                cts = _cts;
                _cts = null;
                _lastStatus = "Paused";
            }
            try { if (cts != null) cts.Cancel(); } catch { }
            try { if (cts != null) cts.Dispose(); } catch { }
        }

        private async Task PollLoopAsync(CancellationToken ct)
        {
            while (!ct.IsCancellationRequested)
            {
                List<RedirectRule> snapshot;
                lock (_lock)
                {
                    if (!_enabled) break;
                    snapshot = new List<RedirectRule>();
                    for (int i = 0; i < _rules.Count; i++)
                    {
                        if (_rules[i].Enabled) snapshot.Add(_rules[i]);
                    }
                }

                if (snapshot.Count == 0)
                {
                    SetStatus("No active rules");
                    try { await Task.Delay(1000, ct).ConfigureAwait(false); } catch { break; }
                    continue;
                }

                for (int i = 0; i < snapshot.Count && !ct.IsCancellationRequested; i++)
                {
                    var rule = snapshot[i];
                    var res = await CheckAppStateAsync(rule.SourceAppId, ct).ConfigureAwait(false);
                    if (!res.Ok)
                    {
                        SetStatus("Port 8001 unreachable");
                        continue;
                    }
                    SetStatus("Watching port 8001");

                    RuleRuntimeState rState;
                    lock (_lock)
                    {
                        if (!_runtime.TryGetValue(rule.SourceAppId, out rState))
                        {
                            rState = new RuleRuntimeState();
                            _runtime[rule.SourceAppId] = rState;
                        }
                    }

                    long nowTicks = DateTime.UtcNow.Ticks;
                    long sinceHandledMs = (nowTicks - rState.LastHandledTicks) / TimeSpan.TicksPerMillisecond;

                    if (rState.Mode == "new")
                    {
                        rState.Mode = res.Running ? "left" : "idle";
                        continue;
                    }

                    if (!res.Running)
                    {
                        if (rState.Mode != "handling") rState.Mode = "idle";
                        continue;
                    }

                    // Running & visible -> trigger redirect (respect cooldown)
                    if (res.Visible && rState.Mode != "handling" && sinceHandledMs > CooldownMs)
                    {
                        rState.Mode = "handling";
                        rState.LastHandledTicks = nowTicks;
                        await ExecuteRedirectAsync(rule, ct).ConfigureAwait(false);
                        rState.Mode = "idle";
                    }
                }

                try { await Task.Delay(PollMs, ct).ConfigureAwait(false); } catch { break; }
            }
        }

        private async Task ExecuteRedirectAsync(RedirectRule rule, CancellationToken ct)
        {
            string host = await ResolveHostAsync(ct).ConfigureAwait(false);
            if (!string.IsNullOrEmpty(host))
            {
                // 1. Ask Samsung TV API to close the source app
                try
                {
                    string delUrl = "http://" + host + ":" + RestPort.ToString(CultureInfo.InvariantCulture) + "/api/v2/applications/" + Uri.EscapeDataString(rule.SourceAppId);
                    using (var req = new HttpRequestMessage(HttpMethod.Delete, delUrl))
                    using (var resp = await _http.SendAsync(req, ct).ConfigureAwait(false)) { }
                    Log("INFO", "-", "Closed " + rule.SourceAppId + " (redirecting to " + rule.TargetAppId + ").");
                }
                catch { }

                // 2. Wait briefly for source app to exit (max 6s)
                var deadline = DateTime.UtcNow.AddMilliseconds(CloseTimeoutMs);
                while (DateTime.UtcNow < deadline && !ct.IsCancellationRequested)
                {
                    try { await Task.Delay(250, ct).ConfigureAwait(false); } catch { break; }
                    var st = await CheckAppStateAsync(rule.SourceAppId, ct).ConfigureAwait(false);
                    if (!st.Ok || !st.Running) break;
                }
            }

            // 3. Launch target app via AppControl callback, with POST :8001 fallback
            bool launched = false;
            if (_launchCallback != null)
            {
                try
                {
                    _launchCallback(rule.TargetAppId);
                    launched = true;
                }
                catch { }
            }
            if (!string.IsNullOrEmpty(host) && !launched)
            {
                try
                {
                    string postUrl = "http://" + host + ":" + RestPort.ToString(CultureInfo.InvariantCulture) + "/api/v2/applications/" + Uri.EscapeDataString(rule.TargetAppId);
                    using (var req = new HttpRequestMessage(HttpMethod.Post, postUrl))
                    {
                        req.Content = new StringContent("", Encoding.UTF8, "text/plain");
                        using (var resp = await _http.SendAsync(req, ct).ConfigureAwait(false)) { }
                    }
                }
                catch { }
            }

            lock (_lock)
            {
                for (int i = 0; i < _rules.Count; i++)
                {
                    if (string.Equals(_rules[i].Id, rule.Id, StringComparison.Ordinal))
                    {
                        _rules[i].RedirectCount++;
                        _rules[i].LastTriggeredUtc = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
                        SaveConfigLocked();
                        break;
                    }
                }
            }

            Log("ALLOW", "-", "Redirected " + rule.Label + " -> " + rule.TargetAppId + ".");
            RaiseStateChanged();
        }

        private struct AppStateResult
        {
            public bool Ok;
            public bool Running;
            public bool Visible;
        }

        private async Task<string> ResolveHostAsync(CancellationToken ct)
        {
            string cached;
            lock (_lock) { cached = _activeHost; }
            var candidates = new List<string>();
            if (!string.IsNullOrEmpty(cached)) candidates.Add(cached);
            if (!candidates.Contains("127.0.0.1")) candidates.Add("127.0.0.1");
            var lanIps = SdbProxyServer.GetLocalIpv4Addresses();
            for (int i = 0; i < lanIps.Count; i++)
            {
                if (!candidates.Contains(lanIps[i].Ip)) candidates.Add(lanIps[i].Ip);
            }

            for (int i = 0; i < candidates.Count; i++)
            {
                string h = candidates[i];
                try
                {
                    string url = "http://" + h + ":" + RestPort.ToString(CultureInfo.InvariantCulture) + "/api/v2/";
                    using (var res = await _http.GetAsync(url, ct).ConfigureAwait(false))
                    {
                        if ((int)res.StatusCode >= 200 && (int)res.StatusCode < 500)
                        {
                            lock (_lock) { _activeHost = h; }
                            return h;
                        }
                    }
                }
                catch { }
            }
            return "";
        }

        private async Task<AppStateResult> CheckAppStateAsync(string appId, CancellationToken ct)
        {
            string host = await ResolveHostAsync(ct).ConfigureAwait(false);
            if (string.IsNullOrEmpty(host)) return new AppStateResult { Ok = false };

            try
            {
                string url = "http://" + host + ":" + RestPort.ToString(CultureInfo.InvariantCulture) + "/api/v2/applications/" + Uri.EscapeDataString(appId);
                using (var res = await _http.GetAsync(url, ct).ConfigureAwait(false))
                {
                    if ((int)res.StatusCode == 404)
                    {
                        return new AppStateResult { Ok = true, Running = false, Visible = false };
                    }
                    if (!res.IsSuccessStatusCode)
                    {
                        return new AppStateResult { Ok = false };
                    }
                    string body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                    bool running = SdbProxyServer.ExtractJsonBool(body, "running", false);
                    bool visible = SdbProxyServer.ExtractJsonBool(body, "visible", false);
                    return new AppStateResult { Ok = true, Running = running, Visible = visible };
                }
            }
            catch
            {
                lock (_lock) { _activeHost = ""; }
                return new AppStateResult { Ok = false };
            }
        }

        private void SetStatus(string status)
        {
            bool changed = false;
            lock (_lock)
            {
                if (_lastStatus != status)
                {
                    _lastStatus = status;
                    changed = true;
                }
            }
            if (changed) RaiseStateChanged();
        }

        public string GetStateJson()
        {
            var sb = new StringBuilder(1024);
            lock (_lock)
            {
                sb.Append("{");
                sb.Append("\"enabled\":").Append(_enabled ? "true" : "false");
                sb.Append(",\"host\":\"").Append(SdbProxyServer.EscapeJson(_activeHost)).Append("\"");
                sb.Append(",\"status\":\"").Append(SdbProxyServer.EscapeJson(_lastStatus)).Append("\"");
                sb.Append(",\"rules\":[");
                for (int i = 0; i < _rules.Count; i++)
                {
                    var r = _rules[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"id\":\"").Append(SdbProxyServer.EscapeJson(r.Id))
                      .Append("\",\"label\":\"").Append(SdbProxyServer.EscapeJson(r.Label))
                      .Append("\",\"sourceAppId\":\"").Append(SdbProxyServer.EscapeJson(r.SourceAppId))
                      .Append("\",\"targetAppId\":\"").Append(SdbProxyServer.EscapeJson(r.TargetAppId))
                      .Append("\",\"enabled\":").Append(r.Enabled ? "true" : "false")
                      .Append(",\"redirectCount\":").Append(r.RedirectCount.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"lastTriggeredUtc\":\"").Append(SdbProxyServer.EscapeJson(r.LastTriggeredUtc)).Append("\"}");
                }
                sb.Append("]}");
            }
            return sb.ToString();
        }

        private void LoadConfig()
        {
            try
            {
                if (!File.Exists(_configPath)) return;
                string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                if (string.IsNullOrWhiteSpace(raw)) return;

                _enabled = SdbProxyServer.ExtractJsonBool(raw, "enabled", false);
                var block = Regex.Match(raw, "\"rules\"\\s*:\\s*\\[(.*?)\\]", RegexOptions.Singleline);
                if (block.Success)
                {
                    var objs = Regex.Matches(block.Groups[1].Value, "\\{(.*?)\\}", RegexOptions.Singleline);
                    foreach (Match m in objs)
                    {
                        var body = m.Groups[1].Value;
                        var src = SdbProxyServer.ExtractJsonString(body, "sourceAppId");
                        var dst = SdbProxyServer.ExtractJsonString(body, "targetAppId");
                        if (string.IsNullOrWhiteSpace(src) || string.IsNullOrWhiteSpace(dst)) continue;
                        var id = SdbProxyServer.ExtractJsonString(body, "id") ?? ("rdr-" + (_nextId++).ToString(CultureInfo.InvariantCulture));
                        var lbl = SdbProxyServer.ExtractJsonString(body, "label") ?? (src + " -> " + dst);
                        bool en = SdbProxyServer.ExtractJsonBool(body, "enabled", true);
                        int cnt = SdbProxyServer.ExtractJsonInt(body, "redirectCount", 0);
                        var last = SdbProxyServer.ExtractJsonString(body, "lastTriggeredUtc") ?? "";
                        _rules.Add(new RedirectRule
                        {
                            Id = id,
                            Label = lbl,
                            SourceAppId = src,
                            TargetAppId = dst,
                            Enabled = en,
                            RedirectCount = cnt,
                            LastTriggeredUtc = last
                        });
                        _runtime[src] = new RuleRuntimeState();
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
                sb.Append("{\"enabled\":").Append(_enabled ? "true" : "false").Append(",\"rules\":[");
                for (int i = 0; i < _rules.Count; i++)
                {
                    var r = _rules[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"id\":\"").Append(SdbProxyServer.EscapeJson(r.Id))
                      .Append("\",\"label\":\"").Append(SdbProxyServer.EscapeJson(r.Label))
                      .Append("\",\"sourceAppId\":\"").Append(SdbProxyServer.EscapeJson(r.SourceAppId))
                      .Append("\",\"targetAppId\":\"").Append(SdbProxyServer.EscapeJson(r.TargetAppId))
                      .Append("\",\"enabled\":").Append(r.Enabled ? "true" : "false")
                      .Append(",\"redirectCount\":").Append(r.RedirectCount.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"lastTriggeredUtc\":\"").Append(SdbProxyServer.EscapeJson(r.LastTriggeredUtc)).Append("\"}");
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
            if (_logCallback != null)
            {
                try { _logCallback(action, ip, detail); } catch { }
            }
        }

        private void RaiseStateChanged()
        {
            var handler = StateChanged;
            if (handler != null)
            {
                try { handler(GetStateJson()); } catch { }
            }
        }

        public void Dispose()
        {
            StopLoop();
            try { _http.Dispose(); } catch { }
        }
    }
}
