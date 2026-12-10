/**
 * news.js
 * Integrasi berita resmi dari WordPress REST API https://itpln.ac.id/wp-json/wp/v2/posts
 * dengan sanitasi teks aman (tanpa innerHTML) dan fallback otomatis ke berita manual
 * dari ./data/content.json apabila API diblokir CORS, offline, atau gagal merespons.
 */

import { createIcon, el, formatDateStrIndo, isSafeMediaUrl, stripHtmlToText } from './utils.js';

const DEFAULT_FALLBACK_IMG = './assets/images/news-placeholder.svg';

/**
 * Memetakan berita manual dari content.json ke format standar aplikasi.
 */
export function normalizeManualNews(manualNewsList = []) {
  return (manualNewsList || [])
    .filter((n) => n && n.active !== false)
    .map((n) => ({
      id: n.id,
      title: n.title || 'Berita Kampus ITPLN',
      date: n.date || '',
      dateFormatted: formatDateStrIndo(n.date),
      summary: n.summary || '',
      image: isSafeMediaUrl(n.image) ? n.image : DEFAULT_FALLBACK_IMG,
      url: isSafeMediaUrl(n.url) ? n.url : 'https://itpln.ac.id/news.html/',
      category: n.category || 'Berita Kampus',
      source: 'manual',
      isDemo: Boolean(n.isDemo)
    }));
}

/**
 * Mengambil berita terbaru dari WordPress REST API ITPLN.
 * Menggunakan timeout AbortController agar tidak menggantung jika koneksi lambat.
 */
export async function fetchWordPressNews({
  endpoint = 'https://itpln.ac.id/wp-json/wp/v2/posts',
  limit = 6,
  timeoutMs = 10000,
  externalSignal = null
} = {}) {
  if (!isSafeMediaUrl(endpoint)) {
    throw new Error('Endpoint WordPress API tidak valid.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const safeLimit = Math.max(1, Math.min(12, Number(limit) || 6));
    const sep = endpoint.includes('?') ? '&' : '?';
    const url = `${endpoint}${sep}per_page=${safeLimit}&_embed=1`;

    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error(`WP REST API HTTP ${res.status}`);
    }

    const posts = await res.json();
    if (!Array.isArray(posts) || posts.length === 0) {
      throw new Error('WP REST API mengembalikan daftar kosong.');
    }

    return posts.map((post) => {
      const embeddedMedia = post?._embedded?.['wp:featuredmedia']?.[0]?.source_url || '';
      const dateIso = typeof post?.date === 'string' ? post.date.slice(0, 10) : '';
      const rawTitle = post?.title?.rendered || 'Berita ITPLN';
      const rawExcerpt = post?.excerpt?.rendered || '';

      return {
        id: `wp-${post.id}`,
        title: stripHtmlToText(rawTitle),
        date: dateIso,
        dateFormatted: formatDateStrIndo(dateIso),
        summary: stripHtmlToText(rawExcerpt),
        image: isSafeMediaUrl(embeddedMedia) ? embeddedMedia : DEFAULT_FALLBACK_IMG,
        url: isSafeMediaUrl(post?.link) ? post.link : 'https://itpln.ac.id/news.html/',
        category: 'Berita Resmi ITPLN',
        source: 'wordpress',
        isDemo: false
      };
    });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Manager berita untuk TV: mencoba WP API bila diaktifkan, otomatis fallback ke berita manual,
 * serta melakukan refresh berkala tanpa mengganggu tampilan.
 */
export class NewsFeedManager {
  constructor({ newsSettings = {}, manualNews = [], onUpdate = null }) {
    this.newsSettings = newsSettings;
    this.manualNews = manualNews;
    this.onUpdate = onUpdate;
    this.items = normalizeManualNews(manualNews);
    this.activeSource = 'manual';
    this.lastError = null;
    this.refreshTimer = null;
    this.abortCtrl = null;
    this.destroyed = false;
  }

  async start() {
    await this.refresh();
    const minutes = Math.max(5, Number(this.newsSettings?.refreshIntervalMinutes || 15));
    this.refreshTimer = window.setInterval(() => {
      this.refresh();
    }, minutes * 60 * 1000);
  }

  updateConfig({ newsSettings, manualNews }) {
    this.newsSettings = newsSettings || this.newsSettings;
    this.manualNews = manualNews || [];
    if (this.activeSource === 'manual' || !this.newsSettings?.enableWpApi) {
      this.items = normalizeManualNews(this.manualNews);
      if (typeof this.onUpdate === 'function') this.onUpdate(this.items, this.activeSource);
    }
  }

  async refresh() {
    if (this.destroyed) return this.items;
    const fallbackItems = normalizeManualNews(this.manualNews);

    if (!this.newsSettings?.enableWpApi) {
      this.items = fallbackItems;
      this.activeSource = 'manual';
      this.lastError = null;
      if (typeof this.onUpdate === 'function') this.onUpdate(this.items, this.activeSource);
      return this.items;
    }

    try {
      if (this.abortCtrl) this.abortCtrl.abort();
      this.abortCtrl = new AbortController();
      const wpItems = await fetchWordPressNews({
        endpoint: this.newsSettings.wpApiEndpoint || 'https://itpln.ac.id/wp-json/wp/v2/posts',
        limit: this.newsSettings.limit || 6,
        externalSignal: this.abortCtrl.signal
      });
      if (this.destroyed) return this.items;
      this.items = wpItems;
      this.activeSource = 'wordpress';
      this.lastError = null;
    } catch (err) {
      if (this.destroyed) return this.items;
      this.items = fallbackItems;
      this.activeSource = 'manual';
      this.lastError = err?.message || 'Gagal memuat WP API';
    }

    if (typeof this.onUpdate === 'function') {
      this.onUpdate(this.items, this.activeSource);
    }
    return this.items;
  }

  getItems() {
    return this.items;
  }

  destroy() {
    this.destroyed = true;
    if (this.abortCtrl) this.abortCtrl.abort();
    if (this.refreshTimer) window.clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }
}

/**
 * Controller Panel Berita Kampus untuk kolom samping Split / 3-Zona Broadcast / Papan Informasi.
 * Menampilkan kartu berita terbaru (live WP API itpln.ac.id + fallback manual) dengan auto-pagination.
 */
export class NewsSidebarController {
  constructor({ mountEl, getNewsItems, getSource = () => 'manual', settings = {}, compact = false, maxItemsOverride = 0 }) {
    this.mountEl = mountEl;
    this.getNewsItems = getNewsItems || (() => []);
    this.getSource = getSource;
    this.settings = settings || {};
    this.compact = Boolean(compact);
    this.maxItemsOverride = Number(maxItemsOverride) || 0;
    this.pageIndex = 0;
    this.pageTimer = null;
  }

  start() {
    this.render();
    const intervalSec = Math.max(6, Number(this.settings?.agenda?.pageIntervalSeconds || 10));
    this.pageTimer = window.setInterval(() => {
      const items = this.getNewsItems() || [];
      const perPage = this._getPerPage();
      const totalPages = Math.max(1, Math.ceil(items.length / perPage));
      if (totalPages > 1) {
        this.pageIndex = (this.pageIndex + 1) % totalPages;
        this.render();
      }
    }, intervalSec * 1000);
  }

  _getPerPage() {
    if (this.maxItemsOverride > 0) return this.maxItemsOverride;
    if (this.compact) return 3;
    return window.innerHeight <= 800 ? 3 : 4;
  }

  render() {
    if (!this.mountEl) return;
    const items = this.getNewsItems() || [];
    const perPage = this._getPerPage();
    const totalPages = Math.max(1, Math.ceil(items.length / perPage));
    if (this.pageIndex >= totalPages) this.pageIndex = 0;
    const pageItems = items.slice(this.pageIndex * perPage, (this.pageIndex + 1) * perPage);
    const isWp = this.getSource() === 'wordpress';

    const header = el('div', { className: 'tv-panel-header' }, [
      el('div', { className: 'tv-panel-title-group' }, [
        el('div', { className: 'tv-panel-accent toska' }),
        el('div', { className: 'tv-panel-title', text: 'BERITA KAMPUS' })
      ]),
      el('div', { className: 'tv-panel-meta' }, [
        el('span', { className: 'tv-scope-badge', text: isWp ? 'itpln.ac.id' : 'Berita Resmi' }),
        totalPages > 1
          ? el('span', { className: 'tv-page-indicator tabular-nums', text: `${this.pageIndex + 1} / ${totalPages}` })
          : null
      ])
    ]);

    if (pageItems.length === 0) {
      this.mountEl.textContent = '';
      this.mountEl.appendChild(header);
      this.mountEl.appendChild(el('div', { className: 'tv-agenda-empty' }, [
        el('div', { className: 'tv-empty-icon-box' }, createIcon('newspaper', 32)),
        el('div', { className: 'tv-empty-title', text: 'Memuat Berita Kampus ITPLN' }),
        el('p', { className: 'tv-empty-desc', text: 'Informasi terbaru kampus dapat diakses melalui itpln.ac.id/news.html/.' })
      ]));
      return;
    }

    const body = el('div', { className: 'tv-news-sidebar-body' }, pageItems.map((n) => {
      const img = el('img', {
        src: isSafeMediaUrl(n.image) ? n.image : DEFAULT_FALLBACK_IMG,
        alt: n.title || 'Berita ITPLN'
      });
      img.addEventListener('error', () => {
        if (!img.src.endsWith('news-placeholder.svg')) img.src = DEFAULT_FALLBACK_IMG;
      });
      return el('article', { className: 'tv-news-sidebar-card' }, [
        el('div', { className: 'tv-news-sidebar-thumb' }, img),
        el('div', { className: 'tv-news-sidebar-info' }, [
          el('div', { className: 'tv-news-sidebar-date', text: `${n.dateFormatted || formatDateStrIndo(n.date)} • ${n.category || 'ITPLN'}` }),
          el('h3', { className: 'tv-news-sidebar-title', text: n.title || 'Berita ITPLN' }),
          !this.compact && n.summary ? el('p', { className: 'tv-news-sidebar-summary', text: n.summary }) : null
        ])
      ]);
    }));

    const footer = el('div', { className: 'tv-agenda-footer' }, [
      el('div', { className: 'tv-agenda-dots' },
        Array.from({ length: totalPages }, (_, idx) => el('span', { className: `tv-dot ${idx === this.pageIndex ? 'active' : ''}` }))
      ),
      el('div', { className: 'tv-agenda-foot-note', text: 'Sumber: itpln.ac.id' })
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(header);
    this.mountEl.appendChild(body);
    this.mountEl.appendChild(footer);
  }

  destroy() {
    if (this.pageTimer) window.clearInterval(this.pageTimer);
    this.pageTimer = null;
  }
}
