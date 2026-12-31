// Page controller for /forgot-password.html

import { requestPasswordReset } from './auth.js';
import { hideAlert, setButtonLoading, showAlert } from './ui.js';

const form = document.getElementById('forgot-form');
const alertBox = document.getElementById('forgot-alert');
const submitBtn = document.getElementById('forgot-submit');

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const email = document.getElementById('email').value.trim();
  if (!email || !email.includes('@')) {
    showAlert(alertBox, 'Please enter a valid email address.', 'error');
    return;
  }

  setButtonLoading(submitBtn, true, 'Sending...');
  try {
    await requestPasswordReset(email);
    showAlert(
      alertBox,
      'If an account exists for that email address, a password reset link has been sent. Please check your inbox and spam folder.',
      'success'
    );
    form.reset();
  } catch {
    // Still show neutral success message to avoid leaking account existence
    showAlert(
      alertBox,
      'If an account exists for that email address, a password reset link has been sent. Please check your inbox and spam folder.',
      'success'
    );
  } finally {
    setButtonLoading(submitBtn, false);
  }
});
