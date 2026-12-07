/* ==========================================================================
   Sacred HaLo — crystal shop behaviour
   Cart (localStorage, shared by every shop page), filtering, product page and
   checkout. Plain JavaScript, no dependencies.
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.SHALO_SHOP || {};
  var CART_KEY = CFG.cartKey || 'shalo_cart_v1';
  var EMAIL = CFG.email || 'hello@sacredhaloconnection.com';
  var FREE_OVER = typeof CFG.freeShippingOver === 'number' ? CFG.freeShippingOver : 7500;
  var SHIP_FLAT = typeof CFG.shippingFlat === 'number' ? CFG.shippingFlat : 600;
  var MAX_QTY = 20;

  var money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: CFG.currency || 'USD'
  });
  function fmt(cents) { return money.format(cents / 100); }

  // Product prices are stored in dollars (what the CMS asks for); the cart works in cents.
  function priceCents(product) {
    var value = Number(product && product.price);
    return isNaN(value) ? 0 : Math.round(value * 100);
  }

  var STONE_TONES = {
    'rose quartz': ['#F4DEDF', '#DCAFB4'],
    'amethyst': ['#D6C4E0', '#A98FC0'],
    'clear quartz': ['#F1EFE8', '#D6D1C4'],
    'selenite': ['#F3EDE2', '#DCCFB8'],
    'black obsidian': ['#707672', '#2F3532'],
    'green aventurine': ['#D6E2D2', '#A6C0A4'],
    'moonstone': ['#F1F0F4', '#D0CCDA'],
    'citrine': ['#F7E8C6', '#E0BE7B'],
    'labradorite': ['#CBD5D8', '#8E9FA6'],
    'fluorite': ['#D9E4E8', '#9BB2BC'],
    'smoky quartz': ['#DED7CF', '#A79C90'],
    'tiger eye': ['#E4CC9F', '#B18A4A']
  };

  function toneFor(stone) {
    var key = String(stone || '').toLowerCase();
    if (STONE_TONES[key]) return STONE_TONES[key];
    if (key.indexOf('rose') === 0) return STONE_TONES['rose quartz'];
    var hash = 0;
    for (var i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 360;
    return ['hsl(' + hash + ', 18%, 88%)', 'hsl(' + hash + ', 14%, 70%)'];
  }

  /* ---------------------------------------------------------------- helpers */
  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'className') node.className = v;
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; });
        else if (k === 'style') node.setAttribute('style', v);
        else node.setAttribute(k, v);
      });
    }
    (kids || []).forEach(function (kid) {
      if (kid === null || kid === undefined) return;
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function announce(message) {
    var live = document.querySelector('[data-live]');
    if (live) live.textContent = message;
  }

  /* ------------------------------------------------------------------- cart */
  function readCart() {
    var raw = null;
    try { raw = window.localStorage.getItem(CART_KEY); } catch (e) { raw = null; }
    if (!raw) return {};
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return {}; }
    return clean(parsed);
  }

  function clean(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(function (slug) {
      var q = parseInt(obj[slug], 10);
      if (!isNaN(q) && q > 0) out[slug] = Math.min(q, MAX_QTY);
    });
    return out;
  }

  function count(cart) {
    return Object.keys(cart).reduce(function (n, slug) { return n + cart[slug]; }, 0);
  }

  function saveCart(cart) {
    try { window.localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* storage full or blocked */ }
    syncBadge();
  }

  function addToCart(slug, qty) {
    var cart = readCart();
    cart[slug] = Math.min((cart[slug] || 0) + qty, MAX_QTY);
    saveCart(cart);
    return cart;
  }

  function setQty(slug, qty) {
    var cart = readCart();
    if (qty <= 0) delete cart[slug];
    else cart[slug] = Math.min(qty, MAX_QTY);
    saveCart(cart);
    return cart;
  }

  function syncBadge() {
    var n = count(readCart());
    document.querySelectorAll('[data-cart-count]').forEach(function (node) {
      node.textContent = String(n);
      var link = node.closest('a');
      if (link) {
        link.setAttribute('aria-label', n === 1 ? 'Cart, 1 item' : 'Cart, ' + n + ' items');
      }
    });
  }

  /* --------------------------------------------------------------- products */
  var productsPromise = null;
  function loadProducts() {
    if (productsPromise) return productsPromise;
    productsPromise = fetch('/shop/products.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('catalogue request failed');
        return res.json();
      })
      .then(function (data) {
        var map = {};
        (data.products || []).forEach(function (p) {
          var slug = p.slug || String(p.name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          map[slug] = p;
        });
        return map;
      })
      .catch(function () { return {}; });
    return productsPromise;
  }

  function stoneTile(product, extraClass) {
    var tones = toneFor(product.stone);
    var tile = el('div', {
      className: 'stone-tile' + (extraClass ? ' ' + extraClass : ''),
      'aria-hidden': 'true',
      style: '--stone-a:' + tones[0] + ';--stone-b:' + tones[1]
    }, [el('span', { className: 'stone-tile__star', text: '\u2726' })]);
    return tile;
  }

  /* ------------------------------------------------------------------ toast */
  var toastTimer = null;
  function toast(message, linkHref, linkText) {
    var existing = document.getElementById('shalo-toast');
    if (existing) existing.remove();
    var node = el('div', { className: 'toast', id: 'shalo-toast', role: 'status' });
    node.appendChild(document.createTextNode(message + ' '));
    if (linkHref) {
      node.appendChild(el('a', { href: linkHref, text: linkText || 'View cart' }));
    }
    document.body.appendChild(node);
    requestAnimationFrame(function () { node.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.classList.remove('is-visible');
      setTimeout(function () { if (node.parentNode) node.remove(); }, 400);
    }, 4500);
  }

  /* ----------------------------------------------------------- quick add UI */
  function wireAddButtons() {
    document.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-add-quick]');
      if (!btn) return;
      event.preventDefault();
      var slug = btn.getAttribute('data-add-quick');
      addToCart(slug, 1);
      loadProducts().then(function (map) {
        var p = map[slug];
        var name = p ? p.name : 'Item';
        announce(name + ' added to your cart.');
      });
      toast('Added to your cart.', '/shop/cart.html', 'View cart');
      var label = btn.textContent;
      btn.textContent = 'Added \u2713';
      setTimeout(function () { btn.textContent = label; }, 1600);
    });
  }

  /* ------------------------------------------------------------- shop filters */
  function initFilters() {
    var grid = document.querySelector('[data-product-grid]');
    if (!grid) return;

    var cards = Array.prototype.slice.call(grid.querySelectorAll('[data-form]'));
    var state = { form: 'all', stone: 'all' };
    var params = new URLSearchParams(window.location.search);
    ['form', 'stone'].forEach(function (key) {
      var value = params.get(key);
      if (value) state[key] = value;
    });

    function validValue(kind, value) {
      var group = document.querySelector('[data-filter-group="' + kind + '"]');
      if (!group) return false;
      return Array.prototype.some.call(group.querySelectorAll('[data-value]'), function (chip) {
        return chip.getAttribute('data-value') === value;
      });
    }
    ['form', 'stone'].forEach(function (key) {
      if (!validValue(key, state[key])) state[key] = 'all';
    });

    function apply(push) {
      var shown = 0;
      cards.forEach(function (card) {
        var ok = (state.form === 'all' || card.getAttribute('data-form') === state.form) &&
                 (state.stone === 'all' || card.getAttribute('data-stone') === state.stone);
        card.hidden = !ok;
        if (ok) shown += 1;
      });

      document.querySelectorAll('[data-filter-group]').forEach(function (group) {
        var kind = group.getAttribute('data-filter-group');
        group.querySelectorAll('[data-value]').forEach(function (chip) {
          chip.setAttribute('aria-pressed', String(chip.getAttribute('data-value') === state[kind]));
        });
      });

      var countNode = document.querySelector('[data-result-count]');
      if (countNode) {
        countNode.textContent = shown === 0 ? 'No pieces match this combination' :
          shown + (shown === 1 ? ' piece' : ' pieces');
      }
      var empty = document.querySelector('[data-filter-empty]');
      if (empty) empty.hidden = shown !== 0;
      grid.hidden = shown === 0;

      var url = new URL(window.location.href);
      ['form', 'stone'].forEach(function (key) {
        if (state[key] === 'all') url.searchParams.delete(key);
        else url.searchParams.set(key, state[key]);
      });
      if (push !== false) window.history.replaceState({}, '', url.toString());
    }

    document.addEventListener('click', function (event) {
      var chip = event.target.closest('[data-filter-group] [data-value]');
      if (!chip) return;
      var kind = chip.closest('[data-filter-group]').getAttribute('data-filter-group');
      state[kind] = chip.getAttribute('data-value');
      apply();
    });

    var reset = document.querySelector('[data-filter-reset]');
    if (reset) {
      reset.addEventListener('click', function () {
        state.form = 'all';
        state.stone = 'all';
        apply();
        var first = document.querySelector('[data-filter-group] [data-value]');
        if (first) first.focus();
      });
    }

    apply(false);
  }

  /* ------------------------------------------------------------ product page */
  function initProductPage() {
    var form = document.querySelector('[data-add-form]');
    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var slug = form.getAttribute('data-add-form');
      var qtyInput = form.querySelector('[data-qty]');
      var qty = Math.max(1, Math.min(MAX_QTY, parseInt(qtyInput && qtyInput.value, 10) || 1));
      addToCart(slug, qty);
      var name = form.getAttribute('data-name') || 'Item';
      announce(name + (qty > 1 ? ' × ' + qty : '') + ' added to your cart.');
      var note = form.querySelector('.add-note');
      if (note) note.textContent = 'Added to your cart \u2713';
      toast('Added to your cart.', '/shop/cart.html', 'View cart');
    });
  }

  /* -------------------------------------------------------------------- cart */
  function initCartPage() {
    var root = document.querySelector('[data-cart-root]');
    if (!root) return;

    var emptyState = document.querySelector('[data-cart-empty]');
    var layout = document.querySelector('[data-cart-layout]');

    function render() {
      var cart = readCart();
      var slugs = Object.keys(cart);
      root.innerHTML = '';
      if (!slugs.length) {
        if (emptyState) emptyState.hidden = false;
        if (layout) layout.hidden = true;
        syncBadge();
        return;
      }
      if (emptyState) emptyState.hidden = true;
      if (layout) layout.hidden = false;

      loadProducts().then(function (map) {
        var removed = slugs.filter(function (slug) { return !map[slug]; });
        if (removed.length) {
          removed.forEach(function (slug) { delete cart[slug]; });
          saveCart(cart);
          render();
          return;
        }

        var subtotal = 0;
        var items = 0;
        var soldOut = 0;
        slugs.forEach(function (slug) {
          var p = map[slug];
          var qty = cart[slug];
          subtotal += priceCents(p) * qty;
          items += qty;
          if (p.in_stock === false) soldOut += 1;

          var qtyInput = el('input', {
            type: 'number', min: '1', max: String(MAX_QTY), step: '1', value: String(qty),
            'data-qty-for': slug, 'aria-label': p.name + ' quantity'
          });
          qtyInput.addEventListener('change', function () {
            setQty(slug, parseInt(qtyInput.value, 10) || 0);
            render();
            announce(p.name + ' quantity updated.');
          });

          var dec = el('button', { type: 'button', 'aria-label': 'Decrease ' + p.name + ' quantity', text: '\u2212' });
          var inc = el('button', { type: 'button', 'aria-label': 'Increase ' + p.name + ' quantity', text: '+' });
          dec.addEventListener('click', function () { setQty(slug, qty - 1); render(); });
          inc.addEventListener('click', function () { setQty(slug, qty + 1); render(); });

          var remove = el('button', { type: 'button', className: 'remove-btn', text: 'Remove' });
          remove.addEventListener('click', function () {
            setQty(slug, 0);
            render();
            announce(p.name + ' removed from your cart.');
          });

          root.appendChild(el('li', { className: 'cart-row' }, [
            el('a', { href: '/shop/p/' + slug + '/', 'aria-hidden': 'true', tabindex: '-1' }, [stoneTile(p)]),
            el('div', null, [
              el('div', { className: 'cart-row__meta', text: p.in_stock === false ? 'Sold out' : p.stone }),
              el('div', { className: 'cart-row__name' }, [
                el('a', { href: '/shop/p/' + slug + '/', text: p.name })
              ]),
              el('div', { className: 'price', style: 'margin-top:.35rem', text: fmt(priceCents(p)) })
            ]),
            el('div', { className: 'cart-row__right' }, [
              el('div', { className: 'stepper' }, [dec, qtyInput, inc]),
              remove
            ])
          ]));
        });

        var subNode = document.querySelector('[data-subtotal]');
        if (subNode) subNode.textContent = fmt(subtotal);
        var shipNode = document.querySelector('[data-shipping-note]');
        if (shipNode) {
          if (!CFG.localPickup && subtotal < FREE_OVER) {
            shipNode.textContent = 'Flat-rate shipping of ' + fmt(SHIP_FLAT) + ' is added at checkout.';
          } else if (subtotal >= FREE_OVER) {
            shipNode.textContent = 'Shipping is free on this order.';
          } else {
            shipNode.textContent = 'Free shipping over ' + fmt(FREE_OVER) + ', or pick up locally in the Treasure Valley.';
          }
        }
        var countNode = document.querySelector('[data-line-count]');
        if (countNode) countNode.textContent = items + (items === 1 ? ' item' : ' items');

        var checkoutLink = document.querySelector('[data-checkout-link]');
        var stockNote = document.querySelector('[data-stock-note]');
        if (checkoutLink) {
          if (soldOut) {
            checkoutLink.setAttribute('aria-disabled', 'true');
            checkoutLink.setAttribute('href', '#');
            checkoutLink.textContent = 'Update your cart to continue';
          } else {
            checkoutLink.removeAttribute('aria-disabled');
            checkoutLink.setAttribute('href', '/shop/checkout.html');
            checkoutLink.textContent = 'Continue to checkout';
          }
        }
        if (stockNote) {
          stockNote.hidden = !soldOut;
          stockNote.textContent = soldOut
            ? 'One or more pieces in your cart are no longer available. Please remove them to continue.'
            : '';
        }
      });
    }

    render();
  }

  /* ---------------------------------------------------------------- checkout */
  function initCheckoutPage() {
    var form = document.querySelector('[data-checkout-form]');
    if (!form) return;

    var summaryRoot = document.querySelector('[data-order-mini]');
    var emptyState = document.querySelector('[data-checkout-empty]');
    var mainArea = document.querySelector('[data-checkout-main]');
    var confirmArea = document.querySelector('[data-confirm]');

    var products = null;

    // Coming back from Stripe Checkout: the payment is done, the cart is spent.
    if (new URLSearchParams(window.location.search).get('paid') === '1') {
      try { window.localStorage.setItem(CART_KEY, '{}'); } catch (e) { /* ignore */ }
      syncBadge();
      if (mainArea) mainArea.hidden = true;
      var head = document.querySelector('[data-page-head]');
      if (head) head.hidden = true;
      if (confirmArea) {
        confirmArea.hidden = false;
        var lead = confirmArea.querySelector('[data-confirm-lead]');
        if (lead) {
          lead.textContent = 'Payment received — thank you. Your order is confirmed, and I\u2019ll email you again when it ships.';
        }
        var ref = confirmArea.querySelector('[data-confirm-ref]');
        if (ref) ref.textContent = 'Paid securely with Stripe';
        var mailFallback = confirmArea.querySelector('[data-mail-fallback]');
        if (mailFallback) mailFallback.hidden = true;
        var emailLine = confirmArea.querySelector('[data-confirm-email]');
        if (emailLine) {
          var wrap = emailLine.closest('p');
          if (wrap) wrap.hidden = true;
        }
        confirmArea.querySelector('h1').focus();
      }
      return;
    }

    function shipping(subtotal, method) {
      if (method === 'pickup') return 0;
      return subtotal >= FREE_OVER ? 0 : SHIP_FLAT;
    }

    function renderSummary() {
      var cart = readCart();
      var slugs = Object.keys(cart);
      if (!slugs.length) {
        if (emptyState) emptyState.hidden = false;
        if (mainArea) mainArea.hidden = true;
        if (confirmArea) confirmArea.hidden = true;
        return;
      }
      if (emptyState) emptyState.hidden = true;
      if (mainArea) mainArea.hidden = false;

      loadProducts().then(function (map) {
        products = map;
        var removed = slugs.filter(function (s) { return !map[s]; });
        if (removed.length) {
          removed.forEach(function (s) { delete cart[s]; });
          saveCart(cart);
          renderSummary();
          return;
        }

        var subtotal = 0;
        var soldOut = false;
        summaryRoot.innerHTML = '';
        slugs.forEach(function (slug) {
          var p = map[slug];
          var qty = cart[slug];
          if (p.in_stock === false) soldOut = true;
          subtotal += priceCents(p) * qty;
          summaryRoot.appendChild(el('div', { className: 'order-mini__row' }, [
            el('span', { text: p.name + ' \u00d7 ' + qty }),
            el('span', { text: fmt(priceCents(p) * qty) })
          ]));
        });
        var methodNode = form.querySelector('input[name="fulfillment"]:checked');
        var method = methodNode ? methodNode.value : 'ship';
        var ship = shipping(subtotal, method);
        var total = subtotal + ship;

        summaryRoot.appendChild(el('div', { className: 'summary-line total' }, [
          el('span', { text: 'Subtotal' }), el('span', { text: fmt(subtotal) })
        ]));
        summaryRoot.appendChild(el('div', { className: 'order-mini__row muted' }, [
          el('span', { text: 'Shipping' }),
          el('span', { text: ship === 0 ? (method === 'pickup' ? 'Local pickup' : 'Free') : fmt(ship) })
        ]));
        summaryRoot.appendChild(el('div', { className: 'summary-line total' }, [
          el('span', { text: 'Total' }), el('span', { text: fmt(total) })
        ]));

        form.dataset.subtotal = String(subtotal);
        form.dataset.shipping = String(ship);
        form.dataset.total = String(total);
        form.dataset.soldout = soldOut ? 'true' : 'false';

        var submit = form.querySelector('[type="submit"]');
        if (submit) {
          submit.disabled = soldOut;
          submit.textContent = soldOut ? 'Please update your cart' : 'Place order request';
        }
        if (soldOut) {
          summaryRoot.appendChild(el('p', {
            className: 'summary-note',
            style: 'color:#8A3A2E;font-weight:700;',
            text: 'One or more pieces are sold out. Please remove them in your cart to continue.'
          }));
        }
      });
    }

    form.querySelectorAll('input[name="fulfillment"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        var pickupFields = form.querySelector('[data-address-block]');
        var isPickup = form.querySelector('input[name="fulfillment"]:checked').value === 'pickup';
        if (pickupFields) pickupFields.hidden = isPickup;
        renderSummary();
      });
    });

    renderSummary();

    function collect() {
      var data = new FormData(form);
      var get = function (name) { return (data.get(name) || '').toString().trim(); };
      return {
        ref: 'SH-' + Date.now().toString(36).toUpperCase().slice(-5) + Math.random().toString(36).toUpperCase().slice(2, 4),
        placedAt: new Date().toISOString(),
        customer: {
          firstName: get('firstName'),
          lastName: get('lastName'),
          email: get('email'),
          phone: get('phone')
        },
        fulfillment: get('fulfillment') || 'ship',
        address: {
          line1: get('line1'),
          line2: get('line2'),
          city: get('city'),
          state: get('state'),
          zip: get('zip'),
          country: get('country') || 'United States'
        },
        notes: get('notes')
      };
    }

    function validate(payload) {
      var errors = [];
      var c = payload.customer;
      if (!c.firstName) errors.push({ field: 'firstName', message: 'Please add your first name.' });
      if (!c.lastName) errors.push({ field: 'lastName', message: 'Please add your last name.' });
      if (!c.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) {
        errors.push({ field: 'email', message: 'Please add an email address I can reply to.' });
      }
      if (payload.fulfillment === 'ship') {
        var a = payload.address;
        if (!a.line1) errors.push({ field: 'line1', message: 'Please add your street address.' });
        if (!a.city) errors.push({ field: 'city', message: 'Please add your city.' });
        if (!a.state) errors.push({ field: 'state', message: 'Please add your state.' });
        if (!/^\d{5}(-\d{4})?$/.test(a.zip)) errors.push({ field: 'zip', message: 'Please add a 5-digit ZIP code.' });
      }
      return errors;
    }

    function showErrors(errors) {
      var box = form.querySelector('[data-error-summary]');
      if (!box) return;
      box.innerHTML = '';
      if (!errors.length) { box.hidden = true; return; }
      box.hidden = false;
      box.appendChild(el('h2', { text: 'Please check ' + (errors.length === 1 ? 'one detail' : errors.length + ' details') }));
      var list = el('ul', null, errors.map(function (err) {
        return el('li', null, [el('a', { href: '#' + err.field, text: err.message })]);
      }));
      box.appendChild(list);
      form.querySelectorAll('[aria-invalid]').forEach(function (f) { f.removeAttribute('aria-invalid'); });
      errors.forEach(function (err) {
        var field = form.querySelector('[name="' + err.field + '"]');
        if (field) {
          field.setAttribute('aria-invalid', 'true');
          var errNode = form.querySelector('[data-error-for="' + err.field + '"]');
          if (errNode) errNode.textContent = err.message;
        }
      });
      var first = form.querySelector('[name="' + errors[0].field + '"]');
      if (first) first.focus();
      announce('There are ' + errors.length + ' details to check before sending your order.');
    }

    function orderText(payload) {
      var lines = ['Sacred HaLo \u2014 crystal order request', 'Order ' + payload.ref, ''];
      lines.push('ITEMS');
      (payload.items || []).forEach(function (item) {
        var each = Math.round(Number(item.price) * 100);
        lines.push(item.qty + ' \u00d7 ' + item.name + ' \u2014 ' + fmt(each) + ' each \u2014 ' + fmt(each * item.qty));
      });
      var subtotal = parseInt(form.dataset.subtotal || '0', 10);
      var ship = parseInt(form.dataset.shipping || '0', 10);
      var total = parseInt(form.dataset.total || '0', 10);
      lines.push('');
      lines.push('Subtotal: ' + fmt(subtotal));
      lines.push('Shipping: ' + (ship === 0 ? (payload.fulfillment === 'pickup' ? 'Local pickup' : 'Free') : fmt(ship)));
      lines.push('Total: ' + fmt(total));
      lines.push('');
      lines.push('CUSTOMER');
      lines.push('Name: ' + payload.customer.firstName + ' ' + payload.customer.lastName);
      lines.push('Email: ' + payload.customer.email);
      if (payload.customer.phone) lines.push('Phone: ' + payload.customer.phone);
      lines.push('Fulfillment: ' + (payload.fulfillment === 'pickup' ? 'Local pickup (Treasure Valley)' : 'Ship to address'));
      if (payload.fulfillment === 'ship') {
        var a = payload.address;
        lines.push('Address: ' + [a.line1, a.line2, a.city, a.state, a.zip, a.country].filter(Boolean).join(', '));
      }
      if (payload.notes) {
        lines.push('');
        lines.push('Notes: ' + payload.notes);
      }
      return lines.join('\n');
    }

    function showConfirmation(payload, emailed) {
      if (mainArea) mainArea.hidden = true;
      var pageHead = document.querySelector('[data-page-head]');
      if (pageHead) pageHead.hidden = true;
      if (confirmArea) {
        confirmArea.hidden = false;
        confirmArea.querySelector('[data-confirm-ref]').textContent = 'Order request ' + payload.ref;
        confirmArea.querySelector('[data-confirm-email]').textContent = payload.customer.email;
        var text = orderText(payload);
        var pre = confirmArea.querySelector('[data-order-copy]');
        pre.textContent = text;
        var mailto = 'mailto:' + EMAIL +
          '?subject=' + encodeURIComponent('Crystal order request ' + payload.ref) +
          '&body=' + encodeURIComponent(text.slice(0, 1800));
        var mailLink = confirmArea.querySelector('[data-mailto]');
        if (mailLink) mailLink.href = mailto;
        var copyBtn = confirmArea.querySelector('[data-copy-order]');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            var done = function () {
              copyBtn.textContent = 'Copied \u2713';
              setTimeout(function () { copyBtn.textContent = 'Copy order'; }, 2000);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).then(done, done);
            } else {
              var range = document.createRange();
              range.selectNodeContents(pre);
              var sel = window.getSelection();
              sel.removeAllRanges();
              sel.addRange(range);
              done();
            }
          });
        }
        if (emailed) {
          confirmArea.querySelector('[data-confirm-lead]').textContent =
            'Your request is in. I\u2019ll reply within one business day to confirm availability and send a secure payment link.';
          var mailWrap = confirmArea.querySelector('[data-mail-fallback]');
          if (mailWrap) mailWrap.hidden = true;
        } else {
          confirmArea.querySelector('[data-confirm-lead]').textContent =
            'Thank you \u2014 your order is ready to send. Your email app should open with everything filled in; if it doesn\u2019t, use the button below.';
        }
        confirmArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
        confirmArea.querySelector('h1').focus();
      }
      announce('Order request ' + payload.ref + ' is ready.');
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!products || form.dataset.soldout === 'true') return;

      var payload = collect();
      var errors = validate(payload);
      showErrors(errors);
      if (errors.length) return;

      var cart = readCart();
      payload.items = Object.keys(cart).map(function (slug) {
        var p = products[slug];
        return { slug: slug, name: p.name, qty: cart[slug], price: p.price };
      });
      payload.subtotal = parseInt(form.dataset.subtotal || '0', 10);
      payload.shipping = parseInt(form.dataset.shipping || '0', 10);
      payload.total = parseInt(form.dataset.total || '0', 10);

      var submitBtn = form.querySelector('[type="submit"]');
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Sending\u2026'; }

      var done = function (emailed) {
        try {
          window.localStorage.setItem('shalo_last_order', JSON.stringify(payload));
          window.localStorage.setItem(CART_KEY, '{}');
        } catch (e) { /* ignore */ }
        syncBadge();
        showConfirmation(payload, emailed);
        if (!emailed) {
          var mailto = 'mailto:' + EMAIL +
            '?subject=' + encodeURIComponent('Crystal order request ' + payload.ref) +
            '&body=' + encodeURIComponent(orderText(payload).slice(0, 1800));
          window.setTimeout(function () { window.location.href = mailto; }, 600);
        }
      };

      if (CFG.mode === 'stripe') {
        fetch(CFG.stripeEndpoint || '/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: payload.items })
        }).then(function (res) { return res.json(); }).then(function (data) {
          if (data && data.url) { window.location.href = data.url; return; }
          throw new Error((data && data.error) || 'checkout unavailable');
        }).catch(function () {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Place order request'; }
          var box = form.querySelector('[data-error-summary]');
          if (box) {
            box.hidden = false;
            box.innerHTML = '';
            box.appendChild(el('h2', { text: 'Online payment is not switched on yet' }));
            box.appendChild(el('p', { text: 'Please use the order request instead \u2014 I\u2019ll send you a secure payment link with your confirmation.' }));
          }
          form.setAttribute('data-fallback', 'true');
        });
        return;
      }

      // Default: order-request. Try the email endpoint; fall back to the customer's
      // own mail app when the endpoint is not configured on this host.
      var endpoint = CFG.orderEndpoint;
      var finish = function (emailed) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Place order request'; }
        done(emailed);
      };
      if (!endpoint) { finish(false); return; }

      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) { return res.json().catch(function () { return {}; }); })
        .then(function (data) { finish(Boolean(data && data.emailed)); })
        .catch(function () { finish(false); });
    });
  }

  /* --------------------------------------------------------------- bootstrap */
  function start() {
    syncBadge();
    wireAddButtons();
    initFilters();
    initProductPage();
    initCartPage();
    initCheckoutPage();

    // Keep the cart in step across tabs.
    window.addEventListener('storage', function (event) {
      if (event.key !== CART_KEY) return;
      syncBadge();
      var cartRoot = document.querySelector('[data-cart-root]');
      if (cartRoot) window.location.reload();
    });

    var dismiss = document.querySelector('[data-dismiss-announce]');
    if (dismiss) {
      dismiss.addEventListener('click', function () {
        var bar = document.getElementById('announceBar');
        if (bar) bar.hidden = true;
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
