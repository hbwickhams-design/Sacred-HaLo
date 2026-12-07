/** GET /api/products — the public catalogue the shop reads. */

const { readCatalogue } = require('./_catalogue');
const { context } = require('./_blobs');
const { json } = require('./_auth');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'method_not_allowed' });

  if (event.queryStringParameters && event.queryStringParameters.diag === '2') {
    const ctx = context(event) || {};
    const site = process.env.SITE_ID || process.env.NETLIFY_SITE_ID || 'unknown';
    const tries = [
      ctx.url + '/products/catalogue',
      ctx.url + '/api/v1/blobs/products/catalogue',
      ctx.url + '/blobs/products/catalogue',
      ctx.url + '/' + site + '/products/catalogue',
      (ctx.url_uncached || ctx.url) + '/products/catalogue'
    ];
    const results = [];
    for (const target of tries) {
      try {
        const resp = await fetch(target, { headers: { authorization: 'Bearer ' + ctx.token } });
        results.push([target, resp.status]);
      } catch (error) {
        results.push([target, 'ERR ' + error.message]);
      }
    }
    return json(200, {
      results,
      site: site,
      env: Object.keys(process.env).filter(function (k) { return /NETLIFY|SITE|BLOBS|CONTEXT/.test(k); })
    });
  }

  try {
    const { products, updatedAt } = await readCatalogue(event);
    return json(
      200,
      { products, updatedAt },
      { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=120' }
    );
  } catch (error) {
    // No Blobs configured (or a blip): the shop falls back to its built-in data.
    const ctx = context(event) || {};
    return json(200, {
      products: [],
      updatedAt: null,
      storage: 'unavailable',
      detail: String(error.message || error),
      diag: {
        context: Boolean(context(event)),
        siteID: Boolean(ctx.siteID),
        token: Boolean(ctx.token),
        edge: ctx.edgeURL ? String(ctx.edgeURL).slice(0, 60) : null,
        url: ctx.url ? String(ctx.url).slice(0, 90) : null,
        api: ctx.apiURL ? String(ctx.apiURL).slice(0, 60) : null,
        keys: Object.keys(ctx)
      }
    }, { 'Cache-Control': 'no-store' });
  }
};
