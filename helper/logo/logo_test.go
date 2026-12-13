package logo

import (
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// The web app's logo must be the one this package draws
// (regenerate with: go run ./cmd/mkassets).
func TestWebLogoUpToDate(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "src", "assets", "logo.svg"))
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != SVG(Orange) {
		t.Fatal("src/assets/logo.svg differs from logo.SVG: run go run ./cmd/mkassets in helper/")
	}
}

// Set SPM_ICON_DIR to also write the icons as PNG files for a visual check.
func TestPixels(t *testing.T) {
	for _, size := range []int{16, 20, 24, 32, 40, 48, 64, 256} {
		for name, bg := range map[string][3]uint8{"orange": Orange, "slate": Slate} {
			px := Pixels(size, bg)
			if len(px) != size*size*4 {
				t.Fatalf("size %d: %d bytes", size, len(px))
			}
			at := func(x, y int) []byte { o := (y*size + x) * 4; return px[o : o+4] }
			if a := at(0, 0)[3]; a != 0 {
				t.Errorf("size %d: corner alpha %d, want 0", size, a)
			}
			if p := at(size/2, size/4); p[3] != 255 {
				t.Errorf("size %d: badge not opaque", size)
			}
			if dir := os.Getenv("SPM_ICON_DIR"); dir != "" {
				f, err := os.Create(filepath.Join(dir, name+"-"+strconv.Itoa(size)+".png"))
				if err != nil {
					t.Fatal(err)
				}
				png.Encode(f, &image.NRGBA{Pix: px, Stride: size * 4, Rect: image.Rect(0, 0, size, size)})
				f.Close()
			}
		}
	}
}
