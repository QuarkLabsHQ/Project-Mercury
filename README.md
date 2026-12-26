<div align="center">

<img src="assets/icon.png" alt="Mercury (Hg)" width="96" />

# Mercury (`Hg`)

**Controlled Developer Mode (SDB) LAN TCP proxy, TV diagnostics suite, and remote keycode tester for Samsung Tizen TVs.**

Part of the **QuarkLabsHQ** periodic-table TV ecosystem alongside **[QuarkLabsHQ/project-xenon](https://github.com/QuarkLabsHQ/project-xenon)**.

[![Build Tizen TPK](https://github.com/QuarkLabsHQ/Project-Mercury/actions/workflows/build-tpk.yml/badge.svg)](https://github.com/QuarkLabsHQ/Project-Mercury/actions/workflows/build-tpk.yml)
![Platform](https://img.shields.io/badge/platform-Samsung%20Tizen%20TV-98abc0)
![Package](https://img.shields.io/badge/package-.tpk%20%28unsigned%29-334357)
![License](https://img.shields.io/badge/license-MIT-113626)

</div>

---

## Screenshots

<div align="center">
  <img src="docs/screenshots/proxy.png" alt="Mercury SDB LAN Proxy" width="100%" />
</div>

| On-TV Approval Popup | Devices |
| :---: | :---: |
| <img src="docs/screenshots/approval-popup.png" alt="On-TV Approval Popup" width="100%" /> | <img src="docs/screenshots/devices.png" alt="Saved LAN Devices" width="100%" /> |

| Diagnostics | Connection Logs |
| :---: | :---: |
| <img src="docs/screenshots/diagnostics.png" alt="TV Diagnostics & SDB Check" width="100%" /> | <img src="docs/screenshots/logs.png" alt="Live Connection Logs" width="100%" /> |

| Remote Tester | Settings |
| :---: | :---: |
| <img src="docs/screenshots/remote-tester.png" alt="Remote Keycode Tester" width="100%" /> | <img src="docs/screenshots/settings.png" alt="Settings & OLED Idle" width="100%" /> |

---

## Why Mercury?

Samsung TV Developer Mode only trusts **one** hardcoded Host PC IP address at a time. Setting **Host PC IP = `127.0.0.1`** tells the TV to accept SDB connections over loopback (`127.0.0.1:26101`).

**Mercury** runs a lightweight, native `.NET` TCP proxy (`SdbProxyServer.cs` using `System.Net.Sockets.TcpListener` and async bidirectional `NetworkStream` relay — **no root, no native C libraries**) in front of `127.0.0.1:26101`. Multiple trusted devices on your local network (workstation, laptop, phone) can connect using `sdb connect <TV_IP>:<PROXY_PORT>` without constantly changing the TV's Developer Mode IP and rebooting.

> **Security accuracy note:** Setting Developer Mode Host PC IP to `127.0.0.1` grants **Samsung Developer Mode / SDB access (`sdbd`) only** — it does **not** grant Linux root on retail TVs.

---

## Key Features

### Developer Mode (SDB) LAN Proxy (`SdbProxyServer.cs`)
- **Configurable listen port** — defaults to **`26102`** (`26101` is reserved by `sdbd`).
- **3 Access Modes** *(all modes strictly reject non-RFC1918 / non-LAN IPv4 addresses)*:
  1. **Passthrough** — allows RFC1918 private LAN IPv4 ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
  2. **Whitelist *(default)*** — blocks everything except explicitly allowed IPs. Unknown LAN IPs trigger an **on-TV approval popup** (*Allow once* / *Always allow* / *Block*, defaulting focus to *Block*).
  3. **Blacklist** — allows RFC1918 LAN devices except explicitly blocked IPs.
- **Persistent Device List** — friendly labels per IP (e.g. `"Workstation PC"`, `"MacBook Pro"`), allow/block rule, enable/disable toggle, and remove control stored in app data (`mercury-config.json`).
- **Active Sessions & Safety Controls**:
  - Live client IP, port, session duration, and RX/TX bytes transferred.
  - One-press **Kill All / Stop** button.
  - Configurable **auto-off timer** (`15m` / `30m` / `1h` / `Never`).
  - Live scrolling **connection log** (`ALLOW` / `BLOCK` / `DROP` / `APPROVE` / `DISCONNECT` / `INFO`) with filter chips and auto-scroll pause.
  - **Safe startup defaults:** proxy always starts **OFF** in **Whitelist** mode with an empty device list.
  - **OLED-safe idle screen:** dims to near-black with subtle periodic clock drift so the proxy stays alive while Mercury remains open on screen.
- **Coexistence & Background Behavior:**
  - Coexists cleanly with other `127.0.0.1` loopback tools as long as listen ports do not conflict.
  - On retail Samsung Tizen TVs, moving an app to the background typically suspends its `.NET` process; keep Mercury open (with **OLED Idle** enabled) while relaying SDB sessions.

### Built-in TV Diagnostics & Tools
- **System & Display Info** — Tizen version, model, local IP(s), screen resolution, CSS viewport (`window.innerWidth × window.innerHeight`), `window.devicePixelRatio`, user agent, managed memory, and data storage info (where permitted).
- **Network & SDB Check** — live loopback probe (`127.0.0.1:26101` reachable/unreachable + latency), HTTP latency/ping check, bounded 1 MB download speed test, and DNS reachability check.
- **Copy-Ready Command Readout** — `sdb connect <TV_IP>:<PROXY_PORT>`.
- **Remote Keycode Tester** — dedicated physical TV remote monitor showing a large 10-foot readout of `KeyPressedName`, `KeyCode`, normalized action, event state, and recent history (with 160ms cross-source deduplication).

### 10-Foot Material 3 Expressive Dark UI
- Liquid silver / cool steel-slate palette designed for **Mercury (`Hg`)**, sized generously for couch viewing distance on 55–85" TVs.
- **Google Sans Flex variable font** everywhere (including aligned `tabular-nums` numerals, IPs, ports, and logs — no monospace fallbacks), plus bundled **Font Awesome Free 6.7.2** webfonts.
- Exact DPI-independent 16:9 `rem` scaling (`540p` → `4K`), zero blue focus outlines, Chromium 69 compatible JS (`Tizen 5.5–10.0`), and GPU-light TV-friendly transitions.

---

## Tested Hardware

- **Samsung `UA65U8000FUXTW`** (65" U8000, **Tizen 10.0**)

---

## Compatibility & Build Targets

Mercury uses a native **3-target unsigned `.tpk` pipeline** (no WGT files, no Samsung certificate signing):

| Release File | Target Framework | Samsung TV Tizen Version |
| :--- | :--- | :--- |
| `com.quarklabs.mercury-<ver>.tpk` | `net8.0-tizen` (API 10, `Tizen.NUI.WebView`, `Window.Default`) | **Tizen 10.0+** |
| `com.quarklabs.mercury-<ver>-tizen8-9.tpk` | `net6.0-tizen8.0` (API 8, `Tizen.NUI.WebView`, `Window.Instance`) | **Tizen 8.0–9.0** |
| `com.quarklabs.mercury-<ver>-tizen5.5-7.tpk` | `tizen60` (API 6, `ElmSharp` + `Tizen.WebView`) | **Tizen 5.5–7.0** *(experimental)* |

Required privileges across all manifests:
- `http://tizen.org/privilege/internet`
- `http://tizen.org/privilege/display`
- `http://tizen.org/privilege/tv.inputdevice`

---

## Quick Start

### 1. Prepare TV Developer Mode
1. On your Samsung TV, open **Apps → App Settings**, enter `1 2 3 4 5`, turn **Developer Mode ON**, set **Host PC IP** to **`127.0.0.1`**, and reboot the TV.
2. Sideload the matching unsigned `.tpk` from **[Releases](https://github.com/QuarkLabsHQ/Project-Mercury/releases)** (or build it via the manual GitHub Actions workflow).

### 2. Run Mercury Proxy
1. Open **Mercury** on the TV. It launches safely in standby (**OFF**, **Whitelist** mode, port **`26102`**).
2. Press **Start Proxy** (or **Red** on your remote).
3. On your PC, laptop, or phone (same LAN), run:
   ```bash
   sdb connect <TV_IP>:26102
   ```
4. Approve the incoming LAN IP on the TV popup (*Allow once*, *Always allow*, or *Block*).
5. Optionally tap **OLED Idle** (or **Green**) to dim the screen while keeping the proxy alive.

---

## Remote Controls

| Button | Keyboard | Action |
| :--- | :---: | :--- |
| **D-Pad / OK** | Arrows / `Enter` | Navigate & select |
| **Red** | `R` | Start / Stop proxy |
| **Green** | `G` | Enter OLED-safe idle screen |
| **Yellow** | `Y` | Probe `127.0.0.1:26101` loopback |
| **Blue** | `B` | Return to **Proxy** tab |
| **Return** | `Esc` | Dismiss dialog / back to **Proxy** / exit |

---

## Build Workflow (`.tpk`)

`.github/workflows/build-tpk.yml` is **`workflow_dispatch`-only** (no auto-builds on push):
- Auto-versions manifests, assembly, and artifacts to `1.0.<run_number>`.
- Publishes all 3 unsigned `.tpk` files to a **GitHub Release** marked **pre-release (`Beta`) by default** unless `prerelease=false` is passed.
- Generates a chronological changelog (`git log --reverse --no-merges`).

---

## Local UI Preview

Preview all 6 tabs with an interactive mock proxy & diagnostics backend (no Tizen SDK required):

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080` and use Arrow keys, `Enter`, `Esc`, and `R` / `G` / `Y` / `B`.
Desktop-only preview data activates exclusively over HTTP (never inside the native Tizen `file://` WebView). Jump straight to states with `?tab=diagnostics&previewDiag=1`, `?tab=remote&previewKeys=1`, or `?tab=proxy&previewApproval=1`.

---

## License

Licensed under the **MIT License** — see [LICENSE](LICENSE).
