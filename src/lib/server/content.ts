/** Yazı dosyalarını (Markdown + frontmatter) okuma, doğrulama ve yazma. */
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { RepoError, getRepo } from './repo';

export const POSTS_DIR = 'src/content/yazilar';
export const MEDIA_DIR = 'src/assets/medya';
export const CATEGORIES_FILE = 'src/data/kategoriler.json';

/** Markdown dosyasının içinden medya klasörüne giden yol (src/content/yazilar/x.md → src/assets/medya/). */
const MD_MEDIA_PREFIX = '../../assets/medya/';
/** Panelde görselleri göstermek için kullanılan adres. */
export const API_MEDIA_PREFIX = '/api/admin/medya/';

export interface PostData {
  title: string;
  subtitle: string;
  description: string;
  date: string; // YYYY-MM-DD
  category: string;
  cover: string; // medya dosya adı ya da ''
  coverAlt: string;
  draft: boolean;
}
export interface PostFull extends PostData { slug: string; body: string; sha: string }
export type PostSummary = Omit<PostFull, 'body'> & { words: number };

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MEDIA_NAME_RE = /^[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp|avif|gif)$/;

const toDateStr = (v: unknown) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? '').slice(0, 10);
};

export function parsePost(slug: string, text: string, sha: string): PostFull {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fm = (m ? parseYaml(m[1]) : {}) as Record<string, unknown>;
  const body = m ? m[2] : text;
  const cover = String(fm.cover ?? '');
  return {
    slug,
    sha,
    title: String(fm.title ?? ''),
    subtitle: String(fm.subtitle ?? ''),
    description: String(fm.description ?? ''),
    date: toDateStr(fm.date),
    category: String(fm.category ?? ''),
    cover: cover.startsWith(MD_MEDIA_PREFIX) ? cover.slice(MD_MEDIA_PREFIX.length) : '',
    coverAlt: String(fm.coverAlt ?? ''),
    draft: fm.draft === true,
    // Panelde görseller API üzerinden görünsün
    body: body.replace(/^\n+/, '').split(`](${MD_MEDIA_PREFIX}`).join(`](${API_MEDIA_PREFIX}`),
  };
}

export function serializePost(d: PostData, body: string): string {
  const fm: Record<string, unknown> = {
    title: d.title,
    subtitle: d.subtitle,
    description: d.description,
    date: d.date,
    category: d.category,
  };
  if (d.cover) fm.cover = MD_MEDIA_PREFIX + d.cover;
  fm.coverAlt = d.coverAlt;
  fm.draft = d.draft;
  const yaml = stringifyYaml(fm, { lineWidth: 0 }).replace(/^date: "?(\d{4}-\d{2}-\d{2})"?$/m, 'date: $1');
  const md = body.split(`](${API_MEDIA_PREFIX}`).join(`](${MD_MEDIA_PREFIX}`).trim();
  return `---\n${yaml}---\n\n${md}\n`;
}

export function countWords(md: string) {
  return md.replace(/[#>*_`\-\[\]()!]/g, ' ').split(/\s+/).filter(Boolean).length;
}

export async function getCategories(): Promise<{ name: string; color: string }[]> {
  const f = await getRepo().readText(CATEGORIES_FILE);
  return f ? JSON.parse(f.text) : [];
}

export async function listPosts(): Promise<PostSummary[]> {
  const files = await getRepo().readAllText(POSTS_DIR, '.md');
  return files
    .map((f) => {
      const slug = f.path.split('/').pop()!.replace(/\.md$/, '');
      const { body, ...rest } = parsePost(slug, f.text, f.sha);
      return { ...rest, words: countWords(body) };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function readPost(slug: string): Promise<PostFull | null> {
  if (!SLUG_RE.test(slug)) return null;
  const f = await getRepo().readText(`${POSTS_DIR}/${slug}.md`);
  return f ? parsePost(slug, f.text, f.sha) : null;
}

/** Gelen JSON'u doğrular; hata varsa RepoError(400) fırlatır. */
export async function validatePost(input: any): Promise<{ data: PostData; body: string }> {
  const s = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const data: PostData = {
    title: s(input?.title, 200),
    subtitle: s(input?.subtitle, 300),
    description: s(input?.description, 400),
    date: s(input?.date, 10),
    category: s(input?.category, 60),
    cover: s(input?.cover, 120),
    coverAlt: s(input?.coverAlt, 300),
    draft: input?.draft === true,
  };
  const body = String(input?.body ?? '');
  if (!data.title) throw new RepoError('Başlık boş olamaz.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date) || Number.isNaN(Date.parse(data.date))) throw new RepoError('Tarih geçersiz.', 400);
  if (body.length > 400_000) throw new RepoError('Yazı çok uzun.', 400);
  const cats = await getCategories();
  if (!cats.some((c) => c.name === data.category)) throw new RepoError('Kategori geçersiz.', 400);
  if (data.cover && !MEDIA_NAME_RE.test(data.cover)) throw new RepoError('Kapak görseli geçersiz.', 400);
  if (data.cover) {
    const media = await getRepo().list(MEDIA_DIR);
    if (!media.some((m) => m.name === data.cover)) throw new RepoError('Kapak görseli medya kütüphanesinde bulunamadı.', 400);
  }
  return { data, body };
}

/** Bir medya dosyasını kullanan yazıların başlıkları. */
export async function mediaUsage(): Promise<Map<string, string[]>> {
  const files = await getRepo().readAllText(POSTS_DIR, '.md');
  const usage = new Map<string, string[]>();
  for (const f of files) {
    const slug = f.path.split('/').pop()!.replace(/\.md$/, '');
    const title = f.text.match(/^title:\s*"?(.*?)"?\s*$/m)?.[1] ?? slug;
    for (const m of f.text.matchAll(/assets\/medya\/([a-z0-9][a-z0-9.-]*)/g)) {
      const list = usage.get(m[1]) ?? [];
      if (!list.includes(title)) list.push(title);
      usage.set(m[1], list);
    }
  }
  return usage;
}
