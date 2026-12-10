/**
 * instagram.js
 * Modul Postingan Instagram (@itpln) untuk TV Informasi Kampus ITPLN 2.0:
 * - Mendukung 2 mode tayangan 100% static (tanpa backend/proxy/API token):
 *   1. Kartu Foto Instagram Native (Rekomendasi TV Signage — anti blokir, super tajam di 1080p/4K)
 *   2. Embed Langsung Postingan/Reel Instagram (iframe resmi instagram.com/p/.../embed/)
 * - Auto-rotasi postingan & fallback visual otomatis apabila admin belum menambahkan postingan IG khusus.
 */

import { createIcon, el, formatDateStrIndo, isSafeMediaUrl } from './utils.js';

const DEFAULT_IG_HANDLE = '@itpln';
const DEFAULT_IG_AVATAR = './assets/images/logo-itpln-icon.png';
const DEFAULT_IG_IMAGE = './assets/images/bg-gedung-itpln.jpg';

/**
 * Mengekstrak URL embed resmi Instagram dari tautan postingan/reel publik.
 * Contoh valid:
 *   https://www.instagram.com/p/CxYz12345/
 *   https://www.instagram.com/reel/CxYz12345/?igsh=...
 */
export function extractInstagramEmbedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host !== 'instagram.com' && host !== 'www.instagram.com') return null;
    const match = u.pathname.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]{5,40})\/?/i);
    if (!match) return null;
    const kind = match[1].toLowerCase();
    const code = match[2];
    return `https://www.instagram.com/${kind}/${code}/embed/captioned/`;
  } catch {
    return null;
  }
}

/**
 * Memilih postingan Instagram aktif yang dikonfigurasi admin.
 * Jika belum ada postingan khusus, membuat kartu showcase @itpln dari berita/poster kampus aktif
 * agar panel Instagram selalu tampil informatif dan tidak pernah kosong.
 */
export function selectActiveInstagramPosts(posts = [], fallbackNews = [], fallbackMedia = []) {
  const configured = (Array.isArray(posts) ? posts : [])
    .filter((p) => p && p.active !== false && (p.caption || p.title || p.image || p.postUrl))
    .sort((a, b) => {
      const oa = Number(a.order ?? 999);
      const ob = Number(b.order ?? 999);
      if (oa !== ob) return oa - ob;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

  if (configured.length > 0) {
    return { items: configured, isFallback: false };
  }

  // Fallback otomatis dari visual kampus / berita terbaru agar panel @itpln langsung hidup
  const derived = [];
  const usableNews = (Array.isArray(fallbackNews) ? fallbackNews : []).slice(0, 3);
  usableNews.forEach((n, idx) => {
    derived.push({
      id: `ig-auto-nws-${idx}`,
      handle: DEFAULT_IG_HANDLE,
      displayMode: 'card',
      title: n.title || 'Highlight Kampus ITPLN',
      caption: `${n.title || ''}${n.summary ? ' — ' + n.summary : ''} #ITPLN #KampusEnergi #InstitutTeknologiPLN`,
      image: isSafeMediaUrl(n.image) ? n.image : DEFAULT_IG_IMAGE,
      date: n.date || '',
      dateFormatted: n.dateFormatted || '',
      category: 'Highlight @itpln',
      postUrl: 'https://www.instagram.com/itpln/',
      active: true,
      _autoFallback: true
    });
  });

  if (derived.length < 2) {
    const usablePosters = (Array.isArray(fallbackMedia) ? fallbackMedia : [])
      .filter((m) => m && m.active !== false && (m.type === 'poster' || m.type === 'image' || m.type === 'achievement') && isSafeMediaUrl(m.url))
      .slice(0, 2);
    usablePosters.forEach((m, idx) => {
      derived.push({
        id: `ig-auto-med-${idx}`,
        handle: DEFAULT_IG_HANDLE,
        displayMode: 'card',
        title: m.title || 'Publikasi Resmi ITPLN',
        caption: `${m.title || 'Informasi Resmi Kampus'}${m.subtitle ? ' — ' + m.subtitle : ''} • Ikuti informasi terkini kampus di Instagram @itpln. #ITPLN #MenaraPLN`,
        image: m.url,
        date: m.startDate || '',
        category: m.category || 'Publikasi @itpln',
        postUrl: 'https://www.instagram.com/itpln/',
        active: true,
        _autoFallback: true
      });
    });
  }

  if (derived.length === 0) {
    derived.push({
      id: 'ig-default-profile',
      handle: DEFAULT_IG_HANDLE,
      displayMode: 'card',
      title: 'Official Instagram Institut Teknologi PLN',
      caption: 'Ikuti kabar terbaru kegiatan kampus, prestasi mahasiswa, seminar, dan penerimaan mahasiswa baru melalui akun resmi @itpln. #ITPLN #KampusEnergi #PLNGroup',
      image: DEFAULT_IG_IMAGE,
      date: '',
      category: 'Akun Resmi',
      postUrl: 'https://www.instagram.com/itpln/',
      active: true,
      _autoFallback: true
    });
  }

  return { items: derived, isFallback: true };
}

function renderCaptionWithHashtags(captionText) {
  const container = el('p', { className: 'tv-ig-caption-text' });
  const text = String(captionText || '').trim();
  if (!text) return container;
  const tokens = text.split(/(#[A-Za-z0-9_]+|@[A-Za-z0-9._]+)/g);
  tokens.forEach((tok) => {
    if (!tok) return;
    if (tok.startsWith('#') || tok.startsWith('@')) {
      container.appendChild(el('span', { className: 'tv-ig-tag', text: tok }));
    } else {
      container.appendChild(document.createTextNode(tok));
    }
  });
  return container;
}

function buildAvatarNode() {
  const avatar = el('img', {
    src: DEFAULT_IG_AVATAR,
    alt: 'ITPLN',
    className: 'tv-ig-avatar-img'
  });
  avatar.addEventListener('error', () => {
    if (!avatar.src.endsWith('logo-itpln.png')) avatar.src = './assets/images/logo-itpln.png';
  });
  return el('div', { className: 'tv-ig-avatar-ring' }, avatar);
}

/**
 * Membangun satu kartu postingan Instagram (Mode Kartu Foto atau Mode Embed Iframe).
 */
export function buildInstagramPostCard(post, { compact = false } = {}) {
  const handle = (post.handle || DEFAULT_IG_HANDLE).trim() || DEFAULT_IG_HANDLE;
  const dateLabel = post.dateFormatted || (post.date ? formatDateStrIndo(post.date) : 'Instagram Resmi');
  const embedUrl = post.displayMode === 'embed' ? extractInstagramEmbedUrl(post.postUrl) : null;

  if (embedUrl) {
    const iframe = el('iframe', {
      src: embedUrl,
      className: 'tv-ig-embed-iframe',
      title: post.title || `Postingan Instagram ${handle}`,
      loading: 'eager',
      scrolling: 'no',
      allowtransparency: 'true',
      referrerpolicy: 'strict-origin-when-cross-origin'
    });
    return el('div', { className: 'tv-ig-embed-shell' }, [
      el('div', { className: 'tv-ig-embed-frame' }, iframe),
      post.title
        ? el('div', { className: 'tv-ig-embed-caption' }, [
            el('span', { className: 'font-bold text-[#035B71]', text: handle }),
            el('span', { text: ` • ${post.title}` })
          ])
        : null
    ]);
  }

  const imgSrc = isSafeMediaUrl(post.image) ? post.image : DEFAULT_IG_IMAGE;
  const img = el('img', {
    src: imgSrc,
    alt: post.title || `Postingan ${handle}`,
    className: 'tv-ig-photo-img'
  });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('bg-gedung-itpln.jpg')) img.src = DEFAULT_IG_IMAGE;
  });

  const captionStr = post.caption || post.title || '';

  return el('article', { className: `tv-ig-card ${compact ? 'compact' : ''}` }, [
    el('div', { className: 'tv-ig-card-top' }, [
      el('div', { className: 'tv-ig-author' }, [
        buildAvatarNode(),
        el('div', { className: 'tv-ig-author-meta' }, [
          el('div', { className: 'tv-ig-handle-row' }, [
            el('span', { className: 'tv-ig-handle', text: handle }),
            el('span', { className: 'tv-ig-verified', title: 'Akun Resmi' }, createIcon('checkCircle', 13))
          ]),
          el('div', { className: 'tv-ig-date', text: dateLabel })
        ])
      ]),
      el('span', { className: 'tv-ig-cat-pill', text: post.category || 'Instagram' })
    ]),
    el('div', { className: 'tv-ig-photo-wrap' }, img),
    el('div', { className: 'tv-ig-caption-box' }, [
      post.title && post.caption && !post.caption.startsWith(post.title)
        ? el('div', { className: 'tv-ig-caption-title', text: post.title })
        : null,
      renderCaptionWithHashtags(captionStr)
    ])
  ]);
}

/**
 * Slide Fullscreen Instagram (untuk mode Fokus Multimedia Penuh + Slide Info Singkat).
 */
export function buildInstagramFullscreenSlideElement(post) {
  const handle = (post?.handle || DEFAULT_IG_HANDLE).trim() || DEFAULT_IG_HANDLE;
  const dateLabel = post?.dateFormatted || (post?.date ? formatDateStrIndo(post.date) : 'Instagram Resmi ITPLN');
  const embedUrl = post?.displayMode === 'embed' ? extractInstagramEmbedUrl(post.postUrl) : null;

  if (embedUrl) {
    return el('div', { className: 'tv-rich-slide tv-news-slide' }, [
      el('div', { className: 'tv-ig-full-embed-col' },
        el('iframe', {
          src: embedUrl,
          className: 'tv-ig-embed-iframe',
          title: post.title || `Postingan Instagram ${handle}`,
          loading: 'eager',
          scrolling: 'no',
          referrerpolicy: 'strict-origin-when-cross-origin'
        })
      ),
      el('div', { className: 'tv-news-content-col' }, [
        el('div', { className: 'tv-news-kicker' }, [
          createIcon('instagram', 16),
          el('span', { text: `INSTAGRAM RESMI ${handle.toUpperCase()}` })
        ]),
        el('h2', { className: 'tv-news-headline', text: post.title || 'Postingan Instagram Resmi ITPLN' }),
        el('p', { className: 'tv-news-summary', text: post.caption || 'Ikuti informasi kegiatan kampus, prestasi, dan inovasi energi terbaru di akun resmi Instagram @itpln.' }),
        el('div', { className: 'tv-news-meta-row', text: `${dateLabel} • instagram.com/itpln` })
      ])
    ]);
  }

  const imgSrc = isSafeMediaUrl(post?.image) ? post.image : DEFAULT_IG_IMAGE;
  const img = el('img', { src: imgSrc, alt: post?.title || 'Postingan Instagram ITPLN', style: { objectFit: 'contain', background: '#022C38' } });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('bg-gedung-itpln.jpg')) img.src = DEFAULT_IG_IMAGE;
  });

  return el('div', { className: 'tv-rich-slide tv-news-slide' }, [
    el('div', { className: 'tv-news-image-col' }, img),
    el('div', { className: 'tv-news-content-col' }, [
      el('div', { className: 'tv-news-kicker' }, [
        createIcon('instagram', 16),
        el('span', { text: `POSTINGAN INSTAGRAM • ${handle.toUpperCase()}` })
      ]),
      el('h2', { className: 'tv-news-headline', text: post?.title || `Update Terbaru ${handle}` }),
      el('p', { className: 'tv-news-summary', text: post?.caption || 'Ikuti kegiatan terbaru Institut Teknologi PLN melalui akun Instagram resmi @itpln.' }),
      el('div', { className: 'tv-news-meta-row', text: `${dateLabel} • ${post?.category || 'Humas ITPLN'} • instagram.com/itpln` })
    ])
  ]);
}

/**
 * Controller Panel Sidebar Instagram untuk Split Kiri/Kanan, 3-Zona Broadcast, dan Mode Bergantian.
 */
export class InstagramSidebarController {
  constructor({ mountEl, getPosts, getFallbackNews = () => [], getFallbackMedia = () => [], settings = {}, compact = false }) {
    this.mountEl = mountEl;
    this.getPosts = getPosts || (() => []);
    this.getFallbackNews = getFallbackNews;
    this.getFallbackMedia = getFallbackMedia;
    this.settings = settings || {};
    this.compact = Boolean(compact);
    this.index = 0;
    this.timer = null;
  }

  start() {
    this.render();
    const intervalSec = Math.max(8, Number(this.settings?.agenda?.pageIntervalSeconds || 12));
    this.timer = window.setInterval(() => {
      const { items } = this._getResolved();
      if (items.length > 1) {
        this.index = (this.index + 1) % items.length;
        this.render();
      }
    }, intervalSec * 1000);
  }

  _getResolved() {
    return selectActiveInstagramPosts(
      this.getPosts(),
      this.getFallbackNews(),
      this.getFallbackMedia()
    );
  }

  render() {
    if (!this.mountEl) return;
    const { items, isFallback } = this._getResolved();
    if (this.index >= items.length) this.index = 0;
    const current = items[this.index];

    const header = el('div', { className: 'tv-panel-header' }, [
      el('div', { className: 'tv-panel-title-group' }, [
        el('div', { className: 'tv-panel-accent ig' }),
        el('div', { className: 'tv-panel-title', text: 'INSTAGRAM @ITPLN' })
      ]),
      el('div', { className: 'tv-panel-meta' }, [
        el('span', { className: 'tv-scope-badge ig', style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } }, [
          createIcon('instagram', 12),
          el('span', { text: isFallback ? 'Highlight' : '@itpln' })
        ]),
        items.length > 1
          ? el('span', { className: 'tv-page-indicator tabular-nums', text: `${this.index + 1} / ${items.length}` })
          : null
      ])
    ]);

    const body = el('div', { className: 'tv-ig-sidebar-body' }, buildInstagramPostCard(current, { compact: this.compact }));

    const footer = el('div', { className: 'tv-agenda-footer' }, [
      el('div', { className: 'tv-agenda-dots' },
        items.map((_, idx) => el('span', { className: `tv-dot ${idx === this.index ? 'active' : ''}` }))
      ),
      el('div', { className: 'tv-agenda-foot-note', text: 'instagram.com/itpln' })
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(header);
    this.mountEl.appendChild(body);
    this.mountEl.appendChild(footer);
  }

  destroy() {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
  }
}
