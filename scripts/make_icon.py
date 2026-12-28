"""Draw the vinyldock icon (a record) and save it as src-tauri/icons/icon.ico."""

import math
import struct
import zlib
from pathlib import Path

SIZE = 256


def pixel(x, y):
    r = math.hypot(x - SIZE / 2 + 0.5, y - SIZE / 2 + 0.5)
    alpha = max(0.0, min(1.0, SIZE / 2 - 4 - r))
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


def png():
    rows = b"".join(
        b"\0" + b"".join(pixel(x, y) for x in range(SIZE)) for y in range(SIZE)
    )
    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


def main():
    data = png()
    # ICO with one PNG entry; width and height 0 mean 256.
    ico = struct.pack("<HHHBBBBHHII", 0, 1, 1, 0, 0, 0, 0, 1, 32, len(data), 22)
    out = Path(__file__).resolve().parent.parent / "src-tauri" / "icons" / "icon.ico"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(ico + data)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
