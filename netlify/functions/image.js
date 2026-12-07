/** GET /api/image?id=<key> — serves a photo stored in Netlify Blobs. */

const { getStore } = require('./_blobs');
const { json } = require('./_auth');

const IMAGE_STORE = 'images';
const KEY_PATTERN = /^[a-z0-9_-]{6,64}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
    return json(405, { error: 'method_not_allowed' });
  }

  const id = (event.queryStringParameters && event.queryStringParameters.id) || '';
  if (!KEY_PATTERN.test(id)) return json(400, { error: 'bad_id' });

  try {
    const entry = await getStore(event, IMAGE_STORE).get(id);
    if (!entry) return json(404, { error: 'not_found' });

    const type = (entry.metadata && entry.metadata.contentType) || 'image/jpeg';
    return {
      statusCode: 200,
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Length': String(entry.body.length)
      },
      body: entry.body.toString('base64'),
      isBase64Encoded: true
    };
  } catch (error) {
    return json(404, { error: 'not_found' });
  }
};
