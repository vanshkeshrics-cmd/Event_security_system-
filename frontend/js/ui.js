// Shared UI helpers — always escape untrusted text before rendering HTML (XSS protection).

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function showAlert(element, message, variant = 'info') {
  if (!element) return;
  element.className = `alert alert-${variant}`;
  element.textContent = message;
  element.classList.remove('hidden');
}

export function hideAlert(element) {
  if (!element) return;
  element.textContent = '';
  element.classList.add('hidden');
}

export function setButtonLoading(button, isLoading, loadingText = 'Please wait...') {
  if (!button) return;
  if (isLoading) {
    if (!button.dataset.defaultLabel) {
      button.dataset.defaultLabel = button.textContent;
    }
    button.disabled = true;
    button.textContent = loadingText;
  } else {
    button.disabled = false;
    if (button.dataset.defaultLabel) {
      button.textContent = button.dataset.defaultLabel;
    }
  }
}
