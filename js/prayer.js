/**
 * prayer.js
 * Modul Jadwal Sholat & Peringatan Adzan (Kemenag RI / WIB) untuk TV Informasi ITPLN 2.0:
 * - Strategi 3 lapis tanpa backend & tanpa library eksternal:
 *   1. API MyQuran Kemenag RI (CORS *, resmi Kota Jakarta 1301 & kota Indonesia lain)
 *   2. Fallback API Aladhan (Method 20 = Kemenag RI)
 *   3. Fallback perhitungan astronomi solar offline Kemenag RI (Fajr 20°, Isha 18°, Shafi'i, ihtiyat +2 mnt)
 * - Menampilkan jadwal sholat berikutnya + hitung mundur real-time di Header TV.
 * - Menampilkan kartu peringatan kecil di kanan atas selama durasi adzan (default 3 menit).
 */

import { addDaysToDateStr, createIcon, el, formatDayNameWIB, getNowWIB, pad2 } from './utils.js';

const PRAYER_CACHE_KEY = 'itpln_tv_prayer_cache_v1';

export const PRAYER_CITIES = [
  { id: '1301', name: 'DKI Jakarta', lat: -6.1683, lng: 106.7263 },
  { id: '1108', name: 'Kota Tangerang', lat: -6.1783, lng: 106.6319 },
  { id: '1109', name: 'Kota Tangerang Selatan', lat: -6.2886, lng: 106.7179 },
  { id: '1221', name: 'Kota Bekasi', lat: -6.2383, lng: 106.9756 },
  { id: '1222', name: 'Kota Depok', lat: -6.4025, lng: 106.7942 },
  { id: '1220', name: 'Kota Bogor', lat: -6.5971, lng: 106.8060 },
  { id: '1219', name: 'Kota Bandung', lat: -6.9175, lng: 107.6191 },
  { id: '1638', name: 'Kota Surabaya', lat: -7.2575, lng: 112.7521 }
];

const PRAYER_ORDER = [
  { key: 'subuh', label: 'Subuh' },
  { key: 'dzuhur', label: 'Dzuhur' },
  { key: 'ashar', label: 'Ashar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isya', label: 'Isya' }
];

function parseHHMMToMinutes(str) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(str || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatMinutesAsDotWIB(totalMinutes) {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${pad2(h)}.${pad2(m)}`;
}

function formatMinutesAsColon(totalMinutes) {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function formatSecondsHMS(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

function formatSecondsMS(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${pad2(mm)}:${pad2(ss)}`;
}

/**
 * Perhitungan astronomi solar offline sesuai parameter Kemenag RI:
 * Fajr 20°, Isha 18°, Ashar Syafi'i (factor 1), ihtiyat +2 menit, timezone WIB (+7).
 */
export function computeOfflinePrayerTimesWIB(dateStr, lat = -6.1683, lng = 106.7263) {
  const [year, month, day] = String(dateStr || getNowWIB().dateStr).split('-').map(Number);
  const d2r = (deg) => (deg * Math.PI) / 180;
  const r2d = (rad) => (rad * 180) / Math.PI;
  const fixAngle = (a) => a - 360 * Math.floor(a / 360);

  // Julian Date pada 00:00 UTC
  let y = year;
  let m = month;
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
  const D = jd - 2451545.0;

  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * Math.sin(d2r(g)) + 0.020 * Math.sin(d2r(2 * g)));
  const e = 23.439 - 0.00000036 * D;
  const RA = r2d(Math.atan2(Math.cos(d2r(e)) * Math.sin(d2r(L)), Math.cos(d2r(L)))) / 15;
  const decl = r2d(Math.asin(Math.sin(d2r(e)) * Math.sin(d2r(L))));
  const eqt = (q / 15) - ((RA % 24) + 24) % 24;
  const eqtFixed = eqt > 12 ? eqt - 24 : (eqt < -12 ? eqt + 24 : eqt);

  const tz = 7; // WIB (Asia/Jakarta)
  const noon = 12 + tz - (lng / 15) - eqtFixed;

  const hourAngle = (angleDeg) => {
    const cosH = (-Math.sin(d2r(angleDeg)) - Math.sin(d2r(lat)) * Math.sin(d2r(decl))) /
      (Math.cos(d2r(lat)) * Math.cos(d2r(decl)));
    const clamped = Math.max(-1, Math.min(1, cosH));
    return r2d(Math.acos(clamped)) / 15;
  };

  const asrAngle = -r2d(Math.atan(1 / (1 + Math.tan(Math.abs(d2r(lat - decl))))));

  const fajrH = noon - hourAngle(20);
  const dzuhurH = noon;
  const asharH = noon + hourAngle(asrAngle);
  const maghribH = noon + hourAngle(0.833);
  const isyaH = noon + hourAngle(18);

  // Ihtiyat +2 menit standar Kemenag RI
  const toColon = (hoursVal, ihtiyatMin = 2) => formatMinutesAsColon(Math.round(hoursVal * 60) + ihtiyatMin);

  return {
    date: dateStr,
    subuh: toColon(fajrH, 2),
    dzuhur: toColon(dzuhurH, 2),
    ashar: toColon(asharH, 2),
    maghrib: toColon(maghribH, 2),
    isya: toColon(isyaH, 2),
    source: 'offline_kemenag'
  };
}

function readPrayerCache(cacheKey) {
  try {
    const raw = localStorage.getItem(PRAYER_CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw);
    return store?.[cacheKey] || null;
  } catch {
    return null;
  }
}

function writePrayerCache(cacheKey, schedule) {
  try {
    const raw = localStorage.getItem(PRAYER_CACHE_KEY);
    const store = raw ? JSON.parse(raw) : {};
    store[cacheKey] = schedule;
    // Batasi maksimal 8 entri cache agar localStorage tetap ramping
    const keys = Object.keys(store);
    if (keys.length > 8) {
      keys.sort().slice(0, keys.length - 8).forEach((k) => delete store[k]);
    }
    localStorage.setItem(PRAYER_CACHE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota error
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 6000, externalSignal = null) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
  }
}

/**
 * Memuat jadwal sholat 5 waktu untuk 1 tanggal (YYYY-MM-DD):
 * Cache harian -> MyQuran Kemenag RI -> Aladhan Method 20 -> Offline Astronomi Kemenag RI.
 */
export async function fetchPrayerScheduleForDate(dateStr, prayerSettings = {}, signal = null) {
  const cityId = String(prayerSettings?.cityId || '1301').replace(/[^0-9]/g, '') || '1301';
  const presetCity = PRAYER_CITIES.find((c) => c.id === cityId) || PRAYER_CITIES[0];
  const lat = Number.isFinite(Number(prayerSettings?.lat)) ? Number(prayerSettings.lat) : presetCity.lat;
  const lng = Number.isFinite(Number(prayerSettings?.lng)) ? Number(prayerSettings.lng) : presetCity.lng;

  const cacheKey = `${cityId}:${dateStr}`;
  const cached = readPrayerCache(cacheKey);
  if (cached && cached.subuh && cached.dzuhur && cached.ashar && cached.maghrib && cached.isya) {
    return cached;
  }

  const [yyyy, mm, dd] = dateStr.split('-');

  // 1. Primary: MyQuran API v2 (Data Resmi Kemenag RI)
  try {
    const data = await fetchJsonWithTimeout(
      `https://api.myquran.com/v2/sholat/jadwal/${cityId}/${yyyy}/${mm}/${dd}`,
      6000,
      signal
    );
    const j = data?.data?.jadwal;
    if (j && j.subuh && j.dzuhur && j.ashar && j.maghrib && j.isya) {
      const schedule = {
        date: dateStr,
        subuh: j.subuh,
        dzuhur: j.dzuhur,
        ashar: j.ashar,
        maghrib: j.maghrib,
        isya: j.isya,
        location: data?.data?.lokasi || presetCity.name,
        source: 'kemenag_api'
      };
      writePrayerCache(cacheKey, schedule);
      return schedule;
    }
  } catch {
    // lanjut ke fallback 2
  }

  // 2. Secondary: Aladhan API (Method 20 = Kemenag RI)
  try {
    const data = await fetchJsonWithTimeout(
      `https://api.aladhan.com/v1/timings/${dd}-${mm}-${yyyy}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&method=20`,
      6000,
      signal
    );
    const t = data?.data?.timings;
    if (t && t.Fajr && t.Dhuhr && t.Asr && t.Maghrib && t.Isha) {
      const clean = (s) => String(s).slice(0, 5);
      const schedule = {
        date: dateStr,
        subuh: clean(t.Fajr),
        dzuhur: clean(t.Dhuhr),
        ashar: clean(t.Asr),
        maghrib: clean(t.Maghrib),
        isya: clean(t.Isha),
        location: prayerSettings?.cityName || presetCity.name,
        source: 'aladhan_kemenag'
      };
      writePrayerCache(cacheKey, schedule);
      return schedule;
    }
  } catch {
    // lanjut ke fallback 3 offline
  }

  // 3. Offline Astronomical Kemenag RI Formula (selalu tersedia)
  return computeOfflinePrayerTimesWIB(dateStr, lat, lng);
}

/**
 * Mengevaluasi status sholat aktual:
 * - Apakah sedang berada dalam jendela peringatan Adzan (default 3 menit = 180 detik)
 * - Jadwal sholat selanjutnya + sisa waktu mundur HH:MM:SS
 */
export function evaluatePrayerState(scheduleToday, scheduleTomorrow, nowDate = new Date(), prayerSettings = {}, testAdzanStartMs = null) {
  const wib = getNowWIB(nowDate);
  const nowSecOfDay = wib.hour * 3600 + wib.minute * 60 + wib.second;
  const offsetMin = Math.max(-10, Math.min(10, Number(prayerSettings?.offsetMinutes) || 0));
  const adzanDurSec = Math.max(30, Math.min(600, Math.round((Number(prayerSettings?.adzanDurationMinutes ?? 3) || 3) * 60)));
  const isFriday = formatDayNameWIB(nowDate).toLowerCase() === 'jumat';

  const entriesToday = PRAYER_ORDER.map((p) => {
    const baseMin = parseHHMMToMinutes(scheduleToday?.[p.key]);
    if (baseMin === null) return null;
    const adjMin = baseMin + offsetMin;
    const displayName = (p.key === 'dzuhur' && isFriday) ? 'Sholat Jumat' : p.label;
    return {
      key: p.key,
      label: p.label,
      displayName,
      minutes: adjMin,
      seconds: adjMin * 60,
      timeDot: formatMinutesAsDotWIB(adjMin),
      isTomorrow: false
    };
  }).filter(Boolean);

  // Cari sholat berikutnya
  let nextPrayer = entriesToday.find((e) => e.seconds > nowSecOfDay) || null;
  let countdownSec = 0;

  if (nextPrayer) {
    countdownSec = nextPrayer.seconds - nowSecOfDay;
  } else {
    // Sudah melewati Isya -> hitung mundur ke Subuh esok hari
    const tomSubuhBase = parseHHMMToMinutes(scheduleTomorrow?.subuh) ?? parseHHMMToMinutes(scheduleToday?.subuh) ?? (4 * 60 + 15);
    const adjTomMin = tomSubuhBase + offsetMin;
    nextPrayer = {
      key: 'subuh',
      label: 'Subuh',
      displayName: 'Subuh',
      minutes: adjTomMin,
      seconds: adjTomMin * 60,
      timeDot: formatMinutesAsDotWIB(adjTomMin),
      isTomorrow: true
    };
    countdownSec = (86400 - nowSecOfDay) + nextPrayer.seconds;
  }

  // Mode Simulasi Uji Peringatan Adzan (?testadzan=1)
  if (testAdzanStartMs !== null) {
    const elapsedSec = Math.floor((Date.now() - testAdzanStartMs) / 1000);
    if (elapsedSec >= 0 && elapsedSec < adzanDurSec) {
      return {
        isAdzan: true,
        isTestAdzan: true,
        activePrayer: nextPrayer,
        adzanRemainingSec: adzanDurSec - elapsedSec,
        adzanTotalSec: adzanDurSec,
        adzanRemainingStr: formatSecondsMS(adzanDurSec - elapsedSec),
        nextPrayer,
        countdownSec,
        countdownStr: formatSecondsHMS(countdownSec)
      };
    }
  }

  // Cek apakah waktu aktual WIB sedang dalam jendela 0..adzanDurSec setelah salah satu waktu sholat
  let activeAdzan = null;
  let adzanRemainingSec = 0;
  for (const e of entriesToday) {
    const diff = nowSecOfDay - e.seconds;
    if (diff >= 0 && diff < adzanDurSec) {
      activeAdzan = e;
      adzanRemainingSec = adzanDurSec - diff;
      break;
    }
  }

  return {
    isAdzan: Boolean(activeAdzan),
    isTestAdzan: false,
    activePrayer: activeAdzan,
    adzanRemainingSec,
    adzanTotalSec: adzanDurSec,
    adzanRemainingStr: formatSecondsMS(adzanRemainingSec),
    nextPrayer,
    countdownSec,
    countdownStr: formatSecondsHMS(countdownSec)
  };
}

/**
 * Controller Widget Jadwal Sholat di Header TV + Kartu Peringatan Adzan 3 Menit di Kanan Atas.
 */
export class PrayerWidgetController {
  constructor({ headerSlotEl, alertMountEl, settings = {}, testAdzan = false }) {
    this.headerSlotEl = headerSlotEl;
    this.alertMountEl = alertMountEl;
    this.settings = settings || {};
    this.testAdzanStartMs = testAdzan ? Date.now() : null;

    this.scheduleToday = null;
    this.scheduleTomorrow = null;
    this.loadedDateStr = '';
    this.tickTimer = null;
    this.abortCtrl = null;
    this.destroyed = false;

    // Elemen DOM tercache agar update per detik sangat ringan (tanpa rebuild DOM)
    this.headerPillEl = null;
    this.headerNameEl = null;
    this.headerTimeEl = null;
    this.headerCountdownEl = null;

    this.alertCardEl = null;
    this.alertTitleEl = null;
    this.alertMetaEl = null;
    this.alertTimerEl = null;
    this.alertProgressEl = null;
  }

  _getPrayerCfg() {
    return {
      enabled: true,
      cityId: '1301',
      cityName: 'DKI Jakarta',
      adzanDurationMinutes: 3,
      offsetMinutes: 0,
      lat: -6.1683,
      lng: 106.7263,
      ...(this.settings?.prayer || {})
    };
  }

  async start() {
    this._buildDom();
    const cfg = this._getPrayerCfg();
    if (!cfg.enabled) {
      this._setVisible(false);
      return;
    }
    this._setVisible(true);
    await this._ensureSchedulesLoaded(getNowWIB().dateStr);
    this._tick();
    this.tickTimer = window.setInterval(() => this._tick(), 1000);
  }

  async updateSettings(newSettings) {
    this.settings = newSettings || {};
    const cfg = this._getPrayerCfg();
    if (!cfg.enabled) {
      if (this.tickTimer) {
        window.clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
      this._setVisible(false);
      if (this.alertCardEl) this.alertCardEl.classList.add('hidden');
      return;
    }
    this._setVisible(true);
    this.loadedDateStr = '';
    await this._ensureSchedulesLoaded(getNowWIB().dateStr);
    this._tick();
    if (!this.tickTimer && !this.destroyed) {
      this.tickTimer = window.setInterval(() => this._tick(), 1000);
    }
  }

  _buildDom() {
    if (this.headerSlotEl && !this.headerPillEl) {
      this.headerNameEl = el('span', { className: 'tv-prayer-name', text: 'SHOLAT' });
      this.headerTimeEl = el('span', { className: 'tv-prayer-time tabular-nums', text: '--.--' });
      this.headerCountdownEl = el('span', { className: 'tv-prayer-cd tabular-nums', text: '--:--:--' });

      this.headerPillEl = el('div', {
        className: 'tv-prayer-pill',
        title: 'Jadwal sholat selanjutnya & hitung mundur (WIB)'
      }, [
        el('span', { className: 'tv-prayer-icon' }, createIcon('moon', 15)),
        el('div', { className: 'tv-prayer-text-col' }, [
          el('div', { className: 'tv-prayer-top-row' }, [this.headerNameEl, this.headerTimeEl]),
          this.headerCountdownEl
        ])
      ]);
      this.headerSlotEl.textContent = '';
      this.headerSlotEl.appendChild(this.headerPillEl);
    }

    if (this.alertMountEl && !this.alertCardEl) {
      this.alertTimerEl = el('span', { className: 'tv-adzan-timer tabular-nums', text: '03:00' });
      this.alertTitleEl = el('div', { className: 'tv-adzan-title', text: 'Telah Masuk Waktu Sholat' });
      this.alertMetaEl = el('div', { className: 'tv-adzan-meta', text: 'WIB • DKI Jakarta' });
      this.alertProgressEl = el('div', { className: 'tv-adzan-progress-fill' });

      this.alertCardEl = el('aside', {
        className: 'tv-adzan-toast hidden',
        role: 'status',
        'aria-live': 'polite'
      }, [
        el('div', { className: 'tv-adzan-head' }, [
          el('div', { className: 'tv-adzan-badge' }, [
            el('span', { className: 'tv-adzan-dot' }),
            el('span', { text: 'WAKTU ADZAN' })
          ]),
          this.alertTimerEl
        ]),
        this.alertTitleEl,
        this.alertMetaEl,
        el('div', { className: 'tv-adzan-progress-track' }, this.alertProgressEl)
      ]);
      this.alertMountEl.appendChild(this.alertCardEl);
    }
  }

  _setVisible(visible) {
    if (this.headerSlotEl) {
      this.headerSlotEl.style.display = visible ? '' : 'none';
    }
  }

  async _ensureSchedulesLoaded(todayStr) {
    if (this.loadedDateStr === todayStr && this.scheduleToday) return;
    this.loadedDateStr = todayStr;
    const cfg = this._getPrayerCfg();
    const tomorrowStr = addDaysToDateStr(todayStr, 1);

    // Sediakan jadwal offline instan terlebih dahulu agar tidak pernah '--.--' saat menunggu jaringan
    if (!this.scheduleToday) {
      this.scheduleToday = computeOfflinePrayerTimesWIB(todayStr, cfg.lat, cfg.lng);
      this.scheduleTomorrow = computeOfflinePrayerTimesWIB(tomorrowStr, cfg.lat, cfg.lng);
    }

    try {
      if (this.abortCtrl) this.abortCtrl.abort();
      this.abortCtrl = new AbortController();
      const [todaySched, tomSched] = await Promise.all([
        fetchPrayerScheduleForDate(todayStr, cfg, this.abortCtrl.signal),
        fetchPrayerScheduleForDate(tomorrowStr, cfg, this.abortCtrl.signal)
      ]);
      if (this.destroyed) return;
      this.scheduleToday = todaySched;
      this.scheduleTomorrow = tomSched;
    } catch {
      // Tetap memakai jadwal offline Kemenag RI
    }
  }

  _tick() {
    if (this.destroyed) return;
    const nowDate = new Date();
    const wib = getNowWIB(nowDate);
    if (wib.dateStr !== this.loadedDateStr) {
      this._ensureSchedulesLoaded(wib.dateStr);
    }
    if (!this.scheduleToday) return;

    const cfg = this._getPrayerCfg();
    const state = evaluatePrayerState(this.scheduleToday, this.scheduleTomorrow, nowDate, cfg, this.testAdzanStartMs);

    // 1. Update Header Pill (jadwal sholat berikutnya + hitung mundur)
    if (this.headerPillEl) {
      if (state.isAdzan && state.activePrayer) {
        this.headerPillEl.classList.add('adzan-active');
        this.headerNameEl.textContent = `ADZAN ${state.activePrayer.label.toUpperCase()}`;
        this.headerTimeEl.textContent = state.activePrayer.timeDot;
        this.headerCountdownEl.textContent = `Sisa ${state.adzanRemainingStr}`;
      } else if (state.nextPrayer) {
        this.headerPillEl.classList.remove('adzan-active');
        this.headerNameEl.textContent = state.nextPrayer.label.toUpperCase();
        this.headerTimeEl.textContent = state.nextPrayer.timeDot;
        this.headerCountdownEl.textContent = `-${state.countdownStr}`;
      }
    }

    // 2. Update Kartu Peringatan Kecil di Kanan Atas (tampil hanya saat Adzan, default 3 menit)
    if (this.alertCardEl) {
      if (state.isAdzan && state.activePrayer) {
        const cityLabel = cfg.cityName || this.scheduleToday?.location || 'DKI Jakarta';
        this.alertTitleEl.textContent = `Masuk Waktu ${state.activePrayer.displayName}`;
        this.alertMetaEl.textContent = `${state.activePrayer.timeDot} WIB • ${cityLabel}${state.isTestAdzan ? ' (Simulasi)' : ''}`;
        this.alertTimerEl.textContent = state.adzanRemainingStr;
        const pct = Math.max(0, Math.min(100, (state.adzanRemainingSec / state.adzanTotalSec) * 100));
        this.alertProgressEl.style.width = `${pct}%`;
        this.alertCardEl.classList.remove('hidden');
      } else {
        this.alertCardEl.classList.add('hidden');
      }
    }
  }

  destroy() {
    this.destroyed = true;
    if (this.tickTimer) window.clearInterval(this.tickTimer);
    this.tickTimer = null;
    if (this.abortCtrl) this.abortCtrl.abort();
    if (this.alertCardEl) this.alertCardEl.remove();
    this.alertCardEl = null;
    this.headerPillEl = null;
  }
}
