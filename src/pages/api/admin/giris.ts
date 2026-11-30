import type { APIRoute } from 'astro';
import { authConfigured, createSession, destroySession, loginLockedFor, passwordMatches, recordLogin } from '../../../lib/server/auth';
import { fail, handle, json, readJson } from '../../../lib/server/http';

export const prerender = false;

export const POST: APIRoute = ({ request, cookies, clientAddress, url }) =>
  handle(async () => {
    if (!authConfigured()) return fail('Panel henüz yapılandırılmamış: ADMIN_PASSWORD ve SESSION_SECRET (en az 32 karakter) tanımla.', 503);
    const ip = request.headers.get('x-real-ip') ?? clientAddress ?? 'unknown';
    const locked = loginLockedFor(ip);
    if (locked) return fail(`Çok fazla hatalı deneme. ${Math.ceil(locked / 60000)} dakika sonra tekrar dene.`, 429);
    const { password } = await readJson(request, 10_000);
    const ok = typeof password === 'string' && passwordMatches(password);
    recordLogin(ip, ok);
    if (!ok) {
      await new Promise((r) => setTimeout(r, 600));
      return fail('Şifre yanlış.', 401);
    }
    createSession(cookies, url.protocol === 'https:');
    return json({ ok: true });
  });

export const DELETE: APIRoute = ({ cookies }) => {
  destroySession(cookies);
  return json({ ok: true });
};
