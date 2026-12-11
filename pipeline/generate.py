"""Daily pre-generation: Coles products -> today's recipe feed (web/data/today.json).

Runs once a day on Daniel's machine or a VPS. Every user gets the same feed, so the
app only has to download one small JSON file. Personal filters, likes and dislikes are
applied in the browser.

Usage:
    python pipeline/generate.py                                  # sample data
    python pipeline/generate.py --products data/raw/coles_2026-12-10.csv \
        --history data/price_history.json --update-history

--products accepts CSV or JSON from any scraper (a Hermes agent, Apify, ...);
the format is in docs/DATA_FORMAT.md.
"""
from __future__ import annotations

import argparse
import json
import re
import statistics
from datetime import datetime, timezone
from pathlib import Path

from sources import load_products

ROOT = Path(__file__).resolve().parent.parent
PIPE = ROOT / "pipeline"

REAL_DEAL_THRESHOLD = 0.90  # unit price must be at least 10% under its usual price
MIN_HISTORY_POINTS = 4      # weeks of regular-price history needed to judge a deal
HISTORY_WINDOW = 12         # weeks considered when computing the usual price
VEG_SERVE_G = 75              # Australian Dietary Guidelines: 1 serve of vegetables is about 75 g


# ---------------------------------------------------------------- loading
def load_json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- pack size
_SIZE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b", re.I)
_COUNT_RE = re.compile(r"(\d+)\s*(?:pack|pk|eggs?)\b", re.I)


def pack_grams(product: dict, ingredient: dict) -> float | None:
    """Return the pack weight in grams (ml treated as g). None if it cannot be parsed."""
    text = f"{product.get('size', '')} {product.get('name', '')}"
    m = _SIZE_RE.search(product.get("size", "") or "") or _SIZE_RE.search(text)
    if m:
        qty, unit = float(m.group(1)), m.group(2).lower()
        return qty * 1000 if unit in ("kg", "l") else qty
    c = _COUNT_RE.search(text)
    if c and ingredient.get("each_g"):
        return int(c.group(1)) * ingredient["each_g"]
    if "each" in (product.get("size") or "").lower() and ingredient.get("each_g"):
        return ingredient["each_g"]
    return None


# ---------------------------------------------------------------- matching
def matches(product: dict, ingredient: dict) -> bool:
    name = (product.get("name") or "").lower()
    return any(k in name for k in ingredient["match"]) and not any(
        k in name for k in ingredient.get("exclude", [])
    )


def unit_price_per_kg(product: dict, grams: float) -> float:
    return round(product["price"] / grams * 1000, 2)


# ---------------------------------------------------------------- deal check
def assess_deal(product: dict, unit_kg: float, history: list[dict]) -> dict:
    """Judge a deal by unit price against the product's own usual price.

    Advertised 'was' prices are not trusted (ACCC v Coles/Woolworths 'Down Down' case),
    so the usual price is the median of recent weeks when the item was NOT on special.
    """
    regular = [h["unitPrice"] for h in history[-HISTORY_WINDOW:] if not h.get("isOnSpecial")]
    on_special = bool(product.get("isOnSpecial"))
    if len(regular) >= MIN_HISTORY_POINTS:
        usual = statistics.median(regular)
        ratio = unit_kg / usual if usual else 1.0
        if ratio <= REAL_DEAL_THRESHOLD:
            status = "real"
        elif on_special:
            status = "nominal"  # labelled a special but not cheaper than usual
        else:
            status = "none"
        return {"status": status, "usualUnitPrice": round(usual, 2),
                "pctBelowUsual": round((1 - ratio) * 100)}
    return {"status": "unverified" if on_special else "none", "usualUnitPrice": None,
            "pctBelowUsual": None}


# ---------------------------------------------------------------- build
def build_products(products, ingredients, history):
    """Pick the cheapest product (by unit price) for each ingredient."""
    chosen: dict[str, dict] = {}
    for p in products:
        for key, ing in ingredients.items():
            if key.startswith("_") or not matches(p, ing):
                continue
            grams = pack_grams(p, ing)
            if not grams:
                continue
            unit_kg = unit_price_per_kg(p, grams)
            if key in chosen and chosen[key]["unitPriceKg"] <= unit_kg:
                continue
            deal = assess_deal(p, unit_kg, history.get(str(p["id"]), []))
            chosen[key] = {
                "id": str(p["id"]), "ingredient": key, "zh": ing["zh"], "name": p["name"],
                "brand": p.get("brand"), "size": p.get("size"), "packG": grams,
                "price": p["price"], "wasPrice": p.get("wasPrice"),
                "unitPriceKg": unit_kg, "isOnSpecial": bool(p.get("isOnSpecial")),
                "offer": p.get("offerDescription"), "url": p.get("url"), "deal": deal,
            }
    return chosen


def portion_cost(product: dict, grams: float) -> float:
    return product["price"] * grams / product["packG"]


def usual_portion_cost(product: dict, grams: float) -> float:
    usual = product["deal"]["usualUnitPrice"] or product["unitPriceKg"]
    return usual * grams / 1000


def build_recipe(tpl, chosen, ingredients, stock=None):
    lines = []
    for item in tpl["ingredients"]:
        prod = chosen.get(item["key"])
        if not prod:
            return None, item["key"]
        lines.append({"key": item["key"], "g": item["g"], "main": bool(item.get("main")),
                      "productId": prod["id"]})

    protein = sum(ingredients[l["key"]]["protein"] * l["g"] / 100 for l in lines)
    kcal = sum(ingredients[l["key"]]["kcal"] * l["g"] / 100 for l in lines)
    veg_g = sum(l["g"] for l in lines if ingredients[l["key"]].get("group") == "veg")
    cost = sum(portion_cost(chosen[l["key"]], l["g"]) for l in lines)
    usual = sum(usual_portion_cost(chosen[l["key"]], l["g"]) for l in lines)
    mains = [l for l in lines if l["main"]]
    real = lambda l: chosen[l["key"]]["deal"]["status"] == "real"  # noqa: E731

    savings_pct = max(0.0, (usual - cost) / usual * 100) if usual else 0.0
    recipe = {
        "id": tpl["id"], "zh": tpl["zh"], "en": tpl["en"], "emoji": tpl.get("emoji", "🍽️"),
        "minutes": tpl["minutes"], "activeMinutes": tpl["activeMinutes"], "cuisine": tpl["cuisine"], "courses": list(tpl["courses"]),
        "ingredients": lines, "pantry": tpl.get("pantry", []),
        "steps": tpl["steps"],
        "proteinPerServing": round(protein, 1), "kcalPerServing": round(kcal),
        "vegServesPerServing": round(veg_g / VEG_SERVE_G, 1),
        "costPerServing": round(cost, 2), "usualCostPerServing": round(usual, 2),
        "savingsPct": round(savings_pct),
        "halal": not any(ingredients[l["key"]].get("pork") for l in lines),
        "hasMeat": any(ingredients[l["key"]].get("meat") for l in lines),
        "dealLevel": deal_level(lines, real),
        "realDealCount": sum(1 for l in lines if real(l)),
        "mainRealDealCount": sum(1 for l in mains if real(l)),
    }
    recipe["image"], recipe["imageCredit"] = recipe_image(tpl["id"], stock)
    # Same base ranking for every user: savings first, then protein density.
    recipe["score"] = round(savings_pct + 8 * recipe["mainRealDealCount"]
                            + protein / max(kcal, 1) * 100, 2)
    return recipe, None


IMAGE_DIR = ROOT / "web" / "images"


STOCK = PIPE / "stock_images.json"


def recipe_image(recipe_id: str, stock: dict | None = None):
    """(image, credit page) for a dish: our own file in web/images/ first, then a free stock photo, else (None, None)."""
    for ext in ("webp", "jpg", "png"):
        if (IMAGE_DIR / f"{recipe_id}.{ext}").exists():
            return f"images/{recipe_id}.{ext}", None
    entry = (stock or {}).get("images", {}).get(recipe_id)
    if entry:
        return stock["base"] + entry["photo"] + stock["params"], entry["page"]
    return None, None


def check_tags(library, tags) -> None:
    """Every recipe needs one known cuisine and at least one known course."""
    cuisines = {c["id"] for c in tags["cuisines"]}
    courses = {c["id"] for c in tags["courses"]}
    for tpl in library:
        if tpl.get("cuisine") not in cuisines:
            raise ValueError(f"{tpl['id']}: unknown cuisine {tpl.get('cuisine')!r}")
        if not tpl.get("courses") or any(c not in courses for c in tpl["courses"]):
            raise ValueError(f"{tpl['id']}: courses must be a non-empty list from tags.json")
        if not 0 < tpl.get("activeMinutes", 0) <= tpl["minutes"]:
            raise ValueError(f"{tpl['id']}: activeMinutes must be between 1 and minutes")


def deal_level(lines, real) -> int:
    """0 no real deal, 1 at least one real deal, 2 every main ingredient, 3 every ingredient."""
    if lines and all(real(l) for l in lines):
        return 3
    mains = [l for l in lines if l["main"]]
    if mains and all(real(l) for l in mains):
        return 2
    return 1 if any(real(l) for l in lines) else 0


def update_history(history: dict, chosen: dict, today: str) -> dict:
    for prod in chosen.values():
        rows = history.setdefault(prod["id"], [])
        if rows and rows[-1]["date"] == today:
            continue
        rows.append({"date": today, "unitPrice": prod["unitPriceKg"],
                     "isOnSpecial": prod["isOnSpecial"]})
    return history


def generate(products_path: Path, history_path: Path, store: str):
    ingredients = load_json(PIPE / "ingredients.json")
    library = load_json(PIPE / "recipes_library.json")["recipes"]
    tags = load_json(PIPE / "tags.json")
    check_tags(library, tags)
    stock = load_json(STOCK) if STOCK.exists() else None
    products, info = load_products(products_path)
    history = load_json(history_path)["history"] if history_path.exists() else {}

    chosen = build_products(products, ingredients, history)
    recipes, skipped = [], []
    for tpl in library:
        r, missing = build_recipe(tpl, chosen, ingredients, stock)
        if r:
            recipes.append(r)
        else:
            skipped.append({"recipe": tpl["id"], "missing": missing})
    recipes.sort(key=lambda r: r["score"], reverse=True)

    feed = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "store": store or info["store"] or "Coles", "isSample": info["is_sample"],
        "rejectedRows": len(info["rejected"]),
        "products": {p["id"]: p for p in chosen.values()},
        "tags": {"cuisines": tags["cuisines"], "courses": tags["courses"]},
        "recipes": recipes, "skipped": skipped,
    }
    return feed, history, chosen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--products", type=Path, default=PIPE / "sample" / "coles_specials_sample.json")
    ap.add_argument("--history", type=Path, default=PIPE / "sample" / "price_history_sample.json")
    ap.add_argument("--out", type=Path, default=ROOT / "web" / "data" / "today.json")
    ap.add_argument("--store", default="Coles 悉尼 CBD（邮编 2000）",
                    help="label shown in the app; pass an empty string to use the store named in the file")
    ap.add_argument("--update-history", action="store_true",
                    help="append today's unit prices to the history file")
    args = ap.parse_args()

    feed, history, chosen = generate(args.products, args.history, args.store)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(feed, ensure_ascii=False, indent=1), encoding="utf-8")
    if args.update_history:
        # Date the observation by when the prices were scraped, not when this script ran.
        dates = sorted(p["scrapedAt"][:10] for p in load_products(args.products)[0] if p.get("scrapedAt"))
        today = dates[-1] if dates else datetime.now().date().isoformat()
        update_history(history, chosen, today)
        args.history.write_text(json.dumps({"history": history}, indent=1), encoding="utf-8")
    if feed["rejectedRows"]:
        print(f"warning: skipped {feed['rejectedRows']} rows with a missing name or price")
    print(f"{len(feed['recipes'])} recipes -> {args.out}"
          + (f"; skipped {len(feed['skipped'])}: {feed['skipped']}" if feed["skipped"] else ""))


if __name__ == "__main__":
    main()
