'use strict'
/**
 * igcd.js — доступ к IGCD.net (Internet Game Cars Database): «в каких играх встречается машина».
 *
 * Почему так можно (проверено 30.11.2026): robots.txt закрывает только /search.php и /movie.php; в FAQ нет условий
 * использования и запрета роботов (прочитан целиком); контакт администраторов — contact@igcd.net. Поэтому обход бережный:
 *  • честный User-Agent с адресом проекта; пауза между СЕТЕВЫМИ запросами (по умолчанию 2 с); страницы кэшируются на диск
 *    (.cache/igcd, в .gitignore) — повторный запуск не ходит в сеть за уже скачанным;
 *  • берутся только страницы марок и моделей, которые есть в нашем графе; картинки не скачиваются и не хранятся;
 *  • при 403/капче/«Just a moment» обход ОСТАНАВЛИВАЕТСЯ с ошибкой — защиту от роботов не обходим;
 *  • сохраняются только факты (название игры, год игры, год модели в игре, ссылка на запись IGCD); на сайте обязательна
 *    атрибуция и ссылка на IGCD.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const BASE = 'https://www.igcd.net/'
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
class Fetcher {
  constructor({ cacheDir, delayMs = 2000, refresh = false, offline = false, log = () => {} } = {}) {
    this.cacheDir = cacheDir; this.delayMs = delayMs; this.refresh = refresh; this.offline = offline; this.log = log
    this.last = 0; this.stats = { network: 0, cached: 0 }
    if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true })
  }
  async get(rel) {
    const url = rel.startsWith('http') ? rel : BASE + rel.replace(/^\//, '')
    const file = this.cacheDir ? path.join(this.cacheDir, crypto.createHash('sha1').update(url).digest('hex') + '.html') : null
    if (file && !this.refresh && fs.existsSync(file)) { this.stats.cached++; return fs.readFileSync(file, 'utf8') }
    if (this.offline) { this.stats.missing = (this.stats.missing || 0) + 1; return null } // офлайн: только кэш, в сеть не ходим
    for (let attempt = 1; attempt <= 3; attempt++) {
      const wait = this.last + this.delayMs - Date.now()
      if (wait > 0) await sleep(wait)
      this.last = Date.now()
      // весь запрос ВМЕСТЕ с чтением тела под повтором: таймаут бывает и на чтении ответа, а не только на соединении
      let html
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(60_000) })
        if (res.status === 403) throw new BlockedError(`403 на ${url} — защита от роботов, обход запрещён`)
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
   * Страница вместе со всеми продолжениями. IGCD показывает не больше 120 карточек: дальше ссылки «?…&page=N»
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
const norm = s => translit(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
const words = s => norm(s).split(' ').filter(Boolean)
// запись «[W124]»/«(W124)» в именах IGCD — тип по заводскому коду: убираем скобки, оставляем сам код
const hasDigit = t => /\d/.test(t)

// Марка нашего графа → имя марки IGCD (нормализованное имя совпадает; редкие расхождения — в ALIASES)
const BRAND_ALIASES = {
  mercedes: ['Mercedes-Benz'], vw: ['Volkswagen'], astonmartin: ['Aston Martin'], 'rolls-royce': ['Rolls-Royce'], 'land-rover': ['Land Rover'],
  azlk: ['Moskvitch', 'Moskvich'], gaz: ['GAZ'], uaz: ['UAZ'],
}
function brandCandidates(brandId, brandName) {
  return [...new Set([...(BRAND_ALIASES[brandId] || []), brandName, String(brandId).replace(/-/g, ' ')].filter(Boolean).map(norm))]
}
// Все страницы IGCD («марка + страна»), относящиеся к марке графа. У одной марки их бывает несколько: GAZ[RU] — современные,
// GAZ[RS] — советские (Победа, Волга, Чайка…), поэтому берём ВСЕ пары с совпавшим именем.
function makesForBrand(brandId, brandName, makesIndex) {
  const want = new Set(brandCandidates(brandId, brandName))
  return makesIndex.filter(m => want.has(norm(m.make)))
}

/**
 * Модель IGCD → узлы графа той же марки.
 * Правило: числа/коды в названии модели обязаны совпасть (3110 ≠ 3102); слова — подмножество слов узла.
 * Ключи узла: label, codeName, fullName, id и modelSlug без префикса марки (в т.ч. в транслите).
 * → { nodes: [узлы], family: bool } (family — модель покрывает несколько поколений, год решает, к какому поколению запись).
 */
function nodeKeywords(n) {
  const brandWords = new Set(words(n.brandId.replace(/-/g, ' ') + ' ' + (n.brandName || '')))
  const bag = new Set()
  for (const s of [n.label, n.codeName, n.fullName, n.id.replace(/-/g, ' '), String(n.modelSlug || '').replace(/-/g, ' ')]) for (const w of words(s)) if (!brandWords.has(w)) bag.add(w)
  return bag
}
function matchModel(igcdTitle, make, nodes) {
  const makeWords = new Set(words(make))
  const mw = words(igcdTitle).filter(w => !makeWords.has(w))
  if (!mw.length) return []
  const codes = mw.filter(hasDigit)
  const out = []
  for (const n of nodes) {
    const bag = nodeKeywords(n)
    if (codes.length && !codes.every(c => bag.has(c))) continue
    if (!codes.length) {
      // без кода: слова модели обязаны целиком входить в ключи узла, и узел не должен «перебивать» модель кодом другого поколения
      if (!mw.every(w => bag.has(w))) continue
    } else {
      const rest = mw.filter(w => !hasDigit(w))
      if (rest.length && !rest.some(w => bag.has(w)) && !rest.every(w => translit(n.id).includes(w))) continue
    }
    out.push(n)
  }
  return out
}

/** Год записи → поколение: узлы семейства по возрастанию года, окно [year_k, year_{k+1}) */
function pickGeneration(nodes, year) {
  const s = nodes.filter(n => n.year).slice().sort((a, b) => a.year - b.year)
  if (!s.length || !year) return null
  let best = null
  for (const n of s) if (n.year <= year) best = n
  return best || s[0]
}

module.exports = { Fetcher, BlockedError, parsePagination, parseMakeIndex, parseMakeModels, parseModelGames, matchModel, pickGeneration, brandCandidates, makesForBrand, norm, words, translit, BASE, UA, decodeEntities }
