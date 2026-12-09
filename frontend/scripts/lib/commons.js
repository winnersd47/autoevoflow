'use strict'
/**
 * commons.js — клиент Wikimedia Commons для галереи моделей: свободные фотографии с указанием автора и лицензии.
 *
 * Почему Commons: фото там лежат под свободными лицензиями (CC0, общественное достояние, CC BY, CC BY-SA), есть публичный API и категории по
 * моделям и кузовам («BMW Z3 M (E36/8)»). Условие лицензий BY/BY-SA — указывать автора и лицензию: они сохраняются вместе с фото и показываются
 * на странице «Источники и авторы фото» (/model/<slug>/photos; подписей под самими фото нет — решение владельца). Вежливость к серверу:
 * описательный User-Agent, последовательные запросы с паузой, параметр maxlag, повтор с ожиданием при 429/503.
 *
 * Сопоставление узла графа с категорией СТРОГОЕ (лучше пустая галерея, чем чужая машина — так получилось с героем «Z3 M», у которого лежало
 * фото Z4 G29): марка обязана быть в названии категории, все коды узла (с цифрами: z3, e36, 8) — тоже, а лишних кодов в категории быть не должно.
 */
const crypto = require('crypto')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const API = 'https://commons.wikimedia.org/w/api.php'
const UA = 'AutoEvoFlow-research/1.0 (+https://autoevo.agc-flow.online) model-gallery-filler'

const strip = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

class Commons {
  constructor({ delayMs = 700 } = {}) { this.delayMs = delayMs; this.last = 0; this.calls = 0 }
  async api(params) {
    const qs = new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '5', ...params })
    for (let attempt = 1; attempt <= 4; attempt++) {
      const wait = this.last + this.delayMs - Date.now()
      if (wait > 0) await sleep(wait)
      this.last = Date.now()
      try {
        const res = await fetch(`${API}?${qs}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(45_000) })
        this.calls++
        if (res.status === 429 || res.status === 503) { await sleep(Math.max((Number(res.headers.get('retry-after')) || 0) * 1000, 10_000 * attempt)); continue }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const j = await res.json()
        if (j.error && j.error.code === 'maxlag') { await sleep(5000 * attempt); continue }
        if (j.error) throw new Error(`${j.error.code}: ${j.error.info}`)
        return j
      } catch (e) { if (attempt === 4) throw e; await sleep(3000 * attempt) }
    }
    throw new Error('Commons: попытки исчерпаны')
  }
  async searchCategories(q, limit = 10) {
    const j = await this.api({ action: 'query', list: 'search', srnamespace: '14', srsearch: q, srlimit: String(limit) })
    return ((j.query && j.query.search) || []).map(x => x.title)
  }
  async categoryFiles(title, limit = 100) {
    const j = await this.api({
      action: 'query', generator: 'categorymembers', gcmtitle: title, gcmtype: 'file', gcmlimit: String(limit),
      prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280',
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|AttributionRequired',
    })
    return ((j.query && j.query.pages) || []).filter(p => p.imageinfo && p.imageinfo[0]).map(p => {
      const i = p.imageinfo[0], m = i.extmetadata || {}
      return {
        title: p.title, url: i.url, thumbUrl: i.thumburl || i.url, thumbWidth: i.thumbwidth || i.width, thumbHeight: i.thumbheight || i.height,
        width: i.width, height: i.height, mime: i.mime, pageUrl: i.descriptionurl,
        artist: strip((m.Artist || {}).value), license: strip((m.LicenseShortName || {}).value), licenseUrl: strip((m.LicenseUrl || {}).value),
      }
    })
  }
}

// ── сопоставление узла и категории ───────────────────────────────────────────────────────────────────────────
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const tokens = s => norm(s).split(' ').filter(Boolean)
const hasDigit = t => /\d/.test(t)
const STOP = new Set(['category', 'the', 'of', 'and', 'generation', 'series', 'class', 'coupe', 'roadster', 'sedan', 'saloon', 'hatchback', 'wagon', 'estate', 'touring', 'convertible', 'cabriolet', 'cabrio', 'phase', 'facelift', 'gen', 'mk', 'mark', 'model', 'cars', 'car', 'by', 'year'])

/** Ключи узла: слова и коды (с цифрами), без слов марки. Год в 4 цифры кодом не считается (он годится только как «допустимый лишний» токен). */
function nodeKeys(node, brandTokens) {
  const bt = new Set(brandTokens)
  const all = [...new Set([...tokens(node.label), ...tokens(node.codeName), ...tokens(node.fullName)])].filter(t => !bt.has(t))
  const isYear = t => /^(19|20)\d\d$/.test(t)
  return { codes: all.filter(t => hasDigit(t) && !isYear(t)), words: all.filter(t => !hasDigit(t) && !STOP.has(t)), all }
}

/**
 * Подходит ли категория узлу. Возвращает { ok, score, reason }.
 * Правила: (1) в названии категории есть слово марки; (2) все коды узла присутствуют; (3) в категории нет ЧУЖИХ кодов с цифрами
 * (z4 при поиске z3, e39 при поиске e36); годы допустимы; (4) слов узла без цифр хотя бы половина совпала.
 */
function matchCategory(node, categoryTitle, brandTokens, requiredWords = []) {
  const ct = tokens(String(categoryTitle).replace(/^Category:/i, ''))
  const cs = new Set(ct)
  if (!brandTokens.some(b => cs.has(b))) return { ok: false, reason: 'нет марки' }
  const { codes, words, all } = nodeKeys(node, brandTokens)
  if (!codes.length) return { ok: false, reason: 'у узла нет кода (по названию не отличить поколения)' }
  for (const c of codes) if (!cs.has(c)) return { ok: false, reason: `нет кода ${c}` }
  // имя модели из группы (cayman, boxster…) обязано быть в названии категории: «Cayman 987 S» не должен принимать «Boxster S» из-за буквы S
  for (const w of requiredWords) if (!cs.has(w)) return { ok: false, reason: `нет имени модели ${w}` }
  const mine = new Set(all), bt = new Set(brandTokens)
  const foreign = ct.filter(t => hasDigit(t) && !mine.has(t) && !/^(19|20)\d\d$/.test(t) && !bt.has(t))
  if (foreign.length) return { ok: false, reason: `чужие коды: ${foreign.join(',')}` }
  const matchedWords = words.filter(w => cs.has(w)).length
  if (words.length && matchedWords < Math.ceil(words.length / 2)) return { ok: false, reason: 'совпало меньше половины слов' }
  const extras = ct.filter(t => !mine.has(t) && !bt.has(t) && !STOP.has(t)).length // лишние слова («interior», «engine»…) снижают оценку
  return { ok: true, score: codes.length * 3 + matchedWords * 2 - extras, reason: '' }
}

// ── защита от «грязных» категорий ────────────────────────────────────────────────────────────────────────────
// В категории Commons бывают снимки других моделей («Boxster GTS» с Cayman и 911). По названию файла отсекаем фото, где упомянута ДРУГАЯ модель той
// же марки: слова-«имена» моделей берутся из modelSlug групп графа (porsche-cayman → cayman); учитываются только редкие слова (в ≤ 3 группах марки).
// Слова кузова, исполнения и техники — НЕ имена моделей (иначе «Sportback», «quattro», «Edition» давали бы ложные отказы)
const NOT_A_MODEL_NAME = new Set(['sportback', 'avant', 'touring', 'quattro', 'edition', 'competition', 'performance', 'premium', 'platinum', 'luxury', 'hybrid', 'electric', 'limited', 'special', 'sport', 'sports', 'turbo', 'estate', 'variant', 'saloon', 'spider', 'spyder', 'cabrio', 'cabriolet', 'convertible', 'targa', 'wagon', 'liftback', 'crossover', 'coupe', 'sedan', 'hatchback', 'roadster', 'long', 'wheelbase', 'base', 'concept', 'facelift', 'series', 'class', 'generation', 'plugin', 'phev', 'racing', 'track', 'rally', 'xdrive', 'sdrive', 'package', 'edition', 'automatic', 'manual', 'diesel', 'petrol', 'gasoline'])
function identityWords(slug, brandTokens) {
  const bt = new Set(brandTokens)
  const t = tokens(slug).filter(x => !bt.has(x))
  const out = t.filter(x => /^[a-z]+$/.test(x) && x.length >= 5 && !STOP.has(x) && !NOT_A_MODEL_NAME.has(x))
  // числовое имя модели (911, 718, 205, 100): трёхзначное число, стоящее ПЕРВЫМ в имени группы; годы (4 цифры) и мелкие числа не считаются
  if (t[0] && /^\d{3}$/.test(t[0])) out.push(t[0])
  return out
}
/** Индекс «марка → слово → множество моделей» по узлам графа. */
function buildIdentityIndex(nodes) {
  const byBrand = new Map()
  for (const n of nodes) {
    const slug = n.modelSlug || n.id
    const bt = [...new Set([...tokens(n.brandName), ...tokens(String(n.brandId).replace(/-/g, ' '))])]
    if (!byBrand.has(n.brandId)) byBrand.set(n.brandId, { words: new Map(), seen: new Set() })
    const b = byBrand.get(n.brandId)
    if (b.seen.has(slug)) continue
    b.seen.add(slug)
    for (const w of identityWords(slug, bt)) { if (!b.words.has(w)) b.words.set(w, new Set()); b.words.get(w).add(slug) }
  }
  return byBrand
}
/** Упомянута ли в названии фото чужая модель той же марки (слово из имени другой группы, которого нет среди слов этой модели и узла). */
function titleConflicts(fileTitle, slug, brandId, index, ownTokens = []) {
  const b = index.get(brandId); if (!b) return false
  const own = new Set([...ownTokens, ...tokens(slug)])
  for (const t of new Set(tokens(String(fileTitle).replace(/^File:/i, '')))) {
    const groups = b.words.get(t)
    // числовое имя модели (911) естественно встречается во многих группах семейства — для него предел по числу групп не применяется
    if (!groups || own.has(t) || (groups.size > 8 && !/^\d{3}$/.test(t))) continue
    if (![...groups].every(g => g === slug)) return true // слово принадлежит другой модели
  }
  return false
}

/** Лучшая категория среди кандидатов (или null). */
function bestCategory(node, candidates, brandTokens, requiredWords = []) {
  let best = null
  for (const c of candidates) {
    const m = matchCategory(node, c, brandTokens, requiredWords)
    if (m.ok && (!best || m.score > best.score)) best = { title: c, score: m.score }
  }
  return best
}

// ── отбор фотографий ─────────────────────────────────────────────────────────────────────────────────────────
// Лицензии БЕЗ обязательной атрибуции: общественное достояние и CC0 — их фото можно показывать без подписи автора (решение владельца 03.12.2026:
// «подписи авторов не надо, просто изображения»). Лицензии CC BY / CC BY-SA требуют указывать автора и лицензию — они берутся только с
// опцией allowAttribution (и тогда автора нужно показывать где-то на сайте, например отдельной страницей «Источники фото»).
const LICENSE_FREE_NO_ATTRIBUTION = /^(cc0|public domain|pd[ -]|no restrictions|copyrighted free use)/i
// только CC BY / CC BY-SA с версией: голое «Attribution» (шаблон Commons без версии лицензии и без ссылки на её текст) не берём — условий из него не понять
const LICENSE_ATTRIBUTION = /^cc[ -]by([ -]sa)?[ -]\d/i
const LICENSE_BAD = /gfdl|non-?free|fair use|by-nc|by-nd|all rights|unknown/i

/**
 * Ссылка на текст лицензии для страницы «Источники и авторы фото». Берётся из метаданных Commons (http → https: страница показывает только https-ссылки),
 * а если её там нет — строится для CC BY / CC BY-SA по названию («CC BY-SA 3.0 de» → …/by-sa/3.0/de/). Не получилось — пустая строка (такое фото не берём).
 */
function licenseLink(license, url) {
  const u = String(url || '').trim().replace(/^http:\/\/creativecommons\.org\//i, 'https://creativecommons.org/')
  if (/^https:\/\//i.test(u)) return u
  const m = /^cc[ -]by(-sa|[ -]sa)?[ -](\d\.\d)(?:[ -]([a-z]{2}))?$/i.exec(String(license || '').trim())
  return m ? `https://creativecommons.org/licenses/by${m[1] ? '-sa' : ''}/${m[2]}/${m[3] ? m[3].toLowerCase() + '/' : ''}` : ''
}
const TITLE_BAD = /interior|dashboard|cockpit|engine|motor\b|wheel|rim\b|detail|badge|logo|emblem|\bkey\b|seat|cluster|steering|trunk|cargo|diagram|drawing|blueprint|poster|brochure|advert|screenshot|\bmap\b|wreck|crash|burn|damaged|scrap|junk|model car|toy|lego|diecast|scale model|museum plaque|sign\b|license plate|tail ?light|headlight|exhaust/i

/**
 * Подходящее ли фото для галереи: лицензия, формат, размер и пропорции, не интерьер/детали.
 * По умолчанию — только лицензии без обязательной атрибуции; { allowAttribution: true } добавляет CC BY / CC BY-SA.
 */
function acceptablePhoto(f, { allowAttribution = false } = {}) {
  if (!/^image\/(jpeg|png|webp)$/.test(f.mime || '')) return false
  if (!f.width || !f.height || f.width < 1000) return false
  const ratio = f.width / f.height
  if (ratio < 1.25 || ratio > 2.3) return false
  if (TITLE_BAD.test(f.title)) return false
  const lic = f.license || ''
  if (LICENSE_BAD.test(lic)) return false
  return LICENSE_FREE_NO_ATTRIBUTION.test(lic) || (allowAttribution && LICENSE_ATTRIBUTION.test(lic) && !!licenseLink(lic, f.licenseUrl))
}

/** До `limit` фото: крупные вперёд, не больше `perAuthor` от одного автора (разнообразие), без дублей. */
function pickPhotos(files, limit = 12, perAuthor = 3, opts = {}) {
  const out = [], seen = new Set(), authors = new Map()
  for (const f of files.filter(x => acceptablePhoto(x, opts)).sort((a, b) => b.width * b.height - a.width * a.height)) {
    if (seen.has(f.title)) continue
    const a = (f.artist || '').toLowerCase().slice(0, 40) || '?'
    if ((authors.get(a) || 0) >= perAuthor) continue
    authors.set(a, (authors.get(a) || 0) + 1); seen.add(f.title); out.push(f)
    if (out.length >= limit) break
  }
  return out
}

/** Запись в галерею: адрес для показа (миниатюра 1280 px), оригинал для скачивания, подпись с автором и лицензией. */
function toGalleryImage(f, node) {
  const noAuthor = !f.artist || /no machine-readable author|unknown|^\s*$/i.test(f.artist)
  return {
    id: 'commons-' + crypto.createHash('sha1').update(f.title).digest('hex').slice(0, 12),
    gen: node.id, genLabel: node.label,
    url: f.thumbUrl, full: f.url, w: f.thumbWidth, h: f.thumbHeight,
    title: f.title.replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, ''),
    credit: { author: noAuthor ? 'Wikimedia Commons' : f.artist.slice(0, 120), license: f.license, licenseUrl: licenseLink(f.license, f.licenseUrl), pageUrl: f.pageUrl },
  }
}

module.exports = { Commons, tokens, nodeKeys, matchCategory, bestCategory, acceptablePhoto, pickPhotos, toGalleryImage, strip, identityWords, buildIdentityIndex, titleConflicts, licenseLink, LICENSE_FREE_NO_ATTRIBUTION, LICENSE_ATTRIBUTION, LICENSE_BAD }
