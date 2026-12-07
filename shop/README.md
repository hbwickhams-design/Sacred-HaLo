# Sacred HaLo crystal shop

Everything the shop needs lives in this folder. Heather manages products at
**/admin** (Decap CMS); the rest is generated from that data file.

## Daily use — /admin

1. Go to `https://sacredhaloconnection.com/admin` (or the deploy preview URL + `/admin`).
2. Log in with the email invited through Netlify Identity (first visit: click the
   invite link in that email and set a password).
3. **Crystal shop → Crystal products**
   * **Add**: *Add Crystal* / New Crystal Product, fill the fields, upload a photo.
   * **Hide from sale** (sold but keep the page): switch **In stock** off.
   * **Remove for good**: open the piece → *Delete entry*.
   * **Reorder the shop**: switch **Featured** on for pieces that should lead the grid.
4. *Save* drafts, then *Publish* when ready. Publishing commits to git; Netlify
   deploys about a minute later.

If a change saves but the live site looks unchanged, wait for the Netlify deploy
in the Netlify dashboard → Deploys.

## Files here

| File | Purpose |
| --- | --- |
| `products.json` | The catalogue. Written by the CMS — only edit by hand if the CMS is unavailable. |
| `index.html` | Shop landing page: hero, categories, filters, grid (grid + chips are generated). |
| `cart.html`, `checkout.html`, `shipping.html` | Cart, checkout, shipping/returns/care. |
| `p/<slug>/index.html` | One page per product — generated, do not edit by hand. |
| `assets/shop.css` | Shop styles, built on the design system tokens in `/index.html`. |
| `assets/shop.js` | Cart (localStorage), filtering, checkout. |
| `assets/shop-config.js` | Checkout mode and shipping thresholds — the payment switch lives here. |

## Rebuilding after changes

Adding or editing a product through the CMS does **not** regenerate the pages;
run this from the repository root and commit the result:

```bash
python3 tools/build_shop.py
```

It rewrites the product grid and filter chips in `shop/index.html`, every page in
`shop/p/`, and the shop entries in `sitemap.xml`. It never edits `products.json`.

## Payments

`shop-config.js` ships with `mode: 'order-request'`: checkout collects the order
and emails it to `hello@sacredhaloconnection.com` (through `netlify/functions/order.js`
with Resend, or the customer's own mail app if email is not configured).

To take cards online, set `mode: 'stripe'` and add `STRIPE_SECRET_KEY` in Netlify
→ Site configuration → Environment variables. `netlify/functions/checkout.js`
creates the Stripe Checkout session; prices are read from `products.json` on the
server, so they cannot be edited in the browser.

## Environment variables (Netlify)

| Variable | Used by | Notes |
| --- | --- | --- |
| `RESEND_API_KEY` | order requests | from resend.com |
| `ORDER_FROM` | order requests | a sender verified in Resend, e.g. `Sacred HaLo Shop <shop@sacredhaloconnection.com>` |
| `ORDER_TO` | order requests | defaults to `hello@sacredhaloconnection.com` |
| `STRIPE_SECRET_KEY` | Stripe Checkout | only when `mode: 'stripe'` |

`API`, `URL` and `DEPLOY_PRIME_URL` are provided by Netlify automatically.
