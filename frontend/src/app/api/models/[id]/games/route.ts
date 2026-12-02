/**
 * GET /api/models/[id]/games — в каких играх встречается модель (вкладка «В играх» на /model/[slug]).
 *
 * [id] — тот же modelSlug (или id узла), что и у /api/models/[id]: узлы graph.json с одинаковым (modelSlug || id)
 * образуют модель, каждый узел — её поколение. Данные игр лежат по маркам в public/data/games/<brandId>.json
 * (собирает scripts/scrape-igcd.js из IGCD.net — Internet Game Cars Database; источник обязателен к показу).
 * Путь под /api/models — публичный (исключён в matcher middleware), ответ зависит только от файлов деплоя → CDN-кэш.
 */
import { NextResponse } from 'next/server'
import { CDN_CACHE_DATA, CDN_CACHE_MISS } from '@/lib/cdn-cache'
import { classifyGame, kindRank, type GameKind } from '@/lib/racing-games'
import fs from 'fs'
import path from 'path'

export const dynamic = 'force-dynamic'

interface GraphNode { id: string; label: string; year?: number; brandId: string; modelSlug?: string }
interface StoredGame { title: string; year: number | null; vehicles: number; modelYears: number[]; vehicleIds: number[] }
interface BrandGames {
  fetchedAt?: string
  nodes: Record<string, { games: StoredGame[] }>
  shared: { nodeIds: string[]; games: StoredGame[] }[]
}
interface GameRow {
  title: string; year: number | null; kind: GameKind; vehicles: number; modelYears: number[]
  generations: { id: string; label: string; year?: number }[]; igcdUrl: string | null
}

const IGCD_URL = 'https://www.igcd.net/'
const DATA = path.join(process.cwd(), 'public', 'data')
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9а-яё]+/g, '')

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const key = params.id
  let nodes: GraphNode[]
  try {
    nodes = JSON.parse(fs.readFileSync(path.join(DATA, 'evolution', 'graph.json'), 'utf-8')).nodes
  } catch {
    return NextResponse.json({ error: 'graph data unavailable' }, { status: 500 })
  }
  const group = nodes.filter(n => (n.modelSlug || n.id) === key)
  if (!group.length) return NextResponse.json({ error: 'model not found' }, { status: 404, headers: CDN_CACHE_MISS })

  // brandId берётся из графа (не из запроса) — путь к файлу не зависит от ввода пользователя
  const brandId = group[0]?.brandId ?? ''
  let brand: BrandGames | null = null
  try { brand = JSON.parse(fs.readFileSync(path.join(DATA, 'games', `${brandId}.json`), 'utf-8')) } catch { /* данных по марке ещё нет */ }

  const rows = new Map<string, GameRow>()
  const ids = new Set(group.map(n => n.id))
  const add = (g: StoredGame, node?: GraphNode) => {
    const k = `${norm(g.title)}|${g.year ?? 0}`
    let r = rows.get(k)
    if (!r) { r = { title: g.title, year: g.year, kind: classifyGame(g.title), vehicles: 0, modelYears: [], generations: [], igcdUrl: null }; rows.set(k, r) }
    r.vehicles += g.vehicles
    for (const y of g.modelYears) if (!r.modelYears.includes(y)) r.modelYears.push(y)
    if (node && !r.generations.some(x => x.id === node.id)) r.generations.push({ id: node.id, label: node.label, year: node.year })
    if (!r.igcdUrl && g.vehicleIds?.length) r.igcdUrl = `${IGCD_URL}vehicle.php?id=${g.vehicleIds[0]}`
  }
  if (brand) {
    for (const n of group) for (const g of brand.nodes[n.id]?.games ?? []) add(g, n)
    for (const s of brand.shared ?? []) if (s.nodeIds.some(id => ids.has(id))) for (const g of s.games) add(g)
  }

  const games = Array.from(rows.values()).sort((a, b) =>
    kindRank(a.kind) - kindRank(b.kind) || (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title))
  const counts = {
    total: games.length,
    sim: games.filter(g => g.kind === 'sim').length,
    racing: games.filter(g => g.kind === 'racing').length,
    other: games.filter(g => g.kind === 'other').length,
  }
  return NextResponse.json({
    slug: key,
    available: games.length > 0,
    covered: brand !== null, // false = данные по этой марке ещё не собраны (обход IGCD идёт постепенно), true = марка обработана
    multiGeneration: group.length > 1,
    source: { name: 'IGCD.net', url: IGCD_URL, fetchedAt: brand?.fetchedAt ?? null },
    games,
    counts,
  }, { headers: games.length ? CDN_CACHE_DATA : CDN_CACHE_MISS })
}
