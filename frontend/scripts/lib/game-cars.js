'use strict'
/**
 * game-cars.js — доступ к публичной базе «какие автомобили в каких играх» и сопоставление её моделей с узлами нашего графа:
 * «в каких играх встречается машина». Адрес базы в репозитории НЕ хранится: переменная окружения GAME_CARS_BASE_URL
 * (строка в frontend/.env.local, со слэшем на конце).
 *
 * Правила обхода (проверено 30.11.2026 по robots.txt и FAQ базы: условий использования и запрета роботов нет). Обход бережный:
 *  • честный User-Agent с адресом проекта; пауза между СЕТЕВЫМИ запросами (по умолчанию 2 с); страницы кэшируются на диск
 *    (.cache/game-cars, в .gitignore) — повторный запуск не ходит в сеть за уже скачанным;
 *  • берутся только страницы марок и моделей, которые есть в нашем графе; картинки не скачиваются и не хранятся;
 *  • при общей блокировке (403 и на robots.txt, капча, «Just a moment») обход ОСТАНАВЛИВАЕТСЯ с ошибкой — защиту от роботов не обходим;
 *  • сохраняются только факты (название игры, год игры, год модели в игре, id записи).
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

// Значение настройки: переменная окружения или строка KEY=VALUE в frontend/.env.local
function readEnvLocal(key) {
  try {
    for (const line of fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
      if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, '')
    }
  } catch { /* файла нет */ }
  return ''
}
const envOf = key => process.env[key] || readEnvLocal(key)
const baseUrl = () => {
  const b = envOf('GAME_CARS_BASE_URL')
  if (!b) throw new Error('Не задан GAME_CARS_BASE_URL — адрес базы автомобилей в играх (строка в frontend/.env.local, со слэшем на конце)')
  return b.endsWith('/') ? b : b + '/'
}
const UA = 'AutoEvoFlow-research/1.0 (+https://autoevo.agc-flow.online)'
const sleep = ms => new Promise(r => setTimeout(r, ms))

class BlockedError extends Error {}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
}
const text = s => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

// ── загрузка с кэшем и паузой ───────────────────────────────────────────────────────────────────────────────
const FORBIDDEN_TTL = 30 * 864e5 // запретная страница не запрашивается повторно 30 дней
const MAX_FORBIDDEN_PER_RUN = 5 // больше «закрытых» страниц за один запуск — уже похоже на блокировку, а не на единичную страницу

class Fetcher {
  constructor({ cacheDir, delayMs = 2000, refresh = false, offline = false, log = () => {}, forbiddenFile } = {}) {
    this.cacheDir = cacheDir; this.delayMs = delayMs; this.refresh = refresh; this.offline = offline; this.log = log
    this.last = 0; this.stats = { network: 0, cached: 0, forbidden: 0 }
    if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true })
    // страницы, на которые сайт при живом остальном ответил 403: записываем и больше не просим (см. get)
    this.forbiddenFile = forbiddenFile !== undefined ? forbiddenFile : (cacheDir ? path.join(cacheDir, '..', 'game-cars-forbidden.json') : null)
    this.forbidden = new Map(); this.runForbidden = 0
    try { for (const [u, t] of Object.entries(JSON.parse(fs.readFileSync(this.forbiddenFile, 'utf8')))) if (Date.now() - Date.parse(t) < FORBIDDEN_TTL) this.forbidden.set(u, t) } catch { /* файла нет — список пуст */ }
  }
  // Жив ли сайт в целом: один лёгкий запрос robots.txt (не из кэша). 403/капча на нём = блокировка всего
  async siteAlive() {
    await sleep(this.delayMs)
    try {
      const r = await fetch(baseUrl() + 'robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
      return r.ok
    } catch { return false }
  }
  markForbidden(url) {
    this.forbidden.set(url, new Date().toISOString()); this.runForbidden++
    if (this.forbiddenFile) { try { fs.writeFileSync(this.forbiddenFile, JSON.stringify(Object.fromEntries(this.forbidden), null, 1)) } catch { /* не критично */ } }
    if (this.runForbidden > MAX_FORBIDDEN_PER_RUN) throw new BlockedError(`уже ${this.runForbidden} страниц ответили 403 за один запуск — похоже на блокировку, а не на единичные закрытые страницы; обход остановлен`)
  }
  async get(rel) {
    const url = rel.startsWith('http') ? rel : baseUrl() + rel.replace(/^\//, '')
    const file = this.cacheDir ? path.join(this.cacheDir, crypto.createHash('sha1').update(url).digest('hex') + '.html') : null
    if (file && !this.refresh && fs.existsSync(file)) { this.stats.cached++; return fs.readFileSync(file, 'utf8') }
    if (this.forbidden.has(url)) { this.stats.forbidden++; return null } // эту страницу сайт уже закрыл для нас — повторно не просим
    if (this.offline) { this.stats.missing = (this.stats.missing || 0) + 1; return null } // офлайн: только кэш, в сеть не ходим
    for (let attempt = 1; attempt <= 3; attempt++) {
      const wait = this.last + this.delayMs - Date.now()
      if (wait > 0) await sleep(wait)
      this.last = Date.now()
      // весь запрос ВМЕСТЕ с чтением тела под повтором: таймаут бывает и на чтении ответа, а не только на соединении
      let html
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(60_000) })
        if (res.status === 403) {
          // 403 на ОДНОЙ странице при живом сайте (robots.txt отвечает) — закрыта именно она (02.12–03.12.2026: одна и та же страница модели
          // дважды через 8 часов, пока рядом скачались ещё ~1 650): пропускаем и больше не просим, обход продолжается в прежнем темпе.
          // 403 и на robots.txt — блокировка всего сайта: останавливаемся, защиту не обходим.
          if (await this.siteAlive()) { this.markForbidden(url); return null }
          throw new BlockedError(`403 на ${url} и сайт не отвечает на robots.txt — защита от роботов, обход запрещён`)
        }
        if (res.status === 429 || res.status === 503) {
          const ra = Number(res.headers.get('retry-after')) || 0
          await sleep(Math.max(ra * 1000, 15_000 * attempt)); continue
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        html = await res.text()
      } catch (e) {
        if (e instanceof BlockedError) throw e
        if (attempt === 3) throw new Error(`${url}: ${e.message}`)
        await sleep(5000 * attempt); continue
      }
      if (/just a moment|cf-chl|captcha|are you a robot/i.test(html.slice(0, 4000))) throw new BlockedError(`защита от роботов на ${url} — обход запрещён`)
      this.stats.network++
      if (file) fs.writeFileSync(file, html)
      return html
    }
    throw new Error(`${url}: попытки исчерпаны`)
  }
  /**
   * Страница вместе со всеми продолжениями. Источник показывает не больше 120 карточек: дальше ссылки «?…&page=N»
   * (в середине списка номера скрыты за «…», поэтому идём по номерам до наибольшего из увиденных).
   * Это относится ко ВСЕМ спискам: марки по странам, модели марки, записи модели. → массив HTML (пустой, если офлайн и страницы нет в кэше).
   */
  async getPaged(rel) {
    const first = await this.get(rel)
    if (first == null) return []
    const pages = [first]
    const base = rel.split('?')[0]
    let { max, template } = parsePagination(first)
    for (let p = 2; template && p <= Math.min(max, MAX_PAGES); p++) {
      const html = await this.get(base + template(p))
      if (html == null) break
      pages.push(html)
      max = Math.max(max, parsePagination(html).max)
    }
    return pages
  }
}

const MAX_PAGES = 80 // предохранитель от зацикливания при изменении вёрстки

// Ссылки постраничной навигации: <a class='page-link' href='?id=Ferrari&pays=IT&sortStyle=alpha&page=2'> → наибольший номер и шаблон адреса
function parsePagination(html) {
  let max = 1, template = null
  for (const m of String(html).matchAll(/<a\b[^>]*>/g)) {
    if (!/class=['"][^'"]*page-link/.test(m[0])) continue
    const href = /href=['"]([^'"]*)['"]/.exec(m[0])
    const h = href ? decodeEntities(href[1]) : '' // в разметке бывает и «&», и «&amp;»
    const page = /[?&]page=(\d+)/.exec(h)
    if (!page) continue
    max = Math.max(max, Number(page[1]))
    if (!template) template = p => h.replace(/([?&]page=)\d+/, `$1${p}`)
  }
  return { max, template }
}

// ── разбор страниц ──────────────────────────────────────────────────────────────────────────────────────────
const cards = html => String(html).split('card card-custom2').slice(1)

// Список марок по стране: marques.php?pays=RU → [{ make, pays, count? }]
function parseMakeIndex(html) {
  const out = new Map()
  for (const m of String(html).matchAll(/marque\.php\?id=([^&"]+)&amp;pays=([A-Z]*)"/g)) {
    const make = decodeEntities(decodeURIComponent(m[1].replace(/\+/g, ' ')))
    const k = `${make}|${m[2]}` // ключ «марка + страна»: у GAZ отдельные страницы RU (современные) и RS (советские)
    if (!out.has(k)) out.set(k, { make, pays: m[2] })
  }
  return [...out.values()]
}

// Страница марки: marque.php?id=GAZ → модели со счётчиком записей и ссылкой на страницу модели
function parseMakeModels(html) {
  const out = []
  for (const c of cards(html)) {
    const href = /href="(marque2\.php\?[^"]+)"/.exec(c)
    if (!href) continue
    const title = text((/<h5[^>]*>([\s\S]*?)<\/h5>/.exec(c) || [])[1])
    const count = Number((/badge[\s\S]*?<span>\s*(\d+)\s*<\/span>/.exec(c) || [])[1] || 0)
    const url = decodeEntities(href[1])
    const model = decodeURIComponent((/[?&]model=([^&]*)/.exec(url) || [, ''])[1].replace(/\+/g, ' '))
    const mk = (/[?&]mk=([^&]*)/.exec(url) || [, ''])[1]
    out.push({ title, model, mk, count, url })
  }
  return out
}

// Страница модели: marque2.php?... → записи «машина в игре»
function parseModelGames(html) {
  const out = []
  for (const c of cards(html)) {
    const id = (/vehicle\.php\?id=(\d+)/.exec(c) || [])[1]
    if (!id) continue
    const caption = text((/<h5[^>]*>([\s\S]*?)<\/h5>/.exec(c) || [])[1])
    const sub = text((/<p class="text-muted"[^>]*>([\s\S]*?)<\/p>/.exec(c) || [])[1])
    const g = /^(.*?)\s*\((\d{4}|0)\)\s*$/.exec(sub)
    const ym = /^(\d{4})\s+(.*)$/.exec(caption)
    out.push({
      vehicleId: Number(id),
      vehicle: ym ? ym[2] : caption,
      modelYear: ym ? Number(ym[1]) : null,
      game: g ? g[1].trim() : sub,
      gameYear: g && g[2] !== '0' ? Number(g[2]) : null,
    })
  }
  return out
}

// ── сопоставление ───────────────────────────────────────────────────────────────────────────────────────────
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' }
const translit = s => String(s || '').toLowerCase().replace(/[а-яё]/g, ch => CYR[ch] ?? ch)
const norm = s => translit(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bklasse\b/g, 'class') // G-Klasse = G-Class
const words = s => norm(s).split(' ').filter(Boolean)
// запись «[W124]»/«(W124)» в названиях источника — тип по заводскому коду: убираем скобки, оставляем сам код
const hasDigit = t => /\d/.test(t)

// Марка нашего графа → имя марки источника (нормализованное имя совпадает; редкие расхождения — в ALIASES)
const BRAND_ALIASES = {
  mercedes: ['Mercedes-Benz'], vw: ['Volkswagen'], astonmartin: ['Aston Martin'], 'rolls-royce': ['Rolls-Royce'], 'land-rover': ['Land Rover'],
  azlk: ['Moskvitch', 'Moskvich'], gaz: ['GAZ'], uaz: ['UAZ'],
}
function brandCandidates(brandId, brandName) {
  return [...new Set([...(BRAND_ALIASES[brandId] || []), brandName, String(brandId).replace(/-/g, ' ')].filter(Boolean).map(norm))]
}
// Все страницы источника («марка + страна»), относящиеся к марке графа. У одной марки их бывает несколько: GAZ[RU] — современные,
// GAZ[RS] — советские (Победа, Волга, Чайка…), поэтому берём ВСЕ пары с совпавшим именем.
function makesForBrand(brandId, brandName, makesIndex) {
  const want = new Set(brandCandidates(brandId, brandName))
  return makesIndex.filter(m => want.has(norm(m.make)))
}

/**
 * Модель источника → узлы графа той же марки (v2, 02.12.2026: правила ужесточены по аудиту реальных данных — ложные пары вроде
 * «Ford F-1 → Fiesta Mk1», «B-6 → Bronco 2021», «Escort WRC → дорожный Escort» возникали из-за мягкого правила «хотя бы одно слово»
 * и подстроки по id).
 * Правила: (1) числа/коды в названии обязаны совпасть (3110 ≠ 3102); (2) ВСЕ остальные слова названия — целыми словами среди
 * ключей узла (label, codeName, fullName, id, modelSlug без марки, в т.ч. в транслите) — поэтому «Corvette C5.R» (гоночная) не цепляется
 * к дорожному «Corvette C5», а «Raptor R» — к обычному F-150; (3) слова-«кузова» (Coupé, Cabrio, Touring…) не обязательны;
 * (4) «Mk N» — нумерация поколений источника: если у узлов есть точно такой же «MkN» (Fiesta Mk3), берём только их, иначе «Mk N»
 * отбрасывается, а поколение выберет год записи (pickGeneration).
 */
const NOISE = new Set(['coupe', 'cabrio', 'cabriolet', 'convertible', 'roadster', 'sedan', 'saloon', 'limousine', 'wagon', 'estate', 'hatchback', 'hatch', 'sportback', 'avant', 'touring', 'targa', 'tourer', 'break', 'berline'])
// «F-150» → слова f, 150; склеенный код f150 нужен, чтобы «F-5» не находило «F-150 Gen.5» (слова по отдельности есть, а кода f5 нет).
// Склеиваются 1–2 буквы + 1–4 цифры подряд (f 150, m 21, gt 40, mx 5, rs 6).
function glue(ws) {
  const out = []
  for (let i = 0; i < ws.length; i++) {
    if (ws[i + 1] && /^[a-z]{1,2}$/.test(ws[i]) && /^\d{1,4}$/.test(ws[i + 1])) { out.push(ws[i] + ws[i + 1]); i++ } else out.push(ws[i])
  }
  return out
}
const brandWordSet = n => new Set(words(n.brandId.replace(/-/g, ' ') + ' ' + (n.brandName || '')))
// Ключи узла для поиска: слова и склеенные коды из label, codeName, fullName, id и modelSlug (без слов марки)
function nodeKeywords(n) {
  const bw = brandWordSet(n), bag = new Set()
  for (const s of [n.label, n.codeName, n.fullName, n.id.replace(/-/g, ' '), String(n.modelSlug || '').replace(/-/g, ' ')]) {
    const ws = words(s).filter(w => !bw.has(w))
    for (const w of ws) bag.add(w)
    for (const g of glue(ws)) bag.add(g)
  }
  return bag
}
// Слова собственного названия узла (label + fullName): у «Boss 302» слова «mustang» нет, у «Mustang S550» есть
function ownWords(n) {
  const bw = brandWordSet(n), set = new Set()
  for (const s of [n.label, n.fullName]) { const ws = words(s).filter(w => !bw.has(w)); for (const w of ws) set.add(w); for (const g of glue(ws)) set.add(g) }
  return set
}
/** Название источника → { mk: 'mk3'|null, codes: [коды с цифрами], plain: [слова без цифр] } (без слов марки и «кузовных» слов) */
function analyzeTitle(srcTitle, make) {
  const makeWords = new Set(words(make))
  const all = words(srcTitle).filter(w => !makeWords.has(w))
  const mk = all.find(w => /^mk\d+$/.test(w)) || null
  const mw = glue(all.filter(w => !/^mk\d*$/.test(w) && !NOISE.has(w)))
  return { mk, codes: mw.filter(hasDigit), plain: mw.filter(w => !hasDigit(w)) }
}
// Очищенное название для ручных соответствий: слова латиницей через пробел, без марки, «Mk N» и слов-«кузова»
const cleanTitle = (srcTitle, make) => { const mw = new Set(words(make)); return words(srcTitle).filter(w => !mw.has(w) && !/^mk\d*$/.test(w) && !NOISE.has(w)).join(' ') }
const ALIASES = require('./game-cars-aliases')
function matchModel(srcTitle, make, nodes) {
  const { mk, codes, plain } = analyzeTitle(srcTitle, make)
  if (!codes.length && !plain.length) return []
  // ручные соответствия (внутренние имена вроде Sprinter Trueno = AE86, номера BMW): scripts/lib/game-cars-aliases.js
  if (nodes.length) {
    const cleaned = cleanTitle(srcTitle, make)
    for (const r of ALIASES) {
      if (r.brand !== nodes[0].brandId || !r.title.test(cleaned)) continue
      const hit = nodes.filter(n => r.node(n, cleaned))
      if (hit.length) return hit
    }
  }
  const out = []
  for (const n of nodes) {
    const bag = nodeKeywords(n)
    if (!codes.every(c => bag.has(c)) || !plain.every(w => bag.has(w))) continue
    out.push(n)
  }
  if (mk) { const exact = out.filter(n => nodeKeywords(n).has(mk)); if (exact.length) return exact }
  return out
}

// «Базовость» узла: чем короче название (без марки), тем ближе к базовой версии (Corvette C5 — 2 слова, Corvette C5 Z06 — 3)
const nameLen = n => { const bw = brandWordSet(n); return words(n.label).filter(w => !bw.has(w)).length || 99 }
// Среди кандидатов предпочитаем узлы, в собственном названии которых есть слова модели («Mustang S550», а не «Boss 302»)
const titled = (nodes, plain) => { if (!plain || !plain.length) return nodes; const t = nodes.filter(n => { const o = ownWords(n); return plain.every(w => o.has(w)) }); return t.length ? t : nodes }
/** Из семейства — только базовые узлы (минимальная длина названия): общее название «Porsche 911» не должно цепляться к GT3/Turbo-линиям */
function baseNodes(nodes, plain) { const t = titled(nodes, plain), m = Math.min(...t.map(nameLen)); return t.filter(n => nameLen(n) === m) }

const WINDOW = 10 // лет: поколение базовой версии живёт долго, варианты (GT3, Turbo, Z06, Mach-E…) стартуют внутри её окна
/**
 * Год записи → поколение. Из кандидатов берутся узлы с собственным названием модели (titled); среди них — последний со стартом
 * ≤ года записи; затем среди узлов, стартовавших в пределах WINDOW лет до него, предпочитается базовый (короче название), при
 * равенстве — более поздний. Запись раньше первого известного поколения (с допуском 2 года) не наша → null (уйдёт в «общее»
 * по модели), как и запись без года.
 */
function pickGeneration(nodes, year, plain) {
  if (!year) return null
  const s = titled(nodes.filter(n => n.year), plain).slice().sort((a, b) => a.year - b.year)
  if (!s.length) return null
  if (year < s[0].year - 2) return null
  let latest = null
  for (const n of s) if (n.year <= year) latest = n
  if (!latest) latest = s[0]
  const pool = s.filter(n => n.year <= Math.max(year, latest.year) && n.year >= latest.year - WINDOW)
  pool.sort((a, b) => nameLen(a) - nameLen(b) || b.year - a.year)
  return pool[0]
}

module.exports = { envOf, baseUrl, Fetcher, BlockedError, parsePagination, parseMakeIndex, parseMakeModels, parseModelGames, matchModel, analyzeTitle, pickGeneration, baseNodes, brandCandidates, makesForBrand, norm, words, translit, UA, decodeEntities }
