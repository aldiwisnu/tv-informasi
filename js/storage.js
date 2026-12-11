/**
 * storage.js
 * Sistem manajemen data 4-lapis:
 * 1. Published Data   : diambil dari ./data/content.json (cache: no-store)
 * 2. Draft Data       : disimpan di localStorage khusus untuk pengeditan admin
 * 3. Preview Data     : dipakai saat admin membuka preview TV (#/tv?preview=1)
 * 4. Last Known Good  : disimpan di localStorage sebagai fallback TV saat offline
 */

import { deepClone, isSafeMediaUrl, isValidDateStr, stableHash } from './utils.js';

export const PUBLISHED_JSON_PATH = './data/content.json';

const KEY_DRAFT = 'itpln_tv_admin_draft_v2';
const KEY_DRAFT_META = 'itpln_tv_admin_draft_meta_v2';
const KEY_LKG = 'itpln_tv_last_known_good_v2';
const KEY_BACKUP = 'itpln_tv_local_backup_v2';

export function getDefaultSettings() {
  return {
    institutionName: 'Institut Teknologi PLN',
    displayTitle: 'TV Informasi Kampus',
    logoUrl: './assets/images/logo-itpln.png',
    defaultPosterUrl: './assets/images/default-poster.svg',
    githubRepoUrl: 'https://github.com/aldiwisnu/tv-informasi',
    layout: {
      defaultPreset: 'split',
      sidePanelMode: 'agenda',
      videoAudioEnabled: false,
      headerHeight: 10,
      mainHeight: 82,
      footerHeight: 8,
      leftColumnWidth: 40,
      rightColumnWidth: 60,
      agendaSlideInterval: 60,
      agendaSlideDuration: 15
    },
    agenda: {
      soonThresholdMinutes: 15,
      itemsPerPage: 4,
      pageIntervalSeconds: 10,
      hideCompleted: false,
      mergeMultiLeader: true,
      fallbackToNewsAndInstagramWhenEmpty: true,
      openEndedDurationMinutes: 120,
      cycleScopes: ['today', 'tomorrow', 'next_week']
    },
    displayModes: {
      alwaysShowMainDashboard: true,
      dashboard: { enabled: true, duration: 60 },
      news_fullscreen: { enabled: true, duration: 20 },
      achievement_fullscreen: { enabled: true, duration: 15 },
      poster_fullscreen: { enabled: true, duration: 15 },
      video_fullscreen: { enabled: false, duration: 45 },
      priority_announcement: { enabled: true, duration: 18 }
    },
    ticker: {
      speedSeconds: 38,
      speedPreset: 'normal',
      speedPxPerSec: 90,
      label: 'INFORMASI KAMPUS',
      websiteText: 'itpln.ac.id',
      socialText: '@itpln'
    },
    news: {
      enableWpApi: true,
      wpApiEndpoint: 'https://itpln.ac.id/wp-json/wp/v2/posts',
      limit: 6,
      refreshIntervalMinutes: 15
    },
    liveStream: {
      enabled: false,
      title: '',
      subtitle: '',
      url: '',
      layout: 'fullscreen',
      targetScreens: [],
      enableAudio: false,
      showOverlayBar: true
    },
    prayer: {
      enabled: true,
      cityId: '1301',
      cityName: 'DKI Jakarta',
      adzanDurationMinutes: 3,
      offsetMinutes: 0,
      lat: -6.1683,
      lng: 106.7263
    },
    refreshIntervalSeconds: 60
  };
}

export function createEmptyDataset() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    settings: getDefaultSettings(),
    agendas: [],
    media: [],
    news: [],
    announcements: [],
    instagramPosts: [],
    events: [],
    screens: [
      {
        id: 'default',
        name: 'Layar Utama (Default)',
        location: 'Kampus ITPLN',
        leaderFilter: [],
        mediaIds: [],
        tickerIds: [],
        alwaysShowMainDashboard: true,
        active: true
      }
    ]
  };
}

/**
 * Validasi ketat struktur content.json sebelum dipakai aplikasi.
 * Mengembalikan { valid: boolean, errors: string[] }.
 */
export function validateContentSchema(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, errors: ['Root JSON harus berupa objek.'] };
  }

  if (typeof data.version !== 'number' || !Number.isFinite(data.version) || data.version < 1) {
    errors.push('Field "version" wajib berupa angka >= 1.');
  }

  if (typeof data.updatedAt !== 'string' || !data.updatedAt.trim()) {
    errors.push('Field "updatedAt" wajib berupa string timestamp ISO.');
  }

  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
    errors.push('Field "settings" wajib berupa objek.');
  }

  const requiredArrays = ['agendas', 'media', 'news', 'announcements', 'events', 'screens'];
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      errors.push(`Field "${key}" wajib berupa array.`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Validasi item agendas
  data.agendas.forEach((a, idx) => {
    if (!a || typeof a !== 'object') {
      errors.push(`agendas[${idx}] bukan objek valid.`);
      return;
    }
    if (!a.id || typeof a.id !== 'string') errors.push(`agendas[${idx}].id wajib diisi.`);
    if (!a.title || typeof a.title !== 'string') errors.push(`agendas[${idx}].title wajib diisi.`);
    if (!isValidDateStr(a.date)) errors.push(`agendas[${idx}].date harus format YYYY-MM-DD.`);
    if (!Array.isArray(a.leaders)) errors.push(`agendas[${idx}].leaders harus berupa array.`);
  });

  // Validasi item media
  data.media.forEach((m, idx) => {
    if (!m || typeof m !== 'object') {
      errors.push(`media[${idx}] bukan objek valid.`);
      return;
    }
    if (!m.id || typeof m.id !== 'string') errors.push(`media[${idx}].id wajib diisi.`);
    if (!m.title || typeof m.title !== 'string') errors.push(`media[${idx}].title wajib diisi.`);
    if (m.url && !isSafeMediaUrl(m.url)) {
      errors.push(`media[${idx}].url menggunakan protokol tidak diizinkan.`);
    }
  });

  // Validasi item news
  data.news.forEach((n, idx) => {
    if (!n || typeof n !== 'object') {
      errors.push(`news[${idx}] bukan objek valid.`);
      return;
    }
    if (!n.id || typeof n.id !== 'string') errors.push(`news[${idx}].id wajib diisi.`);
    if (!n.title || typeof n.title !== 'string') errors.push(`news[${idx}].title wajib diisi.`);
    if (n.image && !isSafeMediaUrl(n.image)) errors.push(`news[${idx}].image URL tidak aman.`);
    if (n.url && !isSafeMediaUrl(n.url)) errors.push(`news[${idx}].url URL tidak aman.`);
  });

  // Validasi item announcements
  data.announcements.forEach((an, idx) => {
    if (!an || typeof an !== 'object') {
      errors.push(`announcements[${idx}] bukan objek valid.`);
      return;
    }
    if (!an.id || typeof an.id !== 'string') errors.push(`announcements[${idx}].id wajib diisi.`);
    if (!an.text || typeof an.text !== 'string') errors.push(`announcements[${idx}].text wajib diisi.`);
  });

  // Validasi screens
  data.screens.forEach((sc, idx) => {
    if (!sc || typeof sc !== 'object' || !sc.id) {
      errors.push(`screens[${idx}] wajib memiliki id.`);
    }
  });

  // Validasi opsional instagramPosts (backwards-compatible dengan content.json lama)
  if (data.instagramPosts !== undefined) {
    if (!Array.isArray(data.instagramPosts)) {
      errors.push('Field "instagramPosts" harus berupa array.');
    } else {
      data.instagramPosts.forEach((p, idx) => {
        if (!p || typeof p !== 'object') {
          errors.push(`instagramPosts[${idx}] bukan objek valid.`);
          return;
        }
        if (p.image && !isSafeMediaUrl(p.image)) errors.push(`instagramPosts[${idx}].image URL tidak aman.`);
        if (p.videoUrl && !isSafeMediaUrl(p.videoUrl)) errors.push(`instagramPosts[${idx}].videoUrl URL tidak aman.`);
        if (p.postUrl && !isSafeMediaUrl(p.postUrl)) errors.push(`instagramPosts[${idx}].postUrl URL tidak aman.`);
      });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Menggabungkan settings dengan nilai default agar field baru tetap aman.
 */
export function normalizeContentData(raw) {
  const defaults = getDefaultSettings();
  const data = deepClone(raw);
  data.settings = {
    ...defaults,
    ...(data.settings || {}),
    layout: { ...defaults.layout, ...(data.settings?.layout || {}) },
    agenda: { ...defaults.agenda, ...(data.settings?.agenda || {}) },
    displayModes: {
      ...defaults.displayModes,
      ...(data.settings?.displayModes || {})
    },
    ticker: { ...defaults.ticker, ...(data.settings?.ticker || {}) },
    news: { ...defaults.news, ...(data.settings?.news || {}) },
    liveStream: { ...defaults.liveStream, ...(data.settings?.liveStream || {}) },
    prayer: { ...defaults.prayer, ...(data.settings?.prayer || {}) }
  };
  // Migrasi otomatis logo placeholder lama ke logo resmi PNG ITPLN
  if (!data.settings.logoUrl || data.settings.logoUrl === './assets/images/logo-itpln.svg') {
    data.settings.logoUrl = './assets/images/logo-itpln.png';
  }
  // Migrasi otomatis placeholder repo GitHub lama ke repo aktif aldiwisnu/tv-informasi
  if (!data.settings.githubRepoUrl || data.settings.githubRepoUrl === 'https://github.com/itpln-humas/itpln-tv-information') {
    data.settings.githubRepoUrl = 'https://github.com/aldiwisnu/tv-informasi';
  }
  if (!Array.isArray(data.instagramPosts)) {
    data.instagramPosts = [];
  }
  return data;
}

/**
 * Mengambil published data terbaru dari ./data/content.json tanpa cache browser.
 */
export async function fetchPublishedData(signal = undefined) {
  const bustUrl = `${PUBLISHED_JSON_PATH}?t=${Date.now()}`;
  const res = await fetch(bustUrl, { cache: 'no-store', signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} saat memuat content.json`);
  }
  const json = await res.json();
  const check = validateContentSchema(json);
  if (!check.valid) {
    throw new Error(`Struktur content.json tidak valid: ${check.errors[0]}`);
  }
  const normalized = normalizeContentData(json);
  saveLastKnownGood(normalized);
  return normalized;
}

export function saveLastKnownGood(data) {
  try {
    localStorage.setItem(KEY_LKG, JSON.stringify(data));
  } catch {
    // Abaikan jika kuota localStorage penuh
  }
}

export function loadLastKnownGood() {
  try {
    const raw = localStorage.getItem(KEY_LKG);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const check = validateContentSchema(parsed);
    return check.valid ? normalizeContentData(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * Memuat data untuk TV:
 * - Jika previewMode = true, membaca draft lokal admin (jatuh kembali ke published jika belum ada draft).
 * - Jika normal (publik), HANYA membaca published data (jatuh kembali ke LKG jika offline).
 */
export async function loadDataForTV({ previewMode = false, signal = undefined } = {}) {
  if (previewMode) {
    const draft = loadAdminDraft();
    if (draft) {
      return { data: draft, source: 'draft_preview' };
    }
  }

  try {
    const published = await fetchPublishedData(signal);
    return { data: published, source: 'published' };
  } catch (err) {
    const lkg = loadLastKnownGood();
    if (lkg) {
      return { data: lkg, source: 'last_known_good', error: err };
    }
    return { data: createEmptyDataset(), source: 'fallback_empty', error: err };
  }
}

/* ==========================================================================
   ADMIN DRAFT, BACKUP & VERSION CONFLICT DETECTION
   ========================================================================== */

export const KEY_ADMIN_DRAFT = KEY_DRAFT;

export function loadAdminDraft() {
  try {
    const raw = localStorage.getItem(KEY_DRAFT);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const check = validateContentSchema(parsed);
    if (!check.valid) {
      console.warn('[Storage] Draft lokal gagal validasi skema:', check.errors);
      return null;
    }
    return normalizeContentData(parsed);
  } catch (err) {
    console.warn('[Storage] Gagal membaca draft lokal:', err);
    return null;
  }
}

export function loadDraftMeta() {
  try {
    const raw = localStorage.getItem(KEY_DRAFT_META);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAdminDraft(draftData, basePublished = null) {
  const normalized = normalizeContentData(draftData);
  normalized.updatedAt = new Date().toISOString();
  localStorage.setItem(KEY_DRAFT, JSON.stringify(normalized));

  const existingMeta = loadDraftMeta();
  const meta = {
    savedAt: new Date().toISOString(),
    baseVersion: basePublished ? basePublished.version : (existingMeta?.baseVersion ?? normalized.version),
    baseUpdatedAt: basePublished ? basePublished.updatedAt : (existingMeta?.baseUpdatedAt ?? normalized.updatedAt),
    baseHash: basePublished ? stableHash(stripMetadataForCompare(basePublished)) : (existingMeta?.baseHash ?? '')
  };
  localStorage.setItem(KEY_DRAFT_META, JSON.stringify(meta));
  return normalized;
}

export function initDraftFromPublished(publishedData) {
  const normalized = normalizeContentData(publishedData);
  localStorage.setItem(KEY_DRAFT, JSON.stringify(normalized));
  const meta = {
    savedAt: new Date().toISOString(),
    baseVersion: normalized.version,
    baseUpdatedAt: normalized.updatedAt,
    baseHash: stableHash(stripMetadataForCompare(normalized))
  };
  localStorage.setItem(KEY_DRAFT_META, JSON.stringify(meta));
  return normalized;
}

export function clearAdminDraft() {
  localStorage.removeItem(KEY_DRAFT);
  localStorage.removeItem(KEY_DRAFT_META);
}

function stripMetadataForCompare(data) {
  if (!data) return null;
  const copy = deepClone(data);
  delete copy.updatedAt;
  return copy;
}

/**
 * Mengecek apakah draft lokal memiliki perubahan yang belum dipublikasikan ke content.json.
 */
export function hasUnpublishedChanges(draftData, publishedData) {
  if (!draftData || !publishedData) return false;
  return stableHash(stripMetadataForCompare(draftData)) !== stableHash(stripMetadataForCompare(publishedData));
}

/**
 * Mengecek apakah draft lokal benar-benar telah disunting dibanding basis (baseHash) saat dimuat.
 */
export function hasDraftLocalEdits(draftData) {
  const meta = loadDraftMeta();
  if (!draftData || !meta || !meta.baseHash) return false;
  return stableHash(stripMetadataForCompare(draftData)) !== meta.baseHash;
}

/**
 * Deteksi konflik versi: hanya muncul apabila content.json terpublikasi berubah
 * SEMENTARA admin benar-benar memiliki suntingan lokal yang belum dipublikasikan.
 */
export function detectVersionConflict(publishedData, draftData = null) {
  const meta = loadDraftMeta();
  if (!meta || !publishedData) return { hasConflict: false };
  const versionChanged = typeof meta.baseVersion === 'number' && publishedData.version !== meta.baseVersion;
  const timestampChanged = Boolean(meta.baseUpdatedAt && publishedData.updatedAt && publishedData.updatedAt !== meta.baseUpdatedAt);
  if (versionChanged || timestampChanged) {
    // Jika draft sama sekali tidak punya editan lokal, tidak dianggap konflik (akan auto-sync)
    if (draftData && !hasDraftLocalEdits(draftData)) {
      return { hasConflict: false };
    }
    return {
      hasConflict: true,
      draftBaseVersion: meta.baseVersion,
      draftBaseUpdatedAt: meta.baseUpdatedAt,
      publishedVersion: publishedData.version,
      publishedUpdatedAt: publishedData.updatedAt
    };
  }
  return { hasConflict: false };
}

export function saveLocalBackup(data) {
  localStorage.setItem(KEY_BACKUP, JSON.stringify({
    backedUpAt: new Date().toISOString(),
    data: normalizeContentData(data)
  }));
}

export function loadLocalBackup() {
  try {
    const raw = localStorage.getItem(KEY_BACKUP);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.data) return null;
    const check = validateContentSchema(parsed.data);
    return check.valid ? { backedUpAt: parsed.backedUpAt, data: normalizeContentData(parsed.data) } : null;
  } catch {
    return null;
  }
}

/**
 * Menyiapkan payload export content.json dengan menaikkan version otomatis
 * jika ada perubahan dibanding published data.
 */
export function prepareExportPayload(draftData, publishedData = null) {
  const payload = normalizeContentData(draftData);
  const currentPubVersion = publishedData?.version || 1;
  payload.version = Math.max(payload.version || 1, currentPubVersion) + (hasUnpublishedChanges(draftData, publishedData) ? 1 : 0);
  payload.updatedAt = new Date().toISOString();
  return payload;
}
