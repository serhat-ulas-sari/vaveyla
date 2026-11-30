import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Paragraph from '@tiptap/extension-paragraph';

/**
 * Paragraf satır başında liste/başlık/alıntı işaretiyle başlıyorsa kaçışla.
 * Yoksa "7. yüzyılda…" gibi bir cümle kaydedildikten sonra numaralı listeye dönüşür.
 */
const SafeParagraph = Paragraph.extend({
  renderMarkdown(node, h, ctx) {
    return String(this.parent?.(node, h, ctx) ?? '')
      .replace(/^(\d+)([.)])(\s)/, '$1\\$2$3')
      .replace(/^([-+*])(\s)/, '\\$1$2')
      .replace(/^(#{1,6}|>)/, '\\$1');
  },
});
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown } from '@tiptap/markdown';
import { marked } from 'marked';
import { api, ApiError, mediaUrl, type Category, type PostData } from './api';
import { invalidateMedia, openMediaPicker } from './media';
import { $, confirmDialog, esc, fmtDate, html, icon, modal, mount, raw, readingMinutes, setBusy, toast, todayIso } from './ui';
import { uploadFile } from './upload';
import { slugify } from '../lib/slug';

export interface EditorCtx {
  root: HTMLElement;
  slug: string | null; // null = yeni yazı
  categories: Category[];
  mode: 'github' | 'local';
  /** Router'a "ayrılmadan önce sor" fonksiyonu kaydeder. */
  setLeaveGuard: (fn: (() => Promise<boolean>) | null) => void;
  /** Hash'i, router tetiklenmeden değiştirir. */
  replaceRoute: (hash: string) => void;
}

const DESC_MAX = 160;

const TOOLS: { id: string; title: string; label: ReturnType<typeof icon> | string; run: (e: Editor) => void; active?: (e: Editor) => boolean; sep?: boolean }[] = [
  { id: 'p', title: 'Paragraf', label: 'P', run: (e) => e.chain().focus().setParagraph().run(), active: (e) => e.isActive('paragraph') },
  { id: 'h2', title: 'Ara başlık (H2)', label: 'H2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive('heading', { level: 2 }) },
  { id: 'h3', title: 'Küçük başlık (H3)', label: 'H3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), active: (e) => e.isActive('heading', { level: 3 }), sep: true },
  { id: 'b', title: 'Kalın (Ctrl+B)', label: icon('bold'), run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
  { id: 'i', title: 'İtalik (Ctrl+I)', label: icon('italic'), run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
  { id: 'link', title: 'Bağlantı (Ctrl+K)', label: icon('link'), run: () => {}, active: (e) => e.isActive('link'), sep: true },
  { id: 'quote', title: 'Alıntı', label: icon('quote'), run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
  { id: 'ul', title: 'Madde listesi', label: icon('ul'), run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
  { id: 'ol', title: 'Numaralı liste', label: icon('ol'), run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
  { id: 'code', title: 'Kod bloğu', label: icon('code'), run: (e) => e.chain().focus().toggleCodeBlock().run(), active: (e) => e.isActive('codeBlock') },
  { id: 'hr', title: 'Ayraç çizgisi', label: icon('hr'), run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: 'image', title: 'Görsel ekle', label: icon('image'), run: () => {}, sep: true },
  { id: 'undo', title: 'Geri al (Ctrl+Z)', label: icon('undo'), run: (e) => e.chain().focus().undo().run() },
  { id: 'redo', title: 'Yinele (Ctrl+Shift+Z)', label: icon('redo'), run: (e) => e.chain().focus().redo().run() },
];

export async function renderEditor(ctx: EditorCtx) {
  const { root, categories } = ctx;
  mount(root, html`<div class="page"><div class="list">${raw('<div class="skeleton"></div>'.repeat(3))}</div></div>`);

  // ---------- Yükle ----------
  let isNew = ctx.slug === null;
  let slug = ctx.slug ?? '';
  let sha: string | null = null;
  let body = '';
  let data: PostData = {
    title: '', subtitle: '', description: '', date: todayIso(),
    category: categories[0]?.name ?? '', cover: '', coverAlt: '', draft: true,
  };
  if (!isNew) {
    try {
      const p = await api.post(slug);
      ({ sha, body } = p);
      data = { title: p.title, subtitle: p.subtitle, description: p.description, date: p.date, category: p.category, cover: p.cover, coverAlt: p.coverAlt, draft: p.draft };
    } catch (e) {
      mount(root, html`<div class="page"><div class="empty-state"><h3>Yazı açılamadı</h3>${(e as Error).message}<p><a href="#/yazilar">← Yazılara dön</a></p></div></div>`);
      return;
    }
  }
  let slugTouched = !isNew;
  let preview = false;

  // ---------- İskelet ----------
  mount(root, html`
  <div class="ed-top">
    <a class="btn ghost sm" href="#/yazilar">${icon('back')} Yazılar</a>
    <div class="grow"><span data-status></span><span class="saved" data-saved></span></div>
    <a class="btn ghost sm" data-live target="_blank" rel="noopener" hidden>${icon('external')} Sitede gör</a>
    <button class="btn sm" data-preview>${icon('eye')} Önizle</button>
    <button class="btn sm" data-save-draft>Taslak kaydet</button>
    <button class="btn sm primary" data-publish>Yayınla</button>
  </div>
  <div class="ed-wrap">
    <div class="ed-main"><div class="ed-col">
      <div data-banner></div>
      <div data-write>
        <div data-cover></div>
        <textarea class="ed-title" rows="1" placeholder="Başlık" data-f="title" maxlength="200"></textarea>
        <textarea class="ed-sub" rows="1" placeholder="Alt başlık ya da kısa giriş cümlesi (isteğe bağlı)" data-f="subtitle" maxlength="300"></textarea>
        <div class="tb" role="toolbar" aria-label="Biçimlendirme">${TOOLS.map((t) => html`<button type="button" data-tool="${t.id}" title="${t.title}" aria-label="${t.title}">${t.label}</button>${t.sep ? raw('<span class="sep"></span>') : ''}`)}</div>
        <div data-editor></div>
      </div>
      <div data-previewbox hidden></div>
    </div></div>
    <aside class="ed-side" aria-label="Yazı ayarları">
      <h2>Yazı ayarları</h2>
      <div class="stats"><div class="stat"><b data-words>0</b><span>kelime</span></div><div class="stat"><b data-minutes>1</b><span>dk okuma</span></div></div>
      <label class="field"><span>Kategori</span><select class="select" data-f="category">${categories.map((c) => html`<option>${c.name}</option>`)}</select><small><a href="#/kategoriler">Kategorileri düzenle</a></small></label>
      <label class="field"><span>Yayın tarihi</span><input class="input" type="date" data-f="date" required></label>
      <label class="field"><span>Adres</span><div class="input-prefix"><span>/yazilar/</span><input class="input" data-slug spellcheck="false" maxlength="100"></div><small data-slughint></small></label>
      <label class="field"><span>Özet</span><textarea class="textarea" data-f="description" maxlength="400" rows="4" placeholder="Ana sayfa kartında ve Google sonuçlarında görünür."></textarea><small class="counter" data-desccount></small><small>Boş bırakırsan ilk paragraftan otomatik oluşturulur.</small></label>
      <label class="field" data-altfield><span>Kapak görseli açıklaması</span><input class="input" data-f="coverAlt" maxlength="300" placeholder="Görselde ne var? (erişilebilirlik ve SEO)"></label>
      <div class="side-danger"><button class="btn sm" data-unpublish hidden>Yayından kaldır</button><button class="btn sm danger" data-delete hidden>${icon('trash')} Yazıyı sil</button></div>
    </aside>
  </div>`);

  // Alanları bir kez bul: sayfadan çıkıldıktan sonra gecikmeli bir olay gelse bile null olmasınlar.
  const fields = new Map<string, HTMLInputElement>();
  root.querySelectorAll<HTMLInputElement>('[data-f]').forEach((el) => fields.set(el.dataset.f!, el));
  const field = <T extends HTMLElement = HTMLInputElement>(name: string) => fields.get(name) as T & HTMLInputElement;
  let alive = true;
  const titleEl = field<HTMLTextAreaElement>('title');
  const subEl = field<HTMLTextAreaElement>('subtitle');
  const slugEl = $<HTMLInputElement>('[data-slug]', root);
  const publishBtn = $<HTMLButtonElement>('[data-publish]', root);
  const draftBtn = $<HTMLButtonElement>('[data-save-draft]', root);

  for (const k of ['title', 'subtitle', 'description', 'date', 'category', 'coverAlt'] as const) field(k).value = data[k];
  if (data.category && !categories.some((c) => c.name === data.category)) {
    field<HTMLSelectElement>('category').insertAdjacentHTML('afterbegin', `<option>${esc(data.category)}</option>`);
    field('category').value = data.category;
  }
  slugEl.value = slug;

  // ---------- Tiptap ----------
  const editor = new Editor({
    element: $('[data-editor]', root),
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        paragraph: false,
        underline: false,
        strike: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: null } },
      }),
      SafeParagraph,
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: 'Yazmaya başla… Görsel eklemek için sürükleyip bırakabilir ya da yapıştırabilirsin.' }),
      Markdown,
    ],
    content: body,
    contentType: 'markdown',
    editorProps: {
      attributes: { class: 'prose', 'aria-label': 'Yazı metni', spellcheck: 'true', lang: 'tr' },
      handlePaste: (_v, e) => insertFiles(Array.from(e.clipboardData?.files ?? [])),
      handleDrop: (_v, e) => insertFiles(Array.from((e as DragEvent).dataTransfer?.files ?? [])),
    },
  });

  function insertFiles(files: File[]): boolean {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return false;
    (async () => {
      toast(imgs.length > 1 ? `${imgs.length} görsel yükleniyor…` : 'Görsel yükleniyor…');
      for (const f of imgs) {
        try {
          const m = await uploadFile(f);
          invalidateMedia();
          editor.chain().focus().setImage({ src: mediaUrl(m.name), alt: '' }).run();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
        }
      }
    })();
    return true;
  }

  // ---------- Durum ----------
  const snapshot = () => JSON.stringify({ ...readForm(), body: editor.getMarkdown() });
  let savedSnap = isNew ? '' : snapshot();
  const storeKey = () => `vv:yazi:${isNew ? 'yeni' : slug}`;

  function readForm(): PostData {
    return {
      title: titleEl.value.trim(),
      subtitle: subEl.value.trim(),
      description: field('description').value.trim(),
      date: field('date').value,
      category: field('category').value,
      cover: data.cover,
      coverAlt: field('coverAlt').value.trim(),
      draft: data.draft,
    };
  }
  const isDirty = () => {
    const s = snapshot();
    return isNew ? JSON.parse(s).title !== '' || editor.getText().trim() !== '' : s !== savedSnap;
  };

  function refresh() {
    if (!alive) return;
    const dirty = isDirty();
    const status = data.draft || isNew ? html`<span class="pill draft">Taslak</span>` : html`<span class="pill live">Yayında</span>`;
    mount($('[data-status]', root), html`${status}${dirty ? html` <span class="pill dirty">Kaydedilmedi</span>` : ''}`);
    publishBtn.textContent = !isNew && !data.draft ? 'Güncelle' : 'Yayınla';
    draftBtn.hidden = !isNew && !data.draft;
    $('[data-unpublish]', root).hidden = isNew || data.draft;
    $('[data-delete]', root).hidden = isNew;
    const live = $<HTMLAnchorElement>('[data-live]', root);
    live.hidden = isNew || data.draft;
    live.href = `/yazilar/${slug}/`;
    slugEl.disabled = !isNew;
    $('[data-slughint]', root).textContent = isNew ? 'Başlıktan otomatik oluşur. Yayınlandıktan sonra değiştirilemez.' : 'Yayınlanmış yazının adresi değiştirilemez (eski linkler kırılmasın diye).';
    const words = editor.getText().split(/\s+/).filter(Boolean).length;
    $('[data-words]', root).textContent = words.toLocaleString('tr-TR');
    $('[data-minutes]', root).textContent = String(readingMinutes(words));
    const dl = field('description').value.length;
    const dc = $('[data-desccount]', root);
    dc.textContent = `${dl} / ${DESC_MAX}`;
    dc.classList.toggle('warn', dl > DESC_MAX);
    $('[data-altfield]', root).hidden = !data.cover;
    updateToolbar();
  }

  let storeTimer = 0;
  function changed() {
    if (!alive) return;
    refresh();
    clearTimeout(storeTimer);
    storeTimer = window.setTimeout(() => {
      try {
        if (isDirty()) localStorage.setItem(storeKey(), JSON.stringify({ snap: snapshot(), baseSha: sha, at: Date.now() }));
      } catch { /* tarayıcı depolaması kapalı olabilir */ }
    }, 600);
  }

  // ---------- Kapak ----------
  function renderCover() {
    const box = $('[data-cover]', root);
    if (data.cover) {
      mount(box, html`<div class="ed-cover"><img src="${mediaUrl(data.cover)}" alt=""><div class="over">
        <button type="button" class="btn sm" data-cover-change>${icon('image')} Değiştir</button>
        <button type="button" class="btn sm danger" data-cover-remove>${icon('trash')} Kaldır</button></div></div>`);
    } else {
      mount(box, html`<button type="button" class="ed-cover-empty" data-cover-change>${icon('image')} Kapak görseli ekle</button>`);
    }
    $('[data-cover-change]', box).addEventListener('click', async () => {
      const r = await openMediaPicker({ title: 'Kapak görseli', current: data.cover });
      if (r) { data.cover = r.name; renderCover(); changed(); }
    });
    $('[data-cover-remove]', box)?.addEventListener('click', () => { data.cover = ''; renderCover(); changed(); });
  }

  // ---------- Araç çubuğu ----------
  function updateToolbar() {
    for (const t of TOOLS) {
      const b = $(`[data-tool="${t.id}"]`, root);
      if (t.active) b.setAttribute('aria-pressed', String(t.active(editor)));
    }
  }
  $('.tb', root).addEventListener('mousedown', (e) => e.preventDefault()); // seçimi kaybetme
  $('.tb', root).addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]');
    if (!b) return;
    const id = b.dataset.tool;
    if (id === 'link') return openLink();
    if (id === 'image') return insertImage();
    TOOLS.find((t) => t.id === id)?.run(editor);
  });

  function openLink() {
    const current = editor.getAttributes('link').href ?? '';
    const m = modal({
      title: 'Bağlantı',
      body: html`<label class="field"><span>Adres</span><input class="input" data-url placeholder="https://…" value="${current}"></label>`,
      footer: html`${current ? html`<button class="btn danger" data-unlink>Bağlantıyı kaldır</button>` : ''}<button class="btn" data-close>Vazgeç</button><button class="btn primary" data-ok>Uygula</button>`,
    });
    const input = $<HTMLInputElement>('[data-url]', m.el);
    input.select();
    const apply = () => {
      let url = input.value.trim();
      if (!url) return m.close();
      if (!/^(https?:\/\/|mailto:|\/|#)/i.test(url)) url = `https://${url}`;
      const chain = editor.chain().focus().extendMarkRange('link');
      if (editor.state.selection.empty && !current) chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
      else chain.setLink({ href: url }).run();
      m.close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    $('[data-ok]', m.el).addEventListener('click', apply);
    $('[data-unlink]', m.el)?.addEventListener('click', () => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); m.close(); });
  }

  async function insertImage() {
    const r = await openMediaPicker({ title: 'Yazıya görsel ekle', withAlt: true });
    if (r) editor.chain().focus().setImage({ src: mediaUrl(r.name), alt: r.alt }).run();
  }

  // ---------- Önizleme ----------
  function renderPreview() {
    const f = readForm();
    const cat = categories.find((c) => c.name === f.category);
    const words = editor.getText().split(/\s+/).filter(Boolean).length;
    mount($('[data-previewbox]', root), html`
      <div class="preview-note">${icon('eye')} Önizleme — sitede neredeyse böyle görünecek. Düzenlemeye dönmek için “Düzenle”ye bas.</div>
      <div class="preview-head">
        <div class="meta"><span class="cat" style="background:${raw(esc(cat?.color ?? '#5B4636'))}">${f.category}</span>${fmtDate(f.date)} · ${readingMinutes(words)} dk okuma</div>
        <h1>${f.title || 'Başlıksız yazı'}</h1>
        ${f.subtitle ? html`<p class="sub">${f.subtitle}</p>` : ''}
      </div>
      ${data.cover ? html`<div class="ed-cover"><img src="${mediaUrl(data.cover)}" alt="${f.coverAlt}"></div>` : ''}
      <div class="prose">${raw(marked.parse(editor.getMarkdown(), { async: false }) as string)}</div>`);
  }
  $('[data-preview]', root).addEventListener('click', () => {
    preview = !preview;
    $('[data-write]', root).hidden = preview;
    $('[data-previewbox]', root).hidden = !preview;
    mount($('[data-preview]', root), preview ? html`${icon('pen')} Düzenle` : html`${icon('eye')} Önizle`);
    if (preview) renderPreview();
    window.scrollTo({ top: 0 });
  });

  // ---------- Kaydet ----------
  function autoDescription(): string {
    let text = '';
    editor.state.doc.descendants((n) => {
      if (text) return false;
      if (n.type.name === 'paragraph' && n.textContent.trim()) text = n.textContent.trim();
      return !text;
    });
    if (text.length <= DESC_MAX) return text;
    const cut = text.slice(0, DESC_MAX);
    return cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : DESC_MAX).replace(/[,;:.\s]+$/, '') + '…';
  }

  let saving = false;
  async function save(target: 'draft' | 'publish' | 'keep', btn?: HTMLButtonElement, okMsg?: string) {
    if (saving) return;
    const f = readForm();
    if (!f.title) { toast('Önce bir başlık yaz.', 'error'); titleEl.focus(); return; }
    if (!slugEl.value) slugEl.value = slugify(f.title);
    const newSlug = slugEl.value;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newSlug)) { toast('Adres yalnızca küçük harf, rakam ve tire içerebilir.', 'error'); slugEl.focus(); return; }
    if (!f.description) {
      f.description = autoDescription();
      field('description').value = f.description;
    }
    const draft = target === 'draft' ? true : target === 'publish' ? false : data.draft;
    if (!draft && !data.cover && !(await confirmDialog('Kapak görseli yok', 'Bu yazının kapak görseli yok. Ana sayfada boş bir kutu olarak görünür. Yine de yayınlansın mı?', 'Yayınla'))) return;
    saving = true;
    if (btn) setBusy(btn, true, 'Kaydediliyor');
    try {
      const wasNew = isNew;
      const oldKey = storeKey();
      const res = await api.savePost(newSlug, { ...f, draft, body: editor.getMarkdown(), sha: isNew ? null : sha });
      sha = res.sha;
      data = { ...f, draft };
      slug = newSlug;
      isNew = false;
      slugTouched = true;
      savedSnap = snapshot();
      try { localStorage.removeItem(oldKey); localStorage.removeItem(storeKey()); } catch { /* yok say */ }
      if (wasNew) ctx.replaceRoute(`#/yazi/${slug}`);
      const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      if (alive) $('[data-saved]', root).textContent = `Son kayıt ${time}`;
      const live = ctx.mode === 'github' && !draft;
      toast(
        okMsg
          ? okMsg
          : live
            ? html`${draft ? 'Kaydedildi.' : 'Yayınlandı!'} Site yaklaşık 1 dakika içinde güncellenir.`
            : ctx.mode === 'local' ? 'Yerel olarak kaydedildi.' : 'Taslak kaydedildi.',
        'ok',
        6000,
      );
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 && isNew ? 'Bu adres başka bir yazıda kullanılıyor. Adresi değiştirip tekrar dene.' : (e as Error).message;
      toast(msg, 'error', 7000);
    } finally {
      saving = false;
      if (btn) setBusy(btn, false);
      refresh();
    }
  }

  publishBtn.addEventListener('click', () => save(isNew || data.draft ? 'publish' : 'keep', publishBtn));
  draftBtn.addEventListener('click', () => save('draft', draftBtn));
  $('[data-unpublish]', root).addEventListener('click', async (e) => {
    if (await confirmDialog('Yayından kaldırılsın mı?', 'Yazı sitede görünmez olur ama silinmez; taslak olarak kalır.', 'Yayından kaldır')) {
      save('draft', e.currentTarget as HTMLButtonElement, 'Yazı yayından kaldırıldı, taslak olarak duruyor.');
    }
  });
  $('[data-delete]', root).addEventListener('click', async () => {
    if (!(await confirmDialog('Yazı silinsin mi?', `“${data.title}” kalıcı olarak silinecek. Bu işlem panelden geri alınamaz (GitHub geçmişinde durur).`, 'Kalıcı olarak sil', true))) return;
    try {
      await api.deletePost(slug, sha!);
      try { localStorage.removeItem(storeKey()); } catch { /* yok say */ }
      savedSnap = snapshot();
      ctx.setLeaveGuard(null);
      toast('Yazı silindi');
      location.hash = '#/yazilar';
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  });

  // ---------- Etkileşimler ----------
  const autoGrow = (t: HTMLTextAreaElement) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
  for (const t of [titleEl, subEl]) {
    t.addEventListener('input', () => autoGrow(t));
    requestAnimationFrame(() => autoGrow(t));
  }
  titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); subEl.focus(); } });
  subEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.commands.focus('start'); } });
  titleEl.addEventListener('input', () => { if (isNew && !slugTouched) slugEl.value = slugify(titleEl.value); });
  slugEl.addEventListener('input', () => {
    slugTouched = true;
    const pos = slugEl.selectionStart;
    slugEl.value = slugEl.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-{2,}/g, '-');
    slugEl.setSelectionRange(pos, pos);
  });
  slugEl.addEventListener('blur', () => { slugEl.value = slugify(slugEl.value); });
  root.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('input', changed));
  editor.on('update', changed);
  editor.on('selectionUpdate', updateToolbar);

  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save(isNew ? 'draft' : 'keep', isNew || data.draft ? draftBtn : publishBtn);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && editor.isFocused) {
      e.preventDefault();
      openLink();
    }
  };
  const onUnload = (e: BeforeUnloadEvent) => { if (isDirty()) e.preventDefault(); };
  document.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onUnload);

  ctx.setLeaveGuard(async () => {
    if (isDirty() && !(await confirmDialog('Kaydedilmemiş değişiklikler var', 'Bu sayfadan çıkarsan son değişikliklerin kaybolabilir (tarayıcıda yedeği tutulur). Yine de çıkılsın mı?', 'Çık'))) return false;
    alive = false;
    clearTimeout(storeTimer);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    editor.destroy();
    return true;
  });

  // ---------- Kaydedilmemiş yedek ----------
  try {
    const stored = JSON.parse(localStorage.getItem(storeKey()) ?? 'null');
    if (stored && stored.snap !== savedSnap && (isNew || stored.baseSha === sha)) {
      const when = new Date(stored.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
      const banner = $('[data-banner]', root);
      mount(banner, html`<div class="banner"><span class="grow">Bu yazının kaydedilmemiş bir yedeği var (${when}).</span><button class="btn sm" data-discard>Yok say</button><button class="btn sm primary" data-restore>Geri yükle</button></div>`);
      $('[data-restore]', banner).addEventListener('click', () => {
        const s = JSON.parse(stored.snap);
        for (const k of ['title', 'subtitle', 'description', 'date', 'category', 'coverAlt'] as const) field(k).value = s[k] ?? '';
        data.cover = s.cover ?? '';
        editor.commands.setContent(s.body ?? '', { contentType: 'markdown' });
        renderCover();
        [titleEl, subEl].forEach(autoGrow);
        banner.innerHTML = '';
        changed();
      });
      $('[data-discard]', banner).addEventListener('click', () => { localStorage.removeItem(storeKey()); banner.innerHTML = ''; });
    }
  } catch { /* yok say */ }

  renderCover();
  refresh();
  if (isNew) titleEl.focus();

}
