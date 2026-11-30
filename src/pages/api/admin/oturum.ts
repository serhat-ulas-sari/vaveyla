import type { APIRoute } from 'astro';
import { getCategories } from '../../../lib/server/content';
import { handle, json } from '../../../lib/server/http';
import { getRepo } from '../../../lib/server/repo';

export const prerender = false;

/** Oturum açıkken panelin ilk yüklemede ihtiyaç duyduğu bilgiler. */
export const GET: APIRoute = () =>
  handle(async () => {
    const repo = getRepo();
    return json({ ok: true, mode: repo.mode, categories: await getCategories() });
  });
