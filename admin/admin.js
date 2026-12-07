/* Sacred HaLo — crystal inventory back office. */
(function () {
  'use strict';

  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  var state = {
    products: [],
    photos: [],
    editingId: null,
    deleteTarget: null,
    pending: null
  };

  var views = {
    setup: $('#setup-view'),
    login: $('#login-view'),
    list: $('#list-view'),
    form: $('#form-view')
  };

  function show(name) {
    Object.keys(views).forEach(function (key) {
      if (views[key]) views[key].hidden = key !== name;
    });
    $('#logout').hidden = name !== 'list' && name !== 'form';
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ------------------------------------------------------------------ api */
  async function api(path, options) {
    var response = await fetch(path, Object.assign({ cache: 'no-store', headers: { 'Content-Type': 'application/json' } }, options || {}));
    var data = {};
    try { data = await response.json(); } catch (error) { data = {}; }
    if (!response.ok) {
      var err = new Error(data.error || 'request_failed');
      err.status = response.status;
      throw err;
    }
    return data;
  }

  /* Saves run one at a time: two edits in flight at once could each start from
     the same copy of the catalogue and the second would undo the first. */
  var writeQueue = Promise.resolve();
  function save(payload) {
    var run = writeQueue.then(function () {
      return api('/api/admin', { method: 'POST', body: JSON.stringify(payload) });
    });
    writeQueue = run.then(function () {}, function () {});
    return run;
  }

  function toast(message) {
    var node = $('#toast');
    node.textContent = message;
    node.hidden = false;
    requestAnimationFrame(function () { node.classList.add('is-visible'); });
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () {
      node.classList.remove('is-visible');
      setTimeout(function () { node.hidden = true; }, 300);
    }, 2600);
  }

  function announce(message) {
    var live = $('[data-live]');
    if (live) live.textContent = message;
  }

  /* ----------------------------------------------------------------- boot */
  async function boot() {
    var session;
    try {
      session = await api('/api/admin?action=session');
    } catch (error) {
      show('login');
      $('#login-error').textContent = 'The shop API is not reachable right now.';
      return;
    }
    if (!session.configured) { show('setup'); return; }
    if (session.authenticated) {
      await enterApp();
    } else {
      show('login');
      $('#password').focus();
    }
  }

  async function enterApp() {
    await loadList();
    show('list');
  }

  /* ----------------------------------------------------------------- login */
  $('#login-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = $('#login-submit');
    var error = $('#login-error');
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
      await api('/api/admin', {
        method: 'POST',
        body: JSON.stringify({ action: 'login', password: $('#password').value })
      });
      $('#password').value = '';
      await enterApp();
    } catch (err) {
      error.textContent = err.status === 401 ? 'That password isn’t right. Try again.' : 'Could not sign in just now.';
      $('#password').select();
    } finally {
      button.disabled = false;
      button.textContent = 'Open inventory';
    }
  });

  $('#logout').addEventListener('click', async function () {
    try { await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }); } catch (error) { /* ignore */ }
    state.products = [];
    show('login');
    $('#password').focus();
  });

  /* ------------------------------------------------------------------ list */
  async function loadList() {
    var data = await api('/api/admin?action=list');
    state.products = data.products || [];
    renderList();
  }

  function renderList() {
    var root = $('#products');
    root.innerHTML = '';
    loadPayments();

    var count = state.products.length;
    $('#count').textContent = count === 1 ? '1 crystal in the shop' : count + ' crystals in the shop';
    $('#empty').hidden = count !== 0;

    var soldOut = state.products.filter(function (product) { return product.in_stock === false; }).length;
    var purge = $('#purge');
    if (purge) {
      purge.hidden = soldOut === 0;
      purge.textContent = soldOut === 1 ? 'Remove 1 sold-out piece' : 'Remove ' + soldOut + ' sold-out pieces';
      purge.onclick = function () { askPurge(soldOut); };
    }

    state.products.forEach(function (product) {
      root.appendChild(row(product));
    });
  }

  function toneFor(stone) {
    var key = String(stone || '').toLowerCase();
    var map = {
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
    if (map[key]) return map[key];
    var hash = 0;
    for (var i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 360;
    return ['hsl(' + hash + ', 18%, 88%)', 'hsl(' + hash + ', 14%, 70%)'];
  }

  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'text') node.textContent = attrs[key];
        else if (key === 'className') node.className = attrs[key];
        else if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, attrs[key]);
      });
    }
    (kids || []).forEach(function (kid) { if (kid) node.appendChild(kid); });
    return node;
  }

  function thumb(product) {
    var wrap = el('div', { className: 'adm-thumb' });
    if (product.images && product.images[0]) {
      wrap.appendChild(el('img', { src: product.images[0], alt: '', loading: 'lazy' }));
    } else {
      var tones = toneFor(product.stone);
      var tile = el('div', { className: 'adm-tile', 'aria-hidden': 'true', text: '✦' });
      tile.style.background = 'linear-gradient(145deg, ' + tones[0] + ', ' + tones[1] + ')';
      wrap.appendChild(tile);
    }
    return wrap;
  }

  function row(product) {
    var article = el('article', {
      className: 'adm-row' + (product.in_stock === false ? ' adm-row--soldout' : ''),
      'data-id': product.id
    });

    var meta = el('div', null, [
      el('h2', { className: 'adm-row__name', text: product.name }),
      el('p', { className: 'adm-row__meta', text: [product.stone, product.form].filter(Boolean).join(' · ') }),
      el('p', { className: 'adm-row__price', text: money.format(Number(product.price) || 0) })
    ]);

    var toggle = el('input', { type: 'checkbox', 'data-stock': product.id });
    toggle.checked = product.in_stock !== false;
    toggle.addEventListener('change', function () { setStock(product, toggle); });

    var switchWrap = el('label', { className: 'adm-switch' }, [
      toggle,
      el('span', { className: 'adm-switch__track', 'aria-hidden': 'true' }, [el('span', { className: 'adm-switch__dot' })]),
      el('span', { className: 'adm-switch__text' }, [
        el('strong', { text: product.in_stock === false ? 'Sold out' : 'In stock' })
      ])
    ]);

    var actions = el('div', { className: 'adm-row__actions' }, [switchWrap, rowMenu(product)]);

    article.appendChild(thumb(product));
    article.appendChild(meta);
    article.appendChild(actions);

    if (product.images && product.images[0]) {
      article.querySelector('.adm-thumb').setAttribute('aria-hidden', 'true');
    }
    return article;
  }

  function rowMenu(product) {
    var details = el('details', { className: 'adm-menu' });
    details.appendChild(el('summary', { 'aria-label': 'More actions for ' + product.name }, [
      el('span', { 'aria-hidden': 'true', className: 'adm-menu__dots', text: '⋯' })
    ]));

    var list = el('ul', { className: 'adm-menu__list' });
    var edit = el('button', { type: 'button', text: 'Edit' });
    edit.addEventListener('click', function () { details.open = false; openForm(product); });
    var remove = el('button', { type: 'button', className: 'adm-menu__danger', text: 'Remove' });
    remove.addEventListener('click', function () { details.open = false; askDelete(product); });

    list.appendChild(el('li', null, [edit]));
    list.appendChild(el('li', null, [remove]));
    details.appendChild(list);

    details.addEventListener('toggle', function () {
      if (!details.open) return;
      document.querySelectorAll('.adm-menu[open]').forEach(function (other) {
        if (other !== details) other.open = false;
      });
    });
    return details;
  }

  async function setStock(product, input) {
    var next = input.checked;
    var label = input.closest('.adm-switch').querySelector('strong');
    label.textContent = next ? 'In stock' : 'Sold out';
    try {
      var result = await save({
        action: 'save',
        product: Object.assign({}, product, { in_stock: next }),
        images: product.images || []
      });
      var index = state.products.findIndex(function (item) { return item.id === product.id; });
      if (index !== -1) state.products[index] = result.product;
      var article = input.closest('.adm-row');
      if (article) article.classList.toggle('adm-row--soldout', !next);
      toast(next ? 'Saved — back in the shop' : 'Saved — marked sold out');
      announce(product.name + (next ? ' is in stock.' : ' is sold out.'));
    } catch (error) {
      input.checked = !next;
      label.textContent = !next ? 'In stock' : 'Sold out';
      toast(error && error.message === 'save_not_persisted' ? 'Not saved — toggle it again' : 'Could not save that change');
    }
  }

  /* -------------------------------------------------------------- payments */
  function paintPayments(stripe) {
    var state = $('#pay-state');
    var clear = $('#pay-clear');
    var key = $('#pay-key');
    if (!state) return;

    var on = Boolean(stripe && stripe.configured);
    state.textContent = on
      ? (stripe.mode === 'live' ? 'On · live' : 'On · test mode')
      : 'Off · order requests';
    state.classList.toggle('is-on', on);
    if (clear) clear.hidden = !on;
    if (key) {
      key.value = '';
      key.placeholder = on ? (stripe.masked || 'Key saved') : 'sk_live_…';
    }
  }

  async function loadPayments() {
    var card = $('#payments-card');
    if (!card) return;
    card.hidden = false;
    try {
      var data = await api('/api/admin?action=payments');
      paintPayments(data.stripe);
    } catch (error) {
      paintPayments(null);
    }
  }

  async function savePaymentKey(value) {
    var error = $('#pay-error');
    var button = $('#pay-save');
    if (error) error.textContent = '';
    if (button) { button.disabled = true; button.textContent = 'Saving…'; }
    try {
      var data = await api('/api/admin', {
        method: 'POST',
        body: JSON.stringify({ action: 'save_payment', stripeSecretKey: value })
      });
      paintPayments(data.stripe);
      toast(data.stripe.configured ? 'Card payments are on' : 'Card payments are off');
      announce(data.stripe.configured ? 'Card payments switched on.' : 'Card payments switched off.');
    } catch (err) {
      if (error) {
        error.textContent = err.message === 'bad_stripe_key'
          ? 'That does not look like a Stripe secret key — it should start with sk_test_ or sk_live_.'
          : 'Could not save the key just now. Try again.';
      }
    } finally {
      if (button) { button.disabled = false; button.textContent = 'Save key'; }
    }
  }

  (function wirePayments() {
    var form = $('#pay-form');
    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var value = ($('#pay-key').value || '').trim();
      if (!value) {
        $('#pay-error').textContent = 'Paste the key first — or use Turn card payments off.';
        return;
      }
      savePaymentKey(value);
    });
    var clear = $('#pay-clear');
    if (clear) clear.addEventListener('click', function () { savePaymentKey(''); });
  })();

  /* ------------------------------------------------------------------ form */
  function openForm(product) {
    state.editingId = product ? product.id : null;
    state.photos = product && product.images ? product.images.map(function (url) { return { url: url }; }) : [];

    $('#form-title').textContent = product ? 'Edit ' + product.name : 'Add a crystal';
    $('#product-id').value = product ? product.id : '';
    $('#f-name').value = product ? product.name : '';
    $('#f-price').value = product ? Number(product.price).toFixed(2) : '';
    $('#f-form').value = product ? product.form : 'Tumbles';
    $('#f-stone').value = product ? product.stone : '';
    $('#f-size').value = product ? product.size || '' : '';
    $('#f-origin').value = product ? product.origin || '' : '';
    $('#f-summary').value = product ? product.summary || '' : '';
    $('#f-description').value = product ? product.description || '' : '';
    $('#f-intention').value = product ? product.intention || '' : '';
    $('#f-badge').value = product ? product.badge || '' : '';
    $('#f-in-stock').checked = product ? product.in_stock !== false : true;
    $('#f-featured').checked = product ? product.featured === true : false;

    $('#form-error').textContent = '';
    var more = $('#more-details');
    if (more) more.open = false;
    renderPhotos();
    show('form');
    $('#f-name').focus();
  }

  function renderPhotos() {
    var root = $('#photos');
    root.innerHTML = '';
    state.photos.forEach(function (photo, index) {
      var image = el('img', { src: photo.preview || photo.url, alt: 'Photo ' + (index + 1) });
      var remove = el('button', {
        type: 'button',
        className: 'adm-photo__remove',
        'aria-label': 'Remove photo ' + (index + 1),
        text: '×'
      });
      remove.addEventListener('click', function () {
        state.photos.splice(index, 1);
        renderPhotos();
      });
      var wrap = el('div', { className: 'adm-photo' + (index === 0 ? ' adm-photo--first' : '') }, [image, remove]);
      root.appendChild(wrap);
    });
  }

  $('#photo-input').addEventListener('change', async function (event) {
    var files = Array.prototype.slice.call(event.target.files || []);
    event.target.value = '';
    for (var i = 0; i < files.length; i++) {
      if (state.photos.length >= 6) { toast('Six photos is the most per piece'); break; }
      var file = files[i];
      if (!/^image\//.test(file.type)) continue;
      if (file.size > 14 * 1024 * 1024) { toast('That photo is too large — try another'); continue; }
      try {
        var data = await compress(file);
        state.photos.push({ data: data, preview: data });
        renderPhotos();
      } catch (error) {
        toast('Could not read that photo');
      }
    }
  });

  function compress(file) {
    return new Promise(function (resolve, reject) {
      var objectUrl = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () {
        var max = 1600;
        var scale = Math.min(1, max / Math.max(image.width, image.height));
        var width = Math.max(1, Math.round(image.width * scale));
        var height = Math.max(1, Math.round(image.height * scale));
        var canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        var context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        URL.revokeObjectURL(objectUrl);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('bad_image'));
      };
      image.src = objectUrl;
    });
  }

  $('#crystal-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var error = $('#form-error');
    var button = $('#save');
    error.textContent = '';

    var name = $('#f-name').value.trim();
    var price = parseFloat($('#f-price').value);
    if (!name) { error.textContent = 'Give the crystal a name.'; $('#f-name').focus(); return; }
    if (!Number.isFinite(price) || price <= 0) { error.textContent = 'Add a price above zero.'; $('#f-price').focus(); return; }

    var product = {
      id: $('#product-id').value || undefined,
      name: name,
      price: price,
      form: $('#f-form').value,
      stone: $('#f-stone').value.trim(),
      size: $('#f-size').value.trim(),
      origin: $('#f-origin').value.trim(),
      summary: $('#f-summary').value.trim(),
      description: $('#f-description').value.trim(),
      intention: $('#f-intention').value.trim(),
      badge: $('#f-badge').value.trim(),
      in_stock: $('#f-in-stock').checked,
      featured: $('#f-featured').checked
    };

    var images = state.photos.map(function (photo) {
      return photo.url ? { url: photo.url } : { data: photo.data };
    });

    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      var result = await save({ action: 'save', product: product, images: images });
      await loadList();
      show('list');
      toast(state.editingId ? 'Saved' : 'Added to the shop');
      announce(result.product.name + ' saved.');
      var saved = $('#products').querySelector('[data-id="' + result.product.id + '"]');
      if (saved) saved.scrollIntoView({ block: 'center', behavior: 'smooth' });
      state.editingId = null;
    } catch (err) {
      if (err.message === 'save_not_persisted') {
        error.textContent = 'That didn’t reach the shop just now — press Save crystal once more.';
      } else if (err.message === 'storage_error') {
        error.textContent = 'Could not save. The store is not responding — try again in a moment.';
      } else {
        error.textContent = 'Could not save. Try again.';
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Save crystal';
    }
  });

  $('#add').addEventListener('click', function () { openForm(null); });
  $('#empty-add').addEventListener('click', function () { openForm(null); });
  $('#back').addEventListener('click', function () { show('list'); });
  $('#cancel').addEventListener('click', function () { show('list'); });

  /* ----------------------------------------------------------------- modal */
  function openModal(title, body, label) {
    $('#modal-title').textContent = title;
    $('#modal-body').textContent = body;
    $('#modal-confirm').textContent = label;
    $('#modal').hidden = false;
    $('#modal-cancel').focus();
  }

  function askDelete(product) {
    state.deleteTarget = product;
    state.pending = 'delete';
    openModal(
      'Remove this crystal?',
      '“' + product.name + '” disappears from the shop straight away. This can’t be undone.',
      'Remove'
    );
  }

  function askPurge(count) {
    state.deleteTarget = null;
    state.pending = 'purge';
    openModal(
      count === 1 ? 'Remove the sold-out piece?' : 'Remove the ' + count + ' sold-out pieces?',
      'They disappear from the shop and from this list. Anything still in stock stays. This can’t be undone.',
      count === 1 ? 'Remove it' : 'Remove them'
    );
  }

  function closeModal() {
    $('#modal').hidden = true;
    state.deleteTarget = null;
    state.pending = null;
  }

  $('#modal-cancel').addEventListener('click', closeModal);

  $('#modal-confirm').addEventListener('click', async function () {
    var product = state.deleteTarget;
    var purging = state.pending === 'purge';
    if (!product && !purging) return;

    var button = $('#modal-confirm');
    var label = button.textContent;
    button.disabled = true;
    button.textContent = 'Removing…';
    try {
      if (purging) {
        var result = await save({ action: 'purge_sold_out' });
        await loadList();
        closeModal();
        toast(result.removed === 1 ? 'Removed 1 piece' : 'Removed ' + result.removed + ' pieces');
        announce(result.removed + ' sold-out pieces removed.');
      } else {
        await save({ action: 'delete', id: product.id });
        state.products = state.products.filter(function (item) { return item.id !== product.id; });
        renderList();
        closeModal();
        toast('Removed');
        announce(product.name + ' removed.');
      }
    } catch (error) {
      toast(purging ? 'Could not remove those just now' : 'Could not remove that piece');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });

  document.addEventListener('click', function (event) {
    if (event.target.closest('.adm-menu')) return;
    document.querySelectorAll('.adm-menu[open]').forEach(function (menu) { menu.open = false; });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !$('#modal').hidden) closeModal();
  });

  $('#modal').addEventListener('click', function (event) {
    if (event.target === $('#modal')) closeModal();
  });

  boot();
})();
