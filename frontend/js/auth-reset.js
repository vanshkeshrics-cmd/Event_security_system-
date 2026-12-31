// Page controller for /reset-password.html

import { resetPasswordWithToken } from './auth.js';
import { hideAlert, setButtonLoading, showAlert } from './ui.js';

const form = document.getElementById('reset-form');
const alertBox = document.getElementById('reset-alert');
const submitBtn = document.getElementById('reset-submit');

const params = new URLSearchParams(window.location.search);
const token = params.get('token');
const urlError = params.get('error');

if (urlError || !token) {
  form.classList.add('hidden');
  showAlert(
    alertBox,
    'This password reset link is missing, invalid, or has expired. Please request a new reset link.',
    'error'
  );
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const newPassword = document.getElementById('new-password').value;
  const confirmPassword = document.getElementById('confirm-password').value;

  if (newPassword.length < 8) {
    showAlert(alertBox, 'Password must be at least 8 characters long.', 'error');
    return;
  }
  if (newPassword !== confirmPassword) {
    showAlert(alertBox, 'Passwords do not match.', 'error');
    return;
  }

  setButtonLoading(submitBtn, true, 'Updating...');
  try {
    await resetPasswordWithToken({ token, newPassword });
    form.classList.add('hidden');
    showAlert(alertBox, 'Your password has been updated. You can now sign in with your new password.', 'success');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to reset password. Please request a new link.', 'error');
    setButtonLoading(submitBtn, false);
  }
});
