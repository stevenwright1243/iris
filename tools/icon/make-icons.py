"""Makes Iris's app icons, for the PC app and the phone app, from one picture.

Run it from the repo root after changing source.jpg or a crop below:
    python tools/icon/make-icons.py
It overwrites the icon files it lists at the end; commit them with the change.
Needs Pillow (pip install pillow).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Image.open(Path(__file__).with_name("source.jpg")).convert("RGB")

# The middle of the eye's iris in source.jpg, in its pixels (it's 2000 square).
CENTRE = (1000, 1040)

# How much of the picture each icon shows: the side of a square around CENTRE.
PC_SIDE = 1200  # the PC app's icon: the whole eye
SMALL_SIDE = 760  # tiny icons (the tray, 16 to 32 pixels): mostly the iris
# The phone's adaptive icon layer is 108dp, of which the launcher shows only
# a circle of about 66dp in the middle, so this square is wider than it looks.
PHONE_LAYER_SIDE = 1640
PHONE_LEGACY_SIDE = 1100  # old launchers (before Android 8): the icon as is

# The background behind the phone's icon layer: the skin colour at its edge.
PHONE_BACKGROUND = "#F2DCCB"


def crop(side: int) -> Image.Image:
    x, y = CENTRE
    half = side // 2
    return SOURCE.crop((x - half, y - half, x + half, y + half))


def rounded(image: Image.Image, corner: float) -> Image.Image:
    """The image with its corners rounded off (corner: a share of its side)."""
    big = image.size[0] * 4  # drawn 4 times larger, then shrunk: smooth edges
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, big - 1, big - 1), radius=round(big * corner), fill=255
    )
    out = image.convert("RGBA")
    out.putalpha(mask.resize(image.size, Image.Resampling.LANCZOS))
    return out


def circle(image: Image.Image) -> Image.Image:
    big = image.size[0] * 4
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
    out = image.convert("RGBA")
    out.putalpha(mask.resize(image.size, Image.Resampling.LANCZOS))
    return out


def sized(image: Image.Image, side: int) -> Image.Image:
    return image.resize((side, side), Image.Resampling.LANCZOS)


written: list[Path] = []


def save(image: Image.Image, relative: str, **options) -> None:
    path = ROOT / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, **options)
    written.append(path)


# --- The PC app (pc/assets) ---
pc_big = rounded(sized(crop(PC_SIDE), 256), 0.18)
pc_small = rounded(sized(crop(SMALL_SIDE), 256), 0.18)
# The .ico (the .exe, the installer, the taskbar) holds every size Windows
# asks for: the wide crop from 48 pixels up, the tight one below.
ico_sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
ico_images = [sized(pc_small if s < 48 else pc_big, s) for s in ico_sizes]
save(
    ico_images[-1],
    "pc/assets/icon.ico",
    format="ICO",
    sizes=[(s, s) for s in ico_sizes],
    append_images=ico_images[:-1],
)
save(pc_big, "pc/assets/icon.png")  # the window's icon
# The tray: the tight crop as a circle, in colour while Iris can be reached
# and in grey while it can't.
tray = circle(sized(crop(SMALL_SIDE), 32))
save(tray, "pc/assets/tray-live.png")
grey = ImageOps.grayscale(tray.convert("RGB")).convert("RGBA")
grey.putalpha(tray.getchannel("A"))
save(grey, "pc/assets/tray-waiting.png")

# --- The phone app (phone/app/src/main/res) ---
RES = "phone/app/src/main/res"
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
layer = crop(PHONE_LAYER_SIDE)
legacy = crop(PHONE_LEGACY_SIDE)
for name, scale in DENSITIES.items():
    folder = f"{RES}/mipmap-{name}"
    save(
        sized(layer, round(108 * scale)),
        f"{folder}/ic_launcher_foreground.webp",
        lossless=True,
    )
    legacy_side = round(48 * scale)
    save(
        rounded(sized(legacy, legacy_side), 0.18),
        f"{folder}/ic_launcher.webp",
        lossless=True,
    )
    save(circle(sized(legacy, legacy_side)), f"{folder}/ic_launcher_round.webp", lossless=True)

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
