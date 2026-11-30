import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { ADMIN_PASSWORD, SESSION_SECRET } from 'astro:env/server';

export const COOKIE = 'vv_admin';
const SESSION_DAYS = 14;

export function authConfigured(): boolean {
  return Boolean(ADMIN_PASSWORD && SESSION_SECRET && SESSION_SECRET.length >= 32);
}

const sha = (s: string) => createHash('sha256').update(s).digest();
const sign = (payload: string) => createHmac('sha256', SESSION_SECRET!).update(payload).digest('base64url');

/** Sabit süreli karşılaştırma: şifrenin ne kadarının doğru olduğu zamanlamadan anlaşılmasın. */
export function passwordMatches(input: string): boolean {
  if (!authConfigured()) return false;
  return timingSafeEqual(sha(input), sha(ADMIN_PASSWORD!));
}

export function createSession(cookies: AstroCookies, secure: boolean) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const payload = `v1.${exp}`;
  cookies.set(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

export function destroySession(cookies: AstroCookies) {
  cookies.delete(COOKIE, { path: '/' });
}

export function isAuthenticated(cookies: AstroCookies): boolean {
  if (!authConfigured()) return false;
  const raw = cookies.get(COOKIE)?.value;
  if (!raw) return false;
  const i = raw.lastIndexOf('.');
  if (i < 0) return false;
  const payload = raw.slice(0, i);
  const given = Buffer.from(raw.slice(i + 1));
  const expected = Buffer.from(sign(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const exp = Number(payload.split('.')[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

// ---- Kaba kuvvet koruması (sunucu örneği başına, bellekte) ----
const attempts = new Map<string, { fails: number; until: number }>();
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60_000;

export function loginLockedFor(ip: string): number {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) return 0;
  return a.until - Date.now();
}

export function recordLogin(ip: string, ok: boolean) {
  if (ok) {
    attempts.delete(ip);
    return;
  }
  const a = attempts.get(ip) ?? { fails: 0, until: 0 };
  a.fails += 1;
  if (a.fails >= MAX_FAILS) {
    a.until = Date.now() + LOCK_MS;
    a.fails = 0;
  }
  attempts.set(ip, a);
}
