"""Draws the installer's pictures from the plugin's logo: side.png (first and last page), back.png (behind the other pages), small.png (top right).
Run after the logo changes: python installer/art/make_art.py"""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
LOGO = Image.open(os.path.join(HERE, '..', '..', 'assets', 'steam-nativefier-256.png')).convert('RGBA')
INK, NAVY, BLUE, PINK, CYAN = (18, 20, 25), (27, 40, 56), (102, 192, 244), (255, 64, 129), (0, 229, 255)


def ramp(w, h, a, b):
    m = Image.linear_gradient('L').resize((w, h))
    return Image.composite(Image.new('RGB', (w, h), b), Image.new('RGB', (w, h), a), m)


def glow(im, x, y, r, col, k):
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).ellipse((x - r, y - r, x + r, y + r), fill=k)
    im.paste(Image.new('RGB', im.size, col), (0, 0), m.filter(ImageFilter.GaussianBlur(r * .55)))


def stripes(im, y, h, k):
    """The two bands of the logo's tape."""
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rectangle((0, y, im.width, y + h), fill=k)
    im.paste(Image.new('RGB', im.size, PINK), (0, 0), m)
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rectangle((0, y + h + h // 4, im.width, y + h * 2 + h // 4), fill=k)
    im.paste(Image.new('RGB', im.size, CYAN), (0, 0), m)


def side():
    w, h = 656, 1256  # 164 x 314 at 400 %
    im = ramp(w, h, NAVY, INK)
    glow(im, w // 2, 430, 300, BLUE, 105)
    stripes(im, h - 150, 26, 235)
    size = 372
    logo = LOGO.resize((size, size), Image.LANCZOS)
    dark = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    dark.paste((0, 0, 0, 170), ((w - size) // 2, 262), logo.getchannel('A'))
    im.paste(Image.alpha_composite(im.convert('RGBA'), dark.filter(ImageFilter.GaussianBlur(26))).convert('RGB'))
    im.paste(logo, ((w - size) // 2, 244), logo)
    im.save(os.path.join(HERE, 'side.png'), optimize=True)


def back():
    im = ramp(1200, 800, (24, 29, 37), INK)
    glow(im, 1120, 40, 380, BLUE, 34)
    im.save(os.path.join(HERE, 'back.png'), optimize=True)


side()
back()
small = Image.new('RGBA', (232, 232), (0, 0, 0, 0))
small.paste(LOGO.resize((176, 176), Image.LANCZOS), (28, 34))
small.save(os.path.join(HERE, 'small.png'), optimize=True)
print({f: os.path.getsize(os.path.join(HERE, f)) // 1024 for f in os.listdir(HERE) if f.endswith('.png')}, 'KB')
