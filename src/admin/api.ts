export interface Category { name: string; color: string }
export interface PostData {
  title: string;
  subtitle: string;
  description: string;
  date: string;
  category: string;
  cover: string;
  coverAlt: string;
  draft: boolean;
}
export interface Post extends PostData { slug: string; body: string; sha: string }
export interface PostSummary extends Omit<Post, 'body'> { words: number }
export interface Media { name: string; size: number; sha: string; usedBy: string[] }
export interface Session { ok: true; mode: 'github' | 'local'; categories: Category[] }

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** Oturum düşerse giriş ekranına dönmek için main.ts burayı ayarlar. */
export let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'giris') onUnauthorized();
  if (!res.ok) throw new ApiError(data.error ?? `Hata (${res.status})`, res.status);
  return data as T;
}

export const mediaUrl = (name: string) => `/api/admin/medya/${encodeURIComponent(name)}`;

export const api = {
  session: () => req<Session>('GET', 'oturum'),
  login: (password: string) => req<{ ok: true }>('POST', 'giris', { password }),
  logout: () => req<{ ok: true }>('DELETE', 'giris'),

  posts: () => req<{ posts: PostSummary[] }>('GET', 'yazilar').then((r) => r.posts),
  post: (slug: string) => req<{ post: Post }>('GET', `yazilar/${encodeURIComponent(slug)}`).then((r) => r.post),
  savePost: (slug: string, payload: PostData & { body: string; sha: string | null }) =>
    req<{ ok: true; sha: string }>('PUT', `yazilar/${encodeURIComponent(slug)}`, payload),
  deletePost: (slug: string, sha: string) => req<{ ok: true }>('DELETE', `yazilar/${encodeURIComponent(slug)}?sha=${encodeURIComponent(sha)}`),

  media: () => req<{ media: Media[] }>('GET', 'medya').then((r) => r.media),
  upload: (name: string, data: string) => req<{ ok: true; media: Media }>('POST', 'medya', { name, data }).then((r) => r.media),
  deleteMedia: (name: string, sha: string) => req<{ ok: true }>('DELETE', `medya/${encodeURIComponent(name)}?sha=${encodeURIComponent(sha)}`),

  categories: () => req<{ categories: Category[]; sha: string | null }>('GET', 'kategoriler'),
  saveCategories: (categories: Category[], sha: string | null) => req<{ ok: true; sha: string }>('PUT', 'kategoriler', { categories, sha }),
};
