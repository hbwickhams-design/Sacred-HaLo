document.querySelectorAll('[data-gallery-name]').forEach(gallery => {
  const main = gallery.querySelector('[data-gallery-main]');
  const links = [...gallery.querySelectorAll('[data-gallery-photo]')];
  links.forEach((link, index) => link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    main.src = link.href;
    main.alt = `${gallery.dataset.galleryName} — photo ${index + 1}`;
    links.forEach(item => item.removeAttribute('aria-current'));
    link.setAttribute('aria-current', 'true');
  }));
});
