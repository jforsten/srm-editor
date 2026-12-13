# spm-helper (Windows)

Lets the SRM Editor web page use the Spektrum USB programmer cable on
Windows. It talks to the cable through FTDI's D2XX driver (`ftd2xx.dll`),
which the Spektrum Programmer installer already put on the system. So
nothing else needs installing, and Spektrum Programmer keeps working.
Only one of the two programs can use the cable at a time.

Ready-built `spm-helper.exe` files are on the repository's Releases page
(tags `helper-v…`). There is no installer: save the exe anywhere and
double-click it. They are not code-signed, so SmartScreen may warn on
first start ("More info" → "Run anyway").

The helper runs as an icon in the notification area next to the clock
(new icons start under the ^ arrow; drag it onto the taskbar to keep it
visible). It shows the SRM Editor logo, a plane with radio waves: grey
while waiting, orange while a page has the cable open.
Click the icon for its menu: the cable state, **Start with Windows**,
**Open log** and **Quit**. Quit powers off and releases the cable first.
Starting a second copy only shows a message that one is already running.

**Start with Windows** (a checkmark) adds the helper to your sign-in
programs: a `spm-helper` value in
`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, also listed in Task
Manager → Startup apps. No admin rights needed; untick to remove it. It
starts this exe with `-autostart` (no start-up notification) and the
options it was started with. Leaving the helper running does not get in
the way of Spektrum Programmer: the helper only opens the cable while an
editor page is connected. Move the exe somewhere permanent first; if you
move it later, tick the option again.

The log is `%LOCALAPPDATA%\spm-helper\spm-helper.log`, emptied at each
start. Started from a command prompt, the helper also prints the log there.

To build it yourself (Go 1.21+, standard library only):

```
go build -ldflags -H=windowsgui -o spm-helper.exe .   # without -H=windowsgui a console window opens too
spm-helper.exe                     # listens on ws://127.0.0.1:37637/ws
spm-helper.exe -v                  # log every request and data chunk
spm-helper.exe -allow-origin https://example.github.io   # if the editor is served from elsewhere
```

The logo is defined once, in `logo/logo.go`. After changing it, run
`go run ./cmd/mkassets` (or `go generate`): it rewrites the web app's
`src/assets/logo.svg` and `rsrc_windows_amd64.syso`, the exe's icon, which
`go build` links in. CI checks both are up to date.

`GET http://127.0.0.1:37637/` returns the version, the cable state, whether
Start with Windows is on, and the FTDI device list as JSON. The editor polls
it every few seconds while its Receiver panel waits to connect, to show
whether the helper is running and the cable is plugged in.

The helper is deliberately simple. It exposes raw FTDI operations as JSON
messages over a WebSocket: `list`, `open`, `setBaud`, `setLine`,
`setFlowNone`, `setLatency`, `setBitMode`, `setDtr`, `setRts`, `purge`,
`write`, `close`, `onDisconnectBitMode`, plus `data` events with the received
bytes. The Spektrum protocol itself lives in the web app
(`src/lib/spm/protocol.js`). On Linux, macOS and Android the app runs the
same protocol over WebUSB (`src/lib/spm/transports.js`) and needs no
helper.

Safety:

- It listens on 127.0.0.1 only.
- It accepts browser connections only from `localhost` pages, from the
  published editor `https://srm-editor.netlify.app` (since 0.4.1), and from
  origins given with `-allow-origin`. Clients without an `Origin` header
  (local programs) are accepted.
- If the web page goes away without closing the cable, the helper applies
  the bit mode the page registered with `onDisconnectBitMode` (receiver
  power off), then closes the cable.

Releases: `.github/workflows/helper.yml` builds the exe on every change to
`helper/` (kept as a workflow artifact). Pushing a tag publishes a release
with the exe and its SHA-256 checksum, and the tag sets the version that
`hello` reports:

```
git tag helper-v0.2.0
git push origin helper-v0.2.0
```

`tools/spmcli.mjs` is a command-line client for the same protocol (Node 22+):

```
node tools/spmcli.mjs info              # identify, sections, CRCs
node tools/spmcli.mjs read out.json     # read every section
node tools/spmcli.mjs writetest         # flip one frame-rate byte, save, power-cycle, verify, restore
```
