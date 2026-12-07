(() => {
  // Ordinary visitors don't load the sign-in widget or see a prompt.
  if (!/^#(?:invite_token|recovery_token|confirmation_token|email_change_token)=.+/.test(window.location.hash)) return;

  const widget = document.createElement('script');
  widget.src = 'https://identity.netlify.com/v1/netlify-identity-widget.js';
  document.head.appendChild(widget);
})();
