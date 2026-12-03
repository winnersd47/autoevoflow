/**
 * GET /api/models/[id]/gallery — фотографии модели для вкладки «Галерея» на /model/[slug].
 *
 * [id] — тот же modelSlug (или id узла), что и у /api/models/[id]. Фото лежат в public/data/gallery/<modelSlug>.json (наполняет
 * scripts/fill-gallery-commons.js из Wikimedia Commons): адрес для показа, оригинал, поколение и подпись — автор и лицензия (обязательны к
 * показу по условиям лицензий CC BY / CC BY-SA). Путь под /api/models публичный (исключён в matcher middleware) → CDN-кэш.
 * Имя файла берётся только из известных ключей графа, не из запроса.
 */
import { NextResponse } from 'next/server'
import { CDN_CACHE_DATA, CDN_CACHE_MISS } from '@/lib/cdn-cache'
import fs from 'fs'
import path from 'path'

export const dynamic = 'force-dynamic'

interface GraphNode { id: string; modelSlug?: string }
interface GalleryImage {
  id: string; gen: string; genLabel: string; url: string; full: string; w: number; h: number; title: string
  credit: { author: string; license: string; licenseUrl: string; pageUrl: string }
}

const DATA = path.join(process.cwd(), 'public', 'data')

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const key = params.id
  let nodes: GraphNode[]
  try {
    nodes = JSON.parse(fs.readFileSync(path.join(DATA, 'evolution', 'graph.json'), 'utf-8')).nodes
  } catch {
    return NextResponse.json({ error: 'graph data unavailable' }, { status: 500 })
  }
  if (!/^[a-z0-9-]+$/.test(key) || !nodes.some(n => (n.modelSlug || n.id) === key)) {
    return NextResponse.json({ error: 'model not found' }, { status: 404, headers: CDN_CACHE_MISS })
  }
  let images: GalleryImage[] = []
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DATA, 'gallery', `${key}.json`), 'utf-8'))
    if (Array.isArray(d.images)) images = d.images
  } catch { /* галереи для этой модели ещё нет */ }
  return NextResponse.json(
    { slug: key, available: images.length > 0, images },
    { headers: images.length ? CDN_CACHE_DATA : CDN_CACHE_MISS },
  )
}
