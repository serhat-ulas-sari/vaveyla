import type { APIRoute } from 'astro';
import { MEDIA_DIR, MEDIA_NAME_RE, mediaUsage } from '../../../../lib/server/content';
import { fail, handle, json } from '../../../../lib/server/http';
import { getRepo } from '../../../../lib/server/repo';

export const prerender = false;

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };

/** Paneldeki önizlemeler için görseli döndürür (site henüz yeniden derlenmemiş olsa bile). */
export const GET: APIRoute = ({ params }) =>
  handle(async () => {
    const name = params.name ?? '';
    if (!MEDIA_NAME_RE.test(name)) return fail('Bulunamadı.', 404);
    const buf = await getRepo().readBinary(`${MEDIA_DIR}/${name}`);
    if (!buf) return fail('Bulunamadı.', 404);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': TYPES[name.split('.').pop()!] ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

export const DELETE: APIRoute = ({ params, url }) =>
  handle(async () => {
    const name = params.name ?? '';
    if (!MEDIA_NAME_RE.test(name)) return fail('Bulunamadı.', 404);
    const used = (await mediaUsage()).get(name) ?? [];
    if (used.length) return fail(`Bu görsel şu yazılarda kullanılıyor: ${used.join(', ')}. Önce yazılardan çıkar.`, 409);
    const file = (await getRepo().list(MEDIA_DIR)).find((f) => f.name === name);
    if (!file) return fail('Bulunamadı.', 404);
    const sha = url.searchParams.get('sha');
    if (sha && sha !== file.sha) return fail('Dosya bu arada değişmiş. Sayfayı yenile.', 409);
    await getRepo().remove(file.path, file.sha, `Medya silindi: ${name}`);
    return json({ ok: true });
  });
