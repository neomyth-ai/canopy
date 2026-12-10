#!/usr/bin/env python3
"""
Generates the Canopy v2.0 macOS App Icon (1024x1024):
Dark Liquid-Glass squircle with two overlapping luminous 3D curved Canopy sails
(Top sail: Spring Lime -> Emerald -> Electric Aqua; Lower sail: Sky Cyan -> Cerulean -> Deep Royal Blue),
matching NeoMyth.ai's Canopy Spatial File Workspace design language.
"""
import math
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter


def cubic_bezier(p0, p1, p2, p3, steps=140):
    pts = []
    for i in range(steps + 1):
        t = i / float(steps)
        mt = 1.0 - t
        x = (mt**3) * p0[0] + 3 * (mt**2) * t * p1[0] + 3 * mt * (t**2) * p2[0] + (t**3) * p3[0]
        y = (mt**3) * p0[1] + 3 * (mt**2) * t * p1[1] + 3 * mt * (t**2) * p2[1] + (t**3) * p3[1]
        pts.append((x, y))
    return pts


def make_sail_polygon(top_curve, bottom_curve):
    return top_curve + list(reversed(bottom_curve))


def render_gradient_box(w, h, stops_xy):
    """Creates a smooth 2D bilinear-blended RGBA gradient image at low res and upscales smoothly."""
    gw, gh = 256, 256
    im = Image.new("RGBA", (gw, gh))
    px = im.load()
    c_tl, c_tr, c_bl, c_br = stops_xy
    for y in range(gh):
        ty = y / float(gh - 1)
        for x in range(gw):
            tx = x / float(gw - 1)
            r = int((1 - ty) * ((1 - tx) * c_tl[0] + tx * c_tr[0]) + ty * ((1 - tx) * c_bl[0] + tx * c_br[0]))
            g = int((1 - ty) * ((1 - tx) * c_tl[1] + tx * c_tr[1]) + ty * ((1 - tx) * c_bl[1] + tx * c_br[1]))
            b = int((1 - ty) * ((1 - tx) * c_tl[2] + tx * c_tr[2]) + ty * ((1 - tx) * c_bl[2] + tx * c_br[2]))
            px[x, y] = (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)), 255)
    return im.resize((w, h), Image.Resampling.BICUBIC)


def make_icon(out_path: str):
    S = 1024
    W = 2048  # 2x supersampling for razor-sharp Retina curves
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))

    pad = 188
    radius = 384

    # 1. Outer drop shadow under squircle
    shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([pad, pad + 30, W - pad, W - pad + 30], radius=radius, fill=(0, 0, 0, 185))
    shadow = shadow.filter(ImageFilter.GaussianBlur(46))
    img = Image.alpha_composite(img, shadow)

    # Squircle clip mask
    sq_mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(sq_mask).rounded_rectangle([pad, pad, W - pad, W - pad], radius=radius, fill=255)

    # 2. Deep Midnight Teal-Obsidian background (#071019 -> #0d2232 -> #070d14)
    bg = render_gradient_box(
        W, W,
        (
            (13, 34, 46),   # top-left teal-slate
            (18, 48, 60),   # top-right subtle emerald-teal rim
            (6, 12, 20),    # bottom-left deep obsidian
            (8, 20, 34),    # bottom-right midnight navy
        ),
    )

    # Ambient internal radial aurora behind the sails
    aurora = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aurora)
    ad.ellipse([540, 380, 1700, 1400], fill=(34, 211, 238, 64))
    ad.ellipse([480, 760, 1620, 1700], fill=(14, 165, 233, 58))
    ad.ellipse([700, 300, 1640, 1080], fill=(74, 222, 128, 48))
    aurora = aurora.filter(ImageFilter.GaussianBlur(150))
    bg = Image.alpha_composite(bg, aurora)

    # 3. LOWER SAIL (Electric Sky Cyan -> Cerulean -> Deep Royal Azure)
    low_top = cubic_bezier(
        (450, 1345),
        (740, 1005),
        (1185, 955),
        (1545, 1145),
    )
    low_right_tip = cubic_bezier(
        (1545, 1145),
        (1585, 1250),
        (1575, 1385),
        (1510, 1465),
    )
    low_bot = cubic_bezier(
        (450, 1345),
        (820, 1235),
        (1220, 1285),
        (1510, 1465),
    )
    lower_poly = low_top + low_right_tip[1:] + list(reversed(low_bot[:-1]))

    low_mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(low_mask).polygon(lower_poly, fill=255)
    low_mask = low_mask.filter(ImageFilter.GaussianBlur(1.2))

    # Lower sail cast shadow onto background
    low_sh = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(low_sh).polygon([(x, y + 36) for (x, y) in lower_poly], fill=(0, 4, 14, 155))
    low_sh = low_sh.filter(ImageFilter.GaussianBlur(42))
    bg = Image.alpha_composite(bg, low_sh)

    low_grad = render_gradient_box(
        W, W,
        (
            (56, 189, 248),  # bright sky cyan left
            (14, 165, 233),  # electric azure top-right
            (2, 102, 198),   # deep sapphire bottom-left
            (29, 78, 216),   # royal cobalt bottom-right
        ),
    )
    # Specular highlight along lower sail upper ridge
    low_hl = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(low_hl).line(low_top, fill=(186, 230, 253, 190), width=10)
    low_hl = low_hl.filter(ImageFilter.GaussianBlur(5))
    low_grad = Image.alpha_composite(low_grad, low_hl)

    low_layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    low_layer.paste(low_grad, (0, 0), low_mask)
    bg = Image.alpha_composite(bg, low_layer)

    # 4. UPPER CANOPY SAIL (Warm Spring Lime-Mint -> Vibrant Emerald -> Luminous Cyan-Teal)
    up_top = cubic_bezier(
        (395, 1145),
        (680, 675),
        (1135, 515),
        (1535, 535),
    )
    up_right = cubic_bezier(
        (1535, 535),
        (1615, 545),
        (1625, 895),
        (1535, 1215),
    )
    up_bot = cubic_bezier(
        (395, 1145),
        (790, 965),
        (1220, 1005),
        (1535, 1215),
    )
    upper_poly = up_top + up_right[1:] + list(reversed(up_bot[:-1]))

    up_mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(up_mask).polygon(upper_poly, fill=255)
    up_mask = up_mask.filter(ImageFilter.GaussianBlur(1.2))

    # Deep ambient occlusion shadow cast by upper sail onto lower sail!
    up_sh = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(up_sh).polygon([(x - 8, y + 48) for (x, y) in upper_poly], fill=(2, 10, 24, 185))
    up_sh = up_sh.filter(ImageFilter.GaussianBlur(48))
    bg = Image.alpha_composite(bg, up_sh)

    up_grad = render_gradient_box(
        W, W,
        (
            (163, 247, 139),  # luminous spring lime-mint top-left
            (45, 212, 191),   # vibrant teal-mint top-right
            (34, 197, 94),    # rich emerald mid-left
            (6, 182, 212),    # electric cyan-aqua bottom-right
        ),
    )
    # Add warm sunlit crest glow near upper-left curve
    crest = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(crest).ellipse([420, 470, 1260, 1060], fill=(217, 255, 176, 105))
    crest = crest.filter(ImageFilter.GaussianBlur(95))
    up_grad = Image.alpha_composite(up_grad, crest)

    # Liquid-glass rim specular highlight along upper sail arch
    up_hl = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(up_hl).line(up_top, fill=(236, 253, 245, 225), width=12)
    ImageDraw.Draw(up_hl).line(up_bot, fill=(165, 243, 252, 130), width=7)
    up_hl = up_hl.filter(ImageFilter.GaussianBlur(4))
    up_grad = Image.alpha_composite(up_grad, up_hl)

    up_layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    up_layer.paste(up_grad, (0, 0), up_mask)
    bg = Image.alpha_composite(bg, up_layer)

    # 5. Liquid Glass Squircle Inner Bevel & Rim Glow
    rim = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    rd.rounded_rectangle([pad + 4, pad + 4, W - pad - 4, W - pad - 4], radius=radius - 4, outline=(125, 235, 225, 78), width=8)
    rd.rounded_rectangle([pad + 12, pad + 12, W - pad - 12, W - pad - 12], radius=radius - 12, outline=(255, 255, 255, 26), width=4)
    bg = Image.alpha_composite(bg, rim)

    clipped = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    clipped.paste(bg, (0, 0), sq_mask)
    img = Image.alpha_composite(img, clipped)

    out = img.resize((S, S), Image.Resampling.LANCZOS)
    out.save(out_path, "PNG")
    print(f"Generated Canopy v2.0 Sail Icon -> {out_path} ({S}x{S})")


if __name__ == "__main__":
    make_icon(sys.argv[1] if len(sys.argv) > 1 else "build/icon_1024.png")
