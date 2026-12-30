package main

import (
	"strings"
	"testing"
)

func TestInUseError(t *testing.T) {
	web := inUseError("ABC", "https://srm-editor.netlify.app").Error()
	for _, want := range []string{"ABC", "https://srm-editor.netlify.app", "this page or another tab"} {
		if !strings.Contains(web, want) {
			t.Errorf("%q does not mention %q", web, want)
		}
	}
	local := inUseError("ABC", "").Error()
	if !strings.Contains(local, "local program") || strings.Contains(local, "tab") {
		t.Errorf("wrong text for a local program: %q", local)
	}
}
