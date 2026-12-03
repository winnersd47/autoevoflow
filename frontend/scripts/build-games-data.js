#!/usr/bin/env node
'use strict'
/**
 * build-games-data.js — открытые данные вкладки «В играх»: public/data/games/<brandId>.json.
 *
 * В открытые данные попадают ТОЛЬКО соответствия «модель (узел графа) → игры, где она присутствует»: название игры и год игры.
 * Ничего про источник (название, адреса, id записей, страницы марок), ничего про количество вариантов, годы моделей в игре и время обхода.
 * Исходные (сырые) данные обхода остаются в закрытом кэше .cache/games-raw/<brandId>.json (их пишет scripts/scrape-game-cars.js).
 *
 * Формат файла марки (компактно: игры вынесены в таблицу, узлы ссылаются на неё номерами):
 *   { "v": 1,
 *     "games":  [ ["Forza Motorsport", 2023], ... ],          // таблица игр марки: [название, год|null]
 *     "nodes":  { "<id узла графа>": [номер игры, ...] },      // игры, где встречается именно это поколение
 *     "shared": [ { "nodeIds": ["<id>", ...], "games": [номер, ...] } ] }   // игры, где встречается модель, а поколение неизвестно
 * Файл есть у каждой обработанной марки (даже без игр) — по нему API отличает «обработано, игр не нашли» от «ещё собирается».
 *
 *   node scripts/build-games-data.js                    — все файлы из .cache/games-raw → public/data/games
 *   node scripts/build-games-data.js --raw=dir --out=dir --graph=path   — другие каталоги/граф
 *   --only-graph-ids   узлы, которых нет в графе, отбрасываются (по умолчанию граф берётся локальный; для публикации — граф с origin)
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
const RAW = arg('raw', path.join(ROOT, '.cache', 'games-raw'))
const OUT = arg('out', path.join(ROOT, 'public', 'data', 'games'))
const GRAPH = arg('graph', path.join(ROOT, 'public', 'data', 'evolution', 'graph.json'))

// Сырой файл марки → открытый (чистая функция: удобно проверять и использовать из скрипта выкладки)
// Игры, в названии которых упомянут сам источник (бывают любительские игры с таким названием), в открытые данные не берём.
// Шаблон названий источника — настройка GAME_CARS_HIDE_TITLES (регулярное выражение без слэшей, frontend/.env.local): в репозитории имя источника не хранится.
const { envOf } = require('./lib/game-cars')
const hideRe = () => { const p = envOf('GAME_CARS_HIDE_TITLES'); return p ? new RegExp(p, 'i') : null }
function toPublic(raw, knownIds) {
  const table = [], index = new Map()
  const hide = hideRe()
  const clean = games => (games || []).filter(g => !(hide && hide.test(String(g.title))))
  const idOf = g => {
    const key = `${String(g.title).toLowerCase()}|${g.year || 0}`
    if (!index.has(key)) { index.set(key, table.length); table.push([g.title, g.year || null]) }
    return index.get(key)
  }
  const keep = id => !knownIds || knownIds.has(id)
  const nodes = {}
  for (const [id, v] of Object.entries(raw.nodes || {})) {
    if (!keep(id)) continue
    const idxs = [...new Set(clean(v.games).map(idOf))]
    if (idxs.length) nodes[id] = idxs
  }
  const shared = []
  for (const s of raw.shared || []) {
    const ids = (s.nodeIds || []).filter(keep)
    const idxs = [...new Set(clean(s.games).map(idOf))]
    if (ids.length && idxs.length) shared.push({ nodeIds: ids, games: idxs })
  }
  return { v: 1, games: table, nodes, shared }
}

function main() {
  const known = new Set(JSON.parse(fs.readFileSync(GRAPH, 'utf8')).nodes.map(n => n.id))
  if (!fs.existsSync(RAW)) { console.error(`Нет каталога сырых данных: ${RAW}`); process.exit(2) }
  fs.mkdirSync(OUT, { recursive: true })
  let n = 0, bytes = 0, games = 0
  for (const f of fs.readdirSync(RAW).filter(x => x.endsWith('.json')).sort()) {
    const raw = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'))
    const pub = toPublic(raw, process.argv.includes('--only-graph-ids') ? known : null)
    const text = JSON.stringify(pub)
    fs.writeFileSync(path.join(OUT, f), text)
    n++; bytes += text.length; games += pub.games.length
  }
  console.log(`Собрано файлов: ${n}, ${(bytes / 1048576).toFixed(2)} МБ, строк в таблицах игр: ${games} → ${OUT}`)
}

if (require.main === module) main()
module.exports = { toPublic }
