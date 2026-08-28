// ============================================================
// LOGIN MODULE — Supabase Auth
// Passwords are handled by Supabase Auth, never by the app DB.
// ============================================================

import Auth from './auth.js';
import Session from './session.js';
import Audit from './audit.js';
import { getInputValue } from './utils.js';
import StorageService from './storage.js';
import { supabase } from './supabase-client.js';

const Login = {
  _ui: null,

  setUI(uiModule) { this._ui = uiModule; },

  async _loadProfile() {
    await StorageService.refresh();
    const sessionResult = await supabase.auth.getSession();
    const authUser = sessionResult.data?.session?.user;
    if (!authUser) return null;
    return StorageService.load('users', authUser.id);
  },

  async handleLogin() {
    const email = getInputValue('username').trim();
    const password = getInputValue('password');

    if (!email || !password) {
      this._ui.toast('Please enter your email and password.', 'warning');
      return;
    }

    this._ui.showLoading('Signing in...');

    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data.session?.user) throw new Error('No authenticated session returned.');

      const profile = await this._loadProfile();
      if (!profile) {
        await supabase.auth.signOut();
        throw new Error('This account is not authorized for this inventory system. Ask the administrator to create your profile.');
      }

      if (profile.status === 'disabled' || profile.status === 'archived') {
        await supabase.auth.signOut();
        throw new Error('This account is disabled. Contact your administrator.');
      }

      const username = profile.username || email;
      const role = profile.role || 'Cashier';

      Auth.setUser(username, role, profile);
      Auth.setDb(StorageService.readRaw());
      Auth.startActivityListeners();

      const rememberMe = document.getElementById('rememberMe')?.checked;
      if (rememberMe) Session.saveRememberedUser(email);
      else Session.clearRememberedUser();

      Session.saveSession(username, role, profile);
      await Audit.logAction('LOGIN', `User "${username}" logged in as ${role}`);

      this._ui.hideLoading();
      Session.redirectByRole(role);
    } catch (e) {
      console.error('[Login] Authentication failed:', e);
      this._ui.hideLoading();
      this._ui.toast(e.message || 'Invalid email or password.', 'error', 5000);
    }
  },

  async handleLogout() {
    this._ui.showLoading('Logging out...');
    try {
      if (Auth.state.user) await Audit.logAction('LOGOUT', `User "${Auth.state.user}" logged out`);
      await supabase.auth.signOut();
    } catch (e) {
      console.error('[Login] Logout error:', e);
    } finally {
      Session.clearSession();
      Auth.clearSession();
      Session.redirectToIndex();
    }
  }
};

export default Login;
