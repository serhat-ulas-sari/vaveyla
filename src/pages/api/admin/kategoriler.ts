import type { APIRoute } from 'astro';
import { CATEGORIES_FILE, listPosts } from '../../../lib/server/content';
import { fail, handle, json, readJson } from '../../../lib/server/http';
import { getRepo } from '../../../lib/server/repo';

export const prerender = false;

export const GET: APIRoute = () =>
  handle(async () => {
    const f = await getRepo().readText(CATEGORIES_FILE);
    return json({ categories: f ? JSON.parse(f.text) : [], sha: f?.sha ?? null });
  });

export const PUT: APIRoute = ({ request }) =>
  handle(async () => {
    const { categories, sha } = await readJson(request, 50_000);
    if (!Array.isArray(categories) || categories.length === 0 || categories.length > 30) return fail('En az bir kategori olmalı.');
    const clean = categories.map((c: any) => ({ name: String(c?.name ?? '').trim().slice(0, 40), color: String(c?.color ?? '') }));
    if (clean.some((c) => !c.name)) return fail('Kategori adı boş olamaz.');
    if (clean.some((c) => !/^#[0-9a-fA-F]{6}$/.test(c.color))) return fail('Renk geçersiz.');
    if (new Set(clean.map((c) => c.name.toLocaleLowerCase('tr'))).size !== clean.length) return fail('Aynı adla iki kategori olamaz.');
    const used = new Set((await listPosts()).map((p) => p.category));
    const removed = [...used].filter((u) => !clean.some((c) => c.name === u));
    if (removed.length) return fail(`Şu kategorilerde yazı var, silinemez: ${removed.join(', ')}`, 409);
    const res = await getRepo().write(CATEGORIES_FILE, JSON.stringify(clean, null, 2) + '\n', 'Kategoriler güncellendi', sha ?? null);
    return json({ ok: true, sha: res.sha });
  });
