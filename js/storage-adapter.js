// ============================================================
// STORAGE ADAPTER — Supabase-backed shared storage
//
// The app keeps the same synchronous CRUD interface used by the
// existing modules, but the source of truth is Supabase.
// Each collection document is stored as one row in pos_documents.
// ============================================================

import { supabase } from './supabase-client.js';

const STORAGE_KEY = 'sarisari_pos_data';
const cache = Object.create(null);
let initialized = false;
let realtimeChannel = null;
let refreshInFlight = null;

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function resetCache() {
  for (const key of Object.keys(cache)) delete cache[key];
}

function emit(name, detail = {}) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

function buildUsers(profiles = []) {
  return profiles.map(p => ({
    id: p.id,
    username: p.username || (p.email ? p.email.split('@')[0] : p.id.slice(0, 8)),
    // Passwords are intentionally NOT stored here. Supabase Auth owns passwords.
    password: '',
    role: p.role || 'Cashier',
    createdAt: p.created_at || new Date().toISOString(),
    lastUpdated: p.last_updated || null,
    fullName: p.full_name || '',
    email: p.email || '',
    contactNumber: p.contact_number || '',
    status: p.status || 'active',
    lastLogin: p.last_login || null,
    createdBy: p.created_by || 'system',
    loginAttempts: 0,
    lockedUntil: null,
    forcePasswordChange: !!p.force_password_change,
    profilePicture: p.profile_picture || '',
    permissions: p.permissions || {},
    archived: !!p.archived
  }));
}

function setCollectionDoc(collection, doc) {
  if (!cache[collection]) cache[collection] = [];
  const idx = cache[collection].findIndex(d => String(d.id) === String(doc.id));
  if (idx === -1) cache[collection].push(clone(doc));
  else cache[collection][idx] = { ...cache[collection][idx], ...clone(doc) };
}

function removeCollectionDoc(collection, id) {
  if (!cache[collection]) return;
  const idx = cache[collection].findIndex(d => String(d.id) === String(id));
  if (idx !== -1) cache[collection].splice(idx, 1);
}

async function fetchRemote() {
  const { data: docs, error } = await supabase
    .from('pos_documents')
    .select('collection,id,data,updated_at')
    .order('updated_at', { ascending: true });

  if (error) throw error;

  resetCache();
  for (const row of docs || []) setCollectionDoc(row.collection, row.data);

  // Profiles are the authoritative user list; they are mapped into the
  // legacy `users` collection so the existing UI can keep working.
  const { data: profiles, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: true });

  if (profileError) throw profileError;
  cache.users = buildUsers(profiles || []);
  initialized = true;
}

async function migrateLegacyLocalDataIfRemoteIsEmpty() {
  let local = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) local = JSON.parse(raw);
  } catch (_) {}

  const collections = Object.entries(local || {}).filter(([name, docs]) => {
    // Do not upload the old local password hashes/users.
    return name !== 'users' && Array.isArray(docs);
  });

  if (!collections.length) return false;

  const rows = [];
  for (const [collection, docs] of collections) {
    for (const doc of docs) {
      if (doc && doc.id != null) {
        rows.push({ collection, id: String(doc.id), data: doc });
      }
    }
  }

  if (!rows.length) return false;

  const { error } = await supabase.from('pos_documents').upsert(rows, {
    onConflict: 'collection,id'
  });
  if (error) throw error;

  await fetchRemote();
  return true;
}

async function subscribeRealtime() {
  if (realtimeChannel) return;

  realtimeChannel = supabase
    .channel('pos-documents-sync')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'pos_documents'
    }, async () => {
      try {
        await fetchRemote();
        emit('pos-data-changed');
      } catch (e) {
        console.error('[StorageAdapter] Realtime refresh failed:', e);
      }
    })
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'profiles'
    }, async () => {
      try {
        await fetchRemote();
        emit('pos-data-changed');
      } catch (e) {
        console.error('[StorageAdapter] Profile refresh failed:', e);
      }
    })
    .subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.error('[StorageAdapter] Realtime error:', status, error);
      }
    });
}

async function init() {
  if (initialized) return true;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;

  try {
    const { count, error } = await supabase
      .from('pos_documents')
      .select('id', { count: 'exact', head: true });
    if (error) throw error;

    if ((count || 0) === 0) {
      await migrateLegacyLocalDataIfRemoteIsEmpty();
    }

    await fetchRemote();
    await subscribeRealtime();
    return true;
  } catch (e) {
    console.error('[StorageAdapter] Initialization failed:', e);
    initialized = false;
    throw e;
  }
}

async function refresh() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = fetchRemote()
    .then(() => cache)
    .finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

function getFullData() {
  if (!initialized) return null;
  return clone(cache);
}

function load(collection, id) {
  const docs = cache[collection];
  if (!Array.isArray(docs)) return id === undefined ? [] : null;
  if (id !== undefined) {
    return clone(docs.find(d => String(d.id) === String(id)) || null);
  }
  return clone(docs);
}

function enqueueRemote(task, context) {
  Promise.resolve()
    .then(task)
    .catch(error => {
      console.error('[StorageAdapter] Remote write failed:', context, error);
      emit('pos-storage-error', { context, error });
    });
}

function save(collection, doc) {
  if (!initialized) return { success: false, error: 'Storage is not initialized' };
  if (!doc || doc.id == null) return { success: false, error: 'Document must include an id' };

  if (collection === 'users') {
    return { success: false, error: 'Create the login account in Supabase Authentication first, then create/edit its profile.' };
  }

  if ((cache[collection] || []).some(d => String(d.id) === String(doc.id))) {
    return { success: false, error: `Duplicate id "${doc.id}" in ${collection}` };
  }

  setCollectionDoc(collection, doc);
  enqueueRemote(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('pos_documents').insert({
      collection,
      id: String(doc.id),
      data: doc,
      updated_by: user?.id || null
    });
    if (error) throw error;
  }, `save ${collection}/${doc.id}`);

  return { success: true };
}

function update(collection, id, changes) {
  if (!initialized) return { success: false, error: 'Storage is not initialized' };

  if (collection === 'users') {
    const existing = cache.users?.find(u => String(u.id) === String(id));
    if (!existing) return { success: false, error: `User "${id}" not found` };

    // Passwords are never stored in profiles. Supabase Auth owns them.
    const profileChanges = {
      username: changes.username,
      role: changes.role,
      full_name: changes.fullName,
      email: changes.email,
      contact_number: changes.contactNumber,
      status: changes.status,
      force_password_change: changes.forcePasswordChange,
      profile_picture: changes.profilePicture,
      permissions: changes.permissions,
      archived: changes.archived,
      last_updated: changes.lastUpdated,
      last_login: changes.lastLogin
    };
    Object.keys(profileChanges).forEach(k => profileChanges[k] === undefined && delete profileChanges[k]);
    Object.assign(existing, changes);

    enqueueRemote(async () => {
      const { error } = await supabase.from('profiles').update(profileChanges).eq('id', id);
      if (error) throw error;
    }, `update profile/${id}`);
    return { success: true };
  }

  const docs = cache[collection];
  if (!Array.isArray(docs)) return { success: false, error: `Collection "${collection}" not found` };
  const existing = docs.find(d => String(d.id) === String(id));
  if (!existing) return { success: false, error: `Document "${id}" not found in ${collection}` };

  const next = { ...existing, ...clone(changes) };
  const idx = docs.findIndex(d => String(d.id) === String(id));
  docs[idx] = next;

  enqueueRemote(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('pos_documents')
      .update({ data: next, updated_by: user?.id || null, updated_at: new Date().toISOString() })
      .eq('collection', collection)
      .eq('id', String(id));
    if (error) throw error;
  }, `update ${collection}/${id}`);

  return { success: true };
}

function del(collection, id) {
  if (!initialized) return { success: false, error: 'Storage is not initialized' };

  if (collection === 'users') {
    return { success: false, error: 'Delete the account from Supabase Authentication, then remove/disable its profile.' };
  }

  const docs = cache[collection];
  if (!Array.isArray(docs)) return { success: false, error: `Collection "${collection}" not found` };
  const idx = docs.findIndex(d => String(d.id) === String(id));
  if (idx === -1) return { success: false, error: `Document "${id}" not found in ${collection}` };
  docs.splice(idx, 1);

  enqueueRemote(async () => {
    const { error } = await supabase.from('pos_documents')
      .delete().eq('collection', collection).eq('id', String(id));
    if (error) throw error;
  }, `delete ${collection}/${id}`);

  return { success: true };
}

async function setFullData(data) {
  if (!initialized) return { success: false, error: 'Storage is not initialized' };
  if (!data || typeof data !== 'object') return { success: false, error: 'Invalid data' };

  const rows = [];
  for (const [collection, docs] of Object.entries(data)) {
    if (collection === 'users' || !Array.isArray(docs)) continue;
    for (const doc of docs) {
      if (doc && doc.id != null) rows.push({ collection, id: String(doc.id), data: doc });
    }
  }

  resetCache();
  for (const row of rows) setCollectionDoc(row.collection, row.data);
  cache.users = cache.users || [];

  enqueueRemote(async () => {
    const { error: delError } = await supabase
      .from('pos_documents')
      .delete()
      .neq('collection', '__never__');
    if (delError) throw delError;
    if (rows.length) {
      const { data: { user } } = await supabase.auth.getUser();
      const enriched = rows.map(r => ({ ...r, updated_by: user?.id || null }));
      const { error } = await supabase.from('pos_documents').insert(enriched);
      if (error) throw error;
    }
    await fetchRemote();
  }, 'replace full dataset');

  return { success: true };
}

function readRaw() {
  return getFullData();
}

function writeRaw(data) {
  return setFullData(data);
}

export const StorageAdapter = {
  init,
  refresh,
  load,
  save,
  update,
  delete: del,
  getFullData,
  setFullData,
  readRaw,
  writeRaw
};

export default StorageAdapter;
