/**
 * admin.js
 * Dashboard Admin Enterprise untuk ITPLN Digital Information Display 2.0.
 * Menyediakan:
 * - Overview statistik lengkap + deteksi perubahan belum dipublikasikan & konflik versi
 * - CRUD penuh (Tambah, Edit, Hapus konfirmasi, Duplikasi, Cari, Filter, Sort, Toggle, Preview, Validasi)
 *   untuk: Agenda Pimpinan, Multimedia (+ preview file lokal), Berita (+ uji live WP API),
 *   Running Text, Pengumuman Prioritas, Pengaturan, Multi-Screen, dan Countdown Events
 * - Preview TV (embedded 16:9 & fullscreen draft preview)
 * - Import/Export JSON tervalidasi, Backup/Restore, Reset Draft, & Panduan Publikasi GitHub
 */

import { computeAgendaStatus } from './agenda.js';
import { getSession, getSessionRemainingMinutes, isAuthenticated, logout, touchSession } from './auth.js';
import {
  clearGitHubToken,
  getGitHubBranch,
  getGitHubToken,
  hasGitHubToken,
  isGitHubTokenRemembered,
  parseGitHubRepoUrl,
  publishContentJsonToGitHub,
  setGitHubBranch,
  setGitHubToken,
  testGitHubConnection,
  uploadAssetToGitHub
} from './github.js';
import { buildInstagramPostCard, extractInstagramEmbedUrl } from './instagram.js';
import { fetchWordPressNews } from './news.js';
import { fetchPrayerScheduleForDate, PRAYER_CITIES } from './prayer.js';
import {
  clearAdminDraft,
  detectVersionConflict,
  fetchPublishedData,
  hasDraftLocalEdits,
  hasUnpublishedChanges,
  initDraftFromPublished,
  loadAdminDraft,
  loadDraftMeta,
  loadLocalBackup,
  normalizeContentData,
  prepareExportPayload,
  saveAdminDraft,
  saveLocalBackup,
  validateContentSchema
} from './storage.js';
import {
  isItemActive,
  resolveTickerSpeedPxPerSec,
  selectActiveTickerItems,
  TICKER_SPEED_PRESETS,
  TickerController
} from './ticker.js';
import {
  addDaysToDateStr,
  buildYouTubeEmbedUrl,
  buildYouTubeLiveEmbedUrl,
  confirmDialog,
  createIcon,
  DAYS_INDO,
  deepClone,
  downloadJsonFile,
  el,
  extractYouTubeId,
  formatAgendaTime,
  formatDateStrIndo,
  formatDateStrIndoLong,
  formatDateTimeWIB,
  formatDurationReadable,
  generateId,
  getDayIndexFromDateStr,
  getNowWIB,
  isExpiredDate,
  isSafeMediaUrl,
  isValidDateStr,
  isValidTimeStr,
  LEADERS_LIST,
  openModal,
  shiftDateStrToDayOfWeek,
  showToast,
  timeStrToMinutes
} from './utils.js';

const MENU_ITEMS = [
  { path: '/admin', label: 'Overview', icon: 'dashboard' },
  { path: '/admin/agenda', label: 'Agenda Pimpinan', icon: 'calendar' },
  { path: '/admin/media', label: 'Multimedia', icon: 'film' },
  { path: '/admin/live', label: 'Siaran Langsung', icon: 'radio' },
  { path: '/admin/news', label: 'Berita & Instagram', icon: 'newspaper' },
  { path: '/admin/ticker', label: 'Running Text', icon: 'megaphone' },
  { path: '/admin/announcements', label: 'Pengumuman Prioritas', icon: 'bell' },
  { path: '/admin/settings', label: 'Pengaturan & Layar', icon: 'settings' },
  { path: '/admin/preview', label: 'Preview TV', icon: 'tv' },
  { path: '/admin/backup', label: 'Import/Export & Publikasi', icon: 'database' }
];

// State sesi admin dalam memori agar tidak hilang saat berpindah sub-menu admin
const adminStore = {
  published: null,
  draft: null,
  loadedAt: null,
  filters: {
    agenda: { q: '', leader: '', pub: '', sort: 'date_asc' },
    media: { q: '', type: '', active: '', sort: 'order_asc' },
    news: { q: '', active: '', sort: 'date_desc' },
    instagram: { q: '', active: '' },
    ticker: { q: '', category: '', sort: 'priority' },
    announcements: { q: '', sort: 'priority' }
  },
  newsTab: 'news',
  previewState: {
    screenId: 'default',
    source: 'draft'
  },
  wpTestResult: null,
  ghTestResult: null
};

async function ensureAdminData(forceReloadPublished = false) {
  if (!adminStore.published || forceReloadPublished) {
    try {
      adminStore.published = await fetchPublishedData();
      adminStore.loadedAt = new Date().toISOString();
    } catch (err) {
      if (!adminStore.published) {
        const existingDraft = loadAdminDraft();
        if (existingDraft) {
          adminStore.published = deepClone(existingDraft);
        } else {
          throw err;
        }
      }
    }
  }

  const storedDraft = loadAdminDraft();
  if (storedDraft) {
    const meta = loadDraftMeta();
    const publishedIsNewer = adminStore.published && (
      (typeof meta?.baseVersion === 'number' && adminStore.published.version > meta.baseVersion) ||
      (meta?.baseUpdatedAt && adminStore.published.updatedAt && adminStore.published.updatedAt > meta.baseUpdatedAt)
    );
    // Jika draft lama tidak memiliki suntingan lokal, otomatis sinkronkan ke versi terpublikasi terbaru
    if (publishedIsNewer && !hasDraftLocalEdits(storedDraft)) {
      adminStore.draft = initDraftFromPublished(adminStore.published);
    } else {
      adminStore.draft = storedDraft;
    }
  } else {
    adminStore.draft = initDraftFromPublished(adminStore.published);
  }
}

function commitDraft(showFeedback = false, feedbackMsg = 'Draft lokal disimpan.') {
  adminStore.draft = saveAdminDraft(adminStore.draft);
  touchSession();
  if (showFeedback) showToast(feedbackMsg, 'success');
}

function formatStatusChip(text, variant = 'slate') {
  const styles = {
    green: 'bg-emerald-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-800',
    blue: 'bg-sky-100 text-sky-800',
    red: 'bg-red-100 text-red-800',
    navy: 'bg-[#035B71] text-white',
    toska: 'bg-[#00B6B9]/20 text-[#035B71]',
    slate: 'bg-slate-200 text-slate-700'
  };
  return el('span', { className: `badge ${styles[variant] || styles.slate}`, text });
}

/* ==========================================================================
   MAIN ADMIN SHELL RENDERER
   ========================================================================== */
export async function renderAdminApp({ mountEl, route, router }) {
  let destroyed = false;
  let sessionTimer = null;
  let sidebarOpen = false;
  let localObjectUrls = [];

  const registerObjectUrl = (u) => {
    localObjectUrls.push(u);
    return u;
  };

  try {
    await ensureAdminData(false);
  } catch (err) {
    showToast(`Gagal memuat data awal: ${err.message}`, 'error');
    return () => {};
  }

  if (destroyed) return () => {};

  const activePath = route.path || '/admin';
  const session = getSession();

  const renderShell = () => {
    if (destroyed) return;
    const isDirty = hasUnpublishedChanges(adminStore.draft, adminStore.published);
    const conflict = detectVersionConflict(adminStore.published, adminStore.draft);

    // Sidebar
    const navList = el('nav', { className: 'flex-1 overflow-y-auto px-3 py-4 space-y-1' },
      MENU_ITEMS.map((item) =>
        el('button', {
          type: 'button',
          className: `admin-nav-btn ${activePath === item.path ? 'active' : ''}`,
          onClick: () => {
            sidebarOpen = false;
            router.navigate(item.path);
          }
        }, [
          createIcon(item.icon, 18),
          el('span', { className: 'flex-1 text-left', text: item.label }),
          (item.path === '/admin/live' && adminStore.draft?.settings?.liveStream?.enabled)
            ? el('span', { className: 'px-1.5 py-0.5 text-[10px] font-extrabold rounded-full bg-red-600 text-white tracking-wider', text: 'LIVE' })
            : null
        ])
      )
    );

    const logoutBtn = el('button', {
      type: 'button',
      className: 'admin-nav-btn text-red-200 hover:bg-red-500/20 hover:text-white',
      onClick: async () => {
        const ok = await confirmDialog({
          title: 'Konfirmasi Logout',
          message: 'Keluar dari Panel Admin? Draft lokal Anda tetap tersimpan di browser ini.',
          confirmLabel: 'Logout',
          danger: true
        });
        if (!ok) return;
        logout();
        showToast('Anda telah keluar dari Panel Admin.', 'info');
        router.navigate('/login', {}, true);
      }
    }, [createIcon('logout', 18), el('span', { text: 'Logout' })]);

    const sidebar = el('aside', { className: `admin-sidebar ${sidebarOpen ? 'open' : ''}` }, [
      el('div', { className: 'p-4 border-b border-white/15 flex items-center justify-between gap-2' }, [
        el('div', { className: 'flex items-center gap-2.5 min-w-0' }, [
          el('div', { className: 'bg-white rounded-lg p-1.5 flex-shrink-0' },
            el('img', { src: './assets/images/logo-itpln.png', alt: 'ITPLN', className: 'h-7 w-auto' })
          ),
          el('div', { className: 'min-w-0' }, [
            el('div', { className: 'text-xs font-bold text-[#00B6B9] uppercase tracking-wider', text: 'Admin Panel' }),
            el('div', { className: 'text-sm font-extrabold text-white truncate', text: 'TV Informasi 2.0' })
          ])
        ]),
        el('button', {
          type: 'button',
          className: 'lg:hidden text-white/80 hover:text-white p-1',
          'aria-label': 'Tutup menu',
          onClick: () => { sidebarOpen = false; renderShell(); }
        }, createIcon('x', 20))
      ]),
      navList,
      el('div', { className: 'p-3 border-t border-white/15 space-y-1' }, [
        el('button', {
          type: 'button',
          className: 'admin-nav-btn',
          onClick: () => router.navigate('/tv')
        }, [createIcon('externalLink', 18), el('span', { text: 'Buka TV Publik' })]),
        logoutBtn
      ])
    ]);

    const overlay = sidebarOpen
      ? el('div', { className: 'admin-sidebar-overlay lg:hidden', onClick: () => { sidebarOpen = false; renderShell(); } })
      : null;

    // Top Header
    const currentMenu = MENU_ITEMS.find((m) => m.path === activePath) || MENU_ITEMS[0];
    const sessionCountdownEl = el('span', {
      className: 'text-xs text-[#52607A] font-semibold hidden sm:inline',
      text: `Sesi: ${session?.username || 'admin'} (${getSessionRemainingMinutes()} mnt)`
    });

    const topbar = el('header', { className: 'admin-topbar' }, [
      el('div', { className: 'flex items-center gap-3 min-w-0' }, [
        el('button', {
          type: 'button',
          className: 'lg:hidden btn btn-outline btn-sm',
          'aria-label': 'Buka menu',
          onClick: () => { sidebarOpen = true; renderShell(); }
        }, createIcon('menu', 18)),
        el('div', { className: 'min-w-0' }, [
          el('h1', { className: 'text-lg font-extrabold text-[#035B71] truncate', text: currentMenu.label }),
          el('div', {
            className: 'text-xs text-[#52607A]',
            text: `Versi terpublikasi: v${adminStore.published?.version || 1} • Pembaruan draft: ${formatDateTimeWIB(adminStore.draft?.updatedAt)}`
          })
        ])
      ]),
      el('div', { className: 'flex items-center gap-2 flex-wrap justify-end' }, [
        isDirty
          ? formatStatusChip('Perubahan Belum Dipublikasikan', 'amber')
          : formatStatusChip('Sinkron dengan Published', 'green'),
        sessionCountdownEl,
        el('button', {
          type: 'button',
          className: 'btn btn-outline btn-sm',
          onClick: () => router.navigate('/tv', { preview: '1', screen: adminStore.previewState.screenId })
        }, [createIcon('tv', 15), el('span', { className: 'hidden md:inline', text: 'Preview TV' })]),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          title: 'Commit & push data/content.json langsung ke GitHub (1 Klik)',
          onClick: () => openGitHubPublishModal(renderShell)
        }, [
          createIcon('upload', 15),
          el('span', { className: 'hidden sm:inline', text: 'Publikasikan ke GitHub' })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-toska btn-sm',
          onClick: () => {
            const payload = prepareExportPayload(adminStore.draft, adminStore.published);
            downloadJsonFile(payload, 'content.json');
            showToast(`Berhasil export content.json (v${payload.version}). Unggah ke folder data/ di GitHub.`, 'success', 5000);
          }
        }, [createIcon('download', 15), el('span', { className: 'hidden md:inline', text: 'Export JSON' })])
      ])
    ]);

    // Banners (Konflik Versi / Perubahan Belum Dipublikasikan)
    const banners = [];
    if (conflict.hasConflict) {
      banners.push(el('div', {
        className: 'mb-4 rounded-xl border border-red-300 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3'
      }, [
        el('div', { className: 'flex items-start gap-2.5 text-sm text-red-800' }, [
          createIcon('alertTriangle', 20, 'flex-shrink-0 mt-0.5'),
          el('div', {}, [
            el('div', { className: 'font-bold', text: 'Konflik Versi Terdeteksi!' }),
            el('p', {
              text: `File content.json terpublikasi telah berubah (v${conflict.publishedVersion}) saat Anda sedang mengedit draft berbasis v${conflict.draftBaseVersion}. Export draft Anda sebagai cadangan atau muat ulang data terpublikasi.`
            })
          ])
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-danger btn-sm',
          text: 'Muat Ulang Data Terpublikasi',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Ganti Draft dengan Data Terpublikasi?',
              message: 'Tindakan ini akan menimpa draft lokal Anda dengan versi content.json terbaru dari server/GitHub.',
              confirmLabel: 'Ya, Muat Ulang',
              danger: true
            });
            if (!ok) return;
            await ensureAdminData(true);
            adminStore.draft = initDraftFromPublished(adminStore.published);
            showToast('Draft disinkronkan ulang dengan data terpublikasi terbaru.', 'success');
            renderShell();
          }
        })
      ]));
    }

    // Content Section
    const contentContainer = el('main', { className: 'admin-content' }, banners);

    const viewCtx = {
      rerender: renderShell,
      router,
      registerObjectUrl
    };

    if (activePath === '/admin') {
      contentContainer.appendChild(buildOverviewView(viewCtx));
    } else if (activePath === '/admin/agenda') {
      contentContainer.appendChild(buildAgendaView(viewCtx));
    } else if (activePath === '/admin/media') {
      contentContainer.appendChild(buildMediaView(viewCtx));
    } else if (activePath === '/admin/live') {
      contentContainer.appendChild(buildLiveStreamView(viewCtx));
    } else if (activePath === '/admin/news') {
      contentContainer.appendChild(buildNewsView(viewCtx));
    } else if (activePath === '/admin/ticker') {
      contentContainer.appendChild(buildTickerView(viewCtx));
    } else if (activePath === '/admin/announcements') {
      contentContainer.appendChild(buildPriorityAnnouncementsView(viewCtx));
    } else if (activePath === '/admin/settings') {
      contentContainer.appendChild(buildSettingsView(viewCtx));
    } else if (activePath === '/admin/preview') {
      contentContainer.appendChild(buildPreviewView(viewCtx));
    } else if (activePath === '/admin/backup') {
      contentContainer.appendChild(buildBackupPublishView(viewCtx));
    } else {
      contentContainer.appendChild(buildOverviewView(viewCtx));
    }

    const shell = el('div', { className: 'admin-shell' }, [
      sidebar,
      overlay,
      el('div', { className: 'admin-main' }, [topbar, contentContainer])
    ]);

    mountEl.textContent = '';
    mountEl.appendChild(shell);
  };

  renderShell();

  // Monitor session timeout setiap 20 detik
  sessionTimer = window.setInterval(() => {
    if (!isAuthenticated()) {
      showToast('Sesi admin telah habis (30 menit). Silakan login kembali.', 'warning');
      router.navigate('/login', { reason: 'expired', redirect: activePath }, true);
    }
  }, 20000);

  return function cleanupAdmin() {
    destroyed = true;
    if (sessionTimer) window.clearInterval(sessionTimer);
    for (const u of localObjectUrls) {
      try { URL.revokeObjectURL(u); } catch { /* ignore */ }
    }
    localObjectUrls = [];
  };
}

/* ==========================================================================
   1. OVERVIEW VIEW
   ========================================================================== */
function buildOverviewView({ rerender, router }) {
  const data = adminStore.draft;
  const nowWIB = getNowWIB();
  const todayStr = nowWIB.dateStr;
  const agendaSettings = data.settings?.agenda || {};

  const todayAgendas = (data.agendas || []).filter((a) => a.date === todayStr && a.published);
  const ongoingCount = todayAgendas.filter((a) => computeAgendaStatus(a, nowWIB, agendaSettings).code === 'ongoing').length;
  const upcomingCount = todayAgendas.filter((a) => {
    const c = computeAgendaStatus(a, nowWIB, agendaSettings).code;
    return c === 'soon' || c === 'upcoming';
  }).length;

  const activeVideos = (data.media || []).filter((m) => m.active && (m.type === 'video' || m.type === 'youtube')).length;
  const activePosters = (data.media || []).filter((m) => m.active && (m.type === 'poster' || m.type === 'image')).length;
  const activeNews = (data.news || []).filter((n) => n.active !== false).length;
  const activeTickers = (data.announcements || []).filter((a) => a.active !== false && (a.mode === 'ticker' || !a.mode)).length;

  const expiredCount =
    (data.media || []).filter((m) => isExpiredDate(todayStr, m.endDate)).length +
    (data.announcements || []).filter((a) => isExpiredDate(todayStr, a.endDate)).length;

  const demoCount =
    (data.agendas || []).filter((x) => x.isDemo).length +
    (data.media || []).filter((x) => x.isDemo).length +
    (data.news || []).filter((x) => x.isDemo).length +
    (data.announcements || []).filter((x) => x.isDemo).length +
    (data.events || []).filter((x) => x.isDemo).length;

  const isDirty = hasUnpublishedChanges(data, adminStore.published);

  const statCard = (label, value, sub, accent, iconName, targetRoute) =>
    el('button', {
      type: 'button',
      className: 'card p-4 text-left hover:border-[#00B6B9] transition-colors flex items-start justify-between gap-3',
      onClick: () => targetRoute && router.navigate(targetRoute)
    }, [
      el('div', {}, [
        el('div', { className: 'text-xs font-bold uppercase tracking-wider text-[#52607A]', text: label }),
        el('div', { className: 'text-2xl font-extrabold text-[#035B71] mt-1 tabular-nums', text: String(value) }),
        el('div', { className: 'text-xs text-[#52607A] mt-1', text: sub })
      ]),
      el('div', {
        className: 'p-2.5 rounded-xl flex-shrink-0',
        style: { backgroundColor: accent, color: '#035B71' }
      }, createIcon(iconName, 20))
    ]);

  const liveCfg = data.settings?.liveStream || {};
  const liveActiveBanner = liveCfg.enabled
    ? el('div', { className: 'card p-4 mb-4 border-red-300 bg-red-50 flex flex-wrap items-center justify-between gap-3' }, [
        el('div', { className: 'flex items-center gap-3 min-w-0' }, [
          el('span', { className: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold tracking-wider flex-shrink-0' }, [
            el('span', { className: 'w-2 h-2 rounded-full bg-white animate-pulse' }),
            el('span', { text: 'LIVE ON AIR' })
          ]),
          el('div', { className: 'min-w-0' }, [
            el('div', { className: 'text-sm font-extrabold text-red-900 truncate', text: liveCfg.title || 'Mode Siaran Langsung Sedang Aktif' }),
            el('div', {
              className: 'text-xs text-red-700',
              text: (liveCfg.targetScreens?.length)
                ? `Target layar: ${liveCfg.targetScreens.join(', ')} • Klik kelola untuk mematikan setelah acara selesai.`
                : 'Target: SEMUA layar TV kampus terkunci ke siaran langsung. Matikan setelah acara selesai.'
            })
          ])
        ]),
        el('div', { className: 'flex flex-wrap gap-2' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-outline btn-sm',
            onClick: () => router.navigate('/admin/live')
          }, [createIcon('radio', 14), el('span', { text: 'Kelola Live' })]),
          el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            onClick: () => {
              adminStore.draft.settings.liveStream.enabled = false;
              commitDraft(true, 'Mode Siaran Langsung dimatikan. Publikasikan ke GitHub agar TV kembali normal.');
              rerender();
            }
          }, [createIcon('x', 14), el('span', { text: 'Matikan Live' })])
        ])
      ])
    : null;

  const statsGrid = el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4' }, [
    statCard('Agenda Hari Ini', todayAgendas.length, `Total semua agenda: ${data.agendas.length}`, '#E0F2FE', 'calendar', '/admin/agenda'),
    statCard('Agenda Berlangsung', ongoingCount, 'Status aktif WIB saat ini', '#DCFCE7', 'clock', '/admin/agenda'),
    statCard('Agenda Mendatang', upcomingCount, 'Segera dimulai & akan datang', '#FEF3C7', 'bell', '/admin/agenda'),
    statCard('Video Aktif', activeVideos, 'YouTube & MP4 siap putar', '#E0E7FF', 'play', '/admin/media'),
    statCard('Poster Aktif', activePosters, 'Landscape & Portrait', '#CCFBF1', 'image', '/admin/media'),
    statCard('Berita Manual Aktif', activeNews, data.settings?.news?.enableWpApi ? 'WP API: Aktif + Fallback' : 'WP API: Nonaktif', '#F1F5F9', 'newspaper', '/admin/news'),
    statCard('Running Text Aktif', activeTickers, `Pengumuman prioritas: ${(data.announcements || []).filter((a) => a.mode === 'priority' && a.active).length}`, '#FEF9C3', 'megaphone', '/admin/ticker'),
    statCard('Konten Kedaluwarsa', expiredCount, 'Melewati tanggal berakhir', expiredCount > 0 ? '#FEE2E2' : '#F1F5F9', 'alertTriangle', '/admin/media')
  ]);

  // Panel Aksi Cepat Publikasi
  const quickActions = el('div', { className: 'card p-5 mt-5 space-y-4' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-3 border-b border-[#D9E2EC] pb-3' }, [
      el('div', {}, [
        el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Status Data & Alur Publikasi GitHub Pages' }),
        el('p', {
          className: 'text-sm text-[#52607A]',
          text: isDirty
            ? 'Terdapat perubahan di draft lokal yang BELUM dipublikasikan ke layar TV publik. Lakukan Preview lalu Export content.json.'
            : 'Draft lokal saat ini sama dengan data content.json yang terpublikasi.'
        })
      ]),
      isDirty ? formatStatusChip('Draft Belum Dipublikasikan', 'amber') : formatStatusChip('Terpublikasi & Sinkron', 'green')
    ]),
    el('div', { className: 'flex flex-wrap gap-2.5' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => openGitHubPublishModal(rerender)
      }, [createIcon('upload', 16), el('span', { text: 'Publikasikan ke GitHub (1 Klik)' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: () => { commitDraft(true, 'Draft lokal berhasil disimpan ke LocalStorage.'); rerender(); }
      }, [createIcon('checkCircle', 16), el('span', { text: 'Simpan Draft' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: () => router.navigate('/admin/preview')
      }, [createIcon('tv', 16), el('span', { text: 'Preview TV' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-toska',
        onClick: () => {
          const payload = prepareExportPayload(adminStore.draft, adminStore.published);
          downloadJsonFile(payload, 'content.json');
          showToast(`File content.json (v${payload.version}) berhasil diunduh.`, 'success');
        }
      }, [createIcon('download', 16), el('span', { text: 'Export content.json' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: () => router.navigate('/admin/backup')
      }, [createIcon('upload', 16), el('span', { text: 'Import content.json' })]),
      el('a', {
        href: isSafeMediaUrl(data.settings?.githubRepoUrl) ? data.settings.githubRepoUrl : 'https://github.com/',
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-outline'
      }, [createIcon('externalLink', 16), el('span', { text: 'Buka Repository GitHub' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: async () => {
          try {
            await ensureAdminData(true);
            showToast(`Data terpublikasi dimuat ulang (v${adminStore.published.version}).`, 'success');
            rerender();
          } catch (err) {
            showToast(`Gagal memuat ulang: ${err.message}`, 'error');
          }
        }
      }, [createIcon('refresh', 16), el('span', { text: 'Muat Ulang Data Terpublikasi' })])
    ])
  ]);

  // Panel Data Simulasi Demo
  const demoCard = demoCount > 0 ? el('div', { className: 'card p-5 mt-5 border-amber-300 bg-amber-50/60' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-3' }, [
      el('div', {}, [
        el('div', { className: 'text-sm font-extrabold text-amber-900', text: `Mode Data Simulasi Aktif (${demoCount} entri bertanda [DEMO])` }),
        el('p', {
          className: 'text-xs text-amber-800 mt-1',
          text: 'Sebelum digunakan resmi di layar kampus ITPLN, Anda dapat membersihkan seluruh konten demo sekaligus atau menyelaraskan tanggal agenda demo ke hari ini untuk pengujian.'
        })
      ]),
      el('div', { className: 'flex flex-wrap gap-2' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-outline btn-sm',
          text: 'Sinkronkan Tanggal Demo ke Hari Ini',
          onClick: () => {
            syncDemoAgendasToToday(adminStore.draft);
            commitDraft(true, 'Tanggal agenda demo telah disesuaikan relatif terhadap hari ini.');
            rerender();
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-danger btn-sm',
          text: 'Hapus Semua Data Demo',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Hapus Seluruh Data Demo?',
              message: `Sebanyak ${demoCount} item simulasi bertanda demo (agenda, media, berita, running text, dan event) akan dihapus dari draft lokal. Lanjutkan?`,
              confirmLabel: 'Ya, Bersihkan Data Demo',
              danger: true
            });
            if (!ok) return;
            purgeAllDemoData(adminStore.draft);
            commitDraft(true, 'Seluruh data simulasi demo telah dihapus dari draft.');
            rerender();
          }
        })
      ])
    ])
  ]) : null;

  return el('div', {}, [liveActiveBanner, statsGrid, quickActions, demoCard]);
}

/* ==========================================================================
   3B. SIARAN LANGSUNG (LIVE STREAMING / ZOOM -> YOUTUBE LIVE) VIEW
   ========================================================================== */
function buildLiveStreamView({ rerender, router }) {
  if (!adminStore.draft.settings.liveStream) {
    adminStore.draft.settings.liveStream = {
      enabled: false,
      title: '',
      subtitle: '',
      url: '',
      layout: 'fullscreen',
      targetScreens: [],
      enableAudio: false,
      showOverlayBar: true
    };
  }
  const live = adminStore.draft.settings.liveStream;
  const screens = adminStore.draft.screens || [];
  const isCurrentlyLive = Boolean(live.enabled && buildYouTubeLiveEmbedUrl(live.url));

  const urlIn = el('input', {
    type: 'text',
    className: 'form-input',
    value: live.url || '',
    placeholder: 'Tempel link YouTube Live, misal: https://www.youtube.com/live/xxxxxxxxxxx atau https://www.youtube.com/watch?v=...'
  });
  const titleIn = el('input', {
    type: 'text',
    className: 'form-input',
    value: live.title || '',
    placeholder: 'Misal: Townhall Meeting : Strategic Partnership'
  });
  const subIn = el('input', {
    type: 'text',
    className: 'form-input',
    value: live.subtitle || '',
    placeholder: 'Misal: Siaran Langsung Zoom / YouTube Official ITPLN (Opsional)'
  });
  const layoutSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'fullscreen', text: 'Layar Penuh + Header Panel (16:9 Besar + Header & Running Text)', selected: (live.layout || 'fullscreen') === 'fullscreen' }),
    el('option', { value: 'cinema', text: 'Layar Penuh Maksimal / Cinema (Video Live Paling Besar)', selected: live.layout === 'cinema' }),
    el('option', { value: 'split', text: 'Split 2 Kolom (Siaran Live + Panel Info Samping Tetap Tampil)', selected: live.layout === 'split' })
  ]);
  const overlayCb = el('input', { type: 'checkbox', checked: live.showOverlayBar !== false });
  const audioCb = el('input', { type: 'checkbox', checked: Boolean(live.enableAudio) });

  const selectedTargets = Array.isArray(live.targetScreens) ? live.targetScreens : [];
  const screenCbs = screens.map((sc) => {
    const cb = el('input', { type: 'checkbox', checked: selectedTargets.includes(sc.id) });
    return {
      id: sc.id,
      cb,
      node: el('label', { className: 'inline-flex items-center gap-1.5 text-xs bg-[#F3F6FA] border border-[#D9E2EC] px-2.5 py-1.5 rounded-lg cursor-pointer' }, [
        cb,
        el('span', { text: `${sc.name} (${sc.id})` })
      ])
    };
  });

  const urlCheckBadge = el('div', { className: 'text-xs font-semibold' });
  const previewContainer = el('div', { className: 'w-full aspect-video rounded-lg overflow-hidden bg-[#022C38] border border-[#D9E2EC] flex items-center justify-center' });

  const renderPreviewFrame = (forceLoad = false) => {
    const embedUrl = buildYouTubeLiveEmbedUrl(urlIn.value.trim(), { muted: true, enableJsApi: false, showControls: true });
    if (!urlIn.value.trim()) {
      urlCheckBadge.className = 'text-xs text-[#52607A]';
      urlCheckBadge.textContent = 'Tempel link YouTube Live (Publik maupun Tidak Publik / Unlisted dari Zoom).';
      previewContainer.textContent = '';
      previewContainer.appendChild(el('div', { className: 'text-center text-white/70 p-6 space-y-2' }, [
        el('div', { className: 'flex justify-center' }, createIcon('radio', 36)),
        el('div', { className: 'text-sm font-bold', text: 'Belum ada link YouTube Live' }),
        el('div', { className: 'text-xs text-white/55', text: 'Masukkan URL YouTube Live di atas untuk melihat preview siaran langsung.' })
      ]));
      return;
    }

    if (!embedUrl) {
      urlCheckBadge.className = 'text-xs font-bold text-red-600';
      urlCheckBadge.textContent = 'URL YouTube Live belum valid. Gunakan format https://youtube.com/live/..., https://youtube.com/watch?v=..., atau https://youtu.be/...';
      previewContainer.textContent = '';
      previewContainer.appendChild(el('div', { className: 'text-center text-red-300 text-xs font-semibold p-6', text: 'Format URL YouTube belum dikenali.' }));
      return;
    }

    urlCheckBadge.className = 'text-xs font-bold text-emerald-700';
    urlCheckBadge.textContent = '✓ Link YouTube Live valid dan siap ditayangkan di layar TV.';
    if (forceLoad || live.enabled) {
      previewContainer.textContent = '';
      previewContainer.appendChild(el('iframe', {
        src: embedUrl,
        title: 'Preview Siaran Langsung ITPLN',
        className: 'w-full h-full border-0',
        allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        referrerpolicy: 'strict-origin-when-cross-origin'
      }));
    } else {
      previewContainer.textContent = '';
      previewContainer.appendChild(el('div', { className: 'text-center text-white/85 p-6 space-y-3' }, [
        el('div', { className: 'text-sm font-bold', text: 'Stream Siap Diuji' }),
        el('button', {
          type: 'button',
          className: 'btn btn-toska btn-sm',
          onClick: () => renderPreviewFrame(true)
        }, [createIcon('play', 14), el('span', { text: 'Muat Preview Siaran Langsung' })])
      ]));
    }
  };

  urlIn.addEventListener('input', () => renderPreviewFrame(false));
  renderPreviewFrame(Boolean(live.url));

  const saveLiveState = (nextEnabled, successMsg) => {
    const cleanUrl = urlIn.value.trim();
    if (nextEnabled && !buildYouTubeLiveEmbedUrl(cleanUrl)) {
      showToast('Masukkan link YouTube Live yang valid sebelum mengaktifkan Mode Live.', 'error', 4500);
      return false;
    }
    if (cleanUrl && !isSafeMediaUrl(cleanUrl)) {
      showToast('Protokol URL tidak aman.', 'error');
      return false;
    }
    adminStore.draft.settings.liveStream = {
      enabled: Boolean(nextEnabled),
      title: titleIn.value.trim(),
      subtitle: subIn.value.trim(),
      url: cleanUrl,
      layout: layoutSel.value || 'fullscreen',
      targetScreens: screenCbs.filter((x) => x.cb.checked).map((x) => x.id),
      enableAudio: audioCb.checked,
      showOverlayBar: overlayCb.checked
    };
    commitDraft(true, successMsg);
    rerender();
    return true;
  };

  // Status Banner Utama
  const statusCard = el('div', {
    className: `card p-5 flex flex-wrap items-center justify-between gap-4 ${isCurrentlyLive ? 'border-red-300 bg-red-50/70' : 'border-[#D9E2EC]'}`
  }, [
    el('div', { className: 'flex items-center gap-3.5' }, [
      el('div', {
        className: `w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${isCurrentlyLive ? 'bg-red-600 text-white' : 'bg-[#E8F5F7] text-[#035B71]'}`
      }, createIcon('radio', 24)),
      el('div', {}, [
        el('div', { className: 'flex items-center gap-2 flex-wrap' }, [
          el('h2', { className: 'text-base font-extrabold text-[#172033]', text: 'Kontrol Siaran Langsung (Live Event)' }),
          isCurrentlyLive
            ? formatStatusChip('● SEDANG LIVE (ON AIR)', 'red')
            : formatStatusChip('STANDBY (Playlist Normal)', 'slate')
        ]),
        el('p', {
          className: 'text-xs text-[#52607A] mt-0.5',
          text: isCurrentlyLive
            ? 'Layar TV target sedang dikunci ke siaran langsung tanpa terpotong rotasi slide. Klik "Matikan Mode Live" bila acara selesai.'
            : 'Aktifkan saat ada Townhall Meeting, Wisuda, Kuliah Umum, atau Zoom Live on YouTube agar layar TV langsung mengunci ke siaran.'
        })
      ])
    ]),
    el('div', { className: 'flex flex-wrap gap-2' }, [
      isCurrentlyLive
        ? el('button', {
            type: 'button',
            className: 'btn btn-danger',
            onClick: () => saveLiveState(false, 'Mode Siaran Langsung dimatikan. Klik "Publikasikan ke GitHub" agar TV kembali ke playlist normal.')
          }, [createIcon('x', 16), el('span', { text: 'Matikan Mode Live' })])
        : el('button', {
            type: 'button',
            className: 'btn btn-danger',
            onClick: () => saveLiveState(true, 'Mode Siaran Langsung AKTIF di draft! Cek Preview TV lalu klik "Publikasikan ke GitHub" agar tayang di seluruh TV.')
          }, [createIcon('radio', 16), el('span', { text: 'Aktifkan Mode Live' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: () => {
          const checkedTargets = screenCbs.filter((x) => x.cb.checked).map((x) => x.id);
          const targetScreen = checkedTargets[0] || (live.targetScreens?.[0]) || adminStore.previewState.screenId || 'default';
          adminStore.previewState.screenId = targetScreen;
          router.navigate('/tv', { preview: '1', screen: targetScreen });
        }
      }, [createIcon('tv', 16), el('span', { text: 'Preview Live di TV' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => openGitHubPublishModal(rerender)
      }, [createIcon('upload', 16), el('span', { text: 'Publikasikan ke GitHub' })])
    ])
  ]);

  // Form Pengaturan Siaran Langsung
  const formCard = el('div', { className: 'card p-5 space-y-4' }, [
    el('div', { className: 'flex items-center justify-between border-b border-[#D9E2EC] pb-3' }, [
      el('h3', { className: 'text-sm font-extrabold text-[#035B71]', text: 'Konfigurasi Stream YouTube Live / Zoom' }),
      el('button', {
        type: 'button',
        className: 'btn btn-toska btn-sm',
        onClick: () => saveLiveState(live.enabled, 'Pengaturan Siaran Langsung disimpan ke draft.')
      }, [createIcon('checkCircle', 14), el('span', { text: 'Simpan Pengaturan Live' })])
    ]),
    el('div', { className: 'space-y-1.5' }, [
      el('label', { className: 'block text-xs font-bold text-[#035B71]', text: 'Link YouTube Live (Publik atau Tidak Publik / Unlisted) *' }),
      urlIn,
      urlCheckBadge
    ]),
    el('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-4' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul Acara Siaran Langsung' }), titleIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Subjudul / Keterangan (Opsional)' }), subIn])
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tata Letak Layar TV Saat Live' }),
      layoutSel
    ]),
    el('div', { className: 'space-y-1.5' }, [
      el('label', { className: 'block text-xs font-bold text-[#52607A]', text: 'Target Layar TV (kosongkan semua = tayang di SEMUA TV kampus)' }),
      el('div', { className: 'flex flex-wrap gap-2' }, screenCbs.map((x) => x.node))
    ]),
    el('div', { className: 'flex flex-wrap gap-6 pt-1' }, [
      el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [
        overlayCb,
        el('span', { text: 'Tampilkan strip judul acara di bagian bawah video' })
      ]),
      el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#035B71] cursor-pointer' }, [
        audioCb,
        el('span', { text: 'Nyalakan suara otomatis (untuk PC/TV Kiosk dengan speaker)' })
      ])
    ])
  ]);

  // Preview & Panduan Zoom -> YouTube Live
  const previewCard = el('div', { className: 'card p-5 space-y-3' }, [
    el('div', { className: 'flex items-center justify-between' }, [
      el('h3', { className: 'text-sm font-extrabold text-[#035B71]', text: 'Preview Langsung Stream' }),
      el('button', {
        type: 'button',
        className: 'btn btn-outline btn-sm',
        onClick: () => renderPreviewFrame(true)
      }, [createIcon('refresh', 14), el('span', { text: 'Muat Ulang Preview' })])
    ]),
    previewContainer,
    el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3.5 text-xs text-[#035B71] space-y-1.5' }, [
      el('div', { className: 'font-extrabold', text: 'Panduan Cepat: Menampilkan Zoom ke TV Informasi ITPLN' }),
      el('ol', { className: 'list-decimal list-inside space-y-1 text-[#172033]' }, [
        el('li', { text: 'Di Zoom (Host/Co-Host): klik More (...) → Live on YouTube → pilih channel @itplntv → set privasi "Tidak publik (Unlisted)" bila acara internal.' }),
        el('li', { text: 'Salin URL YouTube Live tersebut, tempel di kolom Link YouTube Live di atas, lalu klik "Aktifkan Mode Live" → "Publikasikan ke GitHub".' }),
        el('li', { text: 'Dalam ≤ 60 detik seluruh TV kampus target otomatis menampilkan siaran langsung Zoom! Untuk menyalakan suara di TV, klik tombol "Suara" atau tekan huruf M.' }),
        el('li', { text: 'Setelah acara selesai, klik "Matikan Mode Live" → "Publikasikan ke GitHub" agar TV otomatis kembali ke jadwal normal.' })
      ])
    ])
  ]);

  return el('div', { className: 'space-y-4' }, [
    statusCard,
    el('div', { className: 'grid grid-cols-1 xl:grid-cols-2 gap-4 items-start' }, [
      formCard,
      previewCard
    ])
  ]);
}

function syncDemoAgendasToToday(draft) {
  const today = getNowWIB().dateStr;
  const demoAgendas = (draft.agendas || []).filter((a) => a.isDemo);
  if (!demoAgendas.length) return;
  // Urutkan tanggal demo yang ada untuk menjaga offset relatif (0, +1, +7, +8)
  const uniqueDates = Array.from(new Set(demoAgendas.map((a) => a.date))).sort();
  const baseDate = uniqueDates[0];
  const dayDiff = (d1, d2) => Math.round((new Date(`${d2}T00:00:00Z`) - new Date(`${d1}T00:00:00Z`)) / 86400000);

  demoAgendas.forEach((a) => {
    const offset = Math.max(0, dayDiff(baseDate, a.date));
    a.date = addDaysToDateStr(today, offset);
  });
}

function purgeAllDemoData(draft) {
  draft.agendas = (draft.agendas || []).filter((x) => !x.isDemo);
  draft.media = (draft.media || []).filter((x) => !x.isDemo);
  draft.news = (draft.news || []).filter((x) => !x.isDemo);
  draft.announcements = (draft.announcements || []).filter((x) => !x.isDemo);
  draft.events = (draft.events || []).filter((x) => !x.isDemo);
}

/* ==========================================================================
   2. AGENDA PIMPINAN CRUD VIEW
   ========================================================================== */
function buildAgendaView({ rerender }) {
  const f = adminStore.filters.agenda;
  const nowWIB = getNowWIB();
  const agendaSettings = adminStore.draft.settings?.agenda || {};

  let list = [...(adminStore.draft.agendas || [])];
  if (f.q) {
    const q = f.q.toLowerCase();
    list = list.filter((a) =>
      (a.title || '').toLowerCase().includes(q) ||
      (a.location || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q)
    );
  }
  if (f.leader) {
    list = list.filter((a) => Array.isArray(a.leaders) && a.leaders.includes(f.leader));
  }
  if (f.pub === 'published') list = list.filter((a) => a.published);
  if (f.pub === 'draft') list = list.filter((a) => !a.published);

  list.sort((a, b) => {
    if (f.sort === 'date_desc') return `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`);
    if (f.sort === 'title_asc') return (a.title || '').localeCompare(b.title || '');
    return `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
  });

  const toolbar = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3' }, [
    el('div', { className: 'flex flex-wrap items-center gap-2.5 flex-1' }, [
      el('input', {
        type: 'search',
        className: 'form-input max-w-xs',
        placeholder: 'Cari kegiatan, lokasi, kategori...',
        value: f.q,
        onInput: (e) => { f.q = e.target.value; rerender(); }
      }),
      el('select', {
        className: 'form-select max-w-[180px]',
        onChange: (e) => { f.leader = e.target.value; rerender(); }
      }, [
        el('option', { value: '', text: 'Semua Pimpinan', selected: !f.leader }),
        ...LEADERS_LIST.map((l) => el('option', { value: l, text: l, selected: f.leader === l }))
      ]),
      el('select', {
        className: 'form-select max-w-[155px]',
        onChange: (e) => { f.pub = e.target.value; rerender(); }
      }, [
        el('option', { value: '', text: 'Semua Publikasi', selected: !f.pub }),
        el('option', { value: 'published', text: 'Dipublikasikan', selected: f.pub === 'published' }),
        el('option', { value: 'draft', text: 'Draft Internal', selected: f.pub === 'draft' })
      ]),
      el('select', {
        className: 'form-select max-w-[160px]',
        onChange: (e) => { f.sort = e.target.value; rerender(); }
      }, [
        el('option', { value: 'date_asc', text: 'Urut: Terdekat', selected: f.sort === 'date_asc' }),
        el('option', { value: 'date_desc', text: 'Urut: Terbaru', selected: f.sort === 'date_desc' }),
        el('option', { value: 'title_asc', text: 'Urut: Judul A-Z', selected: f.sort === 'title_asc' })
      ])
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openAgendaModal(null, rerender)
    }, [createIcon('plus', 16), el('span', { text: 'Tambah Agenda' })])
  ]);

  const statusColor = { ongoing: 'green', soon: 'amber', upcoming: 'blue', finished: 'slate', cancelled: 'red' };

  const tbody = el('tbody', {}, list.length === 0
    ? el('tr', {}, el('td', { colspan: '7', className: 'text-center py-8 text-[#52607A]', text: 'Tidak ada data agenda yang sesuai filter.' }))
    : list.map((item) => {
        const st = computeAgendaStatus(item, nowWIB, agendaSettings);
        return el('tr', { className: 'hover:bg-slate-50' }, [
          el('td', { className: 'whitespace-nowrap' }, [
            el('div', { className: 'font-bold text-[#035B71]', text: formatDateStrIndo(item.date) }),
            el('div', { className: 'text-xs text-[#52607A] tabular-nums', text: formatAgendaTime(item.startTime, item.endTime) })
          ]),
          el('td', { className: 'max-w-sm' }, [
            el('div', { className: 'font-bold text-[#172033]', text: item.title }),
            el('div', { className: 'text-xs text-[#52607A]', text: `${item.location || '-'} • ${item.category || 'Umum'}` })
          ]),
          el('td', {}, el('div', { className: 'flex flex-wrap gap-1' },
            (item.leaders || []).map((l) => formatStatusChip(l, l === 'Rektor' ? 'navy' : 'toska'))
          )),
          el('td', {}, formatStatusChip(st.label, statusColor[st.code] || 'slate')),
          el('td', {}, el('button', {
            type: 'button',
            className: 'cursor-pointer',
            title: 'Klik untuk ubah status publikasi',
            onClick: () => {
              item.published = !item.published;
              commitDraft(true, `Agenda "${item.title}" ${item.published ? 'dipublikasikan' : 'dijadikan draft internal'}.`);
              rerender();
            }
          }, formatStatusChip(item.published ? 'Publik' : 'Draft', item.published ? 'green' : 'slate'))),
          el('td', { className: 'text-xs uppercase font-bold text-[#52607A]', text: item.priority || 'normal' }),
          el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex items-center gap-1.5' }, [
            el('button', {
              type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit',
              onClick: () => openAgendaModal(item, rerender)
            }, createIcon('edit', 14)),
            el('button', {
              type: 'button', className: 'btn btn-outline btn-sm', title: 'Duplikasi',
              onClick: () => {
                const copy = { ...deepClone(item), id: generateId('agd'), title: `${item.title} (Salinan)`, isDemo: false };
                adminStore.draft.agendas.unshift(copy);
                commitDraft(true, 'Agenda berhasil diduplikasi.');
                rerender();
              }
            }, createIcon('copy', 14)),
            el('button', {
              type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Hapus Agenda?',
                  message: `Hapus agenda "${item.title}" dari draft?`,
                  confirmLabel: 'Hapus',
                  danger: true
                });
                if (!ok) return;
                adminStore.draft.agendas = adminStore.draft.agendas.filter((a) => a.id !== item.id);
                commitDraft(true, 'Agenda berhasil dihapus.');
                rerender();
              }
            }, createIcon('trash', 14))
          ]))
        ]);
      })
  );

  const tableCard = el('div', { className: 'card overflow-hidden' }, [
    el('div', { className: 'data-table-wrap' }, [
      el('table', { className: 'data-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Tanggal & Waktu WIB' }),
          el('th', { text: 'Kegiatan & Lokasi' }),
          el('th', { text: 'Pimpinan' }),
          el('th', { text: 'Status WIB' }),
          el('th', { text: 'Publikasi' }),
          el('th', { text: 'Prioritas' }),
          el('th', { text: 'Aksi' })
        ])),
        tbody
      ])
    ])
  ]);

  return el('div', {}, [toolbar, tableCard]);
}

function createDaySelectSyncedWithDate(dateInput, onUpdate = null) {
  const initialDayIdx = getDayIndexFromDateStr(dateInput.value) ?? getDayIndexFromDateStr(getNowWIB().dateStr);
  const daySelect = el('select', { className: 'form-select', 'aria-label': 'Pilih Hari' },
    DAYS_INDO.map((d) => el('option', { value: String(d.idx), text: d.name, selected: d.idx === initialDayIdx }))
  );

  const syncFromDate = () => {
    const idx = getDayIndexFromDateStr(dateInput.value);
    if (idx !== null) daySelect.value = String(idx);
    if (typeof onUpdate === 'function') onUpdate();
  };

  dateInput.addEventListener('change', syncFromDate);
  dateInput.addEventListener('input', syncFromDate);

  daySelect.addEventListener('change', () => {
    const base = isValidDateStr(dateInput.value) ? dateInput.value : getNowWIB().dateStr;
    dateInput.value = shiftDateStrToDayOfWeek(base, Number(daySelect.value));
    if (typeof onUpdate === 'function') onUpdate();
  });

  return daySelect;
}

function openAgendaModal(existing, rerender) {
  const isEdit = Boolean(existing);
  const todayStr = getNowWIB().dateStr;
  const formState = existing ? deepClone(existing) : {
    id: generateId('agd'),
    date: todayStr,
    startTime: '09:00',
    endTime: '11:00',
    title: '',
    location: '',
    leaders: ['Rektor'],
    category: 'Rapat Pimpinan',
    priority: 'normal',
    published: true,
    cancelled: false,
    notes: '',
    isDemo: false
  };

  const titleInput = el('input', { type: 'text', className: 'form-input', value: formState.title, placeholder: 'Nama kegiatan pimpinan' });
  const dateInput = el('input', { type: 'date', className: 'form-input', value: formState.date });
  const startInput = el('input', { type: 'time', className: 'form-input', value: formState.startTime });
  const endInput = el('input', { type: 'time', className: 'form-input', value: formState.endTime || '' });
  const agendaDatePreview = el('div', { className: 'text-xs font-semibold text-[#035B71] bg-[#E8F5F7] border border-[#B2E4E7] rounded-lg px-3 py-1.5' });
  const updateAgendaPreview = () => {
    const dText = formatDateStrIndoLong(dateInput.value);
    const tText = formatAgendaTime(startInput.value, endInput.value);
    agendaDatePreview.textContent = `Jadwal terpilih: ${dText} • ${tText}`;
  };
  const daySelect = createDaySelectSyncedWithDate(dateInput, updateAgendaPreview);
  startInput.addEventListener('change', updateAgendaPreview);
  startInput.addEventListener('input', updateAgendaPreview);
  endInput.addEventListener('change', updateAgendaPreview);
  endInput.addEventListener('input', updateAgendaPreview);
  updateAgendaPreview();
  const locInput = el('input', { type: 'text', className: 'form-input', value: formState.location, placeholder: 'Misal: Ruang Rapat Lantai 4' });
  const catInput = el('input', { type: 'text', className: 'form-input', value: formState.category, placeholder: 'Rapat Pimpinan, Akademik, Kerja Sama...' });
  const prioSelect = el('select', { className: 'form-select' }, [
    el('option', { value: 'normal', text: 'Normal', selected: formState.priority === 'normal' }),
    el('option', { value: 'high', text: 'Tinggi (High)', selected: formState.priority === 'high' }),
    el('option', { value: 'urgent', text: 'Prioritas Utama (Urgent)', selected: formState.priority === 'urgent' })
  ]);
  const notesInput = el('textarea', { className: 'form-textarea', rows: '2', placeholder: 'Keterangan publik (opsional, jangan isi informasi rahasia)' });
  notesInput.value = formState.notes || '';

  const pubCheck = el('input', { type: 'checkbox', checked: Boolean(formState.published) });
  const cancelCheck = el('input', { type: 'checkbox', checked: Boolean(formState.cancelled) });

  const leaderChecks = LEADERS_LIST.map((leader) => {
    const cb = el('input', { type: 'checkbox', value: leader, checked: formState.leaders.includes(leader) });
    return {
      leader,
      cb,
      node: el('label', { className: 'inline-flex items-center gap-1.5 text-sm bg-[#F3F6FA] border border-[#D9E2EC] px-2.5 py-1.5 rounded-lg cursor-pointer' }, [cb, el('span', { text: leader })])
    };
  });

  const errEl = el('div', { className: 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-semibold' });

  const body = el('div', { className: 'space-y-3.5' }, [
    errEl,
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Nama Kegiatan *' }),
      titleInput
    ]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Hari *' }), daySelect]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tanggal *' }), dateInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Jam Mulai (WIB) *' }), startInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Jam Selesai (WIB)' }), endInput])
    ]),
    agendaDatePreview,
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
      el('div', { className: 'sm:col-span-2' }, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Lokasi *' }), locInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Prioritas' }), prioSelect])
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kategori Kegiatan' }),
      catInput
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1.5', text: 'Pimpinan Terlibat *' }),
      el('div', { className: 'flex flex-wrap gap-2' }, leaderChecks.map((x) => x.node))
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Keterangan Publik' }),
      notesInput
    ]),
    el('div', { className: 'flex flex-wrap gap-5 pt-1' }, [
      el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#172033] cursor-pointer' }, [pubCheck, el('span', { text: 'Disetujui untuk publikasi TV' })]),
      el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-red-700 cursor-pointer' }, [cancelCheck, el('span', { text: 'Tandai sebagai Dibatalkan' })])
    ])
  ]);

  const close = openModal({
    title: isEdit ? 'Edit Agenda Pimpinan' : 'Tambah Agenda Pimpinan',
    bodyNode: body,
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: isEdit ? 'Simpan Perubahan' : 'Simpan Agenda',
        onClick: () => {
          const title = titleInput.value.trim();
          const date = dateInput.value.trim();
          const startTime = startInput.value.trim();
          const endTime = endInput.value.trim();
          const location = locInput.value.trim();
          const leaders = leaderChecks.filter((x) => x.cb.checked).map((x) => x.leader);

          const errs = [];
          if (!title) errs.push('Nama kegiatan wajib diisi.');
          if (!isValidDateStr(date)) errs.push('Tanggal tidak valid.');
          if (!isValidTimeStr(startTime)) errs.push('Jam mulai wajib valid (HH:MM).');
          if (endTime && !isValidTimeStr(endTime)) errs.push('Format jam selesai tidak valid.');
          if (endTime && isValidTimeStr(startTime) && isValidTimeStr(endTime) && timeStrToMinutes(endTime) <= timeStrToMinutes(startTime)) {
            errs.push('Jam selesai harus lebih besar dari jam mulai.');
          }
          if (!location) errs.push('Lokasi wajib diisi.');
          if (leaders.length === 0) errs.push('Pilih minimal satu pimpinan.');

          if (errs.length > 0) {
            errEl.textContent = errs.join(' ');
            errEl.classList.remove('hidden');
            return;
          }

          const updated = {
            ...formState,
            title,
            date,
            startTime,
            endTime,
            location,
            leaders,
            category: catInput.value.trim() || 'Umum',
            priority: prioSelect.value,
            notes: notesInput.value.trim(),
            published: pubCheck.checked,
            cancelled: cancelCheck.checked,
            isDemo: false
          };

          if (isEdit) {
            const idx = adminStore.draft.agendas.findIndex((a) => a.id === existing.id);
            if (idx >= 0) adminStore.draft.agendas[idx] = updated;
          } else {
            adminStore.draft.agendas.unshift(updated);
          }

          commitDraft(true, isEdit ? 'Agenda berhasil diperbarui.' : 'Agenda baru ditambahkan ke draft.');
          close();
          rerender();
        }
      })
    ]
  });
}

/* ==========================================================================
   3. MULTIMEDIA CRUD VIEW (+ PREVIEW FILE LOKAL & PANDUAN UPLOAD)
   ========================================================================== */
function buildMediaView({ rerender, registerObjectUrl }) {
  const f = adminStore.filters.media;
  const todayStr = getNowWIB().dateStr;

  let list = [...(adminStore.draft.media || [])];
  if (f.q) {
    const q = f.q.toLowerCase();
    list = list.filter((m) => (m.title || '').toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q));
  }
  if (f.type) list = list.filter((m) => m.type === f.type);
  if (f.active === 'active') list = list.filter((m) => m.active !== false);
  if (f.active === 'inactive') list = list.filter((m) => m.active === false);

  list.sort((a, b) => {
    if (f.sort === 'title_asc') return (a.title || '').localeCompare(b.title || '');
    if (f.sort === 'duration_desc') return Number(b.duration || 0) - Number(a.duration || 0);
    return Number(a.order ?? 999) - Number(b.order ?? 999);
  });

  const toolbar = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3' }, [
    el('div', { className: 'flex flex-wrap items-center gap-2.5 flex-1' }, [
      el('input', {
        type: 'search', className: 'form-input max-w-xs', placeholder: 'Cari judul atau kategori media...',
        value: f.q, onInput: (e) => { f.q = e.target.value; rerender(); }
      }),
      el('select', { className: 'form-select max-w-[165px]', onChange: (e) => { f.type = e.target.value; rerender(); } }, [
        el('option', { value: '', text: 'Semua Tipe', selected: !f.type }),
        el('option', { value: 'youtube', text: 'YouTube Embed', selected: f.type === 'youtube' }),
        el('option', { value: 'video', text: 'Video MP4', selected: f.type === 'video' }),
        el('option', { value: 'poster', text: 'Poster / Gambar', selected: f.type === 'poster' }),
        el('option', { value: 'achievement', text: 'Prestasi Mahasiswa', selected: f.type === 'achievement' }),
        el('option', { value: 'news', text: 'Slide Berita', selected: f.type === 'news' }),
        el('option', { value: 'countdown', text: 'Countdown Event', selected: f.type === 'countdown' })
      ]),
      el('select', { className: 'form-select max-w-[140px]', onChange: (e) => { f.active = e.target.value; rerender(); } }, [
        el('option', { value: '', text: 'Semua Status', selected: !f.active }),
        el('option', { value: 'active', text: 'Aktif', selected: f.active === 'active' }),
        el('option', { value: 'inactive', text: 'Nonaktif', selected: f.active === 'inactive' })
      ]),
      el('select', { className: 'form-select max-w-[155px]', onChange: (e) => { f.sort = e.target.value; rerender(); } }, [
        el('option', { value: 'order_asc', text: 'Urut: Playlist', selected: f.sort === 'order_asc' }),
        el('option', { value: 'title_asc', text: 'Urut: Judul A-Z', selected: f.sort === 'title_asc' }),
        el('option', { value: 'duration_desc', text: 'Urut: Durasi', selected: f.sort === 'duration_desc' })
      ])
    ]),
    el('button', {
      type: 'button', className: 'btn btn-primary',
      onClick: () => openMediaModal(null, rerender, registerObjectUrl)
    }, [createIcon('plus', 16), el('span', { text: 'Tambah Multimedia' })])
  ]);

  const tbody = el('tbody', {}, list.length === 0
    ? el('tr', {}, el('td', { colspan: '7', className: 'text-center py-8 text-[#52607A]', text: 'Belum ada item multimedia sesuai filter.' }))
    : list.map((item) => {
        const expired = isExpiredDate(todayStr, item.endDate);
        return el('tr', { className: 'hover:bg-slate-50' }, [
          el('td', { className: 'font-extrabold text-[#035B71] tabular-nums', text: `#${item.order ?? '-'}` }),
          el('td', { className: 'max-w-sm' }, [
            el('div', { className: 'font-bold text-[#172033]', text: item.title }),
            el('div', { className: 'text-xs text-[#52607A] truncate max-w-xs', text: item.url || item.subtitle || '-' })
          ]),
          el('td', {}, formatStatusChip((item.type || 'poster').toUpperCase(), item.type === 'youtube' ? 'red' : item.type === 'video' ? 'navy' : 'toska')),
          el('td', { className: 'tabular-nums font-semibold whitespace-nowrap' }, [
            el('div', {
              text: ((item.type === 'video' && item.playUntilEnd !== false) || (item.type === 'youtube' && item.playUntilEnd))
                ? 'Sampai Selesai'
                : formatDurationReadable(item.duration || 15)
            }),
            ((item.type === 'video' && item.playUntilEnd !== false) || (item.type === 'youtube' && item.playUntilEnd))
              ? el('div', { className: 'text-[11px] text-[#52607A] font-normal', text: `Batas aman: ${formatDurationReadable(item.duration || 180)}` })
              : null
          ]),
          el('td', { className: 'text-xs whitespace-nowrap' }, [
            el('div', { text: `${item.startDate || '-'} s/d ${item.endDate || '-'}` }),
            expired ? formatStatusChip('Kedaluwarsa', 'red') : null
          ]),
          el('td', {}, el('button', {
            type: 'button',
            onClick: () => {
              const target = adminStore.draft.media.find((m) => m.id === item.id);
              if (!target) return;
              target.active = !isItemActive(target);
              commitDraft(true, `Media "${target.title}" ${target.active ? 'diaktifkan' : 'dinonaktifkan'}.`);
              rerender();
            }
          }, formatStatusChip(isItemActive(item) ? 'Aktif' : 'Nonaktif', isItemActive(item) ? 'green' : 'slate'))),
          el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex items-center gap-1.5' }, [
            el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Preview', onClick: () => openMediaPreviewModal(item) }, createIcon('eye', 14)),
            el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit', onClick: () => openMediaModal(item, rerender, registerObjectUrl) }, createIcon('edit', 14)),
            el('button', {
              type: 'button', className: 'btn btn-outline btn-sm', title: 'Duplikasi',
              onClick: () => {
                const copy = { ...deepClone(item), id: generateId('med'), title: `${item.title} (Salinan)`, order: (adminStore.draft.media.length + 1), isDemo: false };
                adminStore.draft.media.push(copy);
                commitDraft(true, 'Item multimedia berhasil diduplikasi.');
                rerender();
              }
            }, createIcon('copy', 14)),
            el('button', {
              type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Hapus Multimedia?',
                  message: `Hapus "${item.title}" dari playlist?`,
                  confirmLabel: 'Hapus',
                  danger: true
                });
                if (!ok) return;
                adminStore.draft.media = adminStore.draft.media.filter((m) => m.id !== item.id);
                commitDraft(true, 'Item multimedia dihapus.');
                rerender();
              }
            }, createIcon('trash', 14))
          ]))
        ]);
      })
  );

  return el('div', {}, [
    toolbar,
    el('div', { className: 'card overflow-hidden' }, el('div', { className: 'data-table-wrap' },
      el('table', { className: 'data-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Urutan' }),
          el('th', { text: 'Judul & Sumber Media' }),
          el('th', { text: 'Tipe' }),
          el('th', { text: 'Durasi' }),
          el('th', { text: 'Periode Tayang' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Aksi' })
        ])),
        tbody
      ])
    ))
  ]);
}

function openMediaPreviewModal(item) {
  let previewNode;
  if (item.type === 'youtube') {
    const embedUrl = buildYouTubeEmbedUrl(item.url);
    previewNode = embedUrl
      ? el('iframe', { src: embedUrl, className: 'w-full aspect-video rounded-lg bg-black', allow: 'autoplay; encrypted-media' })
      : el('p', { className: 'text-sm text-red-600', text: 'URL YouTube tidak valid.' });
  } else if (item.type === 'video') {
    previewNode = el('video', { src: item.url, controls: true, muted: true, className: 'w-full aspect-video rounded-lg bg-black' });
  } else if (item.type === 'poster' || item.type === 'image' || item.type === 'achievement') {
    previewNode = el('div', { className: 'bg-[#022C38] rounded-lg p-3 flex justify-center' },
      el('img', { src: item.url || './assets/images/default-poster.svg', alt: item.title, className: 'max-h-[420px] object-contain rounded' })
    );
  } else {
    previewNode = el('div', { className: 'rounded-lg bg-[#F3F6FA] p-5 text-sm text-[#172033]' }, [
      el('div', { className: 'font-bold text-[#035B71] mb-1', text: `Tipe Slide Dinamis: ${item.type}` }),
      el('p', { text: 'Konten slide ini diambil secara otomatis dari daftar Berita atau Countdown Event aktif saat tampil di TV.' })
    ]);
  }

  const close = openModal({
    title: `Preview: ${item.title}`,
    bodyNode: el('div', { className: 'space-y-3' }, [
      previewNode,
      el('div', { className: 'text-xs text-[#52607A]', text: `Kategori: ${item.category || '-'} • Durasi: ${item.duration || 15} detik • Orientasi: ${item.orientation || 'auto'}` })
    ]),
    footerNodes: [el('button', { type: 'button', className: 'btn btn-primary', text: 'Tutup', onClick: () => close() })]
  });
}

function openMediaModal(existing, rerender, registerObjectUrl) {
  const isEdit = Boolean(existing);
  const todayStr = getNowWIB().dateStr;
  const formState = existing ? deepClone(existing) : {
    id: generateId('med'),
    title: '',
    subtitle: '',
    description: '',
    type: 'poster',
    category: 'Poster Kegiatan',
    url: './assets/posters/',
    eventId: (adminStore.draft.events?.[0]?.id) || '',
    duration: 15,
    playUntilEnd: false,
    order: (adminStore.draft.media?.length || 0) + 1,
    startDate: todayStr,
    endDate: addDaysToDateStr(todayStr, 60),
    orientation: 'auto',
    active: true,
    isDemo: false
  };

  const titleInput = el('input', { type: 'text', className: 'form-input', value: formState.title, placeholder: 'Judul konten multimedia' });
  const subInput = el('input', { type: 'text', className: 'form-input', value: formState.subtitle || '', placeholder: 'Subjudul singkat (opsional)' });
  const descInput = el('textarea', { className: 'form-textarea', rows: '2', placeholder: 'Deskripsi (khusus slide Prestasi Mahasiswa)' });
  descInput.value = formState.description || '';

  const typeSelect = el('select', { className: 'form-select' }, [
    el('option', { value: 'poster', text: 'Poster / Gambar (JPG, PNG, WEBP, SVG)', selected: formState.type === 'poster' || formState.type === 'image' }),
    el('option', { value: 'youtube', text: 'YouTube Embed', selected: formState.type === 'youtube' }),
    el('option', { value: 'video', text: 'Video MP4 (Lokal / URL)', selected: formState.type === 'video' }),
    el('option', { value: 'achievement', text: 'Prestasi Mahasiswa', selected: formState.type === 'achievement' }),
    el('option', { value: 'news', text: 'Slide Berita Kampus Otomatis', selected: formState.type === 'news' }),
    el('option', { value: 'countdown', text: 'Slide Countdown Event', selected: formState.type === 'countdown' })
  ]);

  const catInput = el('input', { type: 'text', className: 'form-input', value: formState.category || '', placeholder: 'Poster Kegiatan, Video Profil, Prestasi...' });
  const urlInput = el('input', { type: 'text', className: 'form-input', value: formState.url || '', placeholder: './assets/posters/nama-file.jpg atau https://youtube.com/watch?v=...' });
  const durInput = el('input', { type: 'number', min: '5', max: '3600', className: 'form-input', value: String(formState.duration || 15) });
  const durHelper = el('div', { className: 'text-[11px] text-[#035B71] font-semibold mt-1', text: `= ${formatDurationReadable(formState.duration || 15)}` });
  durInput.addEventListener('input', () => {
    durHelper.textContent = `= ${formatDurationReadable(durInput.value)}`;
  });

  const initialPlayUntilEnd = formState.type === 'video'
    ? formState.playUntilEnd !== false
    : Boolean(formState.playUntilEnd);
  const playUntilEndCheck = el('input', { type: 'checkbox', checked: initialPlayUntilEnd });
  const playUntilEndBox = el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3 space-y-1' }, [
    el('label', { className: 'inline-flex items-center gap-2 text-xs font-bold text-[#035B71] cursor-pointer' }, [
      playUntilEndCheck,
      el('span', { text: 'Putar hingga video selesai (otomatis lanjut setelah video habis)' })
    ]),
    el('p', {
      className: 'text-[11px] text-[#4C6773]',
      text: 'Aktifkan agar Video MP4 / YouTube diputar sampai habis tanpa terpotong. Nonaktifkan bila ingin membatasi tayang tepat sesuai angka Durasi (detik) di atas.'
    })
  ]);
  const syncVideoOptionBox = () => {
    const isVidType = typeSelect.value === 'video' || typeSelect.value === 'youtube';
    playUntilEndBox.classList.toggle('hidden', !isVidType);
  };
  typeSelect.addEventListener('change', syncVideoOptionBox);
  syncVideoOptionBox();

  const orderInput = el('input', { type: 'number', min: '1', max: '999', className: 'form-input', value: String(formState.order || 1) });
  const startInput = el('input', { type: 'date', className: 'form-input', value: formState.startDate || todayStr });
  const endInput = el('input', { type: 'date', className: 'form-input', value: formState.endDate || '' });
  const orientSelect = el('select', { className: 'form-select' }, [
    el('option', { value: 'auto', text: 'Otomatis (deteksi rasio)', selected: !formState.orientation || formState.orientation === 'auto' }),
    el('option', { value: 'landscape', text: 'Landscape (16:9)', selected: formState.orientation === 'landscape' }),
    el('option', { value: 'portrait', text: 'Portrait (Utuh tanpa terpotong)', selected: formState.orientation === 'portrait' })
  ]);
  const eventSelect = el('select', { className: 'form-select' }, [
    ...(adminStore.draft.events || []).map((ev) => el('option', { value: ev.id, text: ev.title, selected: formState.eventId === ev.id }))
  ]);
  const activeCheck = el('input', { type: 'checkbox', checked: formState.active !== false });

  // Preview file lokal & panduan path upload ke folder assets GitHub
  const localPreviewBox = el('div', { className: 'hidden rounded-lg border border-[#00B6B9] bg-[#F3F6FA] p-3 space-y-2' });
  const localFileInput = el('input', {
    type: 'file',
    accept: 'image/jpeg,image/png,image/webp,image/svg+xml,video/mp4',
    className: 'block w-full text-xs text-[#52607A] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#035B71] file:text-white hover:file:bg-[#04718C]',
    onChange: (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const objUrl = registerObjectUrl(URL.createObjectURL(file));
      const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
      const isVid = file.type.startsWith('video/');
      const suggestedPath = isVid ? `./assets/videos/${cleanName}` : `./assets/posters/${cleanName}`;
      urlInput.value = suggestedPath;
      if (isVid) typeSelect.value = 'video';
      else if (typeSelect.value === 'youtube' || typeSelect.value === 'video') typeSelect.value = 'poster';

      localPreviewBox.textContent = '';
      localPreviewBox.classList.remove('hidden');
      localPreviewBox.appendChild(el('div', { className: 'text-xs font-bold text-[#035B71]', text: `Preview Lokal: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)` }));
      localPreviewBox.appendChild(
        isVid
          ? el('video', { src: objUrl, controls: true, muted: true, className: 'max-h-44 rounded bg-black mx-auto' })
          : el('img', { src: objUrl, alt: 'Preview Lokal', className: 'max-h-44 rounded object-contain mx-auto' })
      );
      localPreviewBox.appendChild(el('p', {
        className: 'text-xs text-[#52607A]',
        text: `File TIDAK disimpan ke LocalStorage agar browser tetap ringan. Path otomatis diisi "${suggestedPath}". Anda dapat mengunggah langsung ke GitHub di bawah ini atau upload manual ke folder "${isVid ? 'assets/videos/' : 'assets/posters/'}".`
      }));

      const uploadStatus = el('div', { className: 'hidden text-xs font-semibold rounded-lg px-3 py-2' });
      const ghUploadBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: async () => {
          const parsedRepo = parseGitHubRepoUrl(adminStore.draft.settings?.githubRepoUrl);
          const token = getGitHubToken();
          if (!parsedRepo) {
            showToast('URL Repository GitHub pada Pengaturan belum valid.', 'error');
            return;
          }
          if (!token) {
            showToast('Hubungkan Fine-Grained Token GitHub terlebih dahulu lewat menu "Import/Export & Publikasi" atau tombol "Publikasikan ke GitHub".', 'warning', 5000);
            return;
          }
          ghUploadBtn.disabled = true;
          ghUploadBtn.textContent = 'Mengunggah ke GitHub...';
          uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-sky-50 border border-sky-200 text-sky-900';
          uploadStatus.textContent = `Mengunggah ${file.name} ke ${parsedRepo.owner}/${parsedRepo.repo}...`;
          try {
            const res = await uploadAssetToGitHub({
              owner: parsedRepo.owner,
              repo: parsedRepo.repo,
              branch: getGitHubBranch(),
              token,
              file,
              folder: isVid ? 'assets/videos' : 'assets/posters'
            });
            urlInput.value = res.relativePath;
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900';
            uploadStatus.textContent = `Berhasil diunggah ke GitHub (${res.repoPath})! Klik "Simpan" lalu "Publikasikan ke GitHub" agar tayang di TV.`;
            showToast(`File ${file.name} berhasil diunggah ke GitHub!`, 'success', 4500);
          } catch (err) {
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-red-50 border border-red-200 text-red-800';
            uploadStatus.textContent = `Gagal upload ke GitHub: ${err.message}`;
            showToast(`Gagal upload media: ${err.message}`, 'error', 5000);
          } finally {
            ghUploadBtn.disabled = false;
            ghUploadBtn.textContent = `Upload Langsung ke GitHub (${isVid ? 'assets/videos/' : 'assets/posters/'})`;
          }
        }
      }, [createIcon('upload', 14), el('span', { text: `Upload Langsung ke GitHub (${isVid ? 'assets/videos/' : 'assets/posters/'})` })]);

      localPreviewBox.appendChild(el('div', { className: 'flex flex-wrap items-center gap-2 pt-1' }, [
        ghUploadBtn,
        el('span', {
          className: 'text-[11px] text-[#52607A]',
          text: hasGitHubToken() ? 'Token GitHub aktif di sesi ini.' : 'Memerlukan Token GitHub pada sesi ini (maks. 25 MB).'
        })
      ]));
      localPreviewBox.appendChild(uploadStatus);
    }
  });

  const errEl = el('div', { className: 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-semibold' });

  const body = el('div', { className: 'space-y-3' }, [
    errEl,
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul Media *' }), titleInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tipe Konten *' }), typeSelect])
    ]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kategori' }), catInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Orientasi Poster' }), orientSelect])
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Path File Relatif atau URL Media / YouTube' }),
      urlInput
    ]),
    el('div', { className: 'rounded-lg border border-dashed border-[#CBD5E1] p-3 bg-slate-50 space-y-2' }, [
      el('label', { className: 'block text-xs font-bold text-[#035B71]', text: 'Preview File Lokal & Isi Path Otomatis (Opsional)' }),
      localFileInput,
      localPreviewBox
    ]),
    el('div', { className: 'grid grid-cols-2 sm:grid-cols-4 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Durasi (5-3600 dtk) *' }), durInput, durHelper]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Urutan Playlist' }), orderInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Mulai Tayang' }), startInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Berakhir Tayang' }), endInput])
    ]),
    playUntilEndBox,
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Subjudul' }), subInput]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Event (jika tipe Countdown)' }), eventSelect])
    ]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Deskripsi (khusus Prestasi Mahasiswa)' }),
      descInput
    ]),
    el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [activeCheck, el('span', { text: 'Aktif di playlist TV' })])
  ]);

  const close = openModal({
    title: isEdit ? 'Edit Multimedia' : 'Tambah Multimedia',
    bodyNode: body,
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: isEdit ? 'Simpan Perubahan' : 'Tambahkan',
        onClick: () => {
          const title = titleInput.value.trim();
          const type = typeSelect.value;
          const url = urlInput.value.trim();
          const duration = Number(durInput.value);
          const order = Number(orderInput.value) || 1;
          const errs = [];

          if (!title) errs.push('Judul wajib diisi.');
          if (!Number.isFinite(duration) || duration < 5) errs.push('Durasi minimal 5 detik.');
          if (type === 'youtube') {
            if (!extractYouTubeId(url)) errs.push('URL atau ID YouTube tidak valid.');
          } else if (['poster', 'image', 'video', 'achievement'].includes(type)) {
            if (!isSafeMediaUrl(url)) errs.push('URL/path media wajib valid dan aman (https://, http://, atau ./assets/...).');
          }

          if (errs.length > 0) {
            errEl.textContent = errs.join(' ');
            errEl.classList.remove('hidden');
            return;
          }

          const updated = {
            ...formState,
            title,
            subtitle: subInput.value.trim(),
            description: descInput.value.trim(),
            type,
            category: catInput.value.trim() || 'Multimedia',
            url,
            eventId: eventSelect.value || '',
            duration,
            playUntilEnd: (type === 'video' || type === 'youtube') ? playUntilEndCheck.checked : false,
            order,
            startDate: startInput.value.trim(),
            endDate: endInput.value.trim(),
            orientation: orientSelect.value,
            active: activeCheck.checked,
            isDemo: false
          };

          if (isEdit) {
            const idx = adminStore.draft.media.findIndex((m) => m.id === existing.id);
            if (idx >= 0) adminStore.draft.media[idx] = updated;
          } else {
            adminStore.draft.media.push(updated);
          }

          commitDraft(true, isEdit ? 'Multimedia diperbarui.' : 'Multimedia ditambahkan ke draft.');
          close();
          rerender();
        }
      })
    ]
  });
}

/* ==========================================================================
   4. BERITA WEBSITE & POSTINGAN INSTAGRAM (@ITPLN) VIEW
   ========================================================================== */
function buildNewsView({ rerender, registerObjectUrl }) {
  if (!Array.isArray(adminStore.draft.instagramPosts)) {
    adminStore.draft.instagramPosts = [];
  }
  const activeTab = adminStore.newsTab || 'news';
  const igCount = adminStore.draft.instagramPosts.length;
  const newsCount = (adminStore.draft.news || []).length;

  const tabSwitcher = el('div', { className: 'card p-2 mb-4 flex flex-wrap gap-2' }, [
    el('button', {
      type: 'button',
      className: `btn btn-sm ${activeTab === 'news' ? 'btn-primary' : 'btn-outline'}`,
      onClick: () => { adminStore.newsTab = 'news'; rerender(); }
    }, [createIcon('newspaper', 15), el('span', { text: `Berita Website itpln.ac.id (${newsCount} manual)` })]),
    el('button', {
      type: 'button',
      className: `btn btn-sm ${activeTab === 'instagram' ? 'btn-primary' : 'btn-outline'}`,
      onClick: () => { adminStore.newsTab = 'instagram'; rerender(); }
    }, [createIcon('instagram', 15), el('span', { text: `Postingan Instagram @itpln (${igCount})` })])
  ]);

  if (activeTab === 'instagram') {
    return el('div', {}, [
      tabSwitcher,
      buildInstagramTabView({ rerender, registerObjectUrl })
    ]);
  }

  const f = adminStore.filters.news;
  const newsCfg = adminStore.draft.settings?.news || {};

  const wpStatusPanel = el('div', { className: 'card p-4 mb-4 space-y-3' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-3' }, [
      el('div', {}, [
        el('div', { className: 'text-sm font-extrabold text-[#035B71]', text: 'Integrasi WordPress REST API (itpln.ac.id)' }),
        el('div', { className: 'text-xs text-[#52607A]', text: `Endpoint: ${newsCfg.wpApiEndpoint || 'https://itpln.ac.id/wp-json/wp/v2/posts'} • Status: ${newsCfg.enableWpApi ? 'Aktif' : 'Nonaktif (Fallback Manual)'}` })
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-toska btn-sm',
        onClick: async () => {
          showToast('Menguji koneksi WordPress REST API itpln.ac.id...', 'info');
          try {
            const items = await fetchWordPressNews({
              endpoint: newsCfg.wpApiEndpoint,
              limit: newsCfg.limit || 6
            });
            adminStore.wpTestResult = { ok: true, count: items.length, sample: items.slice(0, 3), testedAt: new Date().toISOString() };
            showToast(`Berhasil! Ditemukan ${items.length} berita terbaru dari itpln.ac.id.`, 'success');
          } catch (err) {
            adminStore.wpTestResult = { ok: false, error: err.message, testedAt: new Date().toISOString() };
            showToast(`WP API tidak dapat diakses (${err.message}). TV otomatis memakai berita manual.`, 'warning', 4500);
          }
          rerender();
        }
      }, [createIcon('refresh', 14), el('span', { text: 'Uji Koneksi WP API' })])
    ]),
    adminStore.wpTestResult
      ? el('div', {
          className: `rounded-lg p-3 text-xs ${adminStore.wpTestResult.ok ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'}`
        }, adminStore.wpTestResult.ok
          ? [
              el('div', { className: 'font-bold mb-1', text: `Koneksi Sukses (${adminStore.wpTestResult.count} artikel) • Diuji ${formatDateTimeWIB(adminStore.wpTestResult.testedAt)}` }),
              ...adminStore.wpTestResult.sample.map((s) => el('div', { text: `• [${s.date}] ${s.title}` }))
            ]
          : [
              el('div', { className: 'font-bold', text: `Fallback Aktif: ${adminStore.wpTestResult.error}` }),
              el('div', { text: 'TV akan menampilkan berita manual dari daftar di bawah secara otomatis.' })
            ]
        )
      : null
  ]);

  let list = [...(adminStore.draft.news || [])];
  if (f.q) {
    const q = f.q.toLowerCase();
    list = list.filter((n) => (n.title || '').toLowerCase().includes(q) || (n.summary || '').toLowerCase().includes(q));
  }
  if (f.active === 'active') list = list.filter((n) => n.active !== false);
  if (f.active === 'inactive') list = list.filter((n) => n.active === false);
  list.sort((a, b) => f.sort === 'title_asc' ? (a.title || '').localeCompare(b.title || '') : (b.date || '').localeCompare(a.date || ''));

  const toolbar = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3' }, [
    el('div', { className: 'flex flex-wrap items-center gap-2.5 flex-1' }, [
      el('input', {
        type: 'search', className: 'form-input max-w-xs', placeholder: 'Cari berita manual...',
        value: f.q, onInput: (e) => { f.q = e.target.value; rerender(); }
      }),
      el('select', { className: 'form-select max-w-[140px]', onChange: (e) => { f.active = e.target.value; rerender(); } }, [
        el('option', { value: '', text: 'Semua Status', selected: !f.active }),
        el('option', { value: 'active', text: 'Aktif', selected: f.active === 'active' }),
        el('option', { value: 'inactive', text: 'Nonaktif', selected: f.active === 'inactive' })
      ]),
      el('select', { className: 'form-select max-w-[155px]', onChange: (e) => { f.sort = e.target.value; rerender(); } }, [
        el('option', { value: 'date_desc', text: 'Urut: Terbaru', selected: f.sort === 'date_desc' }),
        el('option', { value: 'title_asc', text: 'Urut: Judul A-Z', selected: f.sort === 'title_asc' })
      ])
    ]),
    el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openNewsModal(null, rerender) }, [
      createIcon('plus', 16), el('span', { text: 'Tambah Berita Manual' })
    ])
  ]);

  const tbody = el('tbody', {}, list.length === 0
    ? el('tr', {}, el('td', { colspan: '5', className: 'text-center py-8 text-[#52607A]', text: 'Belum ada berita manual.' }))
    : list.map((item) => el('tr', { className: 'hover:bg-slate-50' }, [
        el('td', { className: 'whitespace-nowrap text-xs font-bold text-[#035B71]', text: formatDateStrIndo(item.date) }),
        el('td', { className: 'max-w-md' }, [
          el('div', { className: 'font-bold text-[#172033]', text: item.title }),
          el('div', { className: 'text-xs text-[#52607A] line-clamp-2', text: item.summary })
        ]),
        el('td', {}, formatStatusChip(item.category || 'Berita', 'toska')),
        el('td', {}, el('button', {
          type: 'button',
          onClick: () => {
            const target = adminStore.draft.news.find((n) => n.id === item.id);
            if (!target) return;
            target.active = !isItemActive(target);
            commitDraft(true, `Status berita "${target.title}" diubah menjadi ${target.active ? 'Aktif' : 'Nonaktif'}.`);
            rerender();
          }
        }, formatStatusChip(isItemActive(item) ? 'Aktif' : 'Nonaktif', isItemActive(item) ? 'green' : 'slate'))),
        el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex items-center gap-1.5' }, [
          el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit', onClick: () => openNewsModal(item, rerender) }, createIcon('edit', 14)),
          el('button', {
            type: 'button', className: 'btn btn-outline btn-sm', title: 'Duplikasi',
            onClick: () => {
              adminStore.draft.news.unshift({ ...deepClone(item), id: generateId('nws'), title: `${item.title} (Salinan)`, isDemo: false });
              commitDraft(true, 'Berita diduplikasi.');
              rerender();
            }
          }, createIcon('copy', 14)),
          el('button', {
            type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Hapus Berita?', message: `Hapus berita "${item.title}"?`, confirmLabel: 'Hapus', danger: true });
              if (!ok) return;
              adminStore.draft.news = adminStore.draft.news.filter((n) => n.id !== item.id);
              commitDraft(true, 'Berita dihapus.');
              rerender();
            }
          }, createIcon('trash', 14))
        ]))
      ]))
  );

  return el('div', {}, [
    tabSwitcher,
    wpStatusPanel,
    toolbar,
    el('div', { className: 'card overflow-hidden' }, el('div', { className: 'data-table-wrap' },
      el('table', { className: 'data-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Tanggal' }),
          el('th', { text: 'Judul & Ringkasan' }),
          el('th', { text: 'Kategori' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Aksi' })
        ])),
        tbody
      ])
    ))
  ]);
}

function buildInstagramTabView({ rerender, registerObjectUrl }) {
  const f = adminStore.filters.instagram;
  let list = [...(adminStore.draft.instagramPosts || [])];
  if (f.q) {
    const q = f.q.toLowerCase();
    list = list.filter((p) => (p.title || '').toLowerCase().includes(q) || (p.caption || '').toLowerCase().includes(q) || (p.handle || '').toLowerCase().includes(q));
  }
  if (f.active === 'active') list = list.filter((p) => isItemActive(p));
  if (f.active === 'inactive') list = list.filter((p) => !isItemActive(p));
  list.sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999) || String(b.date || '').localeCompare(String(a.date || '')));

  const infoBox = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3 bg-[#FDF2F8]/50 border-[#FBCFE8]' }, [
    el('div', { className: 'space-y-0.5 max-w-3xl' }, [
      el('div', { className: 'text-sm font-extrabold text-[#9D174D] flex items-center gap-1.5' }, [
        createIcon('instagram', 16),
        el('span', { text: 'Postingan Instagram Resmi (@itpln) untuk Layar TV' })
      ]),
      el('p', {
        className: 'text-xs text-[#52607A]',
        text: 'Agar 100% tampil otomatis di TV (tanpa diblokir Meta X-Frame-Options & tanpa perlu klik play): gunakan Mode Reels (upload file MP4 atau link YouTube Shorts — autoplay tanpa suara) atau Mode Feed Foto / Carousel. Mode Embed Link Instagram sering ditolak oleh browser karena kebijakan keamanan Instagram.'
      })
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onClick: () => openInstagramModal(null, rerender, registerObjectUrl)
    }, [createIcon('plus', 15), el('span', { text: 'Tambah Postingan IG' })])
  ]);

  const toolbar = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3' }, [
    el('div', { className: 'flex flex-wrap items-center gap-2.5 flex-1' }, [
      el('input', {
        type: 'search', className: 'form-input max-w-xs', placeholder: 'Cari judul atau caption Instagram...',
        value: f.q, onInput: (e) => { f.q = e.target.value; rerender(); }
      }),
      el('select', { className: 'form-select max-w-[140px]', onChange: (e) => { f.active = e.target.value; rerender(); } }, [
        el('option', { value: '', text: 'Semua Status', selected: !f.active }),
        el('option', { value: 'active', text: 'Aktif', selected: f.active === 'active' }),
        el('option', { value: 'inactive', text: 'Nonaktif', selected: f.active === 'inactive' })
      ])
    ])
  ]);

  const tbody = el('tbody', {}, list.length === 0
    ? el('tr', {}, el('td', { colspan: '6', className: 'text-center py-8 text-[#52607A]', text: 'Belum ada postingan Instagram khusus. Klik "Tambah Postingan IG" di atas untuk menambahkan konten @itpln.' }))
    : list.map((item) => el('tr', { className: 'hover:bg-slate-50' }, [
        el('td', { className: 'font-extrabold text-[#035B71] tabular-nums', text: `#${item.order ?? '-'}` }),
        el('td', { className: 'max-w-md' }, [
          el('div', { className: 'font-bold text-[#172033]', text: item.title || '(Tanpa judul)' }),
          el('div', { className: 'text-xs text-[#52607A] line-clamp-2', text: item.caption || item.postUrl || '-' })
        ]),
        el('td', {}, formatStatusChip(
          item.displayMode === 'reel'
            ? 'Reels Video'
            : (item.displayMode === 'embed' ? 'Embed Link IG' : 'Feed Foto'),
          item.displayMode === 'reel' ? 'navy' : (item.displayMode === 'embed' ? 'amber' : 'toska')
        )),
        el('td', { className: 'text-xs whitespace-nowrap text-[#52607A]', text: item.date ? formatDateStrIndo(item.date) : '-' }),
        el('td', {}, el('button', {
          type: 'button',
          onClick: () => {
            const target = adminStore.draft.instagramPosts.find((p) => p.id === item.id);
            if (!target) return;
            target.active = !isItemActive(target);
            commitDraft(true, `Postingan IG "${target.title}" ${target.active ? 'diaktifkan' : 'dinonaktifkan'}.`);
            rerender();
          }
        }, formatStatusChip(isItemActive(item) ? 'Aktif' : 'Nonaktif', isItemActive(item) ? 'green' : 'slate'))),
        el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex items-center gap-1.5' }, [
          el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Preview', onClick: () => openInstagramPreviewModal(item) }, createIcon('eye', 14)),
          el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit', onClick: () => openInstagramModal(item, rerender, registerObjectUrl) }, createIcon('edit', 14)),
          el('button', {
            type: 'button', className: 'btn btn-outline btn-sm', title: 'Duplikasi',
            onClick: () => {
              adminStore.draft.instagramPosts.push({ ...deepClone(item), id: generateId('igp'), title: `${item.title} (Salinan)`, order: adminStore.draft.instagramPosts.length + 1 });
              commitDraft(true, 'Postingan Instagram diduplikasi.');
              rerender();
            }
          }, createIcon('copy', 14)),
          el('button', {
            type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Hapus Postingan Instagram?', message: `Hapus "${item.title || 'postingan ini'}"?`, confirmLabel: 'Hapus', danger: true });
              if (!ok) return;
              adminStore.draft.instagramPosts = adminStore.draft.instagramPosts.filter((p) => p.id !== item.id);
              commitDraft(true, 'Postingan Instagram dihapus.');
              rerender();
            }
          }, createIcon('trash', 14))
        ]))
      ]))
  );

  return el('div', {}, [
    infoBox,
    toolbar,
    el('div', { className: 'card overflow-hidden' }, el('div', { className: 'data-table-wrap' },
      el('table', { className: 'data-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Urutan' }),
          el('th', { text: 'Judul & Caption' }),
          el('th', { text: 'Tipe Tampilan' }),
          el('th', { text: 'Tanggal' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Aksi' })
        ])),
        tbody
      ])
    ))
  ]);
}

function openInstagramPreviewModal(item) {
  const built = buildInstagramPostCard(item, { compact: false, returnCleanup: true });
  const previewWrap = el('div', { style: { height: '480px', display: 'flex', flexDirection: 'column' } }, built.node);
  const close = openModal({
    title: `Preview Instagram: ${item.title || '@itpln'}`,
    bodyNode: previewWrap,
    footerNodes: [el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: 'Tutup',
      onClick: () => {
        built.cleanup();
        close();
      }
    })]
  });
}

function openInstagramModal(existing, rerender, registerObjectUrl) {
  const isEdit = Boolean(existing);
  const todayStr = getNowWIB().dateStr;
  const st = existing ? deepClone(existing) : {
    id: generateId('igp'),
    handle: '@itpln',
    displayMode: 'reel',
    title: '',
    caption: '',
    image: './assets/images/bg-gedung-itpln.jpg',
    images: [],
    videoUrl: '',
    postUrl: 'https://www.instagram.com/itpln/',
    category: 'Reels @itpln',
    date: todayStr,
    order: (adminStore.draft.instagramPosts?.length || 0) + 1,
    active: true
  };

  const modeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'reel', text: 'Reels Video — MP4 / YouTube Shorts (Autoplay Tanpa Suara • Rekomendasi TV)', selected: st.displayMode === 'reel' }),
    el('option', { value: 'card', text: 'Feed Foto / Carousel — Gambar + Caption (100% Anti-Blokir • Rekomendasi TV)', selected: st.displayMode === 'card' || !st.displayMode }),
    el('option', { value: 'embed', text: 'Embed Link Instagram Langsung (Opsional — sering diblokir Meta & tidak autoplay)', selected: st.displayMode === 'embed' })
  ]);
  const handleIn = el('input', { type: 'text', className: 'form-input', value: st.handle || '@itpln', placeholder: '@itpln' });
  const titleIn = el('input', { type: 'text', className: 'form-input', value: st.title || '', placeholder: 'Judul singkat Reels / Feed (misal: Highlight Wisuda ITPLN)' });
  const catIn = el('input', { type: 'text', className: 'form-input', value: st.category || 'Reels @itpln', placeholder: 'Reels, Kegiatan, Prestasi, PMB...' });
  const dateIn = el('input', { type: 'date', className: 'form-input', value: st.date || todayStr });
  const orderIn = el('input', { type: 'number', min: '1', max: '999', className: 'form-input', value: String(st.order || 1) });
  const urlIn = el('input', { type: 'text', className: 'form-input', value: st.postUrl || '', placeholder: 'https://www.instagram.com/reel/XXXXXXXX/ atau /itpln/p/XXXXXXXX/' });
  const videoUrlIn = el('input', { type: 'text', className: 'form-input', value: st.videoUrl || '', placeholder: './assets/videos/reels-itpln.mp4 atau https://youtube.com/shorts/...' });
  const imgIn = el('input', { type: 'text', className: 'form-input', value: st.image || '', placeholder: './assets/posters/ig-feed.jpg atau https://...' });
  const extraImgsIn = el('textarea', {
    className: 'form-textarea',
    rows: '2',
    placeholder: 'Opsional (untuk Feed Carousel): isi URL/path foto ke-2, ke-3, dst. (1 path per baris)'
  });
  extraImgsIn.value = Array.isArray(st.images) ? st.images.join('\n') : '';
  const capIn = el('textarea', { className: 'form-textarea', rows: '3', placeholder: 'Tulis caption postingan Instagram (bisa sertakan #ITPLN #KampusEnergi)...' });
  capIn.value = st.caption || '';
  const actCheck = el('input', { type: 'checkbox', checked: st.active !== false });
  const errEl = el('div', { className: 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-semibold' });

  // Upload langsung video Reels MP4 ke GitHub (assets/videos/)
  const reelPreviewBox = el('div', { className: 'hidden rounded-lg border border-[#00B6B9] bg-[#F3F6FA] p-3 space-y-2' });
  const reelFileInput = el('input', {
    type: 'file',
    accept: 'video/mp4',
    className: 'block w-full text-xs text-[#52607A] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#035B71] file:text-white hover:file:bg-[#04718C]',
    onChange: (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const objUrl = registerObjectUrl(URL.createObjectURL(file));
      const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
      videoUrlIn.value = `./assets/videos/${cleanName}`;

      reelPreviewBox.textContent = '';
      reelPreviewBox.classList.remove('hidden');
      reelPreviewBox.appendChild(el('video', { src: objUrl, controls: true, muted: true, className: 'max-h-44 rounded bg-black mx-auto' }));

      const uploadStatus = el('div', { className: 'hidden text-xs font-semibold rounded-lg px-3 py-2' });
      const ghUploadBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: async () => {
          const parsedRepo = parseGitHubRepoUrl(adminStore.draft.settings?.githubRepoUrl);
          const token = getGitHubToken();
          if (!parsedRepo) { showToast('URL Repository GitHub belum valid.', 'error'); return; }
          if (!token) { showToast('Hubungkan Token GitHub dulu lewat menu Import/Export & Publikasi.', 'warning', 4500); return; }
          ghUploadBtn.disabled = true;
          ghUploadBtn.textContent = 'Mengunggah Video Reels...';
          try {
            const res = await uploadAssetToGitHub({
              owner: parsedRepo.owner,
              repo: parsedRepo.repo,
              branch: getGitHubBranch(),
              token,
              file,
              folder: 'assets/videos'
            });
            videoUrlIn.value = res.relativePath;
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900';
            uploadStatus.textContent = `Berhasil diunggah ke GitHub (${res.repoPath})! Siap diputar otomatis tanpa suara di TV.`;
            showToast('Video Reels berhasil diunggah ke GitHub!', 'success');
          } catch (err) {
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-red-50 border border-red-200 text-red-800';
            uploadStatus.textContent = `Gagal upload: ${err.message}`;
          } finally {
            ghUploadBtn.disabled = false;
            ghUploadBtn.textContent = 'Upload Video Reels ke GitHub (assets/videos/)';
          }
        }
      }, [createIcon('upload', 14), el('span', { text: 'Upload Video Reels ke GitHub (assets/videos/)' })]);

      reelPreviewBox.appendChild(el('div', { className: 'flex flex-wrap items-center gap-2' }, [
        ghUploadBtn,
        el('span', { className: 'text-[11px] text-[#52607A]', text: hasGitHubToken() ? 'Token GitHub aktif (maks. 25 MB).' : 'Atau tempel link YouTube Shorts di kolom atas.' })
      ]));
      reelPreviewBox.appendChild(uploadStatus);
    }
  });

  // Upload langsung foto Feed Instagram ke GitHub (assets/posters/)
  const localPreviewBox = el('div', { className: 'hidden rounded-lg border border-[#00B6B9] bg-[#F3F6FA] p-3 space-y-2' });
  const localFileInput = el('input', {
    type: 'file',
    accept: 'image/jpeg,image/png,image/webp',
    className: 'block w-full text-xs text-[#52607A] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#035B71] file:text-white hover:file:bg-[#04718C]',
    onChange: (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const objUrl = registerObjectUrl(URL.createObjectURL(file));
      const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
      const suggestedPath = `./assets/posters/${cleanName}`;
      imgIn.value = suggestedPath;

      localPreviewBox.textContent = '';
      localPreviewBox.classList.remove('hidden');
      localPreviewBox.appendChild(el('img', { src: objUrl, alt: 'Preview Foto IG', className: 'max-h-40 rounded object-contain mx-auto' }));

      const uploadStatus = el('div', { className: 'hidden text-xs font-semibold rounded-lg px-3 py-2' });
      const ghUploadBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: async () => {
          const parsedRepo = parseGitHubRepoUrl(adminStore.draft.settings?.githubRepoUrl);
          const token = getGitHubToken();
          if (!parsedRepo) { showToast('URL Repository GitHub belum valid.', 'error'); return; }
          if (!token) { showToast('Hubungkan Token GitHub dulu lewat menu Import/Export & Publikasi.', 'warning', 4500); return; }
          ghUploadBtn.disabled = true;
          ghUploadBtn.textContent = 'Mengunggah...';
          try {
            const res = await uploadAssetToGitHub({
              owner: parsedRepo.owner,
              repo: parsedRepo.repo,
              branch: getGitHubBranch(),
              token,
              file,
              folder: 'assets/posters'
            });
            imgIn.value = res.relativePath;
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900';
            uploadStatus.textContent = `Berhasil diunggah ke GitHub (${res.repoPath})!`;
            showToast('Foto Instagram berhasil diunggah ke GitHub!', 'success');
          } catch (err) {
            uploadStatus.className = 'text-xs font-semibold rounded-lg px-3 py-2 bg-red-50 border border-red-200 text-red-800';
            uploadStatus.textContent = `Gagal upload: ${err.message}`;
          } finally {
            ghUploadBtn.disabled = false;
            ghUploadBtn.textContent = 'Upload Foto ke GitHub (assets/posters/)';
          }
        }
      }, [createIcon('upload', 14), el('span', { text: 'Upload Foto ke GitHub (assets/posters/)' })]);

      localPreviewBox.appendChild(el('div', { className: 'flex flex-wrap items-center gap-2' }, [
        ghUploadBtn,
        el('span', { className: 'text-[11px] text-[#52607A]', text: hasGitHubToken() ? 'Token GitHub aktif.' : 'Atau upload manual ke folder assets/posters/.' })
      ]));
      localPreviewBox.appendChild(uploadStatus);
    }
  });

  const reelFieldGroup = el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3 space-y-2' }, [
    el('div', { className: 'text-xs font-bold text-[#035B71]', text: 'Sumber Video Reels (Autoplay Tanpa Suara — 100% Pasti Tampil di TV)' }),
    el('div', {}, [
      el('label', { className: 'block text-[11px] font-bold text-[#52607A] mb-1', text: 'Path File MP4 atau Link YouTube Shorts / YouTube *' }),
      videoUrlIn
    ]),
    el('div', {}, [
      el('label', { className: 'block text-[11px] font-bold text-[#52607A] mb-1', text: 'Upload File Video Reels MP4 dari Komputer (maks. 25 MB)' }),
      reelFileInput
    ]),
    reelPreviewBox
  ]);

  const photoFieldGroup = el('div', { className: 'space-y-2' }, [
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Path / URL Foto Utama Feed Instagram' }), imgIn]),
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Upload Foto Feed dari Komputer (JPG/PNG/WEBP)' }),
      localFileInput
    ]),
    localPreviewBox,
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Foto Tambahan Carousel (Opsional, 1 path/URL per baris)' }), extraImgsIn])
  ]);

  const embedFieldGroup = el('div', { className: 'space-y-2' }, [
    el('div', {
      className: 'rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900',
      text: 'Peringatan Meta/Instagram: Instagram sering mengirim header "X-Frame-Options: DENY" yang memblokir iframe di browser dan TIDAK mendukung autoplay untuk Reels. Jika muncul kotak kosong/error, gunakan mode "Reels Video (MP4/YouTube Shorts)" atau "Feed Foto / Carousel" agar 100% pasti tampil.'
    }),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Postingan / Reel Instagram Publik *' }), urlIn])
  ]);

  const syncModeUI = () => {
    const mode = modeSel.value;
    reelFieldGroup.classList.toggle('hidden', mode !== 'reel');
    photoFieldGroup.classList.toggle('hidden', mode !== 'card');
    embedFieldGroup.classList.toggle('hidden', mode !== 'embed');
  };
  modeSel.addEventListener('change', syncModeUI);
  syncModeUI();

  const body = el('div', { className: 'space-y-3' }, [
    errEl,
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#035B71] mb-1', text: 'Format Postingan Instagram *' }), modeSel]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Akun / Handle' }), handleIn])
    ]),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul Postingan *' }), titleIn]),
    reelFieldGroup,
    photoFieldGroup,
    embedFieldGroup,
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Caption Instagram' }), capIn]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kategori' }), catIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tanggal Post' }), dateIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Urutan' }), orderIn])
    ]),
    el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [actCheck, el('span', { text: 'Postingan aktif ditampilkan di TV' })])
  ]);

  const close = openModal({
    title: isEdit ? 'Edit Postingan Instagram (@itpln)' : 'Tambah Reels / Feed Instagram (@itpln)',
    bodyNode: body,
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button', className: 'btn btn-primary', text: 'Simpan Postingan IG',
        onClick: () => {
          const errs = [];
          const mode = modeSel.value;
          const rawVid = videoUrlIn.value.trim();
          if (!titleIn.value.trim()) errs.push('Judul postingan wajib diisi.');
          if (mode === 'reel') {
            if (!rawVid) errs.push('Isi path file MP4 atau URL YouTube Shorts untuk Reels.');
            else if (!isSafeMediaUrl(rawVid)) errs.push('URL/path video Reels tidak aman.');
          }
          if (mode === 'embed' && !extractInstagramEmbedUrl(urlIn.value.trim())) {
            errs.push('URL Embed Instagram tidak valid (contoh: https://www.instagram.com/reel/... atau /itpln/p/...).');
          }
          if (mode === 'card' && imgIn.value.trim() && !isSafeMediaUrl(imgIn.value.trim())) {
            errs.push('URL/path foto utama tidak aman.');
          }
          const extraImages = extraImgsIn.value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
          if (extraImages.some((u) => !isSafeMediaUrl(u))) {
            errs.push('Salah satu URL/path foto carousel tambahan tidak aman.');
          }
          if (urlIn.value.trim() && !isSafeMediaUrl(urlIn.value.trim())) {
            errs.push('URL Instagram tidak aman.');
          }
          if (errs.length) {
            errEl.textContent = errs.join(' ');
            errEl.classList.remove('hidden');
            return;
          }

          if (!Array.isArray(adminStore.draft.instagramPosts)) adminStore.draft.instagramPosts = [];
          const updated = {
            ...st,
            displayMode: mode,
            handle: handleIn.value.trim() || '@itpln',
            title: titleIn.value.trim(),
            caption: capIn.value.trim(),
            videoUrl: mode === 'reel' ? rawVid : (st.videoUrl || ''),
            image: imgIn.value.trim() || './assets/images/bg-gedung-itpln.jpg',
            images: mode === 'card' ? extraImages : [],
            postUrl: urlIn.value.trim() || 'https://www.instagram.com/itpln/',
            category: catIn.value.trim() || (mode === 'reel' ? 'Reels @itpln' : 'Feed @itpln'),
            date: dateIn.value.trim() || todayStr,
            order: Math.max(1, Number(orderIn.value) || 1),
            active: actCheck.checked
          };

          if (isEdit) {
            const idx = adminStore.draft.instagramPosts.findIndex((p) => p.id === existing.id);
            if (idx >= 0) adminStore.draft.instagramPosts[idx] = updated;
          } else {
            adminStore.draft.instagramPosts.push(updated);
          }

          commitDraft(true, isEdit ? 'Postingan Instagram diperbarui.' : 'Postingan Instagram ditambahkan ke draft.');
          close();
          rerender();
        }
      })
    ]
  });
}

function openNewsModal(existing, rerender) {
  const isEdit = Boolean(existing);
  const todayStr = getNowWIB().dateStr;
  const st = existing ? deepClone(existing) : {
    id: generateId('nws'),
    title: '',
    date: todayStr,
    summary: '',
    image: './assets/images/news-placeholder.svg',
    url: 'https://itpln.ac.id/news.html/',
    category: 'Berita Kampus',
    active: true,
    isDemo: false
  };

  const titleIn = el('input', { type: 'text', className: 'form-input', value: st.title, placeholder: 'Judul berita kampus' });
  const dateIn = el('input', { type: 'date', className: 'form-input', value: st.date });
  const newsDaySel = createDaySelectSyncedWithDate(dateIn);
  const catIn = el('input', { type: 'text', className: 'form-input', value: st.category || '' });
  const imgIn = el('input', { type: 'text', className: 'form-input', value: st.image || '', placeholder: './assets/posters/... atau https://...' });
  const urlIn = el('input', { type: 'text', className: 'form-input', value: st.url || '', placeholder: 'https://itpln.ac.id/...' });
  const sumIn = el('textarea', { className: 'form-textarea', rows: '3', placeholder: 'Ringkasan singkat berita (2-3 kalimat)' });
  sumIn.value = st.summary || '';
  const actCheck = el('input', { type: 'checkbox', checked: st.active !== false });
  const errEl = el('div', { className: 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-semibold' });

  const body = el('div', { className: 'space-y-3' }, [
    errEl,
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul Berita *' }), titleIn]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Hari *' }), newsDaySel]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tanggal *' }), dateIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kategori' }), catIn])
    ]),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Ringkasan *' }), sumIn]),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Gambar Utama' }), imgIn]),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Artikel' }), urlIn]),
    el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [actCheck, el('span', { text: 'Berita aktif' })])
  ]);

  const close = openModal({
    title: isEdit ? 'Edit Berita Manual' : 'Tambah Berita Manual',
    bodyNode: body,
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button', className: 'btn btn-primary', text: 'Simpan Berita',
        onClick: () => {
          const errs = [];
          if (!titleIn.value.trim()) errs.push('Judul berita wajib diisi.');
          if (!isValidDateStr(dateIn.value.trim())) errs.push('Tanggal tidak valid.');
          if (!sumIn.value.trim()) errs.push('Ringkasan wajib diisi.');
          if (imgIn.value.trim() && !isSafeMediaUrl(imgIn.value.trim())) errs.push('URL gambar tidak aman.');
          if (urlIn.value.trim() && !isSafeMediaUrl(urlIn.value.trim())) errs.push('URL artikel tidak aman.');
          if (errs.length) {
            errEl.textContent = errs.join(' ');
            errEl.classList.remove('hidden');
            return;
          }
          const updated = {
            ...st,
            title: titleIn.value.trim(),
            date: dateIn.value.trim(),
            category: catIn.value.trim() || 'Berita Kampus',
            summary: sumIn.value.trim(),
            image: imgIn.value.trim() || './assets/images/news-placeholder.svg',
            url: urlIn.value.trim() || 'https://itpln.ac.id/news.html/',
            active: actCheck.checked,
            isDemo: false
          };
          if (isEdit) {
            const idx = adminStore.draft.news.findIndex((n) => n.id === existing.id);
            if (idx >= 0) adminStore.draft.news[idx] = updated;
          } else {
            adminStore.draft.news.unshift(updated);
          }
          commitDraft(true, 'Data berita tersimpan.');
          close();
          rerender();
        }
      })
    ]
  });
}

/* ==========================================================================
   5. RUNNING TEXT & 6. PENGUMUMAN PRIORITAS VIEWS
   ========================================================================== */
function buildTickerView({ rerender }) {
  return buildAnnouncementManagerView({ mode: 'ticker', rerender });
}

function buildPriorityAnnouncementsView({ rerender }) {
  return buildAnnouncementManagerView({ mode: 'priority', rerender });
}

function buildAnnouncementManagerView({ mode, rerender }) {
  const isPriority = mode === 'priority';
  const f = isPriority ? adminStore.filters.announcements : adminStore.filters.ticker;
  const todayStr = getNowWIB().dateStr;

  const allModeItems = (adminStore.draft.announcements || []).filter((a) =>
    isPriority ? a.mode === 'priority' : (a.mode === 'ticker' || !a.mode)
  );
  let list = [...allModeItems];

  if (f.q) {
    const q = f.q.toLowerCase();
    list = list.filter((a) => (a.text || '').toLowerCase().includes(q) || (a.title || '').toLowerCase().includes(q));
  }
  if (!isPriority && f.category) {
    list = list.filter((a) => a.category === f.category);
  }

  const pRank = { urgent: 0, high: 1, normal: 2 };
  list.sort((a, b) => (pRank[a.priority] ?? 2) - (pRank[b.priority] ?? 2));

  // Panel Khusus Pengaturan Kecepatan & Live Preview Running Text
  let speedControlCard = null;
  if (!isPriority) {
    const tickerCfg = adminStore.draft.settings.ticker;
    const currentPx = resolveTickerSpeedPxPerSec(tickerCfg);
    const activeItems = selectActiveTickerItems(adminStore.draft.announcements, {});

    const speedValueBadge = el('span', {
      className: 'badge bg-[#035B71] text-white tabular-nums',
      text: `${currentPx} px/detik`
    });

    const previewMount = el('div', { className: 'admin-ticker-preview-bar tv-footer' });
    const liveCtrl = new TickerController({
      mountEl: previewMount,
      announcements: adminStore.draft.announcements,
      settings: adminStore.draft.settings,
      screenConfig: {},
      compact: true
    });
    liveCtrl.render();

    const applySpeed = (px, presetId = 'custom', saveToast = true) => {
      const clamped = Math.max(30, Math.min(220, Number(px) || 90));
      adminStore.draft.settings.ticker.speedPxPerSec = clamped;
      adminStore.draft.settings.ticker.speedPreset = presetId;
      adminStore.draft.settings.ticker.speedSeconds = Math.max(15, Math.min(120, Math.round(3420 / clamped)));
      speedValueBadge.textContent = `${clamped} px/detik`;
      sliderInput.value = String(clamped);
      commitDraft(saveToast, `Kecepatan running text diatur ke ${clamped} px/detik.`);
      liveCtrl.updateData({
        announcements: adminStore.draft.announcements,
        settings: adminStore.draft.settings,
        screenConfig: {}
      });
      if (saveToast) rerender();
    };

    const sliderInput = el('input', {
      type: 'range',
      min: '30',
      max: '220',
      step: '5',
      value: String(currentPx),
      className: 'w-full accent-[#035B71] cursor-pointer',
      onInput: (e) => {
        const val = Number(e.target.value);
        speedValueBadge.textContent = `${val} px/detik`;
        const tempSettings = deepClone(adminStore.draft.settings);
        tempSettings.ticker.speedPxPerSec = val;
        liveCtrl.updateData({
          announcements: adminStore.draft.announcements,
          settings: tempSettings,
          screenConfig: {}
        });
      },
      onChange: (e) => {
        const val = Number(e.target.value);
        const match = TICKER_SPEED_PRESETS.find((p) => p.pxPerSec === val);
        applySpeed(val, match ? match.id : 'custom', true);
      }
    });

    const presetButtons = TICKER_SPEED_PRESETS.map((p) => {
      const isSelected = Math.abs(currentPx - p.pxPerSec) <= 4;
      return el('button', {
        type: 'button',
        className: `btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`,
        text: p.label,
        onClick: () => applySpeed(p.pxPerSec, p.id, true)
      });
    });

    speedControlCard = el('div', { className: 'card p-4 mb-4 space-y-3' }, [
      el('div', { className: 'flex flex-wrap items-center justify-between gap-2' }, [
        el('div', {}, [
          el('h2', { className: 'text-sm font-extrabold text-[#035B71]', text: 'Pengaturan Kecepatan & Live Preview Running Text' }),
          el('p', {
            className: 'text-xs text-[#52607A]',
            text: `Menampilkan ${activeItems.length} dari ${allModeItems.length} running text berstatus Aktif. Teks berstatus Nonaktif otomatis disembunyikan dari Live Preview & Preview TV.`
          })
        ]),
        speedValueBadge
      ]),
      el('div', { className: 'flex flex-wrap items-center gap-2' }, presetButtons),
      el('div', { className: 'grid grid-cols-1 md:grid-cols-[auto_1fr_auto] items-center gap-3 text-xs font-semibold text-[#52607A]' }, [
        el('span', { text: 'Lambat (30 px/dtk)' }),
        sliderInput,
        el('span', { text: 'Cepat (220 px/dtk)' })
      ]),
      el('div', { className: 'rounded-lg overflow-hidden border border-[#D2E3E8]' }, previewMount)
    ]);
  }

  const toolbar = el('div', { className: 'card p-4 mb-4 flex flex-wrap items-center justify-between gap-3' }, [
    el('div', { className: 'flex flex-wrap items-center gap-2.5 flex-1' }, [
      el('input', {
        type: 'search', className: 'form-input max-w-xs',
        placeholder: isPriority ? 'Cari pengumuman prioritas...' : 'Cari teks running text...',
        value: f.q, onInput: (e) => { f.q = e.target.value; rerender(); }
      }),
      !isPriority
        ? el('select', { className: 'form-select max-w-[160px]', onChange: (e) => { f.category = e.target.value; rerender(); } }, [
            el('option', { value: '', text: 'Semua Kategori', selected: !f.category }),
            el('option', { value: 'info', text: 'Info Umum', selected: f.category === 'info' }),
            el('option', { value: 'akademik', text: 'Akademik', selected: f.category === 'akademik' }),
            el('option', { value: 'event', text: 'Event', selected: f.category === 'event' }),
            el('option', { value: 'penting', text: 'Penting', selected: f.category === 'penting' }),
            el('option', { value: 'darurat', text: 'Darurat', selected: f.category === 'darurat' })
          ])
        : null
    ]),
    el('button', {
      type: 'button', className: 'btn btn-primary',
      onClick: () => openAnnouncementModal(null, mode, rerender)
    }, [createIcon('plus', 16), el('span', { text: isPriority ? 'Tambah Pengumuman Prioritas' : 'Tambah Running Text' })])
  ]);

  const catBadge = { info: 'toska', akademik: 'blue', event: 'amber', penting: 'amber', darurat: 'red' };

  const tbody = el('tbody', {}, list.length === 0
    ? el('tr', {}, el('td', { colspan: '6', className: 'text-center py-8 text-[#52607A]', text: 'Belum ada data.' }))
    : list.map((item) => {
        const activeNow = isItemActive(item);
        return el('tr', { className: 'hover:bg-slate-50' }, [
          el('td', { className: 'max-w-lg' }, [
            el('div', { className: 'font-bold text-[#035B71]', text: item.title || (isPriority ? 'Pengumuman' : 'Ticker') }),
            el('div', { className: 'text-sm text-[#172033]', text: item.text })
          ]),
          el('td', {}, formatStatusChip((item.category || 'info').toUpperCase(), catBadge[item.category] || 'slate')),
          el('td', {}, formatStatusChip((item.priority || 'normal').toUpperCase(), item.priority === 'urgent' ? 'red' : item.priority === 'high' ? 'amber' : 'slate')),
          el('td', { className: 'text-xs whitespace-nowrap' }, [
            el('div', { text: `${item.startDate || '-'} s/d ${item.endDate || '-'}` }),
            isExpiredDate(todayStr, item.endDate) ? formatStatusChip('Kedaluwarsa', 'red') : null
          ]),
          el('td', {}, el('button', {
            type: 'button',
            title: 'Klik untuk ubah status Aktif / Nonaktif',
            onClick: () => {
              const target = adminStore.draft.announcements.find((a) => a.id === item.id);
              if (!target) return;
              target.active = !isItemActive(target);
              commitDraft(true, `"${target.title || 'Running Text'}" diubah menjadi ${target.active ? 'Aktif' : 'Nonaktif'}.`);
              rerender();
            }
          }, formatStatusChip(activeNow ? 'Aktif' : 'Nonaktif', activeNow ? 'green' : 'slate'))),
          el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex items-center gap-1.5' }, [
            el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit', onClick: () => openAnnouncementModal(item, mode, rerender) }, createIcon('edit', 14)),
            el('button', {
              type: 'button', className: 'btn btn-outline btn-sm', title: 'Duplikasi',
              onClick: () => {
                adminStore.draft.announcements.push({ ...deepClone(item), id: generateId('ann'), title: `${item.title || 'Item'} (Salinan)`, isDemo: false });
                commitDraft(true, 'Item diduplikasi.');
                rerender();
              }
            }, createIcon('copy', 14)),
            el('button', {
              type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
              onClick: async () => {
                const ok = await confirmDialog({ title: 'Hapus Item?', message: 'Hapus pengumuman ini dari draft?', confirmLabel: 'Hapus', danger: true });
                if (!ok) return;
                adminStore.draft.announcements = adminStore.draft.announcements.filter((a) => a.id !== item.id);
                commitDraft(true, 'Item dihapus.');
                rerender();
              }
            }, createIcon('trash', 14))
          ]))
        ]);
      })
  );

  return el('div', {}, [
    speedControlCard,
    toolbar,
    el('div', { className: 'card overflow-hidden' }, el('div', { className: 'data-table-wrap' },
      el('table', { className: 'data-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: isPriority ? 'Judul & Isi Pengumuman Prioritas' : 'Judul & Isi Running Text' }),
          el('th', { text: 'Kategori' }),
          el('th', { text: 'Prioritas' }),
          el('th', { text: 'Periode' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Aksi' })
        ])),
        tbody
      ])
    ))
  ]);
}

function openAnnouncementModal(existing, mode, rerender) {
  const isEdit = Boolean(existing);
  const todayStr = getNowWIB().dateStr;
  const st = existing ? deepClone(existing) : {
    id: generateId('ann'),
    mode,
    title: '',
    text: '',
    category: mode === 'priority' ? 'penting' : 'info',
    priority: mode === 'priority' ? 'urgent' : 'normal',
    startDate: todayStr,
    endDate: addDaysToDateStr(todayStr, 30),
    active: true,
    isDemo: false
  };

  const titleIn = el('input', { type: 'text', className: 'form-input', value: st.title || '', placeholder: 'Label / judul singkat' });
  const textIn = el('textarea', { className: 'form-textarea', rows: '3', placeholder: 'Isi pesan pengumuman yang tampil di TV' });
  textIn.value = st.text || '';
  const catSel = el('select', { className: 'form-select' }, ['info', 'akademik', 'event', 'penting', 'darurat'].map((c) =>
    el('option', { value: c, text: c.toUpperCase(), selected: st.category === c })
  ));
  const prioSel = el('select', { className: 'form-select' }, ['normal', 'high', 'urgent'].map((p) =>
    el('option', { value: p, text: p.toUpperCase(), selected: st.priority === p })
  ));
  const startIn = el('input', { type: 'date', className: 'form-input', value: st.startDate || todayStr });
  const endIn = el('input', { type: 'date', className: 'form-input', value: st.endDate || '' });
  const actCheck = el('input', { type: 'checkbox', checked: st.active !== false });
  const errEl = el('div', { className: 'hidden rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-semibold' });

  const body = el('div', { className: 'space-y-3' }, [
    errEl,
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul / Label' }), titleIn]),
    el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Teks Pengumuman *' }), textIn]),
    el('div', { className: 'grid grid-cols-2 sm:grid-cols-4 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kategori' }), catSel]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Prioritas' }), prioSel]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Mulai' }), startIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Berakhir' }), endIn])
    ]),
    el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [actCheck, el('span', { text: 'Aktif ditayangkan' })])
  ]);

  const close = openModal({
    title: isEdit ? 'Edit Pengumuman' : (mode === 'priority' ? 'Tambah Pengumuman Prioritas' : 'Tambah Running Text'),
    bodyNode: body,
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button', className: 'btn btn-primary', text: 'Simpan',
        onClick: () => {
          if (!textIn.value.trim()) {
            errEl.textContent = 'Teks pengumuman wajib diisi.';
            errEl.classList.remove('hidden');
            return;
          }
          const updated = {
            ...st,
            mode,
            title: titleIn.value.trim() || 'Informasi',
            text: textIn.value.trim(),
            category: catSel.value,
            priority: prioSel.value,
            startDate: startIn.value.trim(),
            endDate: endIn.value.trim(),
            active: actCheck.checked,
            isDemo: false
          };
          if (isEdit) {
            const idx = adminStore.draft.announcements.findIndex((a) => a.id === existing.id);
            if (idx >= 0) adminStore.draft.announcements[idx] = updated;
          } else {
            adminStore.draft.announcements.push(updated);
          }
          commitDraft(true, 'Pengumuman tersimpan ke draft.');
          close();
          rerender();
        }
      })
    ]
  });
}

/* ==========================================================================
   7. PENGATURAN, MULTI-SCREEN & COUNTDOWN EVENTS VIEW
   ========================================================================== */
function buildSettingsView({ rerender, router }) {
  const s = adminStore.draft.settings;

  // Input umum
  const instIn = el('input', { type: 'text', className: 'form-input', value: s.institutionName || '' });
  const titleIn = el('input', { type: 'text', className: 'form-input', value: s.displayTitle || '' });
  const logoIn = el('input', { type: 'text', className: 'form-input', value: s.logoUrl || '' });
  const defPosterIn = el('input', { type: 'text', className: 'form-input', value: s.defaultPosterUrl || '' });
  const repoIn = el('input', { type: 'text', className: 'form-input', value: s.githubRepoUrl || '' });

  // Layout (Acuan Default untuk seluruh layar)
  const curDefPreset = s.layout.defaultPreset || 'split';
  const defaultPresetSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'split', text: 'Split 2 Kolom (Panel Info Kiri + Multimedia Kanan)', selected: curDefPreset === 'split' }),
    el('option', { value: 'split_right', text: 'Split 2 Kolom Terbalik (Multimedia Kiri + Panel Info Kanan)', selected: curDefPreset === 'split_right' }),
    el('option', { value: 'media_focus', text: 'Fokus Multimedia Penuh (100%) + Slide Info Singkat', selected: curDefPreset === 'media_focus' }),
    el('option', { value: 'media_only', text: 'Hanya Informasi & Multimedia Penuh (100%)', selected: curDefPreset === 'media_only' }),
    el('option', { value: 'triple_stack', text: '3-Zona Broadcast (Multimedia Kiri + Agenda & Berita Kanan)', selected: curDefPreset === 'triple_stack' }),
    el('option', { value: 'agenda_news_split', text: 'Papan Informasi 2 Kolom (Agenda Kiri + Berita Kampus Kanan)', selected: curDefPreset === 'agenda_news_split' })
  ]);
  const curDefSideMode = s.layout.sidePanelMode || 'agenda';
  const defaultSideModeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'agenda', text: 'Agenda Pimpinan (otomatis Berita & IG jika kosong)', selected: curDefSideMode === 'agenda' }),
    el('option', { value: 'all_info_cycle', text: 'Semua Info Bergantian (Agenda ↔ Berita Website ↔ Instagram)', selected: curDefSideMode === 'all_info_cycle' }),
    el('option', { value: 'news_instagram_cycle', text: 'Berita Website (itpln.ac.id) ↔ Postingan Instagram (@itpln)', selected: curDefSideMode === 'news_instagram_cycle' }),
    el('option', { value: 'news', text: 'Berita Website (itpln.ac.id / Manual)', selected: curDefSideMode === 'news' }),
    el('option', { value: 'instagram', text: 'Postingan Instagram (@itpln)', selected: curDefSideMode === 'instagram' }),
    el('option', { value: 'agenda_news_cycle', text: 'Agenda Pimpinan ↔ Berita Website', selected: curDefSideMode === 'agenda_news_cycle' }),
    el('option', { value: 'countdown_agenda', text: 'Countdown Event + Agenda Pimpinan', selected: curDefSideMode === 'countdown_agenda' })
  ]);
  const defaultAudioCb = el('input', { type: 'checkbox', checked: Boolean(s.layout.videoAudioEnabled) });
  const fallbackEmptyAgendaCb = el('input', { type: 'checkbox', checked: s.agenda.fallbackToNewsAndInstagramWhenEmpty !== false });
  const headerHIn = el('input', { type: 'number', min: '8', max: '16', className: 'form-input', value: String(s.layout.headerHeight) });
  const footerHIn = el('input', { type: 'number', min: '6', max: '14', className: 'form-input', value: String(s.layout.footerHeight) });
  const leftWIn = el('input', { type: 'number', min: '22', max: '60', className: 'form-input', value: String(s.layout.leftColumnWidth) });
  const slideIntIn = el('input', { type: 'number', min: '15', max: '300', className: 'form-input', value: String(s.layout.agendaSlideInterval ?? 60) });
  const slideDurIn = el('input', { type: 'number', min: '8', max: '120', className: 'form-input', value: String(s.layout.agendaSlideDuration ?? 15) });

  // Agenda
  const soonIn = el('input', { type: 'number', min: '5', max: '60', className: 'form-input', value: String(s.agenda.soonThresholdMinutes) });
  const perPageIn = el('input', { type: 'number', min: '3', max: '5', className: 'form-input', value: String(s.agenda.itemsPerPage) });
  const pageSecIn = el('input', { type: 'number', min: '5', max: '60', className: 'form-input', value: String(s.agenda.pageIntervalSeconds) });
  const hideCompCb = el('input', { type: 'checkbox', checked: Boolean(s.agenda.hideCompleted) });
  const mergeLeadCb = el('input', { type: 'checkbox', checked: s.agenda.mergeMultiLeader !== false });

  // Modes
  const alwaysMainCb = el('input', { type: 'checkbox', checked: s.displayModes.alwaysShowMainDashboard !== false });
  const modeKeys = [
    ['dashboard', 'Dashboard Utama'],
    ['news_fullscreen', 'Berita Fullscreen'],
    ['achievement_fullscreen', 'Prestasi Fullscreen'],
    ['poster_fullscreen', 'Poster Fullscreen'],
    ['video_fullscreen', 'Video Fullscreen'],
    ['priority_announcement', 'Pengumuman Prioritas']
  ];
  const modeControls = modeKeys.map(([key, label]) => {
    const cfg = s.displayModes[key] || { enabled: true, duration: 20 };
    const cb = el('input', { type: 'checkbox', checked: Boolean(cfg.enabled) });
    const dur = el('input', { type: 'number', min: '8', max: '300', className: 'form-input max-w-[100px]', value: String(cfg.duration || 20) });
    return { key, label, cb, dur };
  });

  // Ticker & News & Refresh
  const currentTickerPx = resolveTickerSpeedPxPerSec(s.ticker);
  const tickSpeedIn = el('input', { type: 'number', min: '30', max: '220', step: '5', className: 'form-input', value: String(currentTickerPx) });
  const tickLabelIn = el('input', { type: 'text', className: 'form-input', value: s.ticker.label || '' });
  const wpEnableCb = el('input', { type: 'checkbox', checked: Boolean(s.news.enableWpApi) });
  const wpUrlIn = el('input', { type: 'text', className: 'form-input', value: s.news.wpApiEndpoint || '' });
  const wpLimitIn = el('input', { type: 'number', min: '1', max: '12', className: 'form-input', value: String(s.news.limit || 6) });
  const refreshIn = el('input', { type: 'number', min: '15', max: '600', className: 'form-input', value: String(s.refreshIntervalSeconds || 60) });

  // Jadwal Sholat & Peringatan Adzan (WIB)
  const prCfg = {
    enabled: true,
    cityId: '1301',
    cityName: 'DKI Jakarta',
    adzanDurationMinutes: 3,
    offsetMinutes: 0,
    lat: -6.1683,
    lng: 106.7263,
    ...(s.prayer || {})
  };
  const prayerEnableCb = el('input', { type: 'checkbox', checked: prCfg.enabled !== false });
  const prayerCitySel = el('select', { className: 'form-select' },
    PRAYER_CITIES.map((c) => el('option', { value: c.id, text: `${c.name} (Kemenag RI)`, selected: String(prCfg.cityId) === c.id }))
  );
  const prayerDurIn = el('input', { type: 'number', min: '1', max: '10', className: 'form-input', value: String(prCfg.adzanDurationMinutes || 3) });
  const prayerOffsetIn = el('input', { type: 'number', min: '-10', max: '10', className: 'form-input', value: String(prCfg.offsetMinutes || 0) });

  const prayerTodayStrip = el('div', {
    className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] px-3.5 py-2.5 text-xs text-[#035B71] flex flex-wrap items-center justify-between gap-2',
    text: 'Memuat jadwal sholat hari ini (Kemenag RI)...'
  });
  const refreshPrayerPreview = async () => {
    const picked = PRAYER_CITIES.find((c) => c.id === prayerCitySel.value) || PRAYER_CITIES[0];
    const sched = await fetchPrayerScheduleForDate(getNowWIB().dateStr, {
      cityId: picked.id,
      cityName: picked.name,
      lat: picked.lat,
      lng: picked.lng
    });
    prayerTodayStrip.textContent = '';
    prayerTodayStrip.appendChild(el('span', {
      className: 'font-bold',
      text: `Jadwal Hari Ini (${picked.name}): Subuh ${sched.subuh} • Dzuhur ${sched.dzuhur} • Ashar ${sched.ashar} • Maghrib ${sched.maghrib} • Isya ${sched.isya} WIB`
    }));
    prayerTodayStrip.appendChild(el('span', {
      className: 'text-[11px] text-[#4C6773]',
      text: sched.source === 'kemenag_api' ? 'Sumber: Kemenag RI (Online)' : (sched.source === 'aladhan_kemenag' ? 'Sumber: Kemenag Method 20' : 'Sumber: Kalkulasi Offline Kemenag')
    }));
  };
  prayerCitySel.addEventListener('change', refreshPrayerPreview);
  refreshPrayerPreview();

  const saveSettingsBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    onClick: () => {
      if (logoIn.value.trim() && !isSafeMediaUrl(logoIn.value.trim())) {
        showToast('URL Logo tidak aman atau tidak valid.', 'error');
        return;
      }
      if (defPosterIn.value.trim() && !isSafeMediaUrl(defPosterIn.value.trim())) {
        showToast('URL Default Poster tidak aman.', 'error');
        return;
      }

      const h = Math.max(8, Math.min(16, Number(headerHIn.value) || 10));
      const f = Math.max(6, Math.min(14, Number(footerHIn.value) || 8));
      const lw = Math.max(22, Math.min(60, Number(leftWIn.value) || 40));

      s.institutionName = instIn.value.trim() || 'Institut Teknologi PLN';
      s.displayTitle = titleIn.value.trim() || 'TV Informasi Kampus';
      s.logoUrl = logoIn.value.trim() || './assets/images/logo-itpln.png';
      s.defaultPosterUrl = defPosterIn.value.trim() || './assets/images/default-poster.svg';
      s.githubRepoUrl = repoIn.value.trim() || 'https://github.com/aldiwisnu/tv-informasi';
      s.layout = {
        defaultPreset: defaultPresetSel.value || 'split',
        sidePanelMode: defaultSideModeSel.value || 'agenda',
        videoAudioEnabled: defaultAudioCb.checked,
        headerHeight: h,
        mainHeight: 100 - h - f,
        footerHeight: f,
        leftColumnWidth: lw,
        rightColumnWidth: 100 - lw,
        agendaSlideInterval: Math.max(15, Number(slideIntIn.value) || 60),
        agendaSlideDuration: Math.max(8, Number(slideDurIn.value) || 15)
      };
      s.agenda = {
        ...s.agenda,
        soonThresholdMinutes: Math.max(5, Number(soonIn.value) || 15),
        itemsPerPage: Math.max(3, Math.min(5, Number(perPageIn.value) || 4)),
        pageIntervalSeconds: Math.max(5, Number(pageSecIn.value) || 10),
        hideCompleted: hideCompCb.checked,
        mergeMultiLeader: mergeLeadCb.checked,
        fallbackToNewsAndInstagramWhenEmpty: fallbackEmptyAgendaCb.checked
      };
      s.displayModes.alwaysShowMainDashboard = alwaysMainCb.checked;
      modeControls.forEach((mc) => {
        s.displayModes[mc.key] = { enabled: mc.cb.checked, duration: Math.max(8, Number(mc.dur.value) || 20) };
      });
      const px = Math.max(30, Math.min(220, Number(tickSpeedIn.value) || 90));
      s.ticker.speedPxPerSec = px;
      const presetMatch = TICKER_SPEED_PRESETS.find((p) => p.pxPerSec === px);
      s.ticker.speedPreset = presetMatch ? presetMatch.id : 'custom';
      s.ticker.speedSeconds = Math.max(15, Math.min(120, Math.round(3420 / px)));
      s.ticker.label = tickLabelIn.value.trim() || 'INFORMASI KAMPUS';
      s.news.enableWpApi = wpEnableCb.checked;
      s.news.wpApiEndpoint = wpUrlIn.value.trim() || 'https://itpln.ac.id/wp-json/wp/v2/posts';
      s.news.limit = Math.max(1, Math.min(12, Number(wpLimitIn.value) || 6));
      s.refreshIntervalSeconds = Math.max(15, Number(refreshIn.value) || 60);

      const pickedCity = PRAYER_CITIES.find((c) => c.id === prayerCitySel.value) || PRAYER_CITIES[0];
      s.prayer = {
        enabled: prayerEnableCb.checked,
        cityId: pickedCity.id,
        cityName: pickedCity.name,
        lat: pickedCity.lat,
        lng: pickedCity.lng,
        adzanDurationMinutes: Math.max(1, Math.min(10, Number(prayerDurIn.value) || 3)),
        offsetMinutes: Math.max(-10, Math.min(10, Number(prayerOffsetIn.value) || 0))
      };

      commitDraft(true, 'Seluruh pengaturan berhasil disimpan ke draft lokal.');
      rerender();
    }
  }, [createIcon('checkCircle', 16), el('span', { text: 'Simpan Pengaturan' })]);

  const sideModeLabel = (mode) => {
    if (mode === 'news') return 'Berita';
    if (mode === 'instagram') return 'Instagram';
    if (mode === 'news_instagram_cycle') return 'Berita ↔ IG';
    if (mode === 'agenda_news_cycle') return 'Agenda ↔ Berita';
    if (mode === 'all_info_cycle') return 'Agenda ↔ Berita ↔ IG';
    if (mode === 'countdown_agenda') return 'Countdown+Agenda';
    return 'Agenda';
  };

  const describeScreenLayout = (sc) => {
    const p = sc.layoutPreset || 'inherit';
    const sm = (sc.sidePanelMode && sc.sidePanelMode !== 'inherit') ? sc.sidePanelMode : (s.layout.sidePanelMode || 'agenda');
    const smLabel = sideModeLabel(sm);
    const audioTag = sc.videoAudioEnabled ? ' • Audio' : '';

    if (p === 'media_focus') {
      const dur = sc.agendaSlideDuration || s.layout.agendaSlideDuration || 15;
      const intv = sc.agendaSlideInterval || s.layout.agendaSlideInterval || 60;
      return {
        text: sc.agendaAfterFullCycle
          ? `Fokus Media (1 Siklus) + ${smLabel} (${dur}d)${audioTag}`
          : `Fokus Media (${intv}d) + ${smLabel} (${dur}d)${audioTag}`,
        variant: 'navy'
      };
    }
    if (p === 'media_only') {
      return { text: `Multimedia Penuh 100%${audioTag}`, variant: 'blue' };
    }
    if (p === 'split') {
      const lw = Math.max(22, Math.min(60, Number(sc.leftColumnWidth || s.layout.leftColumnWidth || 40)));
      return { text: `Split ${smLabel} ${lw}% / Media ${100 - lw}%${audioTag}`, variant: 'toska' };
    }
    if (p === 'split_right') {
      const lw = Math.max(22, Math.min(60, Number(sc.leftColumnWidth || s.layout.leftColumnWidth || 40)));
      return { text: `Split Terbalik Media ${100 - lw}% / ${smLabel} ${lw}%${audioTag}`, variant: 'toska' };
    }
    if (p === 'triple_stack') {
      const lw = Math.max(22, Math.min(60, Number(sc.leftColumnWidth || s.layout.leftColumnWidth || 34)));
      return { text: `3-Zona Media ${100 - lw}% + Agenda & Berita${audioTag}`, variant: 'navy' };
    }
    if (p === 'agenda_news_split') {
      return { text: 'Papan Info: Agenda 50% / Berita 50%', variant: 'green' };
    }
    const customSideTag = (sc.sidePanelMode && sc.sidePanelMode !== 'inherit') ? ` (${smLabel})` : '';
    return { text: `Ikuti Default Utama${customSideTag}${audioTag}`, variant: 'slate' };
  };

  // --- SECTION MULTI-SCREEN ---
  const screensCard = el('div', { className: 'card p-5 space-y-3' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-2' }, [
      el('div', {}, [
        el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Konfigurasi Multiple Layar TV (#/tv?screen=...)' }),
        el('p', { className: 'text-xs text-[#52607A]', text: 'Setiap layar TV mengacu pada Layar Utama (Default), tetapi dapat diatur komposisi khusus (misal Lobby: Fokus Multimedia + Slide Agenda Singkat; Rektorat: Split 40/60).' })
      ]),
      el('button', {
        type: 'button', className: 'btn btn-primary btn-sm',
        onClick: () => openScreenModal(null, rerender)
      }, [createIcon('plus', 14), el('span', { text: 'Tambah Layar' })])
    ]),
    el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'ID Route' }),
        el('th', { text: 'Nama & Lokasi' }),
        el('th', { text: 'Komposisi Layar' }),
        el('th', { text: 'Filter Pimpinan' }),
        el('th', { text: 'Rotasi Layar Penuh' }),
        el('th', { text: 'Aksi' })
      ])),
      el('tbody', {}, (adminStore.draft.screens || []).map((sc) => {
        const lBadge = describeScreenLayout(sc);
        return el('tr', {}, [
          el('td', { className: 'font-mono text-xs font-bold text-[#035B71]', text: `#/tv?screen=${sc.id}` }),
          el('td', {}, [
            el('div', { className: 'font-bold text-[#172033]', text: sc.name }),
            el('div', { className: 'text-xs text-[#52607A]', text: sc.location || '-' })
          ]),
          el('td', {}, formatStatusChip(lBadge.text, lBadge.variant)),
          el('td', { className: 'text-xs', text: sc.leaderFilter?.length ? sc.leaderFilter.join(', ') : 'Semua Pimpinan' }),
          el('td', {}, formatStatusChip(sc.alwaysShowMainDashboard !== false ? 'Tetap Utama' : 'Rotasi Penuh', sc.alwaysShowMainDashboard !== false ? 'toska' : 'amber')),
          el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex gap-1.5' }, [
            el('button', {
              type: 'button', className: 'btn btn-outline btn-sm', title: 'Buka Preview Layar Ini',
              onClick: () => router.navigate('/tv', { screen: sc.id, preview: '1' })
            }, createIcon('tv', 14)),
            el('button', { type: 'button', className: 'btn btn-outline btn-sm', title: 'Edit', onClick: () => openScreenModal(sc, rerender) }, createIcon('edit', 14)),
            sc.id !== 'default'
              ? el('button', {
                  type: 'button', className: 'btn btn-danger btn-sm', title: 'Hapus',
                  onClick: async () => {
                    const ok = await confirmDialog({ title: 'Hapus Konfigurasi Layar?', message: `Hapus layar "${sc.name}"?`, confirmLabel: 'Hapus', danger: true });
                    if (!ok) return;
                    adminStore.draft.screens = adminStore.draft.screens.filter((x) => x.id !== sc.id);
                    commitDraft(true, 'Konfigurasi layar dihapus.');
                    rerender();
                  }
                }, createIcon('trash', 14))
              : null
          ]))
        ]);
      }))
    ]))
  ]);

  // --- SECTION COUNTDOWN EVENTS ---
  const eventsCard = el('div', { className: 'card p-5 space-y-3' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-2' }, [
      el('div', {}, [
        el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Countdown Event Kampus' }),
        el('p', { className: 'text-xs text-[#52607A]', text: 'Ditampilkan pada slide multimedia bertipe Countdown Event.' })
      ]),
      el('button', {
        type: 'button', className: 'btn btn-primary btn-sm',
        onClick: () => openEventModal(null, rerender)
      }, [createIcon('plus', 14), el('span', { text: 'Tambah Event' })])
    ]),
    el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Nama Event' }),
        el('th', { text: 'Waktu Target (WIB)' }),
        el('th', { text: 'Lokasi' }),
        el('th', { text: 'Status' }),
        el('th', { text: 'Aksi' })
      ])),
      el('tbody', {}, (adminStore.draft.events || []).map((ev) => el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'font-bold text-[#172033]', text: ev.title }),
          el('div', { className: 'text-xs text-[#52607A]', text: ev.subtitle || '-' })
        ]),
        el('td', { className: 'text-xs font-semibold tabular-nums', text: formatDateTimeWIB(ev.targetDate) }),
        el('td', { className: 'text-xs', text: ev.location || '-' }),
        el('td', {}, formatStatusChip(ev.active !== false ? 'Aktif' : 'Nonaktif', ev.active !== false ? 'green' : 'slate')),
        el('td', { className: 'whitespace-nowrap' }, el('div', { className: 'flex gap-1.5' }, [
          el('button', { type: 'button', className: 'btn btn-outline btn-sm', onClick: () => openEventModal(ev, rerender) }, createIcon('edit', 14)),
          el('button', {
            type: 'button', className: 'btn btn-danger btn-sm',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Hapus Event?', message: `Hapus "${ev.title}"?`, confirmLabel: 'Hapus', danger: true });
              if (!ok) return;
              adminStore.draft.events = adminStore.draft.events.filter((x) => x.id !== ev.id);
              commitDraft(true, 'Event dihapus.');
              rerender();
            }
          }, createIcon('trash', 14))
        ]))
      ])))
    ]))
  ]);

  return el('div', { className: 'space-y-5' }, [
    el('div', { className: 'card p-5 space-y-5' }, [
      el('div', { className: 'flex items-center justify-between border-b border-[#D9E2EC] pb-3' }, [
        el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Identitas, Tata Letak & Mode Tayangan TV' }),
        saveSettingsBtn
      ]),
      el('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-4' }, [
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Nama Institusi' }), instIn]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Judul TV Informasi' }), titleIn]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Path / URL Logo Resmi' }), logoIn]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Path / URL Default Poster' }), defPosterIn]),
        el('div', { className: 'md:col-span-2' }, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Repository GitHub (untuk tombol buka repo)' }), repoIn])
      ]),
      el('div', { className: 'border-t border-[#D9E2EC] pt-4' }, [
        el('h3', { className: 'text-sm font-extrabold text-[#035B71] mb-3', text: 'Komposisi Layar (Acuan Default) & Engine Agenda' }),
        el('div', { className: 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-3' }, [
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Mode Komposisi Default Layar Utama' }), defaultPresetSel]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Isi Panel Samping / Slide Info Default' }), defaultSideModeSel]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tampil Multimedia → Slide Info (dtk)' }), slideIntIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Durasi Slide Info Singkat (dtk)' }), slideDurIn])
        ]),
        el('div', { className: 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3' }, [
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Header (%)' }), headerHIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Footer (%)' }), footerHIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kolom Info (22-60%)' }), leftWIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Segera Dimulai (mnt)' }), soonIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Agenda/Halaman (3-5)' }), perPageIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Ganti Halaman (dtk)' }), pageSecIn])
        ]),
        el('div', { className: 'flex flex-wrap gap-6 mt-3' }, [
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [hideCompCb, el('span', { text: 'Sembunyikan agenda yang sudah selesai' })]),
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [mergeLeadCb, el('span', { text: 'Gabungkan agenda dengan beberapa pimpinan' })]),
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#035B71] cursor-pointer' }, [fallbackEmptyAgendaCb, el('span', { text: 'Jika agenda kosong, otomatis tampilkan Berita Website & Instagram (@itpln)' })]),
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#035B71] cursor-pointer' }, [defaultAudioCb, el('span', { text: 'Aktifkan suara video secara default (untuk TV Kiosk)' })])
        ])
      ]),
      el('div', { className: 'border-t border-[#D9E2EC] pt-4' }, [
        el('h3', { className: 'text-sm font-extrabold text-[#035B71] mb-2', text: 'Mode Tayangan Otomatis' }),
        el('label', { className: 'inline-flex items-center gap-2 text-sm font-bold text-[#035B71] bg-[#E8F5F7] px-3 py-2 rounded-lg cursor-pointer mb-3' }, [
          alwaysMainCb,
          el('span', { text: 'Selalu tampilkan Dashboard Utama (hanya multimedia kolom kanan berganti — Default)' })
        ]),
        el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' },
          modeControls.map((mc) => el('div', { className: 'rounded-lg border border-[#D9E2EC] p-3 flex items-center justify-between gap-2' }, [
            el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [mc.cb, el('span', { text: mc.label })]),
            el('div', { className: 'flex items-center gap-1 text-xs text-[#52607A]' }, [mc.dur, el('span', { text: 'dtk' })])
          ]))
        )
      ]),
      el('div', { className: 'border-t border-[#D9E2EC] pt-4' }, [
        el('h3', { className: 'text-sm font-extrabold text-[#035B71] mb-3', text: 'Running Text, Berita WP API, & Auto-Refresh' }),
        el('div', { className: 'grid grid-cols-1 md:grid-cols-4 gap-3' }, [
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Label Running Text' }), tickLabelIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Kecepatan Ticker (30-220 px/dtk)' }), tickSpeedIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Batas Berita WP API' }), wpLimitIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Interval Refresh JSON (dtk)' }), refreshIn])
        ]),
        el('div', { className: 'grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 items-center' }, [
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [wpEnableCb, el('span', { text: 'Aktifkan WordPress REST API itpln.ac.id' })]),
          el('div', { className: 'md:col-span-2' }, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Endpoint WordPress REST API' }), wpUrlIn])
        ])
      ]),
      el('div', { className: 'border-t border-[#D9E2EC] pt-4 space-y-3' }, [
        el('div', { className: 'flex flex-wrap items-center justify-between gap-2' }, [
          el('h3', { className: 'text-sm font-extrabold text-[#035B71] inline-flex items-center gap-1.5' }, [
            createIcon('moon', 15),
            el('span', { text: 'Jadwal Sholat Selanjutnya & Peringatan Adzan (Kanan Atas)' })
          ]),
          el('button', {
            type: 'button',
            className: 'btn btn-outline btn-sm',
            onClick: () => router.navigate('/tv', { preview: '1', screen: adminStore.previewState.screenId || 'default', testadzan: '1' })
          }, [createIcon('eye', 14), el('span', { text: 'Uji Tampilan Peringatan Adzan di TV' })])
        ]),
        el('div', { className: 'grid grid-cols-1 md:grid-cols-4 gap-3 items-end' }, [
          el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#035B71] cursor-pointer pb-2' }, [
            prayerEnableCb,
            el('span', { text: 'Tampilkan di Layar TV' })
          ]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Wilayah Jadwal Sholat' }), prayerCitySel]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Durasi Peringatan Adzan (menit)' }), prayerDurIn]),
          el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Koreksi Menit (-10 s/d +10)' }), prayerOffsetIn])
        ]),
        prayerTodayStrip
      ])
    ]),
    screensCard,
    eventsCard
  ]);
}

function openScreenModal(existing, rerender) {
  const isEdit = Boolean(existing);
  const globalLayout = adminStore.draft.settings?.layout || {};
  const st = existing ? deepClone(existing) : {
    id: '',
    name: '',
    location: '',
    layoutPreset: 'inherit',
    leftColumnWidth: globalLayout.leftColumnWidth || 40,
    agendaSlideInterval: globalLayout.agendaSlideInterval || 60,
    agendaSlideDuration: globalLayout.agendaSlideDuration || 15,
    leaderFilter: [],
    mediaIds: [],
    tickerIds: [],
    alwaysShowMainDashboard: true,
    active: true
  };

  const idIn = el('input', { type: 'text', className: 'form-input', value: st.id, placeholder: 'Misal: lobby, rektorat, akademik', disabled: isEdit && st.id === 'default' });
  const nameIn = el('input', { type: 'text', className: 'form-input', value: st.name, placeholder: 'Nama tampilan layar' });
  const locIn = el('input', { type: 'text', className: 'form-input', value: st.location || '', placeholder: 'Lokasi fisik TV' });
  const alwaysCb = el('input', { type: 'checkbox', checked: st.alwaysShowMainDashboard !== false });

  // Komposisi Layar Khusus Per-Screen (7 Variasi)
  const initialPreset = st.layoutPreset || 'inherit';
  const presetSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'inherit', text: 'Ikuti Layar Utama (Default)', selected: initialPreset === 'inherit' }),
    el('option', { value: 'split', text: 'Split 2 Kolom — Panel Info Kiri + Multimedia Kanan', selected: initialPreset === 'split' }),
    el('option', { value: 'split_right', text: 'Split 2 Kolom Terbalik — Multimedia Kiri + Panel Info Kanan', selected: initialPreset === 'split_right' }),
    el('option', { value: 'media_focus', text: 'Fokus Multimedia Penuh (100%) + Slide Info Singkat Bergantian', selected: initialPreset === 'media_focus' }),
    el('option', { value: 'media_only', text: 'Hanya Informasi & Multimedia Penuh (100%)', selected: initialPreset === 'media_only' }),
    el('option', { value: 'triple_stack', text: '3-Zona Broadcast — Multimedia Besar Kiri + Agenda & Berita Kanan', selected: initialPreset === 'triple_stack' }),
    el('option', { value: 'agenda_news_split', text: 'Papan Informasi 2 Kolom — Agenda Pimpinan Kiri + Berita Kampus Kanan', selected: initialPreset === 'agenda_news_split' })
  ]);

  // Pilihan Konten Panel Samping / Slide Info (Fleksibel per Lantai / TV)
  const initialSideMode = st.sidePanelMode || 'inherit';
  const sideModeSel = el('select', { className: 'form-select' }, [
    el('option', { value: 'inherit', text: 'Ikuti Default Layar Utama', selected: initialSideMode === 'inherit' }),
    el('option', { value: 'agenda', text: 'Agenda Pimpinan (otomatis Berita & IG jika kosong)', selected: initialSideMode === 'agenda' }),
    el('option', { value: 'all_info_cycle', text: 'Semua Info Bergantian (Agenda ↔ Berita Website ↔ Instagram)', selected: initialSideMode === 'all_info_cycle' }),
    el('option', { value: 'news_instagram_cycle', text: 'Berita Website (itpln.ac.id) ↔ Postingan Instagram (@itpln)', selected: initialSideMode === 'news_instagram_cycle' }),
    el('option', { value: 'news', text: 'Berita Website (itpln.ac.id / Manual)', selected: initialSideMode === 'news' }),
    el('option', { value: 'instagram', text: 'Postingan Instagram (@itpln)', selected: initialSideMode === 'instagram' }),
    el('option', { value: 'agenda_news_cycle', text: 'Agenda Pimpinan ↔ Berita Website', selected: initialSideMode === 'agenda_news_cycle' }),
    el('option', { value: 'countdown_agenda', text: 'Countdown Event + Agenda Pimpinan', selected: initialSideMode === 'countdown_agenda' })
  ]);
  const sideModeBox = el('div', { className: 'rounded-lg bg-slate-50 border border-[#D9E2EC] p-3 space-y-1.5' }, [
    el('label', { className: 'block text-xs font-bold text-[#035B71]', text: 'Isi Panel Pendamping / Slide Info Singkat' }),
    sideModeSel,
    el('p', {
      className: 'text-[11px] text-[#52607A]',
      text: 'Atur apakah layar ini menampilkan Agenda Pimpinan, Berita Website itpln.ac.id, Postingan Instagram @itpln, atau bergantian otomatis di antara ketiganya.'
    })
  ]);

  const initLeftW = Math.max(22, Math.min(60, Number(st.leftColumnWidth || globalLayout.leftColumnWidth || 30)));
  const splitRatioText = el('div', { className: 'text-xs font-bold text-[#035B71] tabular-nums' });
  const updateSplitRatioLabel = (v) => {
    const p = presetSel.value;
    if (p === 'split_right') {
      splitRatioText.textContent = `Multimedia Kiri ${100 - v}%  |  Panel Info Kanan ${v}%`;
    } else if (p === 'triple_stack') {
      splitRatioText.textContent = `Multimedia Kiri ${100 - v}%  |  Tumpukan Agenda & Berita Kanan ${v}%`;
    } else {
      splitRatioText.textContent = `Panel Info Kiri ${v}%  |  Informasi & Multimedia Kanan ${100 - v}%`;
    }
  };
  const splitRange = el('input', {
    type: 'range',
    min: '22',
    max: '60',
    step: '2',
    value: String(initLeftW),
    className: 'w-full accent-[#035B71] cursor-pointer',
    onInput: (e) => updateSplitRatioLabel(Number(e.target.value))
  });
  const splitConfigBox = el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3 space-y-2' }, [
    splitRatioText,
    splitRange,
    el('div', { className: 'flex justify-between text-[11px] text-[#4C6773]' }, [
      el('span', { text: 'Panel Info Ramping (22% / Media 78%)' }),
      el('span', { text: 'Panel Info Besar (60% / Media 40%)' })
    ])
  ]);

  const scIntervalIn = el('input', { type: 'number', min: '15', max: '3600', className: 'form-input', value: String(st.agendaSlideInterval || globalLayout.agendaSlideInterval || 60) });
  const scDurationIn = el('input', { type: 'number', min: '8', max: '180', className: 'form-input', value: String(st.agendaSlideDuration || globalLayout.agendaSlideDuration || 15) });
  const scFullCycleCb = el('input', { type: 'checkbox', checked: Boolean(st.agendaAfterFullCycle) });
  const focusConfigBox = el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3 space-y-2.5' }, [
    el('div', { className: 'text-xs font-bold text-[#035B71]', text: 'Pengaturan Rotasi Multimedia Penuh ↔ Slide Info Singkat' }),
    el('label', { className: 'inline-flex items-center gap-2 text-xs font-semibold text-[#035B71] cursor-pointer' }, [
      scFullCycleCb,
      el('span', { text: 'Selesaikan 1 siklus penuh playlist multimedia dulu sebelum pindah ke Slide Info (agar video tidak terpotong)' })
    ]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-[11px] font-bold text-[#52607A] mb-1', text: 'Durasi Multimedia Penuh (dtk, jika tidak 1 siklus)' }), scIntervalIn]),
      el('div', {}, [el('label', { className: 'block text-[11px] font-bold text-[#52607A] mb-1', text: 'Durasi Slide Info Singkat (dtk)' }), scDurationIn])
    ])
  ]);

  const screenAudioCb = el('input', {
    type: 'checkbox',
    checked: st.videoAudioEnabled !== undefined ? Boolean(st.videoAudioEnabled) : Boolean(globalLayout.videoAudioEnabled)
  });

  const syncPresetBoxes = () => {
    const val = presetSel.value;
    const usesWidth = val === 'split' || val === 'split_right' || val === 'triple_stack';
    const usesSideContent = val !== 'media_only';
    splitConfigBox.classList.toggle('hidden', !usesWidth);
    focusConfigBox.classList.toggle('hidden', val !== 'media_focus');
    sideModeBox.classList.toggle('hidden', !usesSideContent);
    updateSplitRatioLabel(Number(splitRange.value));
  };
  presetSel.addEventListener('change', syncPresetBoxes);
  syncPresetBoxes();

  const leaderCbs = LEADERS_LIST.map((l) => {
    const cb = el('input', { type: 'checkbox', checked: (st.leaderFilter || []).includes(l) });
    return { l, cb, node: el('label', { className: 'inline-flex items-center gap-1.5 text-xs bg-[#F3F6FA] border px-2 py-1 rounded cursor-pointer' }, [cb, el('span', { text: l })]) };
  });
  const existingDurs = st.mediaDurations || {};
  const mediaCbs = (adminStore.draft.media || []).map((m) => {
    const cb = el('input', { type: 'checkbox', checked: (st.mediaIds || []).includes(m.id) });
    const durOverrideIn = el('input', {
      type: 'number',
      min: '5',
      max: '3600',
      className: 'form-input py-1 px-2 text-xs w-24 tabular-nums',
      value: existingDurs[m.id] ? String(existingDurs[m.id]) : '',
      placeholder: ((m.type === 'video' && m.playUntilEnd !== false) || (m.type === 'youtube' && m.playUntilEnd)) ? 'Selesai' : `${m.duration || 15} dtk`,
      title: 'Kosongkan untuk mengikuti durasi bawaan media, atau isi detik khusus layar ini'
    });
    return {
      id: m.id,
      cb,
      durOverrideIn,
      node: el('div', { className: 'flex items-center justify-between gap-2 py-1 border-b border-slate-200/70 last:border-b-0' }, [
        el('label', { className: 'flex items-center gap-2 text-xs cursor-pointer min-w-0 flex-1' }, [
          cb,
          el('span', { className: 'truncate', text: `${m.title} (${m.type})` })
        ]),
        el('div', { className: 'flex items-center gap-1 flex-shrink-0' }, [
          durOverrideIn,
          el('span', { className: 'text-[11px] text-[#52607A]', text: 'dtk' })
        ])
      ])
    };
  });

  const close = openModal({
    title: isEdit ? `Edit Layar: ${st.name}` : 'Tambah Konfigurasi Layar TV',
    bodyNode: el('div', { className: 'space-y-3' }, [
      el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' }, [
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'ID Parameter URL (?screen=...) *' }), idIn]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Nama Layar *' }), nameIn])
      ]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Lokasi Fisik' }), locIn]),
      el('div', { className: 'space-y-2 pt-1' }, [
        el('label', { className: 'block text-xs font-bold text-[#035B71]', text: 'Komposisi Layar Khusus' }),
        presetSel,
        sideModeBox,
        splitConfigBox,
        focusConfigBox
      ]),
      el('div', {}, [
        el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Filter Pimpinan (kosong = tampilkan semua)' }),
        el('div', { className: 'flex flex-wrap gap-2' }, leaderCbs.map((x) => x.node))
      ]),
      el('div', {}, [
        el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Playlist Khusus Layar Ini (kosong = semua media aktif)' }),
        el('div', { className: 'max-h-36 overflow-y-auto border rounded-lg p-2 bg-slate-50 space-y-1' }, mediaCbs.map((x) => x.node))
      ]),
      el('div', { className: 'space-y-2 pt-1' }, [
        el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold text-[#035B71] cursor-pointer' }, [
          screenAudioCb,
          el('span', { text: 'Aktifkan suara video pada layar ini (untuk TV dengan speaker / Mode Kiosk)' })
        ]),
        el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer block' }, [
          alwaysCb,
          el('span', { text: 'Selalu tampilkan tampilan utama (nonaktifkan jika ingin rotasi Berita/Poster Fullscreen)' })
        ])
      ])
    ]),
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button', className: 'btn btn-primary', text: 'Simpan Layar',
        onClick: () => {
          const cleanId = idIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
          if (!cleanId || !nameIn.value.trim()) {
            showToast('ID dan Nama Layar wajib diisi.', 'error');
            return;
          }
          const mediaDurations = {};
          mediaCbs.forEach((x) => {
            const v = Number(x.durOverrideIn.value);
            if (Number.isFinite(v) && v >= 5) mediaDurations[x.id] = Math.min(3600, Math.round(v));
          });
          const updated = {
            ...st,
            id: cleanId,
            name: nameIn.value.trim(),
            location: locIn.value.trim(),
            layoutPreset: presetSel.value || 'inherit',
            sidePanelMode: sideModeSel.value || 'inherit',
            videoAudioEnabled: screenAudioCb.checked,
            leftColumnWidth: Math.max(22, Math.min(60, Number(splitRange.value) || 40)),
            agendaSlideInterval: Math.max(15, Number(scIntervalIn.value) || 60),
            agendaSlideDuration: Math.max(8, Number(scDurationIn.value) || 15),
            agendaAfterFullCycle: scFullCycleCb.checked,
            leaderFilter: leaderCbs.filter((x) => x.cb.checked).map((x) => x.l),
            mediaIds: mediaCbs.filter((x) => x.cb.checked).map((x) => x.id),
            mediaDurations,
            alwaysShowMainDashboard: alwaysCb.checked,
            active: true
          };
          if (isEdit) {
            const idx = adminStore.draft.screens.findIndex((s) => s.id === existing.id);
            if (idx >= 0) adminStore.draft.screens[idx] = updated;
          } else {
            if (adminStore.draft.screens.some((s) => s.id === cleanId)) {
              showToast('ID layar sudah digunakan.', 'error');
              return;
            }
            adminStore.draft.screens.push(updated);
          }
          commitDraft(true, 'Konfigurasi layar disimpan.');
          close();
          rerender();
        }
      })
    ]
  });
}

function openEventModal(existing, rerender) {
  const isEdit = Boolean(existing);
  const st = existing ? deepClone(existing) : {
    id: generateId('evt'),
    title: '',
    subtitle: '',
    targetDate: `${addDaysToDateStr(getNowWIB().dateStr, 14)}T08:00:00+07:00`,
    location: 'Kampus ITPLN',
    active: true,
    isDemo: false
  };

  const titleIn = el('input', { type: 'text', className: 'form-input', value: st.title, placeholder: 'Nama acara hitung mundur' });
  const subIn = el('input', { type: 'text', className: 'form-input', value: st.subtitle || '' });
  const dtVal = (st.targetDate || '').slice(0, 16);
  const initialDatePart = isValidDateStr(dtVal.slice(0, 10)) ? dtVal.slice(0, 10) : addDaysToDateStr(getNowWIB().dateStr, 14);
  const initialTimePart = isValidTimeStr(dtVal.slice(11, 16)) ? dtVal.slice(11, 16) : '08:00';
  const dateIn = el('input', { type: 'date', className: 'form-input', value: initialDatePart });
  const timeIn = el('input', { type: 'time', className: 'form-input', value: initialTimePart });
  const previewLabel = el('div', { className: 'text-xs font-semibold text-[#035B71] bg-[#E8F5F7] border border-[#B2E4E7] rounded-lg px-3 py-1.5' });
  const updateEventPreview = () => {
    const tFmt = isValidTimeStr(timeIn.value) ? timeIn.value.replace(':', '.') : '--.--';
    previewLabel.textContent = `Target Countdown: ${formatDateStrIndoLong(dateIn.value)} • ${tFmt} WIB`;
  };
  const daySel = createDaySelectSyncedWithDate(dateIn, updateEventPreview);
  timeIn.addEventListener('change', updateEventPreview);
  timeIn.addEventListener('input', updateEventPreview);
  updateEventPreview();

  const locIn = el('input', { type: 'text', className: 'form-input', value: st.location || '' });
  const actCb = el('input', { type: 'checkbox', checked: st.active !== false });

  const close = openModal({
    title: isEdit ? 'Edit Countdown Event' : 'Tambah Countdown Event',
    bodyNode: el('div', { className: 'space-y-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Nama Event *' }), titleIn]),
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Subjudul' }), subIn]),
      el('div', { className: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Hari *' }), daySel]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Tanggal Target *' }), dateIn]),
        el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Jam Target (WIB) *' }), timeIn])
      ]),
      previewLabel,
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Lokasi' }), locIn]),
      el('label', { className: 'inline-flex items-center gap-2 text-sm font-semibold cursor-pointer' }, [actCb, el('span', { text: 'Event aktif' })])
    ]),
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      el('button', {
        type: 'button', className: 'btn btn-primary', text: 'Simpan Event',
        onClick: () => {
          if (!titleIn.value.trim() || !isValidDateStr(dateIn.value) || !isValidTimeStr(timeIn.value)) {
            showToast('Nama event, hari/tanggal, dan jam target (WIB) wajib diisi.', 'error');
            return;
          }
          const updated = {
            ...st,
            title: titleIn.value.trim(),
            subtitle: subIn.value.trim(),
            targetDate: `${dateIn.value}T${timeIn.value}:00+07:00`,
            location: locIn.value.trim() || 'Kampus ITPLN',
            active: actCb.checked,
            isDemo: false
          };
          if (isEdit) {
            const idx = adminStore.draft.events.findIndex((e) => e.id === existing.id);
            if (idx >= 0) adminStore.draft.events[idx] = updated;
          } else {
            adminStore.draft.events.push(updated);
          }
          commitDraft(true, 'Countdown event disimpan.');
          close();
          rerender();
        }
      })
    ]
  });
}

/* ==========================================================================
   8. PREVIEW TV VIEW
   ========================================================================== */
function buildPreviewView({ rerender, router }) {
  const ps = adminStore.previewState;
  const screens = adminStore.draft.screens || [];
  const activeDataset = ps.source === 'draft' ? adminStore.draft : adminStore.published;
  const activeScreen = screens.find((sc) => sc.id === ps.screenId) || {};
  const activeTickers = selectActiveTickerItems(activeDataset?.announcements || [], activeScreen);
  const tickerPx = resolveTickerSpeedPxPerSec(activeDataset?.settings?.ticker || {});

  const query = ps.source === 'draft'
    ? `?preview=1&screen=${encodeURIComponent(ps.screenId)}`
    : `?screen=${encodeURIComponent(ps.screenId)}`;
  // Tambahkan cache-buster ?pv=... agar iframe selalu memuat draft terbaru tanpa cache browser
  const iframeSrc = `./index.html?pv=${Date.now()}#/tv${query}`;

  return el('div', { className: 'space-y-4' }, [
    el('div', { className: 'card p-4 flex flex-wrap items-center justify-between gap-3' }, [
      el('div', { className: 'flex flex-wrap items-center gap-3' }, [
        el('div', {}, [
          el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Pilih Layar TV' }),
          el('select', {
            className: 'form-select',
            onChange: (e) => { ps.screenId = e.target.value; rerender(); }
          }, screens.map((sc) => el('option', { value: sc.id, text: `${sc.name} (${sc.id})`, selected: ps.screenId === sc.id })))
        ]),
        el('div', {}, [
          el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Sumber Data Preview' }),
          el('select', {
            className: 'form-select',
            onChange: (e) => { ps.source = e.target.value; rerender(); }
          }, [
            el('option', { value: 'draft', text: 'Draft Lokal Admin (Sebelum Publikasi)', selected: ps.source === 'draft' }),
            el('option', { value: 'published', text: 'Data Terpublikasi (content.json)', selected: ps.source === 'published' })
          ])
        ])
      ]),
      el('div', { className: 'flex flex-wrap gap-2' }, [
        el('button', {
          type: 'button', className: 'btn btn-primary',
          onClick: () => router.navigate('/tv', ps.source === 'draft' ? { preview: '1', screen: ps.screenId } : { screen: ps.screenId })
        }, [createIcon('maximize', 16), el('span', { text: 'Buka Layar Penuh' })]),
        el('button', {
          type: 'button', className: 'btn btn-outline',
          onClick: () => rerender()
        }, [createIcon('refresh', 16), el('span', { text: 'Segarkan Preview' })])
      ])
    ]),
    el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] px-4 py-2.5 text-xs text-[#035B71] flex flex-wrap items-center justify-between gap-2' }, [
      el('span', {
        className: 'font-bold',
        text: ps.source === 'draft'
          ? `Sumber: Draft Lokal Admin • Running Text Aktif: ${activeTickers.length} item • Kecepatan: ${tickerPx} px/dtk`
          : `Sumber: Data Terpublikasi (content.json) • Running Text Aktif: ${activeTickers.length} item • Kecepatan: ${tickerPx} px/dtk`
      }),
      el('span', {
        text: ps.source === 'draft'
          ? 'Teks berstatus Nonaktif disembunyikan.'
          : 'Ubah ke "Draft Lokal Admin" untuk melihat perubahan yang belum di-export.'
      })
    ]),
    el('div', { className: 'card p-3 bg-[#022C38]' }, [
      el('div', { className: 'w-full aspect-video rounded-lg overflow-hidden border border-white/15 bg-black' },
        el('iframe', { src: iframeSrc, title: 'Preview TV Informasi ITPLN', className: 'w-full h-full border-0' })
      )
    ]),
    el('p', {
      className: 'text-xs text-[#52607A]',
      text: 'Catatan: Draft lokal tidak memengaruhi layar TV publik (#/tv). Untuk memublikasikan perubahan ke seluruh TV kampus, gunakan menu Import/Export & Publikasi.'
    })
  ]);
}

/* ==========================================================================
   MODAL 1-KLIK PUBLIKASI LANGSUNG KE GITHUB (GITHUB REST API)
   ========================================================================== */
function openGitHubPublishModal(rerender) {
  const initialRepoUrl = (adminStore.draft.settings?.githubRepoUrl &&
    adminStore.draft.settings.githubRepoUrl !== 'https://github.com/itpln-humas/itpln-tv-information')
    ? adminStore.draft.settings.githubRepoUrl
    : 'https://github.com/aldiwisnu/tv-informasi';
  const payloadPreview = prepareExportPayload(adminStore.draft, adminStore.published);

  const repoIn = el('input', {
    type: 'text',
    className: 'form-input',
    value: initialRepoUrl,
    placeholder: 'https://github.com/aldiwisnu/tv-informasi'
  });

  let showTok = false;
  const tokenIn = el('input', {
    type: 'password',
    className: 'form-input pr-10',
    value: getGitHubToken(),
    placeholder: 'Tempel GitHub Fine-Grained Token (github_pat_...)'
  });
  const toggleTokBtn = el('button', {
    type: 'button',
    className: 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4C6773] hover:text-[#035B71] p-1',
    'aria-label': 'Tampilkan token',
    onClick: () => {
      showTok = !showTok;
      tokenIn.type = showTok ? 'text' : 'password';
      toggleTokBtn.textContent = '';
      toggleTokBtn.appendChild(createIcon(showTok ? 'eyeOff' : 'eye', 16));
    }
  }, createIcon('eye', 16));

  const rememberCb = el('input', { type: 'checkbox', checked: isGitHubTokenRemembered() });
  const branchIn = el('input', { type: 'text', className: 'form-input', value: getGitHubBranch(), placeholder: 'main' });
  const msgIn = el('input', {
    type: 'text',
    className: 'form-input',
    value: `Update konten TV Informasi (v${payloadPreview.version}) via Panel Admin`,
    placeholder: 'Pesan commit GitHub'
  });

  const statusBox = el('div', { className: 'hidden rounded-lg p-3 text-xs font-semibold' });

  const publishBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: 'Publikasikan ke GitHub Sekarang',
    onClick: async () => {
      const cleanRepoUrl = repoIn.value.trim();
      const parsed = parseGitHubRepoUrl(cleanRepoUrl);
      if (!parsed) {
        statusBox.className = 'rounded-lg p-3 text-xs font-semibold bg-red-50 border border-red-200 text-red-800';
        statusBox.textContent = 'URL Repository GitHub belum valid (contoh: https://github.com/aldiwisnu/tv-informasi).';
        return;
      }
      const token = tokenIn.value.trim();
      const branch = branchIn.value.trim() || 'main';
      if (!token) {
        statusBox.className = 'rounded-lg p-3 text-xs font-semibold bg-amber-50 border border-amber-200 text-amber-900';
        statusBox.textContent = 'Masukkan GitHub Fine-Grained Token Anda terlebih dahulu.';
        return;
      }

      adminStore.draft.settings.githubRepoUrl = cleanRepoUrl;
      payloadPreview.settings.githubRepoUrl = cleanRepoUrl;
      setGitHubToken(token, rememberCb.checked);
      setGitHubBranch(branch);

      publishBtn.disabled = true;
      publishBtn.textContent = 'Mengirim commit ke GitHub...';
      statusBox.className = 'rounded-lg p-3 text-xs font-semibold bg-sky-50 border border-sky-200 text-sky-900';
      statusBox.textContent = `Menyimpan data/content.json (v${payloadPreview.version}) ke ${parsed.owner}/${parsed.repo} (${branch})...`;

      try {
        const res = await publishContentJsonToGitHub({
          owner: parsed.owner,
          repo: parsed.repo,
          branch,
          token,
          payload: payloadPreview,
          commitMessage: msgIn.value.trim()
        });

        // Sinkronkan state lokal agar badge langsung berubah hijau "Sinkron dengan Published"
        adminStore.published = normalizeContentData(payloadPreview);
        adminStore.draft = initDraftFromPublished(adminStore.published);
        adminStore.loadedAt = new Date().toISOString();
        adminStore.ghTestResult = {
          ok: true,
          message: `Berhasil dipublikasikan ke ${parsed.owner}/${parsed.repo} (v${res.version}). GitHub Pages sedang deploy (±1–2 mnt).`,
          testedAt: new Date().toISOString()
        };

        showToast(`Berhasil dipublikasikan ke GitHub (v${res.version})! GitHub Pages sedang deploy (±1–2 mnt).`, 'success', 6000);
        close();
        rerender();
      } catch (err) {
        statusBox.className = 'rounded-lg p-3 text-xs font-semibold bg-red-50 border border-red-200 text-red-800';
        statusBox.textContent = `Gagal publikasi ke GitHub: ${err.message}`;
        showToast(`Gagal publikasi: ${err.message}`, 'error', 5000);
      } finally {
        publishBtn.disabled = false;
        publishBtn.textContent = 'Publikasikan ke GitHub Sekarang';
      }
    }
  });

  const body = el('div', { className: 'space-y-3.5' }, [
    el('div', { className: 'rounded-lg bg-[#E8F5F7] border border-[#B2E4E7] p-3 text-xs text-[#035B71] space-y-1' }, [
      el('div', { className: 'font-bold', text: `Versi yang akan dipublikasikan: v${payloadPreview.version} (file: data/content.json)` }),
      el('div', { text: 'Token tidak pernah disimpan ke source code atau content.json. Centang "Ingat di browser ini" jika menggunakan PC Humas pribadi agar tidak perlu menempel token lagi.' })
    ]),
    statusBox,
    el('div', {}, [
      el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Repository GitHub *' }),
      repoIn
    ]),
    el('div', {}, [
      el('div', { className: 'flex items-center justify-between mb-1' }, [
        el('label', { className: 'text-xs font-bold text-[#52607A]', text: 'GitHub Fine-Grained Token (PAT) *' }),
        el('a', {
          href: 'https://github.com/settings/personal-access-tokens/new',
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'text-xs font-bold text-[#035B71] hover:underline',
          text: 'Buat Token di GitHub →'
        })
      ]),
      el('div', { className: 'relative' }, [tokenIn, toggleTokBtn]),
      el('label', { className: 'inline-flex items-center gap-2 text-xs font-semibold text-[#035B71] mt-2 cursor-pointer' }, [
        rememberCb,
        el('span', { text: 'Ingat token di browser komputer ini (hanya lokal, tidak masuk GitHub)' })
      ])
    ]),
    el('div', { className: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
      el('div', {}, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Branch' }), branchIn]),
      el('div', { className: 'sm:col-span-2' }, [el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Pesan Commit' }), msgIn])
    ])
  ]);

  const close = openModal({
    title: 'Publikasikan Langsung ke GitHub (1 Klik)',
    bodyNode: body,
    maxWidth: '580px',
    footerNodes: [
      el('button', { type: 'button', className: 'btn btn-outline', text: 'Batal', onClick: () => close() }),
      publishBtn
    ]
  });
}

/* ==========================================================================
   9. IMPORT / EXPORT, BACKUP & PANDUAN PUBLIKASI GITHUB VIEW
   ========================================================================== */
function buildBackupPublishView({ rerender, router }) {
  const isDirty = hasUnpublishedChanges(adminStore.draft, adminStore.published);
  const backup = loadLocalBackup();
  const repoUrl = (isSafeMediaUrl(adminStore.draft.settings?.githubRepoUrl) &&
    adminStore.draft.settings.githubRepoUrl !== 'https://github.com/itpln-humas/itpln-tv-information')
    ? adminStore.draft.settings.githubRepoUrl
    : 'https://github.com/aldiwisnu/tv-informasi';
  const parsedRepo = parseGitHubRepoUrl(repoUrl);
  const ghConnected = hasGitHubToken();
  const ghRemembered = isGitHubTokenRemembered();

  // --- KARTU 1-KLIK PUBLIKASI GITHUB API ---
  const repoInput = el('input', {
    type: 'text',
    className: 'form-input',
    value: repoUrl,
    placeholder: 'https://github.com/aldiwisnu/tv-informasi'
  });

  let showPat = false;
  const patInput = el('input', {
    type: 'password',
    className: 'form-input pr-10',
    value: getGitHubToken(),
    placeholder: 'github_pat_... (Fine-Grained Token khusus repo ini)'
  });
  const togglePatBtn = el('button', {
    type: 'button',
    className: 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4C6773] hover:text-[#035B71] p-1',
    'aria-label': 'Tampilkan token',
    onClick: () => {
      showPat = !showPat;
      patInput.type = showPat ? 'text' : 'password';
      togglePatBtn.textContent = '';
      togglePatBtn.appendChild(createIcon(showPat ? 'eyeOff' : 'eye', 16));
    }
  }, createIcon('eye', 16));
  const rememberPatCb = el('input', { type: 'checkbox', checked: ghRemembered });
  const branchInput = el('input', { type: 'text', className: 'form-input', value: getGitHubBranch(), placeholder: 'main' });

  const ghResultBanner = adminStore.ghTestResult
    ? el('div', {
        className: `rounded-lg p-3 text-xs font-semibold ${adminStore.ghTestResult.ok ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-red-50 border border-red-200 text-red-800'}`
      }, `${adminStore.ghTestResult.ok ? 'Berhasil: ' : 'Gagal: '}${adminStore.ghTestResult.message} (${formatDateTimeWIB(adminStore.ghTestResult.testedAt)})`)
    : null;

  const githubDirectCard = el('div', { className: 'card p-5 space-y-4 border-[#00B6B9]' }, [
    el('div', { className: 'flex flex-wrap items-center justify-between gap-3 border-b border-[#D9E2EC] pb-3' }, [
      el('div', {}, [
        el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Publikasi Otomatis 1-Klik ke GitHub (GitHub API)' }),
        el('p', {
          className: 'text-xs text-[#52607A]',
          text: parsedRepo
            ? `Target aktif: ${parsedRepo.owner}/${parsedRepo.repo} • Commit langsung data/content.json & upload poster dari browser tanpa backend.`
            : 'Masukkan URL Repository GitHub tujuan di bawah ini.'
        })
      ]),
      ghConnected
        ? formatStatusChip(ghRemembered ? 'Token Tersimpan di Browser Ini' : 'Token Terhubung di Sesi Ini', 'green')
        : formatStatusChip('Token Belum Terhubung', 'slate')
    ]),
    el('div', { className: 'grid grid-cols-1 md:grid-cols-4 gap-3 items-end' }, [
      el('div', { className: 'md:col-span-3' }, [
        el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'URL Repository GitHub Tujuan *' }),
        repoInput
      ]),
      el('div', {}, [
        el('label', { className: 'block text-xs font-bold text-[#52607A] mb-1', text: 'Branch' }),
        branchInput
      ])
    ]),
    el('div', {}, [
      el('div', { className: 'flex items-center justify-between mb-1' }, [
        el('label', { className: 'text-xs font-bold text-[#52607A]', text: 'Fine-Grained Personal Access Token (tidak pernah masuk ke source code / GitHub)' }),
        el('a', {
          href: 'https://github.com/settings/personal-access-tokens/new',
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'text-xs font-bold text-[#035B71] hover:underline',
          text: 'Buat Token di GitHub →'
        })
      ]),
      el('div', { className: 'relative' }, [patInput, togglePatBtn]),
      el('label', { className: 'inline-flex items-center gap-2 text-xs font-semibold text-[#035B71] mt-2 cursor-pointer' }, [
        rememberPatCb,
        el('span', { text: 'Ingat token di browser komputer ini (khusus PC Humas agar tidak perlu input ulang)' })
      ])
    ]),
    ghResultBanner,
    el('div', { className: 'flex flex-wrap gap-2.5' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => {
          const cleanRepo = repoInput.value.trim();
          if (cleanRepo) {
            adminStore.draft.settings.githubRepoUrl = cleanRepo;
            commitDraft(false);
          }
          if (patInput.value.trim()) setGitHubToken(patInput.value.trim(), rememberPatCb.checked);
          setGitHubBranch(branchInput.value.trim() || 'main');
          openGitHubPublishModal(rerender);
        }
      }, [createIcon('upload', 16), el('span', { text: 'Publikasikan content.json ke GitHub (1 Klik)' })]),
      el('button', {
        type: 'button',
        className: 'btn btn-outline',
        onClick: async () => {
          const cleanRepo = repoInput.value.trim();
          const parsedTarget = parseGitHubRepoUrl(cleanRepo);
          const tok = patInput.value.trim();
          const br = branchInput.value.trim() || 'main';
          if (!parsedTarget) {
            showToast('URL Repository GitHub belum valid (contoh: https://github.com/aldiwisnu/tv-informasi).', 'error');
            return;
          }
          if (!tok) {
            showToast('Masukkan token GitHub terlebih dahulu.', 'warning');
            return;
          }
          adminStore.draft.settings.githubRepoUrl = cleanRepo;
          commitDraft(false);
          setGitHubToken(tok, rememberPatCb.checked);
          setGitHubBranch(br);
          showToast(`Menguji koneksi ke ${parsedTarget.owner}/${parsedTarget.repo}...`, 'info');
          const res = await testGitHubConnection({ owner: parsedTarget.owner, repo: parsedTarget.repo, token: tok });
          adminStore.ghTestResult = {
            ok: res.ok,
            message: res.ok ? `${res.message} Siap untuk 1-klik publish & upload poster.` : res.message,
            testedAt: new Date().toISOString()
          };
          if (res.ok) {
            showToast(`Koneksi sukses ke ${res.fullName}!`, 'success', 4500);
          } else {
            showToast(res.message, 'error', 5000);
          }
          rerender();
        }
      }, [createIcon('shield', 16), el('span', { text: 'Simpan Token & Uji Koneksi' })]),
      ghConnected
        ? el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'Hapus Token',
            onClick: () => {
              clearGitHubToken(true);
              adminStore.ghTestResult = null;
              showToast('Token GitHub dihapus dari browser ini.', 'info');
              rerender();
            }
          })
        : null
    ]),
    el('div', { className: 'rounded-lg bg-[#F2F7F9] border border-[#D2E3E8] p-3 text-xs text-[#4C6773] space-y-1' }, [
      el('div', { className: 'font-bold text-[#035B71]', text: 'Cara Membuat Token Aman (Hanya 1 Kali di GitHub):' }),
      el('div', { text: '1. Klik "Buat Token di GitHub" di atas → beri nama (misal: TV-Informasi-Humas) → pilih masa berlaku.' }),
      el('div', { text: '2. Pada "Repository access", pilih "Only select repositories" → centang hanya repo tv-informasi.' }),
      el('div', { text: '3. Buka "Permissions → Repository permissions" → ubah "Contents" menjadi "Read and write" → klik Generate token.' }),
      el('div', { text: '4. Tempel token di atas lalu centang "Ingat token di browser komputer ini" jika memakai komputer pribadi Humas.' })
    ])
  ]);

  const importStatusEl = el('div', { className: 'hidden rounded-lg p-3 text-xs font-semibold' });

  const fileInput = el('input', {
    type: 'file',
    accept: '.json,application/json',
    className: 'hidden',
    onChange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const check = validateContentSchema(parsed);
        if (!check.valid) {
          importStatusEl.className = 'rounded-lg p-3 text-xs font-semibold bg-red-50 border border-red-200 text-red-800';
          importStatusEl.textContent = `Import ditolak — Struktur JSON tidak valid: ${check.errors.slice(0, 4).join(' | ')}`;
          showToast('File JSON ditolak karena struktur tidak valid.', 'error', 4500);
          return;
        }
        adminStore.draft = saveAdminDraft(normalizeContentData(parsed));
        importStatusEl.className = 'rounded-lg p-3 text-xs font-semibold bg-emerald-50 border border-emerald-200 text-emerald-800';
        importStatusEl.textContent = `Berhasil mengimpor "${file.name}" (v${parsed.version}) ke draft lokal.`;
        showToast('Import content.json berhasil diterapkan ke draft.', 'success');
        rerender();
      } catch (err) {
        importStatusEl.className = 'rounded-lg p-3 text-xs font-semibold bg-red-50 border border-red-200 text-red-800';
        importStatusEl.textContent = `Gagal membaca file JSON: ${err.message}`;
        showToast('Gagal mem-parsing file JSON.', 'error');
      } finally {
        e.target.value = '';
      }
    }
  });

  const publishSteps = [
    'Simpan seluruh perubahan konten Anda di Panel Admin (tersimpan aman sebagai Draft Lokal).',
    'Buka menu Preview TV untuk memastikan tampilan agenda, poster, video, dan running text sudah rapi.',
    'Cara Otomatis (1 Klik): Gunakan panel "Publikasi Otomatis 1-Klik ke GitHub" di atas untuk langsung memperbarui data/content.json ke GitHub.',
    'Cara Manual (Cadangan): Klik "Export content.json", lalu ganti file data/content.json di repository GitHub dan lakukan Commit.',
    'Tunggu GitHub Pages selesai melakukan deployment (±1–2 menit). Seluruh TV Informasi akan mengambil data baru secara otomatis dalam 60 detik tanpa perlu reload manual.'
  ];

  return el('div', { className: 'space-y-5' }, [
    githubDirectCard,
    el('div', { className: 'card p-5 space-y-4' }, [
      el('div', { className: 'flex flex-wrap items-center justify-between gap-3 border-b border-[#D9E2EC] pb-3' }, [
        el('div', {}, [
          el('h2', { className: 'text-base font-extrabold text-[#035B71]', text: 'Export / Import Manual & Alur Publikasi GitHub Pages' }),
          el('p', { className: 'text-xs text-[#52607A]', text: 'Tetap tersedia sebagai alternatif manual tanpa token apabila dibutuhkan.' })
        ]),
        isDirty ? formatStatusChip('Draft Siap Dipublikasikan', 'amber') : formatStatusChip('Tidak Ada Perubahan Tertunda', 'green')
      ]),
      el('ol', { className: 'list-decimal pl-5 space-y-1.5 text-sm text-[#172033]' },
        publishSteps.map((s) => el('li', { text: s }))
      ),
      el('div', { className: 'flex flex-wrap gap-2.5 pt-2' }, [
        el('button', {
          type: 'button', className: 'btn btn-primary',
          onClick: () => { commitDraft(true, 'Draft lokal disimpan.'); rerender(); }
        }, [createIcon('checkCircle', 16), el('span', { text: 'Simpan Draft' })]),
        el('button', {
          type: 'button', className: 'btn btn-outline',
          onClick: () => router.navigate('/admin/preview')
        }, [createIcon('tv', 16), el('span', { text: 'Preview TV' })]),
        el('button', {
          type: 'button', className: 'btn btn-toska',
          onClick: () => {
            const payload = prepareExportPayload(adminStore.draft, adminStore.published);
            downloadJsonFile(payload, 'content.json');
            showToast(`Berhasil mengunduh content.json (v${payload.version}).`, 'success');
          }
        }, [createIcon('download', 16), el('span', { text: 'Export content.json' })]),
        el('button', {
          type: 'button', className: 'btn btn-outline',
          onClick: () => fileInput.click()
        }, [createIcon('upload', 16), el('span', { text: 'Import content.json' })]),
        el('a', {
          href: repoUrl, target: '_blank', rel: 'noopener noreferrer', className: 'btn btn-outline'
        }, [createIcon('externalLink', 16), el('span', { text: 'Buka Repository GitHub' })]),
        el('button', {
          type: 'button', className: 'btn btn-outline',
          onClick: async () => {
            try {
              await ensureAdminData(true);
              showToast(`Data terpublikasi dimuat ulang (v${adminStore.published.version}).`, 'success');
              rerender();
            } catch (err) {
              showToast(`Gagal memuat ulang: ${err.message}`, 'error');
            }
          }
        }, [createIcon('refresh', 16), el('span', { text: 'Muat Ulang Data Terpublikasi' })])
      ]),
      fileInput,
      importStatusEl
    ]),
    el('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-4' }, [
      el('div', { className: 'card p-5 space-y-3' }, [
        el('h3', { className: 'text-sm font-extrabold text-[#035B71]', text: 'Backup & Restore Lokal' }),
        el('p', {
          className: 'text-xs text-[#52607A]',
          text: backup
            ? `Cadangan lokal terakhir tersimpan pada ${formatDateTimeWIB(backup.backedUpAt)} (v${backup.data.version}).`
            : 'Belum ada cadangan lokal di browser ini.'
        }),
        el('div', { className: 'flex flex-wrap gap-2' }, [
          el('button', {
            type: 'button', className: 'btn btn-outline btn-sm',
            onClick: () => {
              saveLocalBackup(adminStore.draft);
              downloadJsonFile(adminStore.draft, `backup-itpln-tv-${getNowWIB().dateStr}.json`);
              showToast('Backup JSON disimpan lokal dan diunduh.', 'success');
              rerender();
            }
          }, [createIcon('download', 14), el('span', { text: 'Buat Backup JSON' })]),
          el('button', {
            type: 'button', className: 'btn btn-outline btn-sm', disabled: !backup,
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Pulihkan Cadangan Lokal?',
                message: 'Draft saat ini akan diganti dengan data dari backup lokal terakhir.',
                confirmLabel: 'Restore Backup'
              });
              if (!ok) return;
              const b = loadLocalBackup();
              if (!b) return;
              adminStore.draft = saveAdminDraft(b.data);
              showToast('Draft berhasil dipulihkan dari backup lokal.', 'success');
              rerender();
            }
          }, [createIcon('refresh', 14), el('span', { text: 'Restore Backup Lokal' })])
        ])
      ]),
      el('div', { className: 'card p-5 space-y-3 border-red-200' }, [
        el('h3', { className: 'text-sm font-extrabold text-red-700', text: 'Reset Draft Lokal' }),
        el('p', {
          className: 'text-xs text-[#52607A]',
          text: 'Batalkan seluruh perubahan lokal yang belum dipublikasikan dan kembalikan draft agar sama persis dengan file content.json terpublikasi.'
        }),
        el('button', {
          type: 'button', className: 'btn btn-danger btn-sm',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Reset Draft Lokal?',
              message: 'Semua perubahan yang belum Anda export akan dihapus dan diganti dengan data terpublikasi saat ini.',
              confirmLabel: 'Ya, Reset Draft',
              danger: true
            });
            if (!ok) return;
            clearAdminDraft();
            await ensureAdminData(true);
            adminStore.draft = initDraftFromPublished(adminStore.published);
            showToast('Draft berhasil direset ke versi terpublikasi.', 'success');
            rerender();
          }
        }, [createIcon('trash', 14), el('span', { text: 'Reset Draft ke Versi Terpublikasi' })])
      ])
    ])
  ]);
}
