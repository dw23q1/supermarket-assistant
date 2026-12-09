"""Generate one dish image per recipe with the OpenAI Images API (stdlib only).

    OPENAI_API_KEY=... python3 scripts/generate_images.py            # only dishes without an image
    OPENAI_API_KEY=... python3 scripts/generate_images.py --force    # redo all
    python3 scripts/generate_images.py --only tuna-pasta --dry-run   # print the request, no API call

Writes web/images/<recipe-id>.webp. Run pipeline/generate.py afterwards so today.json points at them.
The key is read from the environment only (GitHub Secret OPENAI_API_KEY in CI); never commit it.
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROMPTS = ROOT / "pipeline" / "image_prompts.json"
LIBRARY = ROOT / "pipeline" / "recipes_library.json"
OUT = ROOT / "web" / "images"
ENDPOINT = "https://api.openai.com/v1/images/generations"


def build_request(model: str, prompt: str, quality: str) -> dict:
    return {"model": model, "prompt": prompt, "size": "1536x1024", "quality": quality,
            "output_format": "webp", "output_compression": 80, "n": 1}


def prompt_for(recipe_id: str, prompts: dict) -> str:
    return f"{prompts['prefix']}\n\nDish: {prompts['dishes'][recipe_id]}"


def call_api(body: dict, key: str, retries: int = 3) -> bytes:
    data = json.dumps(body).encode()
    for attempt in range(retries):
        req = urllib.request.Request(ENDPOINT, data=data, method="POST", headers={
            "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return base64.b64decode(json.load(r)["data"][0]["b64_json"])
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:500]
            if e.code in (429, 500, 502, 503) and attempt < retries - 1:
                time.sleep(10 * (attempt + 1))
                continue
            raise SystemExit(f"API error {e.code}: {msg}")
    raise SystemExit("API kept failing")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.environ.get("IMAGE_MODEL", "gpt-image-2.6-flare"))
    ap.add_argument("--quality", default="medium", choices=["low", "medium", "high"])
    ap.add_argument("--only", nargs="*", help="recipe ids to generate")
    ap.add_argument("--force", action="store_true", help="regenerate images that already exist")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    prompts = json.loads(PROMPTS.read_text(encoding="utf-8"))
    ids = [r["id"] for r in json.loads(LIBRARY.read_text(encoding="utf-8"))["recipes"]]
    missing = [i for i in ids if i not in prompts["dishes"]]
    if missing:
        raise SystemExit(f"no prompt for: {missing} (add them to {PROMPTS.name})")
    todo = [i for i in ids if (not args.only or i in args.only)
            and (args.force or not (OUT / f"{i}.webp").exists())]
    if args.dry_run:
        for i in todo:
            print(json.dumps(build_request(args.model, prompt_for(i, prompts), args.quality), ensure_ascii=False))
        return
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise SystemExit("set OPENAI_API_KEY (GitHub Secret in CI)")
    OUT.mkdir(parents=True, exist_ok=True)
    for n, i in enumerate(todo, 1):
        print(f"[{n}/{len(todo)}] {i}", flush=True)
        img = call_api(build_request(args.model, prompt_for(i, prompts), args.quality), key)
        (OUT / f"{i}.webp").write_bytes(img)
    print(f"done: {len(todo)} images in {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
