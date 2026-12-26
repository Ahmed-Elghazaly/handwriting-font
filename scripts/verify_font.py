#!/usr/bin/env python3
"""Independent verification of a font exported by Scrawl.

Runs three checks that do not share any code with the app:

1. OTS (OpenType Sanitizer) -- the exact validator Chrome and Firefox run
   before they will load a web font. If OTS rejects a font, browsers will too.
2. fontTools -- parses every table, checks the character map, glyph count,
   metrics and naming, and decompiles every CFF charstring.
3. FreeType (via Pillow) -- rasterises a specimen line to a PNG so a human can
   eyeball the result.

Usage: python scripts/verify_font.py path/to/font.otf [--png specimen.png] [--text "..."]
Exit code is non-zero if any check fails.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path


def check_ots(path: Path) -> None:
    import ots  # opentype-sanitizer

    result = ots.sanitize(str(path), "/dev/null", capture_output=True)
    if result.returncode != 0:
        raise SystemExit(f"OTS rejected the font:\n{result.stderr.decode()}")
    print("  OTS sanitizer: passed")


def check_fonttools(path: Path) -> list[str]:
    from fontTools.ttLib import TTFont

    font = TTFont(str(path))
    tables = sorted(font.keys())
    required = {"cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "CFF "}
    missing = required - set(tables)
    if missing:
        raise SystemExit(f"Missing tables: {sorted(missing)}")

    glyph_order = font.getGlyphOrder()
    if glyph_order[0] != ".notdef":
        raise SystemExit("First glyph must be .notdef")

    cmap = font.getBestCmap()
    cff = font["CFF "].cff
    charstrings = cff[cff.fontNames[0]].CharStrings
    for name in glyph_order:
        charstrings[name].decompile()  # raises on malformed charstrings

    name_table = font["name"]
    family = name_table.getDebugName(1)
    full = name_table.getDebugName(4)
    ps = name_table.getDebugName(6)
    head, hhea, os2 = font["head"], font["hhea"], font["OS/2"]

    print(f"  fontTools: {len(tables)} tables, {len(glyph_order)} glyphs, {len(cmap)} mapped code points")
    print(f"  names: family={family!r} full={full!r} postscript={ps!r}")
    print(f"  metrics: unitsPerEm={head.unitsPerEm} ascender={hhea.ascent} descender={hhea.descent} "
          f"winAscent={os2.usWinAscent} winDescent={os2.usWinDescent} fsType={os2.fsType}")
    if os2.fsType != 0:
        raise SystemExit("fsType should be 0 (installable embedding) for a personal font")
    return sorted(chr(cp) for cp in cmap if 0x20 < cp < 0x7f)


def render(path: Path, png: Path, text: str) -> None:
    from PIL import Image, ImageDraw, ImageFont

    size = 96
    font = ImageFont.truetype(str(path), size)
    lines = text.split("\\n")
    width = max(int(font.getlength(line)) for line in lines) + 80
    height = int(size * 1.4) * len(lines) + 60
    image = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(image)
    for i, line in enumerate(lines):
        draw.text((40, 30 + i * int(size * 1.4)), line, font=font, fill=0)
    image.save(png)
    print(f"  FreeType render: wrote {png} ({width}x{height})")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("font", type=Path)
    parser.add_argument("--png", type=Path)
    parser.add_argument("--text", default="The quick brown fox\\njumps over the lazy dog.\\n0123456789 !?&@")
    args = parser.parse_args()

    print(f"Verifying {args.font}")
    check_ots(args.font)
    mapped = check_fonttools(args.font)
    print(f"  mapped ASCII: {''.join(mapped)}")
    if args.png:
        render(args.font, args.png, args.text)
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
