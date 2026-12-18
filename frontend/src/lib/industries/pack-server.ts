// Серверная выдача пакета справочника с проверкой доступа.
// Файлы пакетов лежат в src/data/industries/ (НЕ в public/): иначе платный контент можно было бы скачать прямой ссылкой.
// Нужен доступ к диску сервера (VPS / next start); на serverless-хостинге файлы вне public могут не попасть в сборку.

import fs from 'fs'
import path from 'path'
import { HttpError } from '@/lib/community/http'
import type { Viewer } from '@/lib/community/auth'
import { accessInfo } from '@/lib/community/entitlements'
import { getIndustry } from './registry'
import type { PackEdge, PackNode, PackPayload } from './pack-types'

interface RawPack {
  schema: number
  industry: string
  title: string
  generatedAt: string
  previewFamily: string
  categories: PackPayload['categories']
  companies: PackPayload['companies']
  families: Omit<PackPayload['families'][number], 'nodeCount'>[]
  nodes: PackNode[]
  edges: PackEdge[]
  meta: PackPayload['meta']
}

const cache = new Map<string, { mtime: number; pack: RawPack }>()

function loadPack(id: string): RawPack | null {
  if (!/^[a-z0-9-]+$/.test(id)) return null
  const file = path.join(process.cwd(), 'src', 'data', 'industries', `${id}.json`)
  try {
    const st = fs.statSync(file)
    const hit = cache.get(id)
    if (hit && hit.mtime === st.mtimeMs) return hit.pack
    const pack = JSON.parse(fs.readFileSync(file, 'utf8')) as RawPack
    cache.set(id, { mtime: st.mtimeMs, pack })
    return pack
  } catch {
    return null
  }
}

export function packSvc(viewer: Viewer | null, industryId: string): PackPayload {
  const def = getIndustry(industryId)
  if (!def) throw new HttpError(404, 'Справочник не найден.')
  if (def.status === 'planned') throw new HttpError(404, 'Справочник ещё не подключён.')
  const pack = loadPack(def.id)
  if (!pack) throw new HttpError(404, 'Пакет данных этого справочника не найден.')

  const families = pack.families.map(f => ({ ...f, nodeCount: pack.nodes.filter(n => n.family === f.id).length }))
  const base = {
    industry: pack.industry, title: pack.title, generatedAt: pack.generatedAt,
    categories: pack.categories, companies: pack.companies, families, meta: pack.meta,
  }

  if (accessInfo(viewer, def).allowed) {
    return { ...base, locked: false, nodes: pack.nodes, edges: pack.edges, previewFamily: null }
  }
  // Превью: одно семейство целиком. Остальное отдаётся только тем, у кого есть доступ.
  const nodes = pack.nodes.filter(n => n.family === pack.previewFamily)
  const ids = new Set(nodes.map(n => n.id))
  return {
    ...base, locked: true, nodes,
    edges: pack.edges.filter(e => ids.has(e.source) && ids.has(e.target)),
    previewFamily: pack.previewFamily,
  }
}
