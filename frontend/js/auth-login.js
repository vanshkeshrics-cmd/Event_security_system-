// Page controller for /login.html

import {
  bootstrapInitialAdmin,
  fetchCurrentProfile,
  getPortalUrlForRole,
  signInWithEmail,
  signOut,
} from './auth.js';
import { hideAlert, setButtonLoading, showAlert } from './ui.js';

const form = document.getElementById('login-form');
const alertBox = document.getElementById('auth-alert');
const submitBtn = document.getElementById('login-submit');
const bootstrapPanel = document.getElementById('bootstrap-panel');
const bootstrapBtn = document.getElementById('bootstrap-btn');
const logoutBtn = document.getElementById('logout-btn');

const params = new URLSearchParams(window.location.search);
if (params.get('reason') === 'session_expired') {
  showAlert(
    alertBox,
    'Your 10-minute session expired for security. Please sign in again.',
    'info'
  );
}

function redirectToPortal(role) {
  const target = getPortalUrlForRole(role);
  if (!target) {
    showAlert(alertBox, 'Your account role is not recognized. Please contact the Admin.', 'error');
    return;
  }
  window.location.assign(target);
}

async function resolveProfileAndRoute() {
  const profileState = await fetchCurrentProfile();
  if (profileState?.provisioned && profileState.user?.role) {
    redirectToPortal(profileState.user.role);
    return;
  }

  if (profileState?.canBootstrapAdmin) {
    form.classList.add('hidden');
    bootstrapPanel.classList.remove('hidden');
    hideAlert(alertBox);
    return;
  }

  showAlert(
    alertBox,
    'Signed in, but your SPORTIKA profile has not been assigned yet. Please contact the Admin.',
    'warning'
  );
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const rememberMe = document.getElementById('remember-me').checked;

  if (!email || !password) {
    showAlert(alertBox, 'Please enter both your email address and password.', 'error');
    return;
  }

  setButtonLoading(submitBtn, true, 'Signing in...');
  try {
    await signInWithEmail({ email, password, rememberMe });
    await resolveProfileAndRoute();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to sign in. Please check your credentials.', 'error');
  } finally {
    setButtonLoading(submitBtn, false);
  }
});

bootstrapBtn?.addEventListener('click', async () => {
  hideAlert(alertBox);
  setButtonLoading(bootstrapBtn, true, 'Setting up Admin...');
  try {
    const result = await bootstrapInitialAdmin();
    redirectToPortal(result?.user?.role || 'ADMIN');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Could not complete Admin setup.', 'error');
    setButtonLoading(bootstrapBtn, false);
  }
});

logoutBtn?.addEventListener('click', async () => {
  await signOut();
  bootstrapPanel.classList.add('hidden');
  form.classList.remove('hidden');
  showAlert(alertBox, 'You have been signed out.', 'info');
});
