/**
 * ticker.js
 * Komponen Running Text (Footer TV 8vh & Live Preview Admin):
 * - Smooth continuous marquee tanpa jeda kosong panjang (teknik duplicate track -50%)
 * - Filter ketat status aktif, periode tanggal, prioritas, dan konfigurasi screen
 * - Kecepatan konstan berbasis piksel/detik (speedPxPerSec + preset kecepatan)
 *   sehingga kecepatan tetap stabil baik untuk 1 maupun banyak pengumuman
 * - Warna kategori & identitas resmi itpln.ac.id / @itpln
 */

import { createIcon, el, getNowWIB, isWithinDateRange } from './utils.js';

const CATEGORY_COLORS = {
  info: '#00B6B9',
  akademik: '#38BDF8',
  event: '#FFC72C',
  penting: '#F59E0B',
  darurat: '#EF4444'
};

const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2 };

export const TICKER_SPEED_PRESETS = [
  { id: 'very_slow', label: 'Sangat Lambat', pxPerSec: 45 },
  { id: 'slow', label: 'Lambat', pxPerSec: 65 },
  { id: 'normal', label: 'Normal', pxPerSec: 90 },
  { id: 'fast', label: 'Cepat', pxPerSec: 130 },
  { id: 'very_fast', label: 'Sangat Cepat', pxPerSec: 175 }
];

export function resolveTickerSpeedPxPerSec(tickerCfg = {}) {
  const numeric = Number(tickerCfg?.speedPxPerSec);
  if (Number.isFinite(numeric) && numeric >= 25 && numeric <= 250) {
    return numeric;
  }
  const preset = TICKER_SPEED_PRESETS.find((p) => p.id === tickerCfg?.speedPreset);
  if (preset) return preset.pxPerSec;
  // Backward compatibility jika hanya ada speedSeconds (semakin kecil detik = semakin cepat)
  if (Number.isFinite(Number(tickerCfg?.speedSeconds)) && Number(tickerCfg.speedSeconds) > 0) {
    const mapped = Math.round(3420 / Number(tickerCfg.speedSeconds));
    return Math.max(30, Math.min(220, mapped));
  }
  return 90;
}

export function isItemActive(item) {
  return Boolean(item) && item.active !== false && item.active !== 'false' && item.active !== 0;
}

export function selectActiveTickerItems(announcements = [], screenConfig = {}, todayStr = getNowWIB().dateStr) {
  let list = (announcements || []).filter((item) =>
    isItemActive(item) &&
    (item.mode === 'ticker' || !item.mode) &&
    isWithinDateRange(todayStr, item.startDate, item.endDate)
  );

  if (Array.isArray(screenConfig?.tickerIds) && screenConfig.tickerIds.length > 0) {
    const allowed = new Set(screenConfig.tickerIds);
    list = list.filter((i) => allowed.has(i.id));
  }

  list.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2));
  return list;
}

export class TickerController {
  constructor({ mountEl, announcements, settings, screenConfig, compact = false }) {
    this.mountEl = mountEl;
    this.announcements = announcements || [];
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.compact = compact;
    this._rafId = null;
  }

  render() {
    if (!this.mountEl) return;
    if (this._rafId) {
      window.cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    const tickerCfg = this.settings?.ticker || {};
    const items = selectActiveTickerItems(this.announcements, this.screenConfig);

    const displayItems = items.length > 0
      ? items
      : [{
          id: 'default-ticker',
          text: 'Institut Teknologi PLN — Kampus Modern Berbasis Energi dan Teknologi Masa Depan.',
          category: 'info'
        }];

    const labelBox = el('div', { className: 'tv-ticker-label' }, [
      createIcon('megaphone', this.compact ? 15 : 18),
      el('span', { text: tickerCfg.label || 'INFORMASI KAMPUS' })
    ]);

    const buildGroup = () => {
      const group = el('div', { className: 'tv-ticker-group' });
      displayItems.forEach((item) => {
        const dotColor = CATEGORY_COLORS[item.category] || CATEGORY_COLORS.info;
        const entry = el('span', { className: 'tv-ticker-item' }, [
          el('span', { className: 'tv-ticker-cat-dot', style: { backgroundColor: dotColor } }),
          el('span', { text: item.text }),
          el('span', { className: 'tv-ticker-sep', text: '•' })
        ]);
        group.appendChild(entry);
      });
      return group;
    };

    const pxPerSec = resolveTickerSpeedPxPerSec(tickerCfg);
    // Estimasi awal sebelum layout selesai diukur
    const totalChars = displayItems.reduce((sum, i) => sum + (i.text?.length || 0) + 8, 0);
    const estWidthPx = Math.max(600, totalChars * 11);
    const estDurationSec = Math.max(4, +(estWidthPx / pxPerSec).toFixed(2));

    const firstGroup = buildGroup();
    const secondGroup = buildGroup();
    const track = el('div', {
      className: 'tv-ticker-track',
      style: { '--ticker-duration': `${estDurationSec}s` }
    }, [firstGroup, secondGroup]);

    const viewport = el('div', { className: 'tv-ticker-viewport' }, track);

    const identity = el('div', { className: 'tv-footer-identity' }, [
      el('span', { className: 'tv-footer-identity-item' }, [
        createIcon('globe', this.compact ? 14 : 16),
        el('span', { text: tickerCfg.websiteText || 'itpln.ac.id' })
      ]),
      el('span', { className: 'tv-footer-identity-item' }, [
        createIcon('instagram', this.compact ? 14 : 16),
        el('span', { text: tickerCfg.socialText || '@itpln' })
      ])
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(labelBox);
    this.mountEl.appendChild(viewport);
    this.mountEl.appendChild(identity);

    // Ukur lebar piksel aktual satu grup agar kecepatan px/detik persis dan konsisten
    this._rafId = window.requestAnimationFrame(() => {
      this._rafId = null;
      const measuredW = firstGroup.getBoundingClientRect().width;
      if (measuredW > 50) {
        const exactDuration = Math.max(4, +(measuredW / pxPerSec).toFixed(2));
        track.style.setProperty('--ticker-duration', `${exactDuration}s`);
      }
    });
  }

  updateData({ announcements, settings, screenConfig }) {
    this.announcements = announcements || [];
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.render();
  }

  destroy() {
    if (this._rafId) {
      window.cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.mountEl) this.mountEl.textContent = '';
  }
}
