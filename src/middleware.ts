import { defineMiddleware } from 'astro:middleware';
import { isAuthenticated } from './lib/server/auth';

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** /api/admin/* uç noktalarını korur: oturum zorunlu, değiştiren isteklerde aynı-köken kontrolü. */
export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname } = ctx.url;
  if (!pathname.startsWith('/api/admin/')) return next();

  if (ctx.request.method !== 'GET' && ctx.request.method !== 'HEAD') {
    const origin = ctx.request.headers.get('origin');
    if (!origin || new URL(origin).host !== ctx.url.host) return json(403, 'Geçersiz istek kaynağı.');
  }

  const isLogin = pathname === '/api/admin/giris';
  if (!isLogin && !isAuthenticated(ctx.cookies)) return json(401, 'Oturum gerekli.');

  const res = await next();
  res.headers.set('Cache-Control', res.headers.get('Cache-Control') ?? 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex');
  return res;
});
