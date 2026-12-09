"""CI check: web/data/today.json must match what the pipeline produces from the committed inputs.

Fails when someone edits the pipeline, ingredients or recipes but forgets to re-run
`python3 pipeline/generate.py`. Only `generatedAt` is allowed to differ.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FEED = ROOT / "web" / "data" / "today.json"

committed = json.loads(FEED.read_text(encoding="utf-8"))
subprocess.run([sys.executable, str(ROOT / "pipeline" / "generate.py")], check=True, cwd=ROOT)
fresh = json.loads(FEED.read_text(encoding="utf-8"))

for d in (committed, fresh):
    d.pop("generatedAt", None)
if committed != fresh:
    print("web/data/today.json is out of date. Run: python3 pipeline/generate.py and commit the result.")
    sys.exit(1)
print("today.json is up to date")
