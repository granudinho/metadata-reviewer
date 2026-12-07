# Draws the Metadata Reviewer icon and the Microsoft Store tile assets.
# Usage: python3 scripts/make-icons.py   (needs Pillow)
from PIL import Image, ImageDraw
import os
BLUE = (36, 80, 138, 255); WHITE = (255, 255, 255, 255); INK = (27, 29, 34, 255); LINE = (36, 80, 138, 255)
S = 1024
def mark(size, tile=True):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if tile: d.rounded_rectangle([0, 0, S - 1, S - 1], radius=200, fill=BLUE)
    # document
    d.rounded_rectangle([230, 170, 690, 830], radius=56, fill=WHITE)
    for i, w in enumerate([330, 290, 330, 230]):
        y = 300 + i * 105
        d.rounded_rectangle([300, y, 300 + w, y + 34], radius=17, fill=LINE if i % 2 == 0 else (124, 154, 196, 255))
    # magnifier
    cx, cy, r = 690, 680, 165
    d.ellipse([cx - r - 34, cy - r - 34, cx + r + 34, cy + r + 34], fill=BLUE if tile else (0, 0, 0, 0))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=WHITE, outline=INK, width=52)
    d.line([cx + 112, cy + 112, cx + 245, cy + 245], fill=INK, width=78)
    d.ellipse([cx + 245 - 39, cy + 245 - 39, cx + 245 + 39, cy + 245 + 39], fill=INK)
    return im.resize((size, size), Image.LANCZOS)
root = os.path.join(os.path.dirname(__file__), '..', 'build')
mark(1024).save(os.path.join(root, 'icon.png'))
mark(256).save(os.path.join(root, 'icon-256.png'))
mark(256).save(os.path.join(root, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
appx = os.path.join(root, 'appx')
def square(name, px, pad=0.12):
    im = Image.new('RGBA', (px, px), (0, 0, 0, 0)); inner = int(px * (1 - 2 * pad))
    m = mark(inner, tile=False); im.paste(m, ((px - inner) // 2, (px - inner) // 2), m); im.save(os.path.join(appx, name))
def wide(name, w, h):
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); inner = int(h * 0.76)
    m = mark(inner, tile=False); im.paste(m, ((w - inner) // 2, (h - inner) // 2), m); im.save(os.path.join(appx, name))
for scale, f in [(100, 1), (200, 2)]:
    suffix = '' if scale == 100 else '.scale-200'
    square(f'StoreLogo{suffix}.png', 50 * f, 0.06)
    square(f'Square44x44Logo{suffix}.png', 44 * f, 0.06)
    square(f'Square150x150Logo{suffix}.png', 150 * f, 0.2)
    square(f'SmallTile{suffix}.png', 71 * f, 0.15)
    square(f'LargeTile{suffix}.png', 310 * f, 0.22)
    wide(f'Wide310x150Logo{suffix}.png', 310 * f, 150 * f)
# Store listing icon (300x300) for Partner Center
mark(300).save(os.path.join(root, 'store-icon-300.png'))
print('ok')
