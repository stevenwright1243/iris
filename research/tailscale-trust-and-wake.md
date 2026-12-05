# Research: Tailscale trust and waking the PC

Date: 2026-12-01. Searcher's evidence for the Iris planning doc (step 2, items 1 and 2). Evidence, not verdicts: the parent session picks.
Redacted throughout: tailnet IP addresses, MAC addresses, the user's login/email (written `<redacted>`).

## Summary

1. **The router is a GL.iNet GL-MT6000 (Flint 2) on firmware 4.6.2**, confirmed from its own unauthenticated status call (no login). GL.iNet's docs list the MT6000 for built-in Tailscale (firmware 4.2+, "beta"); Wake-on-LAN is not in the GL web UI but `luci-app-wol` / `etherwake` install from LuCI, and the router can be reached over SSH from the tailnet.
2. **The PC's Ethernet chip is a Realtek RTL8126 (5GbE) running Microsoft's generic 2015 inbox driver (`rt640x64.inf`, 9.1.412.2015)**, which exposes no wake settings; the card is wake-capable but not armed. Only S3 sleep exists (no Modern Standby), which suits Wake-on-LAN. A Realtek/MSI driver is the likely first fix.
3. **Trust:** the evidence supports two layers: listen only where Tailscale can reach (or only on localhost behind `tailscale serve`), and identify the caller with Tailscale's `whois` (a named pipe any local user may read; verified from this PC without elevation). Serve's identity headers are safe only if the backend listens on localhost alone; they are absent for tagged devices.
4. **Phone side:** Android blocks cleartext HTTP by default (API 28+) but allows it per domain; `tailscale serve` gives a real HTTPS certificate on the ts.net name (cost: the machine name is published in Certificate Transparency logs). Tailscale's Android app (main branch, Nov 2026) exports `CONNECT_VPN`/`DISCONNECT_VPN` intents another app can send.
5. **Wake path:** Tailscale says magic packets don't cross a subnet router; it recommends an always-on LAN device sending the packet. The Flint 2 _is_ such a device (SSH in over Tailscale, run `etherwake`). One r/GlInet report (Sep 2026) says this failed on a Flint 2, but replies point at the PC side, not Tailscale.

---

## 1. Trust: accepting requests only from the user's phone

### Evidence

**Binding and Serve identity headers** — [Tailscale Serve docs](https://tailscale.com/docs/features/tailscale-serve) ("Last validated Jan 20, 2026"):

- Headers added: `Tailscale-User-Login`, `Tailscale-User-Name`, `Tailscale-User-Profile-Pic`; plus `Tailscale-App-Capabilities` only with `--accept-app-caps` (v1.92+).
- "If Serve finds the following headers on an incoming request, it will remove them for security reasons, to avoid header spoofing."
- "When you use the identity headers to authenticate to a backend service, it's best practice to only have the service listen on localhost."
- "These identity headers are not populated for traffic originating from tagged devices."
- The page does not mention WebSockets.

**Serve on Windows, persistence** — [tailscale serve command](https://tailscale.com/docs/reference/tailscale-cli/serve): a `--bg` serve "runs persistently in the background until you disable it", including across reboot (quoted via search result; page not opened in full). [Serve examples](https://tailscale.com/docs/reference/examples/serve): "On Windows, instead of using sudo, open an Administrator console" (i.e. setting Serve up needs an admin terminal).

- This PC: `tailscale serve status` → "No serve config". Tailscale 1.104.5.

**Unattended mode** — [Run unattended](https://tailscale.com/docs/how-to/run-unattended) ("Last validated Sep 25, 2026"): "The Tailscale client runs within the user login session by default. When the user signs out or the device restarts, Tailscale disconnects until a user logs in again." Fix: `tailscale set --unattended=true`. "The Windows account that activated it owns the Tailscale configuration on that device."

- This PC: unattended (`ForceDaemon`) is **not** set. Matters after a reboot or power cut (not after sleep, where the session stays signed in).

**HTTPS certificates on ts.net** — [Enabling HTTPS](https://tailscale.com/docs/how-to/set-up-https-certificates): every public TLS certificate goes into the Certificate Transparency ledger; machine names appear there even though the tailnet owner is hidden; Let's Encrypt, 90-day certs (Serve renews; plain `tailscale cert` you renew yourself). Names take the form `machine.tailnet-name.ts.net`.

**LocalAPI `whois`** (who is calling from this tailnet IP):

- Source, [`safesocket/pipe_windows.go`](https://github.com/tailscale/tailscale/blob/main/safesocket/pipe_windows.go) (main, read 2026-12-01): pipe DACL `D:P(A;;GWGR;;;BU)(A;;GWGR;;;SY)`, i.e. read/write for Builtin Users and SYSTEM.
- This PC: the pipe exists as `\\.\pipe\ProtectedPrefix\Administrators\Tailscale\tailscaled`.
- Source, [`ipn/localapi/localapi.go`](https://github.com/tailscale/tailscale/blob/main/ipn/localapi/localapi.go): `serveWhoIsWithBackend` requires only `PermitRead`; takes `?addr=<ip[:port]>`. Requests are rejected if they carry a `Referer` or `Origin` header or if Host isn't valid: "The client code sends a hostname of `local-tailscaled.sock`."
- [`client/local/local.go`](https://github.com/tailscale/tailscale/blob/main/client/local/local.go): "URLs are of the form http://local-tailscaled.sock/localapi/v0/whois?ip=1.2.3.4."
- **Verified on this PC, not elevated:** `tailscale whois --json <redacted>` succeeds; JSON top-level keys `Node`, `UserProfile`, `CapMap`; `Node` includes `StableID`, `Name`, `ComputedName`, `Hostinfo`, `Addresses`; `UserProfile` has `LoginName`, `DisplayName`.
- From Node/Electron, two routes: (a) spawn `tailscale whois --json <ip>` (simple, ~one process per call); (b) `http.request({ socketPath: '\\\\.\\pipe\\ProtectedPrefix\\Administrators\\Tailscale\\tailscaled', host: 'local-tailscaled.sock', path: '/localapi/v0/whois?addr=…' })` (no extra process; Node's `socketPath` accepts Windows named pipes). Not tried in code.
- Libraries: Rust [`tailscale-localapi`](https://lib.rs/crates/tailscale-localapi) exists; its docs say Windows uses "a local TCP port and a password" — **conflict**: that describes clients before v1.32.3 ([GHSA-vqp6-rc3h-83cp](https://github.com/advisories/GHSA-vqp6-rc3h-83cp), 2023: the Windows local API "was bound to a local TCP socket"); today it's the named pipe above. No maintained Node/TypeScript library found.
- Old-version security note: same advisory, Windows clients before 1.32.3 affected. This PC runs 1.104.5.

**Limiting who may reach the PC: grants** — [Grants syntax](https://tailscale.com/docs/reference/syntax/grants) and [Grants explained](https://tailscale.com/docs/features/access-control/grants/grants-explained): `src`/`dst`/`ip` objects, ports like `tcp:443`; default deny; "any grant with an ip field permits ping to its destination". Lets the tailnet allow only the phone (by device/tag/user) to the PC's Iris port. Note: tagging the PC or phone removes Serve identity headers (above).

**Android cleartext** — [Network security config](https://developer.android.com/privacy-and-security/security-config) (no date): "Starting with Android 9 (API level 28), cleartext support is disabled by default." Per-destination opt-in: `<domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="true">…</domain></domain-config>` in `res/xml/network_security_config.xml`.

**WebSockets through Serve** — no Tailscale statement found. One project's remote-access doc ([jacques REMOTE.md](https://raw.githubusercontent.com/gregory-lime/jacques/HEAD/docs/REMOTE.md)) runs a WebSocket server behind `tailscale serve --bg` and says it passes through. One project = one report.

**What self-hosters do** — Open WebUI's [Tailscale guide](https://docs.openwebui.com/tutorials/auth-sso/tailscale.md) trusts `Tailscale-User-Login` as SSO, only with the backend reachable through Serve alone. A [2022 forum thread](https://forum.tailscale.com/t/https-tailscale-authentication/4818) asks the same question. Found no common pattern statement on "Tailscale identity alone is enough" vs pairing tokens.

### Options the evidence supports

| Option                                                                                                                              | What it takes                                                            | Costs / pitfalls                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. PC app listens on the Tailscale IP only, checks each connection's source with `whois` (pipe), allows only the phone's `StableID` | Pipe client in main process; store the phone's StableID at setup         | Tailscale IP must be known at start (and Tailscale up before Iris binds); plain HTTP → Android cleartext opt-in for that host; whois is an internal API, not documented as stable                                     |
| B. `tailscale serve --bg` → PC app on `127.0.0.1` only; trust `Tailscale-User-Login`                                                | One-time admin command; Android gets real HTTPS (no cleartext exception) | Machine name in public CT logs; headers gone if devices are tagged; login identifies the _user_, not the _phone_ (any of the user's devices passes) — pair with `whois` or grants; WebSocket pass-through unconfirmed |
| C. A or B plus an app token from one-time pairing                                                                                   | Pairing screen in PC settings; token in phone's encrypted storage        | More code; defends against other devices/users on the tailnet and against a mistaken grant                                                                                                                            |
| D. Grants restricting `dst` PC:port to the phone                                                                                    | Edit tailnet policy                                                      | Defence in depth only; one mistake in the policy file opens it                                                                                                                                                        |

### Pitfalls

- Backend listening on `0.0.0.0` while trusting Serve headers = spoofable from the LAN (Tailscale docs, above).
- Identity headers missing for tagged devices.
- Without unattended mode Tailscale is down after a reboot until sign-in.

### Could not find

- A Tailscale doc stating LocalAPI is a stable/supported interface for third-party apps.
- Official word on WebSockets through Serve.
- Whether a non-admin Windows user can configure Serve (docs say use an admin console).

## 2. Tailscale on Android (Samsung One UI)

### Evidence

- **Intents from other apps** — [tailscale-android `AndroidManifest.xml`](https://github.com/tailscale/tailscale-android/blob/main/android/src/main/AndroidManifest.xml) (main; last change 2026-11-12, "android: add launcher shortcuts to connect and disconnect the VPN (#948)"): exported `IPNReceiver` with actions `com.tailscale.ipn.CONNECT_VPN`, `com.tailscale.ipn.DISCONNECT_VPN`, `com.tailscale.ipn.USE_EXIT_NODE`; and a new exported `AutomationActivity` with the same connect/disconnect actions. Comment in the manifest: "Starting an activity (rather than IPNReceiver's broadcast) reliably wakes a stopped app so connect can start the foreground VPN service." `IPNReceiver.java`: connect/disconnect are enqueued as unique WorkManager jobs ("prevent connect/disconnect flapping from enqueuing a long backlog").
  - So: `startActivity(Intent("com.tailscale.ipn.CONNECT_VPN").setPackage("com.tailscale.ipn"))` is the route the source itself recommends. Whether `AutomationActivity` is in the released Play build yet: not checked.
  - Older reports: a [Home Assistant thread](https://community.home-assistant.io/t/automate-tailscale-connection-with-home-assistant/576826) (2023) — the intent opens the app; a linked issue reported a connect loop if fired repeatedly (the WorkManager "REPLACE" change looks like the fix; unconfirmed).
- **Samsung killing the VPN** — [Proton VPN support](https://protonvpn.com/support/android-killing-proton-vpn): Samsung "notorious" for aggressive app killing; fix = battery "Unrestricted" (tested on One UI 4.1). r/Tailscale, [2026-09-05](https://www.reddit.com/r/Tailscale/comments/1w8692f/): Samsung phones disconnect "as soon as the app looses focus… if I setup tailscale as always-on VPN then it stays connected" (one user). [Tailscale forum](https://forum.tailscale.com/t/android-constantly-stopping/4689) (older): Note 10 dropping at ~10 min even unrestricted; fixed with Always-on VPN.
- **Always-on VPN pitfalls** — [forum thread](https://forum.tailscale.com/t/android-alwayson-waning-sentiments-re-tailscale/3984): "Always On VPN is disconnected" and no reconnect until "Block non-VPN connections" was turned off. [Samsung Community, Jul 2025](https://r2.community.samsung.com/t5/Galaxy-S/Update-has-broken-Always-on-VPN/td-p/20073774): One UI 7 update "seems to have broken" always-on VPN (one user). Always-on also means no other VPN app at the same time.
- **Telling the tailnet is down** — not found in Tailscale docs. Standard Android: `ConnectivityManager` network callbacks with `NetworkCapabilities.TRANSPORT_VPN` show _a_ VPN is up, not that it's Tailscale or that the PC is reachable. Practical test is the app's own request to the PC timing out (which also covers "PC asleep").

### Options

- Ask the user to set Tailscale battery "Unrestricted" + Always-on VPN (cheap; costs: no other VPN, the One UI 7 report).
- Phone app fires `CONNECT_VPN` (activity form) before talking to the PC when its request fails (costs: depends on Tailscale's exported intents staying; any app can send them).

### Could not find

- 2026 Samsung/One UI 8-specific Tailscale reports beyond the single Reddit post; whether `AutomationActivity` has shipped in a release; an official "is Tailscale connected" API for other apps.

## 3. Waking the sleeping PC through the router

### Router identification (read-only, from this PC, 2026-12-01)

- `GET http://192.168.8.1/`: `Server: nginx/1.17.7`, title "Admin Panel", noscript "gl-ui doesn't work properly without JavaScript" → GL.iNet 4.x UI.
- `/cgi-bin/luci` → 403 (LuCI present but blocked to anonymous).
- `POST /rpc` `{"method":"call","params":["","ui","check_initialized",{}]}` — the unauthenticated status call the login page itself makes, **no credentials sent** — returned `"hostname":"GL-MT6000"`, `"model":"mt6000"`, `"firmware_version":"4.6.2"`, `"mac":"<redacted>"`.
- `arp -a`: router MAC `<redacted>`. OUI vendor lookup and SSDP not done (model already confirmed by the router itself).
- **Result: GL.iNet GL-MT6000 (Flint 2), firmware 4.6.2.** The PC is on the router's LAN by Ethernet (192.168.8.179).

### Evidence

- **Built-in Tailscale** — [GL.iNet Tailscale guide](https://docs.gl-inet.com/router/en/4/interface_guide/tailscale/) (page dated Nov 30, 2026): "available since firmware v4.2"; "This feature is currently in beta"; GL-MT6000 on the supported list; LAN option "Allow Remote Access LAN", "renamed to Advertise LAN Subnets in firmware v4.9 and later"; "Once connected, you can access the router remotely, including its WAN and LAN resources", test steps include "SSH into the router". Not recommended alongside OpenVPN/WireGuard clients, ZeroTier, etc.
- **Stale Tailscale on GL firmware** — r/GlInet, [2026-11-26](https://www.reddit.com/r/GlInet/comments/1y67zwj/) (score 13): Flint 2 owner's Tailscale console warned the router runs "an outdated version of tailscale with a security vulnerability"; updated it by hand. [GL forum](https://forum.gl-inet.com/t/how-to-add-advanced-tailscale-options-to-gl-inet-routers-via-uci/70099) covers extra Tailscale flags via UCI.
- **WoL on GL 4.x** — [GL forum, 2026-01-13, MT6000 owner](https://forum.gl-inet.com/t/wake-on-lan-support-on-gl-inet-router/66623): "You can install luci-app-wol by navigating to LuCI -> System -> Software… use it under LuCI -> Services -> Wake on LAN." [Feature request](https://forum.gl-inet.com/t/feature-request-wake-on-lan-through-web-interface/37195): no WoL in the 4.x GUI; "use etherwake and luci". [OpenWrt WoL guide](https://openwrt.org/docs/guide-user/services/w_o_l/wol): `wol`/`etherwake` packages. No GL release note (4.7–4.11) found adding WoL to the GUI.
- **Triggering it remotely** — GL 4.x has a JSON-RPC API on `/rpc` with sessions ([forum example](https://forum.gl-inet.com/t/temporary-ruleset-for-parental-controls-with-ssh-or-api/43547); community [router-api wiki](https://github.com/vithurshanselvarajah/ha-glinet-router/wiki/router-api)); no documented WoL method. Simplest documented-ish route: phone (or PC app's settings) → SSH to the router's tailnet address → `etherwake -i br-lan <MAC>`. Security history of that RPC: [CVE-2023-50445](https://attackerkb.com/topics/3LmJ0d7rzC/cve-2023-50445) (unauth RCE on 4.x), [CVE-2026-11449](https://www.sentinelone.com/vulnerability-database/cve-2026-11449/) (authenticated injection, MT3000 4.4.5) — argues for SSH with a key over RPC with the admin password, and for keeping firmware current.
- **Tailscale's position** — [Tailscale blog, Aug 19, 2025](https://tailscale.com/blog/wake-on-lan-tailscale-upsnap): "Tailscale can't send WoL packets… over a Layer 2 connection, even if you have enabled subnet routing." Recommends an always-on LAN device running `etherwake`/UpSnap, reached over Tailscale. No GitHub feature request for native WoL found.
- **Phone sends the packet itself through a subnet router** — r/Tailscale [Apr 2025](https://www.reddit.com/r/Tailscale/comments/1jublor/) (one user): unicast `wakeonlan` to the LAN IP "works over Tailscale because I have a subnet router". [Desomnia docs](https://desomnia.readthedocs.io/en/stable/modules/network/vpn.html): a UDP magic packet to the host's IP is routable. Catch: a sleeping PC's ARP entry expires on the router, so unicast needs a **static ARP** entry; [OpenWrt forum on MT6000](https://forum.openwrt.org/t/yet-another-wake-on-lan-wan-static-arp-question/245713) and [Netgate threads](https://forum.netgate.com/post/1041304) report it working only with static ARP. **Conflict** with Tailscale's blog (which says it doesn't work) — the blog speaks of L2 broadcast; the reports use routed unicast + static ARP.
- **Report of Flint 2 failure** — r/GlInet [2026-09-15](https://www.reddit.com/r/GlInet/comments/1wgxkig/): SSH into Flint 2 over Tailscale, `wakeonlan`/`etherwake`/LuCI don't wake machines (but do "being on my home LAN"). Replies: "LAN vs Remote makes no difference because the magic packet will always originate from within the LAN if sent by the router itself"; suspect NIC/BIOS. Unresolved.
- **Small always-on device** — Tailscale blog above (Raspberry Pi + UpSnap); r/Tailscale [2026-11-11](https://www.reddit.com/r/Tailscale/comments/1xtkid0/) (score 106): ESP32-S3 Tailscale node that sends WoL and checks the target came back.

### Options

| Option                                                                                                                     | Costs                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Router joins tailnet (built-in), install `etherwake`/`luci-app-wol`, phone app SSHes in with a key and runs `etherwake` | SSH client + key in the phone app; GL Tailscale is "beta" and lags security updates; SSH key on the router must survive firmware upgrades (check "keep settings") |
| B. Router as subnet router; phone sends unicast UDP magic packet to 192.168.8.179 + static ARP on router                   | No SSH; but static ARP must be set and kept on GL firmware (OpenWrt thread says it's fiddly); exposes the LAN subnet to the tailnet (limit with grants)           |
| C. Small always-on device (Pi/ESP32) on the LAN with Tailscale + UpSnap/HTTP                                               | Extra hardware; the route Tailscale itself recommends                                                                                                             |

### Could not find

- Official GL.iNet doc for WoL on 4.x (only forum answers); a GL RPC method for WoL; whether MT6000 4.6.2 ships `etherwake` preinstalled; a Tailscale GitHub issue requesting WoL.

## 4. The Windows 11 side

### Results on this PC (2026-12-01)

- `powercfg /a`: available **Standby (S3)**, Hibernate, Fast Startup. Not available: S1, S2, **S0 Low Power Idle (Modern Standby)** ("The system firmware does not support this standby state"), Hybrid Sleep.
- `powercfg /devicequery wake_armed`: USB4 Root Router, HID keyboards/mice, **Qualcomm FastConnect 7800 Wi-Fi 7** adapter. **Realtek Ethernet not armed.**
- `wake_programmable`: does **not** include the Realtek card; `wake_from_any` does → hardware can wake but the driver offers no programmable wake.
- `Get-NetAdapterPowerManagement -Name Ethernet`: **fails** — "A device attached to the system is not functioning" (Windows System Error 31).
- `Get-NetAdapter -Name Ethernet`: `Realtek(R) PCI(e) Ethernet Controller`, DriverVersion **9.1.412.2015**, DriverDate **2015-03-31**, Up at 1 Gbps.
- Extra (read-only): PnP ID `PCI\VEN_10EC&DEV_8126&SUBSYS_7E511462` → **RTL8126 5GbE**, subsystem vendor 1462 = **MSI** board; driver provider **Microsoft**, INF `rt640x64.inf` (inbox). `Get-NetAdapterAdvancedProperty`: only Interrupt Moderation, Priority & VLAN, Receive/Transmit Buffers, Speed & Duplex, Network Address — **no "Wake on Magic Packet", no "Shutdown Wake-On-Lan", no EEE/Green Ethernet**.

### Evidence

- **Inbox vs vendor driver** — [Intel community](https://community.intel.com/t5/Ethernet-Products/Windows-11-support-for-I-219V-no-PROset-or-wake-on-lan/m-p/1353409) (another vendor): in-box drivers lack WoL/PME settings that full drivers add. [Windows Report](https://windowsreport.com/wake-on-magic-packet-missing/): missing "Wake on Magic Packet" usually = driver.
- **Realtek drivers** — [Realtek download list](https://www.realtek.com/Download/List?cate_id=584) (read 2026-12-01): RTL8126 listed in the family; Windows rows: "Win11 Auto Installation Program (NetAdapterCx)" 11.031.50 (2026/10/05), "…Not Support Power Saving" 11.031.20, "Win10/Win11 Auto Installation Program (NDIS)" 10.80.50 (2026/10/05). The page does not say which chips each Windows package covers. ASUS ROG forum lists a 5GbE "1126.27.50.920 WHQL [20/09/2025]" ([thread](https://rog-forum.asus.com/t5/downloads-for-motherboards/drivers-realtek-ethernet-wifi-bluetooth/td-p/871130)) — unconfirmed mapping. MSI's support page for the exact board will also carry one (board model not identified).
- **Settings once a full driver is in** — [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/1300554/wake-on-lan-does-not-works-on-windows-11-but-it-do): Advanced "Wake on Magic Packet" enabled; Power Management "Allow this device to wake the computer" + "Only allow a magic packet to wake the computer" (greyed out until the first is ticked). Forum lists also: "Shutdown Wake-On-Lan" on, "WOL & Shutdown Link Speed" = 10 Mbps first, Energy-Efficient Ethernet / Green Ethernet off ([HP thread](https://h30434.www3.hp.com/t5/Desktop-Wireless-and-Networking/Trying-Wake-On-LAN-but-the-ethernet-port-switches-off-on/m-p/8470582): EEE off still didn't fix one case). BIOS: enable "Wake on LAN"/"Resume by PCI-E device" and usually disable ErP (MSI naming; not verified in this search).
- **Fast Startup / hibernate** — [Dell KB](https://www.dell.com/support/kbdoc/en-us/000223411): "Windows 11 operating system does not support WOL when entering hibernate (S4) mode." Fast Startup is a hibernate of the kernel — relevant only for waking from _shutdown_, not sleep. Iris's plan uses sleep (S3), which this PC has.
- **S0 vs S3** — not applicable: this PC has no Modern Standby, so the "network stays partly on in S0" behaviour doesn't arise; in S3 only the armed NIC listens for the magic packet.
- **Tailscale after wake** — [Tailscale changelog](https://tailscale.com/changelog): "The client no longer hangs after wake up when port mapping is in use and interfaces are slow to become available." [Forum reports](https://forum.tailscale.com/t/after-booting-windows-10-tailscale-connections-fail-until-i-reconnect-tailscale/2545) (older): Windows needing `tailscale down/up` after resume. r/Tailscale [2026-09-11](https://www.reddit.com/r/Tailscale/comments/1wd8uqy/): idle connection falls to DERP relay (still works, slower). No measured reconnect time found; phone app should poll for several seconds-to-a-minute after sending the wake.

### Pitfalls

- Wi-Fi card is armed, Ethernet isn't: a magic packet on the wired LAN does nothing today.
- Inbox 2015 driver has no wake settings; the `Get-NetAdapterPowerManagement` error suggests the driver doesn't implement the power-management interface.
- Realtek "Not Support Power Saving" package variant: pick the normal one if wake is wanted (inferred from the name).
- Static DHCP lease for the PC (192.168.8.179) needed for any unicast/ARP route.

### Could not find

- Exact Realtek Windows package that names RTL8126 support; MSI board model (not read); measured Tailscale reconnect time after S3 resume on Windows.

## Open questions for the parent session

1. One-time admin actions are needed (Realtek/MSI driver install, BIOS WoL, `tailscale serve` or `--unattended`): the user does these, not Iris.
2. Trust design: Serve (HTTPS, CT-log exposure) vs bind-to-Tailscale-IP + `whois` (cleartext exception on phone) — and whether to add pairing on top.
3. Wake route: SSH-into-router (A) vs subnet router + static ARP (B) vs extra device (C).
4. Should the PC enable Tailscale unattended mode so it's reachable after a reboot before sign-in?
