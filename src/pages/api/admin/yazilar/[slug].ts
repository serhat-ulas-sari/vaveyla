import type { APIRoute } from 'astro';
import { POSTS_DIR, SLUG_RE, readPost, serializePost, validatePost } from '../../../../lib/server/content';
import { fail, handle, json, readJson } from '../../../../lib/server/http';
import { getRepo } from '../../../../lib/server/repo';

export const prerender = false;

export const GET: APIRoute = ({ params }) =>
  handle(async () => {
    const post = await readPost(params.slug ?? '');
    return post ? json({ post }) : fail('Yazı bulunamadı.', 404);
  });

/** Kaydet: sha null ise yeni yazı oluşturur, değilse o sürümü günceller. */
export const PUT: APIRoute = ({ params, request }) =>
  handle(async () => {
    const slug = params.slug ?? '';
    if (!SLUG_RE.test(slug) || slug.length > 100) return fail('Adres (slug) yalnızca küçük harf, rakam ve tire içerebilir.');
    const input = await readJson(request);
    const { data, body } = await validatePost(input);
    const sha: string | null = typeof input.sha === 'string' && input.sha ? input.sha : null;
    const state = data.draft ? 'taslak' : sha ? 'güncellendi' : 'yayınlandı';
    const res = await getRepo().write(`${POSTS_DIR}/${slug}.md`, serializePost(data, body), `Yazı: ${data.title} (${state})`, sha);
    return json({ ok: true, sha: res.sha });
  });

export const DELETE: APIRoute = ({ params, url }) =>
  handle(async () => {
    const post = await readPost(params.slug ?? '');
    if (!post) return fail('Yazı bulunamadı.', 404);
    const sha = url.searchParams.get('sha');
    if (sha !== post.sha) return fail('Yazı bu arada değişmiş. Sayfayı yenileyip tekrar dene.', 409);
    await getRepo().remove(`${POSTS_DIR}/${post.slug}.md`, post.sha, `Yazı silindi: ${post.title}`);
    return json({ ok: true });
  });
