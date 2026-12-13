// Notification-area (tray) icon, log file and message boxes, so the helper
// runs without a console window. Plain Win32 through syscall: no cgo, so
// the exe still cross-compiles from Linux.
package main

import (
	"io"
	"log"
	"math"
	"os"
	"path/filepath"
	"sync/atomic"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	pRegisterClassExW       = user32.NewProc("RegisterClassExW")
	pCreateWindowExW        = user32.NewProc("CreateWindowExW")
	pDefWindowProcW         = user32.NewProc("DefWindowProcW")
	pGetMessageW            = user32.NewProc("GetMessageW")
	pTranslateMessage       = user32.NewProc("TranslateMessage")
	pDispatchMessageW       = user32.NewProc("DispatchMessageW")
	pPostMessageW           = user32.NewProc("PostMessageW")
	pPostQuitMessage        = user32.NewProc("PostQuitMessage")
	pRegisterWindowMessageW = user32.NewProc("RegisterWindowMessageW")
	pCreatePopupMenu        = user32.NewProc("CreatePopupMenu")
	pAppendMenuW            = user32.NewProc("AppendMenuW")
	pTrackPopupMenu         = user32.NewProc("TrackPopupMenu")
	pDestroyMenu            = user32.NewProc("DestroyMenu")
	pSetForegroundWindow    = user32.NewProc("SetForegroundWindow")
	pGetCursorPos           = user32.NewProc("GetCursorPos")
	pGetSystemMetrics       = user32.NewProc("GetSystemMetrics")
	pCreateIconIndirect     = user32.NewProc("CreateIconIndirect")
	pDestroyIcon            = user32.NewProc("DestroyIcon")
	pMessageBoxW            = user32.NewProc("MessageBoxW")
	pCreateDIBSection       = gdi32.NewProc("CreateDIBSection")
	pCreateBitmap           = gdi32.NewProc("CreateBitmap")
	pDeleteObject           = gdi32.NewProc("DeleteObject")
	pShellNotifyIconW       = shell32.NewProc("Shell_NotifyIconW")
	pShellExecuteW          = shell32.NewProc("ShellExecuteW")
	pGetModuleHandleW       = kernel32.NewProc("GetModuleHandleW")
	pAttachConsole          = kernel32.NewProc("AttachConsole")
)

const (
	wmNull        = 0x0000
	wmDestroy     = 0x0002
	wmClose       = 0x0010
	wmEndSession  = 0x0016
	wmCommand     = 0x0111
	wmLButtonUp   = 0x0202
	wmRButtonUp   = 0x0205
	wmApp         = 0x8000
	wmTrayIcon    = wmApp + 1 // icon mouse events
	wmTrayRefresh = wmApp + 2 // cable state changed

	nimAdd      = 0
	nimModify   = 1
	nimDelete   = 2
	nifMessage  = 0x01
	nifIcon     = 0x02
	nifTip      = 0x04
	nifInfo     = 0x10
	niifUser    = 0x04
	niifNoSound = 0x10

	mfString       = 0x0000
	mfGrayed       = 0x0001
	mfSeparator    = 0x0800
	tpmRightButton = 0x0002
	tpmReturnCmd   = 0x0100

	smCxSmIcon = 49

	mbOK            = 0x00
	mbIconError     = 0x10
	mbIconInfo      = 0x40
	mbSetForeground = 0x10000

	cmdOpenLog = 1
	cmdQuit    = 2
)

type notifyIconData struct {
	CbSize           uint32
	HWnd             uintptr
	UID              uint32
	UFlags           uint32
	UCallbackMessage uint32
	HIcon            uintptr
	SzTip            [128]uint16
	DwState          uint32
	DwStateMask      uint32
	SzInfo           [256]uint16
	UVersion         uint32
	SzInfoTitle      [64]uint16
	DwInfoFlags      uint32
	GuidItem         [16]byte
	HBalloonIcon     uintptr
}

type wndClassEx struct {
	CbSize        uint32
	Style         uint32
	LpfnWndProc   uintptr
	CbClsExtra    int32
	CbWndExtra    int32
	HInstance     uintptr
	HIcon         uintptr
	HCursor       uintptr
	HbrBackground uintptr
	LpszMenuName  *uint16
	LpszClassName *uint16
	HIconSm       uintptr
}

type point struct{ X, Y int32 }

type msg struct {
	HWnd     uintptr
	Message  uint32
	WParam   uintptr
	LParam   uintptr
	Time     uint32
	Pt       point
	LPrivate uint32
}

type iconInfo struct {
	FIcon    int32
	XHotspot uint32
	YHotspot uint32
	HbmMask  uintptr
	HbmColor uintptr
}

type bitmapInfoHeader struct {
	BiSize          uint32
	BiWidth         int32
	BiHeight        int32
	BiPlanes        uint16
	BiBitCount      uint16
	BiCompression   uint32
	BiSizeImage     uint32
	BiXPelsPerMeter int32
	BiYPelsPerMeter int32
	BiClrUsed       uint32
	BiClrImportant  uint32
}

func u16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func copyU16(dst []uint16, s string) {
	src, _ := syscall.UTF16FromString(s)
	if len(src) > len(dst) {
		src = src[:len(dst)]
		src[len(src)-1] = 0
	}
	copy(dst, src)
}

// ---- console, log file, message boxes ----

var (
	logPath string
	console io.Writer
)

// setupConsole sends log output to the command prompt the helper was
// started from, if any. A windowsgui exe has no console of its own, so
// without this flags like -h would print nothing.
func setupConsole() {
	const attachParent = ^uintptr(0)
	if r, _, _ := pAttachConsole.Call(attachParent); r != 0 {
		if f, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0); err == nil {
			os.Stdout, os.Stderr = f, f
			console = f
		}
	} else if _, err := os.Stderr.Stat(); err == nil {
		console = os.Stderr // console build (no -H=windowsgui)
	}
	if console != nil {
		log.SetOutput(console)
	} else {
		log.SetOutput(io.Discard)
	}
}

// startLogFile adds %LOCALAPPDATA%\spm-helper\spm-helper.log (emptied at
// each start). Called only once this copy owns the port, so a second copy
// that is about to exit does not wipe the running copy's log.
func startLogFile() {
	dir, err := os.UserCacheDir()
	if err != nil {
		return
	}
	dir = filepath.Join(dir, "spm-helper")
	if os.MkdirAll(dir, 0o755) != nil {
		return
	}
	f, err := os.Create(filepath.Join(dir, "spm-helper.log"))
	if err != nil {
		return
	}
	logPath = f.Name()
	if console != nil {
		log.SetOutput(io.MultiWriter(f, console))
	} else {
		log.SetOutput(f)
	}
}

func messageBox(text string, flags uintptr) {
	pMessageBoxW.Call(0, uintptr(unsafe.Pointer(u16(text))),
		uintptr(unsafe.Pointer(u16("spm-helper"))), flags|mbSetForeground)
}

// fatal logs, tells the user in a message box and exits.
func fatal(text string) {
	log.Print(text)
	messageBox(text, mbOK|mbIconError)
	os.Exit(1)
}

// ---- icon ----

// iconPixels draws the tray icon as top-down BGRA: a filled circle (grey
// idle, green while a page has the cable open) with a white plug,
// anti-aliased by supersampling.
func iconPixels(size int, active bool) []byte {
	bg := [3]float64{0x5f, 0x6b, 0x7a}
	if active {
		bg = [3]float64{0x1f, 0x9d, 0x55}
	}
	inRect := func(x, y, x0, y0, x1, y1 float64) bool { return x >= x0 && x < x1 && y >= y0 && y < y1 }
	glyph := func(x, y float64) bool {
		return inRect(x, y, 0.35, 0.18, 0.43, 0.38) || inRect(x, y, 0.57, 0.18, 0.65, 0.38) || // prongs
			inRect(x, y, 0.28, 0.36, 0.72, 0.58) || // body
			inRect(x, y, 0.45, 0.56, 0.55, 0.82) // cable
	}
	const ss = 4
	px := make([]byte, size*size*4)
	for j := 0; j < size; j++ {
		for i := 0; i < size; i++ {
			var cov, wht float64
			for sj := 0; sj < ss; sj++ {
				for si := 0; si < ss; si++ {
					x := (float64(i) + (float64(si)+0.5)/ss) / float64(size)
					y := (float64(j) + (float64(sj)+0.5)/ss) / float64(size)
					if math.Hypot(x-0.5, y-0.5) <= 0.48 {
						cov++
						if glyph(x, y) {
							wht++
						}
					}
				}
			}
			o := (j*size + i) * 4
			if cov == 0 {
				continue
			}
			w := wht / cov
			for c := 0; c < 3; c++ { // BGRA
				px[o+2-c] = byte(bg[c]*(1-w) + 255*w)
			}
			px[o+3] = byte(255 * cov / (ss * ss))
		}
	}
	return px
}

func makeIcon(size int, active bool) uintptr {
	px := iconPixels(size, active)
	bih := bitmapInfoHeader{BiSize: 40, BiWidth: int32(size), BiHeight: -int32(size), BiPlanes: 1, BiBitCount: 32}
	var bits unsafe.Pointer
	color, _, _ := pCreateDIBSection.Call(0, uintptr(unsafe.Pointer(&bih)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if color == 0 || bits == nil {
		return 0
	}
	copy(unsafe.Slice((*byte)(bits), len(px)), px)
	mask, _, _ := pCreateBitmap.Call(uintptr(size), uintptr(size), 1, 1, 0)
	ii := iconInfo{FIcon: 1, HbmMask: mask, HbmColor: color}
	h, _, _ := pCreateIconIndirect.Call(uintptr(unsafe.Pointer(&ii)))
	pDeleteObject.Call(color)
	pDeleteObject.Call(mask)
	return h
}

// ---- tray ----

var (
	trayHwnd       atomic.Uintptr
	taskbarCreated uintptr
	iconIdle       uintptr
	iconActive     uintptr
	trayActive     bool
	trayTip        string
)

// trayRefresh asks the tray thread to redraw after the cable state changed.
// Safe to call from any goroutine.
func trayRefresh() {
	if h := trayHwnd.Load(); h != 0 {
		pPostMessageW.Call(h, wmTrayRefresh, 0, 0)
	}
}

// cableState describes who has the cable open, from the session owners.
func cableState() (active bool, text string) {
	ownersMu.Lock()
	defer ownersMu.Unlock()
	for _, s := range owners {
		where := s.origin
		if where == "" {
			where = "a local program"
		}
		return true, "Cable in use by " + where
	}
	return false, "Cable not in use"
}

func notify(h uintptr, op uintptr, flags uint32, info, infoTitle string) {
	nid := notifyIconData{HWnd: h, UID: 1, UFlags: nifMessage | nifIcon | nifTip | flags, UCallbackMessage: wmTrayIcon}
	nid.CbSize = uint32(unsafe.Sizeof(nid))
	nid.HIcon = iconIdle
	if trayActive {
		nid.HIcon = iconActive
	}
	copyU16(nid.SzTip[:], trayTip)
	if flags&nifInfo != 0 {
		copyU16(nid.SzInfo[:], info)
		copyU16(nid.SzInfoTitle[:], infoTitle)
		nid.DwInfoFlags = niifUser | niifNoSound
		nid.HBalloonIcon = iconIdle
	}
	pShellNotifyIconW.Call(op, uintptr(unsafe.Pointer(&nid)))
}

func updateTray(h uintptr) {
	active, text := cableState()
	trayActive = active
	trayTip = "spm-helper " + version + "\n" + text
	notify(h, nimModify, 0, "", "")
}

func showMenu(h uintptr) {
	_, state := cableState()
	m, _, _ := pCreatePopupMenu.Call()
	add := func(flags, id uintptr, text string) {
		pAppendMenuW.Call(m, flags, id, uintptr(unsafe.Pointer(u16(text))))
	}
	add(mfString|mfGrayed, 0, "spm-helper "+version)
	add(mfString|mfGrayed, 0, state)
	add(mfSeparator, 0, "")
	if logPath != "" {
		add(mfString, cmdOpenLog, "Open log")
	}
	add(mfString, cmdQuit, "Quit")
	var pt point
	pGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	pSetForegroundWindow.Call(h) // so the menu closes when clicking elsewhere
	cmd, _, _ := pTrackPopupMenu.Call(m, tpmRightButton|tpmReturnCmd, uintptr(pt.X), uintptr(pt.Y), 0, h, 0)
	pPostMessageW.Call(h, wmNull, 0, 0)
	pDestroyMenu.Call(m)
	switch cmd {
	case cmdOpenLog:
		pShellExecuteW.Call(h, uintptr(unsafe.Pointer(u16("open"))), uintptr(unsafe.Pointer(u16(logPath))), 0, 0, 1)
	case cmdQuit:
		log.Printf("quit from tray menu")
		pPostMessageW.Call(h, wmClose, 0, 0)
	}
}

func wndProc(h, m, wp, lp uintptr) uintptr {
	switch m {
	case wmTrayIcon:
		if lp == wmRButtonUp || lp == wmLButtonUp {
			showMenu(h)
		}
		return 0
	case wmTrayRefresh:
		updateTray(h)
		return 0
	case wmEndSession:
		if wp != 0 {
			closeAllSessions()
		}
		return 0
	case wmClose:
		notify(h, nimDelete, 0, "", "")
		pPostQuitMessage.Call(0)
		return 0
	}
	if m == taskbarCreated && taskbarCreated != 0 { // Explorer restarted: add the icon again
		notify(h, nimAdd, 0, "", "")
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(h, m, wp, lp)
	return r
}

// runTray shows the icon and runs the message loop until Quit. It must run
// on the thread that called runtime.LockOSThread (the main thread).
func runTray() {
	inst, _, _ := pGetModuleHandleW.Call(0)
	size, _, _ := pGetSystemMetrics.Call(smCxSmIcon)
	if size < 16 {
		size = 16
	}
	iconIdle, iconActive = makeIcon(int(size), false), makeIcon(int(size), true)
	taskbarCreated, _, _ = pRegisterWindowMessageW.Call(uintptr(unsafe.Pointer(u16("TaskbarCreated"))))
	cls := u16("spm-helper-tray")
	wc := wndClassEx{LpfnWndProc: syscall.NewCallback(wndProc), HInstance: inst, LpszClassName: cls, HIcon: iconIdle, HIconSm: iconIdle}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if r, _, err := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); r == 0 {
		fatal("cannot create the tray icon: " + err.Error())
	}
	h, _, err := pCreateWindowExW.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(u16("spm-helper"))),
		0, 0, 0, 0, 0, 0, 0, inst, 0)
	if h == 0 {
		fatal("cannot create the tray icon: " + err.Error())
	}
	_, text := cableState()
	trayTip = "spm-helper " + version + "\n" + text
	notify(h, nimAdd, 0, "", "")
	notify(h, nimModify, nifInfo, "The SRM Editor can now use the Spektrum programmer cable. Right-click this icon to quit.",
		"spm-helper is running")
	trayHwnd.Store(h)

	var m msg
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	trayHwnd.Store(0)
	pDestroyIcon.Call(iconIdle)
	pDestroyIcon.Call(iconActive)
}
