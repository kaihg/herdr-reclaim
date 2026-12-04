#!/usr/bin/env python3
"""Build original UI art and prepare generated illustrations (Python 3 + Pillow).

python3 tools/art.py tiles
python3 tools/art.py sprite magenta.png portrait-hero
python3 tools/art.py scene illustration.png scene-camp
python3 tools/art.py manifest --out mods/herdr-delve/art/default/v2  # after manual changes
Use --out DIR after a subcommand for another pack/version. Never replace a
published image in place: copy the pack to a new version and bump theme-art.js.
"""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageOps

DEFAULT = Path(__file__).resolve().parents[1] / 'mods/herdr-delve/art/default/v1'

# Hand-drawn outlines; GPUI uses their alpha as a text_color mask.
STATUS = {
    'march': 'M2 11h4l3-6 2 1-1 4 4 1v2H8l-2-1-1 1H2z M4 5l2-2',
    'rest': 'M11 2a6 6 0 1 0 3 9A7 7 0 0 1 11 2z',
    'encounter': 'M2 2l4 2 7 9 M3 13l7-9 4-2-2 4 M1.5 11l4 3 M10 14l4-3',
    'retreat': 'M7 2h6v12H7 M8 8H2l3-3 M2 8l3 3',
    'stuck': 'M2 5h12v8H2z M2 9h12 M6 5v4 M10 9v4 M5 2h6',
    'farm': 'M2 7a6 6 0 0 1 10-3l2 2 M14 2v4h-4 M14 9a6 6 0 0 1-10 3l-2-2 M2 14v-4h4',
}
CAMP = {
    'next': 'M3 17V6l7-3 7 3v11 M7 17V9l3-2 3 2v8 M2 17h5m6 0h5',
    'mods': 'M3 5h3m4 0h7 M3 10h8m4 0h2 M3 15h2m4 0h8 M6 3h4v4H6z M11 8h4v4h-4z M5 13h4v4H5z',
    'carry': 'M4 8l6-5 6 5v8l-6 2-6-2z M6 8l4 2 4-2 M10 10v5 M8 5V3h4v2',
    'talents': 'M10 17v-4 M10 13L5 9V6 M10 13l5-4V6 M10 11V5 M3 2h4v4H3z M8 1h4v4H8z M13 2h4v4h-4z M8 17h4',
    'storage': 'M2 7l3-4h10l3 4v10H2z M2 8h16 M8 8v4h4V8 M5 13v2m10-2v2',
}


def stone(light):
    """Staggered 32x16 blocks on a 64x64 torus, including the half blocks at the edges."""
    base = (218, 211, 193) if light else (65, 66, 68)
    pixels = []
    for y in range(64):
        row, v = divmod(y, 16)
        for x in range(64):
            block, u = divmod((x + row % 2 * 16) % 64, 32)
            seed = row * 5 + block * 11
            grain = (u // 3 * 7 + v // 2 * 11 + seed) % 5 - 2
            value = (-27 if v == 0 or u == 0 else 12 if v == 1 or u == 1
                     else -12 if u == 31 or v == 15 else grain + seed % 9 - 4)
            if v == 4 + seed % 6 and 4 <= u - seed % 13 < 8:
                value -= 9  # short chisel marks, clipped within each block
            pixels.append(tuple(channel + value for channel in base))
    im = Image.new('RGB', (64, 64))
    im.putdata(pixels)
    return im


def trim():
    im = Image.new('RGBA', (64, 8))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 2, 63, 5), fill='#937d58')
    d.line((0, 2, 63, 2), fill='#c6b58a')
    d.line((0, 5, 63, 5), fill='#675846')
    for x in (8, 40):
        d.polygon([(x-4, 3), (x, 0), (x+4, 3), (x, 7)], fill='#75634e')
        d.line([(x-3, 3), (x, 1), (x+3, 3)], fill='#d2be94')
        d.rectangle((x-1, 3, x, 4), fill='#ad9672')
    return im


def tiles(out):
    for variant in ('light', 'dark'):
        stone(variant == 'light').save(out / f'stone-{variant}.png')
    trim().save(out / 'trim.png')
    for prefix, size, masks in [('status', 16, STATUS), ('camp', 20, CAMP)]:
        for key, path in masks.items():
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
                   f'viewBox="0 0 {size} {size}"><path d="{path}" fill="none" stroke="black" '
                   'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>\n')
            (out / f'{prefix}-{key}.svg').write_text(svg, encoding='utf8')


def sprite(source, colors):
    rgba = source.convert('RGBA')
    # Threshold around the requested solid key so near-magenta edge noise does
    # not become a purple halo. Key before resizing; keep cutouts inside shapes.
    red = rgba.getchannel('R').point(lambda v: 255 if v >= 215 else 0)
    blue = rgba.getchannel('B').point(lambda v: 255 if v >= 215 else 0)
    green = rgba.getchannel('G').point(lambda v: 255 if v <= 45 else 0)
    key = ImageChops.darker(ImageChops.darker(red, blue), green)
    rgba.paste((0, 0, 0, 0), (0, 0), key)
    bounds = rgba.getchannel('A').getbbox()
    if not bounds:
        raise ValueError('來源圖沒有不透明的主體')
    subject = ImageOps.contain(rgba.crop(bounds), (32, 32), Image.Resampling.NEAREST)
    canvas = Image.new('RGBA', (48, 48))
    canvas.paste(subject, ((48 - subject.width) // 2, (48 - subject.height) // 2))
    # Reserve index 0 for transparent pixels; only visible colors train the palette.
    visible = [p[:3] for p in canvas.getdata() if p[3] >= 128]
    if not visible:
        raise ValueError('縮放後沒有可見的主體')
    sample = Image.new('RGB', (len(visible), 1))
    sample.putdata(visible)
    indexed = sample.quantize(colors=colors - 1)
    values = iter(indexed.getdata())
    result = Image.new('P', canvas.size)
    result.putpalette([0, 0, 0] + indexed.getpalette()[:3 * (colors - 1)])
    result.putdata([next(values) + 1 if p[3] >= 128 else 0 for p in canvas.getdata()])
    result.info['transparency'] = 0
    return result


def inventory(out):
    names = sorted(p.name for p in out.iterdir() if p.suffix in {'.svg', '.png'} and p.is_file())
    (out / 'manifest.json').write_text(json.dumps(names, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='kind', required=True)
    for kind in ('tiles', 'sprite', 'scene', 'manifest'):
        sub = commands.add_parser(kind)
        sub.add_argument('--out', type=Path, default=DEFAULT, help='target art/<pack>/v<N> directory')
        if kind in ('sprite', 'scene'):
            sub.add_argument('source', type=Path)
            sub.add_argument('role', help='asset role (filename without .png)')
            sub.add_argument('--colors', type=int, default=12 if kind == 'sprite' else 64)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    if args.kind in ('tiles', 'manifest'):
        if args.kind == 'tiles':
            tiles(args.out)
        inventory(args.out)
        return
    if not 2 <= args.colors <= 256 or not args.role or Path(args.role).name != args.role:
        parser.error('需要 2–256 色以及不含路徑的素材代號')
    with Image.open(args.source) as image:
        if args.kind == 'sprite':
            result = sprite(image, args.colors)
        else:
            result = ImageOps.fit(image.convert('RGB'), (640, 360), Image.Resampling.LANCZOS).quantize(args.colors)
        result.save(args.out / f'{args.role}.png')
    inventory(args.out)


if __name__ == '__main__':
    main()
