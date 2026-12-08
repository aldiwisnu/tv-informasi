/**
 * auth.js
 * Client-side authentication sederhana untuk pembatas antarmuka Panel Admin.
 *
 * CATATAN KEAMANAN PENTING:
 * Karena aplikasi berjalan 100% di browser tanpa backend, autentikasi ini
 * HANYA berfungsi sebagai pembatas antarmuka (UI gate) dan dapat dilewati
 * melalui DevTools. Jangan menyimpan password asli institusi, token GitHub,
 * atau kredensial sensitif di sini. Hak publikasi sesungguhnya dijaga oleh
 * izin akses (write permission) pada repository GitHub.
 *
 * PANDUAN MENGGANTI USERNAME & PASSWORD DEMO:
 * 1. Buka DevTools Console browser lalu jalankan:
 *    crypto.subtle.digest('SHA-256', new TextEncoder().encode('PASSWORD_BARU'))
 *      .then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('')))
 * 2. Ganti nilai DEMO_USERNAME dan DEMO_PASSWORD_SHA256 di bawah ini.
 */

import { clearGitHubToken } from './github.js';
import { createIcon, el, showToast } from './utils.js';

export const DEMO_USERNAME = 'admin_humas';
// SHA-256 untuk password demo default: ItplnHumas2026!
export const DEMO_PASSWORD_SHA256 = 'cfd1b67f0914267f4ac6b0f8b8809785e7bf4040355b747db95bffd64e559d46';

const SESSION_KEY = 'itpln_tv_admin_session_v2';
export const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit

/**
 * Menghitung hash SHA-256 menggunakan Web Crypto API native.
 */
export async function sha256Hex(text) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('Web Crypto API memerlukan HTTPS atau localhost.');
  }
  const data = new TextEncoder().encode(text);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.username || !session.expiresAt) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    if (Date.now() > Number(session.expiresAt)) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function isAuthenticated() {
  return Boolean(getSession());
}

export function touchSession() {
  const session = getSession();
  if (!session) return null;
  session.lastActivityAt = Date.now();
  session.expiresAt = Date.now() + SESSION_TIMEOUT_MS;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export function getSessionRemainingMinutes() {
  const session = getSession();
  if (!session) return 0;
  return Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 60000));
}

export async function login(username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) {
    return { ok: false, message: 'Username dan password wajib diisi.' };
  }

  let digest;
  try {
    digest = await sha256Hex(cleanPass);
  } catch (err) {
    return {
      ok: false,
      message: err?.message || 'Browser tidak mendukung Web Crypto SHA-256 pada protokol saat ini.'
    };
  }

  if (cleanUser === DEMO_USERNAME && digest === DEMO_PASSWORD_SHA256) {
    const now = Date.now();
    const session = {
      username: cleanUser,
      loginAt: now,
      lastActivityAt: now,
      expiresAt: now + SESSION_TIMEOUT_MS
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return { ok: true, session };
  }

  return { ok: false, message: 'Username atau password tidak sesuai.' };
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  clearGitHubToken(false);
}

/**
 * Render halaman Login Admin (#/login).
 */
export function renderLoginPage({ mountEl, route, router }) {
  if (isAuthenticated()) {
    router.navigate('/admin', {}, true);
    return () => {};
  }

  const returnTo = route?.params?.redirect || '/admin';
  const expiredReason = route?.params?.reason === 'expired';

  const userInput = el('input', {
    id: 'login-username',
    type: 'text',
    className: 'form-input',
    placeholder: 'Masukkan username admin',
    autocomplete: 'username',
    required: true
  });

  let showPassword = false;
  const passInput = el('input', {
    id: 'login-password',
    type: 'password',
    className: 'form-input pr-11',
    placeholder: 'Masukkan password',
    autocomplete: 'current-password',
    required: true
  });

  const toggleBtn = el('button', {
    type: 'button',
    className: 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4C6773] hover:text-[#035B71] p-1',
    'aria-label': 'Tampilkan atau sembunyikan password',
    onClick: () => {
      showPassword = !showPassword;
      passInput.type = showPassword ? 'text' : 'password';
      toggleBtn.textContent = '';
      toggleBtn.appendChild(createIcon(showPassword ? 'eyeOff' : 'eye', 18));
    }
  }, createIcon('eye', 18));

  const errorBox = el('div', {
    className: 'hidden rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 font-medium',
    role: 'alert'
  });

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary w-full py-2.5 text-base',
    text: 'Masuk ke Panel Admin'
  });

  const form = el('form', {
    className: 'space-y-4 mt-5',
    onSubmit: async (e) => {
      e.preventDefault();
      errorBox.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memverifikasi...';

      const result = await login(userInput.value, passInput.value);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Masuk ke Panel Admin';

      if (result.ok) {
        showToast('Login berhasil. Selamat datang di Panel Admin ITPLN.', 'success');
        const target = returnTo.startsWith('/admin') ? returnTo : '/admin';
        router.navigate(target, {}, true);
      } else {
        errorBox.textContent = result.message;
        errorBox.classList.remove('hidden');
      }
    }
  }, [
    expiredReason
      ? el('div', {
          className: 'rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 font-medium',
          text: 'Sesi login Anda telah berakhir setelah 30 menit. Silakan login kembali.'
        })
      : null,
    errorBox,
    el('div', {}, [
      el('label', { for: 'login-username', className: 'block text-sm font-semibold text-[#172033] mb-1.5', text: 'Username' }),
      userInput
    ]),
    el('div', {}, [
      el('label', { for: 'login-password', className: 'block text-sm font-semibold text-[#172033] mb-1.5', text: 'Password' }),
      el('div', { className: 'relative' }, [passInput, toggleBtn])
    ]),
    submitBtn
  ]);

  const card = el('div', { className: 'login-card' }, [
    el('div', { className: 'flex items-center gap-3 pb-4 border-b border-[#D2E3E8]' }, [
      el('img', { src: './assets/images/logo-itpln.png', alt: 'Logo Resmi ITPLN', className: 'h-12 w-auto object-contain' }),
      el('div', {}, [
        el('div', { className: 'text-xs font-bold uppercase tracking-wider text-[#00B6B9]', text: 'Panel Administrasi' }),
        el('h1', { className: 'text-lg font-extrabold text-[#035B71]', text: 'TV Informasi ITPLN 2.0' })
      ])
    ]),
    form,
    el('div', { className: 'mt-5 rounded-lg bg-[#F2F7F9] border border-[#D2E3E8] p-3.5 text-xs text-[#4C6773] space-y-1.5 leading-relaxed' }, [
      el('div', { className: 'font-bold text-[#035B71]', text: '🛠️ Catatan Pengembangan' }),
      el('p', {
        text: 'Aplikasi ini dikembangkan dengan semangat inovasi, kreativitas, dan infrastruktur seadanya. Berbasis SPA dengan memanfaatkan hosting gratis GitHub Pages, tanpa server khusus dan database.'
      }),
      el('p', {
        className: 'font-semibold text-[#102A36]',
        text: 'Dibangun dan dikembangkan dengan kesungguhan. ❤️'
      }),
      el('p', {
        className: 'font-bold text-[#035B71]',
        text: '— Humas ITPLN'
      })
    ]),
    el('div', { className: 'mt-5 pt-4 border-t border-[#D2E3E8] flex justify-between items-center text-sm' }, [
      el('button', {
        type: 'button',
        className: 'text-[#035B71] font-semibold hover:underline inline-flex items-center gap-1.5',
        onClick: () => router.navigate('/tv')
      }, [createIcon('tv', 15), el('span', { text: 'Kembali ke Layar TV' })]),
      el('span', { className: 'text-xs text-[#4C6773]', text: 'Humas ITPLN' })
    ])
  ]);

  const page = el('div', { className: 'login-page' }, card);
  mountEl.textContent = '';
  mountEl.appendChild(page);
  userInput.focus();

  return () => {};
}
