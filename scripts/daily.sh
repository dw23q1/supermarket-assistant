#!/usr/bin/env bash
# Run on Daniel's machine or VPS. Example crontab (server clock in Sydney time):
#   0 7 * * 3   cd /path/to/supermarket-assistant && scripts/daily.sh fetch     # Wednesday: new Coles specials
#   30 7 * * *  cd /path/to/supermarket-assistant && scripts/daily.sh           # every day: rebuild the feed
set -euo pipefail
cd "$(dirname "$0")/.."

# Optional: fetch through Apify instead of your own scraper (needs APIFY_TOKEN).
if [[ "${1:-}" == "fetch" ]]; then
  python3 pipeline/fetch_specials.py --postcode "${POSTCODE:-2000}"
fi

# Newest price file from any scraper: Hermes agent, Apify, ... (CSV or JSON, see docs/DATA_FORMAT.md)
latest=$(ls -1t data/raw/coles_*.json data/raw/coles_*.csv 2>/dev/null | head -n 1 || true)
if [[ -z "$latest" ]]; then
  echo "No real Coles data yet (data/raw/ is empty); building from sample data."
  python3 pipeline/generate.py
else
  [[ -f data/price_history.json ]] || echo '{"history": {}}' > data/price_history.json
  python3 pipeline/generate.py --products "$latest" --history data/price_history.json --update-history
fi
# Upload web/ (or just web/data/today.json) to your static host here, e.g. rsync or a CDN CLI.
