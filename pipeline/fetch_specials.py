"""Weekly fetch of Coles prices through the Apify actor clearpath/coles-scraper.

Coles specials change every Wednesday, so run this on Wednesday morning (Sydney time),
then run generate.py daily. Needs APIFY_TOKEN in the environment.

What it asks the actor for (one run, nearest online Coles to the postcode): a search for
each ingredient keyword. Results carry isOnSpecial/wasPrice, so specials come for free,
and staples that are NOT on special still get a regular price (recipe costs need every
ingredient). About 34 terms x 15 items = ~510 results, roughly US$0.75 a run at the
actor's listed pay-per-result price.

Usage:
    APIFY_TOKEN=... python pipeline/fetch_specials.py --postcode 2000
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ACTOR = os.environ.get("APIFY_ACTOR", "clearpath~coles-scraper")
ENDPOINT = "https://api.apify.com/v2/acts/{actor}/run-sync-get-dataset-items?format=json"


def build_input(postcode: str, max_items: int) -> dict:
    ingredients = json.loads((ROOT / "pipeline" / "ingredients.json").read_text(encoding="utf-8"))
    terms = sorted({v["match"][0] for k, v in ingredients.items() if not k.startswith("_")})
    return {
        "postcodes": [postcode],
        "searchTerms": terms,
        "maxItems": max_items,
        "sortBy": "priceAscending",
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--postcode", default="2000")
    ap.add_argument("--max-items", type=int, default=15, help="per search term")
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "raw" / f"coles_{date.today()}.json")
    ap.add_argument("--dry-run", action="store_true", help="print the actor input and exit")
    args = ap.parse_args()

    payload = build_input(args.postcode, args.max_items)
    if args.dry_run:
        print(json.dumps(payload, indent=1))
        return
    token = os.environ.get("APIFY_TOKEN")
    if not token:
        sys.exit("APIFY_TOKEN is not set. Use the sample data, or add a token to fetch real prices.")

    req = urllib.request.Request(
        ENDPOINT.format(actor=ACTOR), data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(req, timeout=900) as resp:
        items = json.load(resp)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"_note": f"Apify {ACTOR}, postcode {args.postcode}",
                                    "items": items}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(items)} items -> {args.out}")


if __name__ == "__main__":
    main()
