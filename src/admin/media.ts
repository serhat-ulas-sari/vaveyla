import { api, mediaUrl, type Media } from './api';
import { $, $$, confirmDialog, esc, fmtSize, html, icon, modal, mount, raw, toast, type Raw } from './ui';
import { pickFiles, uploadFile } from './upload';

let cache: Media[] | null = null;
export const invalidateMedia = () => { cache = null; };
async function loadMedia(force = false) {
  if (!cache || force) cache = await api.media();
  return cache;
}

const tile = (m: Media, pressed?: boolean) => html`
  <button type="button" class="tile" data-name="${m.name}" ${pressed !== undefined ? raw(`aria-pressed="${pressed}"`) : ''}>
    ${m.usedBy.length ? html`<span class="badge">${m.usedBy.length} yazıda</span>` : ''}
    <div class="img" style="background-image:url('${raw(esc(mediaUrl(m.name)))}')"></div>
    <div class="cap"><b title="${m.name}">${m.name}</b><span>${fmtSize(m.size)}</span></div>
  </button>`;

const uploadingTile = (name: string) => html`
  <div class="tile uploading" data-uploading><div class="img">${icon('upload')}</div><div class="progress"><i></i></div>
  <div class="cap"><b>${name}</b><span>Yükleniyor…</span></div></div>`;

/** Dosyaları sırayla yükler; her biri için ızgarada geçici kutu gösterir. */
async function uploadInto(files: File[], grid: HTMLElement | null): Promise<Media[]> {
  const done: Media[] = [];
  for (const f of files) {
    const ph = document.createElement('div');
    ph.innerHTML = uploadingTile(f.name).html;
    const node = ph.firstElementChild as HTMLElement;
    grid?.prepend(node);
    try {
      const m = await uploadFile(f);
      done.push(m);
      cache = cache ? [m, ...cache] : null;
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    } finally {
      node.remove();
    }
  }
  if (done.length) toast(done.length === 1 ? `${done[0].name} yüklendi` : `${done.length} görsel yüklendi`);
  return done;
}

function wireDrop(zone: HTMLElement, onFiles: (f: File[]) => void) {
  zone.addEventListener('click', async () => onFiles(await pickFiles()));
  zone.addEventListener('keydown', async (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFiles(await pickFiles()); } });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length) onFiles(files);
  });
}

const dropZone = (hint: string) => html`<div class="drop" tabindex="0" role="button">${icon('upload')}<b>Görsel yükle</b><span>${hint}</span></div>`;

// ---------------------------------------------------------------- Seçici (modal)
export function openMediaPicker(opts: { title?: string; withAlt?: boolean; current?: string } = {}): Promise<{ name: string; alt: string } | null> {
  return new Promise((resolve) => {
    let selected = opts.current ?? '';
    let result: { name: string; alt: string } | null = null;
    const m = modal({
      title: opts.title ?? 'Görsel seç',
      wide: true,
      body: html`
        ${dropZone('Sürükle bırak ya da tıkla · JPG, PNG, WebP, AVIF, GIF')}
        <div class="grid" data-grid><div class="empty-state" style="grid-column:1/-1">Yükleniyor…</div></div>
        ${opts.withAlt ? html`<label class="field"><span>Görsel açıklaması (alt metin)</span><input class="input" data-alt placeholder="Görme engelli okurlar ve Google için kısa açıklama"></label>` : ''}`,
      footer: html`<button class="btn" data-close>Vazgeç</button><button class="btn primary" data-pick disabled>Seç</button>`,
      onClose: () => resolve(result),
    });
    const grid = $('[data-grid]', m.el);
    const pickBtn = $<HTMLButtonElement>('[data-pick]', m.el);
    const render = (list: Media[]) => {
      mount(grid, list.length ? html`${list.map((x) => tile(x, x.name === selected))}` : html`<div class="empty-state" style="grid-column:1/-1"><h3>Henüz görsel yok</h3>Yukarıdan ilk görselini yükle.</div>`);
      pickBtn.disabled = !selected;
    };
    grid.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.tile[data-name]');
      if (!t) return;
      selected = t.dataset.name!;
      $$('.tile[data-name]', grid).forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
      pickBtn.disabled = false;
    });
    grid.addEventListener('dblclick', (e) => { if ((e.target as HTMLElement).closest('.tile[data-name]')) pickBtn.click(); });
    pickBtn.addEventListener('click', () => {
      result = { name: selected, alt: opts.withAlt ? $<HTMLInputElement>('[data-alt]', m.el).value.trim() : '' };
      m.close();
    });
    wireDrop($('.drop', m.el), async (files) => {
      const up = await uploadInto(files, grid.querySelector('.empty-state') ? null : grid);
      if (up.length) selected = up[up.length - 1].name;
      render(await loadMedia());
    });
    loadMedia().then(render).catch((e) => mount(grid, html`<div class="empty-state" style="grid-column:1/-1">${(e as Error).message}</div>`));
  });
}

// ---------------------------------------------------------------- Medya sayfası
export async function renderMediaPage(root: HTMLElement) {
  mount(root, html`<div class="page">
    <div class="page-head"><div><h1>Medya</h1><p>Yazılarda kullandığın tüm görseller. Site yayınlanırken her biri otomatik olarak AVIF/WebP'ye çevrilip boyutlandırılır.</p></div>
      <button class="btn" data-refresh>${icon('refresh')} Yenile</button></div>
    ${dropZone('Sürükle bırak ya da tıkla · birden fazla seçebilirsin · büyük görseller yüklenmeden önce otomatik küçültülür')}
    <div class="grid" data-grid>${Array.from({ length: 8 }, () => raw('<div class="tile"><div class="img skeleton"></div><div class="cap"><b>&nbsp;</b><span>&nbsp;</span></div></div>'))}</div>
  </div>`);
  const grid = $('[data-grid]', root);
  const render = (list: Media[]) =>
    mount(grid, list.length ? html`${list.map((m) => tile(m))}` : html`<div class="empty-state" style="grid-column:1/-1"><h3>Henüz görsel yok</h3>Yukarıdan yükleyebilirsin.</div>`);
  const reload = async (force = false) => {
    try { render(await loadMedia(force)); } catch (e) { toast((e as Error).message, 'error'); }
  };
  wireDrop($('.drop', root), async (files) => { await uploadInto(files, grid); reload(); });
  $('[data-refresh]', root).addEventListener('click', () => reload(true));
  grid.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.tile[data-name]');
    const m = t && cache?.find((x) => x.name === t.dataset.name);
    if (m) mediaDetail(m, () => reload());
  });
  reload();
}

function mediaDetail(m: Media, after: () => void) {
  const body: Raw = html`
    <img src="${mediaUrl(m.name)}" alt="" style="width:100%;max-height:60vh;object-fit:contain;border-radius:14px;background:var(--bg)">
    <div class="stats">
      <div class="stat"><b>${fmtSize(m.size)}</b><span>Dosya boyutu</span></div>
      <div class="stat"><b>${m.usedBy.length}</b><span>Kullanıldığı yazı</span></div>
    </div>
    ${m.usedBy.length ? html`<p>Kullanıldığı yazılar: ${m.usedBy.join(', ')}</p>` : html`<p>Bu görsel hiçbir yazıda kullanılmıyor.</p>`}`;
  const d = modal({
    title: m.name,
    wide: true,
    body,
    footer: html`<button class="btn danger" data-del ${m.usedBy.length ? raw('disabled title="Önce yazılardan çıkar"') : ''}>${icon('trash')} Sil</button><button class="btn" data-close>Kapat</button>`,
  });
  $('[data-del]', d.el)?.addEventListener('click', async () => {
    if (!(await confirmDialog('Görsel silinsin mi?', `${m.name} kalıcı olarak silinecek.`, 'Sil', true))) return;
    try {
      await api.deleteMedia(m.name, m.sha);
      cache = cache?.filter((x) => x.name !== m.name) ?? null;
      d.close();
      toast('Görsel silindi');
      after();
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  });
}
