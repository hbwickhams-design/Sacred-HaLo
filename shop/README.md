# Sacred HaLo crystal shop

The shop is live data, not files: crystals are stored in **Netlify Blobs** and
edited at **/admin**. A save is immediate — no commit, no pull request, no
publish step.

## The back office — /admin

1. Open `https://sacredhaloconnection.com/admin` (or a deploy preview URL + `/admin`).
2. Enter the password from the `ADMIN_PASSWORD` environment variable in Netlify.
3. **Add crystal** → photo, name, price → **Save**. Everything else (stone, size,
   description, category, featured) sits under *More details*.
4. On the list: the switch marks a piece sold out, and the **⋯** menu on each row
   holds *Edit* and *Remove*.

Set the password once: Netlify → Site configuration → Environment variables →
`ADMIN_PASSWORD`. Optionally `ADMIN_SESSION_SECRET` to sign sessions with a key
separate from the password (recommended; changing either signs everyone out).

## How it fits together

| Path | What it is |
| --- | --- |
| `admin/` | The dashboard (HTML, CSS, vanilla JS). |
| `netlify/functions/_blobs.js` | Small Netlify Blobs client — no npm dependency. |
| `netlify/functions/_catalogue.js` | Reads/writes the catalogue, seeds it on first use. |
| `netlify/functions/admin.js` | Login, list, save, delete (password + signed cookie). |
| `netlify/functions/products.js` | `GET /api/products` — what the shop reads. |
| `netlify/functions/image.js` | `GET /api/image?id=…` — stored photos. |
| `netlify/functions/_seed.json` | The seed written on first load (generated). |
| `shop/products.json` | The seed source **and** the static fallback data. |
| `shop/assets/shop.js` | Cart, filters, product pages — reads `/api/products`. |

If the catalogue API is unreachable the shop falls back to the server-rendered
grid in `shop/index.html` and to `shop/products.json`, so it never goes blank.

## Editing the seed / fallback

`shop/products.json` is only the starting set and the offline fallback. After
editing it:

```bash
python3 tools/build_shop.py
```

That rebuilds the fallback grid in `shop/index.html`, refreshes
`netlify/functions/_seed.json` and the sitemap. It never touches the live store.

## Payments

`shop/assets/shop-config.js` ships with `mode: 'order-request'`: checkout emails
the order (Resend through `netlify/functions/order.js`, or the customer's own
mail app when email is not configured). Orders are priced from the live
catalogue on the server.

To take cards, set `mode: 'stripe'` and add `STRIPE_SECRET_KEY` plus
`RESEND_API_KEY`, `ORDER_FROM`, `ORDER_TO` in Netlify → Environment variables.
