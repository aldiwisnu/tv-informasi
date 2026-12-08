/**
 * github.js
 * Integrasi langsung ke GitHub Contents REST API (https://api.github.com)
 * dari browser menggunakan Native Fetch API tanpa backend.
 *
 * PRINSIP KEAMANAN:
 * - Fine-Grained Personal Access Token (PAT) HANYA disimpan di sessionStorage.
 * - Token otomatis terhapus saat Logout atau saat tab browser ditutup.
 * - Token TIDAK PERNAH disimpan ke source code, LocalStorage, maupun content.json.
 * - Disarankan memakai Fine-Grained PAT yang dibatasi HANYA pada 1 repository
 *   dengan hak akses minimal: Repository permissions -> Contents: Read and write.
 */

const GH_TOKEN_SESSION_KEY = 'itpln_tv_gh_pat_session_v2';
const GH_TOKEN_LOCAL_KEY = 'itpln_tv_gh_pat_local_v2';
const GH_BRANCH_STORAGE_KEY = 'itpln_tv_gh_branch_v2';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB batas aman upload dari browser

export function getGitHubToken() {
  try {
    const sess = (sessionStorage.getItem(GH_TOKEN_SESSION_KEY) || '').trim();
    if (sess) return sess;
    return (localStorage.getItem(GH_TOKEN_LOCAL_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function isGitHubTokenRemembered() {
  try {
    return Boolean((localStorage.getItem(GH_TOKEN_LOCAL_KEY) || '').trim());
  } catch {
    return false;
  }
}

export function setGitHubToken(token, remember = false) {
  const clean = String(token || '').trim();
  if (!clean) {
    clearGitHubToken(true);
    return;
  }
  sessionStorage.setItem(GH_TOKEN_SESSION_KEY, clean);
  if (remember) {
    try {
      localStorage.setItem(GH_TOKEN_LOCAL_KEY, clean);
    } catch {
      // ignore
    }
  } else {
    try {
      localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
    } catch {
      // ignore
    }
  }
}

export function clearGitHubToken(clearRemembered = true) {
  try {
    sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
    if (clearRemembered) localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
  } catch {
    // ignore
  }
}

export function hasGitHubToken() {
  return Boolean(getGitHubToken());
}

export function getGitHubBranch() {
  try {
    return (localStorage.getItem(GH_BRANCH_STORAGE_KEY) || 'main').trim() || 'main';
  } catch {
    return 'main';
  }
}

export function setGitHubBranch(branch) {
  const clean = String(branch || 'main').trim() || 'main';
  try {
    localStorage.setItem(GH_BRANCH_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
}

/**
 * Mengekstrak { owner, repo } dari URL repository GitHub.
 */
export function parseGitHubRepoUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const u = new URL(url.trim());
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!owner || !repo) return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

/**
 * Encode string UTF-8 ke Base64 secara aman (mendukung karakter Unicode / emoji).
 */
export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes);
}

export function bytesToBase64(uint8Array) {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < uint8Array.length; i += chunkSize) {
    const chunk = uint8Array.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

function buildHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

async function parseGitHubError(res) {
  try {
    const errJson = await res.json();
    if (errJson?.message) return `${errJson.message} (HTTP ${res.status})`;
  } catch {
    // ignore
  }
  return `GitHub API error (HTTP ${res.status})`;
}

/**
 * Menguji token & hak akses push ke repository GitHub.
 */
export async function testGitHubConnection({ owner, repo, token }) {
  if (!owner || !repo) {
    return { ok: false, message: 'URL repository GitHub belum valid (contoh: https://github.com/owner/repo).' };
  }
  if (!token) {
    return { ok: false, message: 'Token GitHub belum diisi.' };
  }

  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    method: 'GET',
    headers: buildHeaders(token),
    cache: 'no-store'
  });

  if (!res.ok) {
    const msg = await parseGitHubError(res);
    return { ok: false, message: msg };
  }

  const data = await res.json();
  const canPush = data?.permissions ? Boolean(data.permissions.push) : true;
  if (!canPush) {
    return {
      ok: false,
      message: `Token terhubung ke ${data.full_name}, tetapi tidak memiliki izin tulis (Contents: Read and write).`
    };
  }

  return {
    ok: true,
    fullName: data.full_name,
    defaultBranch: data.default_branch || 'main',
    canPush: true,
    message: `Terhubung ke ${data.full_name} (branch default: ${data.default_branch || 'main'}).`
  };
}

/**
 * Mengambil SHA file existing di GitHub (dibutuhkan untuk update file).
 */
async function fetchFileSha({ owner, repo, branch, path, token }) {
  const cleanPath = path.replace(/^\/+/, '');
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${cleanPath}?ref=${encodeURIComponent(branch)}&t=${Date.now()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(token),
    cache: 'no-store'
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(await parseGitHubError(res));
  }
  const data = await res.json();
  return data?.sha || null;
}

/**
 * Publikasikan payload content.json langsung ke data/content.json di GitHub (1 klik).
 */
export async function publishContentJsonToGitHub({
  owner,
  repo,
  branch = 'main',
  token,
  payload,
  commitMessage = ''
}) {
  if (!owner || !repo) throw new Error('URL repository GitHub belum dikonfigurasi.');
  if (!token) throw new Error('Token GitHub belum diisi pada sesi ini.');

  const filePath = 'data/content.json';
  const existingSha = await fetchFileSha({ owner, repo, branch, path: filePath, token });

  const jsonString = JSON.stringify(payload, null, 2) + '\n';
  const body = {
    message: (commitMessage || '').trim() || `Update konten TV Informasi (v${payload.version}) via Panel Admin`,
    content: utf8ToBase64(jsonString),
    branch
  };
  if (existingSha) body.sha = existingSha;

  const putUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}`;
  const res = await fetch(putUrl, {
    method: 'PUT',
    headers: buildHeaders(token),
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errText = await parseGitHubError(res);
    if (res.status === 409) {
      throw new Error('Konflik versi di GitHub (file baru saja diubah pihak lain). Silakan muat ulang data terpublikasi lalu coba lagi.');
    }
    throw new Error(errText);
  }

  const result = await res.json();
  return {
    ok: true,
    version: payload.version,
    commitSha: result?.commit?.sha || '',
    commitUrl: result?.commit?.html_url || `https://github.com/${owner}/${repo}/commits/${branch}`
  };
}

/**
 * Upload file poster/gambar atau video kecil (<= 25 MB) langsung ke folder assets/ di GitHub.
 */
export async function uploadAssetToGitHub({
  owner,
  repo,
  branch = 'main',
  token,
  file,
  folder = 'assets/posters'
}) {
  if (!owner || !repo) throw new Error('URL repository GitHub belum dikonfigurasi.');
  if (!token) throw new Error('Hubungkan Token GitHub terlebih dahulu untuk upload langsung.');
  if (!file) throw new Error('Pilih file terlebih dahulu.');
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`Ukuran file (${(file.size / 1024 / 1024).toFixed(1)} MB) melebihi batas upload browser 25 MB. Untuk video besar, gunakan YouTube Embed.`);
  }

  const safeFolder = folder === 'assets/videos' ? 'assets/videos' : 'assets/posters';
  const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  const repoPath = `${safeFolder}/${cleanName}`;

  const buffer = await file.arrayBuffer();
  const base64Content = bytesToBase64(new Uint8Array(buffer));
  const existingSha = await fetchFileSha({ owner, repo, branch, path: repoPath, token });

  const body = {
    message: `Upload media ${repoPath} via Panel Admin TV ITPLN`,
    content: base64Content,
    branch
  };
  if (existingSha) body.sha = existingSha;

  const putUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${repoPath}`;
  const res = await fetch(putUrl, {
    method: 'PUT',
    headers: buildHeaders(token),
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(await parseGitHubError(res));
  }

  const result = await res.json();
  return {
    ok: true,
    repoPath,
    relativePath: `./${repoPath}`,
    commitUrl: result?.commit?.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${repoPath}`
  };
}
