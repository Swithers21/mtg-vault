"""A made-up Magic card for the camera tests, laid out like a real one since 2014: the frame, and under it, in the black
border's bottom left corner, the collector number and rarity over the set's code and language and the artist."""
from PIL import Image, ImageDraw, ImageFont
import random
def card(num_line, set_line, seed=1, W=630, H=880):
    random.seed(seed)
    im = Image.new("RGB", (W, H), (12, 12, 12)); g = ImageDraw.Draw(im)
    g.rounded_rectangle([26, 26, W - 27, int(.912*H)], radius=14, fill=(186, 170, 150))
    g.rectangle([44, 44, W - 45, 96], fill=(225, 214, 196))
    serif = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 30)
    g.text((58, 52), "Live or Die", font=serif, fill=(17, 17, 17))
    ax0, ay0, ax1, ay1 = 48, 104, W - 49, int(.56 * H)
    g.rectangle([ax0, ay0, ax1, ay1], fill=(60, 90, 160))
    for _ in range(50):
        x, y, r = random.randint(ax0, ax1), random.randint(ay0, ay1), random.randint(5, 40)
        g.ellipse([x - r, y - r, x + r, y + r], fill=(random.randint(0, 255), random.randint(0, 255), random.randint(0, 255)))
    g.rectangle([44, int(.565*H), W-45, int(.61*H)], fill=(225, 214, 196))
    g.text((58, int(.57*H)), "Instant", font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 24), fill=(17,17,17))
    g.rectangle([48, int(.62*H), W-49, int(.895*H)], fill=(236, 228, 210))
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", 17)
    for y in range(int(.635*H), int(.88*H), 22):
        g.text((62, y), "Choose one: return target creature card from your", font=small, fill=(34, 34, 34))
    tiny = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 14)
    g.text((int(.06*W), int(.93*H)), num_line, font=tiny, fill=(240, 240, 240))
    g.text((int(.06*W), int(.953*H)), set_line, font=tiny, fill=(240, 240, 240))
    g.text((int(.62*W), int(.948*H)), "TM & (c) 2024 Wizards of the Coast", font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 10), fill=(220,220,220))
    return im
def held(c, turn=3):
    """The card as the camera's outline frames it: a little room round it, and held a few degrees crooked."""
    out = Image.new("RGB", (int(c.width * 1.06), int(c.height * 1.06)), (40, 40, 40))
    t = c.convert("RGBA").rotate(turn, resample=Image.BICUBIC, expand=False)
    out.paste(t, ((out.width - c.width) // 2, (out.height - c.height) // 2), t)
    return out
