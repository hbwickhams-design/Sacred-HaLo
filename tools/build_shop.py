#!/usr/bin/env python3
"""Build the shop's static fallback from shop/products.json.

The live catalogue now lives in Netlify Blobs and is edited through /admin.
shop/products.json is the seed: it fills the store on first use, and it is
what the shop falls back to if the catalogue API is unreachable.

Run from the repository root after editing the seed:

    python3 tools/build_shop.py

It rewrites:
  * the filter chips and the product grid inside shop/index.html, between the
    BEGIN/END markers (kept as a no-JavaScript fallback)
  * netlify/functions/_seed.json — the seed the API writes on first load
  * the shop URLs in sitemap.xml
"""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "shop" / "products.json"
INDEX = ROOT / "shop" / "index.html"
SEED = ROOT / "netlify" / "functions" / "_seed.json"
SITEMAP = ROOT / "sitemap.xml"
SITE = "https://sacredhaloconnection.com"

FORM_ORDER = ["Tumbles", "Towers & Points", "Palm Stones", "Spheres", "Crystal Bracelets"]

STONE_TONES = {
    "rose quartz": ("#F4DEDF", "#DCAFB4"),
    "amethyst": ("#D6C4E0", "#A98FC0"),
    "clear quartz": ("#F1EFE8", "#D6D1C4"),
    "selenite": ("#F3EDE2", "#DCCFB8"),
    "black obsidian": ("#707672", "#2F3532"),
    "green aventurine": ("#D6E2D2", "#A6C0A4"),
    "moonstone": ("#F1F0F4", "#D0CCDA"),
    "citrine": ("#F7E8C6", "#E0BE7B"),
    "labradorite": ("#CBD5D8", "#8E9FA6"),
    "fluorite": ("#D9E4E8", "#9BB2BC"),
    "smoky quartz": ("#DED7CF", "#A79C90"),
    "tiger eye": ("#E4CC9F", "#B18A4A"),
}

DEFAULT_TONE = ("#D8CFC0", "#ADA898")


def slugify(text: str) -> str:
    text = str(text).lower().replace("&", "and")
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text


def money(dollars: float) -> str:
    return f"${float(dollars):,.2f}"


def esc(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def tone(product: dict) -> tuple[str, str]:
    stone = str(product.get("stone", "")).lower().strip()
    if stone in STONE_TONES:
        return STONE_TONES[stone]
    if stone.startswith("rose"):
        return STONE_TONES["rose quartz"]
    h = 0
    for ch in stone:
        h = (h * 31 + ord(ch)) % 360
    return (f"hsl({h}, 18%, 88%)", f"hsl({h}, 14%, 70%)")


def slug_of(product: dict) -> str:
    return product.get("id") or product.get("slug") or slugify(product["name"])


def load() -> list[dict]:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    products = data.get("products", [])
    if not products:
        raise SystemExit("No products found in shop/products.json")
    seen = set()
    for p in products:
        slug = slug_of(p)
        if slug in seen:
            raise SystemExit(f"Duplicate slug: {slug}")
        seen.add(slug)
        try:
            price = float(p["price"])
        except (KeyError, TypeError, ValueError):
            raise SystemExit(f"Bad price for {p.get('name')}")
        if price <= 0:
            raise SystemExit(f"Price must be above zero for {p.get('name')}")
        # Origin and intention are optional in the admin form, so only the
        # fields the shop cannot render a card without are required here.
        for field in ("name", "form", "stone", "summary", "description", "size"):
            if not str(p.get(field, "")).strip():
                raise SystemExit(f"{p.get('name', slug)} is missing {field}")
    return products


def in_stock(product: dict) -> bool:
    return product.get("in_stock", True) is not False


def stone_tile(product: dict, extra: str = "") -> str:
    a, b = tone(product)
    return (
        f'<div class="stone-tile{(" " + extra) if extra else ""}" aria-hidden="true" '
        f'style="--stone-a:{a};--stone-b:{b}">'
        f'<span class="stone-tile__star">✦</span></div>'
    )


def badge_html(product: dict) -> str:
    if not in_stock(product):
        return '<span class="product-card__badge">Sold out</span>'
    if not product.get("badge"):
        return ""
    return f'<span class="product-card__badge">{esc(product["badge"])}</span>'


def card(product: dict) -> str:
    slug = slug_of(product)
    cls = "product-card"
    if not in_stock(product):
        cls += " product-card--soldout"
    media = (
        f'<a class="product-card__media" href="/shop/product.html?id={slug}" tabindex="-1" aria-hidden="true">'
        f"{stone_tile(product)}{badge_html(product)}</a>"
    )
    if in_stock(product):
        action = (
            f'<button type="button" class="add-btn" data-add-quick="{slug}">Add to cart'
            f'<span class="visually-hidden"> — {esc(product["name"])}</span></button>'
        )
    else:
        action = '<span class="add-btn is-disabled">Sold out</span>'
    return f"""          <li class="{cls}" data-form="{slugify(product["form"])}" data-stone="{slugify(product["stone"])}">
            {media}
            <div class="product-card__body">
              <span class="product-card__stone">{esc(product["stone"])}</span>
              <h3 class="product-card__name"><a href="/shop/product.html?id={slug}">{esc(product["name"])}</a></h3>
              <p class="product-card__summary">{esc(product["summary"])}</p>
              <div class="product-card__foot">
                <span class="price">{money(product["price"])}</span>
                {action}
              </div>
            </div>
          </li>
"""


def form_filters(products: list[dict]) -> str:
    forms = [f for f in FORM_ORDER if any(p["form"] == f for p in products)]
    for p in products:
        if p["form"] not in forms:
            forms.append(p["form"])
    chips = ['<button type="button" class="chip" data-value="all" aria-pressed="true">All forms</button>']
    chips += [
        f'<button type="button" class="chip" data-value="{slugify(f)}" aria-pressed="false">{esc(f)}</button>'
        for f in forms
    ]
    return "\n            ".join(chips)


def stone_filters(products: list[dict]) -> str:
    stones = sorted({p["stone"] for p in products})
    chips = ['<button type="button" class="chip" data-value="all" aria-pressed="true">All stones</button>']
    chips += [
        f'<button type="button" class="chip" data-value="{slugify(s)}" aria-pressed="false">{esc(s)}</button>'
        for s in stones
    ]
    return "\n            ".join(chips)


def replace_block(text: str, begin: str, end: str, body: str) -> str:
    pattern = re.compile(
        r"(?P<indent>[ \t]*)<!-- " + re.escape(begin) + r" -->.*?<!-- " + re.escape(end) + r" -->",
        re.S,
    )
    match = pattern.search(text)
    if not match:
        raise SystemExit(f"Marker {begin} / {end} not found in shop/index.html")
    indent = match.group("indent")
    body_lines = body.rstrip("\n").split("\n") if body.strip() else []
    rendered = "\n".join(indent + line if line.strip() and not line[:1].isspace() else line for line in body_lines)
    return text[: match.start()] + f"{indent}<!-- {begin} -->\n{rendered}\n{indent}<!-- {end} -->" + text[match.end():]


def write_seed(products: list[dict]) -> None:
    seed = {"products": []}
    for p in products:
        seed["products"].append(
            {
                "id": slug_of(p),
                "slug": slug_of(p),
                "name": p["name"],
                "price": float(p["price"]),
                "form": p["form"],
                "stone": p["stone"],
                "size": p.get("size", ""),
                "origin": p.get("origin", ""),
                "summary": p.get("summary", ""),
                "description": p.get("description", ""),
                "intention": p.get("intention", ""),
                "badge": p.get("badge", ""),
                "in_stock": in_stock(p),
                "featured": p.get("featured") is True,
                "images": []
            }
        )
    SEED.parent.mkdir(parents=True, exist_ok=True)
    SEED.write_text(json.dumps(seed, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def update_sitemap() -> None:
    today = date.today().isoformat()
    urls = [(f"{SITE}/shop/", "1.0", "weekly"), (f"{SITE}/shop/shipping.html", "0.4", "monthly")]

    text = SITEMAP.read_text(encoding="utf-8")
    text = re.sub(r"\n  <!-- shop:begin -->.*?<!-- shop:end -->", "", text, flags=re.S)
    block = ["  <!-- shop:begin -->"]
    for loc, priority, freq in urls:
        block += [
            "  <url>",
            f"    <loc>{loc}</loc>",
            f"    <lastmod>{today}</lastmod>",
            f"    <changefreq>{freq}</changefreq>",
            f"    <priority>{priority}</priority>",
            "  </url>",
        ]
    block.append("  <!-- shop:end -->")
    text = text.replace("</urlset>", "\n".join(block) + "\n</urlset>")
    SITEMAP.write_text(text, encoding="utf-8")


def main() -> None:
    products = load()
    ordered = [p for p in products if p.get("featured")] + [p for p in products if not p.get("featured")]

    index = INDEX.read_text(encoding="utf-8")
    index = replace_block(index, "BEGIN FORM FILTERS", "END FORM FILTERS", form_filters(products))
    index = replace_block(index, "BEGIN STONE FILTERS", "END STONE FILTERS", stone_filters(products))
    index = replace_block(index, "BEGIN PRODUCT GRID", "END PRODUCT GRID", "\n".join(card(p) for p in ordered))
    INDEX.write_text(index, encoding="utf-8")

    write_seed(products)
    update_sitemap()
    print(f"Fallback grid built from {len(products)} seed products; _seed.json and sitemap.xml refreshed.")


if __name__ == "__main__":
    main()
