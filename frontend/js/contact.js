// Small CSP-safe helper for copying the official support email on /contact.html

const copyBtn = document.getElementById('copy-email-btn');
const email = 'sportikasecurity@gmail.com';

copyBtn?.addEventListener('click', async () => {
  const defaultLabel = copyBtn.dataset.defaultLabel || copyBtn.textContent;
  copyBtn.dataset.defaultLabel = defaultLabel;

  try {
    await navigator.clipboard.writeText(email);
    copyBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyBtn.textContent = defaultLabel;
    }, 2000);
  } catch {
    copyBtn.textContent = email;
  }
});
