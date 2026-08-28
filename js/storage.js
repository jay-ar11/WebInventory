// ============================================================
// STORAGE SERVICE — Supabase-backed centralized CRUD API
// Keeps the legacy API so the existing inventory modules do not
// need to be rewritten one by one.
// ============================================================

import { StorageAdapter } from './storage-adapter.js';
import { computeAggregateStats } from './analytics.js';

function getDefaultData() {
  const now = new Date().toISOString();
  return {
    products: [],
    transactions: [],
    suppliers: [],
    purchaseOrders: [],
    stockAdjustments: [],
    priceHistory: [],
    receivingTransactions: [],
    reportHistory: [],
    userSessions: [],
    auditLogs: [],
    settings: [{ id: 'main',
      storeName: 'Aking Tindahan', storeAddress: '123 Rizal St., Manila',
      receiptFooter: 'Thank you for your purchase!', taxRate: 0, currency: '₱',
      storeLogo: '', contactNumber: '', emailAddress: '',
      timeZone: 'Asia/Manila', dateFormat: 'MM/DD/YYYY', timeFormat: '12h',
      receiptHeader: '', receiptFooterMessage: 'Thank you for your purchase!',
      showLogo: true, showCashierName: true, showStoreAddress: true,
      showChange: true, showDiscount: true, paperWidth: '58mm', autoPrint: false,
      lowStockThreshold: 5, autoGenerateBarcode: false, allowNegativeStock: false,
      defaultCategory: 'General', defaultUnit: 'pcs', taxPercentage: 0,
      enableVAT: false, enableDiscounts: false, discountTypes: 'Percentage,Fixed',
      roundingRules: 'none', lowStockAlerts: true, outOfStockAlerts: true,
      dailySalesReminder: false, backupReminder: true, autoLogoutMinutes: 30,
      requirePasswordDelete: true, requirePasswordStockAdjust: false,
      loginAttemptLimit: 5, sessionTimeoutMinutes: 30, theme: 'dark',
      sidebarCollapsed: false, dashboardCardLayout: 'grid'
    }],
    stats: { totalRevenue: 0, totalProfit: 0, totalItemsSold: 0, totalTransactions: 0 }
  };
}

async function _hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode('legacy-sarisari-pos-' + (password || ''));
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function verifyPassword(password, hash) {
  return (await _hashPassword(password)) === hash;
}

const StorageService = {
  async init() {
    const ready = await StorageAdapter.init();
    if (!ready) return false;

    // Only seed when the remote database is truly empty and there was no
    // legacy localStorage data to migrate.
    let raw = StorageAdapter.getFullData();
    if (!raw || !raw.products) {
      const data = getDefaultData();
      const result = await StorageAdapter.setFullData(data);
      if (!result.success) throw new Error(result.error || 'Failed to initialize database');
      raw = StorageAdapter.getFullData();
    }

    if (raw) {
      raw.stats = computeAggregateStats(raw.transactions || [], raw.products || []);
    }
    return true;
  },

  async refresh() {
    await StorageAdapter.refresh();
    const data = StorageAdapter.getFullData();
    if (data) data.stats = computeAggregateStats(data.transactions || [], data.products || []);
    return data;
  },

  load(collection, id) {
    if (id !== undefined) return StorageAdapter.load(collection, id);
    return StorageAdapter.load(collection) || [];
  },

  save(collection, doc) {
    return StorageAdapter.save(collection, doc);
  },

  update(collection, id, changes) {
    return StorageAdapter.update(collection, id, changes);
  },

  delete(collection, id) {
    return StorageAdapter.delete(collection, id);
  },

  exportData() {
    const data = StorageAdapter.getFullData();
    return { success: true, json: JSON.stringify(data || {}, null, 2) };
  },

  importData(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (!data.products) return { success: false, error: 'Invalid data format' };
      return StorageAdapter.setFullData(data);
    } catch (_) {
      return { success: false, error: 'Invalid JSON' };
    }
  },

  readRaw() {
    const data = StorageAdapter.getFullData();
    if (data) data.stats = computeAggregateStats(data.transactions || [], data.products || []);
    return data;
  },

  async forceInit() {
    const result = await StorageAdapter.setFullData(getDefaultData());
    return !!result.success;
  },

  hashPassword: _hashPassword,
  verifyPassword
};

export { StorageService, _hashPassword as hashPassword, verifyPassword };
export default StorageService;
