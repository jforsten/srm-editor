# spm-helper (Windows)

Lets the SRM Editor web page use the Spektrum USB programmer cable on
Windows. It talks to the cable through FTDI's D2XX driver (`ftd2xx.dll`),
which the Spektrum Programmer installer already put on the system. So
nothing else needs installing, and Spektrum Programmer keeps working.
Only one of the two programs can use the cable at a time.

Ready-built `spm-helper.exe` files are on the repository's Releases page
(tags `helper-v…`). They are not code-signed, so SmartScreen may warn on
first start. To build it yourself:

```
go build -o spm-helper.exe .       # Go 1.21+, standard library only
spm-helper.exe                     # listens on ws://127.0.0.1:37637/ws
spm-helper.exe -v                  # log every request and data chunk
spm-helper.exe -allow-origin https://example.github.io   # if the editor is served from elsewhere
```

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
- It accepts browser connections only from `localhost` pages and from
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
