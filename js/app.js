/**
 * app.js
 * Entry point utama ITPLN Digital Information Display 2.0 (ES Module).
 * Menghubungkan HashRouter, route guard autentikasi, tampilan TV, Login,
 * Panel Admin, serta error boundary agar layar TV tidak pernah putih saat error.
 */

import { renderAdminApp } from './admin.js';
import { isAuthenticated, renderLoginPage } from './auth.js';
import { renderTVDashboard } from './dashboard.js';
import { HashRouter } from './router.js';
import { createIcon, el } from './utils.js';

const mountEl = document.getElementById('app');

function renderFriendlyError(err, route) {
  console.error('[App ErrorBoundary]', err);
  if (!mountEl) return;
  const isTv = !route || route.path === '/tv';
  mountEl.textContent = '';
  mountEl.appendChild(
    el('div', { className: 'boot-loader' }, [
      createIcon('alertTriangle', 48),
      el('div', { className: 'boot-title', text: 'Gangguan Sementara pada Tampilan' }),
      el('div', {
        className: 'boot-subtitle',
        text: isTv
          ? 'Sistem akan mencoba memuat ulang layar informasi secara otomatis.'
          : 'Terjadi kendala saat membuka halaman. Silakan muat ulang atau kembali ke layar utama.'
      }),
      el('div', { className: 'flex gap-3 mt-4' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-toska',
          text: 'Muat Ulang',
          onClick: () => window.location.reload()
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-outline',
          text: 'Ke Layar TV',
          onClick: () => { window.location.hash = '#/tv'; }
        })
      ])
    ])
  );
}

const adminRouteHandler = (ctx) => renderAdminApp(ctx);

const router = new HashRouter({
  mountEl,
  defaultRoute: '/tv',
  beforeEach(parsed) {
    if (parsed.path.startsWith('/admin') && !isAuthenticated()) {
      return {
        path: '/login',
        params: { redirect: parsed.path }
      };
    }
    return null;
  },
  onError: renderFriendlyError,
  routes: {
    '/tv': renderTVDashboard,
    '/login': renderLoginPage,
    '/admin': adminRouteHandler,
    '/admin/agenda': adminRouteHandler,
    '/admin/media': adminRouteHandler,
    '/admin/live': adminRouteHandler,
    '/admin/news': adminRouteHandler,
    '/admin/ticker': adminRouteHandler,
    '/admin/announcements': adminRouteHandler,
    '/admin/settings': adminRouteHandler,
    '/admin/preview': adminRouteHandler,
    '/admin/backup': adminRouteHandler
  }
});

// Tangkap error tak terduga agar tidak menampilkan stack trace ke audiens
window.addEventListener('unhandledrejection', (event) => {
  console.error('[UnhandledRejection]', event.reason);
});

router.start();
