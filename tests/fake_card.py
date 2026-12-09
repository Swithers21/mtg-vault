"""A made-up card for the camera tests, laid out like a real one: its code under the art on the right (a Pendulum's,
bottom left); and a photo of it on a table."""
from PIL import Image, ImageDraw, ImageFont
import random, sys
def card(code, kind="normal", seed=1):
    random.seed(seed)
    W, H = 590, 860
    im = Image.new("RGB", (W, H), (27, 27, 27)); g = ImageDraw.Draw(im)
    g.rectangle([18, 18, W - 19, H - 19], fill={"normal": (201, 138, 58), "spell": (31, 143, 122), "xyz": (34, 34, 34)}.get(kind, (201, 138, 58)))
    g.rectangle([40, 40, W - 41, 104], fill=(232, 214, 186))
    serif = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 38)
    g.text((52, 52), "Some Monster Name", font=serif, fill=(17, 17, 17))
    ax0, ay0, ax1, ay1 = int(.12 * W), int(.185 * H), int(.88 * W), int((.76 if kind == "pendulum" else .705) * H)
    g.rectangle([ax0, ay0, ax1, ay1], fill=(60, 90, 160))
    for _ in range(40):
        x, y, r = random.randint(ax0, ax1), random.randint(ay0, ay1), random.randint(5, 40)
        g.ellipse([x - r, y - r, x + r, y + r], fill=(random.randint(0, 255), random.randint(0, 255), random.randint(0, 255)))
    g.rectangle([ax0, ay0, ax1, ay1], outline=(20, 20, 20), width=3)
    ty0 = int((.80 if kind == "pendulum" else .765) * H)
    g.rectangle([int(.07 * W), ty0, int(.93 * W), int(.93 * H)], fill=(239, 230, 207))
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", 15)
    for y in range(ty0 + 10, int(.9 * H), 18):
        g.text((int(.09 * W), y), "If this card is Summoned: you can add 1 card from your Deck.", font=small, fill=(34, 34, 34))
    bold = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 17)
    g.text((int(.6 * W), int(.9 * H)), "ATK/2500  DEF/2000", font=bold, fill=(34, 34, 34))
    fill = (242, 242, 242) if kind == "xyz" else (17, 17, 17)
    if kind == "pendulum":
        g.text((int(.08 * W), int(.905 * H)), code, font=bold, fill=fill)
    else:
        g.text((int(.1 * W), int(.72 * H)), "1st Edition", font=bold, fill=fill)
        w = g.textlength(code, font=bold)
        g.text((int(.885 * W - w), int(.72 * H)), code, font=bold, fill=fill)
    return im
def on_table(c, W=1600, H=1200, scale=.8):
    bg = Image.new("RGB", (W, H), (150, 120, 90)); g = ImageDraw.Draw(bg)
    for y in range(0, H, 9): g.line([0, y, W, y + 20], fill=(140, 110, 82), width=3)
    s = H * scale / c.height
    cc = c.resize((int(c.width * s), int(c.height * s)), Image.LANCZOS).rotate(3, expand=True, fillcolor=(150, 120, 90))
    bg.paste(cc, ((W - cc.width) // 2, (H - cc.height) // 2))
    return bg
