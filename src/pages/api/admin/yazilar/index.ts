import type { APIRoute } from 'astro';
import { listPosts } from '../../../../lib/server/content';
import { handle, json } from '../../../../lib/server/http';

export const prerender = false;

export const GET: APIRoute = () => handle(async () => json({ posts: await listPosts() }));
