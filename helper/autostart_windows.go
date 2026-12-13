// "Start with Windows": a value in the current user's Run key
// (HKCU\Software\Microsoft\Windows\CurrentVersion\Run), the list Task
// Manager shows under Startup apps. No admin rights needed. The command
// starts this exe with -autostart (no start-up notification) plus the
// options it was started with.
package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	advapi32          = syscall.NewLazyDLL("advapi32.dll")
	pRegCreateKeyExW  = advapi32.NewProc("RegCreateKeyExW")
	pRegSetValueExW   = advapi32.NewProc("RegSetValueExW")
	pRegQueryValueExW = advapi32.NewProc("RegQueryValueExW")
	pRegDeleteValueW  = advapi32.NewProc("RegDeleteValueW")
	pRegCloseKey      = advapi32.NewProc("RegCloseKey")
)

const (
	hkeyCurrentUser = 0x80000001
	keyQueryValue   = 0x0001
	keySetValue     = 0x0002
	regSZ           = 1
	errFileNotFound = 2
)

// runValueName and allowTemp are changed by tests so they never touch the
// real entry and can run from the temporary build folder.
var (
	runKeyPath   = `Software\Microsoft\Windows\CurrentVersion\Run`
	runValueName = "spm-helper"
	allowTemp    = false
)

func openRunKey(access uint32) (uintptr, error) {
	var h uintptr
	r, _, _ := pRegCreateKeyExW.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(u16(runKeyPath))), 0, 0, 0,
		uintptr(access), 0, uintptr(unsafe.Pointer(&h)), 0)
	if r != 0 {
		return 0, syscall.Errno(r)
	}
	return h, nil
}

// readRunValue returns the stored command, or "" if there is none.
func readRunValue() (string, error) {
	h, err := openRunKey(keyQueryValue)
	if err != nil {
		return "", err
	}
	defer pRegCloseKey.Call(h)
	name := u16(runValueName)
	var typ, size uint32
	r, _, _ := pRegQueryValueExW.Call(h, uintptr(unsafe.Pointer(name)), 0, uintptr(unsafe.Pointer(&typ)), 0, uintptr(unsafe.Pointer(&size)))
	if r == errFileNotFound {
		return "", nil
	}
	if r != 0 {
		return "", syscall.Errno(r)
	}
	buf := make([]uint16, size/2+1)
	r, _, _ = pRegQueryValueExW.Call(h, uintptr(unsafe.Pointer(name)), 0, uintptr(unsafe.Pointer(&typ)),
		uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if r != 0 {
		return "", syscall.Errno(r)
	}
	return syscall.UTF16ToString(buf), nil
}

func exePath() (string, error) {
	p, err := os.Executable()
	if err != nil {
		return "", err
	}
	if q, err := filepath.EvalSymlinks(p); err == nil {
		p = q
	}
	return p, nil
}

// commandExe returns the program part of a Run command ("quoted" or bare).
func commandExe(cmd string) string {
	cmd = strings.TrimSpace(cmd)
	if strings.HasPrefix(cmd, `"`) {
		if i := strings.Index(cmd[1:], `"`); i >= 0 {
			return cmd[1 : i+1]
		}
	}
	if i := strings.IndexByte(cmd, ' '); i >= 0 {
		return cmd[:i]
	}
	return cmd
}

// quoteArg quotes a command-line argument the way Windows programs parse it.
func quoteArg(a string) string {
	if a != "" && !strings.ContainsAny(a, " \t\"") {
		return a
	}
	return syscall.EscapeArg(a)
}

// autostartCommand is the Run command for this exe: -autostart plus the
// options this copy was started with (e.g. -allow-origin).
func autostartCommand(exe string, args []string) string {
	parts := []string{`"` + exe + `"`, "-autostart"}
	for _, a := range args {
		if a == "-autostart" || a == "--autostart" {
			continue
		}
		parts = append(parts, quoteArg(a))
	}
	return strings.Join(parts, " ")
}

// autostartEnabled reports whether Windows starts this exe at sign-in.
func autostartEnabled() bool {
	v, err := readRunValue()
	if err != nil || v == "" {
		return false
	}
	exe, err := exePath()
	return err == nil && strings.EqualFold(commandExe(v), exe)
}

// setAutostart adds or removes the Run entry. Turning it on points the entry
// at this exe, replacing an entry for a copy somewhere else.
func setAutostart(on bool) error {
	h, err := openRunKey(keySetValue)
	if err != nil {
		return err
	}
	defer pRegCloseKey.Call(h)
	name := u16(runValueName)
	if !on {
		r, _, _ := pRegDeleteValueW.Call(h, uintptr(unsafe.Pointer(name)))
		if r != 0 && r != errFileNotFound {
			return syscall.Errno(r)
		}
		return nil
	}
	exe, err := exePath()
	if err != nil {
		return err
	}
	if !allowTemp && strings.Contains(strings.ToLower(exe), `\temp\`) {
		return errors.New("this copy of spm-helper.exe is in a temporary folder; move it somewhere permanent first")
	}
	data, _ := syscall.UTF16FromString(autostartCommand(exe, os.Args[1:]))
	r, _, _ := pRegSetValueExW.Call(h, uintptr(unsafe.Pointer(name)), 0, regSZ,
		uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)*2))
	if r != 0 {
		return syscall.Errno(r)
	}
	return nil
}
