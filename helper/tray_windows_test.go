package main

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// Set SPM_ICON_DIR to also write the icons as PNG files for a visual check.
func TestIconPixels(t *testing.T) {
	for _, size := range []int{16, 20, 24, 32, 48} {
		for _, active := range []bool{false, true} {
			px := iconPixels(size, active)
			if len(px) != size*size*4 {
				t.Fatalf("size %d: %d bytes", size, len(px))
			}
			alpha := func(x, y int) byte { return px[(y*size+x)*4+3] }
			if a := alpha(0, 0); a != 0 {
				t.Errorf("size %d: corner alpha %d, want 0", size, a)
			}
			if a := alpha(size/2, size/2); a != 255 {
				t.Errorf("size %d: centre alpha %d, want 255", size, a)
			}
			if dir := os.Getenv("SPM_ICON_DIR"); dir != "" {
				img := image.NewNRGBA(image.Rect(0, 0, size, size))
				for i := 0; i < size*size; i++ {
					img.Set(i%size, i/size, color.NRGBA{px[i*4+2], px[i*4+1], px[i*4], px[i*4+3]})
				}
				name := "idle"
				if active {
					name = "active"
				}
				f, err := os.Create(filepath.Join(dir, name+"-"+strconv.Itoa(size)+".png"))
				if err != nil {
					t.Fatal(err)
				}
				png.Encode(f, img)
				f.Close()
			}
		}
	}
}
