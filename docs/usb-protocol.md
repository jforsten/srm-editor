# Spektrum USB programmer protocol (AR637T-family receivers)

Worked out on 2026-12-13 against a real AR637T+ and the SPMA3065 cable, by
logging the D2XX calls Spektrum Programmer makes (`tools/d2xxlog`) and by
reading the frame-builder call sites in `SpmProgrammer.exe` (32-bit,
`buildFskFrame` at 0x42A550, the checksum seed found by pefman's
REA-Spektrum-PC-Programmer). Everything below was confirmed by talking to
the receiver with this project's own code, except where marked *unknown*.

## Cable

| Item | Value |
|---|---|
| USB ID | FTDI 0403:7C48, "USB Interface AS3X Programmer" (FT-X chip) |
| Windows driver | FTDI D2XX only (`ftdibus.sys`); no COM port, `ftdiport.inf` does not list 7C48 |
| Line | 115200 baud, 8N1, no flow control, latency timer 8 ms |
| Wiring | single-wire half duplex: every byte sent comes back as an echo first |
| Receiver power | CBUS3, active low, through `FT_SetBitMode(mask, 0x20)` (CBUS bit-bang) |

Power:

- `FT_SetBitMode(0x88, 0x20)`: CBUS3 output high, receiver **off**. The app sends this right after opening the cable.
- `FT_SetBitMode(0x80, 0x20)`: CBUS3 output low, receiver **on**.

On the wire this is FTDI vendor request `0x0B` (SET_BITMODE) with `wValue = mode << 8 | mask`.
The app shows an "Unplug Battery" warning before powering, and so does this editor:
the cable powers the receiver, so no flight battery may be connected.

Open sequence used by the app: `FT_OpenEx(serial)`, `FT_SetBaudRate(115200)`,
`FT_SetDataCharacteristics(8, 1 stop, no parity)`, `FT_SetFlowControl(none)`,
`FT_SetBitMode(0x88, 0x20)`, `FT_SetEventNotification(RXCHAR)`, `FT_SetLatencyTimer(8)`.

## Frames

Both directions use fixed 64-byte frames:

```
[cmd] [len] [payload: len bytes] [sum lo] [sum hi] [zero padding to 64]
sum = (0x170 + every byte from cmd to the end of the payload) & 0xFFFF
```

A reply has the request's `cmd | 0x80`, except identify (`0x01`), which is answered with `0x89`.
The longest payload is 60 bytes.

## Session

1. Power on. About 85 ms later the receiver sends an unsolicited `0x05` frame (boot announcement).
   The host answers with `0x88` (no payload) straight away.
2. About 200 ms later the host starts with identify.
3. While connected, the host sends a keep-alive `0x0A` every 2–3 s.

## Commands

| Request | Payload | Reply | Reply payload |
|---|---|---|---|
| `0x01` identify | none | `0x89` | 11 bytes, e.g. `56 56 6a 87 83 03 04 05 03 08 00`. Byte 4 is the deviceProductCode (0x83 = AR637T). The rest is *unknown* (firmware version?). |
| `0x0B` serial | 32 zero bytes | `0x8B` | 2 bytes (`00 00`) + 30-character receiver ID, e.g. `SS4kT2mQ8vXbR1nLp7cWzE3yHf+/Ad`. This is the `serialNumber` of an `.srm` file. |
| `0x1C` section table | `[0x00, start]` | `0x9C` | `[count]`, then count × `[0x4D, index, size u16]`, then 1 byte (*unknown*, changes between calls). Repeat with `start += count` until count is 0. |
| `0x30` section CRCs | `[0x00, index, index, …]` | `0xB0` | one u32 per index, see below |
| `0x19` read | `[id, 0x00, offset u16, length u16]` | `0x99` | `[offset u16]` + data |
| `0x18` write | `[id, 0x00, offset u16, data…]` (≤ 56 data bytes) | `0x98` | none |
| `0x07` save | none | `0x87` | none; takes about 100 ms. Writes the written sections to flash. |
| `0x0A` keep-alive | none | `0x8A` | none |

All multi-byte values are little-endian. The section id in reads and writes
is `(index + 1) * 2`, so sections 0…12 are ids 0x02…0x1A (from the serializer
at 0x428770: `((index + 1) & 0x1F) * 2`).

An AR637T+ reports 13 sections with sizes 32, 1000, 16, 2468, 212, 340, 352,
32, 28, 4, 8, 8, 32. These are exactly the 13 `rawSectionData` blocks of a
parameter-version-0x05 `.srm` (servoFailSafeMode … portMapping). Reading
the whole receiver takes about 2.3 s.

### Section CRC

The CRC the receiver reports for a section (and that SpmProgrammer.exe
computes at 0x438230 to decide what to write) is CRC-32 with polynomial
0x04C11DB7 and initial value **0x01700170**, with no reflection and no final
xor. The section is fed as little-endian 32-bit words, each word from its
most significant byte, as an STM32 hardware CRC unit does. All section
sizes are multiples of 4. Checked on all 13 sections of a real AR637T+
(`sectionCrc()` in `src/lib/spm/protocol.js`).

### Writing

When writing, Spektrum Programmer sends each section in 56-byte chunks from
the end of the section towards its start. It then sends save. This project
does the same. It then reads the sections back and checks the receiver's
CRCs against the written bytes.

Other command bytes the app can send, never seen in a read/write session and
*unknown*: `0x03 0x0C 0x0E 0x10 0x11 0x12 0x1E 0x21 0x42`. `0x21` is sent once
when connecting without receiver power. Bootloader/firmware update uses a
different frame format (`48 48 …`, 524 bytes) and is not implemented here.

## What Spektrum Programmer does on connect

1. Identify, serial, section table, section CRCs.
2. If the receiver's serial belongs to a model in its library, it writes
   that model to the receiver: all sections, then save. The model library
   is the master copy; the app has no "read from receiver" button.
3. Keep-alives until disconnected.
