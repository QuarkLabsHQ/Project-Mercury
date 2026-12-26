using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Tizen.Applications;
using Tizen.NUI;
using Tizen.NUI.BaseComponents;

namespace ProjectMercury
{
    public class Program : NUIApplication
    {
        private const string LogTag = "Mercury";
        private static readonly Color BgColor = new Color(0.047f, 0.067f, 0.090f, 1.0f);

        private WebView _webView;
        private SdbProxyServer _proxy;
        private AppRedirectWatcher _watcher;
        private MercuryApiServer _api;
        private string _homeUrl;
        private int _screenW = 1920;
        private int _screenH = 1080;

        private string _lastKeySig = "";
        private uint _lastKeyTime;
        private long _lastKeyTicks;

        protected override void OnCreate()
        {
            base.OnCreate();

            var resDir = Current.DirectoryInfo.Resource;
            var indexPath = System.IO.Path.Combine(resDir, "web", "index.html");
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

#if NET8_0_OR_GREATER
            var window = Window.Default;
#else
            var window = Window.Instance;
#endif
            window.BackgroundColor = BgColor;
            window.KeyEvent += OnWindowKeyEvent;
            window.Resized += OnWindowResized;

            if (window.WindowSize != null && window.WindowSize.Width > 0 && window.WindowSize.Height > 0)
            {
                _screenW = window.WindowSize.Width;
                _screenH = window.WindowSize.Height;
            }

            _webView = new WebView
            {
                Position2D = new Position2D(0, 0),
                Size2D = new Size2D(_screenW, _screenH),
                WidthResizePolicy = ResizePolicyType.FillToParent,
                HeightResizePolicy = ResizePolicyType.FillToParent,
                ContentBackgroundColor = BgColor,
                EnableJavaScript = true,
                LoadImagesAutomatically = true,
                MouseEventsEnabled = true,
                KeyEventsEnabled = true,
                CursorEnabledByClient = false,
                TileCoverAreaMultiplier = 1.5f,
                PageZoomFactor = 1.0f,
                Focusable = true
            };

            _webView.AddJavaScriptMessageHandler("mercuryBridge", OnBridgeMessage);
            _webView.PageLoadFinished += OnPageLoadFinished;
            _webView.KeyEvent += OnWebViewKeyEvent;

            window.Add(_webView);
            FocusWebView();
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
        }

        private void OnWindowResized(object sender, Window.ResizedEventArgs e)
        {
            if (e?.WindowSize == null || e.WindowSize.Width <= 0 || e.WindowSize.Height <= 0) return;
            _screenW = e.WindowSize.Width;
            _screenH = e.WindowSize.Height;
            if (_webView != null)
            {
                _webView.Size2D = new Size2D(_screenW, _screenH);
            }
        }

        private void FocusWebView()
        {
            if (_webView == null) return;
            try
            {
                FocusManager.Instance.SetCurrentFocusView(_webView);
            }
            catch (Exception ex)
            {
                Tizen.Log.Warn(LogTag, "SetCurrentFocusView failed: " + ex.Message);
            }
        }

        private void OnPageLoadFinished(object sender, WebViewPageLoadEventArgs e)
        {
            FocusWebView();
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
                CoreApplication.Post(() =>
                {
                    try
                    {
                        if (_webView != null) _webView.EvaluateJavaScript(js);
                    }
                    catch { }
                });
            }
            catch { }
        }

        private void OnBridgeMessage(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw) || _proxy == null) return;
            try
            {
                string action = SdbProxyServer.ExtractJsonString(raw, "action");
                if (string.IsNullOrEmpty(action)) return;

                switch (action)
                {
                    case "getState":
                        EmitEvent("state", _proxy.GetStateJson());
                        break;
                    case "getSystemInfo":
                        EmitEvent("systemInfo", BuildSystemInfoJson());
                        break;
                    case "startProxy":
                        {
                            string err;
                            if (!_proxy.Start(out err) && !string.IsNullOrEmpty(err))
                            {
                                EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                            }
                            break;
                        }
                    case "stopProxy":
                        _proxy.Stop("Stopped from TV controls.");
                        break;
                    case "killAll":
                        {
                            int count = _proxy.KillAllSessions();
                            EmitEvent("toast", "{\"message\":\"Disconnected " + count.ToString(CultureInfo.InvariantCulture) + " active session(s).\",\"level\":\"info\"}");
                            break;
                        }
                    case "disconnectSession":
                        {
                            int sid = SdbProxyServer.ExtractJsonInt(raw, "sessionId", -1);
                            if (sid > 0) _proxy.DisconnectSession(sid);
                            break;
                        }
                    case "setMode":
                        _proxy.SetMode(SdbProxyServer.ExtractJsonString(raw, "mode") ?? "whitelist");
                        break;
                    case "setPort":
                        {
                            int port = SdbProxyServer.ExtractJsonInt(raw, "port", SdbProxyServer.DefaultListenPort);
                            string err;
                            if (!_proxy.SetListenPort(port, out err))
                            {
                                EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                            }
                            break;
                        }
                    case "setAutoOff":
                        _proxy.SetAutoOffMinutes(SdbProxyServer.ExtractJsonInt(raw, "minutes", 30));
                        break;
                    case "setUpstream":
                        {
                            string uHost = SdbProxyServer.ExtractJsonString(raw, "host") ?? SdbProxyServer.TargetHost;
                            int uPort = SdbProxyServer.ExtractJsonInt(raw, "port", SdbProxyServer.TargetPort);
                            string err;
                            if (!_proxy.SetUpstreamTarget(uHost, uPort, out err))
                            {
                                EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(err) + "\",\"level\":\"error\"}");
                            }
                            break;
                        }
                    case "setMaxSessions":
                        _proxy.SetMaxSessions(SdbProxyServer.ExtractJsonInt(raw, "limit", 8));
                        break;
                    case "resolveApproval":
                        {
                            string reqId = SdbProxyServer.ExtractJsonString(raw, "requestId");
                            string decision = SdbProxyServer.ExtractJsonString(raw, "decision") ?? "drop";
                            string label = SdbProxyServer.ExtractJsonString(raw, "label") ?? "";
                            if (!string.IsNullOrEmpty(reqId))
                            {
                                _proxy.ResolveApproval(reqId, decision, label);
                            }
                            break;
                        }
                    case "upsertDevice":
                        {
                            string ip = SdbProxyServer.ExtractJsonString(raw, "ip");
                            string label = SdbProxyServer.ExtractJsonString(raw, "label");
                            string rule = SdbProxyServer.ExtractJsonString(raw, "rule") ?? "allow";
                            bool enabled = SdbProxyServer.ExtractJsonBool(raw, "enabled", true);
                            if (!_proxy.UpsertDevice(ip, label, rule, enabled))
                            {
                                EmitEvent("toast", "{\"message\":\"Enter a valid IPv4 address.\",\"level\":\"error\"}");
                            }
                            break;
                        }
                    case "toggleDevice":
                        {
                            string ip = SdbProxyServer.ExtractJsonString(raw, "ip");
                            bool enabled = SdbProxyServer.ExtractJsonBool(raw, "enabled", true);
                            _proxy.ToggleDevice(ip, enabled);
                            break;
                        }
                    case "removeDevice":
                        _proxy.RemoveDevice(SdbProxyServer.ExtractJsonString(raw, "ip"));
                        break;
                    case "clearLogs":
                        _proxy.ClearLogs();
                        break;
                    case "resetConfig":
                        _proxy.ResetConfig();
                        EmitEvent("toast", "{\"message\":\"Reset to safe defaults.\",\"level\":\"info\"}");
                        break;
                    case "probeSdb":
                        Task.Run(async () =>
                        {
                            string res = await SdbProxyServer.ProbeLocalSdbAsync(_proxy.UpstreamHost, _proxy.UpstreamPort, 1500).ConfigureAwait(false);
                            EmitEvent("sdbProbe", res);
                        });
                        break;
                    case "runDiagnostics":
                        Task.Run(async () =>
                        {
                            string res = await SdbProxyServer.RunDiagnosticsAsync(_proxy.UpstreamHost, _proxy.UpstreamPort, _proxy.ListenPort).ConfigureAwait(false);
                            EmitEvent("diagnostics", res);
                        });
                        break;
                    case "launchApp":
                        {
                            string appId = SdbProxyServer.ExtractJsonString(raw, "appId");
                            LaunchAppById(appId);
                            break;
                        }
                    case "openUrl":
                        {
                            string url = SdbProxyServer.ExtractJsonString(raw, "url");
                            OpenUrlInBrowser(url);
                            break;
                        }
                    case "getRedirects":
                        EmitEvent("redirects", _watcher.GetStateJson());
                        break;
                    case "setRedirectEnabled":
                        _watcher.SetEnabled(SdbProxyServer.ExtractJsonBool(raw, "enabled", false));
                        break;
                    case "upsertRedirect":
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
                            break;
                        }
                    case "toggleRedirect":
                        _watcher.ToggleRule(SdbProxyServer.ExtractJsonString(raw, "id"), SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                        break;
                    case "removeRedirect":
                        _watcher.RemoveRule(SdbProxyServer.ExtractJsonString(raw, "id"));
                        break;
                    case "clearRedirects":
                        _watcher.ClearRules();
                        break;
                    case "testRedirect":
                        _watcher.TestRule(SdbProxyServer.ExtractJsonString(raw, "id"));
                        break;
                    case "getInstalledApps":
                        EmitEvent("installedApps", MercuryApiServer.GetInstalledAppsJson());
                        break;
                    case "getApiState":
                        EmitEvent("apiState", _api.GetStateJson());
                        break;
                    case "startApi":
                        {
                            string aErr;
                            if (!_api.Start(out aErr) && !string.IsNullOrEmpty(aErr))
                                EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(aErr) + "\",\"level\":\"error\"}");
                            break;
                        }
                    case "stopApi":
                        _api.Stop();
                        break;
                    case "setApiPort":
                        {
                            string aErr;
                            if (!_api.SetPort(SdbProxyServer.ExtractJsonInt(raw, "port", MercuryApiServer.DefaultPort), out aErr))
                                EmitEvent("toast", "{\"message\":\"" + SdbProxyServer.EscapeJson(aErr) + "\",\"level\":\"error\"}");
                            break;
                        }
                    case "setApiPopup":
                        _api.SetPopupOnRequest(SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                        break;
                    case "resolveApiPermission":
                        _api.ResolvePermission(
                            SdbProxyServer.ExtractJsonString(raw, "requestId"),
                            SdbProxyServer.ExtractJsonString(raw, "decision") ?? "deny",
                            SdbProxyServer.ExtractJsonString(raw, "scopes") ?? "read,apps,proxy,remote,system");
                        break;
                    case "toggleApiGrant":
                        _api.ToggleGrant(SdbProxyServer.ExtractJsonString(raw, "token"), SdbProxyServer.ExtractJsonBool(raw, "enabled", true));
                        break;
                    case "revokeApiGrant":
                        _api.RevokeGrant(SdbProxyServer.ExtractJsonString(raw, "token"));
                        break;
                    case "powerAction":
                        {
                            bool isRestart = SdbProxyServer.ExtractJsonString(raw, "mode") == "restart";
                            bool ok = MercuryApiServer.SendPowerCommand(isRestart);
                            if (!ok)
                            {
                                EmitEvent("toast", "{\"message\":\"TV firmware blocks direct " + (isRestart ? "restart" : "power off") + " from third-party apps.\",\"level\":\"warning\"}");
                            }
                            break;
                        }
                    case "exit":
                        Exit();
                        break;
                }
            }
            catch (Exception ex)
            {
                Tizen.Log.Warn(LogTag, "Bridge error: " + ex.Message);
            }
        }

        private string BuildSystemInfoJson()
        {
            string tizenVer = TryGetTizenSystemString("http://tizen.org/feature/platform.version");
            string model = TryGetTizenSystemString("http://tizen.org/system/model_name");
            string manufacturer = TryGetTizenSystemString("http://tizen.org/system/manufacturer");
            string platformName = TryGetTizenSystemString("http://tizen.org/system/platform.name");

            if (string.IsNullOrEmpty(tizenVer)) tizenVer = "Unknown";
            if (string.IsNullOrEmpty(model)) model = "Samsung Tizen TV";
            if (string.IsNullOrEmpty(manufacturer)) manufacturer = "Samsung";
            if (string.IsNullOrEmpty(platformName)) platformName = "Tizen";

            long managedMemBytes = 0;
            try { managedMemBytes = GC.GetTotalMemory(false); } catch { }

            string storageSummary = "Unavailable";
            try
            {
                var dataPath = Current.DirectoryInfo.Data;
                var root = System.IO.Path.GetPathRoot(dataPath);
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

            string runtime = RuntimeInformation.FrameworkDescription ?? ".NET";
            string arch = RuntimeInformation.OSArchitecture.ToString();
            string target =
#if NET8_0_OR_GREATER
                "Tizen 10+ (net8.0-tizen)";
#elif TIZEN9_0
                "Tizen 9.0 (net6.0-tizen9.0)";
#elif TIZEN7_0
                "Tizen 7.0 (net6.0-tizen7.0)";
#else
                "Tizen 8.0 (net6.0-tizen8.0)";
#endif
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

            return "{" +
                "\"isNative\":true" +
                ",\"hostTarget\":\"" + SdbProxyServer.EscapeJson(target) + "\"" +
                ",\"tizenVersion\":\"" + SdbProxyServer.EscapeJson(tizenVer) + "\"" +
                ",\"platformName\":\"" + SdbProxyServer.EscapeJson(platformName) + "\"" +
                ",\"manufacturer\":\"" + SdbProxyServer.EscapeJson(manufacturer) + "\"" +
                ",\"model\":\"" + SdbProxyServer.EscapeJson(model) + "\"" +
                ",\"screenWidth\":" + _screenW.ToString(CultureInfo.InvariantCulture) +
                ",\"screenHeight\":" + _screenH.ToString(CultureInfo.InvariantCulture) +
                ",\"runtime\":\"" + SdbProxyServer.EscapeJson(runtime) + "\"" +
                ",\"architecture\":\"" + SdbProxyServer.EscapeJson(arch) + "\"" +
                ",\"managedMemory\":\"" + SdbProxyServer.EscapeJson(SdbProxyServer.FormatBytes(managedMemBytes)) + "\"" +
                ",\"storage\":\"" + SdbProxyServer.EscapeJson(storageSummary) + "\"" +
                ",\"localIps\":" + ipsJson.ToString() +
                "}";
        }

        private static string TryGetTizenSystemString(string key)
        {
            try
            {
                var t = Type.GetType("Tizen.System.Information, Tizen.System.Information");
                if (t == null)
                {
                    var asms = AppDomain.CurrentDomain.GetAssemblies();
                    for (int i = 0; i < asms.Length; i++)
                    {
                        t = asms[i].GetType("Tizen.System.Information");
                        if (t != null) break;
                    }
                }
                if (t == null) return "";
                MethodInfo[] methods = t.GetMethods(BindingFlags.Public | BindingFlags.Static);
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

        private static string MapRemoteAction(string name, int code)
        {
            string lower = (name ?? "").ToLowerInvariant();
            // D-pad & OK
            if (name == "Left" || name == "ArrowLeft" || code == 37) return "left";
            if (name == "Right" || name == "ArrowRight" || code == 39) return "right";
            if (name == "Up" || name == "ArrowUp" || code == 38) return "up";
            if (name == "Down" || name == "ArrowDown" || code == 40) return "down";
            if (name == "Return" || name == "Select" || name == "KP_Enter" || name == "XF86Select" || name == "Enter" || code == 13) return "enter";
            // Back / System / Navigation
            if (name == "XF86Back" || name == "Escape" || name == "Back" || code == 10009 || code == 27) return "back";
            if (lower == "xf86home" || lower == "home" || lower == "smarthub" || lower == "xf86smarthub" || code == 36 || code == 10071) return "home";
            if (lower == "xf86menu" || lower == "menu" || code == 18 || code == 10133) return "menu";
            if (lower == "xf86tools" || lower == "tools" || lower == "settings" || lower == "xf86settings" || code == 10135) return "tools";
            if (lower == "xf86source" || lower == "source" || lower == "input" || code == 10072) return "source";
            if (lower == "xf86guide" || lower == "guide" || lower == "epg" || code == 458) return "guide";
            if (lower == "xf86exit" || lower == "exit" || code == 10182) return "exit";
            if (lower == "xf86info" || lower == "info" || code == 457) return "info";
            if (lower == "xf86search" || lower == "search" || code == 10225) return "search";
            if (lower == "xf86voice" || lower == "voice" || lower == "bixby" || code == 10226) return "voice";
            if (lower == "xf86www" || lower == "browser" || lower == "internet" || lower == "xf86homepage") return "browser";
            // Color keys
            if (name == "XF86Red" || name == "ColorF0Red" || name == "Red" || code == 403) return "red";
            if (name == "XF86Green" || name == "ColorF1Green" || name == "Green" || code == 404) return "green";
            if (name == "XF86Yellow" || name == "ColorF2Yellow" || name == "Yellow" || code == 405) return "yellow";
            if (name == "XF86Blue" || name == "ColorF3Blue" || name == "Blue" || code == 406) return "blue";
            // Media keys
            if (name == "XF86AudioPlay" || name == "XF86AudioPause" || name == "XF86AudioPlayPause" || name == "XF86PlayPause" || code == 415 || code == 19 || code == 10252) return "playpause";
            if (name == "XF86AudioStop" || code == 413) return "stop";
            if (name == "XF86AudioRewind" || lower == "mediarewind" || code == 412) return "rewind";
            if (name == "XF86AudioForward" || lower == "mediafastforward" || code == 417) return "ff";
            if (lower == "xf86audioprev" || lower == "mediatrackprevious" || code == 10232) return "prev";
            if (lower == "xf86audionext" || lower == "mediatracknext" || code == 10233) return "next";
            if (lower == "xf86audiorecord" || lower == "record" || lower == "mediarecord" || code == 416) return "record";
            // Volume & Channel
            if (lower == "xf86audioraisevolume" || lower == "volumeup" || code == 447) return "volup";
            if (lower == "xf86audiolowervolume" || lower == "volumedown" || code == 448) return "voldown";
            if (lower == "xf86audiomute" || lower == "volumemute" || lower == "mute" || code == 449) return "mute";
            if (lower == "xf86raisechannel" || lower == "channelup" || code == 427) return "chup";
            if (lower == "xf86lowerchannel" || lower == "channeldown" || code == 428) return "chdown";
            if (lower == "xf86channellist" || lower == "channellist" || code == 10073) return "chlist";
            if (lower == "xf86previouschannel" || lower == "previouschannel" || code == 10190) return "prevch";
            // Captions / Extras / Picture / Ambient
            if (lower.Contains("caption") || lower.Contains("subtitle") || code == 10221) return "caption";
            if (lower.Contains("ambient") || code == 10248) return "ambient";
            if (lower.Contains("multiview")) return "multiview";
            if (lower.Contains("emanual") || lower.Contains("manual") || code == 10146) return "emanual";
            if (lower.Contains("picturesize") || lower.Contains("aspect")) return "picturesize";
            if (lower == "xf86extra" || lower == "extra" || lower == "more" || lower == "123") return "extra";
            if (lower == "sleep" || lower == "xf86sleep") return "sleep";
            // Streaming / Partner keys (when delivered by TV firmware or custom remotes)
            if (lower.Contains("netflix")) return "netflix";
            if (lower.Contains("prime") || lower.Contains("amazon")) return "prime";
            if (lower.Contains("youtube")) return "youtube";
            if (lower.Contains("disney")) return "disney";
            if (lower.Contains("tvplus") || lower.Contains("samsungtv")) return "tvplus";
            if (lower.Contains("hulu")) return "hulu";
            if (lower.Contains("appletv") || lower.Contains("apple")) return "appletv";
            if (lower.Contains("rakuten")) return "rakuten";
            if (lower.Contains("shodan")) return "shodan";
            // Digits
            if (name != null && name.Length == 1 && name[0] >= '0' && name[0] <= '9') return "num" + name;
            if (code >= 48 && code <= 57) return "num" + ((char)code).ToString();
            // Catch-all so literally every key reaching Mercury is still captured cleanly
            return null;
        }

        private bool IsDuplicateKeyEvent(Key key)
        {
            var sig = (key.KeyPressedName ?? "") + ":" + key.KeyCode.ToString(CultureInfo.InvariantCulture);
            var nowTicks = DateTime.UtcNow.Ticks;
            if (key.Time != 0 && key.Time == _lastKeyTime && sig == _lastKeySig)
            {
                return true;
            }
            if (sig == _lastKeySig && (nowTicks - _lastKeyTicks) < TimeSpan.TicksPerMillisecond * 40)
            {
                return true;
            }
            _lastKeySig = sig;
            _lastKeyTime = key.Time;
            _lastKeyTicks = nowTicks;
            return false;
        }

        private bool HandleRemoteKey(Key key)
        {
            if (key == null || key.State != Key.StateType.Down) return false;
            if (IsDuplicateKeyEvent(key)) return false;

            var name = key.KeyPressedName ?? "";
            var code = key.KeyCode;
            var action = MapRemoteAction(name, code);
            string stateName = key.State.ToString().ToLowerInvariant();

            Tizen.Log.Info(LogTag, "Key name='" + name + "' code=" + code + " action='" + (action ?? "unmapped") + "'");

            string payload = "{\"keyName\":\"" + SdbProxyServer.EscapeJson(name) +
                             "\",\"keyCode\":" + code.ToString(CultureInfo.InvariantCulture) +
                             ",\"action\":\"" + SdbProxyServer.EscapeJson(action ?? "unmapped") +
                             "\",\"state\":\"" + SdbProxyServer.EscapeJson(stateName) +
                             "\",\"source\":\"native-nui\"}";

            _webView.EvaluateJavaScript(
                "window.Mercury && window.Mercury.app && typeof window.Mercury.app.handleNativeKey === 'function' && window.Mercury.app.handleNativeKey(" + payload + ");"
            );

            if (action == null) return false;

            // Consume system/color/media/back keys so TV shell doesn't steal them;
            // let D-pad/Enter fall through for text inputs (JS deduplicates within 160ms).
            return action == "back" || action == "red" || action == "green" || action == "yellow" || action == "blue"
                || action == "playpause" || action == "stop" || action == "rewind" || action == "ff" || action == "info";
        }

        private bool OnWebViewKeyEvent(object sender, View.KeyEventArgs e)
        {
            return HandleRemoteKey(e?.Key);
        }

        private void OnWindowKeyEvent(object sender, Window.KeyEventArgs e)
        {
            HandleRemoteKey(e?.Key);
        }

        static void Main(string[] args)
        {
            var app = new Program();
            app.Run(args);
        }
    }
}
