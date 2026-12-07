(() => {
  const { CMS, h, createClass } = window;
  const list = CMS.getWidget('list');
  const categories = ['Tumbles', 'Towers & Points', 'Palm Stones', 'Spheres', 'Crystal Bracelets'];
  const steps = [
    ['name', 'What’s the name of the crystal?'],
    ['price', 'How much does it cost in dollars?'],
    ['form', 'What type of piece is it?'],
    ['stone', 'What kind of stone is it?'],
    ['size', 'How big is it? Use “Not measured” if you don’t know yet.'],
    ['origin', 'Where is it from? Use “Unknown” if you’re not sure.'],
    ['intention', 'What short line should go with it? For example, “For a quiet moment.”'],
  ];
  const priceOf = text => /^(?:\d+)(?:\.\d{1,2})?$/.test(text) && Number.isFinite(Number(text)) && Number(text) >= 1 ? Number(text) : null;

  function fromMessage(text) {
    const [name, price = '', ...rest] = text.split(',').map(part => part.trim());
    const stock = rest.join(' ').toLowerCase();
    const form = categories.find((item, index) => [ /\btumbles?\b/i, /\b(?:towers?|points?)\b/i, /\bpalm stones?\b/i, /\bspheres?\b/i, /\bbracelets?\b/i ][index].test(name));
    return {
      name, price: priceOf(price.replace(/^\$\s*/, '')), form,
      in_stock: !/\b(?:sold out|out of stock|(?:0|zero|none)\s+(?:available|left))\b/.test(stock),
    };
  }

  const InventoryHelper = createClass({
    getInitialState() { return { mode: '', draft: {}, answer: '', error: '', notice: '' }; },
    start(mode) { this.setState({ mode, draft: {}, answer: '', error: '', notice: '' }); },
    submit() {
      const { mode, draft, answer } = this.state;
      const text = answer.trim();
      if (!text) return this.setState({ error: 'Enter an answer first.' });
      if (mode === 'quick') return this.setState({ mode: 'guide', draft: fromMessage(text), answer: '', error: '' });
      const [key] = steps.find(([field]) => !draft[field]);
      const value = key === 'price' ? priceOf(text.replace(/^\$\s*/, '')) : text;
      if (value === null) return this.setState({ error: 'Enter a price of at least $1, such as 28 or 28.50.' });
      this.setState({ draft: { ...draft, [key]: value }, answer: '', error: '' });
    },
    add() {
      const { draft } = this.state;
      const { field, value, onChange } = this.props;
      const items = value || field.get('fields').clear();
      const slug = value => String(value || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const link = slug(draft.name);
      if (!link || items.some(item => (item.get('slug') || slug(item.get('name'))) === link)) {
        return this.setState({ error: 'Choose a different name so this crystal has its own link.' });
      }
      onChange(items.unshift(field.clear().merge({
        ...draft, slug: link, summary: `${draft.name} from Sacred HaLo.`, description: `A ${draft.stone} piece from the Sacred HaLo crystal collection.`,
        in_stock: draft.in_stock !== false,
      })));
      this.setState({ mode: '', draft: {}, answer: '', error: '', notice: 'Draft added at the top of Products. Open it to add your photo and finish the details, then use Save—not Publish.' });
    },
    render() {
      const { mode, draft, answer, error, notice } = this.state;
      const step = steps.find(([key]) => !draft[key]);
      const quick = mode === 'quick';
      const prompt = quick ? 'Describe your crystal in one line.' : step?.[1];
      const update = event => this.setState({ answer: event.target.value, error: '' });
      const submit = event => { if (event.key === 'Enter') { event.preventDefault(); this.submit(); } };
      const button = (label, action) => h('button', { type: 'button', onClick: action, style: { margin: '4px', padding: '8px 12px', cursor: 'pointer' } }, label);
      return h('div', null,
        h('section', { style: { padding: '16px', marginBottom: '14px', background: '#fff7fa', border: '1px solid #c79aaa', borderRadius: '8px', color: '#35232b' } },
          h('strong', null, 'Add a crystal with help'),
          h('p', null, 'Start a draft. Nothing is published by this helper.'),
          button('Draft from a message', () => this.start('quick')),
          button('Ask me one question at a time', () => this.start('guide')),
          h(window.ShopPhotoEditor),
          notice && h('p', { role: 'status' }, notice),
          mode && prompt && h('div', null,
            h('label', { htmlFor: 'inventory-helper-answer', style: { display: 'block', marginTop: '10px' } }, prompt),
            !quick && step[0] === 'form' ? h('select', { id: 'inventory-helper-answer', value: answer, onChange: update }, h('option', { value: '' }, 'Choose a type'), ...categories.map(form => h('option', { key: form, value: form }, form))) : h('input', { id: 'inventory-helper-answer', type: 'text', value: answer, onChange: update, onKeyDown: submit, placeholder: quick ? 'Amethyst tower, $28, one available' : '', style: { padding: '8px', width: 'min(100%, 360px)' } }),
            button('Next', this.submit)),
          mode && !prompt && h('div', null,
            h('p', null, `${draft.name} · $${draft.price.toFixed(2)} · ${draft.form} · ${draft.stone} · ${draft.in_stock === false ? 'Sold out' : 'In stock'}`),
            h('p', null, 'You can add a photo and edit the draft before saving. Stock is tracked as in stock or sold out, not by quantity.'),
            button('Add to draft', this.add),
            button('Start over', () => this.start('guide'))),
          error && h('p', { role: 'alert' }, error)),
        h(list.control, { ...this.props, field: this.props.field.set('widget', 'list') }));
    },
  });

  CMS.registerWidget('inventory-helper', InventoryHelper, list.preview, list.schema);
  CMS.init();
})();
