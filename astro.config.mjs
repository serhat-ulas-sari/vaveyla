// @ts-check
import { defineConfig, envField } from 'astro/config';
import vercel from '@astrojs/vercel';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://serhatulassari.com.tr',
  adapter: vercel(),
  integrations: [
    sitemap({ filter: (page) => !page.includes('/admin') }),
  ],
  env: {
    schema: {
      // Panel girişi. Vercel > Project > Settings > Environment Variables içinde tanımlanır.
      ADMIN_PASSWORD: envField.string({ context: 'server', access: 'secret', optional: true }),
      SESSION_SECRET: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Panelin yazıları kaydettiği GitHub deposu. Token yoksa ve geliştirme modundaysan dosyalar yerel diske yazılır.
      GITHUB_TOKEN: envField.string({ context: 'server', access: 'secret', optional: true }),
      GITHUB_REPO: envField.string({ context: 'server', access: 'secret', default: 'serhat-ulas-sari/vaveyla' }),
      GITHUB_BRANCH: envField.string({ context: 'server', access: 'secret', default: 'main' }),
    },
  },
  // Eski adresler kırılmasın: önceki statik sitenin .html adresleri ve Blogger adresleri.
  redirects: {
    '/yazilar/iran.html': '/yazilar/iran/',
    '/yazilar/kaygi.html': '/yazilar/kaygi/',
    '/yazilar/emlakcidan-dunya-lideri.html': '/yazilar/emlakcidan-dunya-lideri/',
    '/yazilar/teknolojiye-kole-olma.html': '/yazilar/teknolojiye-kole-olma/',
    '/2026/01/blog-post.html': '/yazilar/teknolojiye-kole-olma/',
    '/2026/01/searchlabelFelsefe.html': '/yazilar/kaygi/',
    '/2026/02/emlakcdan-dunya-lideri.html': '/yazilar/emlakcidan-dunya-lideri/',
    '/2026/04/iran-imparatorluklarn-gercek-mezarlg-m.html': '/yazilar/iran/',
    '/index.html': '/',
  },
});
