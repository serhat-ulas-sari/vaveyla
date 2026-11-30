/**
 * Panelin dosya deposu. Canlıda her kayıt GitHub deposuna bir commit olur ve Vercel siteyi yeniden derler.
 * GITHUB_TOKEN yoksa ve `astro dev` çalışıyorsa dosyalar doğrudan yerel diske yazılır (deneme için).
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { GITHUB_BRANCH, GITHUB_REPO, GITHUB_TOKEN } from 'astro:env/server';

export interface RepoFile { name: string; path: string; sha: string; size: number }
export interface RepoText { path: string; sha: string; text: string }

export class RepoError extends Error {
  constructor(message: string, public status = 500) { super(message); }
}

export interface Repo {
  mode: 'github' | 'local';
  list(dir: string): Promise<RepoFile[]>;
  /** Bir klasördeki tüm metin dosyalarını tek seferde okur. */
  readAllText(dir: string, ext: string): Promise<RepoText[]>;
  readText(p: string): Promise<RepoText | null>;
  readBinary(p: string): Promise<Buffer | null>;
  /** sha verilirse dosya o sürümde olmalı (başka yerden değiştirilmişse 409). sha null ise dosya yeni olmalı. */
  write(p: string, content: Buffer | string, message: string, sha: string | null): Promise<{ sha: string }>;
  remove(p: string, sha: string, message: string): Promise<void>;
}

// ---------------------------------------------------------------- GitHub
class GitHubRepo implements Repo {
  mode = 'github' as const;
  private api = 'https://api.github.com';
  constructor(private token: string, private repo: string, private branch: string) {}

  private async req(method: string, url: string, body?: unknown, accept = 'application/vnd.github+json') {
    const res = await fetch(url.startsWith('http') ? url : `${this.api}${url}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'vaveyla-admin',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res;
  }

  private contents(p: string) {
    return `/repos/${this.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;
  }

  private async fail(res: Response, what: string): Promise<never> {
    const detail = await res.text().catch(() => '');
    if (res.status === 409 || res.status === 422 && detail.includes('sha')) {
      throw new RepoError('Bu dosya başka bir yerden değiştirilmiş. Sayfayı yenileyip tekrar dene.', 409);
    }
    if (res.status === 401 || res.status === 403) throw new RepoError('GitHub erişimi reddedildi. GITHUB_TOKEN yetkilerini kontrol et.', 502);
    throw new RepoError(`GitHub hatası (${what}, ${res.status})`, 502);
  }

  async list(dir: string): Promise<RepoFile[]> {
    const res = await this.req('GET', `${this.contents(dir)}?ref=${encodeURIComponent(this.branch)}`);
    if (res.status === 404) return [];
    if (!res.ok) await this.fail(res, 'listeleme');
    const items = (await res.json()) as { type: string; name: string; path: string; sha: string; size: number }[];
    return items.filter((i) => i.type === 'file').map(({ name, path, sha, size }) => ({ name, path, sha, size }));
  }

  async readAllText(dir: string, ext: string): Promise<RepoText[]> {
    const [owner, name] = this.repo.split('/');
    const query = `query($owner:String!,$name:String!,$expr:String!){repository(owner:$owner,name:$name){object(expression:$expr){... on Tree{entries{name path oid type object{... on Blob{text isTruncated}}}}}}}`;
    const res = await this.req('POST', `${this.api}/graphql`, { query, variables: { owner, name, expr: `${this.branch}:${dir}` } });
    if (!res.ok) await this.fail(res, 'okuma');
    const json = (await res.json()) as any;
    if (json.errors) throw new RepoError('GitHub okuma hatası', 502);
    const entries: any[] = json.data?.repository?.object?.entries ?? [];
    const out: RepoText[] = [];
    for (const e of entries) {
      if (e.type !== 'blob' || !e.name.endsWith(ext)) continue;
      if (e.object?.isTruncated) {
        const full = await this.readText(e.path);
        if (full) out.push(full);
      } else out.push({ path: e.path, sha: e.oid, text: e.object?.text ?? '' });
    }
    return out;
  }

  async readText(p: string): Promise<RepoText | null> {
    const res = await this.req('GET', `${this.contents(p)}?ref=${encodeURIComponent(this.branch)}`);
    if (res.status === 404) return null;
    if (!res.ok) await this.fail(res, 'okuma');
    const j = (await res.json()) as { sha: string; content: string; encoding: string };
    if (j.encoding !== 'base64') {
      const raw = await this.readBinary(p);
      return raw ? { path: p, sha: j.sha, text: raw.toString('utf8') } : null;
    }
    return { path: p, sha: j.sha, text: Buffer.from(j.content, 'base64').toString('utf8') };
  }

  async readBinary(p: string): Promise<Buffer | null> {
    const res = await this.req('GET', `${this.contents(p)}?ref=${encodeURIComponent(this.branch)}`, undefined, 'application/vnd.github.raw+json');
    if (res.status === 404) return null;
    if (!res.ok) await this.fail(res, 'okuma');
    return Buffer.from(await res.arrayBuffer());
  }

  async write(p: string, content: Buffer | string, message: string, sha: string | null) {
    const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const body: Record<string, unknown> = { message, content: buf.toString('base64'), branch: this.branch };
    if (sha) body.sha = sha;
    const res = await this.req('PUT', this.contents(p), body);
    if (res.status === 422 && !sha) throw new RepoError('Bu adla bir dosya zaten var.', 409);
    if (!res.ok) await this.fail(res, 'kaydetme');
    const j = (await res.json()) as { content: { sha: string } };
    return { sha: j.content.sha };
  }

  async remove(p: string, sha: string, message: string) {
    const res = await this.req('DELETE', this.contents(p), { message, sha, branch: this.branch });
    if (res.status === 404) return;
    if (!res.ok) await this.fail(res, 'silme');
  }
}

// ---------------------------------------------------------------- Yerel disk (sadece geliştirme)
class LocalRepo implements Repo {
  mode = 'local' as const;
  private root = process.cwd();
  private abs(p: string) {
    const full = path.resolve(this.root, p);
    if (!full.startsWith(path.resolve(this.root, 'src') + path.sep)) throw new RepoError('Geçersiz yol', 400);
    return full;
  }
  private hash(b: Buffer) { return createHash('sha1').update(b).digest('hex'); }

  async list(dir: string): Promise<RepoFile[]> {
    const d = this.abs(dir);
    const names = await fs.readdir(d).catch(() => [] as string[]);
    const out: RepoFile[] = [];
    for (const name of names) {
      const st = await fs.stat(path.join(d, name));
      if (!st.isFile()) continue;
      out.push({ name, path: `${dir}/${name}`, sha: this.hash(await fs.readFile(path.join(d, name))), size: st.size });
    }
    return out;
  }
  async readAllText(dir: string, ext: string) {
    const files = (await this.list(dir)).filter((f) => f.name.endsWith(ext));
    return Promise.all(files.map(async (f) => ({ path: f.path, sha: f.sha, text: await fs.readFile(this.abs(f.path), 'utf8') })));
  }
  async readText(p: string) {
    const b = await this.readBinary(p);
    return b ? { path: p, sha: this.hash(b), text: b.toString('utf8') } : null;
  }
  async readBinary(p: string) {
    return fs.readFile(this.abs(p)).catch(() => null);
  }
  async write(p: string, content: Buffer | string, _m: string, sha: string | null) {
    const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const cur = await this.readBinary(p);
    if (sha === null && cur) throw new RepoError('Bu adla bir dosya zaten var.', 409);
    if (sha && cur && this.hash(cur) !== sha) throw new RepoError('Bu dosya başka bir yerden değiştirilmiş. Sayfayı yenileyip tekrar dene.', 409);
    await fs.mkdir(path.dirname(this.abs(p)), { recursive: true });
    await fs.writeFile(this.abs(p), buf);
    return { sha: this.hash(buf) };
  }
  async remove(p: string) {
    await fs.unlink(this.abs(p)).catch(() => {});
  }
}

let cached: Repo | null = null;
export function getRepo(): Repo {
  if (cached) return cached;
  if (GITHUB_TOKEN) cached = new GitHubRepo(GITHUB_TOKEN, GITHUB_REPO, GITHUB_BRANCH);
  else if (import.meta.env.DEV) cached = new LocalRepo();
  else throw new RepoError('GITHUB_TOKEN tanımlı değil. Vercel ortam değişkenlerine ekle.', 503);
  return cached;
}
