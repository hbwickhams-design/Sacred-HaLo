/**
 * Shop settings kept in Netlify Blobs, editable from /admin.
 *
 * The Stripe secret key lives here when Heather pastes it into the inventory
 * page, so taking payments never depends on finding Netlify's environment
 * variables. A key set in the environment still wins, for anyone who prefers
 * that route. Nothing here is ever sent to the browser.
 */

const { getJSON, getStore } = require('./_blobs');

const STORE = 'settings';
const KEY = 'shop';

function looksLikeStripeKey(value) {
  return /^sk_(test|live)_[A-Za-z0-9]{8,}$/.test(String(value || '').trim());
}

function keyMode(value) {
  const key = String(value || '');
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return null;
}

function maskKey(value) {
  const key = String(value || '');
  if (key.length < 12) return '';
  return key.slice(0, 8) + '…' + key.slice(-4);
}

async function readSettings(event) {
  try {
    return (await getJSON(event, STORE, KEY)) || {};
  } catch (error) {
    return {};
  }
}

async function writeSettings(event, patch) {
  const current = await readSettings(event);
  const next = { ...current, ...patch };
  await getStore(event, STORE).set(KEY, JSON.stringify(next), { contentType: 'application/json' });
  return next;
}

/** The key the checkout uses: environment first, then the one saved in admin. */
async function stripeSecret(event) {
  const fromEnv = process.env.STRIPE_SECRET_KEY;
  if (fromEnv) return fromEnv;
  const settings = await readSettings(event);
  return settings.stripeSecretKey || '';
}

module.exports = { readSettings, writeSettings, stripeSecret, looksLikeStripeKey, keyMode, maskKey };
