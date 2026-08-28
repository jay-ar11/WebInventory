import Auth from './auth.js';
import UI from './ui.js';
import Audit from './audit.js';
import { escapeHtml, formatDate, getInputValue, clearInput } from './utils.js';
import StorageService from './storage.js';

const Accounts = {
  _editingUserId: null,

  renderUsers() {
    const tbody = document.getElementById('usersTable');
    if (!tbody) return;
    const users = StorageService.load('users');
    if (!users) { tbody.innerHTML = '<tr><td colspan="5">No users.</td></tr>'; return; }
    tbody.innerHTML = users.map(u => `<tr>
      <td>${escapeHtml(u.id)}</td>
      <td>${escapeHtml(u.username)}</td>
      <td>${escapeHtml(u.role)}</td>
      <td>${formatDate(u.createdAt)}</td>
      <td><button class="btn-icon btn-sm" onclick="editUser('${u.id}')">✎</button></td>
    </tr>`).join('');
  },

  async saveUser() {
    const username = getInputValue('uName');
    const password = getInputValue('uPassword');
    const role = document.getElementById('uRole')?.value || 'Cashier';

    if (!username) { UI.toast('Username required', 'error'); return; }
    if (!this._editingUserId) {
      UI.toast('Create the login account first in Supabase Authentication → Users, then edit its profile here.', 'info', 6000);
      return;
    }

    const updates = { username, role };
    if (password) UI.toast('Password changes are handled by Supabase Authentication.', 'info');

    const r = StorageService.update('users', this._editingUserId, updates);
    if (r.success) UI.toast('User profile updated!', 'success');
    else UI.toast(r.error || 'Update failed', 'error');

    Auth.setDb(StorageService.readRaw());
    this.cancelEdit();
    this.renderUsers();
  },

  editUser(id) {
    this._editingUserId = id;
    const u = StorageService.load('users', id);
    if (!u) return;
    document.getElementById('uName').value = u.username || '';
    document.getElementById('uPassword').value = '';
    document.getElementById('uRole').value = u.role || 'Cashier';
    document.getElementById('userPasswordHint')?.classList.remove('hidden');
    const btn = document.querySelector('.btn-save-user');
    if (btn) btn.textContent = 'Update User';
    document.getElementById('cancelUserEditBtn')?.classList.remove('hidden');
  },

  cancelEdit() {
    this._editingUserId = null;
    clearInput('uName');
    clearInput('uPassword');
    document.getElementById('userPasswordHint')?.classList.add('hidden');
    const btn = document.querySelector('.btn-save-user');
    if (btn) btn.textContent = 'Add User';
    document.getElementById('cancelUserEditBtn')?.classList.add('hidden');
  },

  async deleteUser(id) {
    UI.toast('To remove access, disable the profile and delete the Auth account from Supabase Authentication → Users.', 'info', 6000);
  },

  async resetUserPassword() {
    UI.toast('Password resets are managed by Supabase Authentication.', 'info', 5000);
  }
};

export default Accounts;
