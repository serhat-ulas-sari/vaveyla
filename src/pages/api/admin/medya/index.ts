import type { APIRoute } from 'astro';
import { MEDIA_DIR, MEDIA_NAME_RE, mediaUsage } from '../../../../lib/server/content';
import { fail, handle, json, readJson } from '../../../../lib/server/http';
import { getRepo } from '../../../../lib/server/repo';
import { slugify } from '../../../../lib/slug';

export const prerender = false;

const MAX_BYTES = 3_200_000; // Vercel istek sınırı 4.5 MB; base64 ~%33 büyütür.

/** Dosyanın gerçekten görsel olduğunu ilk baytlarından anlar (uzantıya güvenmeden). */
function sniff(b: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | 'avif' | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (b.toString('ascii', 4, 8) === 'ftyp' && /avi[fs]/.test(b.toString('ascii', 8, 12))) return 'avif';
  return null;
}

export const GET: APIRoute = () =>
  handle(async () => {
    const [files, usage] = await Promise.all([getRepo().list(MEDIA_DIR), mediaUsage()]);
    const media = files
      .filter((f) => MEDIA_NAME_RE.test(f.name))
      .map((f) => ({ name: f.name, size: f.size, sha: f.sha, usedBy: usage.get(f.name) ?? [] }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    return json({ media });
  });

export const POST: APIRoute = ({ request }) =>
  handle(async () => {
    const { name, data } = await readJson(request, 4_400_000);
    if (typeof data !== 'string') return fail('Dosya eksik.');
    const buf = Buffer.from(data, 'base64');
    if (buf.length > MAX_BYTES) return fail('Görsel çok büyük (en fazla 3 MB).', 413);
    const ext = sniff(buf);
    if (!ext) return fail('Desteklenmeyen dosya. JPG, PNG, WebP, AVIF ya da GIF yükle.');

    const base = slugify(String(name ?? '').replace(/\.[^.]+$/, ''), 60) || 'gorsel';
    const repo = getRepo();
    const existing = new Set((await repo.list(MEDIA_DIR)).map((f) => f.name));
    let file = `${base}.${ext}`;
    for (let i = 2; existing.has(file); i++) file = `${base}-${i}.${ext}`;

    const res = await repo.write(`${MEDIA_DIR}/${file}`, buf, `Medya: ${file} yüklendi`, null);
    return json({ ok: true, media: { name: file, size: buf.length, sha: res.sha, usedBy: [] } });
  });
