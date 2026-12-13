// mkassets writes the files made from the logo package:
//
//	../src/assets/logo.svg      the web app's logo and favicon
//	rsrc_windows_amd64.syso     spm-helper.exe's icon (Windows resource, linked in by go build)
//
// Run it from helper/ after changing the logo:  go run ./cmd/mkassets
// With -check it only reports whether the files are up to date (for CI).
package main

import (
	"bytes"
	"encoding/binary"
	"flag"
	"fmt"
	"image"
	"image/png"
	"os"

	"github.com/jforsten/srm-editor/helper/logo"
)

func main() {
	svgPath := flag.String("svg", "../src/assets/logo.svg", "web logo to write")
	sysoPath := flag.String("syso", "rsrc_windows_amd64.syso", "Windows icon resource to write")
	check := flag.Bool("check", false, "only check that the files are up to date")
	flag.Parse()

	files := []struct {
		path string
		data []byte
	}{
		{*svgPath, []byte(logo.SVG(logo.Orange))},
		{*sysoPath, iconResource([]int{16, 20, 24, 32, 40, 48, 64, 256}, logo.Orange)},
	}
	stale := false
	for _, f := range files {
		old, _ := os.ReadFile(f.path)
		if bytes.Equal(old, f.data) {
			continue
		}
		if *check {
			fmt.Fprintf(os.Stderr, "%s is out of date: run go run ./cmd/mkassets\n", f.path)
			stale = true
			continue
		}
		if err := os.WriteFile(f.path, f.data, 0o644); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println("wrote", f.path)
	}
	if stale {
		os.Exit(1)
	}
}

// iconImage is one RT_ICON resource: a 32-bit DIB (BITMAPINFOHEADER, height
// doubled, bottom-up BGRA, then an empty AND mask), or PNG for 256 px.
func iconImage(size int, bg [3]uint8) []byte {
	px := logo.Pixels(size, bg)
	var b bytes.Buffer
	if size >= 256 {
		img := &image.NRGBA{Pix: px, Stride: size * 4, Rect: image.Rect(0, 0, size, size)}
		png.Encode(&b, img)
		return b.Bytes()
	}
	maskRow := (size + 31) / 32 * 4
	w := func(v any) { binary.Write(&b, binary.LittleEndian, v) }
	w(uint32(40))
	w(int32(size))
	w(int32(size * 2))
	w(uint16(1))
	w(uint16(32))
	w(uint32(0))
	w(uint32(size*size*4 + maskRow*size))
	w([4]uint32{})
	for y := size - 1; y >= 0; y-- {
		for x := 0; x < size; x++ {
			o := (y*size + x) * 4
			b.Write([]byte{px[o+2], px[o+1], px[o], px[o+3]})
		}
	}
	b.Write(make([]byte, maskRow*size))
	return b.Bytes()
}

// iconResource builds a COFF object with one .rsrc section holding the icon
// images (RT_ICON 1..n) and their group (RT_GROUP_ICON 1), the same layout
// windres or rsrc produce. Go's linker merges it into the exe.
func iconResource(sizes []int, bg [3]uint8) []byte {
	const (
		rtIcon      = 3
		rtGroupIcon = 14
		lang        = 0x0409
	)
	type res struct {
		typ, id uint32
		data    []byte
	}
	var group bytes.Buffer
	binary.Write(&group, binary.LittleEndian, [3]uint16{0, 1, uint16(len(sizes))})
	var list []res
	for i, s := range sizes {
		img := iconImage(s, bg)
		dim := uint8(s)
		if s >= 256 {
			dim = 0
		}
		group.Write([]byte{dim, dim, 0, 0})
		binary.Write(&group, binary.LittleEndian, struct {
			Planes, Bits uint16
			Bytes        uint32
			ID           uint16
		}{1, 32, uint32(len(img)), uint16(i + 1)})
		list = append(list, res{rtIcon, uint32(i + 1), img})
	}
	list = append(list, res{rtGroupIcon, 1, group.Bytes()})

	// Layout: root dir, one dir per type, one language dir per resource,
	// data entries, then the data itself (8-byte aligned).
	types := []uint32{rtIcon, rtGroupIcon}
	byType := map[uint32][]int{}
	for i, r := range list {
		byType[r.typ] = append(byType[r.typ], i)
	}
	dirSize := func(n int) int { return 16 + 8*n }
	off := dirSize(len(types))
	typeDir := map[uint32]int{}
	for _, t := range types {
		typeDir[t] = off
		off += dirSize(len(byType[t]))
	}
	langDir := make([]int, len(list))
	for i := range list {
		langDir[i] = off
		off += dirSize(1)
	}
	entry := make([]int, len(list))
	for i := range list {
		entry[i] = off
		off += 16
	}
	dataAt := make([]int, len(list))
	for i, r := range list {
		off = (off + 7) &^ 7
		dataAt[i] = off
		off += len(r.data)
	}
	sec := make([]byte, (off+7)&^7)
	put32 := func(at int, v uint32) { binary.LittleEndian.PutUint32(sec[at:], v) }
	put16 := func(at int, v uint16) { binary.LittleEndian.PutUint16(sec[at:], v) }
	dir := func(at, n int) int { put16(at+14, uint16(n)); return at + 16 } // n ID entries
	const subdir = 0x80000000

	e := dir(0, len(types))
	for _, t := range types {
		put32(e, t)
		put32(e+4, subdir|uint32(typeDir[t]))
		e += 8
		te := dir(typeDir[t], len(byType[t]))
		for _, i := range byType[t] {
			put32(te, list[i].id)
			put32(te+4, subdir|uint32(langDir[i]))
			te += 8
			le := dir(langDir[i], 1)
			put32(le, lang)
			put32(le+4, uint32(entry[i]))
		}
	}
	var relocs []uint32 // section offsets of the data RVAs to relocate
	for i, r := range list {
		put32(entry[i], uint32(dataAt[i])) // RVA within the section; relocated by the linker
		put32(entry[i]+4, uint32(len(r.data)))
		copy(sec[dataAt[i]:], r.data)
		relocs = append(relocs, uint32(entry[i]))
	}

	// COFF: file header, section header, raw data, relocations, symbol table
	// (one static symbol for the section), empty string table.
	const hdr = 20 + 40
	relocAt := hdr + len(sec)
	symAt := relocAt + 10*len(relocs)
	var b bytes.Buffer
	w := func(v any) { binary.Write(&b, binary.LittleEndian, v) }
	w(uint16(0x8664)) // AMD64
	w(uint16(1))      // sections
	w(uint32(0))      // timestamp (0: reproducible)
	w(uint32(symAt))
	w(uint32(1)) // symbols
	w(uint16(0)) // optional header size
	w(uint16(0)) // characteristics
	b.WriteString(".rsrc\x00\x00\x00")
	w(uint32(0)) // virtual size
	w(uint32(0)) // virtual address
	w(uint32(len(sec)))
	w(uint32(hdr))
	w(uint32(relocAt))
	w(uint32(0)) // line numbers
	w(uint16(len(relocs)))
	w(uint16(0))
	w(uint32(0x40000040)) // initialized data, readable
	b.Write(sec)
	for _, r := range relocs {
		w(r)
		w(uint32(0))      // symbol 0 (.rsrc)
		w(uint16(0x0003)) // IMAGE_REL_AMD64_ADDR32NB
	}
	b.WriteString(".rsrc\x00\x00\x00")
	w(uint32(0))   // value
	w(int16(1))    // section number
	w(uint16(0))   // type
	b.WriteByte(3) // IMAGE_SYM_CLASS_STATIC
	b.WriteByte(0) // aux symbols
	w(uint32(4))   // string table size
	return b.Bytes()
}
