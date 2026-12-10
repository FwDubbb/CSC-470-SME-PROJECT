// Show a confirmation briefly, but keep error messages visible for troubleshooting.
export function createFlashMessage(element, {
  durationMs = 5000,
  fadeMs = 350,
  schedule = setTimeout,
  cancel = clearTimeout,
  dismissibleError = () => false,
  makeDismissButton = () => document.createElement('button'),
} = {}) {
  let fadeTimer = null;
  let dismissTimer = null;

  return function showMessage(text, error = false) {
    if (fadeTimer !== null) cancel(fadeTimer);
    if (dismissTimer !== null) cancel(dismissTimer);
    fadeTimer = dismissTimer = null;

    element.className = error ? 'error' : '';
    element.textContent = text;
    if (text && error && dismissibleError(text)) {
      const button = makeDismissButton();
      button.type = 'button';
      button.className = 'notice-dismiss';
      button.textContent = '×';
      button.setAttribute('aria-label', 'Dismiss warning');
      button.addEventListener('click', () => showMessage(''));
      element.classList.add('is-dismissible');
      element.append(button);
    }
    if (!text || error) return;

    fadeTimer = schedule(() => {
      element.classList.add('is-fading');
      fadeTimer = null;
    }, Math.max(0, durationMs - fadeMs));
    dismissTimer = schedule(() => {
      element.textContent = '';
      element.className = '';
      dismissTimer = null;
    }, durationMs);
  };
}
