//go:build windows

package main

// Thin wrapper around FTDI's D2XX driver (ftd2xx.dll), which the Spektrum
// Programmer installer already puts on the system. Only the calls the
// programmer cable needs are bound.

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	d2xx     *syscall.LazyDLL
	d2xxOnce sync.Once
	d2xxErr  error
)

func loadD2XX() error {
	d2xxOnce.Do(func() {
		d2xx = syscall.NewLazyDLL("ftd2xx.dll")
		d2xxErr = d2xx.Load()
	})
	return d2xxErr
}

var ftStatusText = map[uintptr]string{
	1: "invalid handle", 2: "device not found", 3: "device not opened (in use by another program?)",
	4: "I/O error", 5: "insufficient resources", 6: "invalid parameter", 7: "invalid baud rate",
	8: "device not opened for erase", 9: "device not opened for write", 10: "failed to write device",
	15: "EEPROM not programmed", 17: "not supported", 18: "other error", 19: "device list not ready",
}

type ftError struct {
	fn   string
	code uintptr
}

func (e *ftError) Error() string {
	t := ftStatusText[e.code]
	if t == "" {
		t = "error"
	}
	return fmt.Sprintf("%s: %s (FT_STATUS %d)", e.fn, t, e.code)
}

func ftCall(name string, args ...uintptr) error {
	if err := loadD2XX(); err != nil {
		return fmt.Errorf("ftd2xx.dll not available: %w", err)
	}
	p := d2xx.NewProc(name)
	if err := p.Find(); err != nil {
		return fmt.Errorf("%s missing from ftd2xx.dll", name)
	}
	r, _, _ := p.Call(args...)
	if r != 0 {
		return &ftError{name, r}
	}
	return nil
}

// DeviceInfo describes one FTDI device as D2XX reports it.
type DeviceInfo struct {
	Index       int    `json:"index"`
	Flags       uint32 `json:"flags"`
	Type        uint32 `json:"type"`
	ID          uint32 `json:"id"` // VID << 16 | PID
	LocID       uint32 `json:"locId"`
	Serial      string `json:"serial"`
	Description string `json:"description"`
	Opened      bool   `json:"opened"`
}

func cstr(b []byte) string {
	if i := strings.IndexByte(string(b), 0); i >= 0 {
		return string(b[:i])
	}
	return string(b)
}

func ftList() ([]DeviceInfo, error) {
	var n uint32
	if err := ftCall("FT_CreateDeviceInfoList", uintptr(unsafe.Pointer(&n))); err != nil {
		return nil, err
	}
	out := make([]DeviceInfo, 0, n)
	for i := uint32(0); i < n; i++ {
		var flags, typ, id, loc uint32
		var handle uintptr
		serial := make([]byte, 16)
		desc := make([]byte, 64)
		if err := ftCall("FT_GetDeviceInfoDetail", uintptr(i),
			uintptr(unsafe.Pointer(&flags)), uintptr(unsafe.Pointer(&typ)), uintptr(unsafe.Pointer(&id)),
			uintptr(unsafe.Pointer(&loc)), uintptr(unsafe.Pointer(&serial[0])), uintptr(unsafe.Pointer(&desc[0])),
			uintptr(unsafe.Pointer(&handle))); err != nil {
			return nil, err
		}
		out = append(out, DeviceInfo{Index: int(i), Flags: flags, Type: typ, ID: id, LocID: loc,
			Serial: cstr(serial), Description: cstr(desc), Opened: flags&1 != 0})
	}
	return out, nil
}

// Ftdi is one open D2XX handle.
type Ftdi struct {
	mu sync.Mutex
	h  uintptr
}

const (
	ftOpenBySerial = 1
	ftPurgeRx      = 1
	ftPurgeTx      = 2
)

func ftOpenSerial(serial string) (*Ftdi, error) {
	b := append([]byte(serial), 0)
	var h uintptr
	if err := ftCall("FT_OpenEx", uintptr(unsafe.Pointer(&b[0])), ftOpenBySerial, uintptr(unsafe.Pointer(&h))); err != nil {
		return nil, err
	}
	return &Ftdi{h: h}, nil
}

func (f *Ftdi) call(name string, args ...uintptr) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.h == 0 {
		return errors.New("device is closed")
	}
	return ftCall(name, append([]uintptr{f.h}, args...)...)
}

func (f *Ftdi) Close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.h == 0 {
		return nil
	}
	err := ftCall("FT_Close", f.h)
	f.h = 0
	return err
}

func (f *Ftdi) SetBaud(baud uint32) error { return f.call("FT_SetBaudRate", uintptr(baud)) }

// SetLine sets data bits (7/8), stop bits (0 = 1 bit, 2 = 2 bits) and parity (0 none, 1 odd, 2 even).
func (f *Ftdi) SetLine(bits, stop, parity uint8) error {
	return f.call("FT_SetDataCharacteristics", uintptr(bits), uintptr(stop), uintptr(parity))
}
func (f *Ftdi) SetFlowNone() error           { return f.call("FT_SetFlowControl", 0, 0, 0) }
func (f *Ftdi) SetLatency(ms uint8) error    { return f.call("FT_SetLatencyTimer", uintptr(ms)) }
func (f *Ftdi) SetBitMode(mask, mode uint8) error {
	return f.call("FT_SetBitMode", uintptr(mask), uintptr(mode))
}
func (f *Ftdi) SetTimeouts(readMs, writeMs uint32) error {
	return f.call("FT_SetTimeouts", uintptr(readMs), uintptr(writeMs))
}
func (f *Ftdi) Purge(rx, tx bool) error {
	m := uintptr(0)
	if rx {
		m |= ftPurgeRx
	}
	if tx {
		m |= ftPurgeTx
	}
	return f.call("FT_Purge", m)
}
func (f *Ftdi) SetDtr(on bool) error {
	if on {
		return f.call("FT_SetDtr")
	}
	return f.call("FT_ClrDtr")
}
func (f *Ftdi) SetRts(on bool) error {
	if on {
		return f.call("FT_SetRts")
	}
	return f.call("FT_ClrRts")
}

func (f *Ftdi) GetBitMode() (uint8, error) {
	var v uint8
	err := f.call("FT_GetBitMode", uintptr(unsafe.Pointer(&v)))
	return v, err
}

func (f *Ftdi) ModemStatus() (uint32, error) {
	var v uint32
	err := f.call("FT_GetModemStatus", uintptr(unsafe.Pointer(&v)))
	return v, err
}

func (f *Ftdi) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	var n uint32
	err := f.call("FT_Write", uintptr(unsafe.Pointer(&p[0])), uintptr(len(p)), uintptr(unsafe.Pointer(&n)))
	return int(n), err
}

// ReadAvailable returns whatever is queued, without blocking.
func (f *Ftdi) ReadAvailable() ([]byte, error) {
	var q uint32
	if err := f.call("FT_GetQueueStatus", uintptr(unsafe.Pointer(&q))); err != nil {
		return nil, err
	}
	if q == 0 {
		return nil, nil
	}
	buf := make([]byte, q)
	var n uint32
	if err := f.call("FT_Read", uintptr(unsafe.Pointer(&buf[0])), uintptr(q), uintptr(unsafe.Pointer(&n))); err != nil {
		return nil, err
	}
	return buf[:n], nil
}
