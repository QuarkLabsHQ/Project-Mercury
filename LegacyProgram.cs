using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using ElmSharp;
using Tizen.Applications;
using Tizen.WebView;

namespace ProjectMercury
{
    public class LegacyProgram : CoreUIApplication
    {
        private const string LogTag = "Mercury";

        private Window _window;
        private Background _bg;
        private WebView _webView;
        private SdbProxyServer _proxy;
        private AppRedirectWatcher _watcher;
        private MercuryApiServer _api;
        private string _homeUrl;
        private int _screenW = 1920;
        private int _screenH = 1080;

        private string _lastKeyName = "";
        private long _lastKeyTicks;

        protected override void OnCreate()
        {
            base.OnCreate();

            var resDir = Current.DirectoryInfo.Resource;
            var indexPath = Path.Combine(resDir, "web", "index.html");
            if (!File.Exists(indexPath))
            {
                resDir = Current.DirectoryInfo.SharedResource;
                indexPath = Path.Combine(resDir, "web", "index.html");
            }
            _homeUrl = new Uri(indexPath).AbsoluteUri;

            _proxy = new SdbProxyServer(Current.DirectoryInfo.Data);
            _proxy.StateChanged += (json) => EmitEvent("state", json);
            _proxy.ApprovalRequested += (json) => EmitEvent("approvalRequest", json);
            _proxy.ApprovalResolved += (json) => EmitEvent("approvalResolved", json);
            _proxy.LogAppended += (json) => EmitEvent("log", json);

            _watcher = new AppRedirectWatcher(
                Current.DirectoryInfo.Data,
                LaunchAppById,
                (a, ip, d) => _proxy.LogExternal(a, ip, d)
            );
            _watcher.StateChanged += (json) => EmitEvent("redirects", json);
            _watcher.StartIfEnabled();

            _api = new MercuryApiServer(
                Current.DirectoryInfo.Data,
                _proxy,
                _watcher,
                BuildSystemInfoJson,
                LaunchAppById,
                OpenUrlInBrowser,
                (a, ip, d) => _proxy.LogExternal(a, ip, d)
            );
            _api.StateChanged += (json) => EmitEvent("apiState", json);
            _api.PermissionRequested += (json) => EmitEvent("apiPermissionRequest", json);

            _window = new Window("Mercury")
            {
                AutoDeletion = true
            };
            _window.AvailableRotations = DisplayRotation.Degree_0;
            _window.BackButtonPressed += (s, e) => DispatchKey("XF86Back", 10009, "back", "down");
            _window.KeyDown += OnKeyDown;
            _window.Resized += OnWindowResized;

            _bg = new Background(_window)
            {
                Color = new Color(12, 17, 23)
            };
            _bg.SetWeight(1.0, 1.0);
            _window.AddResizeObject(_bg);
            _bg.Show();

            var sz = _window.ScreenSize;
            if (sz.Width > 0 && sz.Height > 0)
            {
                _screenW = sz.Width;
                _screenH = sz.Height;
            }

            _webView = new WebView(_window);
            var settings = _webView.GetSettings();
            settings.JavaScriptEnabled = true;
            settings.LoadImageAutomatically = true;

            _webView.SetWeight(1.0, 1.0);
            _window.AddResizeObject(_webView);
            _webView.AddJavaScriptMessageHandler("mercuryBridge", OnBridgeMessage);
            _webView.LoadFinished += OnLoadFinished;
            _webView.KeyDown += OnKeyDown;
            _webView.Move(0, 0);
            _webView.Resize(_screenW, _screenH);
            _webView.Show();

            _window.Show();
            _webView.SetFocus(true);
            _webView.LoadUrl(_homeUrl);
        }

        protected override void OnTerminate()
        {
            try
            {
                if (_api != null)
                {
                    _api.Dispose();
                    _api = null;
                }
                if (_watcher != null)
                {
                    _watcher.Dispose();
                    _watcher = null;
                }
                if (_proxy != null)
                {
                    _proxy.Dispose();
                    _proxy = null;
                }
            }
            catch { }
            base.OnTerminate();
            Chromium.Shutdown();
        }

        private void OnWindowResized(object sender, EventArgs e)
        {
            var g = _window.Geometry;
            if (g.Width <= 0 || g.Height <= 0) return;
            _screenW = g.Width;
            _screenH = g.Height;
            if (_webView != null)
            {
                _webView.Resize(_screenW, _screenH);
            }
        }

        private void OnLoadFinished(object sender, EventArgs e)
        {
            _webView.SetFocus(true);
            EmitEvent("state", _proxy.GetStateJson());
            EmitEvent("redirects", _watcher.GetStateJson());
            EmitEvent("apiState", _api.GetStateJson());
            EmitEvent("installedApps", MercuryApiServer.GetInstalledAppsJson());
            EmitEvent("systemInfo", BuildSystemInfoJson());
        }

        private void EmitEvent(string type, string payloadJson)
        {
            if (_webView == null) return;
            string safeType = SdbProxyServer.EscapeJson(type);
            string body = string.IsNullOrEmpty(payloadJson) ? "null" : payloadJson;
            string js = "window.Mercury && window.Mercury.app && typeof window.Mercury.app.onNativeEvent === 'function' && window.Mercury.app.onNativeEvent('" + safeType + "', " + body + ");";
            try
            {
                EcoreMainloop.PostAndWakeUp(() =>
                {
                    try
                    {
                        if (_webView != null) _webView.Eval(js);
                    }
                    catch { }
                });
            }
            catch { }
        }

        private void OnBridgeMessage(JavaScriptMessage message)
        {
            var raw = message != null ? message.GetBodyAsString() : null;
            if (string.IsNullOrWhiteSpace(raw) || _proxy == null) return;

            try
            {
                string action = SdbProxyServer.ExtractJsonString(raw, "action");
                if (string.IsNullOrEmpty(action)) return;

                if (action == "getState")
                {
                    EmitEvent("state", _proxy.GetStateJson());
                }
                else if (action == "getSystemInfo")
                {
                    EmitEvent("systemInfo", BuildSystemInfoJson());
                }
                else if (action == "startProxy")
                {
                    string err;
                    if (!_proxy.Start(out err) && !string.IsNullOrEmpty(err))
                    {
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                    }
                }
                else if (action == "stopProxy")
                {
                    _proxy.Stop("Stopped from TV controls.");
                }
                else if (action == "killAll")
                {
                    int count = _proxy.KillAllSessions();
                    EmitEvent("toast", "{\"message\":\"Disconnected " + count.ToString(CultureInfo.InvariantCulture) + " active session(s).\",\"level\":\"info\"}");
                }
                else if (action == "disconnectSession")
                {
                    int sid = SdbProxyServer.ExtractJsonInt(raw, "sessionId", -1);
                    if (sid > 0) _proxy.DisconnectSession(sid);
                }
                else if (action == "setMode")
                {
                    _proxy.SetMode(SdbProxyServer.ExtractJsonString(raw, "mode") ?? "whitelist");
                }
                else if (action == "setPort")
                {
                    int port = SdbProxyServer.ExtractJsonInt(raw, "port", SdbProxyServer.DefaultListenPort);
                    string err;
                    if (!_proxy.SetListenPort(port, out err))
                    {
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                    }
                }
                else if (action == "setAutoOff")
                {
                    _proxy.SetAutoOffMinutes(SdbProxyServer.ExtractJsonInt(raw, "minutes", 30));
                }
                else if (action == "setUpstream")
                {
                    string uHost = SdbProxyServer.ExtractJsonString(raw, "host") ?? SdbProxyServer.TargetHost;
                    int uPort = SdbProxyServer.ExtractJsonInt(raw, "port", SdbProxyServer.TargetPort);
                    string err;
                    if (!_proxy.SetUpstreamTarget(uHost, uPort, out err))
                    {
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                    }
                }
                else if (action == "setMaxSessions")
                {
                    _proxy.SetMaxSessions(SdbProxyServer.ExtractJsonInt(raw, "limit", 8));
                }
                else if (action == "resolveApproval")
                {
                    string reqId = SdbProxyServer.ExtractJsonString(raw, "requestId");
                    string decision = SdbProxyServer.ExtractJsonString(raw, "decision") ?? "drop";
                    string label = SdbProxyServer.ExtractJsonString(raw, "label") ?? "";
                    if (!string.IsNullOrEmpty(reqId))
                    {
                        _proxy.ResolveApproval(reqId, decision, label);
                    }
                }
                else if (action == "upsertDevice")
                {
                    string ip = SdbProxyServer.ExtractJsonString(raw, "ip");
                    string label = SdbProxyServer.ExtractJsonString(raw, "label");
                    string rule = SdbProxyServer.ExtractJsonString(raw, "rule") ?? "allow";
                    bool enabled = SdbProxyServer.ExtractJsonBool(raw, "enabled", true);
                    if (!_proxy.UpsertDevice(ip, label, rule, enabled))
                    {
                        EmitEvent("toast", "{\"message\":\"Enter a valid IPv4 address.\",\"level\":\"error\"}");
                    }
                }
                else if (action == "toggleDevice")
                {
                    string ip = SdbProxyServer.ExtractJsonString(raw, "ip");
                    bool enabled = SdbProxyServer.ExtractJsonBool(raw, "enabled", true);
                    _proxy.ToggleDevice(ip, enabled);
                }
                else if (action == "removeDevice")
                {
                    _proxy.RemoveDevice(SdbProxyServer.ExtractJsonString(raw, "ip"));
                }
                else if (action == "clearLogs")
                {
                    _proxy.ClearLogs();
                }
                else if (action == "resetConfig")
                {
                    _proxy.ResetConfig();
                    EmitEvent("toast", "{\"message\":\"Reset to safe defaults.\",\"level\":\"info\"}");
                }
                else if (action == "probeSdb")
                {
                    Task.Run(async () =>
                    {
                        string res = await SdbProxyServer.ProbeLocalSdbAsync(_proxy.UpstreamHost, _proxy.UpstreamPort, 1500).ConfigureAwait(false);
                        EmitEvent("sdbProbe", res);
                    });
                }
                else if (action == "runDiagnostics")
                {
                    Task.Run(async () =>
                    {
                        string res = await SdbProxyServer.RunDiagnosticsAsync(_proxy.UpstreamHost, _proxy.UpstreamPort, _proxy.ListenPort).ConfigureAwait(false);
                        EmitEvent("diagnostics", res);
                    });
                }
                else if (action == "launchApp")
                {
                    LaunchAppById(SdbProxyServer.ExtractJsonString(raw, "appId"));
                }
                else if (action == "openUrl")
                {
                    OpenUrlInBrowser(SdbProxyServer.ExtractJsonString(raw, "url"));
                }
                else if (action == "getRedirects")
                {
                    EmitEvent("redirects", _watcher.GetStateJson());
                }
                else if (action == "setRedirectEnabled")
                {
                    _watcher.SetEnabled(SdbProxyServer.ExtractJsonBool(raw, "enabled", false));
                }
                else if (action == "upsertRedirect")
                {
                    string rid = SdbProxyServer.ExtractJsonString(raw, "id");
                    string rLabel = SdbProxyServer.ExtractJsonString(raw, "label");
                    string rSrc = SdbProxyServer.ExtractJsonString(raw, "sourceAppId");
                    string rDst = SdbProxyServer.ExtractJsonString(raw, "targetAppId");
                    bool rEn = SdbProxyServer.ExtractJsonBool(raw, "enabled", true);
                    string rErr;
                    if (!_watcher.UpsertRule(rid, rLabel, rSrc, rDst, rEn, out rErr))
                    {
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(rErr) + "\",\"level\":\"error\"}");
                    }
                }
                else if (action == "toggleRedirect")
                {
                    _watcher.ToggleRule(SdbProxyServer.ExtractJsonString(raw, "id"), SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                }
                else if (action == "removeRedirect")
                {
                    _watcher.RemoveRule(SdbProxyServer.ExtractJsonString(raw, "id"));
                }
                else if (action == "clearRedirects")
                {
                    _watcher.ClearRules();
                }
                else if (action == "testRedirect")
                {
                    _watcher.TestRule(SdbProxyServer.ExtractJsonString(raw, "id"));
                }
                else if (action == "getInstalledApps")
                {
                    EmitEvent("installedApps", MercuryApiServer.GetInstalledAppsJson());
                }
                else if (action == "getApiState")
                {
                    EmitEvent("apiState", _api.GetStateJson());
                }
                else if (action == "startApi")
                {
                    string aErr;
                    if (!_api.Start(out aErr) && !string.IsNullOrEmpty(aErr))
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(aErr) + "\",\"level\":\"error\"}");
                }
                else if (action == "stopApi")
                {
                    _api.Stop();
                }
                else if (action == "setApiPort")
                {
                    string aErr;
                    if (!_api.SetPort(SdbProxyServer.ExtractJsonInt(raw, "port", MercuryApiServer.DefaultPort), out aErr))
                        EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(aErr) + "\",\"level\":\"error\"}");
                }
                else if (action == "setApiPopup")
                {
                    _api.SetPopupOnRequest(SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                }
                else if (action == "resolveApiPermission")
                {
                    _api.ResolvePermission(
                        SdbProxyServer.ExtractJsonString(raw, "requestId"),
                        SdbProxyServer.ExtractJsonString(raw, "decision") ?? "deny",
                        SdbProxyServer.ExtractJsonString(raw, "scopes") ?? "read,apps,proxy,remote,system");
                }
                else if (action == "toggleApiGrant")
                {
                    _api.ToggleGrant(SdbProxyServer.ExtractJsonString(raw, "token"), SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                }
                else if (action == "revokeApiGrant")
                {
                    _api.RevokeGrant(SdbProxyServer.ExtractJsonString(raw, "token"));
                }
                else if (action == "powerAction")
                {
                    bool isRestart = SdbProxyServer.ExtractJsonString(raw, "mode") == "restart";
                    bool ok = MercuryApiServer.SendPowerCommand(isRestart);
                    if (!ok)
                    {
                        EmitEvent("toast", "{\"message\":\"TV firmware blocks direct " + (isRestart ? "restart" : "power off") + " from third-party apps.\",\"level\":\"warning\"}");
                    }
                }
                else if (action == "exit")
                {
                    Exit();
                }
            }
            catch (Exception ex)
            {
                Tizen.Log.Warn(LogTag, "Legacy bridge error: " + ex.Message);
            }
        }

        private string BuildSystemInfoJson()
        {
            string tizenVer = TryGetTizenSystemString("http://tizen.org/feature/platform.version");
            string model = TryGetTizenSystemString("http://tizen.org/system/model_name");
            string manufacturer = TryGetTizenSystemString("http://tizen.org/system/manufacturer");
            string platformName = TryGetTizenSystemString("http://tizen.org/system/platform.name");

            if (string.IsNullOrEmpty(tizenVer)) tizenVer = "5.5-7.0";
            if (string.IsNullOrEmpty(model)) model = "Samsung Tizen TV";
            if (string.IsNullOrEmpty(manufacturer)) manufacturer = "Samsung";
            if (string.IsNullOrEmpty(platformName)) platformName = "Tizen";

            long managedMemBytes = 0;
            try { managedMemBytes = GC.GetTotalMemory(false); } catch { }

            string storageSummary = "Unavailable";
            try
            {
                var dataPath = Current.DirectoryInfo.Data;
                var root = Path.GetPathRoot(dataPath);
                if (!string.IsNullOrEmpty(root))
                {
                    var di = new DriveInfo(root);
                    if (di.IsReady)
                    {
                        storageSummary = SdbProxyServer.FormatBytes(di.AvailableFreeSpace) + " free / " + SdbProxyServer.FormatBytes(di.TotalSize);
                    }
                }
            }
            catch { }

            var ips = SdbProxyServer.GetLocalIpv4Addresses();
            var ipsJson = new System.Text.StringBuilder("[");
            for (int i = 0; i < ips.Count; i++)
            {
                if (i > 0) ipsJson.Append(",");
                ipsJson.Append("{\"name\":\"").Append(SdbProxyServer.EscapeJson(ips[i].Name))
                       .Append("\",\"ip\":\"").Append(SdbProxyServer.EscapeJson(ips[i].Ip))
                       .Append("\",\"type\":\"").Append(SdbProxyServer.EscapeJson(ips[i].Type)).Append("\"}");
            }
            ipsJson.Append("]");

            var hostTarget = "Tizen Legacy (ElmSharp)";
#if TIZEN4_0
            hostTarget = "Tizen 4.0 (tizen40)";
#elif TIZEN5_0
            hostTarget = "Tizen 5.0 (tizen50)";
#else
            hostTarget = "Tizen 5.5-6.5 (tizen60)";
#endif
            return "{" +
                "\"isNative\":true" +
                ",\"hostTarget\":\"" + SdbProxyServer.EscapeJson(hostTarget) + "\"" +
                ",\"tizenVersion\":\"" + SdbProxyServer.EscapeJson(tizenVer) + "\"" +
                ",\"platformName\":\"" + SdbProxyServer.EscapeJson(platformName) + "\"" +
                ",\"manufacturer\":\"" + SdbProxyServer.EscapeJson(manufacturer) + "\"" +
                ",\"model\":\"" + SdbProxyServer.EscapeJson(model) + "\"" +
                ",\"screenWidth\":" + _screenW.ToString(CultureInfo.InvariantCulture) +
                ",\"screenHeight\":" + _screenH.ToString(CultureInfo.InvariantCulture) +
                ",\"runtime\":\"Tizen .NET 6.0 (Mono/CoreCLR)\"" +
                ",\"architecture\":\"arm\"" +
                ",\"managedMemory\":\"" + SdbProxyServer.EscapeJson(SdbProxyServer.FormatBytes(managedMemBytes)) + "\"" +
                ",\"storage\":\"" + SdbProxyServer.EscapeJson(storageSummary) + "\"" +
                ",\"localIps\":" + ipsJson.ToString() +
                "}";
        }

        private static string TryGetTizenSystemString(string key)
        {
            try
            {
                var asms = AppDomain.CurrentDomain.GetAssemblies();
                Type t = null;
                for (int i = 0; i < asms.Length; i++)
                {
                    t = asms[i].GetType("Tizen.System.Information");
                    if (t != null) break;
                }
                if (t == null) return "";
                var methods = t.GetMethods(BindingFlags.Public | BindingFlags.Static);
                for (int i = 0; i < methods.Length; i++)
                {
                    var m = methods[i];
                    if (m.Name != "TryGetValue" || !m.IsGenericMethodDefinition) continue;
                    var gm = m.MakeGenericMethod(typeof(string));
                    object[] args = new object[] { key, null };
                    var ok = gm.Invoke(null, args);
                    if (ok is bool b && b && args[1] != null)
                    {
                        return args[1].ToString();
                    }
                }
            }
            catch { }
            return "";
        }

        private void LaunchAppById(string appId)
        {
            if (string.IsNullOrWhiteSpace(appId))
            {
                EmitEvent("toast", "{\"message\":\"No App ID configured.\",\"level\":\"warning\"}");
                return;
            }
            try
            {
                var ctrl = new AppControl
                {
                    ApplicationId = appId.Trim(),
                    Operation = AppControlOperations.Default
                };
                AppControl.SendLaunchRequest(ctrl, (req, reply, result) =>
                {
                    if (result != AppControlReplyResult.Succeeded)
                    {
                        EmitEvent("toast", "{\"message\":\"Launch rejected by TV OS (" + SdbProxyServer.EscapeJson(result.ToString()) + ").\",\"level\":\"warning\"}");
                    }
                });
            }
            catch (Exception ex)
            {
                EmitEvent("toast", "{\"message\":\"Cannot launch " + SdbProxyServer.EscapeJson(appId) + ": " + SdbProxyServer.EscapeJson(ex.Message) + "\",\"level\":\"error\"}");
            }
        }

        private void OpenUrlInBrowser(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return;
            try
            {
                var ctrl = new AppControl
                {
                    Operation = AppControlOperations.View,
                    Uri = url.Trim()
                };
                AppControl.SendLaunchRequest(ctrl, (req, reply, result) =>
                {
                    if (result != AppControlReplyResult.Succeeded)
                    {
                        EmitEvent("toast", "{\"message\":\"Open URL rejected (" + SdbProxyServer.EscapeJson(result.ToString()) + ").\",\"level\":\"warning\"}");
                    }
                });
            }
            catch (Exception ex)
            {
                EmitEvent("toast", "{\"message\":\"Cannot open URL: " + SdbProxyServer.EscapeJson(ex.Message) + "\",\"level\":\"error\"}");
            }
        }

        private static string MapRemoteAction(string name)
        {
            string lower = (name ?? "").ToLowerInvariant();
            if (name == "Left" || name == "ArrowLeft") return "left";
            if (name == "Right" || name == "ArrowRight") return "right";
            if (name == "Up" || name == "ArrowUp") return "up";
            if (name == "Down" || name == "ArrowDown") return "down";
            if (name == "Return" || name == "Select" || name == "KP_Enter" || name == "XF86Select" || name == "Enter") return "enter";
            if (name == "XF86Back" || name == "Escape" || name == "Back") return "back";
            if (lower == "xf86home" || lower == "home" || lower == "smarthub" || lower == "xf86smarthub") return "home";
            if (lower == "xf86menu" || lower == "menu") return "menu";
            if (lower == "xf86tools" || lower == "tools" || lower == "settings" || lower == "xf86settings") return "tools";
            if (lower == "xf86source" || lower == "source" || lower == "input") return "source";
            if (lower == "xf86guide" || lower == "guide" || lower == "epg") return "guide";
            if (lower == "xf86exit" || lower == "exit") return "exit";
            if (lower == "xf86info" || lower == "info") return "info";
            if (lower == "xf86search" || lower == "search") return "search";
            if (lower == "xf86voice" || lower == "voice" || lower == "bixby") return "voice";
            if (lower == "xf86www" || lower == "browser" || lower == "internet" || lower == "xf86homepage") return "browser";
            if (name == "XF86Red" || name == "ColorF0Red" || name == "Red") return "red";
            if (name == "XF86Green" || name == "ColorF1Green" || name == "Green") return "green";
            if (name == "XF86Yellow" || name == "ColorF2Yellow" || name == "Yellow") return "yellow";
            if (name == "XF86Blue" || name == "ColorF3Blue" || name == "Blue") return "blue";
            if (name == "XF86AudioPlay" || name == "XF86AudioPause" || name == "XF86AudioPlayPause" || name == "XF86PlayPause") return "playpause";
            if (name == "XF86AudioStop") return "stop";
            if (name == "XF86AudioRewind" || lower == "mediarewind") return "rewind";
            if (name == "XF86AudioForward" || lower == "mediafastforward") return "ff";
            if (lower == "xf86audioprev" || lower == "mediatrackprevious") return "prev";
            if (lower == "xf86audionext" || lower == "mediatracknext") return "next";
            if (lower == "xf86audiorecord" || lower == "record" || lower == "mediarecord") return "record";
            if (lower == "xf86audioraisevolume" || lower == "volumeup") return "volup";
            if (lower == "xf86audiolowervolume" || lower == "volumedown") return "voldown";
            if (lower == "xf86audiomute" || lower == "volumemute" || lower == "mute") return "mute";
            if (lower == "xf86raisechannel" || lower == "channelup") return "chup";
            if (lower == "xf86lowerchannel" || lower == "channeldown") return "chdown";
            if (lower == "xf86channellist" || lower == "channellist") return "chlist";
            if (lower == "xf86previouschannel" || lower == "previouschannel") return "prevch";
            if (lower.Contains("caption") || lower.Contains("subtitle")) return "caption";
            if (lower.Contains("ambient")) return "ambient";
            if (lower.Contains("multiview")) return "multiview";
            if (lower.Contains("emanual") || lower.Contains("manual")) return "emanual";
            if (lower.Contains("picturesize") || lower.Contains("aspect")) return "picturesize";
            if (lower == "xf86extra" || lower == "extra" || lower == "more" || lower == "123") return "extra";
            if (lower == "sleep" || lower == "xf86sleep") return "sleep";
            if (lower.Contains("netflix")) return "netflix";
            if (lower.Contains("prime") || lower.Contains("amazon")) return "prime";
            if (lower.Contains("youtube")) return "youtube";
            if (lower.Contains("disney")) return "disney";
            if (lower.Contains("tvplus") || lower.Contains("samsungtv")) return "tvplus";
            if (lower.Contains("hulu")) return "hulu";
            if (lower.Contains("appletv") || lower.Contains("apple")) return "appletv";
            if (lower.Contains("rakuten")) return "rakuten";
            if (lower.Contains("shodan")) return "shodan";
            if (name != null && name.Length == 1 && name[0] >= '0' && name[0] <= '9') return "num" + name;
            return null;
        }

        private static int GuessKeyCode(string name)
        {
            if (name == "Left" || name == "ArrowLeft") return 37;
            if (name == "Up" || name == "ArrowUp") return 38;
            if (name == "Right" || name == "ArrowRight") return 39;
            if (name == "Down" || name == "ArrowDown") return 40;
            if (name == "Return" || name == "Select" || name == "KP_Enter" || name == "XF86Select" || name == "Enter") return 13;
            if (name == "XF86Back" || name == "Back") return 10009;
            if (name == "Escape") return 27;
            if (name == "XF86Red" || name == "ColorF0Red" || name == "Red") return 403;
            if (name == "XF86Green" || name == "ColorF1Green" || name == "Green") return 404;
            if (name == "XF86Yellow" || name == "ColorF2Yellow" || name == "Yellow") return 405;
            if (name == "XF86Blue" || name == "ColorF3Blue" || name == "Blue") return 406;
            if (name == "XF86AudioPlay" || name == "XF86AudioPlayPause" || name == "XF86PlayPause") return 415;
            if (name == "XF86AudioPause") return 19;
            if (name == "XF86AudioStop") return 413;
            if (name == "XF86AudioRewind" || name == "XF86AudioPrev") return 412;
            if (name == "XF86AudioForward" || name == "XF86AudioNext") return 417;
            if (name == "XF86Info" || name == "Info") return 457;
            return 0;
        }

        private bool DispatchKey(string name, int code, string action, string state)
        {
            string payload = "{\"keyName\":\"" + SdbProxyServer.EscapeJson(name ?? "") +
                             "\",\"keyCode\":" + code.ToString(CultureInfo.InvariantCulture) +
                             ",\"action\":\"" + SdbProxyServer.EscapeJson(action ?? "unmapped") +
                             "\",\"state\":\"" + SdbProxyServer.EscapeJson(state ?? "down") +
                             "\",\"source\":\"native-elm\"}";

            _webView.Eval(
                "window.Mercury && window.Mercury.app && typeof window.Mercury.app.handleNativeKey === 'function' && window.Mercury.app.handleNativeKey(" + payload + ");"
            );

            return action == "back" || action == "red" || action == "green" || action == "yellow" || action == "blue"
                || action == "playpause" || action == "stop" || action == "rewind" || action == "ff" || action == "info";
        }

        private void OnKeyDown(object sender, EvasKeyEventArgs e)
        {
            var name = e != null ? e.KeyName : "";
            if (string.IsNullOrEmpty(name)) return;

            var nowTicks = DateTime.UtcNow.Ticks;
            if (name == _lastKeyName && (nowTicks - _lastKeyTicks) < TimeSpan.TicksPerMillisecond * 40) return;
            _lastKeyName = name;
            _lastKeyTicks = nowTicks;

            var action = MapRemoteAction(name);
            Tizen.Log.Info(LogTag, "Legacy key name='" + name + "' action='" + (action ?? "unmapped") + "'");
            if (DispatchKey(name, GuessKeyCode(name), action, "down"))
            {
                e.Flags |= EvasEventFlag.OnHold;
            }
        }

        static void Main(string[] args)
        {
            Elementary.Initialize();
            Elementary.ThemeOverlay();
            Chromium.Initialize();
            var app = new LegacyProgram();
            app.Run(args);
        }
    }
}
