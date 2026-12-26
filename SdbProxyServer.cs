using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ProjectMercury
{
    public enum AccessMode
    {
        Passthrough = 0,
        Whitelist = 1,
        Blacklist = 2
    }

    public enum ApprovalDecision
    {
        Drop = 0,
        AllowOnce = 1,
        AlwaysAllow = 2,
        Block = 3
    }

    public sealed class DeviceEntry
    {
        public string Ip { get; set; }
        public string Label { get; set; }
        public string Rule { get; set; } // "allow" | "block"
        public bool Enabled { get; set; }
        public string AddedAtUtc { get; set; }
        public string LastSeenUtc { get; set; }
    }

    public sealed class ProxyLogEntry
    {
        public long Id { get; set; }
        public string Time { get; set; }
        public string Action { get; set; } // ALLOW | BLOCK | DROP | DISCONNECT | APPROVE | INFO
        public string Ip { get; set; }
        public string Detail { get; set; }
    }

    public sealed class ActiveSession : IDisposable
    {
        public int Id { get; private set; }
        public string ClientIp { get; private set; }
        public int ClientPort { get; private set; }
        public DateTime ConnectedAtUtc { get; private set; }
        public long BytesFromClient;
        public long BytesFromUpstream;
        public TcpClient ClientTcp { get; private set; }
        public TcpClient UpstreamTcp { get; private set; }
        public CancellationTokenSource Cts { get; private set; }
        private int _disposed;

        public ActiveSession(int id, string clientIp, int clientPort, TcpClient clientTcp)
        {
            Id = id;
            ClientIp = clientIp;
            ClientPort = clientPort;
            ConnectedAtUtc = DateTime.UtcNow;
            ClientTcp = clientTcp;
            Cts = new CancellationTokenSource();
        }

        public void AttachUpstream(TcpClient upstream)
        {
            UpstreamTcp = upstream;
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
            try { Cts.Cancel(); } catch { }
            try { if (ClientTcp != null) ClientTcp.Close(); } catch { }
            try { if (UpstreamTcp != null) UpstreamTcp.Close(); } catch { }
            try { Cts.Dispose(); } catch { }
        }
    }

    internal sealed class PendingApproval
    {
        public string RequestId;
        public string Ip;
        public string RequestedAt;
        public TaskCompletionSource<ApprovalDecision> Tcs;
        public int Waiters;
    }

    public sealed class NetworkInterfaceInfo
    {
        public string Name { get; set; }
        public string Ip { get; set; }
        public string Type { get; set; }
    }

    /// <summary>
    /// Controlled LAN TCP proxy in front of Samsung TV Developer Mode's loopback sdbd (127.0.0.1:26101).
    /// Note: Developer Mode with Host PC IP = 127.0.0.1 grants developer/SDB access only, not Linux root on retail TVs.
    /// Written to compile cleanly across tizen60 (C# 7.3 / .NET Standard 2.0), net6.0-tizen8.0, and net8.0-tizen.
    /// </summary>
    public sealed class SdbProxyServer : IDisposable
    {
        public const string TargetHost = "127.0.0.1";
        public const int TargetPort = 26101;
        public const int DefaultListenPort = 26102;
        private const int MaxLogEntries = 240;
        private const int ApprovalTimeoutMs = 45000;
        private const int RelayBufferSize = 16384;

        private readonly object _lock = new object();
        private readonly string _configPath;
        private readonly List<DeviceEntry> _devices = new List<DeviceEntry>();
        private readonly List<ProxyLogEntry> _logs = new List<ProxyLogEntry>();
        private readonly Dictionary<int, ActiveSession> _sessions = new Dictionary<int, ActiveSession>();
        private readonly Dictionary<string, PendingApproval> _pendingByIp = new Dictionary<string, PendingApproval>(StringComparer.OrdinalIgnoreCase);

        private TcpListener _listener;
        private CancellationTokenSource _serverCts;
        private Timer _autoOffTimer;
        private DateTime? _autoOffDeadlineUtc;
        private DateTime? _startedAtUtc;
        private int _nextSessionId = 1;
        private long _nextLogId = 1;
        private int _nextApprovalId = 1;
        private long _totalConnectionsAllowed;
        private long _totalConnectionsBlocked;
        private long _totalBytesRelayed;

        // Safe startup defaults: proxy OFF, Whitelist with empty device list.
        private bool _isRunning;
        private int _listenPort = DefaultListenPort;
        private string _targetHost = TargetHost;
        private int _targetPort = TargetPort;
        private int _maxSessions = 8; // 0 = unlimited
        private AccessMode _mode = AccessMode.Whitelist;
        private int _autoOffMinutes = 30; // 15 | 30 | 60 | 0 (never)
        private string _lastError = "";

        public event Action<string> StateChanged;
        public event Action<string> ApprovalRequested;
        public event Action<string> ApprovalResolved;
        public event Action<string> LogAppended;

        public bool IsRunning
        {
            get { lock (_lock) return _isRunning; }
        }

        public int ListenPort
        {
            get { lock (_lock) return _listenPort; }
        }

        public AccessMode Mode
        {
            get { lock (_lock) return _mode; }
        }

        public int AutoOffMinutes
        {
            get { lock (_lock) return _autoOffMinutes; }
        }

        public string UpstreamHost
        {
            get { lock (_lock) return _targetHost; }
        }

        public int UpstreamPort
        {
            get { lock (_lock) return _targetPort; }
        }

        public int MaxSessions
        {
            get { lock (_lock) return _maxSessions; }
        }

        public SdbProxyServer(string dataDir)
        {
            if (string.IsNullOrEmpty(dataDir))
            {
                dataDir = Path.GetTempPath();
            }
            try
            {
                if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            }
            catch { }

            _configPath = Path.Combine(dataDir, "mercury-config.json");
            LoadConfig();
            AddLogInternal("INFO", "-", "Mercury proxy initialized in safe standby (OFF, Whitelist mode).");
        }

        public bool Start(out string error)
        {
            error = "";
            TcpListener listener = null;
            CancellationTokenSource cts = null;
            int port;
            int autoOffMin;

            lock (_lock)
            {
                if (_isRunning)
                {
                    return true;
                }
                port = _listenPort;
                autoOffMin = _autoOffMinutes;
                _lastError = "";
            }

            if (port < 1024 || port > 65535 || port == _targetPort)
            {
                error = "Choose a port between 1024 and 65535 that differs from the upstream port (" + _targetPort.ToString(CultureInfo.InvariantCulture) + ").";
                lock (_lock) { _lastError = error; }
                AddLog("DROP", "-", error);
                RaiseStateChanged();
                return false;
            }

            try
            {
                cts = new CancellationTokenSource();
                listener = new TcpListener(IPAddress.Any, port);
                try
                {
                    listener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                }
                catch { }
                listener.Start(32);
            }
            catch (Exception ex)
            {
                error = "Failed to bind port " + port.ToString(CultureInfo.InvariantCulture) + ": " + ex.Message;
                try { if (listener != null) listener.Stop(); } catch { }
                try { if (cts != null) cts.Dispose(); } catch { }
                lock (_lock) { _lastError = error; }
                AddLog("DROP", "-", error);
                RaiseStateChanged();
                return false;
            }

            lock (_lock)
            {
                _listener = listener;
                _serverCts = cts;
                _isRunning = true;
                _startedAtUtc = DateTime.UtcNow;
                _lastError = "";
                ResetAutoOffTimerLocked(autoOffMin);
            }

            AddLog("INFO", "-", "Listening on 0.0.0.0:" + port.ToString(CultureInfo.InvariantCulture) + " -> " + _targetHost + ":" + _targetPort.ToString(CultureInfo.InvariantCulture) + " (" + ModeToString(_mode) + ").");
            RaiseStateChanged();

            Task.Run(() => AcceptLoopAsync(listener, cts.Token));
            return true;
        }

        public void Stop(string reason)
        {
            TcpListener listener;
            CancellationTokenSource cts;
            List<ActiveSession> sessionsToClose;
            List<PendingApproval> pendingToCancel;
            bool wasRunning;

            lock (_lock)
            {
                wasRunning = _isRunning;
                _isRunning = false;
                _startedAtUtc = null;
                listener = _listener;
                cts = _serverCts;
                _listener = null;
                _serverCts = null;
                ClearAutoOffTimerLocked();

                sessionsToClose = new List<ActiveSession>(_sessions.Values);
                _sessions.Clear();

                pendingToCancel = new List<PendingApproval>(_pendingByIp.Values);
                _pendingByIp.Clear();
            }

            try { if (cts != null) cts.Cancel(); } catch { }
            try { if (listener != null) listener.Stop(); } catch { }
            try { if (cts != null) cts.Dispose(); } catch { }

            for (int i = 0; i < pendingToCancel.Count; i++)
            {
                var p = pendingToCancel[i];
                try { p.Tcs.TrySetResult(ApprovalDecision.Drop); } catch { }
                RaiseApprovalResolved(p.RequestId);
            }

            for (int i = 0; i < sessionsToClose.Count; i++)
            {
                sessionsToClose[i].Dispose();
            }

            if (wasRunning || sessionsToClose.Count > 0)
            {
                var msg = string.IsNullOrEmpty(reason) ? "Proxy stopped." : reason;
                if (sessionsToClose.Count > 0)
                {
                    msg += " Closed " + sessionsToClose.Count.ToString(CultureInfo.InvariantCulture) + " active session(s).";
                }
                AddLog("INFO", "-", msg);
            }
            RaiseStateChanged();
        }

        public int KillAllSessions()
        {
            List<ActiveSession> sessionsToClose;
            lock (_lock)
            {
                sessionsToClose = new List<ActiveSession>(_sessions.Values);
                _sessions.Clear();
            }

            for (int i = 0; i < sessionsToClose.Count; i++)
            {
                var s = sessionsToClose[i];
                s.Dispose();
                AddLogInternal("DISCONNECT", s.ClientIp, "Session #" + s.Id.ToString(CultureInfo.InvariantCulture) + " terminated manually.");
            }

            RaiseStateChanged();
            return sessionsToClose.Count;
        }

        public bool DisconnectSession(int sessionId)
        {
            ActiveSession session = null;
            lock (_lock)
            {
                if (_sessions.TryGetValue(sessionId, out session))
                {
                    _sessions.Remove(sessionId);
                }
            }
            if (session == null) return false;
            session.Dispose();
            AddLog("DISCONNECT", session.ClientIp, "Session #" + session.Id.ToString(CultureInfo.InvariantCulture) + " disconnected.");
            RaiseStateChanged();
            return true;
        }

        public bool SetUpstreamTarget(string host, int port, out string error)
        {
            error = "";
            string h = string.IsNullOrWhiteSpace(host) ? TargetHost : host.Trim();
            if (h.Length > 64 || port < 1 || port > 65535)
            {
                error = "Enter a valid upstream host and port (1–65535).";
                return false;
            }
            lock (_lock)
            {
                if (port == _listenPort && (h == "127.0.0.1" || string.Equals(h, "localhost", StringComparison.OrdinalIgnoreCase)))
                {
                    error = "Upstream port cannot match the proxy listen port on loopback.";
                    return false;
                }
                _targetHost = h;
                _targetPort = port;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Upstream target set to " + h + ":" + port.ToString(CultureInfo.InvariantCulture) + ".");
            RaiseStateChanged();
            return true;
        }

        public void SetMaxSessions(int limit)
        {
            if (limit < 0) limit = 0;
            if (limit > 64) limit = 64;
            lock (_lock)
            {
                _maxSessions = limit;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Max concurrent sessions set to " + (limit == 0 ? "Unlimited" : limit.ToString(CultureInfo.InvariantCulture)) + ".");
            RaiseStateChanged();
        }

        public void SetMode(string modeStr)
        {
            AccessMode next = ParseMode(modeStr);
            List<PendingApproval> pendingToCancel = null;
            lock (_lock)
            {
                _mode = next;
                if (next != AccessMode.Whitelist && _pendingByIp.Count > 0)
                {
                    pendingToCancel = new List<PendingApproval>(_pendingByIp.Values);
                    _pendingByIp.Clear();
                }
                SaveConfigLocked();
            }
            if (pendingToCancel != null)
            {
                for (int i = 0; i < pendingToCancel.Count; i++)
                {
                    pendingToCancel[i].Tcs.TrySetResult(ApprovalDecision.Drop);
                    RaiseApprovalResolved(pendingToCancel[i].RequestId);
                }
            }
            AddLog("INFO", "-", "Access mode switched to " + ModeToString(next) + ".");
            RaiseStateChanged();
        }

        public bool SetListenPort(int port, out string error)
        {
            error = "";
            int curTargetPort;
            lock (_lock) { curTargetPort = _targetPort; }
            if (port < 1024 || port > 65535 || port == curTargetPort)
            {
                error = "Port must be 1024–65535 and cannot match the upstream port (" + curTargetPort.ToString(CultureInfo.InvariantCulture) + ").";
                return false;
            }

            bool wasRunning;
            lock (_lock)
            {
                if (_listenPort == port) return true;
                _listenPort = port;
                wasRunning = _isRunning;
                SaveConfigLocked();
            }

            AddLog("INFO", "-", "Listen port set to " + port.ToString(CultureInfo.InvariantCulture) + (wasRunning ? " (restarting proxy)." : "."));
            if (wasRunning)
            {
                Stop("Restarting proxy for port change.");
                return Start(out error);
            }
            RaiseStateChanged();
            return true;
        }

        public bool SetUpstreamTarget(string host, int port, out string error)
        {
            error = "";
            string h = string.IsNullOrWhiteSpace(host) ? TargetHost : host.Trim();
            if (h.Length > 64 || port < 1 || port > 65535)
            {
                error = "Enter a valid upstream host and port (1–65535).";
                return false;
            }
            lock (_lock)
            {
                if (port == _listenPort && (h == "127.0.0.1" || string.Equals(h, "localhost", StringComparison.OrdinalIgnoreCase)))
                {
                    error = "Upstream port cannot match the proxy listen port on loopback.";
                    return false;
                }
                _targetHost = h;
                _targetPort = port;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Upstream target set to " + h + ":" + port.ToString(CultureInfo.InvariantCulture) + ".");
            RaiseStateChanged();
            return true;
        }

        public void SetMaxSessions(int limit)
        {
            if (limit < 0) limit = 0;
            if (limit > 64) limit = 64;
            lock (_lock)
            {
                _maxSessions = limit;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Max concurrent sessions set to " + (limit == 0 ? "Unlimited" : limit.ToString(CultureInfo.InvariantCulture)) + ".");
            RaiseStateChanged();
        }

        public void SetAutoOffMinutes(int minutes)
        {
            if (minutes != 0 && minutes != 15 && minutes != 30 && minutes != 60)
            {
                minutes = Math.Max(0, Math.Min(240, minutes));
            }
            lock (_lock)
            {
                _autoOffMinutes = minutes;
                if (_isRunning)
                {
                    ResetAutoOffTimerLocked(minutes);
                }
                else
                {
                    ClearAutoOffTimerLocked();
                }
                SaveConfigLocked();
            }
            var desc = minutes == 0 ? "Never" : (minutes.ToString(CultureInfo.InvariantCulture) + "m");
            AddLog("INFO", "-", "Auto-off timer set to " + desc + ".");
            RaiseStateChanged();
        }

        public void ResolveApproval(string requestId, string decisionStr, string label)
        {
            PendingApproval found = null;
            ApprovalDecision decision = ApprovalDecision.Drop;
            if (decisionStr == "allow_once") decision = ApprovalDecision.AllowOnce;
            else if (decisionStr == "always_allow") decision = ApprovalDecision.AlwaysAllow;
            else if (decisionStr == "block") decision = ApprovalDecision.Block;

            lock (_lock)
            {
                string matchKey = null;
                foreach (var kv in _pendingByIp)
                {
                    if (string.Equals(kv.Value.RequestId, requestId, StringComparison.Ordinal))
                    {
                        matchKey = kv.Key;
                        found = kv.Value;
                        break;
                    }
                }
                if (matchKey != null)
                {
                    _pendingByIp.Remove(matchKey);
                }
            }

            if (found == null) return;

            if (decision == ApprovalDecision.AlwaysAllow)
            {
                UpsertDevice(found.Ip, string.IsNullOrWhiteSpace(label) ? "Approved device" : label.Trim(), "allow", true);
                AddLog("APPROVE", found.Ip, "Always allowed by TV user.");
            }
            else if (decision == ApprovalDecision.Block)
            {
                UpsertDevice(found.Ip, string.IsNullOrWhiteSpace(label) ? "Blocked device" : label.Trim(), "block", true);
                AddLog("BLOCK", found.Ip, "Blocked permanently by TV user.");
            }
            else if (decision == ApprovalDecision.AllowOnce)
            {
                AddLog("APPROVE", found.Ip, "Allowed once by TV user.");
            }
            else
            {
                AddLog("DROP", found.Ip, "Approval dismissed or timed out.");
            }

            found.Tcs.TrySetResult(decision);
            RaiseApprovalResolved(found.RequestId);
            RaiseStateChanged();
        }

        public bool UpsertDevice(string ip, string label, string rule, bool enabled)
        {
            string normalizedIp = NormalizeIpString(ip);
            if (string.IsNullOrEmpty(normalizedIp)) return false;

            string normRule = string.Equals(rule, "block", StringComparison.OrdinalIgnoreCase) ? "block" : "allow";
            string safeLabel = string.IsNullOrWhiteSpace(label) ? normalizedIp : label.Trim();
            if (safeLabel.Length > 48) safeLabel = safeLabel.Substring(0, 48);

            lock (_lock)
            {
                DeviceEntry existing = FindDeviceLocked(normalizedIp);
                if (existing != null)
                {
                    existing.Label = safeLabel;
                    existing.Rule = normRule;
                    existing.Enabled = enabled;
                }
                else
                {
                    _devices.Add(new DeviceEntry
                    {
                        Ip = normalizedIp,
                        Label = safeLabel,
                        Rule = normRule,
                        Enabled = enabled,
                        AddedAtUtc = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture),
                        LastSeenUtc = ""
                    });
                }
                SaveConfigLocked();
            }
            RaiseStateChanged();
            return true;
        }

        public bool SetUpstreamTarget(string host, int port, out string error)
        {
            error = "";
            string h = string.IsNullOrWhiteSpace(host) ? TargetHost : host.Trim();
            if (h.Length > 64 || port < 1 || port > 65535)
            {
                error = "Enter a valid upstream host and port (1–65535).";
                return false;
            }
            lock (_lock)
            {
                if (port == _listenPort && (h == "127.0.0.1" || string.Equals(h, "localhost", StringComparison.OrdinalIgnoreCase)))
                {
                    error = "Upstream port cannot match the proxy listen port on loopback.";
                    return false;
                }
                _targetHost = h;
                _targetPort = port;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Upstream target set to " + h + ":" + port.ToString(CultureInfo.InvariantCulture) + ".");
            RaiseStateChanged();
            return true;
        }

        public void SetMaxSessions(int limit)
        {
            if (limit < 0) limit = 0;
            if (limit > 64) limit = 64;
            lock (_lock)
            {
                _maxSessions = limit;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Max concurrent sessions set to " + (limit == 0 ? "Unlimited" : limit.ToString(CultureInfo.InvariantCulture)) + ".");
            RaiseStateChanged();
        }

        public bool ToggleDevice(string ip, bool enabled)
        {
            string normalizedIp = NormalizeIpString(ip);
            if (string.IsNullOrEmpty(normalizedIp)) return false;
            lock (_lock)
            {
                DeviceEntry existing = FindDeviceLocked(normalizedIp);
                if (existing == null) return false;
                existing.Enabled = enabled;
                SaveConfigLocked();
            }
            RaiseStateChanged();
            return true;
        }

        public bool SetUpstreamTarget(string host, int port, out string error)
        {
            error = "";
            string h = string.IsNullOrWhiteSpace(host) ? TargetHost : host.Trim();
            if (h.Length > 64 || port < 1 || port > 65535)
            {
                error = "Enter a valid upstream host and port (1–65535).";
                return false;
            }
            lock (_lock)
            {
                if (port == _listenPort && (h == "127.0.0.1" || string.Equals(h, "localhost", StringComparison.OrdinalIgnoreCase)))
                {
                    error = "Upstream port cannot match the proxy listen port on loopback.";
                    return false;
                }
                _targetHost = h;
                _targetPort = port;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Upstream target set to " + h + ":" + port.ToString(CultureInfo.InvariantCulture) + ".");
            RaiseStateChanged();
            return true;
        }

        public void SetMaxSessions(int limit)
        {
            if (limit < 0) limit = 0;
            if (limit > 64) limit = 64;
            lock (_lock)
            {
                _maxSessions = limit;
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Max concurrent sessions set to " + (limit == 0 ? "Unlimited" : limit.ToString(CultureInfo.InvariantCulture)) + ".");
            RaiseStateChanged();
        }

        public bool RemoveDevice(string ip)
        {
            string normalizedIp = NormalizeIpString(ip);
            if (string.IsNullOrEmpty(normalizedIp)) return false;
            bool removed = false;
            lock (_lock)
            {
                for (int i = _devices.Count - 1; i >= 0; i--)
                {
                    if (string.Equals(_devices[i].Ip, normalizedIp, StringComparison.OrdinalIgnoreCase))
                    {
                        _devices.RemoveAt(i);
                        removed = true;
                    }
                }
                if (removed) SaveConfigLocked();
            }
            if (removed)
            {
                AddLog("INFO", normalizedIp, "Removed from device list.");
                RaiseStateChanged();
            }
            return removed;
        }

        public void ClearLogs()
        {
            lock (_lock)
            {
                _logs.Clear();
            }
            AddLog("INFO", "-", "Connection log cleared.");
            RaiseStateChanged();
        }

        public void ResetConfig()
        {
            Stop("Configuration reset.");
            lock (_lock)
            {
                _listenPort = DefaultListenPort;
                _targetHost = TargetHost;
                _targetPort = TargetPort;
                _maxSessions = 8;
                _mode = AccessMode.Whitelist;
                _autoOffMinutes = 30;
                _devices.Clear();
                _logs.Clear();
                _totalConnectionsAllowed = 0;
                _totalConnectionsBlocked = 0;
                _totalBytesRelayed = 0;
                _lastError = "";
                SaveConfigLocked();
            }
            AddLog("INFO", "-", "Reset to safe defaults (OFF, Whitelist, port 26102).");
            RaiseStateChanged();
        }

        private async Task AcceptLoopAsync(TcpListener listener, CancellationToken ct)
        {
            while (!ct.IsCancellationRequested)
            {
                TcpClient client = null;
                try
                {
                    client = await listener.AcceptTcpClientAsync().ConfigureAwait(false);
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch (SocketException)
                {
                    if (ct.IsCancellationRequested) break;
                    await Task.Delay(50).ConfigureAwait(false);
                    continue;
                }
                catch (Exception ex)
                {
                    if (ct.IsCancellationRequested) break;
                    AddLog("DROP", "-", "Accept error: " + ex.Message);
                    await Task.Delay(100).ConfigureAwait(false);
                    continue;
                }

                var accepted = client;
                var ignored = Task.Run(() => HandleClientAsync(accepted, ct));
            }
        }

        private async Task HandleClientAsync(TcpClient client, CancellationToken serverCt)
        {
            string clientIp = "unknown";
            int clientPort = 0;
            ActiveSession session = null;

            try
            {
                var remoteEndPoint = client.Client.RemoteEndPoint as IPEndPoint;
                if (remoteEndPoint == null)
                {
                    AddLog("DROP", "unknown", "Connection without IPv4/IPv6 endpoint dropped.");
                    SafeClose(client);
                    return;
                }

                IPAddress addr = remoteEndPoint.Address;
                if (addr.IsIPv4MappedToIPv6) addr = addr.MapToIPv4();
                clientIp = addr.ToString();
                clientPort = remoteEndPoint.Port;

                // Strictly reject non-RFC1918 LAN IPv4 addresses across ALL modes.
                if (!IsRfc1918PrivateIpv4(addr))
                {
                    IncrementBlocked();
                    AddLog("BLOCK", clientIp, "Rejected non-LAN address.");
                    SafeClose(client);
                    return;
                }

                AccessMode mode;
                DeviceEntry device;
                int maxSess;
                int activeCount;
                string upHost;
                int upPort;
                lock (_lock)
                {
                    mode = _mode;
                    device = FindDeviceLocked(clientIp);
                    maxSess = _maxSessions;
                    activeCount = _sessions.Count;
                    upHost = _targetHost;
                    upPort = _targetPort;
                }

                if (maxSess > 0 && activeCount >= maxSess)
                {
                    IncrementBlocked();
                    AddLog("DROP", clientIp, "Session limit reached (" + maxSess.ToString(CultureInfo.InvariantCulture) + ").");
                    SafeClose(client);
                    return;
                }

                if (mode == AccessMode.Blacklist)
                {
                    if (device != null && device.Enabled && string.Equals(device.Rule, "block", StringComparison.OrdinalIgnoreCase))
                    {
                        IncrementBlocked();
                        AddLog("BLOCK", clientIp, "Blocked by blacklist rule (" + device.Label + ").");
                        SafeClose(client);
                        return;
                    }
                    TouchDeviceLastSeen(clientIp);
                }
                else if (mode == AccessMode.Whitelist)
                {
                    if (device != null && device.Enabled && string.Equals(device.Rule, "block", StringComparison.OrdinalIgnoreCase))
                    {
                        IncrementBlocked();
                        AddLog("BLOCK", clientIp, "Explicitly blocked (" + device.Label + ").");
                        SafeClose(client);
                        return;
                    }
                    bool explicitlyAllowed = device != null && device.Enabled && string.Equals(device.Rule, "allow", StringComparison.OrdinalIgnoreCase);
                    if (!explicitlyAllowed)
                    {
                        ApprovalDecision decision = await RequestApprovalAsync(clientIp, serverCt).ConfigureAwait(false);
                        if (decision != ApprovalDecision.AllowOnce && decision != ApprovalDecision.AlwaysAllow)
                        {
                            IncrementBlocked();
                            if (decision == ApprovalDecision.Drop)
                            {
                                AddLog("DROP", clientIp, "Connection dropped (not approved in whitelist mode).");
                            }
                            SafeClose(client);
                            return;
                        }
                    }
                    TouchDeviceLastSeen(clientIp);
                }
                else
                {
                    // Passthrough: any RFC1918 LAN client allowed.
                    TouchDeviceLastSeen(clientIp);
                }

                if (serverCt.IsCancellationRequested)
                {
                    SafeClose(client);
                    return;
                }

                client.NoDelay = true;
                var upstream = new TcpClient();
                upstream.NoDelay = true;
                try
                {
                    var connectTask = upstream.ConnectAsync(upHost, upPort);
                    var completed = await Task.WhenAny(connectTask, Task.Delay(3500, serverCt)).ConfigureAwait(false);
                    if (completed != connectTask)
                    {
                        SafeClose(upstream);
                        AddLog("DROP", clientIp, "Timeout connecting to " + upHost + ":" + upPort.ToString(CultureInfo.InvariantCulture) + ".");
                        SafeClose(client);
                        return;
                    }
                    await connectTask.ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    SafeClose(upstream);
                    AddLog("DROP", clientIp, "Upstream unreachable (" + upHost + ":" + upPort.ToString(CultureInfo.InvariantCulture) + "): " + ex.Message);
                    SafeClose(client);
                    return;
                }

                int sid;
                lock (_lock)
                {
                    sid = _nextSessionId++;
                    session = new ActiveSession(sid, clientIp, clientPort, client);
                    session.AttachUpstream(upstream);
                    _sessions[sid] = session;
                    _totalConnectionsAllowed++;
                }

                AddLog("ALLOW", clientIp, "Session #" + sid.ToString(CultureInfo.InvariantCulture) + " connected (:" + clientPort.ToString(CultureInfo.InvariantCulture) + " -> " + upHost + ":" + upPort.ToString(CultureInfo.InvariantCulture) + ").");
                RaiseStateChanged();

                using (var linked = CancellationTokenSource.CreateLinkedTokenSource(serverCt, session.Cts.Token))
                {
                    var cStream = client.GetStream();
                    var uStream = upstream.GetStream();
                    var t1 = RelayAsync(cStream, uStream, session, true, linked.Token);
                    var t2 = RelayAsync(uStream, cStream, session, false, linked.Token);
                    await Task.WhenAny(t1, t2).ConfigureAwait(false);
                    linked.Cancel();
                    try { await Task.WhenAll(t1, t2).ConfigureAwait(false); } catch { }
                }
            }
            catch (Exception ex)
            {
                if (!serverCt.IsCancellationRequested)
                {
                    AddLog("DROP", clientIp, "Relay error: " + ex.Message);
                }
            }
            finally
            {
                if (session != null)
                {
                    bool removed;
                    lock (_lock)
                    {
                        removed = _sessions.Remove(session.Id);
                    }
                    long rx = Interlocked.Read(ref session.BytesFromClient);
                    long tx = Interlocked.Read(ref session.BytesFromUpstream);
                    session.Dispose();
                    if (removed)
                    {
                        AddLog("DISCONNECT", clientIp, "Session #" + session.Id.ToString(CultureInfo.InvariantCulture) + " closed (RX " + FormatBytes(rx) + ", TX " + FormatBytes(tx) + ").");
                        RaiseStateChanged();
                    }
                }
                else
                {
                    SafeClose(client);
                }
            }
        }

        private async Task RelayAsync(NetworkStream src, NetworkStream dst, ActiveSession session, bool fromClient, CancellationToken ct)
        {
            byte[] buffer = new byte[RelayBufferSize];
            try
            {
                while (!ct.IsCancellationRequested)
                {
                    int read = await src.ReadAsync(buffer, 0, buffer.Length, ct).ConfigureAwait(false);
                    if (read <= 0) break;
                    await dst.WriteAsync(buffer, 0, read, ct).ConfigureAwait(false);
                    if (fromClient)
                    {
                        Interlocked.Add(ref session.BytesFromClient, read);
                    }
                    else
                    {
                        Interlocked.Add(ref session.BytesFromUpstream, read);
                    }
                    Interlocked.Add(ref _totalBytesRelayed, read);
                }
            }
            catch { }
        }

        private async Task<ApprovalDecision> RequestApprovalAsync(string ip, CancellationToken serverCt)
        {
            PendingApproval pending;
            bool isNew = false;

            lock (_lock)
            {
                if (!_pendingByIp.TryGetValue(ip, out pending))
                {
                    pending = new PendingApproval
                    {
                        RequestId = "apr-" + (_nextApprovalId++).ToString(CultureInfo.InvariantCulture),
                        Ip = ip,
                        RequestedAt = DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                        Tcs = new TaskCompletionSource<ApprovalDecision>(TaskCreationOptions.RunContinuationsAsynchronously),
                        Waiters = 1
                    };
                    _pendingByIp[ip] = pending;
                    isNew = true;
                }
                else
                {
                    pending.Waiters++;
                }
            }

            if (isNew)
            {
                AddLog("INFO", ip, "Unknown LAN IP waiting for on-TV approval (" + pending.RequestId + ").");
                RaiseApprovalRequested(BuildApprovalJson(pending));
            }

            try
            {
                var delayTask = Task.Delay(ApprovalTimeoutMs, serverCt);
                var finished = await Task.WhenAny(pending.Tcs.Task, delayTask).ConfigureAwait(false);
                if (finished == pending.Tcs.Task)
                {
                    return await pending.Tcs.Task.ConfigureAwait(false);
                }
                // Timed out
                bool shouldNotify = false;
                lock (_lock)
                {
                    PendingApproval cur;
                    if (_pendingByIp.TryGetValue(ip, out cur) && cur == pending)
                    {
                        _pendingByIp.Remove(ip);
                        shouldNotify = true;
                    }
                }
                pending.Tcs.TrySetResult(ApprovalDecision.Drop);
                if (shouldNotify)
                {
                    RaiseApprovalResolved(pending.RequestId);
                    RaiseStateChanged();
                }
                return ApprovalDecision.Drop;
            }
            catch
            {
                return ApprovalDecision.Drop;
            }
        }

        private void ResetAutoOffTimerLocked(int minutes)
        {
            ClearAutoOffTimerLocked();
            if (minutes <= 0) return;
            _autoOffDeadlineUtc = DateTime.UtcNow.AddMinutes(minutes);
            _autoOffTimer = new Timer(OnAutoOffElapsed, null, TimeSpan.FromMinutes(minutes), Timeout.InfiniteTimeSpan);
        }

        private void ClearAutoOffTimerLocked()
        {
            _autoOffDeadlineUtc = null;
            if (_autoOffTimer != null)
            {
                try { _autoOffTimer.Dispose(); } catch { }
                _autoOffTimer = null;
            }
        }

        private void OnAutoOffElapsed(object state)
        {
            Stop("Auto-off timer elapsed — proxy stopped safely.");
        }

        private void IncrementBlocked()
        {
            lock (_lock) { _totalConnectionsBlocked++; }
        }

        private void TouchDeviceLastSeen(string ip)
        {
            lock (_lock)
            {
                var d = FindDeviceLocked(ip);
                if (d != null)
                {
                    d.LastSeenUtc = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
                }
            }
        }

        private DeviceEntry FindDeviceLocked(string ip)
        {
            for (int i = 0; i < _devices.Count; i++)
            {
                if (string.Equals(_devices[i].Ip, ip, StringComparison.OrdinalIgnoreCase))
                {
                    return _devices[i];
                }
            }
            return null;
        }

        private void AddLog(string action, string ip, string detail)
        {
            string entryJson = AddLogInternal(action, ip, detail);
            var handler = LogAppended;
            if (handler != null)
            {
                try { handler(entryJson); } catch { }
            }
        }

        private string AddLogInternal(string action, string ip, string detail)
        {
            ProxyLogEntry entry;
            lock (_lock)
            {
                entry = new ProxyLogEntry
                {
                    Id = _nextLogId++,
                    Time = DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                    Action = string.IsNullOrEmpty(action) ? "INFO" : action.ToUpperInvariant(),
                    Ip = string.IsNullOrEmpty(ip) ? "-" : ip,
                    Detail = detail ?? ""
                };
                _logs.Add(entry);
                if (_logs.Count > MaxLogEntries)
                {
                    _logs.RemoveRange(0, _logs.Count - MaxLogEntries);
                }
            }
            return BuildLogEntryJson(entry);
        }

        private void RaiseStateChanged()
        {
            var handler = StateChanged;
            if (handler != null)
            {
                try { handler(GetStateJson()); } catch { }
            }
        }

        private void RaiseApprovalRequested(string json)
        {
            var handler = ApprovalRequested;
            if (handler != null)
            {
                try { handler(json); } catch { }
            }
        }

        private void RaiseApprovalResolved(string requestId)
        {
            var handler = ApprovalResolved;
            if (handler != null)
            {
                try { handler("{\"requestId\":\"" + EscapeJson(requestId) + "\"}"); } catch { }
            }
        }

        public string GetStateJson()
        {
            var ips = GetLocalIpv4Addresses();
            var sb = new StringBuilder(2048);
            lock (_lock)
            {
                int remainingSec = 0;
                if (_isRunning && _autoOffDeadlineUtc.HasValue)
                {
                    remainingSec = (int)Math.Max(0, (_autoOffDeadlineUtc.Value - DateTime.UtcNow).TotalSeconds);
                }
                int uptimeSec = 0;
                if (_isRunning && _startedAtUtc.HasValue)
                {
                    uptimeSec = (int)Math.Max(0, (DateTime.UtcNow - _startedAtUtc.Value).TotalSeconds);
                }

                sb.Append("{");
                sb.Append("\"running\":").Append(_isRunning ? "true" : "false");
                sb.Append(",\"listenPort\":").Append(_listenPort.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"targetHost\":\"").Append(EscapeJson(_targetHost)).Append("\"");
                sb.Append(",\"targetPort\":").Append(_targetPort.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"maxSessions\":").Append(_maxSessions.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"mode\":\"").Append(ModeToString(_mode)).Append("\"");
                sb.Append(",\"autoOffMinutes\":").Append(_autoOffMinutes.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"autoOffRemainingSec\":").Append(remainingSec.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"uptimeSec\":").Append(uptimeSec.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"totalAllowed\":").Append(_totalConnectionsAllowed.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"totalBlocked\":").Append(_totalConnectionsBlocked.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"totalBytes\":").Append(Interlocked.Read(ref _totalBytesRelayed).ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"lastError\":\"").Append(EscapeJson(_lastError)).Append("\"");

                sb.Append(",\"localIps\":[");
                for (int i = 0; i < ips.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"name\":\"").Append(EscapeJson(ips[i].Name))
                      .Append("\",\"ip\":\"").Append(EscapeJson(ips[i].Ip))
                      .Append("\",\"type\":\"").Append(EscapeJson(ips[i].Type)).Append("\"}");
                }
                sb.Append("]");

                sb.Append(",\"devices\":[");
                for (int i = 0; i < _devices.Count; i++)
                {
                    var d = _devices[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"ip\":\"").Append(EscapeJson(d.Ip))
                      .Append("\",\"label\":\"").Append(EscapeJson(d.Label))
                      .Append("\",\"rule\":\"").Append(EscapeJson(d.Rule))
                      .Append("\",\"enabled\":").Append(d.Enabled ? "true" : "false")
                      .Append(",\"addedAtUtc\":\"").Append(EscapeJson(d.AddedAtUtc))
                      .Append("\",\"lastSeenUtc\":\"").Append(EscapeJson(d.LastSeenUtc)).Append("\"}");
                }
                sb.Append("]");

                sb.Append(",\"sessions\":[");
                int sIdx = 0;
                foreach (var s in _sessions.Values)
                {
                    if (sIdx++ > 0) sb.Append(",");
                    int durSec = (int)Math.Max(0, (DateTime.UtcNow - s.ConnectedAtUtc).TotalSeconds);
                    long rx = Interlocked.Read(ref s.BytesFromClient);
                    long tx = Interlocked.Read(ref s.BytesFromUpstream);
                    var dev = FindDeviceLocked(s.ClientIp);
                    sb.Append("{\"id\":").Append(s.Id.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"ip\":\"").Append(EscapeJson(s.ClientIp))
                      .Append("\",\"label\":\"").Append(EscapeJson(dev != null ? dev.Label : ""))
                      .Append("\",\"port\":").Append(s.ClientPort.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"durationSec\":").Append(durSec.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"rxBytes\":").Append(rx.ToString(CultureInfo.InvariantCulture))
                      .Append(",\"txBytes\":").Append(tx.ToString(CultureInfo.InvariantCulture)).Append("}");
                }
                sb.Append("]");

                sb.Append(",\"pendingApprovals\":[");
                int pIdx = 0;
                foreach (var p in _pendingByIp.Values)
                {
                    if (pIdx++ > 0) sb.Append(",");
                    sb.Append(BuildApprovalJson(p));
                }
                sb.Append("]");

                sb.Append(",\"logs\":[");
                for (int i = 0; i < _logs.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.Append(BuildLogEntryJson(_logs[i]));
                }
                sb.Append("]}");
            }
            return sb.ToString();
        }

        private static string BuildApprovalJson(PendingApproval p)
        {
            return "{\"requestId\":\"" + EscapeJson(p.RequestId) +
                   "\",\"ip\":\"" + EscapeJson(p.Ip) +
                   "\",\"requestedAt\":\"" + EscapeJson(p.RequestedAt) +
                   "\",\"timeoutSec\":" + (ApprovalTimeoutMs / 1000).ToString(CultureInfo.InvariantCulture) + "}";
        }

        private static string BuildLogEntryJson(ProxyLogEntry e)
        {
            return "{\"id\":" + e.Id.ToString(CultureInfo.InvariantCulture) +
                   ",\"time\":\"" + EscapeJson(e.Time) +
                   "\",\"action\":\"" + EscapeJson(e.Action) +
                   "\",\"ip\":\"" + EscapeJson(e.Ip) +
                   "\",\"detail\":\"" + EscapeJson(e.Detail) + "\"}";
        }

        private void LoadConfig()
        {
            try
            {
                if (!File.Exists(_configPath)) return;
                string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                if (string.IsNullOrWhiteSpace(raw)) return;

                int port = ExtractJsonInt(raw, "listenPort", DefaultListenPort);
                if (port >= 1024 && port <= 65535) _listenPort = port;

                string upHost = ExtractJsonString(raw, "targetHost");
                if (!string.IsNullOrWhiteSpace(upHost)) _targetHost = upHost.Trim();

                int upPort = ExtractJsonInt(raw, "targetPort", TargetPort);
                if (upPort >= 1 && upPort <= 65535) _targetPort = upPort;

                int maxSess = ExtractJsonInt(raw, "maxSessions", 8);
                if (maxSess >= 0 && maxSess <= 64) _maxSessions = maxSess;

                string modeStr = ExtractJsonString(raw, "mode");
                if (!string.IsNullOrEmpty(modeStr)) _mode = ParseMode(modeStr);

                int autoOff = ExtractJsonInt(raw, "autoOffMinutes", 30);
                if (autoOff >= 0 && autoOff <= 240) _autoOffMinutes = autoOff;

                _devices.Clear();
                var devBlock = Regex.Match(raw, "\"devices\"\\s*:\\s*\\[(.*?)\\]", RegexOptions.Singleline);
                if (devBlock.Success)
                {
                    var objs = Regex.Matches(devBlock.Groups[1].Value, "\\{(.*?)\\}", RegexOptions.Singleline);
                    foreach (Match m in objs)
                    {
                        var body = m.Groups[1].Value;
                        var ip = NormalizeIpString(ExtractJsonString(body, "ip"));
                        if (string.IsNullOrEmpty(ip)) continue;
                        var label = ExtractJsonString(body, "label");
                        var rule = ExtractJsonString(body, "rule");
                        var enabled = ExtractJsonBool(body, "enabled", true);
                        var added = ExtractJsonString(body, "addedAtUtc") ?? "";
                        var lastSeen = ExtractJsonString(body, "lastSeenUtc") ?? "";
                        _devices.Add(new DeviceEntry
                        {
                            Ip = ip,
                            Label = string.IsNullOrWhiteSpace(label) ? ip : label,
                            Rule = string.Equals(rule, "block", StringComparison.OrdinalIgnoreCase) ? "block" : "allow",
                            Enabled = enabled,
                            AddedAtUtc = added,
                            LastSeenUtc = lastSeen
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
                sb.Append("{");
                sb.Append("\"listenPort\":").Append(_listenPort.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"targetHost\":\"").Append(EscapeJson(_targetHost)).Append("\"");
                sb.Append(",\"targetPort\":").Append(_targetPort.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"maxSessions\":").Append(_maxSessions.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"mode\":\"").Append(ModeToString(_mode)).Append("\"");
                sb.Append(",\"autoOffMinutes\":").Append(_autoOffMinutes.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"devices\":[");
                for (int i = 0; i < _devices.Count; i++)
                {
                    var d = _devices[i];
                    if (i > 0) sb.Append(",");
                    sb.Append("{\"ip\":\"").Append(EscapeJson(d.Ip))
                      .Append("\",\"label\":\"").Append(EscapeJson(d.Label))
                      .Append("\",\"rule\":\"").Append(EscapeJson(d.Rule))
                      .Append("\",\"enabled\":").Append(d.Enabled ? "true" : "false")
                      .Append(",\"addedAtUtc\":\"").Append(EscapeJson(d.AddedAtUtc))
                      .Append("\",\"lastSeenUtc\":\"").Append(EscapeJson(d.LastSeenUtc)).Append("\"}");
                }
                sb.Append("]}");
                File.WriteAllText(_configPath, sb.ToString(), Encoding.UTF8);
            }
            catch { }
        }

        public static bool IsRfc1918PrivateIpv4(IPAddress address)
        {
            if (address == null) return false;
            if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
            if (address.AddressFamily != AddressFamily.InterNetwork) return false;
            byte[] b = address.GetAddressBytes();
            if (b.Length != 4) return false;
            // 10.0.0.0/8
            if (b[0] == 10) return true;
            // 172.16.0.0/12
            if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true;
            // 192.168.0.0/16
            if (b[0] == 192 && b[1] == 168) return true;
            return false;
        }

        public static string NormalizeIpString(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            IPAddress addr;
            if (!IPAddress.TryParse(raw.Trim(), out addr)) return null;
            if (addr.IsIPv4MappedToIPv6) addr = addr.MapToIPv4();
            if (addr.AddressFamily != AddressFamily.InterNetwork) return null;
            return addr.ToString();
        }

        public static List<NetworkInterfaceInfo> GetLocalIpv4Addresses()
        {
            var result = new List<NetworkInterfaceInfo>();
            try
            {
                var nics = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < nics.Length; i++)
                {
                    var nic = nics[i];
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    var props = nic.GetIPProperties();
                    if (props == null) continue;
                    foreach (var ua in props.UnicastAddresses)
                    {
                        var ip = ua.Address;
                        if (ip.AddressFamily != AddressFamily.InterNetwork) continue;
                        if (IPAddress.IsLoopback(ip)) continue;
                        result.Add(new NetworkInterfaceInfo
                        {
                            Name = nic.Name ?? "iface",
                            Ip = ip.ToString(),
                            Type = nic.NetworkInterfaceType.ToString()
                        });
                    }
                }
            }
            catch { }
            return result;
        }

        public static async Task<string> RunDiagnosticsAsync(string upstreamHost, int upstreamPort, int listenPort)
        {
            var sdbTask = ProbeLocalSdbAsync(string.IsNullOrWhiteSpace(upstreamHost) ? TargetHost : upstreamHost, upstreamPort > 0 ? upstreamPort : TargetPort, 1500);
            var dnsTask = ProbeDnsAsync("www.samsung.com");
            var pingTask = ProbeHttpPingAsync("https://www.gstatic.com/generate_204");
            var speedTask = ProbeDownloadSpeedAsync("https://speed.cloudflare.com/__down?bytes=1048576");
            var portsTask = ScanLocalPortsAsync(listenPort > 0 ? listenPort : DefaultListenPort);

            await Task.WhenAll(sdbTask, dnsTask, pingTask, speedTask, portsTask).ConfigureAwait(false);

            return "{" +
                "\"checkedAt\":\"" + DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + "\"" +
                ",\"sdb\":" + sdbTask.Result +
                ",\"dns\":" + dnsTask.Result +
                ",\"httpPing\":" + pingTask.Result +
                ",\"speed\":" + speedTask.Result +
                ",\"ports\":" + portsTask.Result +
                "}";
        }

        public static async Task<string> ScanLocalPortsAsync(int proxyPort)
        {
            var ports = new int[] { 26101, proxyPort, 8001, 8002, 8080, 9080 };
            var labels = new string[] { "sdbd", "Mercury proxy", "SmartView WS", "SmartView WSS", "Local HTTP", "DIAL / Cast" };
            var tasks = new Task<string>[ports.Length];
            for (int i = 0; i < ports.Length; i++)
            {
                int p = ports[i];
                string lbl = labels[i];
                tasks[i] = Task.Run(async () =>
                {
                    var sw = Stopwatch.StartNew();
                    bool open = false;
                    try
                    {
                        using (var c = new TcpClient())
                        {
                            var t = c.ConnectAsync("127.0.0.1", p);
                            var done = await Task.WhenAny(t, Task.Delay(350)).ConfigureAwait(false);
                            if (done == t)
                            {
                                await t.ConfigureAwait(false);
                                open = true;
                            }
                        }
                    }
                    catch { }
                    sw.Stop();
                    return "{\"port\":" + p.ToString(CultureInfo.InvariantCulture) +
                           ",\"service\":\"" + EscapeJson(lbl) +
                           "\",\"open\":" + (open ? "true" : "false") +
                           ",\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + "}";
                });
            }
            var results = await Task.WhenAll(tasks).ConfigureAwait(false);
            return "[" + string.Join(",", results) + "]";
        }

        public static async Task<string> ProbeLocalSdbAsync(string host, int port, int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                using (var client = new TcpClient())
                {
                    var task = client.ConnectAsync(host, port);
                    var done = await Task.WhenAny(task, Task.Delay(timeoutMs)).ConfigureAwait(false);
                    sw.Stop();
                    if (done != task)
                    {
                        return "{\"reachable\":false,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"detail\":\"Timed out (Developer Mode may be off or Host PC IP != 127.0.0.1)\"}";
                    }
                    await task.ConfigureAwait(false);
                    return "{\"reachable\":true,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"detail\":\"sdbd accepted TCP handshake on " + EscapeJson(host) + ":" + port.ToString(CultureInfo.InvariantCulture) + "\"}";
                }
            }
            catch (Exception ex)
            {
                sw.Stop();
                return "{\"reachable\":false,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"detail\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        private static async Task<string> ProbeDnsAsync(string hostname)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                var task = Dns.GetHostAddressesAsync(hostname);
                var done = await Task.WhenAny(task, Task.Delay(3000)).ConfigureAwait(false);
                sw.Stop();
                if (done != task)
                {
                    return "{\"ok\":false,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"host\":\"" + EscapeJson(hostname) + "\",\"detail\":\"DNS timeout\"}";
                }
                var addrs = await task.ConfigureAwait(false);
                string first = addrs != null && addrs.Length > 0 ? addrs[0].ToString() : "none";
                return "{\"ok\":" + (addrs != null && addrs.Length > 0 ? "true" : "false") +
                       ",\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) +
                       ",\"host\":\"" + EscapeJson(hostname) +
                       "\",\"detail\":\"Resolved to " + EscapeJson(first) + "\"}";
            }
            catch (Exception ex)
            {
                sw.Stop();
                return "{\"ok\":false,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"host\":\"" + EscapeJson(hostname) + "\",\"detail\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        private static async Task<string> ProbeHttpPingAsync(string url)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                using (var http = new HttpClient())
                {
                    http.Timeout = TimeSpan.FromSeconds(4);
                    using (var req = new HttpRequestMessage(HttpMethod.Get, url))
                    using (var res = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false))
                    {
                        sw.Stop();
                        return "{\"ok\":" + (res.IsSuccessStatusCode ? "true" : "false") +
                               ",\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) +
                               ",\"status\":" + ((int)res.StatusCode).ToString(CultureInfo.InvariantCulture) +
                               ",\"detail\":\"HTTP " + ((int)res.StatusCode).ToString(CultureInfo.InvariantCulture) + "\"}";
                    }
                }
            }
            catch (Exception ex)
            {
                sw.Stop();
                return "{\"ok\":false,\"latencyMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"status\":0,\"detail\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        private static async Task<string> ProbeDownloadSpeedAsync(string url)
        {
            var sw = Stopwatch.StartNew();
            long total = 0;
            try
            {
                using (var http = new HttpClient())
                {
                    http.Timeout = TimeSpan.FromSeconds(5);
                    using (var res = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false))
                    {
                        if (!res.IsSuccessStatusCode)
                        {
                            sw.Stop();
                            return "{\"ok\":false,\"mbps\":0,\"bytes\":0,\"durationMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"detail\":\"HTTP " + ((int)res.StatusCode).ToString(CultureInfo.InvariantCulture) + "\"}";
                        }
                        using (var stream = await res.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        {
                            byte[] buf = new byte[16384];
                            int n;
                            while ((n = await stream.ReadAsync(buf, 0, buf.Length).ConfigureAwait(false)) > 0)
                            {
                                total += n;
                                if (total >= 1048576 || sw.ElapsedMilliseconds > 4200) break;
                            }
                        }
                    }
                }
                sw.Stop();
                double secs = Math.Max(0.05, sw.Elapsed.TotalSeconds);
                double mbps = (total * 8.0) / (secs * 1000000.0);
                return "{\"ok\":true,\"mbps\":" + mbps.ToString("0.0", CultureInfo.InvariantCulture) +
                       ",\"bytes\":" + total.ToString(CultureInfo.InvariantCulture) +
                       ",\"durationMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) +
                       ",\"detail\":\"" + FormatBytes(total) + " in " + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + " ms\"}";
            }
            catch (Exception ex)
            {
                sw.Stop();
                return "{\"ok\":false,\"mbps\":0,\"bytes\":" + total.ToString(CultureInfo.InvariantCulture) + ",\"durationMs\":" + sw.ElapsedMilliseconds.ToString(CultureInfo.InvariantCulture) + ",\"detail\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        public static string FormatBytes(long bytes)
        {
            if (bytes < 1024) return bytes.ToString(CultureInfo.InvariantCulture) + " B";
            if (bytes < 1048576) return (bytes / 1024.0).ToString("0.0", CultureInfo.InvariantCulture) + " KB";
            if (bytes < 1073741824) return (bytes / 1048576.0).ToString("0.00", CultureInfo.InvariantCulture) + " MB";
            return (bytes / 1073741824.0).ToString("0.00", CultureInfo.InvariantCulture) + " GB";
        }

        private static AccessMode ParseMode(string s)
        {
            if (string.Equals(s, "passthrough", StringComparison.OrdinalIgnoreCase)) return AccessMode.Passthrough;
            if (string.Equals(s, "blacklist", StringComparison.OrdinalIgnoreCase)) return AccessMode.Blacklist;
            return AccessMode.Whitelist;
        }

        private static string ModeToString(AccessMode mode)
        {
            if (mode == AccessMode.Passthrough) return "passthrough";
            if (mode == AccessMode.Blacklist) return "blacklist";
            return "whitelist";
        }

        public static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\\') sb.Append("\\\\");
                else if (c == '"') sb.Append("\\\"");
                else if (c == '\b') sb.Append("\\b");
                else if (c == '\f') sb.Append("\\f");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\t') sb.Append("\\t");
                else if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                else sb.Append(c);
            }
            return sb.ToString();
        }

        public static string ExtractJsonString(string json, string key)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return null;
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"");
            if (!m.Success) return null;
            try { return Regex.Unescape(m.Groups[1].Value); }
            catch { return m.Groups[1].Value; }
        }

        public static int ExtractJsonInt(string json, string key, int fallback)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return fallback;
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(-?[0-9]+)");
            if (!m.Success) return fallback;
            int v;
            return int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out v) ? v : fallback;
        }

        public static bool ExtractJsonBool(string json, string key, bool fallback)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return fallback;
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
            if (!m.Success) return fallback;
            return string.Equals(m.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
        }

        private static void SafeClose(TcpClient client)
        {
            try { if (client != null) client.Close(); } catch { }
        }

        public void Dispose()
        {
            Stop("Mercury shutting down.");
        }
    }
}
