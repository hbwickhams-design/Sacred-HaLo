/* ==========================================================================
   Sacred HaLo — shop configuration
   Change checkout behaviour here, in one place.
   ========================================================================== */

window.SHALO_SHOP = {
  // 'order-request': collect the order and send it by email (works today, no keys).
  // 'stripe': hand the cart to Stripe Checkout through /api/checkout (needs STRIPE_SECRET_KEY).
  mode: 'order-request',

  email: 'hello@sacredhaloconnection.com',
  phone: '(208) 559-3231',

  // Endpoints served by Cloudflare Pages Functions (functions/api/*.js).
  orderEndpoint: '/api/order',
  stripeEndpoint: '/api/checkout',

  // Money, in cents.
  freeShippingOver: 7500,
  shippingFlat: 600,
  localPickup: true,

  cartKey: 'shalo_cart_v1',
  currency: 'USD'
};
