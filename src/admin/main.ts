import './admin.css';
import { api, mediaUrl, setUnauthorizedHandler, type Category, type PostSummary, type Session } from './api';
import { renderEditor } from './editor';
import { renderMediaPage } from './media';
import { $, $$, confirmDialog, fmtDate, html, icon, mount, raw, readingMinutes, setBusy, toast } from './ui';

const app = document.getElementById('app')!;
let session: Session | null = null;
let leaveGuard: (() => Promise<boolean>) | null = null;
let currentHash = location.hash;
let ignoreNextHash = false;

// ---------------------------------------------------------------- Giriş
function renderLogin(message = '') {
  session = null;
  leaveGuard = null;
  mount(app, html`<div class="login"><form novalidate>
    <div><h1>vaveyla<span style="color:var(--sky)">.</span></h1><p>Yazı paneli</p></div>
    <label class="field"><span>Şifre</span><input class="input" type="password" name="password" autocomplete="current-password" required autofocus></label>
    <div class="err" role="alert">${message}</div>
    <button class="btn primary" type="submit">Giriş yap</button>
  </form></div>`);
  const form = $<HTMLFormElement>('form', app);
  const input = $<HTMLInputElement>('input', form);
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $<HTMLButtonElement>('button', form);
    setBusy(btn, true, 'Giriş yapılıyor');
    try {
      await api.login(input.value);
      await boot();
    } catch (err) {
      $('.err', form).textContent = (err as Error).message;
      input.select();
      setBusy(btn, false);
    }
  });
}
setUnauthorizedHandler(() => renderLogin('Oturum süren doldu, tekrar giriş yap.'));

// ---------------------------------------------------------------- Kabuk
function renderShell(active: string) {
  if (!$('.shell', app)) {
    mount(app, html`<div class="shell">
      <nav class="side" aria-label="Panel menüsü">
        <a class="logo" href="#/yazilar">vaveyla<b>.</b><small>panel</small></a>
        <a class="nav-link" href="#/yazilar" data-nav="yazilar">${icon('posts')}<span>Yazılar</span></a>
        <a class="nav-link" href="#/medya" data-nav="medya">${icon('media')}<span>Medya</span></a>
        <a class="nav-link" href="#/kategoriler" data-nav="kategoriler">${icon('tag')}<span>Kategoriler</span></a>
        <div class="grow"></div>
        ${session?.mode === 'local' ? html`<div class="mode"><b>Yerel mod.</b> Kayıtlar bu bilgisayardaki dosyalara yazılır, GitHub'a gitmez.</div>` : ''}
        <a class="nav-link" href="/" target="_blank" rel="noopener">${icon('external')}<span>Siteyi aç</span></a>
        <a class="nav-link" href="#" data-logout>${icon('logout')}<span>Çıkış</span></a>
      </nav>
      <main class="main" id="view"></main>
    </div>`);
    $('[data-logout]', app).addEventListener('click', async (e) => {
      e.preventDefault();
      if (leaveGuard && !(await leaveGuard())) return;
      await api.logout().catch(() => {});
      renderLogin();
    });
  }
  $$('[data-nav]', app).forEach((a) => (a.getAttribute('data-nav') === active ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const view = $('#view', app);
  view.innerHTML = '';
  window.scrollTo({ top: 0 });
  return view;
}

// ---------------------------------------------------------------- Yazılar
async function renderPosts(view: HTMLElement) {
  let filter: 'all' | 'live' | 'draft' = (sessionStorage.getItem('vv:filter') as 'all') || 'all';
  let query = '';
  mount(view, html`<div class="page">
    <div class="page-head"><div><h1>Yazılar</h1><p data-sub>Yükleniyor…</p></div><a class="btn primary" href="#/yeni">${icon('plus')} Yeni yazı</a></div>
    <div class="toolbar-row"><div class="tabs" role="group" aria-label="Duruma göre süz" data-tabs></div>
      <label class="search">${icon('search')}<input class="input" type="search" placeholder="Yazılarda ara" aria-label="Yazılarda ara" data-q></label></div>
    <div data-list><div class="list">${raw('<div class="skeleton"></div>'.repeat(4))}</div></div>
  </div>`);
  let posts: PostSummary[] = [];
  try {
    posts = await api.posts();
  } catch (e) {
    mount($('[data-list]', view), html`<div class="empty-state"><h3>Yazılar yüklenemedi</h3>${(e as Error).message}</div>`);
    return;
  }
  const colors = new Map((session?.categories ?? []).map((c) => [c.name, c.color]));
  const draw = () => {
    const live = posts.filter((p) => !p.draft).length;
    $('[data-sub]', view).textContent = `${live} yayında · ${posts.length - live} taslak`;
    const tab = (id: string, label: string, n: number) => html`<button type="button" data-tab="${id}" aria-pressed="${filter === id}">${label}<span>${n}</span></button>`;
    mount($('[data-tabs]', view), html`${tab('all', 'Tümü', posts.length)}${tab('live', 'Yayında', live)}${tab('draft', 'Taslak', posts.length - live)}`);
    const q = query.toLocaleLowerCase('tr');
    const shown = posts.filter((p) => (filter === 'all' || (filter === 'live') === !p.draft) && (!q || `${p.title} ${p.subtitle} ${p.category}`.toLocaleLowerCase('tr').includes(q)));
    const list = $('[data-list]', view);
    if (!posts.length) {
      mount(list, html`<div class="empty-state"><h3>İlk yazını yaz</h3><p>Henüz hiç yazı yok.</p><a class="btn primary" href="#/yeni">${icon('plus')} Yeni yazı</a></div>`);
      return;
    }
    if (!shown.length) {
      mount(list, html`<div class="empty-state"><h3>Sonuç yok</h3>Aramayı ya da filtreyi değiştir.</div>`);
      return;
    }
    mount(list, html`<div class="list">${shown.map((p) => html`
      <a class="row" href="#/yazi/${p.slug}">
        ${p.cover ? html`<div class="thumb" style="background-image:url('${mediaUrl(p.cover)}')"></div>` : html`<div class="thumb empty">${icon('image')}</div>`}
        <div><h3>${p.title || 'Başlıksız yazı'}</h3>
          <div class="meta"><span class="cat" style="background:${raw(colors.get(p.category) ?? '#5B4636')}">${p.category}</span><span>${fmtDate(p.date)}</span><span>${readingMinutes(p.words)} dk okuma</span></div></div>
        ${p.draft ? html`<span class="pill draft">Taslak</span>` : html`<span class="pill live">Yayında</span>`}
      </a>`)}</div>`);
  };
  view.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (!b) return;
    filter = b.dataset.tab as typeof filter;
    sessionStorage.setItem('vv:filter', filter);
    draw();
  });
  $<HTMLInputElement>('[data-q]', view).addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; draw(); });
  draw();
}

// ---------------------------------------------------------------- Kategoriler
async function renderCategories(view: HTMLElement) {
  mount(view, html`<div class="page"><div class="page-head"><div><h1>Kategoriler</h1><p>Ana sayfadaki filtre düğmeleri ve yazı rozetleri bu listeden gelir.</p></div></div><div data-body><div class="list">${raw('<div class="skeleton"></div>'.repeat(3))}</div></div></div>`);
  let cats: Category[] = [];
  let sha: string | null = null;
  let counts = new Map<string, number>();
  try {
    const [c, posts] = await Promise.all([api.categories(), api.posts()]);
    cats = c.categories;
    sha = c.sha;
    posts.forEach((p) => counts.set(p.category, (counts.get(p.category) ?? 0) + 1));
  } catch (e) {
    mount($('[data-body]', view), html`<div class="empty-state">${(e as Error).message}</div>`);
    return;
  }
  const body = $('[data-body]', view);
  const draw = () => {
    mount(body, html`<div class="cats">${cats.map((c, i) => html`
      <div class="cat-row" data-i="${i}">
        <input type="color" value="${c.color}" aria-label="${c.name} rengi" data-color>
        <input class="input" value="${c.name}" aria-label="Kategori adı" maxlength="40" data-name ${counts.get(c.name) ? raw('readonly title="Bu kategoride yazı olduğu için adı değiştirilemez"') : ''}>
        <span class="count">${counts.get(c.name) ?? 0} yazı</span>
        <button class="btn icon ghost danger" data-remove aria-label="Sil" ${counts.get(c.name) ? raw('disabled title="Bu kategoride yazı var"') : ''}>${icon('trash')}</button>
      </div>`)}
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-add>${icon('plus')} Kategori ekle</button><button class="btn primary" data-save>Kaydet</button></div>
    </div>`);
  };
  body.addEventListener('input', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!row) return;
    const c = cats[Number(row.dataset.i)];
    c.color = $<HTMLInputElement>('[data-color]', row).value;
    c.name = $<HTMLInputElement>('[data-name]', row).value;
  });
  body.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-add]')) {
      cats.push({ name: '', color: '#8A6E55' });
      draw();
      $$<HTMLInputElement>('[data-name]', body).at(-1)?.focus();
    } else if (t.closest('[data-remove]')) {
      const i = Number(t.closest<HTMLElement>('[data-i]')!.dataset.i);
      if (cats[i].name && !(await confirmDialog('Kategori silinsin mi?', `“${cats[i].name}” listeden çıkarılacak. Kaydet'e basınca geçerli olur.`, 'Çıkar', true))) return;
      cats.splice(i, 1);
      draw();
    } else if (t.closest('[data-save]')) {
      const btn = t.closest<HTMLButtonElement>('[data-save]')!;
      setBusy(btn, true, 'Kaydediliyor');
      try {
        const clean = cats.map((c) => ({ name: c.name.trim(), color: c.color }));
        const res = await api.saveCategories(clean, sha);
        sha = res.sha;
        cats = clean;
        if (session) session.categories = clean;
        toast('Kategoriler kaydedildi');
        draw();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        setBusy(btn, false);
      }
    }
  });
  draw();
}

// ---------------------------------------------------------------- Yönlendirme
async function route() {
  if (!session) return;
  const hash = location.hash || '#/yazilar';
  const [, page, arg] = hash.match(/^#\/([^/]+)\/?(.*)$/) ?? [];
  if (page === 'yeni' || page === 'yazi') {
    const view = renderShell('yazilar');
    await renderEditor({
      root: view,
      slug: page === 'yeni' ? null : decodeURIComponent(arg),
      categories: session.categories,
      mode: session.mode,
      setLeaveGuard: (fn) => { leaveGuard = fn; },
      replaceRoute: (h) => { ignoreNextHash = true; history.replaceState(null, '', h); currentHash = h; },
    });
  } else if (page === 'medya') renderMediaPage(renderShell('medya'));
  else if (page === 'kategoriler') renderCategories(renderShell('kategoriler'));
  else renderPosts(renderShell('yazilar'));
}

window.addEventListener('hashchange', async () => {
  if (ignoreNextHash) { ignoreNextHash = false; return; }
  if (leaveGuard) {
    const target = location.hash;
    history.replaceState(null, '', currentHash); // ayrılmayı onaylayana kadar adresi geri al
    if (!(await leaveGuard())) return;
    leaveGuard = null;
    history.pushState(null, '', target);
  }
  currentHash = location.hash;
  route();
});

async function boot() {
  try {
    session = await api.session();
    mount(app, html``);
    route();
  } catch (e) {
    const err = e as { status?: number; message: string };
    renderLogin(err.status === 401 ? '' : err.message);
  }
}
boot();
