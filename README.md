# Vaveyla — Serhat Ulaş Sarı

Kişisel site ve blog. [Astro](https://astro.build) ile derlenir, Vercel'de yayınlanır. Yazılar `/admin` adresindeki panelden yazılıp yayınlanır.

## Nasıl çalışır?

```
Panel (/admin) ──kaydet──▶ GitHub deposu (commit) ──▶ Vercel yeniden derler (~1 dk) ──▶ site güncel
```

- Veritabanı yok. Her yazı `src/content/yazilar/<adres>.md` dosyasıdır, her görsel `src/assets/medya/` içindedir.
- Panel kaydettiğinde GitHub'a commit atar; yazıların tüm geçmişi GitHub'da saklanır, istenirse eski sürüme dönülebilir.
- Görseller yüklenirken tarayıcıda 2400px'e küçültülür; site derlenirken her biri otomatik olarak AVIF/WebP'ye çevrilip ekran boyutlarına göre üretilir.
- Taslak yazılar (`draft: true`) sitede hiç oluşturulmaz.

## Panel

| Bölüm | Ne yapar |
| --- | --- |
| **Yazılar** | Listele, ara, yayında/taslak filtrele, yeni yazı aç |
| **Editör** | Biçimlendirmeli yazı alanı (başlıklar, kalın/italik, bağlantı, alıntı, liste, kod, ayraç, görsel). Görseli sürükle-bırak ya da yapıştır. Önizleme, taslak/yayınla/güncelle/yayından kaldır/sil, kapak görseli, kategori, tarih, adres, özet. `Ctrl+S` kaydeder. Kaydedilmemiş değişiklikler tarayıcıda yedeklenir. |
| **Medya** | Görsel yükle (çoklu), hangi yazıda kullanıldığını gör, kullanılmayanları sil |
| **Kategoriler** | Ekle, renk değiştir, boş olanları sil |

## Vercel kurulumu (bir kez)

1. **GitHub token'ı oluştur:** GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate.
   - Repository access: *Only select repositories* → `vaveyla`
   - Permissions → Repository → **Contents: Read and write** (başka bir şey gerekmez)
2. **Vercel'de projeyi aç:** vercel.com → Add New → Project → `serhat-ulas-sari/vaveyla` deposunu içe aktar. Framework otomatik "Astro" seçilir.
3. **Ortam değişkenlerini ekle** (Settings → Environment Variables), ayrıntılar `.env.example` içinde:
   - `ADMIN_PASSWORD` — panel şifren (uzun ve benzersiz olsun)
   - `SESSION_SECRET` — en az 32 karakterlik rastgele metin
   - `GITHUB_TOKEN` — 1. adımdaki token
4. **Deploy** et. Ardından Settings → Domains'ten `serhatulassari.com.tr` alan adını bağla.

Panel: `https://serhatulassari.com.tr/admin`

## Yerelde çalıştırma

```bash
npm install
cp .env.example .env   # ADMIN_PASSWORD ve SESSION_SECRET'i doldur
npm run dev            # http://localhost:4321  ·  panel: /admin
```

`.env` içinde `GITHUB_TOKEN` yoksa panel **yerel modda** çalışır: kayıtlar doğrudan bu klasördeki dosyalara yazılır.

## Klasörler

- `src/pages/` — site sayfaları (`index.astro`, `yazilar/[slug].astro`, `404.astro`) ve panel (`admin/`, `api/admin/`)
- `src/content/yazilar/` — yazılar (Markdown)
- `src/assets/medya/` — yazı görselleri · `src/assets/site/` — sitenin kendi görselleri
- `src/data/kategoriler.json` — kategoriler ve renkleri
- `src/admin/` — panel arayüzü · `src/lib/server/` — panel sunucu kodu (oturum, GitHub, doğrulama)
- `astro.config.mjs` — site adresi, eski adres yönlendirmeleri, ortam değişkenleri
