import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import generate as g  # noqa: E402

ING = json.loads((ROOT / "pipeline" / "ingredients.json").read_text(encoding="utf-8"))


def hist(unit, n=8):
    return [{"date": f"2026-11-{i:02d}", "unitPrice": unit, "isOnSpecial": False} for i in range(1, n + 1)]


def test_pack_grams_parses_weights_volumes_and_counts():
    assert g.pack_grams({"size": "1kg"}, ING["chicken_breast"]) == 1000
    assert g.pack_grams({"size": "2L"}, ING["milk"]) == 2000
    assert g.pack_grams({"size": "each ~350g"}, ING["broccoli"]) == 350
    assert g.pack_grams({"size": "12 pack", "name": "Free Range Eggs"}, ING["eggs"]) == 12 * 55
    assert g.pack_grams({"size": "each", "name": "Red Capsicum"}, ING["capsicum"]) == 200
    assert g.pack_grams({"size": "", "name": "Mystery"}, ING["rice"]) is None


def test_matching_respects_excludes():
    assert g.matches({"name": "Washed Potatoes"}, ING["potato"])
    assert not g.matches({"name": "Sweet Potato Gold"}, ING["potato"])
    assert not g.matches({"name": "Crumbed Chicken Breast Schnitzel"}, ING["chicken_breast"])


def test_real_deal_needs_unit_price_well_below_usual():
    d = g.assess_deal({"isOnSpecial": True}, 11.0, hist(14.5))
    assert d["status"] == "real" and d["pctBelowUsual"] == 24


def test_inflated_was_price_is_flagged_nominal():
    # 'Was $8, now $6.50' but it has been $6.50 for weeks: ACCC-style fake discount.
    d = g.assess_deal({"isOnSpecial": True, "wasPrice": 8.0}, 13.0, hist(13.0))
    assert d["status"] == "nominal"


def test_special_without_history_is_unverified():
    assert g.assess_deal({"isOnSpecial": True}, 5.0, hist(9.0, n=2))["status"] == "unverified"
    assert g.assess_deal({"isOnSpecial": False}, 5.0, [])["status"] == "none"


def test_history_ignores_weeks_on_special():
    rows = hist(10.0) + [{"date": "2026-12-01", "unitPrice": 5.0, "isOnSpecial": True}] * 5
    assert g.assess_deal({"isOnSpecial": True}, 9.5, rows)["status"] == "nominal"


def test_sample_feed_is_consistent():
    feed, _, _ = g.generate(ROOT / "pipeline/sample/coles_specials_sample.json",
                            ROOT / "pipeline/sample/price_history_sample.json", "test")
    assert feed["isSample"] is True
    assert not feed["skipped"]
    scores = [r["score"] for r in feed["recipes"]]
    assert scores == sorted(scores, reverse=True)
    by_id = {r["id"]: r for r in feed["recipes"]}
    assert by_id["bacon-mushroom-pasta"]["halal"] is False
    assert by_id["pork-green-beans"]["halal"] is False
    assert by_id["chickpea-spinach-curry"]["halal"] is True and not by_id["chickpea-spinach-curry"]["hasMeat"]
    # Beef mince carries a fake 'was' price in the sample, so it must not count as a deal.
    beef = next(p for p in feed["products"].values() if p["ingredient"] == "beef_mince")
    assert beef["deal"]["status"] == "nominal"
    for r in feed["recipes"]:
        assert r["costPerServing"] <= r["usualCostPerServing"] + 1e-9
        assert 0 <= r["dealLevel"] <= 3
        for line in r["ingredients"]:
            assert line["productId"] in feed["products"]


def test_update_history_appends_once_per_day():
    chosen = {"x": {"id": "1", "unitPriceKg": 5.0, "isOnSpecial": True}}
    h = g.update_history({}, chosen, "2026-12-09")
    h = g.update_history(h, chosen, "2026-12-09")
    assert len(h["1"]) == 1


def test_csv_and_json_sources_give_the_same_feed():
    a, _, _ = g.generate(ROOT / "pipeline/sample/coles_specials_sample.json",
                         ROOT / "pipeline/sample/price_history_sample.json", "s")
    b, _, _ = g.generate(ROOT / "pipeline/sample/coles_specials_sample.csv",
                         ROOT / "pipeline/sample/price_history_sample.json", "s")
    assert [r["id"] for r in a["recipes"]] == [r["id"] for r in b["recipes"]]
    assert [r["costPerServing"] for r in a["recipes"]] == [r["costPerServing"] for r in b["recipes"]]
    assert b["isSample"] is True


def test_normalise_handles_snake_case_dollars_and_bad_rows():
    import sources
    p, why = sources.normalise({"product_name": "Baby Spinach", "current_price": "$4.00",
                                "was_price": "$5.00", "pack_size": "280g", "link": "https://x"})
    assert why is None and p["price"] == 4.0 and p["wasPrice"] == 5.0 and p["isOnSpecial"] is True
    assert p["size"] == "280g" and p["url"] == "https://x" and len(p["id"]) == 10
    q, _ = sources.normalise({"name": "Milk", "price": "3.30", "was_price": "3.30"})
    assert q["wasPrice"] is None and q["isOnSpecial"] is False
    assert sources.normalise({"name": "No price"})[0] is None
    assert sources.normalise({"price": "2"})[0] is None


def test_check_tags_rejects_unknown_or_missing_tags():
    import pytest
    tags = {"cuisines": [{"id": "chinese", "zh": "中餐"}], "courses": [{"id": "main", "zh": "主食"}]}
    g.check_tags([{"id": "ok", "cuisine": "chinese", "courses": ["main"], "minutes": 20, "activeMinutes": 10}], tags)
    with pytest.raises(ValueError):
        g.check_tags([{"id": "x", "cuisine": "chinese", "courses": ["main"], "minutes": 20, "activeMinutes": 30}], tags)
    with pytest.raises(ValueError):
        g.check_tags([{"id": "x", "cuisine": "klingon", "courses": ["main"]}], tags)
    with pytest.raises(ValueError):
        g.check_tags([{"id": "x", "cuisine": "chinese", "courses": []}], tags)


def test_recipe_image_is_relative_path_when_file_exists(tmp_path, monkeypatch):
    monkeypatch.setattr(g, "IMAGE_DIR", tmp_path)
    stock = {"base": "https://img/", "params": "?w=1", "images": {"tuna-pasta": {"photo": "p1", "page": "https://page"}}}
    assert g.recipe_image("tuna-pasta") == (None, None)
    assert g.recipe_image("tuna-pasta", stock) == ("https://img/p1?w=1", "https://page"), "stock photo as fallback"
    (tmp_path / "tuna-pasta.jpg").write_bytes(b"x")
    assert g.recipe_image("tuna-pasta", stock) == ("images/tuna-pasta.jpg", None), "own image wins"
    (tmp_path / "tuna-pasta.webp").write_bytes(b"x")
    assert g.recipe_image("tuna-pasta")[0] == "images/tuna-pasta.webp", "webp preferred"


def test_every_recipe_has_an_image_prompt_and_request_is_landscape_webp():
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    import generate_images as gi
    prompts = json.loads(gi.PROMPTS.read_text(encoding="utf-8"))
    ids = [r["id"] for r in json.loads(gi.LIBRARY.read_text(encoding="utf-8"))["recipes"]]
    assert set(ids) <= set(prompts["dishes"])
    body = gi.build_request("m", gi.prompt_for(ids[0], prompts), "medium")
    assert body["size"] == "1536x1024" and body["output_format"] == "webp"
    assert body["prompt"].startswith(prompts["prefix"])


def test_veg_serves_count_only_the_vegetable_group():
    # 1 serve = 75 g (Australian Dietary Guidelines). Tuna pasta: tomato can 150 g + spinach 40 g = 190 g = 2.5 serves.
    feed = json.loads((ROOT / "web" / "data" / "today.json").read_text(encoding="utf-8"))
    by_id = {r["id"]: r for r in feed["recipes"]}
    tuna = by_id["tuna-pasta"]
    veg_g = sum(l["g"] for l in tuna["ingredients"] if ING[l["key"]].get("group") == "veg")
    assert veg_g == 190
    assert tuna["vegServesPerServing"] == 2.5
    assert ING["chickpeas_can"].get("group") is None  # legumes count as protein only
    assert all("vegServesPerServing" in r for r in feed["recipes"])
