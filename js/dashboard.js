/**
 * dashboard.js
 * Orkestrator Utama Dashboard TV Informasi ITPLN 2.0:
 * - Header 10vh (Logo ITPLN, Judul, Tanggal & Jam WIB real-time 1 detik, indikator koneksi)
 * - Main 82vh (40% Agenda Pimpinan + 60% Multimedia, proporsi dapat diubah di Pengaturan)
 * - Footer 8vh (Running Text kontinu + identitas itpln.ac.id & @itpln)
 * - 6 Mode Tayangan Otomatis (default: alwaysShowMainDashboard = true)
 * - Auto-refresh content.json setiap 60 detik secara selektif (tidak memutus video saat hanya agenda berubah)
 * - Dukungan Multiple Screen (#/tv?screen=lobby|rektorat|akademik|default) & Preview Mode (#/tv?preview=1)
 */

import { AgendaPanelController, selectAgendasForScope } from './agenda.js';
import {
  buildInstagramFullscreenSlideElement,
  InstagramSidebarController,
  selectActiveInstagramPosts
} from './instagram.js';
import {
  buildAchievementSlideElement,
  buildNewsSlideElement,
  MediaPlayerController,
  selectActivePlaylist
} from './media.js';
import { NewsFeedManager, NewsSidebarController } from './news.js';
import { PrayerWidgetController } from './prayer.js';
import { fetchPublishedData, KEY_ADMIN_DRAFT, loadAdminDraft, loadDataForTV } from './storage.js';
import { TickerController } from './ticker.js';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeLiveEmbedUrl,
  createIcon,
  el,
  formatDayNameWIB,
  formatFullDateWIB,
  getNowWIB,
  isSafeMediaUrl,
  isWithinDateRange,
  pad2,
  stableHash
} from './utils.js';

export function isLiveModeActiveForScreen(settings = {}, screenConfig = {}) {
  const live = settings?.liveStream;
  if (!live || !live.enabled) return false;
  if (!buildYouTubeLiveEmbedUrl(live.url)) return false;
  const targets = Array.isArray(live.targetScreens) ? live.targetScreens.filter(Boolean) : [];
  if (targets.length === 0) return true;
  return targets.includes(screenConfig?.id || 'default');
}

export function resolveEffectiveScreenLayout(settings = {}, screenConfig = {}) {
  const globalLayout = settings?.layout || {};
  const rawPreset = screenConfig?.layoutPreset;
  const preset = (rawPreset && rawPreset !== 'inherit')
    ? rawPreset
    : (globalLayout.defaultPreset || 'split');

  const usesWidthSlider = rawPreset === 'split' || rawPreset === 'split_right' || rawPreset === 'triple_stack';
  const rawLeft = (usesWidthSlider && Number.isFinite(Number(screenConfig?.leftColumnWidth)))
    ? Number(screenConfig.leftColumnWidth)
    : Number(globalLayout.leftColumnWidth ?? 40);
  const leftColumnWidth = Math.max(22, Math.min(60, rawLeft));

  const agendaSlideInterval = Math.max(
    15,
    Number((rawPreset === 'media_focus' && screenConfig?.agendaSlideInterval) ? screenConfig.agendaSlideInterval : (globalLayout.agendaSlideInterval ?? 60))
  );
  const agendaSlideDuration = Math.max(
    8,
    Number((rawPreset === 'media_focus' && screenConfig?.agendaSlideDuration) ? screenConfig.agendaSlideDuration : (globalLayout.agendaSlideDuration ?? 15))
  );
  const agendaAfterFullCycle = rawPreset === 'media_focus'
    ? Boolean(screenConfig?.agendaAfterFullCycle)
    : Boolean(globalLayout.agendaAfterFullCycle);

  const rawSideMode = screenConfig?.sidePanelMode;
  const sidePanelMode = (rawSideMode && rawSideMode !== 'inherit')
    ? rawSideMode
    : (globalLayout.sidePanelMode || 'agenda');

  const videoAudioEnabled = screenConfig?.videoAudioEnabled !== undefined
    ? Boolean(screenConfig.videoAudioEnabled)
    : Boolean(globalLayout.videoAudioEnabled);

  return {
    preset,
    sidePanelMode,
    videoAudioEnabled,
    leftColumnWidth,
    rightColumnWidth: 100 - leftColumnWidth,
    agendaSlideInterval,
    agendaSlideDuration,
    agendaAfterFullCycle
  };
}

function applyLayoutVariables(shellEl, layout = {}, effective = null) {
  const h = Math.max(8, Math.min(16, Number(layout.headerHeight ?? 10)));
  const f = Math.max(6, Math.min(14, Number(layout.footerHeight ?? 8)));
  const m = Math.max(65, 100 - h - f);
  const left = Math.max(22, Math.min(60, Number(effective?.leftColumnWidth ?? layout.leftColumnWidth ?? 40)));
  const right = 100 - left;

  shellEl.style.setProperty('--tv-header-h', `${h}vh`);
  shellEl.style.setProperty('--tv-main-h', `${m}vh`);
  shellEl.style.setProperty('--tv-footer-h', `${f}vh`);
  shellEl.style.setProperty('--tv-left-w', `${left}%`);
  shellEl.style.setProperty('--tv-right-w', `${right}%`);
}

function resolveScreenConfig(data, screenId) {
  const screens = Array.isArray(data?.screens) ? data.screens : [];
  if (screenId) {
    const found = screens.find((s) => s.id === screenId && s.active !== false);
    if (found) return found;
  }
  return screens.find((s) => s.id === 'default') || screens[0] || {
    id: 'default',
    name: 'Layar Utama',
    location: 'Kampus ITPLN',
    leaderFilter: [],
    mediaIds: [],
    tickerIds: [],
    alwaysShowMainDashboard: true
  };
}

export async function renderTVDashboard({ mountEl, route, router }) {
  const previewMode = route?.params?.preview === '1' || route?.params?.preview === 'true';
  const testAdzanMode = route?.params?.testadzan === '1' || route?.params?.testadzan === 'true';
  const requestedScreenId = route?.params?.screen || 'default';

  let destroyed = false;
  let currentData = null;
  let screenConfig = null;
  let clockInterval = null;
  let refreshInterval = null;
  let modeTimer = null;
  let modeExtraIntervals = [];
  let activeFullscreenVideo = null;
  let lastClockDateStr = '';
  let activeAbort = null;

  let agendaCtrl = null;
  let newsSideCtrl = null;
  let igSideCtrl = null;
  let sideCycleTimer = null;
  let miniCdTimer = null;
  let mediaCtrl = null;
  let tickerCtrl = null;
  let prayerCtrl = null;
  let newsMgr = null;
  let activeFullscreenIframe = null;

  // Mode rotasi state
  let modeCycle = ['dashboard'];
  let modeIndex = 0;
  let newsFullCursor = 0;
  let igFullCursor = 0;
  let posterFullCursor = 0;
  let achFullCursor = 0;
  let videoFullCursor = 0;
  let prioCursor = 0;

  // Muat data awal
  const loaded = await loadDataForTV({ previewMode });
  if (destroyed) return () => {};
  currentData = loaded.data;
  screenConfig = resolveScreenConfig(currentData, requestedScreenId);

  const initialEffLayout = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
  const initialLiveActive = isLiveModeActiveForScreen(currentData.settings, screenConfig);
  let isMuted = initialLiveActive
    ? !Boolean(currentData.settings?.liveStream?.enableAudio)
    : !initialEffLayout.videoAudioEnabled;

  // Bangun kerangka TV 100vw x 100vh
  const shell = el('div', { className: 'tv-shell' });
  applyLayoutVariables(shell, currentData.settings?.layout, initialEffLayout);

  // --- HEADER ELEMENTS ---
  const logoImg = el('img', {
    src: isSafeMediaUrl(currentData.settings?.logoUrl)
      ? currentData.settings.logoUrl
      : './assets/images/logo-itpln.png',
    alt: 'Logo Resmi Institut Teknologi PLN'
  });
  logoImg.addEventListener('error', () => {
    if (!logoImg.src.endsWith('logo-itpln.png')) {
      logoImg.src = './assets/images/logo-itpln.png';
    }
  });

  const institutionEl = el('div', {
    className: 'tv-institution',
    text: currentData.settings?.institutionName || 'Institut Teknologi PLN'
  });
  const titleEl = el('div', {
    className: 'tv-display-title',
    text: currentData.settings?.displayTitle || 'TV Informasi Kampus'
  });

  const liveHeaderChip = el('span', {
    className: `tv-live-header-chip ${initialLiveActive ? '' : 'hidden'}`
  }, [
    el('span', { className: 'tv-live-dot' }),
    el('span', { text: 'SIARAN LANGSUNG' })
  ]);

  const titleRowChildren = [titleEl, liveHeaderChip];
  if (screenConfig.id && screenConfig.id !== 'default') {
    titleRowChildren.push(el('span', { className: 'tv-screen-chip', text: screenConfig.name || screenConfig.id }));
  }
  if (previewMode) {
    titleRowChildren.push(el('span', { className: 'tv-preview-banner', text: 'MODE PREVIEW DRAFT' }));
  }

  const statusDot = el('span', { className: `tv-status-dot ${navigator.onLine ? '' : 'offline'}` });
  const statusLabel = el('span', { text: previewMode ? 'Preview' : (navigator.onLine ? 'Online' : 'Offline') });
  const statusPill = el('div', { className: 'tv-status-pill', title: 'Status koneksi & sinkronisasi' }, [
    statusDot,
    statusLabel
  ]);

  const prayerSlot = el('div', { className: 'tv-prayer-slot' });

  const dayEl = el('div', { className: 'tv-day-name' });
  const fullDateEl = el('div', { className: 'tv-full-date' });
  const clockEl = el('div', { className: 'tv-clock-time tabular-nums', text: '--:--:--' });

  const header = el('header', { className: 'tv-header' }, [
    el('div', { className: 'tv-header-brand' }, [
      el('div', { className: 'tv-logo-box' }, logoImg),
      el('div', { className: 'tv-brand-text' }, [
        institutionEl,
        el('div', { className: 'tv-title-row' }, titleRowChildren)
      ])
    ]),
    el('div', { className: 'tv-header-right' }, [
      prayerSlot,
      statusPill,
      el('div', { className: 'tv-datetime-box' }, [
        el('div', { className: 'tv-date-block' }, [dayEl, fullDateEl]),
        el('div', { className: 'tv-clock-block' }, [
          clockEl,
          el('span', { className: 'tv-clock-tz', text: 'WIB' })
        ])
      ])
    ])
  ]);

  // --- SUBTLE HOVER CONTROLS (tidak mengganggu layar signage) ---
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const audioBtn = el('button', {
    type: 'button',
    className: `tv-ctrl-btn ${isMuted ? '' : 'audio-on'}`,
    title: 'Aktifkan / Matikan Suara Video (Tekan M)'
  });

  const syncAudioBtnUI = () => {
    audioBtn.textContent = '';
    audioBtn.className = `tv-ctrl-btn ${isMuted ? '' : 'audio-on'}`;
    audioBtn.appendChild(createIcon(isMuted ? 'volumeX' : 'volume2', 15));
    audioBtn.appendChild(el('span', { text: isMuted ? 'Suara: Mute' : 'Suara: Aktif' }));
  };

  const applyAudioStateToPlayers = () => {
    if (mediaCtrl) mediaCtrl.setMuted(isMuted);
    if (activeFullscreenVideo) {
      activeFullscreenVideo.muted = isMuted;
      if (!isMuted) {
        activeFullscreenVideo.volume = 1;
        activeFullscreenVideo.play?.().catch(() => {});
      }
    }
    if (activeFullscreenIframe && activeFullscreenIframe.contentWindow) {
      try {
        activeFullscreenIframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: isMuted ? 'mute' : 'unMute', args: [] }),
          '*'
        );
        if (!isMuted) {
          activeFullscreenIframe.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }),
            '*'
          );
        }
      } catch {
        // ignore
      }
    }
  };

  const toggleAudio = () => {
    isMuted = !isMuted;
    syncAudioBtnUI();
    applyAudioStateToPlayers();
  };

  audioBtn.addEventListener('click', toggleAudio);
  syncAudioBtnUI();

  const refreshLiveBtn = el('button', {
    type: 'button',
    className: `tv-ctrl-btn ${initialLiveActive ? '' : 'hidden'}`,
    title: 'Muat Ulang Siaran Langsung',
    onClick: () => {
      if (isLiveModeActiveForScreen(currentData.settings, screenConfig)) {
        renderCurrentMode();
      }
    }
  }, [createIcon('refresh', 15), el('span', { text: 'Segarkan Live' })]);

  const syncLiveChromeUI = () => {
    const active = isLiveModeActiveForScreen(currentData.settings, screenConfig);
    liveHeaderChip.classList.toggle('hidden', !active);
    refreshLiveBtn.classList.toggle('hidden', !active);
  };

  const hoverControls = el('div', { className: 'tv-hover-controls' }, [
    refreshLiveBtn,
    audioBtn,
    el('button', {
      type: 'button',
      className: 'tv-ctrl-btn',
      title: 'Layar Penuh (Tekan F)',
      onClick: toggleFullscreen
    }, [createIcon('maximize', 15), el('span', { text: 'Fullscreen' })]),
    el('button', {
      type: 'button',
      className: 'tv-ctrl-btn',
      title: previewMode ? 'Kembali ke Panel Admin' : 'Masuk Panel Admin (Tekan A)',
      onClick: () => router.navigate(previewMode ? '/admin/preview' : '/admin')
    }, [createIcon('settings', 15), el('span', { text: previewMode ? 'Kembali ke Admin' : 'Admin' })])
  ]);

  // --- MAIN AREA (82vh) ---
  const mainEl = el('main', { className: 'tv-main' });

  // --- FOOTER AREA (8vh) ---
  const footerEl = el('footer', { className: 'tv-footer' });

  shell.appendChild(header);
  shell.appendChild(hoverControls);
  shell.appendChild(mainEl);
  shell.appendChild(footerEl);

  mountEl.textContent = '';
  mountEl.appendChild(shell);

  // --- JAM DIGITAL WIB & PERGANTIAN TANGGAL OTOMATIS ---
  const updateClock = () => {
    const nowDate = new Date();
    const wib = getNowWIB(nowDate);
    clockEl.textContent = wib.timeStr;
    if (wib.dateStr !== lastClockDateStr) {
      lastClockDateStr = wib.dateStr;
      dayEl.textContent = formatDayNameWIB(nowDate);
      fullDateEl.textContent = formatFullDateWIB(nowDate);
      // Jika hari berganti saat tengah malam WIB, segarkan agenda & ticker tanpa reload
      if (agendaCtrl) agendaCtrl.render();
      if (tickerCtrl) tickerCtrl.render();
    }
  };
  updateClock();
  clockInterval = window.setInterval(updateClock, 1000);

  // --- NEWS MANAGER (WP REST API + FALLBACK) ---
  newsMgr = new NewsFeedManager({
    newsSettings: currentData.settings?.news,
    manualNews: currentData.news,
    onUpdate: () => {
      if (newsSideCtrl) newsSideCtrl.render();
      if (igSideCtrl) igSideCtrl.render();
    }
  });
  newsMgr.start();

  // --- TICKER CONTROLLER ---
  tickerCtrl = new TickerController({
    mountEl: footerEl,
    announcements: currentData.announcements,
    settings: currentData.settings,
    screenConfig
  });
  tickerCtrl.render();

  // --- JADWAL SHOLAT & PERINGATAN ADZAN (3 MENIT KANAN ATAS) ---
  prayerCtrl = new PrayerWidgetController({
    headerSlotEl: prayerSlot,
    alertMountEl: shell,
    settings: currentData.settings,
    testAdzan: testAdzanMode
  });
  prayerCtrl.start();

  // --- HELPER CLEANUP MODE AKTIF ---
  const destroyActiveSideViews = () => {
    if (agendaCtrl) {
      agendaCtrl.destroy();
      agendaCtrl = null;
    }
    if (newsSideCtrl) {
      newsSideCtrl.destroy();
      newsSideCtrl = null;
    }
    if (igSideCtrl) {
      igSideCtrl.destroy();
      igSideCtrl = null;
    }
  };

  const teardownSideControllers = () => {
    if (sideCycleTimer) {
      window.clearInterval(sideCycleTimer);
      sideCycleTimer = null;
    }
    if (miniCdTimer) {
      window.clearInterval(miniCdTimer);
      miniCdTimer = null;
    }
    destroyActiveSideViews();
  };

  const hasScheduledAgendaNow = () => {
    const nowWIB = getNowWIB();
    const leaderFilter = screenConfig?.leaderFilter || [];
    const agendaSettings = currentData.settings?.agenda || {};
    const scopes = Array.isArray(agendaSettings.cycleScopes) && agendaSettings.cycleScopes.length > 0
      ? agendaSettings.cycleScopes
      : ['today', 'tomorrow', 'next_week'];
    return scopes.some((scope) => selectAgendasForScope({
      agendas: currentData.agendas,
      scope,
      nowWIB,
      leaderFilter,
      agendaSettings
    }).length > 0);
  };

  const shouldFallbackEmptyAgenda = () => {
    return currentData.settings?.agenda?.fallbackToNewsAndInstagramWhenEmpty !== false;
  };

  const teardownMainStage = () => {
    if (modeTimer) {
      window.clearTimeout(modeTimer);
      modeTimer = null;
    }
    for (const id of modeExtraIntervals) window.clearInterval(id);
    modeExtraIntervals = [];
    if (activeFullscreenVideo) {
      try {
        activeFullscreenVideo.pause();
        activeFullscreenVideo.removeAttribute('src');
        activeFullscreenVideo.load();
      } catch {
        // ignore
      }
      activeFullscreenVideo = null;
    }
    activeFullscreenIframe = null;
    teardownSideControllers();
    if (mediaCtrl) {
      mediaCtrl.destroy();
      mediaCtrl = null;
    }
  };

  // --- BUILD ROTATION CYCLE ---
  const computeModeCycle = () => {
    // Jika Mode Siaran Langsung (Live Event) aktif untuk layar ini, kunci layar ke Live tanpa terpotong rotasi!
    if (isLiveModeActiveForScreen(currentData.settings, screenConfig)) {
      return ['live_event'];
    }

    const dm = currentData.settings?.displayModes || {};
    const eff = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
    const alwaysMain = screenConfig.alwaysShowMainDashboard !== undefined
      ? Boolean(screenConfig.alwaysShowMainDashboard)
      : dm.alwaysShowMainDashboard !== false;

    // Mode Fokus Multimedia Penuh + Slide Info Singkat Bergantian (Agenda / Berita / Instagram / Semua)
    if (eff.preset === 'media_focus') {
      const cycle = ['dashboard'];
      const hasAgenda = hasScheduledAgendaNow();
      const autoFb = shouldFallbackEmptyAgenda();

      if (eff.sidePanelMode === 'news') {
        cycle.push('news_fullscreen');
      } else if (eff.sidePanelMode === 'instagram') {
        cycle.push('instagram_fullscreen');
      } else if (eff.sidePanelMode === 'news_instagram_cycle') {
        cycle.push('news_fullscreen', 'instagram_fullscreen');
      } else if (eff.sidePanelMode === 'agenda_news_cycle') {
        if (hasAgenda) cycle.push('agenda_fullscreen');
        cycle.push('news_fullscreen');
      } else if (eff.sidePanelMode === 'all_info_cycle') {
        if (hasAgenda) cycle.push('agenda_fullscreen');
        cycle.push('news_fullscreen', 'instagram_fullscreen');
      } else if (!hasAgenda && autoFb) {
        cycle.push('news_fullscreen', 'instagram_fullscreen');
      } else {
        cycle.push('agenda_fullscreen');
      }
      if (!alwaysMain) {
        if (dm.priority_announcement?.enabled && getActivePriorityAnnouncements().length > 0) cycle.push('priority_announcement');
        if (dm.news_fullscreen?.enabled && newsMgr.getItems().length > 0 && !cycle.includes('news_fullscreen')) cycle.push('news_fullscreen');
        if (dm.achievement_fullscreen?.enabled && getMediaByType('achievement').length > 0) cycle.push('achievement_fullscreen');
        if (dm.poster_fullscreen?.enabled && getMediaByType('poster', 'image').length > 0) cycle.push('poster_fullscreen');
      }
      return cycle;
    }

    // Mode Hanya Multimedia Penuh (100%)
    if (eff.preset === 'media_only') {
      if (alwaysMain) return ['dashboard'];
    }

    if (alwaysMain) {
      return ['dashboard'];
    }

    const cycle = [];
    if (dm.dashboard?.enabled !== false) cycle.push('dashboard');
    if (dm.priority_announcement?.enabled && getActivePriorityAnnouncements().length > 0) {
      cycle.push('priority_announcement');
    }
    if (dm.news_fullscreen?.enabled && newsMgr.getItems().length > 0) {
      cycle.push('news_fullscreen');
    }
    if (dm.achievement_fullscreen?.enabled && getMediaByType('achievement').length > 0) {
      cycle.push('achievement_fullscreen');
    }
    if (dm.poster_fullscreen?.enabled && getMediaByType('poster', 'image').length > 0) {
      cycle.push('poster_fullscreen');
    }
    if (dm.video_fullscreen?.enabled && getMediaByType('video', 'youtube').length > 0) {
      cycle.push('video_fullscreen');
    }

    return cycle.length > 0 ? cycle : ['dashboard'];
  };

  const getMediaByType = (...types) => {
    const set = new Set(types);
    return selectActivePlaylist(currentData.media, screenConfig).filter((m) => set.has((m.type || '').toLowerCase()));
  };

  const getActivePriorityAnnouncements = () => {
    const todayStr = getNowWIB().dateStr;
    return (currentData.announcements || []).filter((a) =>
      a &&
      a.active !== false &&
      a.mode === 'priority' &&
      isWithinDateRange(todayStr, a.startDate, a.endDate)
    );
  };

  // Helper mount konten panel pendamping (Agenda / Berita / Instagram / Bergantian / Countdown + Agenda)
  const mountSidePanel = (panelEl, mode = 'agenda', { compact = false, maxNewsItems = 0 } = {}) => {
    const mountAgendaInto = (targetEl) => {
      if (agendaCtrl) {
        agendaCtrl.destroy();
        agendaCtrl = null;
      }
      agendaCtrl = new AgendaPanelController({
        mountEl: targetEl,
        agendas: currentData.agendas,
        events: currentData.events,
        settings: currentData.settings,
        screenConfig,
        compact
      });
      agendaCtrl.start();
    };

    const mountNewsInto = (targetEl) => {
      if (newsSideCtrl) {
        newsSideCtrl.destroy();
        newsSideCtrl = null;
      }
      newsSideCtrl = new NewsSidebarController({
        mountEl: targetEl,
        getNewsItems: () => newsMgr.getItems(),
        getSource: () => newsMgr.activeSource,
        settings: currentData.settings,
        compact,
        maxItemsOverride: maxNewsItems
      });
      newsSideCtrl.start();
    };

    const mountInstagramInto = (targetEl) => {
      if (igSideCtrl) {
        igSideCtrl.destroy();
        igSideCtrl = null;
      }
      igSideCtrl = new InstagramSidebarController({
        mountEl: targetEl,
        getPosts: () => currentData.instagramPosts || [],
        getFallbackNews: () => newsMgr.getItems(),
        getFallbackMedia: () => currentData.media || [],
        settings: currentData.settings,
        compact
      });
      igSideCtrl.start();
    };

    const startSideSequence = (sequence, intervalMs = 20000) => {
      let seqIdx = 0;
      const renderStep = () => {
        destroyActiveSideViews();
        const kind = sequence[seqIdx % sequence.length];
        if (kind === 'news') mountNewsInto(panelEl);
        else if (kind === 'instagram') mountInstagramInto(panelEl);
        else mountAgendaInto(panelEl);
      };
      renderStep();
      if (sequence.length > 1) {
        sideCycleTimer = window.setInterval(() => {
          seqIdx = (seqIdx + 1) % sequence.length;
          renderStep();
        }, intervalMs);
      }
    };

    if (mode === 'news') {
      mountNewsInto(panelEl);
      return;
    }

    if (mode === 'instagram') {
      mountInstagramInto(panelEl);
      return;
    }

    if (mode === 'news_instagram_cycle') {
      const hasCustomIg = (currentData.instagramPosts || []).some((p) => p && p.active !== false);
      startSideSequence(hasCustomIg ? ['instagram', 'news'] : ['news', 'instagram'], 15000);
      return;
    }

    if (mode === 'agenda_news_cycle') {
      const seq = hasScheduledAgendaNow() ? ['agenda', 'news'] : ['news', 'instagram'];
      startSideSequence(seq, 18000);
      return;
    }

    if (mode === 'all_info_cycle') {
      const hasCustomIg = (currentData.instagramPosts || []).some((p) => p && p.active !== false);
      const seq = hasScheduledAgendaNow()
        ? ['agenda', 'news', 'instagram']
        : (hasCustomIg ? ['instagram', 'news'] : ['news', 'instagram']);
      startSideSequence(seq, 16000);
      return;
    }

    if (mode === 'countdown_agenda') {
      const activeEvents = (currentData.events || []).filter((ev) => ev && ev.active !== false && ev.targetDate);
      const pickedEv = activeEvents[0] || null;
      panelEl.textContent = '';

      if (pickedEv) {
        const timerBadge = el('div', { className: 'tv-mini-cd-timer tabular-nums', text: '--h --j --m' });
        const strip = el('div', { className: 'tv-mini-countdown-card' }, [
          el('div', { style: { minWidth: '0', flex: '1' } }, [
            el('div', { className: 'tv-mini-cd-sub', text: 'HITUNG MUNDUR EVENT' }),
            el('div', { className: 'tv-mini-cd-title', text: pickedEv.title || 'Event Kampus ITPLN' })
          ]),
          timerBadge
        ]);
        const updateMiniCd = () => {
          const targetMs = new Date(pickedEv.targetDate).getTime();
          const diff = Math.max(0, targetMs - Date.now());
          if (!Number.isFinite(targetMs) || diff <= 0) {
            timerBadge.textContent = 'HARI INI';
            return;
          }
          const d = Math.floor(diff / 86400000);
          const h = Math.floor((diff % 86400000) / 3600000);
          const m = Math.floor((diff % 3600000) / 60000);
          const s = Math.floor((diff % 60000) / 1000);
          timerBadge.textContent = d > 0 ? `${d}h ${pad2(h)}j ${pad2(m)}m` : `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
        };
        updateMiniCd();
        miniCdTimer = window.setInterval(updateMiniCd, 1000);
        panelEl.appendChild(strip);
      }

      const agendaSlot = el('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column', overflow: 'hidden' } });
      panelEl.appendChild(agendaSlot);
      if (!hasScheduledAgendaNow() && shouldFallbackEmptyAgenda()) {
        mountNewsInto(agendaSlot);
      } else {
        mountAgendaInto(agendaSlot);
      }
      return;
    }

    // Default: Agenda Pimpinan — bila kosong dan auto-fallback aktif, otomatis tayangkan Berita Website & Instagram!
    if (!hasScheduledAgendaNow() && shouldFallbackEmptyAgenda()) {
      const hasCustomIg = (currentData.instagramPosts || []).some((p) => p && p.active !== false);
      startSideSequence(hasCustomIg ? ['instagram', 'news'] : ['news', 'instagram'], 15000);
      return;
    }
    mountAgendaInto(panelEl);
  };

  // --- RENDER MODE: DASHBOARD UTAMA (Adaptif sesuai 6 Preset Layar) ---
  const renderMainDashboardStage = () => {
    const eff = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
    applyLayoutVariables(shell, currentData.settings?.layout, eff);
    mainEl.textContent = '';

    const createMediaPanelNode = (extraHeaderChip = null) => {
      const mediaMeta = el('span', { className: 'tv-scope-badge', text: 'Multimedia' });
      const mediaStage = el('div', { className: 'tv-media-stage' });
      const mediaPanel = el('section', { className: 'tv-panel', 'aria-label': 'Informasi dan Multimedia Kampus' }, [
        el('div', { className: 'tv-panel-header' }, [
          el('div', { className: 'tv-panel-title-group' }, [
            el('div', { className: 'tv-panel-accent toska' }),
            el('div', { className: 'tv-panel-title', text: 'INFORMASI & MULTIMEDIA' })
          ]),
          el('div', { className: 'tv-panel-meta' }, [extraHeaderChip, mediaMeta])
        ]),
        mediaStage
      ]);
      return { mediaPanel, mediaStage, mediaMeta };
    };

    // 1. Mode Fokus Multimedia Penuh atau Multimedia Only: Informasi & Multimedia 100% penuh
    if (eff.preset === 'media_focus' || eff.preset === 'media_only') {
      mainEl.className = 'tv-main mode-fullscreen-stage';

      let ongoingChip = null;
      if (eff.preset === 'media_focus') {
        const slideLabelMap = {
          news: 'Berita',
          instagram: 'Instagram',
          news_instagram_cycle: 'Berita & IG',
          agenda_news_cycle: 'Agenda & Berita',
          all_info_cycle: 'Info & IG'
        };
        const slideTargetLabel = slideLabelMap[eff.sidePanelMode]
          || (!hasScheduledAgendaNow() && shouldFallbackEmptyAgenda() ? 'Berita & IG' : 'Agenda');
        const todayAgendas = selectAgendasForScope({
          agendas: currentData.agendas,
          scope: 'today',
          nowWIB: getNowWIB(),
          leaderFilter: screenConfig?.leaderFilter || [],
          agendaSettings: currentData.settings?.agenda || {}
        });
        const liveCount = todayAgendas.filter((a) => a._status?.code === 'ongoing').length;
        const showAgendaLive = liveCount > 0 && !['news', 'instagram', 'news_instagram_cycle'].includes(eff.sidePanelMode);
        ongoingChip = el('span', {
          className: 'tv-scope-badge',
          style: showAgendaLive ? { backgroundColor: '#DCFCE7', color: '#166534' } : {},
          text: showAgendaLive
            ? `${liveCount} Agenda Berlangsung`
            : (eff.agendaAfterFullCycle ? `Slide ${slideTargetLabel} setelah 1 siklus` : `Slide ${slideTargetLabel} tiap ${eff.agendaSlideInterval} dtk`)
        });
      }

      const { mediaPanel, mediaStage, mediaMeta } = createMediaPanelNode(ongoingChip);
      mainEl.appendChild(mediaPanel);
      mediaCtrl = new MediaPlayerController({
        mountEl: mediaStage,
        headerMetaEl: mediaMeta,
        media: currentData.media,
        events: currentData.events,
        getNewsItems: () => newsMgr.getItems(),
        settings: currentData.settings,
        screenConfig,
        muted: isMuted,
        onCycleComplete: (eff.preset === 'media_focus' && eff.agendaAfterFullCycle && modeCycle.length > 1)
          ? () => {
              advanceMode();
              return true;
            }
          : null
      });
      mediaCtrl.start();
      return;
    }

    // 2. Mode 3-Zona Broadcast (Multimedia Besar Kiri + Agenda/Instagram & Berita Bertumpuk di Kanan)
    if (eff.preset === 'triple_stack') {
      mainEl.className = 'tv-main mode-triple-stack compact-agenda';
      const { mediaPanel, mediaStage, mediaMeta } = createMediaPanelNode();
      const topPanel = el('section', { className: 'tv-panel', 'aria-label': 'Agenda atau Instagram' });
      const bottomNewsPanel = el('section', { className: 'tv-panel', 'aria-label': 'Berita Kampus' });
      const rightStack = el('div', { className: 'tv-right-stack' }, [topPanel, bottomNewsPanel]);

      mainEl.appendChild(mediaPanel);
      mainEl.appendChild(rightStack);

      mediaCtrl = new MediaPlayerController({
        mountEl: mediaStage,
        headerMetaEl: mediaMeta,
        media: currentData.media,
        events: currentData.events,
        getNewsItems: () => newsMgr.getItems(),
        settings: currentData.settings,
        screenConfig,
        muted: isMuted
      });
      mediaCtrl.start();

      if (eff.sidePanelMode === 'instagram' || (!hasScheduledAgendaNow() && shouldFallbackEmptyAgenda())) {
        igSideCtrl = new InstagramSidebarController({
          mountEl: topPanel,
          getPosts: () => currentData.instagramPosts || [],
          getFallbackNews: () => newsMgr.getItems(),
          getFallbackMedia: () => currentData.media || [],
          settings: currentData.settings,
          compact: true
        });
        igSideCtrl.start();
      } else {
        agendaCtrl = new AgendaPanelController({
          mountEl: topPanel,
          agendas: currentData.agendas,
          events: currentData.events,
          settings: currentData.settings,
          screenConfig,
          compact: true
        });
        agendaCtrl.start();
      }

      newsSideCtrl = new NewsSidebarController({
        mountEl: bottomNewsPanel,
        getNewsItems: () => newsMgr.getItems(),
        getSource: () => newsMgr.activeSource,
        settings: currentData.settings,
        compact: true,
        maxItemsOverride: 2
      });
      newsSideCtrl.start();
      return;
    }

    // 3. Mode Papan Informasi 2 Kolom (Agenda/Instagram Kiri + Berita Kampus Kanan)
    if (eff.preset === 'agenda_news_split') {
      mainEl.className = 'tv-main mode-info-dual';
      const leftPanel = el('section', { className: 'tv-panel', 'aria-label': 'Agenda atau Instagram' });
      const rightNewsPanel = el('section', { className: 'tv-panel', 'aria-label': 'Berita Kampus' });

      mainEl.appendChild(leftPanel);
      mainEl.appendChild(rightNewsPanel);

      if (eff.sidePanelMode === 'instagram' || (!hasScheduledAgendaNow() && shouldFallbackEmptyAgenda())) {
        igSideCtrl = new InstagramSidebarController({
          mountEl: leftPanel,
          getPosts: () => currentData.instagramPosts || [],
          getFallbackNews: () => newsMgr.getItems(),
          getFallbackMedia: () => currentData.media || [],
          settings: currentData.settings,
          compact: false
        });
        igSideCtrl.start();
      } else {
        agendaCtrl = new AgendaPanelController({
          mountEl: leftPanel,
          agendas: currentData.agendas,
          events: currentData.events,
          settings: currentData.settings,
          screenConfig,
          compact: false
        });
        agendaCtrl.start();
      }

      newsSideCtrl = new NewsSidebarController({
        mountEl: rightNewsPanel,
        getNewsItems: () => newsMgr.getItems(),
        getSource: () => newsMgr.activeSource,
        settings: currentData.settings,
        compact: false
      });
      newsSideCtrl.start();
      return;
    }

    // 4. Mode Split 2 Kolom (Kiri atau Terbalik Kanan) dengan panel dinamis (Agenda / Berita / Bergantian / Countdown+Agenda)
    const isCompactSide = eff.leftColumnWidth <= 32;
    const isSplitRight = eff.preset === 'split_right';
    const mainClasses = ['tv-main'];
    if (isSplitRight) mainClasses.push('mode-split-right');
    if (isCompactSide) mainClasses.push('compact-agenda');
    mainEl.className = mainClasses.join(' ');

    const sidePanel = el('section', { className: 'tv-panel', 'aria-label': 'Panel Informasi Pendamping' });
    const { mediaPanel, mediaStage, mediaMeta } = createMediaPanelNode();

    if (isSplitRight) {
      mainEl.appendChild(mediaPanel);
      mainEl.appendChild(sidePanel);
    } else {
      mainEl.appendChild(sidePanel);
      mainEl.appendChild(mediaPanel);
    }

    mountSidePanel(sidePanel, eff.sidePanelMode, { compact: isCompactSide });

    mediaCtrl = new MediaPlayerController({
      mountEl: mediaStage,
      headerMetaEl: mediaMeta,
      media: currentData.media,
      events: currentData.events,
      getNewsItems: () => newsMgr.getItems(),
      settings: currentData.settings,
      screenConfig,
      muted: isMuted
    });
    mediaCtrl.start();
  };

  // --- RENDER FULLSCREEN ROTATION MODES ---
  const renderFullscreenMode = (modeName) => {
    mainEl.className = 'tv-main mode-fullscreen-stage';
    mainEl.textContent = '';
    const dm = currentData.settings?.displayModes || {};
    const eff = resolveEffectiveScreenLayout(currentData.settings, screenConfig);

    if (modeName === 'agenda_fullscreen') {
      const agendaPanel = el('section', { className: 'tv-panel', 'aria-label': 'Slide Agenda Pimpinan Singkat' });
      mainEl.appendChild(agendaPanel);
      agendaCtrl = new AgendaPanelController({
        mountEl: agendaPanel,
        agendas: currentData.agendas,
        events: currentData.events,
        settings: currentData.settings,
        screenConfig,
        fullscreenGrid: true,
        slideDurationSec: eff.agendaSlideDuration
      });
      agendaCtrl.start();
      scheduleNextMode(eff.agendaSlideDuration);
      return;
    }

    if (modeName === 'news_fullscreen') {
      const list = newsMgr.getItems();
      if (!list.length) return advanceMode();
      const picked = list[newsFullCursor % list.length];
      newsFullCursor += 1;
      const panel = el('section', { className: 'tv-panel' }, buildNewsSlideElement(picked));
      mainEl.appendChild(panel);
      const dur = eff.preset === 'media_focus' ? eff.agendaSlideDuration : (dm.news_fullscreen?.duration || 20);
      scheduleNextMode(dur);
      return;
    }

    if (modeName === 'instagram_fullscreen') {
      const { items } = selectActiveInstagramPosts(
        currentData.instagramPosts || [],
        newsMgr.getItems(),
        currentData.media || []
      );
      if (!items.length) return advanceMode();
      const picked = items[igFullCursor % items.length];
      igFullCursor += 1;
      const panel = el('section', { className: 'tv-panel' }, buildInstagramFullscreenSlideElement(picked));
      mainEl.appendChild(panel);
      const dur = eff.preset === 'media_focus' ? eff.agendaSlideDuration : (dm.news_fullscreen?.duration || 18);
      scheduleNextMode(dur);
      return;
    }

    if (modeName === 'achievement_fullscreen') {
      const list = getMediaByType('achievement');
      if (!list.length) return advanceMode();
      const picked = list[achFullCursor % list.length];
      achFullCursor += 1;
      const panel = el('section', { className: 'tv-panel' },
        buildAchievementSlideElement(picked, currentData.settings?.defaultPosterUrl)
      );
      mainEl.appendChild(panel);
      scheduleNextMode(dm.achievement_fullscreen?.duration || 15);
      return;
    }

    if (modeName === 'poster_fullscreen') {
      const list = getMediaByType('poster', 'image');
      if (!list.length) return advanceMode();
      const picked = list[posterFullCursor % list.length];
      posterFullCursor += 1;
      const isPortrait = picked.orientation === 'portrait';
      const img = el('img', {
        src: isSafeMediaUrl(picked.url) ? picked.url : './assets/images/default-poster.svg',
        alt: picked.title || 'Poster Kampus',
        className: isPortrait ? 'tv-media-img-portrait' : 'tv-media-img-landscape'
      });
      img.addEventListener('error', () => {
        img.src = './assets/images/default-poster.svg';
      });
      const wrap = el('div', {
        className: isPortrait ? 'tv-media-img-portrait-wrap' : 'tv-media-frame-16x9'
      }, img);
      const panel = el('section', { className: 'tv-panel' }, el('div', { className: 'tv-media-stage' }, wrap));
      mainEl.appendChild(panel);
      scheduleNextMode(dm.poster_fullscreen?.duration || 15);
      return;
    }

    if (modeName === 'video_fullscreen') {
      const list = getMediaByType('video', 'youtube');
      if (!list.length) return advanceMode();
      const picked = list[videoFullCursor % list.length];
      videoFullCursor += 1;

      const stage = el('div', { className: 'tv-media-stage' });
      if (picked.type === 'youtube') {
        const embedUrl = buildYouTubeEmbedUrl(picked.url, { muted: isMuted, enableJsApi: true });
        if (!embedUrl) return advanceMode();
        const iframeEl = el('iframe', {
          className: 'tv-media-iframe',
          src: embedUrl,
          title: picked.title || 'Video Fullscreen ITPLN',
          allow: 'autoplay; encrypted-media; picture-in-picture',
          referrerpolicy: 'strict-origin-when-cross-origin'
        });
        activeFullscreenIframe = iframeEl;
        stage.appendChild(el('div', { className: 'tv-media-frame-16x9' },
          el('div', { className: 'tv-video-aspect-16x9' }, iframeEl)
        ));
        scheduleNextMode(picked.duration || dm.video_fullscreen?.duration || 45);
      } else {
        const video = el('video', {
          className: 'tv-media-video',
          src: picked.url,
          autoplay: true,
          muted: isMuted,
          playsinline: true
        });
        video.muted = isMuted;
        activeFullscreenVideo = video;
        video.addEventListener('ended', () => advanceMode());
        video.addEventListener('error', () => advanceMode());
        video.play?.().catch(() => {
          if (!video.muted) {
            video.muted = true;
            video.play?.().catch(() => {});
          }
        });
        stage.appendChild(el('div', { className: 'tv-media-frame-16x9' },
          el('div', { className: 'tv-video-aspect-16x9' }, video)
        ));
        scheduleNextMode(Math.max(20, (picked.duration || 60) + 15));
      }
      mainEl.appendChild(el('section', { className: 'tv-panel' }, stage));
      return;
    }

    if (modeName === 'priority_announcement') {
      const list = getActivePriorityAnnouncements();
      if (!list.length) return advanceMode();
      const picked = list[prioCursor % list.length];
      prioCursor += 1;

      const card = el('section', {
        className: `tv-priority-slide ${picked.priority === 'urgent' ? 'urgent' : ''}`
      }, [
        el('div', { className: 'tv-media-badge', text: 'PENGUMUMAN PRIORITAS' }),
        el('h2', {
          style: { fontSize: 'clamp(1.6rem, 2.8vw, 5rem)', fontWeight: '800', lineHeight: '1.15', maxWidth: '85%' },
          text: picked.title || 'Pengumuman Resmi ITPLN'
        }),
        el('p', {
          style: { fontSize: 'clamp(1.05rem, 1.55vw, 2.8rem)', color: 'rgba(255,255,255,0.92)', maxWidth: '82%', lineHeight: '1.45' },
          text: picked.text || ''
        }),
        el('div', {
          style: { fontSize: 'clamp(0.85rem, 1.05vw, 1.9rem)', color: '#FFC72C', fontWeight: '700' },
          text: 'Biro Hubungan Masyarakat • Institut Teknologi PLN'
        })
      ]);
      mainEl.appendChild(card);
      scheduleNextMode(dm.priority_announcement?.duration || 18);
      return;
    }

    // Fallback ke dashboard utama
    renderMainDashboardStage();
    if (modeCycle.length > 1) {
      scheduleNextMode(dm.dashboard?.duration || 60);
    }
  };

  const scheduleNextMode = (seconds) => {
    const ms = Math.max(8, Number(seconds) || 20) * 1000;
    modeTimer = window.setTimeout(() => {
      advanceMode();
    }, ms);
  };

  // --- RENDER MODE: SIARAN LANGSUNG (LIVE EVENT — ZOOM -> YOUTUBE LIVE) ---
  const renderLiveEventStage = () => {
    const live = currentData.settings?.liveStream || {};
    const eff = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
    applyLayoutVariables(shell, currentData.settings?.layout, eff);
    mainEl.textContent = '';

    const embedUrl = buildYouTubeLiveEmbedUrl(live.url, { muted: isMuted, enableJsApi: true, showControls: false });
    if (!embedUrl) {
      renderMainDashboardStage();
      return;
    }

    const iframeEl = el('iframe', {
      className: 'tv-media-iframe',
      src: embedUrl,
      title: live.title || 'Siaran Langsung Institut Teknologi PLN',
      allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
      referrerpolicy: 'strict-origin-when-cross-origin'
    });
    activeFullscreenIframe = iframeEl;

    const liveStage = el('div', { className: 'tv-media-stage' }, [
      el('div', { className: 'tv-media-frame-16x9' },
        el('div', { className: 'tv-video-aspect-16x9' }, iframeEl)
      ),
      el('div', { className: 'tv-live-badge-corner' }, [
        el('span', { className: 'tv-live-dot' }),
        el('span', { text: 'LIVE' })
      ]),
      live.showOverlayBar !== false && (live.title || live.subtitle)
        ? el('div', { className: 'tv-media-caption-bar' }, [
            el('div', {}, [
              live.title ? el('div', { className: 'tv-media-caption-title', text: live.title }) : null,
              live.subtitle ? el('div', { className: 'tv-media-caption-sub', text: live.subtitle }) : null
            ]),
            el('span', { className: 'tv-media-badge', text: 'Siaran Langsung' })
          ])
        : null
    ]);

    const liveLayout = live.layout || 'fullscreen';

    // 1. Mode Cinema (Penuh Maksimal tanpa bar judul panel atas)
    if (liveLayout === 'cinema') {
      mainEl.className = 'tv-main mode-fullscreen-stage';
      mainEl.appendChild(el('section', { className: 'tv-panel tv-live-cinema-panel', 'aria-label': 'Siaran Langsung ITPLN' }, liveStage));
      return;
    }

    // 2. Mode Split (Panel Info Samping + Siaran Langsung 16:9)
    if (liveLayout === 'split') {
      const isCompactSide = eff.leftColumnWidth <= 32;
      const isSplitRight = eff.preset === 'split_right';
      const mainClasses = ['tv-main'];
      if (isSplitRight) mainClasses.push('mode-split-right');
      if (isCompactSide) mainClasses.push('compact-agenda');
      mainEl.className = mainClasses.join(' ');

      const sidePanel = el('section', { className: 'tv-panel', 'aria-label': 'Panel Informasi Pendamping' });
      const livePanel = el('section', { className: 'tv-panel', 'aria-label': 'Siaran Langsung ITPLN' }, [
        el('div', { className: 'tv-panel-header' }, [
          el('div', { className: 'tv-panel-title-group' }, [
            el('div', { className: 'tv-panel-accent', style: { background: '#DC2626' } }),
            el('div', { className: 'tv-panel-title', text: 'SIARAN LANGSUNG' })
          ]),
          el('span', { className: 'tv-scope-badge', style: { background: '#FEE2E2', color: '#B91C1C' }, text: '● LIVE' })
        ]),
        liveStage
      ]);

      if (isSplitRight) {
        mainEl.appendChild(livePanel);
        mainEl.appendChild(sidePanel);
      } else {
        mainEl.appendChild(sidePanel);
        mainEl.appendChild(livePanel);
      }
      mountSidePanel(sidePanel, eff.sidePanelMode, { compact: isCompactSide });
      return;
    }

    // 3. Default: Mode Fullscreen Live + Header Panel
    mainEl.className = 'tv-main mode-fullscreen-stage';
    const livePanel = el('section', { className: 'tv-panel', 'aria-label': 'Siaran Langsung ITPLN' }, [
      el('div', { className: 'tv-panel-header' }, [
        el('div', { className: 'tv-panel-title-group' }, [
          el('div', { className: 'tv-panel-accent', style: { background: '#DC2626' } }),
          el('div', { className: 'tv-panel-title', text: live.title ? `SIARAN LANGSUNG — ${live.title}` : 'SIARAN LANGSUNG ITPLN' })
        ]),
        el('div', { className: 'tv-panel-meta' }, [
          el('span', { className: 'tv-scope-badge', style: { background: '#FEE2E2', color: '#B91C1C' }, text: '● LIVE STREAMING' })
        ])
      ]),
      liveStage
    ]);
    mainEl.appendChild(livePanel);
  };

  // --- RENDER CURRENT MODE ---
  const renderCurrentMode = () => {
    if (destroyed) return;
    teardownMainStage();
    syncLiveChromeUI();
    modeCycle = computeModeCycle();
    if (modeIndex >= modeCycle.length) modeIndex = 0;
    const activeMode = modeCycle[modeIndex];
    const eff = resolveEffectiveScreenLayout(currentData.settings, screenConfig);

    if (activeMode === 'live_event') {
      renderLiveEventStage();
      return;
    }

    if (activeMode === 'dashboard') {
      renderMainDashboardStage();
      if (modeCycle.length > 1) {
        if (eff.preset === 'media_focus' && eff.agendaAfterFullCycle) {
          // Tunggu 1 siklus penuh playlist multimedia selesai (onCycleComplete) agar video tidak terpotong;
          // hanya jadwalkan fallback timer jika playlist benar-benar kosong
          const activePl = selectActivePlaylist(currentData.media, screenConfig);
          if (activePl.length === 0) {
            scheduleNextMode(eff.agendaSlideInterval);
          }
        } else {
          const dur = eff.preset === 'media_focus'
            ? eff.agendaSlideInterval
            : (currentData.settings?.displayModes?.dashboard?.duration || 60);
          scheduleNextMode(dur);
        }
      }
    } else {
      renderFullscreenMode(activeMode);
    }
  };

  const advanceMode = () => {
    if (destroyed) return;
    modeCycle = computeModeCycle();
    modeIndex = (modeIndex + 1) % modeCycle.length;
    renderCurrentMode();
  };

  // Render awal
  renderCurrentMode();

  // --- SELECTIVE AUTO-REFRESH CONTENT.JSON SETIAP 60 DETIK ---
  const setConnStatus = (state, text) => {
    statusDot.className = `tv-status-dot ${state}`;
    statusLabel.textContent = text;
  };

  const checkForUpdates = async () => {
    if (destroyed || previewMode) return;
    if (!navigator.onLine) {
      setConnStatus('offline', 'Offline (Fallback)');
      return;
    }
    setConnStatus('syncing', 'Sinkronisasi');
    try {
      if (activeAbort) activeAbort.abort();
      activeAbort = new AbortController();
      const fresh = await fetchPublishedData(activeAbort.signal);
      if (destroyed) return;

      const changedMeta = fresh.version !== currentData.version || fresh.updatedAt !== currentData.updatedAt;
      if (!changedMeta) {
        setConnStatus('', 'Online');
        return;
      }

      const prev = currentData;
      const agendaChanged = stableHash(prev.agendas) !== stableHash(fresh.agendas) ||
        stableHash(prev.settings?.agenda) !== stableHash(fresh.settings?.agenda);
      const mediaChanged = stableHash(prev.media) !== stableHash(fresh.media) ||
        stableHash(prev.events) !== stableHash(fresh.events);
      const tickerChanged = stableHash(prev.announcements) !== stableHash(fresh.announcements) ||
        stableHash(prev.settings?.ticker) !== stableHash(fresh.settings?.ticker);
      const newsChanged = stableHash(prev.news) !== stableHash(fresh.news) ||
        stableHash(prev.settings?.news) !== stableHash(fresh.settings?.news);
      const igChanged = stableHash(prev.instagramPosts || []) !== stableHash(fresh.instagramPosts || []);
      const liveChanged = stableHash(prev.settings?.liveStream || {}) !== stableHash(fresh.settings?.liveStream || {});
      const prayerChanged = stableHash(prev.settings?.prayer || {}) !== stableHash(fresh.settings?.prayer || {});
      const layoutChanged = stableHash(prev.settings?.layout) !== stableHash(fresh.settings?.layout);
      const modesChanged = stableHash(prev.settings?.displayModes) !== stableHash(fresh.settings?.displayModes) ||
        stableHash(prev.screens) !== stableHash(fresh.screens);

      currentData = fresh;
      screenConfig = resolveScreenConfig(currentData, requestedScreenId);

      // Update header text/layout tanpa memutus video
      institutionEl.textContent = currentData.settings?.institutionName || 'Institut Teknologi PLN';
      titleEl.textContent = currentData.settings?.displayTitle || 'TV Informasi Kampus';
      if (layoutChanged) applyLayoutVariables(shell, currentData.settings?.layout, resolveEffectiveScreenLayout(currentData.settings, screenConfig));

      if (newsChanged && newsMgr) {
        newsMgr.updateConfig({ newsSettings: currentData.settings?.news, manualNews: currentData.news });
      }
      if (tickerChanged && tickerCtrl) {
        tickerCtrl.updateData({ announcements: currentData.announcements, settings: currentData.settings, screenConfig });
      }
      // Pembaruan selektif: jika hanya agenda berubah, video multimedia TIDAK dihentikan
      if (agendaChanged && agendaCtrl) {
        agendaCtrl.updateData({
          agendas: currentData.agendas,
          events: currentData.events,
          settings: currentData.settings,
          screenConfig
        });
      }
      if (mediaChanged && mediaCtrl) {
        mediaCtrl.updateData({
          media: currentData.media,
          events: currentData.events,
          settings: currentData.settings,
          screenConfig
        });
      }
      if (igChanged && igSideCtrl) {
        igSideCtrl.render();
      }
      if (prayerChanged && prayerCtrl) {
        prayerCtrl.updateSettings(currentData.settings);
      }
      if (modesChanged || layoutChanged || liveChanged) {
        const effNext = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
        const liveNow = isLiveModeActiveForScreen(currentData.settings, screenConfig);
        isMuted = liveNow
          ? !Boolean(currentData.settings?.liveStream?.enableAudio)
          : !effNext.videoAudioEnabled;
        syncAudioBtnUI();
        modeIndex = 0;
        renderCurrentMode();
      }

      setConnStatus('', 'Online');
    } catch {
      if (destroyed) return;
      setConnStatus('offline', 'Offline (Cache)');
    }
  };

  if (!previewMode) {
    const refreshSec = Math.max(15, Number(currentData.settings?.refreshIntervalSeconds || 60));
    refreshInterval = window.setInterval(checkForUpdates, refreshSec * 1000);
  }

  // --- GLOBAL LISTENERS DENGAN CLEANUP ---
  const onOnline = () => {
    setConnStatus('', 'Online');
    if (!previewMode) checkForUpdates();
  };
  const onOffline = () => {
    setConnStatus('offline', 'Offline (Cache)');
  };
  const onStorageChange = (e) => {
    if (destroyed || !previewMode) return;
    if (e.key && e.key !== KEY_ADMIN_DRAFT) return;
    const latestDraft = loadAdminDraft();
    if (!latestDraft) return;
    currentData = latestDraft;
    screenConfig = resolveScreenConfig(currentData, requestedScreenId);
    institutionEl.textContent = currentData.settings?.institutionName || 'Institut Teknologi PLN';
    titleEl.textContent = currentData.settings?.displayTitle || 'TV Informasi Kampus';
    const effDraft = resolveEffectiveScreenLayout(currentData.settings, screenConfig);
    const liveDraftNow = isLiveModeActiveForScreen(currentData.settings, screenConfig);
    applyLayoutVariables(shell, currentData.settings?.layout, effDraft);
    isMuted = liveDraftNow
      ? !Boolean(currentData.settings?.liveStream?.enableAudio)
      : !effDraft.videoAudioEnabled;
    syncAudioBtnUI();
    if (newsMgr) {
      newsMgr.updateConfig({ newsSettings: currentData.settings?.news, manualNews: currentData.news });
    }
    if (tickerCtrl) {
      tickerCtrl.updateData({ announcements: currentData.announcements, settings: currentData.settings, screenConfig });
    }
    if (prayerCtrl) {
      prayerCtrl.updateSettings(currentData.settings);
    }
    modeIndex = 0;
    renderCurrentMode();
  };
  const onKeyDown = (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleAudio();
    } else if (e.key === 'a' || e.key === 'A') {
      router.navigate('/admin');
    }
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('keydown', onKeyDown);
  if (previewMode) window.addEventListener('storage', onStorageChange);

  return function cleanupTV() {
    destroyed = true;
    if (activeAbort) activeAbort.abort();
    if (clockInterval) window.clearInterval(clockInterval);
    if (refreshInterval) window.clearInterval(refreshInterval);
    teardownMainStage();
    if (tickerCtrl) tickerCtrl.destroy();
    if (prayerCtrl) prayerCtrl.destroy();
    if (newsMgr) newsMgr.destroy();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('keydown', onKeyDown);
    if (previewMode) window.removeEventListener('storage', onStorageChange);
  };
}
