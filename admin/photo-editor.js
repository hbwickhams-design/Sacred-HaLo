(() => {
  const { h, createClass } = window;
  const SIZE = 1600;
  window.ShopPhotoEditor = createClass({
    getInitialState() { return { image: null, brightness: 100, zoom: 100, x: 50, y: 50, crop: true, error: '' }; },
    clearUrl() { if (this.sourceUrl) URL.revokeObjectURL(this.sourceUrl); this.sourceUrl = null; },
    componentWillUnmount() { this.clearUrl(); },
    componentDidUpdate() { if (this.state.image && this.canvas) this.draw(this.canvas, 320); },
    load(event) {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      this.clearUrl();
      this.setState({ ...this.getInitialState() });
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 25 * 1024 * 1024) {
        return this.setState({ error: 'Choose a JPG, PNG, or WebP photo under 25 MB.' });
      }
      const image = new Image();
      const url = this.sourceUrl = URL.createObjectURL(file);
      image.onload = () => {
        if (this.sourceUrl !== url) return;
        this.clearUrl();
        if (image.naturalWidth * image.naturalHeight > 60e6) return this.setState({ error: 'This photo is too large. Choose a smaller copy.' });
        this.setState({ image });
      };
      image.onerror = () => {
        if (this.sourceUrl !== url) return;
        this.clearUrl();
        this.setState({ error: 'Couldn’t open that photo. Try saving it as a JPG first.' });
      };
      image.src = url;
    },
    draw(canvas, limit) {
      const { image, brightness, zoom, x, y, crop } = this.state;
      const w = image.naturalWidth, h = image.naturalHeight;
      const sw = crop ? Math.min(w, h * 0.8) * 100 / zoom : w;
      const sh = crop ? sw / 0.8 : h;
      const scale = Math.min(1, limit / Math.max(sw, sh));
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.filter = `brightness(${brightness}%)`;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, (w - sw) * x / 100, (h - sh) * y / 100, sw, sh, 0, 0, canvas.width, canvas.height);
    },
    download() {
      const canvas = document.createElement('canvas');
      this.draw(canvas, SIZE);
      canvas.toBlob(blob => {
        if (!blob) return this.setState({ error: 'Couldn’t make the edited copy. Try another photo.' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `crystal-photo-${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/jpeg', 0.86);
    },
    render() {
      const slider = (key, label, min, max) => h('label', { style: { display: 'block', marginTop: '6px' } },
        label, ' ', h('input', { type: 'range', min, max, value: this.state[key], onChange: e => this.setState({ [key]: Number(e.target.value) }) }));
      return h('details', { style: { margin: '12px 0', padding: '10px', border: '1px solid #c79aaa', borderRadius: '6px' } },
        h('summary', { style: { cursor: 'pointer' } }, 'Edit a product photo'),
        h('p', null, 'Crop for the shop, adjust the light, and download a smaller copy. Your original stays unchanged.'),
        h('label', null, 'Choose a photo ', h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', onChange: this.load })),
        this.state.error && h('p', { role: 'alert' }, this.state.error),
        this.state.image && h('div', null,
          h('canvas', { ref: canvas => { this.canvas = canvas; }, role: 'img', 'aria-label': 'Edited product photo preview', style: { display: 'block', maxWidth: '100%', marginTop: '10px' } }),
          h('label', null, h('input', { type: 'checkbox', checked: this.state.crop, onChange: e => this.setState({ crop: e.target.checked }) }), ' Crop to shop portrait (4:5)'),
          slider('brightness', 'Brightness', 75, 125),
          this.state.crop && slider('zoom', 'Zoom', 100, 200),
          this.state.crop && slider('x', 'Move crop left / right', 0, 100),
          this.state.crop && slider('y', 'Move crop up / down', 0, 100),
          h('button', { type: 'button', onClick: this.download, style: { padding: '8px', marginTop: '8px' } }, 'Download shop-ready photo'),
          h('p', null, 'In your draft, upload the downloaded copy under Cover photo or Extra photos. Editing here doesn’t upload or publish anything.')));
    },
  });
})();
