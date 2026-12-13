package main

import "testing"

func TestOriginAllowed(t *testing.T) {
	for origin, want := range map[string]bool{
		"":                                    true, // not a browser
		"http://localhost:5179":               true,
		"http://127.0.0.1:4173":               true,
		"https://srm-editor.netlify.app":      true, // builtinOrigins
		"https://SRM-editor.netlify.app":      true,
		"https://evil.netlify.app":            false,
		"https://srm-editor.netlify.app.evil": false,
		"http://srm-editor.netlify.app":       false, // plain http is not the published site
		"https://example.github.io":           false,
	} {
		if got := originAllowed(origin); got != want {
			t.Errorf("originAllowed(%q) = %v, want %v", origin, got, want)
		}
	}
}
