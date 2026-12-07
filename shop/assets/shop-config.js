/* ==========================================================================
   Sacred HaLo — shop configuration
   Change checkout behaviour here, in one place.
   ========================================================================== */

window.SHALO_SHOP = {
  // 'auto': card payment through Stripe Checkout the moment STRIPE_SECRET_KEY is
  //         set in Netlify; until then the order-request flow runs instead.
  // 'order-request': always collect the order and email it (no card payment).
  // 'stripe': always card payment (needs STRIPE_SECRET_KEY; never falls back).
  mode: 'auto',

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
