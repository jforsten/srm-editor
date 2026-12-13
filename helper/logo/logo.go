// Package logo defines the SRM Editor mark: a white top-view airplane with
// two radio-signal arcs on a rounded square. It is the single source of the
// shape: the helper draws its tray and exe icons from it, and
// cmd/mkassets writes the web app's SVG (src/assets/logo.svg) from it.
//
// Coordinates are on a 64 × 64 grid, y down.
package logo

import (
	"fmt"
	"math"
	"strings"
)

// Badge colours.
var (
	Orange = [3]uint8{0xe8, 0x59, 0x0c} // the editor's accent; the app logo
	Slate  = [3]uint8{0x5f, 0x6b, 0x7a} // helper waiting
)

const (
	radius = 14.0 // badge corner radius
	arcCX  = 40.0 // signal arcs: centre, radii, stroke width (round caps)
	arcCY  = 24.0
	arcW   = 4.2
)

var arcRadii = [2]float64{10, 18}

// Plane is the airplane outline: the right half is drawn nose up on the 64
// grid, mirrored, then scaled by 0.82 and moved left/down to make room for
// the arcs.
var Plane = func() [][2]float64 {
	half := [][2]float64{
		{32, 9}, {34, 10.5}, {35, 14}, {35, 24}, {54, 28.5}, {55.5, 30.5}, {54.5, 33},
		{35, 34}, {34, 46}, {43, 49.5}, {44, 51.5}, {43, 53}, {33.5, 52.5}, {32, 55},
	}
	pts := append([][2]float64{}, half...)
	for i := len(half) - 2; i >= 1; i-- {
		pts = append(pts, [2]float64{64 - half[i][0], half[i][1]})
	}
	for i, p := range pts {
		x := 32 + (p[0]-32)*0.82 - 5
		y := 32 + (p[1]-32)*0.82 + 4
		pts[i] = [2]float64{math.Round(x*100) / 100, math.Round(y*100) / 100}
	}
	return pts
}()

func inBadge(x, y float64) bool {
	if x < 0 || y < 0 || x >= 64 || y >= 64 {
		return false
	}
	cx := math.Max(radius, math.Min(64-radius, x))
	cy := math.Max(radius, math.Min(64-radius, y))
	return math.Hypot(x-cx, y-cy) <= radius
}

func inPlane(x, y float64) bool {
	in := false
	for i, j := 0, len(Plane)-1; i < len(Plane); j, i = i, i+1 {
		a, b := Plane[i], Plane[j]
		if (a[1] > y) != (b[1] > y) && x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0] {
			in = !in
		}
	}
	return in
}

// inArcs: quarter rings from straight up to straight right of the centre.
func inArcs(x, y float64) bool {
	d := math.Hypot(x-arcCX, y-arcCY)
	for _, r := range arcRadii {
		if x >= arcCX && y <= arcCY && math.Abs(d-r) <= arcW/2 {
			return true
		}
		if math.Hypot(x-arcCX, y-(arcCY-r)) <= arcW/2 || math.Hypot(x-(arcCX+r), y-arcCY) <= arcW/2 {
			return true
		}
	}
	return false
}

// Pixels draws the mark at size × size as top-down, non-premultiplied RGBA,
// anti-aliased by 4 × 4 supersampling.
func Pixels(size int, bg [3]uint8) []byte {
	const ss = 4
	px := make([]byte, size*size*4)
	k := 64 / float64(size)
	for j := 0; j < size; j++ {
		for i := 0; i < size; i++ {
			var cov, white float64
			for sj := 0; sj < ss; sj++ {
				for si := 0; si < ss; si++ {
					x := (float64(i) + (float64(si)+0.5)/ss) * k
					y := (float64(j) + (float64(sj)+0.5)/ss) * k
					if inBadge(x, y) {
						cov++
						if inPlane(x, y) || inArcs(x, y) {
							white++
						}
					}
				}
			}
			if cov == 0 {
				continue
			}
			o := (j*size + i) * 4
			w := white / cov
			for c := 0; c < 3; c++ {
				px[o+c] = uint8(math.Round(float64(bg[c])*(1-w) + 255*w))
			}
			px[o+3] = uint8(math.Round(255 * cov / (ss * ss)))
		}
	}
	return px
}

// SVG returns the mark as an SVG document with the given badge colour.
func SVG(bg [3]uint8) string {
	var p strings.Builder
	for i, pt := range Plane {
		if i == 0 {
			p.WriteString("M")
		} else {
			p.WriteString("L")
		}
		fmt.Fprintf(&p, "%g %g", pt[0], pt[1])
	}
	p.WriteString("Z")
	var arcs strings.Builder
	for _, r := range arcRadii {
		fmt.Fprintf(&arcs, "M%g %gA%g %g 0 0 1 %g %g", arcCX, arcCY-r, r, r, arcCX+r, arcCY)
	}
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`+
		`<rect width="64" height="64" rx="%g" fill="#%02x%02x%02x"/>`+
		`<path fill="#fff" d="%s"/>`+
		`<path fill="none" stroke="#fff" stroke-width="%g" stroke-linecap="round" d="%s"/>`+
		"</svg>\n", radius, bg[0], bg[1], bg[2], p.String(), arcW, arcs.String())
}
