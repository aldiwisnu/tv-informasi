/**
 * utils.js
 * Utilitas bersama: waktu WIB (Asia/Jakarta), validasi URL/YouTube/tanggal,
 * pembuat elemen DOM aman (tanpa innerHTML untuk data mentah), toast, modal, dan SVG icon.
 */

export const LEADERS_LIST = [
  'Rektor',
  'Wakil Rektor I',
  'Wakil Rektor II',
  'Wakil Rektor III',
  'Wakil Rektor IV'
];

export const WIB_TIMEZONE = 'Asia/Jakarta';

export function pad2(num) {
  return String(Math.max(0, Math.floor(Number(num) || 0))).padStart(2, '0');
}

/**
 * Mengembalikan komponen tanggal & waktu aktual pada zona waktu Asia/Jakarta (WIB).
 */
export function getNowWIB(baseDate = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(baseDate);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${map.hour}:${map.minute}:${map.second}`;
  const minutesOfDay = Number(map.hour) * 60 + Number(map.minute);

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dateStr,
    timeStr,
    minutesOfDay,
    timestampMs: baseDate.getTime()
  };
}

/**
 * Menambahkan jumlah hari ke string tanggal YYYY-MM-DD secara aman (UTC arithmetic).
 */
export function addDaysToDateStr(dateStr, offsetDays) {
  if (!isValidDateStr(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatDayNameWIB(baseDate = new Date()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    weekday: 'long'
  }).format(baseDate);
}

export function formatFullDateWIB(baseDate = new Date()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(baseDate);
}

export const DAYS_INDO = [
  { idx: 1, name: 'Senin' },
  { idx: 2, name: 'Selasa' },
  { idx: 3, name: 'Rabu' },
  { idx: 4, name: 'Kamis' },
  { idx: 5, name: 'Jumat' },
  { idx: 6, name: 'Sabtu' },
  { idx: 0, name: 'Minggu' }
];

export function getDayIndexFromDateStr(dateStr) {
  if (!isValidDateStr(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 5, 0, 0)).getUTCDay();
}

/**
 * Menggeser tanggal YYYY-MM-DD ke hari pilihan dalam pekan yang sama (Senin–Minggu).
 */
export function shiftDateStrToDayOfWeek(dateStr, targetDayIdx) {
  if (!isValidDateStr(dateStr)) return dateStr;
  const currentIdx = getDayIndexFromDateStr(dateStr);
  if (currentIdx === null) return dateStr;
  const toMonOrder = (d) => (d === 0 ? 6 : d - 1);
  const diff = toMonOrder(Number(targetDayIdx)) - toMonOrder(currentIdx);
  return addDaysToDateStr(dateStr, diff);
}

export function formatDateStrIndoLong(dateStr) {
  if (!isValidDateStr(dateStr)) return '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(dt);
}

export function formatDateStrIndo(dateStr) {
  if (!isValidDateStr(dateStr)) return '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(dt);
}

export function formatDateTimeWIB(isoString) {
  if (!isoString) return '-';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(dt) + ' WIB';
}

/**
 * Format jam agenda menjadi HH.MM WIB tanpa detik.
 */
export function formatAgendaTime(startTime, endTime) {
  const fmt = (t) => {
    if (!isValidTimeStr(t)) return '';
    const [h, m] = t.split(':');
    return `${h}.${m}`;
  };
  const s = fmt(startTime);
  const e = fmt(endTime);
  if (!s) return 'Waktu tentatif';
  if (!e) return `${s} WIB – Selesai`;
  return `${s} – ${e} WIB`;
}

export function timeStrToMinutes(timeStr) {
  if (!isValidTimeStr(timeStr)) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

export function isValidDateStr(str) {
  if (typeof str !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeStr(str) {
  if (typeof str !== 'string') return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(str.trim());
  return Boolean(match);
}

/**
 * Validasi URL agar hanya mengizinkan protokol aman (https:, http:, atau relative path ./ / assets/).
 * Menolak javascript:, data:, vbscript:, dll.
 */
export function isSafeMediaUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript|data|file):/i.test(trimmed)) return false;
  if (trimmed.startsWith('./') || trimmed.startsWith('assets/') || trimmed.startsWith('../')) {
    return !trimmed.includes('..//') && !/[<>"'`]/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Ekstrak YouTube Video ID dari berbagai format URL YouTube atau ID langsung.
 */
export function extractYouTubeId(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') {
        const id = u.searchParams.get('v');
        return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      const m = /^\/(embed|shorts|live)\/([a-zA-Z0-9_-]{11})/.exec(u.pathname);
      if (m) return m[2];
    }
    return null;
  } catch {
    return null;
  }
}

export function buildYouTubeEmbedUrl(input, { loop = true, enableJsApi = true, muted = true } = {}) {
  const id = extractYouTubeId(input);
  if (!id) return null;
  const params = new URLSearchParams({
    autoplay: '1',
    mute: muted ? '1' : '0',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    controls: '0'
  });
  if (loop) {
    params.set('loop', '1');
    params.set('playlist', id);
  }
  if (enableJsApi) {
    params.set('enablejsapi', '1');
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      params.set('origin', window.location.origin);
    }
  }
  return `https://www.youtube.com/embed/${id}?${params.toString()}`;
}

/**
 * Membangun URL embed khusus YouTube Live Streaming (Zoom -> Live on YouTube / OBS -> YouTube Live).
 * Tidak memakai parameter loop=1 agar siaran langsung berjalan mulus tanpa restart/glitch.
 * Mendukung: youtube.com/live/ID, youtube.com/watch?v=ID, youtu.be/ID, youtube.com/embed/ID,
 * serta youtube.com/embed/live_stream?channel=UC...
 */
export function buildYouTubeLiveEmbedUrl(input, { muted = true, enableJsApi = true, showControls = false } = {}) {
  if (typeof input !== 'string' || !input.trim()) return null;
  const trimmed = input.trim();
  const params = new URLSearchParams({
    autoplay: '1',
    mute: muted ? '1' : '0',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    controls: showControls ? '1' : '0'
  });
  if (enableJsApi) {
    params.set('enablejsapi', '1');
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      params.set('origin', window.location.origin);
    }
  }

  // Dukungan channel live tetap (UC...)
  const chMatch = trimmed.match(/youtube\.com\/(?:channel\/(UC[a-zA-Z0-9_-]{20,})\/live|embed\/live_stream\?channel=(UC[a-zA-Z0-9_-]{20,}))/i);
  if (chMatch) {
    const channelId = chMatch[1] || chMatch[2];
    params.set('channel', channelId);
    return `https://www.youtube.com/embed/live_stream?${params.toString()}`;
  }

  const id = extractYouTubeId(trimmed);
  if (!id) return null;
  return `https://www.youtube.com/embed/${id}?${params.toString()}`;
}

export function formatDurationReadable(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s} detik`;
  if (s === 0) return `${m} menit`;
  return `${m} menit ${s} detik`;
}

export function isWithinDateRange(todayStr, startDate, endDate) {
  if (startDate && isValidDateStr(startDate) && todayStr < startDate) return false;
  if (endDate && isValidDateStr(endDate) && todayStr > endDate) return false;
  return true;
}

export function isExpiredDate(todayStr, endDate) {
  return Boolean(endDate && isValidDateStr(endDate) && todayStr > endDate);
}

/**
 * Konversi string HTML mentah (seperti title/excerpt WP) menjadi teks polos aman tanpa render HTML.
 */
export function stripHtmlToText(htmlStr) {
  if (typeof htmlStr !== 'string') return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlStr, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  } catch {
    return htmlStr.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

export function generateId(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rnd}`;
}

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function stableHash(obj) {
  const str = JSON.stringify(obj);
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Helper pembuat elemen DOM aman (selalu memakai textContent untuk teks).
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'className') {
      node.className = v;
    } else if (k === 'text') {
      node.textContent = String(v);
    } else if (k === 'style' && typeof v === 'object') {
      Object.assign(node.style, v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'dataset' && typeof v === 'object') {
      Object.entries(v).forEach(([dk, dv]) => {
        node.dataset[dk] = String(dv);
      });
    } else {
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

/**
 * Inline SVG Icon Factory (tanpa emoji, konsisten untuk TV & Admin).
 */
const SVG_PATHS = {
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  mapPin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  play: '<polygon points="5 3 19 12 5 21 5 3"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  atSign: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/>',
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  alertTriangle: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
  externalLink: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  volume2: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  volumeX: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
};

export function createIcon(name, size = 18, className = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  // Hanya menggunakan definisi SVG statis internal (bukan data input pengguna)
  svg.innerHTML = SVG_PATHS[name] || SVG_PATHS.tv;
  return svg;
}

/**
 * Menampilkan toast notification non-blocking.
 */
export function showToast(message, type = 'info', durationMs = 3500) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = el('div', { className: `toast ${type}` }, [
    createIcon(type === 'error' ? 'alertTriangle' : type === 'success' ? 'checkCircle' : 'bell', 18),
    el('span', { text: message })
  ]);
  container.appendChild(toast);
  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    window.setTimeout(() => toast.remove(), 260);
  }, durationMs);
}

/**
 * Menampilkan modal dialog berbasis DOM aman.
 */
export function openModal({ title, bodyNode, footerNodes = [], onClose = null, maxWidth = '680px' }) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};
  root.textContent = '';

  const close = () => {
    root.textContent = '';
    if (typeof onClose === 'function') onClose();
  };

  const backdrop = el('div', {
    className: 'modal-backdrop',
    onClick: (e) => {
      if (e.target === backdrop) close();
    }
  });

  const box = el('div', { className: 'modal-box', style: { maxWidth } });
  const header = el('div', { className: 'modal-header' }, [
    el('h3', { className: 'text-lg font-bold text-[#035B71]', text: title }),
    el('button', {
      type: 'button',
      className: 'btn btn-outline btn-sm',
      'aria-label': 'Tutup dialog',
      onClick: close
    }, createIcon('x', 16))
  ]);

  const body = el('div', { className: 'modal-body' }, bodyNode);
  box.appendChild(header);
  box.appendChild(body);

  if (footerNodes.length) {
    box.appendChild(el('div', { className: 'modal-footer' }, footerNodes));
  }

  backdrop.appendChild(box);
  root.appendChild(backdrop);
  return close;
}

/**
 * Confirmation dialog dengan Promise<boolean>.
 */
export function confirmDialog({ title = 'Konfirmasi', message = 'Lanjutkan tindakan ini?', confirmLabel = 'Ya, Lanjutkan', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      close();
      resolve(val);
    };

    const bodyNode = el('p', { className: 'text-sm text-[#172033] leading-relaxed', text: message });
    const close = openModal({
      title,
      bodyNode,
      maxWidth: '460px',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
      footerNodes: [
        el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => finish(false) }),
        el('button', {
          type: 'button',
          className: danger ? 'btn btn-danger' : 'btn btn-primary',
          text: confirmLabel,
          onClick: () => finish(true)
        })
      ]
    });
  });
}

/**
 * Unduh objek JSON sebagai file lokal.
 */
export function downloadJsonFile(data, filename = 'content.json') {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
