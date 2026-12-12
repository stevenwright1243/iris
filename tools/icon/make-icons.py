"""Makes Iris's app icons, for the PC app and the phone app, from one picture.

Run it from the repo root after changing source.png or a setting below:
    python tools/icon/make-icons.py
It overwrites the icon files it lists at the end; commit them with the change.
Needs Pillow (pip install pillow).

source.png is a disc (orange, with red rings) on a see-through background.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[2]

# The background behind the disc on the phone (the PC icons have none).
PHONE_BACKGROUND = "#1B1B1F"
# The disc's width as a share of the phone's 108dp icon layer. Launchers show
# a 72dp middle of it, and keep within 66dp for any shape they cut it to.
PHONE_DISC = 66 / 108
# The disc's width on old launchers' icons (before Android 8), as a share.
LEGACY_DISC = 0.86
# Room around the disc on the PC icons, as a share of the side.
PC_MARGIN = 0.03


def load_disc() -> Image.Image:
    """source.png's disc alone, on a square of its own size.

    The picture has a few stray specks around it; only the disc, the shape
    in the middle, is kept.
    """
    image = Image.open(Path(__file__).with_name("source.png")).convert("RGBA")
    solid = image.getchannel("A").point(lambda a: 255 if a > 128 else 0)
    middle = (image.width // 2, image.height // 2)
    # Fill the disc from its middle with grey: what turns grey is the disc.
    ImageDraw.floodfill(solid, middle, 128)
    disc = solid.point(lambda v: 255 if v == 128 else 0)
    # A little wider, to keep its soft edge.
    disc = disc.filter(ImageFilter.MaxFilter(7))
    alpha = Image.composite(image.getchannel("A"), Image.new("L", image.size), disc)
    image.putalpha(alpha)
    image = image.crop(alpha.getbbox())
    side = max(image.size)
    square = Image.new("RGBA", (side, side))
    square.alpha_composite(image, ((side - image.width) // 2, (side - image.height) // 2))
    return square


DISC = load_disc()


def rings(image: Image.Image) -> Image.Image:
    """The red rings alone, in white: the phone's themed-icon layer."""
    # The rings are red, with almost no green; the orange between has plenty.
    is_red = image.getchannel("G").point(lambda g: 255 if g < 90 else 0)
    out = Image.new("RGBA", image.size, (255, 255, 255, 0))
    out.putalpha(Image.composite(image.getchannel("A"), Image.new("L", image.size), is_red))
    return out


def on_canvas(image: Image.Image, side: int, share: float, background=None) -> Image.Image:
    """The image, `share` of `side` wide, in the middle of a side-square canvas."""
    inner = round(side * share)
    small = image.resize((inner, inner), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (side, side), background or (0, 0, 0, 0))
    offset = (side - inner) // 2
    canvas.alpha_composite(small, (offset, offset))
    return canvas


def masked(image: Image.Image, shape: str) -> Image.Image:
    """The image cut to a circle or a rounded square, with smooth edges."""
    big = image.size[0] * 4
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    if shape == "circle":
        draw.ellipse((0, 0, big - 1, big - 1), fill=255)
    else:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * 0.18), fill=255)
    out = image.copy()
    out.putalpha(
        Image.composite(
            image.getchannel("A"),
            Image.new("L", image.size),
            mask.resize(image.size, Image.Resampling.LANCZOS),
        )
    )
    return out


written: list[Path] = []


def save(image: Image.Image, relative: str, **options) -> None:
    path = ROOT / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, **options)
    written.append(path)


# --- The PC app (pc/assets) ---
pc_share = 1 - 2 * PC_MARGIN
# The .ico (the .exe, the installer, the taskbar) holds every size Windows
# asks for.
ico_sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
ico_images = [on_canvas(DISC, s, pc_share) for s in ico_sizes]
save(
    ico_images[-1],
    "pc/assets/icon.ico",
    format="ICO",
    sizes=[(s, s) for s in ico_sizes],
    append_images=ico_images[:-1],
)
save(ico_images[-1], "pc/assets/icon.png")  # the window's icon
# The tray: in colour while Iris can be reached, in grey while it can't.
tray = on_canvas(DISC, 32, pc_share)
save(tray, "pc/assets/tray-live.png")
grey = ImageOps.grayscale(tray.convert("RGB")).convert("RGBA")
grey.putalpha(tray.getchannel("A"))
save(grey, "pc/assets/tray-waiting.png")

# --- The phone app (phone/app/src/main/res) ---
RES = "phone/app/src/main/res"
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
DISC_RINGS = rings(DISC)
for name, scale in DENSITIES.items():
    folder = f"{RES}/mipmap-{name}"
    layer = round(108 * scale)
    save(on_canvas(DISC, layer, PHONE_DISC), f"{folder}/ic_launcher_foreground.webp", lossless=True)
    save(
        on_canvas(DISC_RINGS, layer, PHONE_DISC),
        f"{folder}/ic_launcher_monochrome.webp",
        lossless=True,
    )
    legacy = round(48 * scale)
    for shape, file in (("square", "ic_launcher"), ("circle", "ic_launcher_round")):
        icon = on_canvas(DISC, legacy, LEGACY_DISC, PHONE_BACKGROUND)
        save(masked(icon, shape), f"{folder}/{file}.webp", lossless=True)
# The icon again, for the app's own header (Compose can't draw the adaptive
# mipmap): the square one, at the biggest size.
header = on_canvas(DISC, round(48 * 4), LEGACY_DISC, PHONE_BACKGROUND)
save(masked(header, "square"), f"{RES}/drawable-nodpi/iris_icon.webp", lossless=True)

colour_file = ROOT / RES / "values/ic_launcher_background.xml"
colour_file.write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<!-- Written by tools/icon/make-icons.py. -->\n"
    "<resources>\n"
    f'    <color name="ic_launcher_background">{PHONE_BACKGROUND}</color>\n'
    "</resources>\n",
    encoding="utf-8",
    newline="\n",
)
written.append(colour_file)

for path in written:
    print(path.relative_to(ROOT).as_posix())
