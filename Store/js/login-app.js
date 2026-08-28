// ============================================================
// LOGIN ENTRY POINT
// ============================================================

import Auth from './auth.js';
import LoginUI from './login-ui.js';
import Theme from './theme.js';
import Login from './login.js';
import Session from './session.js';
import StorageService from './storage.js';
import { supabase } from './supabase-client.js';

console.log('[LOGIN] Sari-Sari Store POS — Supabase Auth');

Login.setUI(LoginUI);
window.handleLogin = () => Login.handleLogin();
window.handleLogout = () => Login.handleLogout();
window.togglePassword = (inputId, toggleBtnId) => LoginUI.togglePassword(inputId, toggleBtnId);
window.toggleTheme = () => Theme.toggle();
if (!window.handleForgotPassword) {
  window.handleForgotPassword = () => alert('Please contact your administrator to reset your password.');
}

let _initCompleted = false;
const _initTimeout = setTimeout(() => {
  if (!_initCompleted) _showFatalError('Initialization timed out. Please refresh the page.');
}, 10000);

function _showFatalError(message) {
  try { LoginUI.hideLoading(); } catch (_) {}
  const loginForm = document.querySelector('.login-form');
  if (loginForm) {
    loginForm.innerHTML = `<div style="text-align:center;padding:20px;">
      <div style="font-size:2.5rem;margin-bottom:12px;">⚠️</div>
      <h3 style="margin-bottom:8px;">Failed to Load</h3>
      <p style="color:var(--text-secondary);margin-bottom:16px;font-size:0.9rem;">${message}</p>
      <button class="btn btn-primary" onclick="location.reload()">🔄 Refresh Page</button>
    </div>`;
  }
}

window.addEventListener('unhandledrejection', e => console.error('[LOGIN] Unhandled rejection:', e.reason));

window.addEventListener('pos-storage-error', e => {
  console.error('[LOGIN] Storage error:', e.detail);
});

document.addEventListener('DOMContentLoaded', async () => {
  try {
    LoginUI.init();
    await Theme.init();

    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      try {
        await StorageService.init();
        const profile = StorageService.load('users', session.user.id);
        if (profile && profile.status === 'active') {
          Auth.setUser(profile.username || session.user.email, profile.role, profile);
          Auth.setDb(StorageService.readRaw());
          Session.saveSession(profile.username || session.user.email, profile.role, profile);
          _initCompleted = true;
          clearTimeout(_initTimeout);
          Session.redirectByRole(profile.role);
          return;
        }
      } catch (e) {
        console.warn('[LOGIN] Existing session could not be restored:', e);
        await supabase.auth.signOut();
        Session.clearSession();
      }
    }

    const rememberedUser = Session.getRememberedUser();
    if (rememberedUser) {
      const input = document.getElementById('username');
      if (input) input.value = rememberedUser;
      const rememberCheck = document.getElementById('rememberMe');
      if (rememberCheck) rememberCheck.checked = true;
    }

    document.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b && !b.closest('.toast') && !b.closest('.modal-close')) LoginUI.ripple(e);
    });

    _initCompleted = true;
    clearTimeout(_initTimeout);
  } catch (e) {
    console.error('[LOGIN] Fatal initialization error:', e);
    _showFatalError(e.message || 'A critical error occurred.');
  }
});
