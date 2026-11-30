"""Regenerate the fuel LCD font and textures with FontTools and Pillow."""

from math import exp, sin
from pathlib import Path
from random import Random

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image, ImageDraw


ASSETS = Path(__file__).resolve().parents[1] / "assets"
PATTERNS = ("012345", "12", "01346", "01236", "1256", "02356", "023456", "012", "0123456", "012356")


def horizontal(y):
    return [(76, y + 44), (118, y), (412, y), (454, y + 44), (412, y + 88), (118, y + 88)]


def vertical(x, bottom, top):
    return [(x, bottom), (x + 44, bottom + 44), (x + 44, top - 44),
            (x, top), (x - 44, top - 44), (x - 44, bottom + 44)]


def generate_font():
    # Clockwise around the digit, followed by the middle segment.
    segments = (
        horizontal(732), vertical(463, 422, 764), vertical(463, 56, 398),
        horizontal(0), vertical(67, 56, 398), vertical(67, 422, 764), horizontal(366),
    )
    glyphs = {".notdef": TTGlyphPen(None).glyph()}
    metrics = {".notdef": (530, 0)}
    cmap = {}

    def add_glyph(character, name, advance, outlines):
        pen = TTGlyphPen(None)
        for outline in outlines:
            pen.moveTo(outline[0])
            for point in outline[1:]:
                pen.lineTo(point)
            pen.closePath()
        glyphs[name] = pen.glyph()
        metrics[name] = (advance, min(x for outline in outlines for x, _ in outline))
        cmap[ord(character)] = name

    for digit, pattern in enumerate(PATTERNS):
        add_glyph(str(digit), f"digit{digit}", 530, [segments[int(index)] for index in pattern])
    add_glyph(".", "period", 220, [[(64, 0), (156, 0), (156, 88), (64, 88)]])
    add_glyph("-", "hyphen", 530, [horizontal(366)])
    for character, name, advance, length in (("–", "endash", 820, 440), ("—", "emdash", 820, 620)):
        left, right = (advance - length) // 2, (advance + length) // 2
        add_glyph(character, name, advance, [[(left, 366), (right, 366), (right, 454), (left, 454)]])

    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap(cmap)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics(metrics)
    # Place the 0–820 digit bounds symmetrically around the line's optical center.
    font.setupHorizontalHeader(ascent=910, descent=-90)
    font.setupNameTable({
        "familyName": "GasUp LCD",
        "styleName": "Regular",
        "uniqueFontIdentifier": "GasUpLCD-Regular-1.1",
        "fullName": "GasUp LCD Regular",
        "psName": "GasUpLCD-Regular",
        "version": "Version 1.1",
    })
    font.setupOS2(sTypoAscender=910, sTypoDescender=-90, usWinAscent=910, usWinDescent=90)
    font.setupPost(isFixedPitch=0)
    # Keep the generated file byte-for-byte stable.
    font.font.recalcTimestamp = False
    font.font["head"].created = font.font["head"].modified = 3857932800
    output = ASSETS / "fonts" / "gasup-lcd.ttf"
    output.parent.mkdir(parents=True, exist_ok=True)
    font.save(output)


def backlight(base, worn=False):
    width, height = 288, 120
    random = Random(3310)
    pixels = []
    for row in range(height):
        for col in range(width):
            x, y = col / (width - 1), row / (height - 1)
            glow = exp(-((x - .43) / .65) ** 2 - ((y - .57) / .67) ** 2)
            edge = exp(-x * 19) + exp(-(1 - x) * 19) + exp(-y * 18) + exp(-(1 - y) * 22)
            mottling = sin(15 * x + 7 * y) + .65 * sin(29 * x - 16 * y) + .45 * sin(17 * x + 31 * y)
            shade = 26 * glow - 11 * edge + 1.8 * mottling + random.gauss(0, 1.2)
            if worn:
                # A broad dim spot with an uneven edge and a smaller stain in the top corner.
                dim_spot = exp(-((x - .55 - .04 * sin(y * 11)) / .32) ** 2 - ((y - .48) / .53) ** 2)
                corner = exp(-((x - .09) / .18) ** 2 - ((y - .09) / .28) ** 2)
                shade -= (38 + 5 * mottling) * dim_spot + 10 * corner
            pixels.append(tuple(round(channel + shade) for channel in base))
    image = Image.new("RGB", (width, height))
    image.putdata(pixels)
    return image


def cracked_glass(image):
    # Draw fine fractures at twice the texture resolution, then soften their edges.
    width, height = image.width * 2, image.height * 2
    glass = image.resize((width, height), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(glass, "RGBA")
    fractures = (
        (3, ((.941, 0), (.93, .125), (.902, .225), (.914, .342), (.89, .46),
             (.925, .608), (.941, .762), (.978, .88), (1, .969))),
        (2, ((.93, .125), (.865, .202), (.814, .186), (.774, .23), (.728, .156), (.677, .135), (.627, 0))),
        (2, ((.914, .342), (.954, .327), (.978, .373), (1, .372))),
        (1, ((.89, .46), (.846, .491), (.823, .571), (.76, .594))),
        (1, ((.941, .762), (.901, .83), (.888, .935), (.854, 1))),
        (1, ((.865, .202), (.842, .095), (.827, .073), (.804, 0))),
    )
    for stroke, path in fractures:
        points = [(round(x * width), round(y * height)) for x, y in path]
        # The lighter lip beside the dark fracture catches light through the glass.
        draw.line([(x + 2, y - 1) for x, y in points], fill=(241, 249, 175, 190), width=stroke + 1)
        draw.line(points, fill=(42, 52, 17, 156), width=stroke)
    return glass.resize(image.size, Image.Resampling.LANCZOS)


def generate_textures():
    textures = {
        "fuel-lcd-backlight.png": backlight((184, 209, 89)),
        "fuel-lcd-backlight-worn.png": backlight((181, 204, 83), worn=True),
        "fuel-lcd-backlight-cracked.png": cracked_glass(backlight((155, 178, 68))),
    }
    for name, image in textures.items():
        image.save(ASSETS / "images" / name, optimize=True)


if __name__ == "__main__":
    generate_font()
    generate_textures()
