/**
 * GET /api/stats/platform — честные цифры и «любопытные факты» для главной страницы, посчитанные по данным графа
 * (public/data/evolution/graph.json) и спискам игр (public/data/games/*.json). Никаких выдуманных значений: если данных нет — поля нули/null.
 * Путь /api/stats исключён из auth-middleware (публичные данные) — см. matcher в src/middleware.ts; ответ зависит только от файлов деплоя → CDN-кэш.
 */
import { NextResponse } from 'next/server'
import { CDN_CACHE_DATA } from '@/lib/cdn-cache'
import fs from 'fs'
import path from 'path'

export const dynamic = 'force-dynamic'

interface Node { id: string; label: string; year?: number; brandId: string; brandName?: string; modelSlug?: string }
interface Edge { source: string; target: string; type?: string }

const DATA = path.join(process.cwd(), 'public', 'data')
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9а-яё]+/g, '')
let cache: { key: string; body: unknown } | null = null

function countGames(): number {
  const dir = path.join(DATA, 'games')
  let files: string[] = []
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')) } catch { return 0 }
  const seen = new Set<string>()
  for (const f of files) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'))
      for (const g of d.games ?? []) seen.add(`${norm(String(g[0]))}|${g[1] ?? 0}`)
    } catch { /* повреждённый файл пропускаем */ }
  }
  return seen.size
}

function compute() {
  const graph = JSON.parse(fs.readFileSync(path.join(DATA, 'evolution', 'graph.json'), 'utf-8'))
  const nodes: Node[] = graph.nodes
  const edges: Edge[] = graph.edges
  const byId = new Map(nodes.map(n => [n.id, n]))
  const brandName = (n: Node) => n.brandName || n.brandId
  const slugOf = (n: Node) => n.modelSlug || n.id

  const brands = new Set(nodes.map(n => n.brandId))
  const models = new Set(nodes.map(slugOf))
  const years = nodes.map(n => n.year).filter((y): y is number => typeof y === 'number' && y > 1800)

  // самое старое поколение
  const oldest = nodes.filter(n => typeof n.year === 'number' && n.year > 1800).sort((a, b) => (a.year as number) - (b.year as number))[0]

  // бренд с наибольшим числом поколений
  const perBrand = new Map<string, { n: Node; count: number }>()
  for (const n of nodes) { const e = perBrand.get(n.brandId); if (e) e.count++; else perBrand.set(n.brandId, { n, count: 1 }) }
  const topBrand = Array.from(perBrand.values()).sort((a, b) => b.count - a.count)[0]

  // самая длинная непрерывная цепочка преемников (evolves_into)
  const next = new Map<string, string[]>()
  for (const e of edges) {
    if (e.type !== 'evolves_into' || !byId.has(e.source) || !byId.has(e.target)) continue
    const arr = next.get(e.source); if (arr) arr.push(e.target); else next.set(e.source, [e.target])
  }
  const memo = new Map<string, string[]>(), visiting = new Set<string>()
  const longestFrom = (id: string): string[] => {
    const hit = memo.get(id); if (hit) return hit
    if (visiting.has(id)) return [id]
    visiting.add(id)
    let best = [id]
    for (const t of next.get(id) ?? []) { const r = longestFrom(t); if (r.length + 1 > best.length) best = [id, ...r] }
    visiting.delete(id)
    memo.set(id, best)
    return best
  }
  let chain: string[] = []
  for (const n of nodes) { const r = longestFrom(n.id); if (r.length > chain.length) chain = r }
  const first = byId.get(chain[0] ?? ''), last = byId.get(chain[chain.length - 1] ?? '')

  return {
    totalBrands: brands.size,
    totalModels: models.size,
    totalGenerations: nodes.length,
    evolutionConnections: edges.length,
    totalGames: countGames(),
    yearRange: years.length ? [Math.min(...years), Math.max(...years)] : null,
    facts: {
      oldest: oldest ? { year: oldest.year, brand: brandName(oldest), label: oldest.label, slug: slugOf(oldest) } : null,
      mostGenerations: topBrand ? { brand: brandName(topBrand.n), brandId: topBrand.n.brandId, count: topBrand.count } : null,
      longestChain: first && last && chain.length > 2 ? {
        count: chain.length, brand: brandName(first),
        from: { label: first.label, year: first.year }, to: { label: last.label, year: last.year, slug: slugOf(last) },
      } : null,
    },
  }
}

export async function GET() {
  try {
    const stat = fs.statSync(path.join(DATA, 'evolution', 'graph.json'))
    const key = `${stat.mtimeMs}:${stat.size}`
    if (!cache || cache.key !== key) cache = { key, body: compute() }
    return NextResponse.json(cache.body, { headers: CDN_CACHE_DATA })
  } catch {
    return NextResponse.json({ error: 'graph data unavailable' }, { status: 500 })
  }
}
