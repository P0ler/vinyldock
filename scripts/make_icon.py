"""Draw the vinyldock icon (a record) and save it as src-tauri/icons/icon.ico."""

import math
import struct
import zlib
from pathlib import Path

# 256 comes first: Tauri takes the first entry for the window and tray icon.
SIZES = (256, 128, 64, 48, 32, 24, 16)


def pixel(x, y, size):
    # The record is designed at 256 px; r is the radius on that scale.
    scale = size / 256
    r = math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / scale
    alpha = max(0.0, min(1.0, (124 - r) * scale + 0.5))
    if r < 8:
        color = (18, 16, 24)
    elif r < 44:
        color = (255, 122, 89)
    else:
        groove = 14 if int(r) % 12 < 3 else 0
        color = (28 + groove, 24 + groove, 38 + groove)
    return bytes((*color, round(alpha * 255)))


def chunk(tag, data):
    crc = zlib.crc32(tag + data)
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def png(size):
    rows = b"".join(
        b"\0" + b"".join(pixel(x, y, size) for x in range(size)) for y in range(size)
    )
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


def main():
    images = [(size, png(size)) for size in SIZES]
    # ICO header, one directory entry per PNG, then the PNGs. A width of 0 means 256.
    ico = struct.pack("<HHH", 0, 1, len(images))
    offset = len(ico) + 16 * len(images)
    for size, data in images:
        ico += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    out = Path(__file__).resolve().parent.parent / "src-tauri" / "icons" / "icon.ico"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(ico + b"".join(data for _, data in images))
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
