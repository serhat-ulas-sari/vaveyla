# Vaveyla — Serhat Ulaş Sarı

Statik kişisel site. Derleme adımı yok; `index.html` dosyasını tarayıcıda açman yeterli.

- `index.html` — ana sayfa (hero, hakkımda, alanlar, yazılar + kategori filtresi, iletişim)
- `yazilar/` — her yazının okuma sayfası
- `2026/...` — eski Blogger adreslerinden yeni yazı sayfalarına yönlendirmeler (Google'daki eski linkler kırılmasın diye)
- `assets/site/img/` — kolaj görseller, AVIF + WebP olarak birkaç boyutta (tarayıcı ekrana uygun olanı indirir); `og-*.jpg` sosyal medya önizlemeleri
- `404.html` — bulunamayan sayfa
- `robots.txt`, `sitemap.xml` — arama motorları için (yeni yazı ekleyince sitemap'e de bir satır ekle)

Orijinal büyük görseller site dışında, `../kaynak-gorseller/` klasöründe durur.

Yeni yazı eklemek için:
1. Kapak görselini hazırla: `python ../kaynak-gorseller/gorsel-hazirla.py kapak.jpg yeniyazi`
2. `yazilar/` içindeki bir dosyayı kopyala; metni, `<head>` içindeki başlık/açıklama/canonical/tarih bilgilerini ve görsel adlarını (`kapak-yeniyazi-…`, `og-yeniyazi.jpg`) değiştir.
3. `index.html` içindeki Yazılar bölümüne bir kart ekle, `sitemap.xml`'e adresini yaz.

Yayına alma: Vercel / Netlify / Hostinger'a klasörü olduğu gibi yükle, alan adını (serhatulassari.com.tr) bağla.
