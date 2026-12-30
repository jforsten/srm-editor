// spm-helper: lets the srm-editor web app use the Spektrum programmer cable
// (FTDI 0403:7C48) on Windows through FTDI's own D2XX driver, which the
// Spektrum Programmer installer already set up. Spektrum Programmer keeps
// working; only one of the two programs can use the cable at a time.
//
// The helper is deliberately dumb: it exposes raw FTDI operations (open,
// baud, line settings, latency, bit mode, DTR/RTS, purge, write, and a
// stream of received bytes) over a WebSocket on 127.0.0.1. The Spektrum
// protocol itself lives in the web app, which uses exactly the same
// operations over WebUSB on Linux, macOS and Android.
//
// It runs as a notification-area (tray) icon without a console window; see
// tray_windows.go. Log output goes to %LOCALAPPDATA%\spm-helper\spm-helper.log.
package main

//go:generate go run ./cmd/mkassets

import (
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"time"
)

// version is set by release builds: -ldflags "-X main.version=1.2.3".
var version = "dev"

// builtinOrigins are accepted without -allow-origin: where the editor's main
// branch is published.
var builtinOrigins = []string{"https://srm-editor.netlify.app"}

var (
	addr          = flag.String("addr", "127.0.0.1:37637", "listen address (keep it on 127.0.0.1)")
	allowOrigins  = flag.String("allow-origin", "", "extra allowed web origins, comma separated (e.g. https://example.github.io)")
	allowAnyOrig  = flag.Bool("allow-any-origin", false, "accept any web origin (debugging only)")
	verbose       = flag.Bool("v", false, "log every request and data chunk")
	autostart     = flag.Bool("autostart", false, "started by Windows at sign-in (Start with Windows): no start-up notification")
	spektrumIDHex = uint32(0x04037c48)
)

func originAllowed(origin string) bool {
	if origin == "" || *allowAnyOrig { // non-browser client (browsers always send Origin)
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	h := u.Hostname()
	if h == "localhost" || h == "127.0.0.1" || h == "::1" {
		return true
	}
	for _, o := range append(strings.Split(*allowOrigins, ","), builtinOrigins...) {
		if o = strings.TrimSpace(strings.TrimRight(o, "/")); o != "" && strings.EqualFold(o, origin) {
			return true
		}
	}
	return false
}

type request struct {
	ID     int64           `json:"id"`
	Op     string          `json:"op"`
	Serial string          `json:"serial,omitempty"`
	Baud   uint32          `json:"baud,omitempty"`
	Bits   uint8           `json:"bits,omitempty"`
	Stop   uint8           `json:"stop,omitempty"`
	Parity uint8           `json:"parity,omitempty"`
	Ms     uint8           `json:"ms,omitempty"`
	Mask   uint8           `json:"mask,omitempty"`
	Mode   uint8           `json:"mode,omitempty"`
	On     bool            `json:"on,omitempty"`
	Rx     bool            `json:"rx,omitempty"`
	Tx     bool            `json:"tx,omitempty"`
	Data   string          `json:"data,omitempty"` // base64
	Extra  json.RawMessage `json:"extra,omitempty"`
}

type session struct {
	ws       *wsConn
	origin   string // web page that connected ("" for local programs)
	mu       sync.Mutex
	dev      *Ftdi
	serial   string
	stopRead chan struct{}
	// bit mode applied when the client goes away without closing cleanly,
	// so the receiver is not left powered (set by the client: "onDisconnectBitMode")
	safeMask, safeMode uint8
	hasSafe            bool
}

// only one session may own a device at a time
var (
	ownersMu sync.Mutex
	owners   = map[string]*session{}
)

// inUseError explains that another connection to this helper has the cable.
// The helper only knows that connection's web origin: it can be another tab,
// but also an earlier connection of the very page that is asking.
func inUseError(serial, origin string) error {
	if origin == "" {
		return fmt.Errorf("cable %s is already in use by a local program connected to spm-helper. Close that program first", serial)
	}
	return fmt.Errorf("cable %s is already in use by an open connection from %s (this page or another tab). "+
		"Press Disconnect there, or reload or close that page", serial, origin)
}

func (s *session) send(v any) {
	b, _ := json.Marshal(v)
	if err := s.ws.WriteText(b); err != nil && *verbose {
		log.Printf("send: %v", err)
	}
}

func (s *session) reply(id int64, result any, err error) {
	if err != nil {
		s.send(map[string]any{"id": id, "ok": false, "error": err.Error()})
		return
	}
	s.send(map[string]any{"id": id, "ok": true, "result": result})
}

func (s *session) readLoop(dev *Ftdi, stop chan struct{}) {
	tick := time.NewTicker(time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-stop:
			return
		case <-tick.C:
		}
		b, err := dev.ReadAvailable()
		if err != nil {
			s.send(map[string]any{"ev": "error", "message": err.Error()})
			s.send(map[string]any{"ev": "closed", "reason": "read failed"})
			s.closeDevice(false)
			return
		}
		if len(b) > 0 {
			if *verbose {
				log.Printf("rx %d: % x", len(b), b)
			}
			s.send(map[string]any{"ev": "data", "data": base64.StdEncoding.EncodeToString(b),
				"t": time.Now().UnixMilli()})
		}
	}
}

func (s *session) closeDevice(applySafe bool) {
	s.mu.Lock()
	dev, stop, serial := s.dev, s.stopRead, s.serial
	s.dev, s.stopRead, s.serial = nil, nil, ""
	mask, mode, has := s.safeMask, s.safeMode, s.hasSafe
	s.mu.Unlock()
	if dev == nil {
		return
	}
	if stop != nil {
		close(stop)
	}
	if applySafe && has {
		if err := dev.SetBitMode(mask, mode); err != nil {
			log.Printf("safe bit mode: %v", err)
		}
	}
	dev.Close()
	ownersMu.Lock()
	if owners[serial] == s {
		delete(owners, serial)
	}
	ownersMu.Unlock()
	log.Printf("closed %s", serial)
	trayRefresh()
}

// closeAllSessions powers off and closes every open cable (on Quit and at
// Windows logoff), and disconnects the pages so they notice.
func closeAllSessions() {
	ownersMu.Lock()
	list := make([]*session, 0, len(owners))
	for _, s := range owners {
		list = append(list, s)
	}
	ownersMu.Unlock()
	for _, s := range list {
		s.closeDevice(true)
		s.ws.Close()
	}
}

func (s *session) device() (*Ftdi, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.dev == nil {
		return nil, fmt.Errorf("no device open")
	}
	return s.dev, nil
}

func (s *session) handle(r request) {
	if *verbose && r.Op != "write" {
		log.Printf("op %s %+v", r.Op, r)
	}
	switch r.Op {
	case "hello":
		s.reply(r.ID, map[string]any{"name": "spm-helper", "version": version, "transport": "d2xx"}, nil)
	case "list":
		l, err := ftList()
		s.reply(r.ID, l, err)
	case "open":
		s.closeDevice(false)
		serial := r.Serial
		if serial == "" {
			l, err := ftList()
			if err != nil {
				s.reply(r.ID, nil, err)
				return
			}
			for _, d := range l {
				if d.ID == spektrumIDHex {
					serial = d.Serial
					break
				}
			}
			if serial == "" {
				s.reply(r.ID, nil, fmt.Errorf("no Spektrum programmer cable (0403:7C48) found"))
				return
			}
		}
		ownersMu.Lock()
		if o := owners[serial]; o != nil && o != s {
			ownersMu.Unlock()
			s.reply(r.ID, nil, inUseError(serial, o.origin))
			return
		}
		ownersMu.Unlock()
		dev, err := ftOpenSerial(serial)
		if err != nil {
			s.reply(r.ID, nil, fmt.Errorf("%w — is Spektrum Programmer running? Close it first", err))
			return
		}
		dev.SetTimeouts(100, 1000)
		ownersMu.Lock()
		owners[serial] = s
		ownersMu.Unlock()
		stop := make(chan struct{})
		s.mu.Lock()
		s.dev, s.serial, s.stopRead = dev, serial, stop
		s.mu.Unlock()
		go s.readLoop(dev, stop)
		log.Printf("opened %s", serial)
		trayRefresh()
		s.reply(r.ID, map[string]any{"serial": serial}, nil)
	case "close":
		s.closeDevice(false)
		s.reply(r.ID, nil, nil)
	case "onDisconnectBitMode":
		s.mu.Lock()
		s.safeMask, s.safeMode, s.hasSafe = r.Mask, r.Mode, true
		s.mu.Unlock()
		s.reply(r.ID, nil, nil)
	default:
		dev, err := s.device()
		if err != nil {
			s.reply(r.ID, nil, err)
			return
		}
		switch r.Op {
		case "setBaud":
			s.reply(r.ID, nil, dev.SetBaud(r.Baud))
		case "setLine":
			bits := r.Bits
			if bits == 0 {
				bits = 8
			}
			s.reply(r.ID, nil, dev.SetLine(bits, r.Stop, r.Parity))
		case "setFlowNone":
			s.reply(r.ID, nil, dev.SetFlowNone())
		case "setLatency":
			s.reply(r.ID, nil, dev.SetLatency(r.Ms))
		case "setBitMode":
			s.reply(r.ID, nil, dev.SetBitMode(r.Mask, r.Mode))
		case "getBitMode":
			v, err := dev.GetBitMode()
			s.reply(r.ID, v, err)
		case "setDtr":
			s.reply(r.ID, nil, dev.SetDtr(r.On))
		case "setRts":
			s.reply(r.ID, nil, dev.SetRts(r.On))
		case "purge":
			s.reply(r.ID, nil, dev.Purge(r.Rx, r.Tx))
		case "modemStatus":
			v, err := dev.ModemStatus()
			s.reply(r.ID, v, err)
		case "write":
			b, err := base64.StdEncoding.DecodeString(r.Data)
			if err != nil {
				s.reply(r.ID, nil, fmt.Errorf("bad base64: %w", err))
				return
			}
			if *verbose {
				log.Printf("tx %d: % x", len(b), b)
			}
			n, err := dev.Write(b)
			s.reply(r.ID, n, err)
		default:
			s.reply(r.ID, nil, fmt.Errorf("unknown op %q", r.Op))
		}
	}
}

func serveWS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if !originAllowed(origin) {
		log.Printf("refused origin %q", origin)
		http.Error(w, "origin not allowed; start spm-helper with -allow-origin "+origin, http.StatusForbidden)
		return
	}
	ws, err := wsUpgrade(w, r)
	if err != nil {
		return
	}
	log.Printf("client connected (origin %q)", origin)
	s := &session{ws: ws, origin: origin}
	defer func() {
		s.closeDevice(true)
		ws.Close()
		log.Printf("client disconnected")
	}()
	for {
		msg, err := ws.ReadMessage()
		if err != nil {
			return
		}
		var req request
		if err := json.Unmarshal(msg, &req); err != nil {
			s.send(map[string]any{"ok": false, "error": "bad json: " + err.Error()})
			continue
		}
		s.handle(req)
	}
}

// The tray's window and message loop must stay on the main OS thread.
func init() { runtime.LockOSThread() }

func main() {
	setDPIAware()
	setupConsole()
	flag.Parse()
	if err := loadD2XX(); err != nil {
		fatal(fmt.Sprintf("Cannot load ftd2xx.dll: %v\n\nInstall Spektrum Programmer (or FTDI's D2XX driver) first.", err))
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", serveWS)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if !originAllowed(r.Header.Get("Origin")) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if o := r.Header.Get("Origin"); o != "" {
			w.Header().Set("Access-Control-Allow-Origin", o)
		}
		w.Header().Set("Content-Type", "application/json")
		l, err := ftList()
		_, cable := cableState()
		st := map[string]any{"name": "spm-helper", "version": version, "cable": cable, "autostart": autostartEnabled()}
		if err != nil {
			st["error"] = err.Error()
		} else {
			st["devices"] = l
		}
		json.NewEncoder(w).Encode(st)
	})
	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		fatal(fmt.Sprintf("Cannot listen on %s: %v\n\nspm-helper is probably already running: look for its icon next to the clock (it may be under the ^ arrow).", *addr, err))
	}
	startLogFile()
	log.Printf("spm-helper %s listening on ws://%s/ws", version, *addr)
	go func() {
		err := http.Serve(ln, mux)
		fatal(fmt.Sprintf("Server stopped: %v", err))
	}()
	runTray() // returns after Quit
	closeAllSessions()
	log.Printf("stopped")
}
