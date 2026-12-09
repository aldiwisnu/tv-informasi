/**
 * agenda.js
 * Engine perhitungan status agenda pimpinan berdasarkan waktu WIB (Asia/Jakarta),
 * pengurutan prioritas, penggabungan multi-pimpinan, countdown agenda terdekat,
 * auto-pagination adaptif (3-5 item per 10 detik), dan tampilan alternatif saat kosong.
 */

import {
  addDaysToDateStr,
  createIcon,
  el,
  formatAgendaTime,
  formatDateStrIndo,
  getNowWIB,
  isValidDateStr,
  timeStrToMinutes
} from './utils.js';

const PRIORITY_WEIGHT = { urgent: 0, high: 1, normal: 2 };
const STATUS_ORDER = { ongoing: 0, soon: 1, upcoming: 2, finished: 3, cancelled: 4 };

/**
 * Menghitung status agenda secara akurat dan konsisten terhadap waktu WIB.
 * Status tidak pernah bertentangan:
 * - cancelled -> Dibatalkan (merah)
 * - ongoing   -> Sedang Berlangsung (hijau)
 * - soon      -> Segera Dimulai (kuning, default 15 menit sebelumnya)
 * - upcoming  -> Akan Datang (biru)
 * - finished  -> Selesai (abu-abu)
 */
export function computeAgendaStatus(agenda, nowWIB, agendaSettings = {}) {
  if (agenda.cancelled) {
    return { code: 'cancelled', label: 'Dibatalkan', minutesUntilStart: null };
  }

  const todayStr = nowWIB.dateStr;
  if (!isValidDateStr(agenda.date)) {
    return { code: 'upcoming', label: 'Akan Datang', minutesUntilStart: null };
  }

  if (agenda.date > todayStr) {
    return { code: 'upcoming', label: 'Akan Datang', minutesUntilStart: null };
  }

  if (agenda.date < todayStr) {
    return { code: 'finished', label: 'Selesai', minutesUntilStart: null };
  }

  const startMin = timeStrToMinutes(agenda.startTime);
  const endMin = timeStrToMinutes(agenda.endTime);
  const nowMin = nowWIB.minutesOfDay;
  const soonThreshold = Number(agendaSettings.soonThresholdMinutes ?? 15);
  const openDuration = Number(agendaSettings.openEndedDurationMinutes ?? 120);

  if (startMin === null) {
    return { code: 'upcoming', label: 'Tentatif', minutesUntilStart: null };
  }

  // Penanganan agenda tanpa jam selesai yang jelas
  const effectiveEndMin = endMin !== null && endMin > startMin
    ? endMin
    : Math.min(24 * 60, startMin + openDuration);

  if (nowMin >= startMin && nowMin < effectiveEndMin) {
    return {
      code: 'ongoing',
      label: endMin === null ? 'Berlangsung' : 'Sedang Berlangsung',
      minutesUntilStart: 0
    };
  }

  if (nowMin < startMin) {
    const diff = startMin - nowMin;
    if (diff <= soonThreshold) {
      return { code: 'soon', label: 'Segera Dimulai', minutesUntilStart: diff };
    }
    return { code: 'upcoming', label: 'Akan Datang', minutesUntilStart: diff };
  }

  return { code: 'finished', label: 'Selesai', minutesUntilStart: null };
}

/**
 * Menggabungkan agenda yang memiliki tanggal, jam, judul, lokasi, dan status batal identik
 * agar beberapa pimpinan tampil dalam satu kartu yang bersih.
 */
export function mergeDuplicateAgendas(list) {
  const map = new Map();
  for (const item of list) {
    const key = [
      item.date || '',
      item.startTime || '',
      item.endTime || '',
      (item.title || '').trim().toLowerCase(),
      (item.location || '').trim().toLowerCase(),
      item.cancelled ? '1' : '0'
    ].join('|');

    if (!map.has(key)) {
      map.set(key, { ...item, leaders: Array.isArray(item.leaders) ? [...item.leaders] : [] });
    } else {
      const existing = map.get(key);
      const mergedLeaders = new Set([...existing.leaders, ...(item.leaders || [])]);
      existing.leaders = Array.from(mergedLeaders);
      if ((PRIORITY_WEIGHT[item.priority] ?? 2) < (PRIORITY_WEIGHT[existing.priority] ?? 2)) {
        existing.priority = item.priority;
      }
    }
  }
  return Array.from(map.values());
}

/**
 * Menyaring dan mengurutkan agenda berdasarkan scope ('today' | 'tomorrow' | 'next_week'),
 * filter pimpinan per screen, serta opsi hideCompleted & mergeMultiLeader.
 */
export function selectAgendasForScope({
  agendas = [],
  scope = 'today',
  nowWIB = getNowWIB(),
  leaderFilter = [],
  agendaSettings = {}
}) {
  const todayStr = nowWIB.dateStr;
  const tomorrowStr = addDaysToDateStr(todayStr, 1);
  const weekStartStr = addDaysToDateStr(todayStr, 2);
  const weekEndStr = addDaysToDateStr(todayStr, 14);

  // Hanya tampilkan agenda yang telah disetujui untuk publikasi
  let filtered = agendas.filter((a) => Boolean(a && a.published));

  // Filter pimpinan bila layar menggunakan filter khusus
  if (Array.isArray(leaderFilter) && leaderFilter.length > 0) {
    const allowed = new Set(leaderFilter);
    filtered = filtered.filter((a) => Array.isArray(a.leaders) && a.leaders.some((l) => allowed.has(l)));
  }

  // Filter berdasarkan rentang tanggal scope
  if (scope === 'today') {
    filtered = filtered.filter((a) => a.date === todayStr);
  } else if (scope === 'tomorrow') {
    filtered = filtered.filter((a) => a.date === tomorrowStr);
  } else if (scope === 'next_week') {
    filtered = filtered.filter((a) => a.date >= weekStartStr && a.date <= weekEndStr);
  }

  // Opsi gabungkan agenda dengan beberapa pimpinan
  if (agendaSettings.mergeMultiLeader !== false) {
    filtered = mergeDuplicateAgendas(filtered);
  }

  // Hitung status tiap agenda
  let enriched = filtered.map((a) => ({
    ...a,
    _status: computeAgendaStatus(a, nowWIB, agendaSettings)
  }));

  // Opsi sembunyikan agenda selesai (hanya berlaku pada hari ini)
  if (scope === 'today' && agendaSettings.hideCompleted) {
    enriched = enriched.filter((a) => a._status.code !== 'finished');
  }

  // Urutkan: Ongoing -> Soon -> Upcoming -> Finished -> Cancelled, lalu tanggal, jam mulai, prioritas
  enriched.sort((a, b) => {
    const sa = STATUS_ORDER[a._status.code] ?? 9;
    const sb = STATUS_ORDER[b._status.code] ?? 9;
    if (sa !== sb) return sa - sb;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const ta = timeStrToMinutes(a.startTime) ?? 9999;
    const tb = timeStrToMinutes(b.startTime) ?? 9999;
    if (ta !== tb) return ta - tb;
    return (PRIORITY_WEIGHT[a.priority] ?? 2) - (PRIORITY_WEIGHT[b.priority] ?? 2);
  });

  return enriched;
}

function formatCountdownText(minutes) {
  if (minutes === null || minutes === undefined) return '';
  if (minutes <= 0) return 'Dimulai sekarang';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs} jam ${mins} menit lagi`;
  if (hrs > 0) return `${hrs} jam lagi`;
  return `${mins} menit lagi`;
}

/**
 * Controller Panel Agenda TV dengan auto-pagination & pembaruan status otomatis.
 */
export class AgendaPanelController {
  constructor({ mountEl, agendas, events, settings, screenConfig, fullscreenGrid = false, compact = false, slideDurationSec = 0 }) {
    this.mountEl = mountEl;
    this.agendas = agendas || [];
    this.events = events || [];
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.fullscreenGrid = Boolean(fullscreenGrid);
    this.compact = Boolean(compact);
    this.slideDurationSec = Number(slideDurationSec) || 0;

    this.pageIndex = 0;
    this.activeScope = 'today';
    this.pageTimer = null;
    this.statusTimer = null;
    this.progressTimer = null;
    this.lastDateStr = getNowWIB().dateStr;
  }

  start() {
    this.render();
    const intervalSec = Math.max(5, Number(this.settings?.agenda?.pageIntervalSeconds || 10));
    this.pageTimer = window.setInterval(() => {
      this._advancePage();
    }, intervalSec * 1000);

    // Perbarui status & cek pergantian hari setiap 15 detik
    this.statusTimer = window.setInterval(() => {
      const now = getNowWIB();
      if (now.dateStr !== this.lastDateStr) {
        this.lastDateStr = now.dateStr;
        this.pageIndex = 0;
      }
      this.render();
    }, 15000);
  }

  updateData({ agendas, events, settings, screenConfig }) {
    this.agendas = agendas || [];
    this.events = events || [];
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.render();
  }

  destroy() {
    if (this.pageTimer) window.clearInterval(this.pageTimer);
    if (this.statusTimer) window.clearInterval(this.statusTimer);
    if (this.progressTimer) window.clearInterval(this.progressTimer);
    this.pageTimer = null;
    this.statusTimer = null;
    this.progressTimer = null;
  }

  _getAdaptiveItemsPerPage() {
    if (this.fullscreenGrid) {
      return window.innerHeight <= 800 ? 4 : 6;
    }
    const configured = Number(this.settings?.agenda?.itemsPerPage || 4);
    const clamped = Math.max(3, Math.min(5, configured));
    if (this.compact) return Math.min(clamped, 3);
    if (window.innerHeight <= 800) return Math.min(clamped, 3);
    if (window.innerHeight >= 1800) return Math.min(5, Math.max(clamped, 4));
    return clamped;
  }

  _resolveEffectiveScopeAndList(nowWIB) {
    const leaderFilter = this.screenConfig?.leaderFilter || [];
    const agendaSettings = this.settings?.agenda || {};

    const todayList = selectAgendasForScope({ agendas: this.agendas, scope: 'today', nowWIB, leaderFilter, agendaSettings });
    const tomorrowList = selectAgendasForScope({ agendas: this.agendas, scope: 'tomorrow', nowWIB, leaderFilter, agendaSettings });
    const nextWeekList = selectAgendasForScope({ agendas: this.agendas, scope: 'next_week', nowWIB, leaderFilter, agendaSettings });

    // Jika hari ini ada agenda, prioritaskan tampilan Hari Ini dengan opsi rotasi halaman ke Besok/Minggu Depan setelah halaman terakhir
    const pages = [];
    const perPage = this._getAdaptiveItemsPerPage();

    const pushChunks = (scope, label, list) => {
      if (!list.length) return;
      const total = Math.ceil(list.length / perPage);
      for (let i = 0; i < total; i++) {
        pages.push({
          scope,
          scopeLabel: label,
          items: list.slice(i * perPage, (i + 1) * perPage),
          scopePage: i + 1,
          scopeTotalPages: total,
          allScopeItems: list
        });
      }
    };

    pushChunks('today', 'Agenda Hari Ini', todayList);
    pushChunks('tomorrow', 'Agenda Besok', tomorrowList);
    pushChunks('next_week', 'Agenda Mendatang', nextWeekList);

    return { pages, todayList, tomorrowList, nextWeekList };
  }

  _advancePage() {
    const nowWIB = getNowWIB();
    const { pages } = this._resolveEffectiveScopeAndList(nowWIB);
    if (pages.length <= 1) return;
    this.pageIndex = (this.pageIndex + 1) % pages.length;
    this.render();
  }

  render() {
    if (!this.mountEl) return;
    const nowWIB = getNowWIB();
    const { pages, todayList } = this._resolveEffectiveScopeAndList(nowWIB);

    if (pages.length === 0) {
      this._renderEmptyState();
      return;
    }

    if (this.pageIndex >= pages.length) {
      this.pageIndex = 0;
    }

    const currentPage = pages[this.pageIndex];
    const ongoingCount = todayList.filter((a) => a._status.code === 'ongoing').length;
    const nearestUpcoming = todayList.find((a) => a._status.code === 'soon' || a._status.code === 'upcoming');

    // Header Panel
    const leaderLabel = (this.screenConfig?.leaderFilter?.length > 0)
      ? `Filter: ${this.screenConfig.leaderFilter.join(', ')}`
      : currentPage.scopeLabel;

    const panelHeader = el('div', { className: 'tv-panel-header' }, [
      el('div', { className: 'tv-panel-title-group' }, [
        el('div', { className: 'tv-panel-accent' }),
        el('div', { className: 'tv-panel-title', text: 'AGENDA PIMPINAN' })
      ]),
      el('div', { className: 'tv-panel-meta' }, [
        el('span', { className: 'tv-scope-badge', text: currentPage.scopeLabel }),
        el('span', {
          className: 'tv-page-indicator tabular-nums',
          text: `${this.pageIndex + 1} / ${pages.length}`
        })
      ])
    ]);

    // Summary / Countdown Bar
    let summaryLeftText = 'Tidak ada agenda aktif saat ini';
    let summaryBadgeText = `${todayList.length} Agenda Hari Ini`;
    let summaryBadgeClass = 'tv-countdown-value tabular-nums';

    if (ongoingCount > 0) {
      summaryLeftText = `${ongoingCount} kegiatan pimpinan sedang berlangsung`;
      summaryBadgeText = 'BERLANGSUNG';
      summaryBadgeClass += ' live';
    } else if (nearestUpcoming) {
      summaryLeftText = `Berikutnya: ${nearestUpcoming.title}`;
      summaryBadgeText = formatCountdownText(nearestUpcoming._status.minutesUntilStart);
      if (nearestUpcoming._status.code === 'soon') summaryBadgeClass += ' soon';
    } else if (currentPage.scope !== 'today') {
      summaryLeftText = `Menampilkan ${currentPage.scopeLabel.toLowerCase()}`;
      summaryBadgeText = `${currentPage.allScopeItems.length} Agenda`;
    }

    const summaryBar = el('div', { className: 'tv-agenda-summary-bar' }, [
      el('div', { className: 'tv-countdown-label' }, [
        createIcon('clock', 18),
        el('span', { text: summaryLeftText })
      ]),
      el('div', { className: summaryBadgeClass, text: summaryBadgeText })
    ]);

    // Body: Agenda Cards
    const body = el('div', { className: this.fullscreenGrid ? 'tv-agenda-body agenda-fullscreen-grid' : 'tv-agenda-body' });
    for (const item of currentPage.items) {
      const st = item._status;
      const showDatePrefix = currentPage.scope !== 'today';
      const timeLabel = showDatePrefix
        ? `${formatDateStrIndo(item.date)} • ${formatAgendaTime(item.startTime, item.endTime)}`
        : formatAgendaTime(item.startTime, item.endTime);

      const leaderChips = (item.leaders || []).map((leader) =>
        el('span', {
          className: `tv-leader-chip ${leader.toLowerCase() === 'rektor' ? 'rektor' : ''}`,
          text: leader
        })
      );

      const card = el('article', { className: `tv-agenda-card status-${st.code}` }, [
        el('div', { className: 'tv-agenda-top' }, [
          el('div', { className: 'tv-agenda-time tabular-nums' }, [
            createIcon('clock', 16),
            el('span', { text: timeLabel })
          ]),
          el('span', { className: `tv-status-badge ${st.code}`, text: st.label })
        ]),
        el('h3', { className: 'tv-agenda-title', text: item.title }),
        el('div', { className: 'tv-agenda-meta-row' }, [
          el('div', { className: 'tv-agenda-location' }, [
            createIcon('mapPin', 15),
            el('span', { text: item.location || 'Kampus ITPLN' })
          ]),
          el('div', { className: 'tv-leader-list' }, leaderChips)
        ])
      ]);
      body.appendChild(card);
    }

    // Footer Pagination Dots
    const dots = el('div', { className: 'tv-agenda-dots' },
      pages.map((_, idx) => el('span', { className: `tv-dot ${idx === this.pageIndex ? 'active' : ''}` }))
    );

    const footer = el('div', { className: 'tv-agenda-footer' }, [
      dots,
      el('div', { className: 'tv-agenda-foot-note', text: leaderLabel })
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(panelHeader);
    this.mountEl.appendChild(summaryBar);
    this.mountEl.appendChild(body);
    if (this.slideDurationSec > 0) {
      if (this.progressTimer) window.clearInterval(this.progressTimer);
      const fill = el('div', { className: 'tv-agenda-slide-progress-fill' });
      const bar = el('div', { className: 'tv-agenda-slide-progress' }, fill);
      const startMs = Date.now();
      const totalMs = this.slideDurationSec * 1000;
      this.progressTimer = window.setInterval(() => {
        const pct = Math.min(100, ((Date.now() - startMs) / totalMs) * 100);
        fill.style.width = `${pct}%`;
      }, 250);
      this.mountEl.appendChild(bar);
    }
    this.mountEl.appendChild(footer);
  }

  _renderEmptyState() {
    const activeEvent = (this.events || []).find((e) => e.active);
    const panelHeader = el('div', { className: 'tv-panel-header' }, [
      el('div', { className: 'tv-panel-title-group' }, [
        el('div', { className: 'tv-panel-accent' }),
        el('div', { className: 'tv-panel-title', text: 'AGENDA PIMPINAN' })
      ]),
      el('span', { className: 'tv-scope-badge', text: 'Informasi Kampus' })
    ]);

    const emptyBox = el('div', { className: 'tv-agenda-empty' }, [
      el('div', { className: 'tv-empty-icon-box' }, createIcon('calendar', 34)),
      el('div', { className: 'tv-empty-title', text: 'Belum Ada Agenda Pimpinan Terjadwal' }),
      el('p', {
        className: 'tv-empty-desc',
        text: activeEvent
          ? `Agenda terdekat kampus: ${activeEvent.title} — ${activeEvent.location || 'Kampus ITPLN'}.`
          : 'Seluruh layanan akademik dan administrasi Institut Teknologi PLN berjalan normal. Kunjungi itpln.ac.id untuk informasi resmi.'
      })
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(panelHeader);
    this.mountEl.appendChild(emptyBox);
  }
}
