"""Run with: python3 test/art_assets_test.py (requires Pillow)."""
import subprocess
import json
import sys
import tempfile
import unittest
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


class ArtAssets(unittest.TestCase):
    def test_release_is_reproducible(self):
        release = ROOT / 'mods/herdr-delve/art/default/v1'
        listed = json.loads((release / 'manifest.json').read_text())
        self.assertEqual(listed, sorted(p.name for p in release.iterdir() if p.suffix in {'.png', '.svg'}))
        with tempfile.TemporaryDirectory() as temp:
            subprocess.run([sys.executable, ROOT / 'tools/art.py', 'tiles', '--out', temp], check=True)
            generated = [p for p in Path(temp).iterdir() if p.suffix in {'.png', '.svg'}]
            self.assertEqual(len(generated), 14)
            for file in generated:
                self.assertEqual(file.read_bytes(), (release / file.name).read_bytes(), file.name)
            for variant in ('light', 'dark'):
                with Image.open(Path(temp) / f'stone-{variant}.png') as tile:
                    self.assertEqual(tile.size, (64, 64))
                    # At the join between tiles, an offset block continues (not an extra mortar line).
                    self.assertLess(abs(tile.getpixel((63, 20))[0] - tile.getpixel((0, 20))[0]), 8)
                    self.assertLess(tile.getpixel((16, 20))[0], tile.getpixel((17, 20))[0])
            with Image.open(Path(temp) / 'trim.png') as strip:
                self.assertEqual(strip.size, (64, 8))
                self.assertEqual(strip.crop((0, 0, 1, 8)).tobytes(), strip.crop((63, 0, 64, 8)).tobytes())

    def test_key_resize_palette_and_center(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            original = Image.new('RGB', (240, 160), '#ff00ff')
            draw = ImageDraw.Draw(original)
            for x in range(80):
                draw.line((20 + x, 16, 20 + x, 55), fill=(32, 60 + 2*x, 120))
            draw.rectangle((50, 26, 69, 45), fill='#fd04fd')  # hole inside the subject
            original.save(path / 'input.png')
            out = path / 'art/example/v2'
            subprocess.run([sys.executable, ROOT / 'tools/art.py', 'sprite', path / 'input.png',
                            'portrait', '--colors', '5', '--out', out], check=True)
            with Image.open(out / 'portrait.png') as indexed:
                sprite = indexed.convert('RGBA')
            self.assertEqual(sprite.size, (48, 48))
            self.assertEqual(sprite.getchannel('A').getbbox(), (8, 16, 40, 32))
            self.assertEqual(sprite.getpixel((24, 24))[3], 0)
            self.assertEqual(sprite.getpixel((10, 24))[3], 255)
            self.assertLessEqual(len(sprite.getcolors()), 5)
            self.assertGreater(len(sprite.getcolors()), 2)


if __name__ == '__main__':
    unittest.main()
