"""Draw the 20 test receipts in data/eval/receipts, with their right answers (NX-1403).

    .\\.venv\\Scripts\\python.exe scripts\\evaluate\\make_receipts.py

The shops, numbers and dates are made up, so no real person's shopping is in git and the right
answers are known for certain. They look like phone photos: a slant, a table around the paper,
uneven light, blur and noise. The same --seed always draws the same receipts.
"""

import argparse
import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from hub.config import REPO_ROOT

FOLDER = REPO_ROOT / "data" / "eval" / "receipts"
FONTS = ("consola.ttf", "cour.ttf", "lucon.ttf", "arial.ttf")
WIDTH = 620

Shops = dict[str, list[tuple[str, list[tuple[str, int, int]]]]]
# The reader was tuned on these; --practice draws them.
PRACTICE: Shops = {
    "Groceries": [
        ("SRI MURUGAN STORES", [("Ponni Rice 5kg", 310, 420), ("Toor Dal 1kg", 140, 190)]),
        ("GREEN LEAF SUPERMARKET", [("Milk 1L", 54, 68), ("Atta 5kg", 230, 290)]),
        ("Anbu Vegetables", [("Onion 2kg", 50, 90), ("Tomato 1kg", 30, 70)]),
        ("DAILY BASKET MART", [("Sunflower Oil 1L", 130, 170), ("Sugar 1kg", 44, 52)]),
    ],
    "Food & drinks": [
        ("HOTEL SARAVANA VILAS", [("Masala Dosa", 70, 110), ("Filter Coffee", 25, 40)]),
        ("The Corner Cafe", [("Cappuccino", 120, 190), ("Veg Sandwich", 110, 180)]),
        ("BIRYANI JUNCTION", [("Chicken Biryani", 190, 280), ("Lime Soda", 40, 70)]),
        ("Royal Sweets & Bakery", [("Mysore Pak 250g", 120, 180), ("Egg Puff", 20, 30)]),
    ],
    "Health": [
        ("CITY CARE PHARMACY", [("Paracetamol 650", 28, 36), ("Vitamin C Tab", 60, 120)]),
        ("Asha Medicals", [("Cough Syrup", 85, 140), ("Bandage Roll", 30, 60)]),
    ],
    "Transport": [
        ("KAVERI FUEL STATION", [("Petrol 3.2 L", 320, 345)]),
        ("METRO PARKING SERVICES", [("Two wheeler 4 hrs", 40, 80)]),
    ],
    "Shopping": [
        ("TREND LINE FASHIONS", [("Cotton Shirt M", 599, 1299), ("Socks 3 pack", 149, 249)]),
        ("BOOK NOOK", [("Python Handbook", 399, 899), ("Notebook A5", 60, 120)]),
        ("Pixel Electronics", [("USB-C Cable", 199, 499), ("Mouse Wireless", 449, 899)]),
    ],
}
# The test: shops that the reader never saw while it was tuned.
SHOPS: Shops = {
    "Groceries": [
        ("NILGIRI FRESH MART", [("Basmati Rice 1kg", 95, 160), ("Curd 500g", 32, 45)]),
        ("Lakshmi Provision Store", [("Moong Dal 500g", 65, 95), ("Jaggery 1kg", 60, 85)]),
        ("VILLAGE VEGETABLE SHOP", [("Carrot 1kg", 45, 80), ("Beans 500g", 30, 60)]),
        ("SUPER SAVE BAZAAR", [("Detergent 1kg", 110, 190), ("Biscuits", 20, 40)]),
    ],
    "Food & drinks": [
        ("ANNAPURNA TIFFIN ROOM", [("Idli Set", 40, 60), ("Pongal", 55, 80)]),
        ("The Brew House", [("Latte", 150, 220), ("Brownie", 90, 140)]),
        ("PARADISE FAMILY RESTAURANT", [("Paneer Tikka", 210, 290), ("Butter Naan", 45, 60)]),
        ("Cool Cone Ice Creams", [("Mango Scoop", 70, 110), ("Sundae", 140, 210)]),
    ],
    "Health": [
        ("WELLNESS MEDICAL HALL", [("Antacid Gel", 95, 135), ("Crepe Bandage", 110, 160)]),
        ("Dr Smile Dental Clinic", [("Consultation", 300, 500)]),
    ],
    "Transport": [
        ("HIGHWAY FUELS", [("Diesel 10 L", 900, 960)]),
        ("SHREE TRAVELS", [("Bus Ticket Chennai-Madurai", 550, 850)]),
    ],
    "Shopping": [
        ("STEP UP FOOTWEAR", [("Running Shoes 9", 1499, 2999), ("Insole", 149, 249)]),
        ("HOME & HEARTH", [("Steel Bottle 1L", 349, 599), ("Bedsheet Double", 699, 1299)]),
        ("Gadget Galaxy", [("Power Bank", 999, 1799), ("Phone Case", 199, 399)]),
    ],
}
STREETS = ("12 Gandhi Road", "Shop 4, Lake View Street", "77/2 Temple Road", "No 9, 3rd Main Road")
CITIES = ("Chennai - 600042", "Bengaluru 560034", "Coimbatore 641012", "Madurai 625001")
TOTALS = ("TOTAL", "GRAND TOTAL", "Net Amount", "Amount Payable", "Bill Total", "Total Rs.")
DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%y", "%d %b %Y", "%d.%m.%Y", "%d-%b-%y", "%Y-%m-%d")


def money(value: float, rng_comma: bool) -> str:
    return f"{value:,.2f}" if rng_comma else f"{value:.2f}"


def make(
    rng: random.Random, shops: Shops, category: str
) -> tuple[list[tuple[str, str]], dict[str, object]]:
    """The lines of one receipt as (left, right), and what a reader should find in them."""
    shop, goods = rng.choice(shops[category])
    day = date(2026, 12, 20) - timedelta(days=rng.randrange(0, 200))
    comma = rng.random() < 0.5
    lines = [(shop, "center"), (rng.choice(STREETS), "center"), (rng.choice(CITIES), "center")]
    if rng.random() < 0.7:
        lines.append((f"Ph: 9{rng.randrange(10**8, 10**9)}", "center"))
    if rng.random() < 0.5:
        lines.append((f"GSTIN: 33ABCDE{rng.randrange(1000, 9999)}F1Z{rng.randrange(9)}", "center"))
    clock = f"{rng.randrange(8, 22):02d}:{rng.randrange(60):02d}"
    when = day.strftime(rng.choice(DATE_FORMATS))
    lines += [("", ""), (f"Bill No: {rng.randrange(100, 99999)}", f"Date: {when}")]
    lines += [(f"Time: {clock}", f"Cashier: {rng.choice(('Ravi', 'Meena', 'Counter 2'))}")]
    lines.append(("-", "line"))
    subtotal = 0.0
    count = 0
    for name, low, high in goods:
        quantity = 1 if category == "Transport" else rng.choice((1, 1, 2, 3))
        price = quantity * (rng.randrange(low, high) + rng.choice((0, 0, 0.5)))
        subtotal += price
        count += quantity
        lines.append((f"{name} x{quantity}", money(price, comma)))
    lines.append(("-", "line"))
    total = subtotal
    if rng.random() < 0.7:
        lines.append(("Sub Total", money(subtotal, comma)))
        if rng.random() < 0.3:
            discount = round(subtotal * 0.05, 2)
            lines.append(("Discount 5%", f"-{money(discount, comma)}"))
            total -= discount
        tax = round(total * 0.025, 2)
        lines += [("CGST 2.5%", money(tax, comma)), ("SGST 2.5%", money(tax, comma))]
        total += 2 * tax
        rounded = float(round(total))
        lines.append(("Round Off", f"{rounded - total:.2f}"))
        total = rounded
    lines.append((rng.choice(TOTALS), money(total, comma)))
    lines.append(("-", "line"))
    if rng.random() < 0.5:
        cash = float((int(total) // 500 + 1) * 500)
        lines += [("Cash", money(cash, comma)), ("Change", money(cash - total, comma))]
    else:
        lines.append(("Paid by UPI", money(total, comma)))
    if rng.random() < 0.6:
        lines.append((f"Total Items: {count}", ""))
    lines.append((rng.choice(("Thank you! Visit again", "Goods once sold not returned")), "center"))
    truth = {
        "merchant": shop,
        "amount": round(total, 2),
        "date": day.isoformat(),
        "category": category,
    }
    return lines, truth


def draw(lines: list[tuple[str, str]], rng: random.Random) -> Image.Image:
    size = rng.randrange(22, 27)
    name = rng.choice(FONTS)
    font, head = ImageFont.truetype(name, size), ImageFont.truetype(name, size + 8)
    step = int(size * 1.55)
    ink = rng.randrange(20, 90)
    paper = Image.new("L", (WIDTH, 80 + step * (len(lines) + 1)), 245)
    pen = ImageDraw.Draw(paper)
    for row, (left, right) in enumerate(lines):
        y = 40 + row * step
        used = head if row == 0 else font
        if right == "line":
            pen.line((30, y + step // 2, WIDTH - 30, y + step // 2), fill=ink, width=2)
        elif right == "center":
            pen.text(((WIDTH - pen.textlength(left, used)) / 2, y), left, fill=ink, font=used)
        else:
            pen.text((30, y), left, fill=ink, font=font)
            pen.text((WIDTH - 30 - pen.textlength(right, font), y), right, fill=ink, font=font)
    return paper


def photograph(paper: Image.Image, rng: random.Random) -> Image.Image:
    """Lay the paper on a table and take a not very good photo of it."""
    table = Image.new("L", (paper.width + 260, paper.height + 260), rng.randrange(60, 130))
    mask = Image.new("L", paper.size, 255)
    angle = rng.uniform(-6, 6)
    table.paste(
        paper.rotate(angle, expand=True, fillcolor=0, resample=Image.Resampling.BICUBIC),
        (90, 90),
        mask.rotate(angle, expand=True, resample=Image.Resampling.BICUBIC),
    )
    noise = np.random.default_rng(rng.randrange(10**6))
    pixels = np.asarray(table.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.1))), dtype=float)
    light = np.linspace(rng.uniform(0.65, 0.95), rng.uniform(0.85, 1.1), pixels.shape[1])
    pixels = pixels * light + noise.normal(0, rng.uniform(3, 9), pixels.shape)
    gray = pixels.clip(0, 255)
    color = np.stack([gray, gray * 0.97, gray * 0.9], axis=-1).astype(np.uint8)  # lamp light
    return Image.fromarray(color)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", type=int, default=1403)
    parser.add_argument("--count", type=int, default=20)
    parser.add_argument("--folder", type=Path, default=FOLDER)
    parser.add_argument("--practice", action="store_true", help="the shops it was tuned on")
    args = parser.parse_args()
    shops = PRACTICE if args.practice else SHOPS
    rng = random.Random(args.seed)
    args.folder.mkdir(parents=True, exist_ok=True)
    categories = list(shops)
    truths = []
    for number in range(1, args.count + 1):
        lines, truth = make(rng, shops, categories[number % len(categories)])
        name = f"receipt_{number:02d}.jpg"
        photograph(draw(lines, rng), rng).save(args.folder / name, quality=rng.randrange(55, 85))
        truths.append({"photo": name, **truth})
    (args.folder / "answers.json").write_text(json.dumps(truths, indent=2) + "\n", "utf-8")
    print(f"Drew {len(truths)} receipts in {args.folder}")


if __name__ == "__main__":
    main()
