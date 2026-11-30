import { RepoError } from './repo';

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const fail = (error: string, status = 400) => json({ error }, status);

/** Uç nokta gövdesini sarar: RepoError'ları kullanıcıya okunur mesajla döndürür. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof RepoError) return fail(e.message, e.status);
    console.error('[admin]', e);
    return fail('Beklenmeyen bir hata oluştu.', 500);
  }
}

export async function readJson(request: Request, maxBytes = 1_000_000): Promise<any> {
  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > maxBytes) throw new RepoError('İstek çok büyük.', 413);
  const text = await request.text();
  if (text.length > maxBytes) throw new RepoError('İstek çok büyük.', 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new RepoError('Geçersiz istek.', 400);
  }
}
