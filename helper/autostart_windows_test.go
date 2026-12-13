package main

import (
	"os"
	"strings"
	"testing"
)

func TestCommandExe(t *testing.T) {
	for in, want := range map[string]string{
		`"C:\Program Files\x\spm-helper.exe" -autostart`: `C:\Program Files\x\spm-helper.exe`,
		`C:\Tools\spm-helper.exe -autostart`:             `C:\Tools\spm-helper.exe`,
		`C:\Tools\spm-helper.exe`:                        `C:\Tools\spm-helper.exe`,
	} {
		if got := commandExe(in); got != want {
			t.Errorf("commandExe(%q) = %q, want %q", in, got, want)
		}
	}
	got := autostartCommand(`C:\a b\spm-helper.exe`, []string{"-autostart", "-allow-origin", "https://x.example", "-v"})
	if want := `"C:\a b\spm-helper.exe" -autostart -allow-origin https://x.example -v`; got != want {
		t.Errorf("autostartCommand = %q, want %q", got, want)
	}
}

// Writes, reads back and removes a test value in the current user's Run key
// (never the real "spm-helper" entry).
func TestAutostartRoundTrip(t *testing.T) {
	runValueName = "spm-helper-test-" + strings.ReplaceAll(t.Name(), "/", "_")
	allowTemp = true
	defer func() { setAutostart(false); runValueName = "spm-helper"; allowTemp = false }()

	if autostartEnabled() {
		t.Fatal("enabled before the test")
	}
	if err := setAutostart(true); err != nil {
		t.Fatal(err)
	}
	if !autostartEnabled() {
		t.Fatal("not enabled after setAutostart(true)")
	}
	v, _ := readRunValue()
	exe, _ := os.Executable()
	if !strings.Contains(v, "-autostart") || !strings.EqualFold(commandExe(v), exe) {
		t.Errorf("stored command %q", v)
	}
	if err := setAutostart(false); err != nil {
		t.Fatal(err)
	}
	if autostartEnabled() {
		t.Fatal("still enabled after setAutostart(false)")
	}
	if err := setAutostart(false); err != nil { // removing twice is fine
		t.Fatal(err)
	}
}
