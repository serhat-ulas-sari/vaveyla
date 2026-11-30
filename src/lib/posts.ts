import { getCollection, type CollectionEntry } from 'astro:content';
import kategoriler from '../data/kategoriler.json';

export type Post = CollectionEntry<'yazilar'>;

/** Yayındaki yazılar, en yeni önce. Taslaklar sitede hiç üretilmez. */
export async function getPosts(): Promise<Post[]> {
  const all = await getCollection('yazilar', ({ data }) => !data.draft);
  return all.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

export const categories: { name: string; color: string }[] = kategoriler;

export function categoryColor(name: string): string {
  return categories.find((c) => c.name === name)?.color ?? '#5B4636';
}

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const formatDate = (d: Date) => dateFmt.format(d);
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Dakika cinsinden okuma süresi (dakikada ~200 kelime). */
export function readingTime(markdown: string | undefined): number {
  const words = (markdown ?? '').replace(/[#>*_`\-\[\]()!]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
