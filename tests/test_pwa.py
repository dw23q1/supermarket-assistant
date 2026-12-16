"""Launch readiness checks: PWA manifest, icons, service worker, meta tags.

See docs/specs/launch-readiness.md.
"""
import json
import re
import struct
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def png_size(path):
    data = path.read_bytes()[:24]
    assert data[:8] == b"\x89PNG\r\n\x1a\n", f"{path} is not a PNG"
    return struct.unpack(">II", data[16:24])


def test_manifest_is_installable():
    m = json.loads((WEB / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert m["short_name"] == "超市助手"
    assert m["display"] == "standalone"
    # Relative, so PR previews and the live site both work (CLAUDE.md rule 5).
    assert m["start_url"] == "./" and m["scope"] == "./"
    sizes = {(i["sizes"], i.get("purpose", "any")) for i in m["icons"]}
    assert ("192x192", "any") in sizes and ("512x512", "any") in sizes and ("512x512", "maskable") in sizes
    for icon in m["icons"]:
        assert not icon["src"].startswith("/"), icon["src"]
        w, h = png_size(WEB / icon["src"])
        assert f"{w}x{h}" == icon["sizes"], icon["src"]


def test_apple_touch_icon_and_share_image():
    assert png_size(WEB / "icons" / "apple-touch-icon.png") == (180, 180)
    assert png_size(WEB / "icons" / "og.png") == (1200, 630)


def test_index_links_everything_with_relative_paths():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    assert '<link rel="manifest" href="manifest.webmanifest"' in html
    assert '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png"' in html
    assert re.search(r'<meta name="description" content="[^"]{20,}"', html)
    assert 'property="og:image"' in html
    # Only og:image / og:url may be absolute (scrapers need that); no root-relative paths.
    assert not re.search(r'(?:href|src)="/(?!/)', html)


def test_service_worker_precaches_files_that_exist():
    sw = (WEB / "sw.js").read_text(encoding="utf-8")
    shell = re.search(r"const SHELL = \[(.*?)\];", sw, re.S).group(1)
    files = re.findall(r'"([^"]+)"', shell)
    assert files, "SHELL list is empty"
    for f in files:
        assert not f.startswith("/"), f
        if f != "./":
            assert (WEB / f).exists(), f"sw.js precaches missing file {f}"
    # PR previews share the origin; the live worker must never cache them.
    assert "/pr-preview/" in sw


def test_app_skips_service_worker_in_previews_and_demo():
    app = (WEB / "js" / "app.js").read_text(encoding="utf-8")
    reg = re.search(r"function registerServiceWorker\(\) \{(.*?)\n\}", app, re.S).group(1)
    assert "/pr-preview/" in reg and "window.__FEED__" in reg


def test_about_page_is_linked_and_honest():
    about = (WEB / "about.html").read_text(encoding="utf-8")
    for must in ("示例价格", "不是医疗", "localStorage", "Coles", "演示"):
        assert must in about, must
    assert 'href="about.html"' in (WEB / "js" / "app.js").read_text(encoding="utf-8")
