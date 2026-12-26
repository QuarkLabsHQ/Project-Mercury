<div align="center">

<img src="assets/icon.png" alt="Mercury (Hg)" width="96" />

# Mercury (`Hg`)

**Share Samsung TV Developer Mode across your local network — with built-in diagnostics, port scanning, and remote key inspection.**

[![Build Tizen TPK](https://github.com/QuarkLabsHQ/Project-Mercury/actions/workflows/build-tpk.yml/badge.svg)](https://github.com/QuarkLabsHQ/Project-Mercury/actions/workflows/build-tpk.yml)
![Platform](https://img.shields.io/badge/platform-Samsung%20Tizen%20TV%204.0--10%2B-8c9bb0)
![Package](https://img.shields.io/badge/package-.tpk%20%28unsigned%29-222934)
![License](https://img.shields.io/badge/license-MIT-113626)

</div>

---

## Screenshots

<div align="center">
  <img src="docs/screenshots/proxy.png" alt="Mercury Proxy" width="100%" />
</div>

| Connection Request Popup | Devices |
| :---: | :---: |
| <img src="docs/screenshots/approval-popup.png" alt="Connection Request Popup" width="100%" /> | <img src="docs/screenshots/devices.png" alt="Saved Devices" width="100%" /> |

| Diagnostics & Port Scanner | Logs |
| :---: | :---: |
| <img src="docs/screenshots/diagnostics.png" alt="Diagnostics" width="100%" /> | <img src="docs/screenshots/logs.png" alt="Logs" width="100%" /> |

| Remote Tester | Button Mapper |
| :---: | :---: |
| <img src="docs/screenshots/remote-tester.png" alt="Remote Tester" width="100%" /> | <img src="docs/screenshots/mapper.png" alt="Button Mapper" width="100%" /> |

| Settings | Mercury API |
| :---: | :---: |
| <img src="docs/screenshots/settings.png" alt="Settings" width="100%" /> | <img src="docs/screenshots/api.png" alt="Mercury API" width="100%" /> |

---

## Overview

Samsung TV Developer Mode only trusts one hardcoded IP at a time. When you set **Host PC IP** to `127.0.0.1`, the TV listens on loopback (`127.0.0.1:26101`).

**Mercury** runs a native `.NET` TCP proxy (`SdbProxyServer.cs`) in front of `127.0.0.1:26101` so you can connect from any trusted device or installer tool on your LAN (`<TV_IP>:26102`) without changing the TV IP and rebooting.

> Setting Developer Mode Host PC IP to `127.0.0.1` grants Developer Mode / SDB access only — not Linux root on retail TVs.

---

## Features

- **LAN TCP Proxy (`SdbProxyServer.cs`)** — `TcpListener` + async bidirectional `NetworkStream` relay, RFC1918 LAN enforcement across all modes.
- **3 Access Modes** — `Whitelist` *(default, on-TV approval popup)*, `Passthrough` *(LAN only)*, and `Blacklist`.
- **Friendly Device Management** — saved labels, instant `Allow` / `Block` flip, enable/disable switch, edit, and remove.
- **Developer Controls** — configurable listen port (`26102`), editable upstream target (`127.0.0.1:26101`), max concurrent sessions (`4` / `8` / `16` / `Unlimited`), auto-off timer (`15m` / `30m` / `1h` / `Never`), Kill All, live logs with copy support, and OLED-safe idle screen.
- **Diagnostics & Toolbox** — Tizen version, model, local IPs, resolution, viewport, DPR, aspect ratio, color gamut, memory/storage, loopback `sdbd` probe, HTTP latency, 1 MB speed test, DNS lookup, local TV port scanner (`26101`, proxy, `8001`, `8002`, `8080`, `9080`), and quick-copy `sdb` commands.
- **Remote Tester** — physical remote inspector showing `KeyPressedName`, `KeyCode`, normalized action, state/source, and history. Color & Back keys are captured without exiting or firing shortcuts; D-pad + OK navigate normally.
- **Button Mapper (`AppRedirectWatcher.cs`)** — watches Samsung TV's local REST API (`port 8001`) every 500ms: when a configured app opens from its remote button (YouTube, Netflix, Prime Video, Disney+, or any installed app picked from the **App List**), Mercury closes it via `DELETE /api/v2/applications/<id>` and launches your chosen target app via `AppControl` (with `POST :8001` fallback). Also supports direct key bindings (**Bind Any Key** or **Pick Button** listing standard Samsung remote buttons) mapped to TV actions: **Open App** (App List picker), **Open TV Settings**, **Open Source / Inputs**, **Go to Smart Hub**, **Open Website**, **Restart TV**, **Power Off TV**, or **Disabled**. Both lists start **empty by default**.
  > *Includes `application.launch`, `application.info`, and `developer.samsung.com/privilege/network.public` in all manifests for Partner-signed installs (e.g. via Apps2Samsung).*
- **Mercury Local REST API (`MercuryApiServer.cs`)** — LAN-only HTTP/1.1 JSON API on port `26105` (RFC1918 + loopback) with scoped token auth (`X-Mercury-Token` / `Authorization: Bearer`) and on-TV approval popups:
  - Public: `GET /api/v1/health`, `POST /api/v1/auth/request`, `GET /api/v1/auth/status?id=`
  - Authorized: `GET /api/v1/system`, `GET /api/v1/apps`, `GET /api/v1/apps/state?id=`, `POST /api/v1/apps/launch`, `POST /api/v1/apps/close`, `GET /api/v1/proxy`, `POST /api/v1/proxy/start|stop|kill`, `GET|POST /api/v1/redirects`, `GET /api/v1/diagnostics`, `POST /api/v1/power`.
- **Clean 10-Foot TV UI** — **Google Sans Flex** variable font everywhere (`tabular-nums`), anodized titanium dark palette, bundled Font Awesome Free icons, zero blue focus outlines, and deterministic D-pad navigation.
- **Zero Mock Code in `.tpk`** — desktop preview mock lives in `preview/mock-bridge.js` and is excluded from all Tizen builds.

---

## Supported Tizen Targets

Every manual workflow dispatch builds unsigned `.tpk` packages across 6 targets (pre-release by default, or full release with `prerelease=false`):

| Release File | Target Framework | Tizen Version |
| :--- | :--- | :--- |
| `com.quarklabs.mercury-<ver>-tizen10.tpk` | `net8.0-tizen` (API 10, `Tizen.NUI`) | **Tizen 10.0+** |
| `com.quarklabs.mercury-<ver>-tizen9.tpk` | `net6.0-tizen9.0` (API 9, `Tizen.NUI`) | **Tizen 9.0** |
| `com.quarklabs.mercury-<ver>-tizen8.tpk` | `net6.0-tizen8.0` (API 8, `Tizen.NUI`) | **Tizen 8.0** |
| `com.quarklabs.mercury-<ver>-tizen5.5-7.tpk` | `tizen60` (API 6, `ElmSharp` + `Tizen.WebView`) | **Tizen 5.5–7.0** |
| `com.quarklabs.mercury-<ver>-tizen5.tpk` | `tizen50` (API 5, `ElmSharp` + `Tizen.WebView`) | **Tizen 5.0** |
| `com.quarklabs.mercury-<ver>-tizen4.tpk` | `tizen40` (API 4, `ElmSharp` + `Tizen.WebView`) | **Tizen 4.0** |

---

## Quick Start

1. Open **Apps → App Settings** on the TV, enter `1 2 3 4 5`, enable **Developer Mode**, set **Host PC IP** to `127.0.0.1`, and reboot.
2. Sideload the matching `.tpk` from **[Releases](https://github.com/QuarkLabsHQ/Project-Mercury/releases)**.
3. Launch **Mercury**, press **Start Proxy** (or **Red**), and connect from your device using `<TV_IP>:26102` or:
   ```bash
   sdb connect <TV_IP>:26102
   ```
4. Approve the device on screen when prompted.

---

## Local Desktop Preview

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080` (automatically loads `preview/mock-bridge.js` over HTTP only).

---

## License

MIT — see [LICENSE](LICENSE).
