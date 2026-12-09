"""Read Coles product/price files from any scraper into one normalised shape.

Accepted inputs (see docs/DATA_FORMAT.md):
  * CSV with a header row
  * JSON: a list of rows, or {"items": [...]} (the Apify actor's shape)
Field names may be camelCase (Apify) or snake_case (e.g. a Hermes agent's output).
"""
from __future__ import annotations

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

# canonical name -> accepted spellings
ALIASES = {
    "id": ["id", "product_id", "productId", "stockcode", "sku"],
    "name": ["name", "product_name", "productName", "title"],
    "brand": ["brand"],
    "size": ["size", "pack_size", "packSize"],
    "price": ["price", "current_price", "currentPrice", "now_price"],
    "wasPrice": ["wasPrice", "was_price", "original_price", "originalPrice"],
    "unitPrice": ["unitPrice", "unit_price"],
    "unitOfMeasure": ["unitOfMeasure", "unit_of_measure", "unit"],
    "isOnSpecial": ["isOnSpecial", "is_on_special", "on_special", "special"],
    "offerDescription": ["offerDescription", "offer", "offer_description", "promo"],
    "url": ["url", "link", "product_url", "productUrl"],
    "scrapedAt": ["scrapedAt", "scraped_at", "date", "captured_at"],
    "storeName": ["storeName", "store", "store_name"],
}


def _pick(row: dict, key: str):
    for k in ALIASES[key]:
        v = row.get(k)
        if v not in (None, ""):
            return v
    return None


def _money(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("$", "").replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def _bool(v):
    if isinstance(v, bool):
        return v
    if v is None:
        return None
    return str(v).strip().lower() in ("1", "true", "yes", "y")


def normalise(row: dict) -> tuple[dict | None, str | None]:
    """Return (product, None) or (None, reason it was rejected)."""
    if row.get("type") not in (None, "", "product"):
        return None, "not a product row"
    name = _pick(row, "name")
    price = _money(_pick(row, "price"))
    if not name:
        return None, "missing name"
    if price is None or price <= 0:
        return None, f"bad price for {name!r}"
    was = _money(_pick(row, "wasPrice"))
    if was is not None and was <= price:
        was = None  # a 'was' price that is not higher is no discount
    special = _bool(_pick(row, "isOnSpecial"))
    url = _pick(row, "url")
    pid = _pick(row, "id") or hashlib.sha1(f"{url or ''}|{name}|{_pick(row, 'size') or ''}".encode()).hexdigest()[:10]
    return {
        "type": "product",
        "id": str(pid),
        "name": str(name).strip(),
        "brand": _pick(row, "brand"),
        "size": _pick(row, "size") or "",
        "price": price,
        "wasPrice": was,
        "unitPrice": _money(_pick(row, "unitPrice")),
        "unitOfMeasure": _pick(row, "unitOfMeasure"),
        "isOnSpecial": special if special is not None else was is not None,
        "offerDescription": _pick(row, "offerDescription"),
        "url": url,
        "scrapedAt": _pick(row, "scrapedAt"),
        "storeName": _pick(row, "storeName"),
    }, None


def read_rows(path: Path) -> tuple[list[dict], dict]:
    if path.suffix.lower() == ".csv":
        with open(path, newline="", encoding="utf-8-sig") as f:
            return list(csv.DictReader(f)), {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        return data.get("items", []), data
    return data, {}


def load_products(path: Path) -> tuple[list[dict], dict]:
    rows, meta = read_rows(path)
    products, rejected = [], []
    for r in rows:
        p, why = normalise(r)
        (products.append(p) if p else rejected.append(why))
    stores = Counter(p["storeName"] for p in products if p["storeName"])
    info = {
        "is_sample": "SAMPLE" in str(meta.get("_note", "")) or "sample" in path.name.lower(),
        "store": stores.most_common(1)[0][0] if stores else None,
        "rejected": [w for w in rejected if w != "not a product row"],
    }
    return products, info
