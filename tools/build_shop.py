#!/usr/bin/env python3
"""Generate the Sacred HaLo crystal shop pages from shop/products.json.

The products file is managed in the browser through Decap CMS at /admin, so
this script only READS it. Run it from the repository root after changing
products, a category, or the shop page itself:

    python3 tools/build_shop.py

It rewrites:
  * the filter chips and product grid inside shop/index.html (between the
    BEGIN/END markers)
  * one page per product at shop/p/<slug>/index.html
  * the shop URLs in sitemap.xml

Photos live in images/shop/ and are referenced by the product's "image" field
(for example "/images/shop/rose-quartz-tumble.jpg"). A product without a photo
gets a soft stone-coloured tile instead, so the shop never looks broken.
"""

from __future__ import annotations

import json
import re
from datetime import date
from urllib.parse import quote
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "shop" / "products.json"
INDEX = ROOT / "shop" / "index.html"
PAGES = ROOT / "shop" / "p"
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
    text = text.lower().replace("&", "and")
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text


def money(dollars: float) -> str:
    return f"${dollars:,.2f}"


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
    return product.get("slug") or slugify(product["name"])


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
        for field in ("name", "form", "stone", "summary", "description", "intention", "size", "origin"):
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
        f'<a class="product-card__media" href="/shop/p/{slug}/" tabindex="-1" aria-hidden="true">'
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
              <h3 class="product-card__name"><a href="/shop/p/{slug}/">{esc(product["name"])}</a></h3>
              <p class="product-card__summary">{esc(product["summary"])}</p>
              <div class="product-card__foot">
                <span class="price">{money(float(product["price"]))}</span>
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


def related(product: dict, products: list[dict]) -> list[dict]:
    others = [p for p in products if slug_of(p) != slug_of(product)]
    same_stone = [p for p in others if p["stone"] == product["stone"]]
    same_form = [p for p in others if p["form"] == product["form"] and p not in same_stone]
    picked = same_stone + same_form
    for p in others:
        if len(picked) >= 3:
            break
        if p not in picked:
            picked.append(p)
    return picked[:3]


def related_cards(product: dict, products: list[dict]) -> str:
    return "\n".join(card(p) for p in related(product, products))


def purchase_block(product: dict) -> str:
    slug = slug_of(product)
    if not in_stock(product):
        subject = quote('Question about the ' + product['name'])
        return f"""          <div class="soldout-panel">
            <p class="stock-note">Sold out — this piece has found its home.</p>
            <p>New stones arrive often. <a class="text-link" href="/shop/">See what’s available</a>, or
               <a class="text-link" href="mailto:hello@sacredhaloconnection.com?subject={subject}">ask me about something similar</a>.</p>
          </div>"""

    return f"""          <form class="add-form" data-add-form="{slug}" data-name="{esc(product["name"])}">
            <div class="qty-field">
              <label for="qty">Quantity</label>
              <input class="qty-input" id="qty" name="qty" type="number" inputmode="numeric" data-qty value="1" min="1" max="20" step="1">
            </div>
            <button class="btn" type="submit">Add to cart</button>
          </form>
          <p class="add-note" role="status"></p>
          <p style="font-size:.9rem; margin-top:.35rem;"><a class="text-link" href="/shop/cart.html">View cart</a> · <a class="text-link" href="/shop/">Keep browsing</a></p>"""


def product_page(product: dict, products: list[dict]) -> str:
    slug = slug_of(product)
    form_slug = slugify(product["form"])
    title = f'{product["name"]} ✦ Sacred HaLo'
    description = re.sub(r"\s+", " ", product["description"]).strip()
    meta_desc = (product["summary"] + " " + description)[:158].strip()
    stock = in_stock(product)

    photos = list(dict.fromkeys(photo for photo in [product.get("image"), *(product.get("gallery") or [])] if isinstance(photo, str) and photo.startswith("/images/shop/")))[:8]
    gallery = ""
    if photos:
        visual = (
            f'<img data-gallery-main src="{esc(photos[0])}" alt="{esc(product["name"])} — photo 1" width="900" height="1125" loading="eager">'
        )
        photo_note = ""
        if len(photos) > 1:
            links = []
            for i, photo in enumerate(photos, 1):
                current = ' aria-current="true"' if i == 1 else ''
                links.append(
                    f'<a href="{esc(photo)}" data-gallery-photo aria-label="Show photo {i}"{current}>'
                    f'<img src="{esc(photo)}" alt="" width="68" height="85" loading="lazy"></a>'
                )
            gallery = '<nav class="product-thumbnails" aria-label="Product photos">' + ''.join(links) + '</nav>'
    else:
        visual = stone_tile(product)
        photo_note = '<p class="photo-note"><span aria-hidden="true">✦</span> Photograph coming soon</p>'

    schema = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": product["name"],
        "description": description,
        "brand": {"@type": "Brand", "name": "Sacred HaLo"},
        "offers": {
            "@type": "Offer",
            "priceCurrency": "USD",
            "price": f'{float(product["price"]):.2f}',
            "availability": "https://schema.org/InStock" if stock else "https://schema.org/SoldOut",
            "url": f"{SITE}/shop/p/{slug}/",
        },
    }
    schema_json = json.dumps(schema, ensure_ascii=False).replace("</", "<\\/")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(meta_desc)}">
  <link rel="canonical" href="{SITE}/shop/p/{slug}/">
  <meta property="og:title" content="{esc(product["name"])} ✦ Sacred HaLo">
  <meta property="og:description" content="{esc(product["summary"])}">
  <meta property="og:type" content="product">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400;600&family=Lato:wght@300;400;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/shop/assets/shop.css">
  <script type="application/ld+json">{schema_json}</script>
  <script src="/shop/assets/shop-config.js" defer></script>
  <script src="/shop/assets/shop.js" defer></script>
  <script src="/shop/assets/gallery.js" defer></script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>

  <header class="site-nav">
    <div class="container">
      <a href="/" class="nav-logo">
        <img src="/images/sacred-halo-logo-transparent.png" alt="Sacred HaLo — home" width="1024" height="572">
      </a>
      <ul class="nav-links">
        <li><a href="/shop/">Shop</a></li>
        <li><a href="/#story">About</a></li>
        <li><a href="/#services">Permanent Jewelry</a></li>
        <li><a href="/#gift-cards">Gift Cards</a></li>
        <li><a href="/blog">Blog</a></li>
        <li><a href="/#contact">Contact</a></li>
        <li>
          <a href="/shop/cart.html" class="nav-cart" aria-label="Cart, 0 items">
            Cart <span class="cart-count" data-cart-count>0</span>
          </a>
        </li>
      </ul>
    </div>
  </header>

  <main id="main">
    <p class="visually-hidden" role="status" data-live></p>

    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><a href="/shop/">Shop</a></li>
          <li><a href="/shop/?form={form_slug}">{esc(product["form"])}</a></li>
          <li><span aria-current="page">{esc(product["name"])}</span></li>
        </ol>
      </nav>

      <div class="product-detail">
        <div data-gallery-name="{esc(product['name'])}">
        <div class="product-visual">
          {badge_html(product)}
          {visual}
          {photo_note}
        </div>
        {gallery}
        </div>

        <div class="product-info">
          <p class="eyebrow product-stone">{esc(product["stone"])}</p>
          <h1>{esc(product["name"])}</h1>
          <p class="price-lg">{money(float(product["price"]))}</p>

          <p class="lede">{esc(product["summary"])}</p>
          <p class="description">{esc(product["description"])}</p>

          <p class="intention">{esc(product["intention"])}</p>

          <dl class="detail-list">
            <div><dt>Stone</dt><dd>{esc(product["stone"])}</dd></div>
            <div><dt>Form</dt><dd>{esc(product["form"])}</dd></div>
            <div><dt>Size</dt><dd>{esc(product["size"])}</dd></div>
            <div><dt>Origin</dt><dd>{esc(product["origin"])}</dd></div>
          </dl>

{purchase_block(product)}

          <div class="accordion">
            <details open>
              <summary>Shipping &amp; pickup</summary>
              <div class="panel">
                <p>Orders ship from Idaho within 3–5 business days. Shipping is $6 flat, and free on orders over $75.</p>
                <p>Local pickup is free in the Treasure Valley — choose pickup at checkout and I’ll email you a time and place.</p>
              </div>
            </details>
            <details>
              <summary>Returns</summary>
              <div class="panel">
                <p>Every piece is chosen individually, so crystals are final sale. If something arrives damaged, send me a photo within five days of delivery and I’ll make it right.</p>
              </div>
            </details>
            <details>
              <summary>Caring for your stone</summary>
              <div class="panel">
                <p>Warm water and a soft cloth are enough for most stones. Keep selenite, gypsum and other soft stones dry — they dissolve in water. Store away from long, direct sun, which can fade colour over time.</p>
              </div>
            </details>
            <details>
              <summary>What arrives</summary>
              <div class="panel">
                <p>Each order is wrapped by hand, with a card naming your stone and the intention you chose. Colour, shape and size vary slightly from the photographs — that variation is part of the piece.</p>
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>

    <section class="related" aria-labelledby="related-heading">
      <div class="container">
        <h2 id="related-heading" style="text-align:center;">You may also like</h2>
        <div class="star-divider" aria-hidden="true">✦</div>
        <ul class="product-grid">
{related_cards(product, products)}
        </ul>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <h2>Sacred HaLo ✦</h2>
    <p class="footer-tagline">Permanent Jewelry · Crystals</p>

    <div class="contact-info" style="margin:1.5rem 0;">
      <p><a href="mailto:hello@sacredhaloconnection.com">hello@sacredhaloconnection.com</a></p>
      <p><a href="tel:+12085593231">208-559-3231</a></p>
      <p>Located in Idaho · Serving the Treasure Valley and beyond</p>
    </div>

    <ul class="footer-links">
      <li><a href="/shop/">Shop crystals</a></li>
      <li><a href="/">Permanent jewelry</a></li>
      <li><a href="/#gift-cards">Gift cards</a></li>
      <li><a href="/shop/shipping.html">Shipping &amp; care</a></li>
      <li><a href="/blog">Blog</a></li>
      <li><a href="/#contact">Contact</a></li>
    </ul>

    <div class="footer-referral">
      <p style="margin-bottom:.35rem;"><strong>✨ Referral Program</strong></p>
      <p style="margin-bottom:0;">Refer a friend and you both receive $10 — <a href="/care">Learn More</a></p>
    </div>

    <p style="margin-top:2rem;">&copy; 2026 Sacred HaLo. Created with intention.</p>
  </footer>
</body>
</html>
"""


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


def update_sitemap(products: list[dict]) -> None:
    today = date.today().isoformat()
    urls = [(f"{SITE}/shop/", "1.0", "weekly")]
    urls += [(f"{SITE}/shop/p/{slug_of(p)}/", "0.7", "monthly") for p in products if in_stock(p)]
    urls += [(f"{SITE}/shop/shipping.html", "0.4", "monthly")]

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
    # Featured pieces lead the grid; everything else keeps the order she set.
    ordered = [p for p in products if p.get("featured")] + [p for p in products if not p.get("featured")]

    index = INDEX.read_text(encoding="utf-8")
    index = replace_block(index, "BEGIN FORM FILTERS", "END FORM FILTERS", form_filters(products))
    index = replace_block(index, "BEGIN STONE FILTERS", "END STONE FILTERS", stone_filters(products))
    index = replace_block(index, "BEGIN PRODUCT GRID", "END PRODUCT GRID", "\n".join(card(p) for p in ordered))
    INDEX.write_text(index, encoding="utf-8")

    PAGES.mkdir(parents=True, exist_ok=True)
    for p in products:
        folder = PAGES / slug_of(p)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "index.html").write_text(product_page(p, products), encoding="utf-8")

    update_sitemap(products)
    print(f"Built {len(products)} product pages; shop/index.html and sitemap.xml refreshed.")


if __name__ == "__main__":
    main()
