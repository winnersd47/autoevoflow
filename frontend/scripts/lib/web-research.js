'use strict'
/**
 * web-research.js — БЕСПЛАТНЫЙ сбор текстов для ИИ: страница-источник, DuckDuckGo, Wikipedia.
 * Модель вправе опираться ТОЛЬКО на эти тексты (так же устроен researchCar у публикатора) — поэтому
 * модуль отдаёт пронумерованные источники S1, S2… с видом (kind) и адресом. Ничего не пишет на диск.
 */
const UA = 'Mozilla/5.0 (compatible; AutoEvoFlow/2.0)'
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function httpText(url, { timeoutMs = 12_000, maxChars = 500_000 } = {}) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
      redirect: 'follow', signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const t = await res.text()
    return t.length > maxChars ? t.slice(0, maxChars) : t
  } catch { return null }
}

function stripHtml(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s{2,}/g, ' ').trim()
}

const tokenize = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
const STOP = new Set(['the', 'new', 'all', 'concept', 'edition', 'series', 'and', 'of', 'for', 'with', 'gen', 'generation'])

// «Отличительные» слова названия модели без бренда, года и служебных слов — по ним проверяем, что текст про ЭТУ машину
function distinctiveTokens(cand) {
  const brandWords = tokenize(`${cand.brand || ''} ${String(cand.brandSlug || '').replace(/-/g, ' ')}`)
  return tokenize(cand.name).filter(t => !brandWords.includes(t) && !/^\d{4}$/.test(t) && !STOP.has(t) && t.length > 1)
}

// Текст про эту модель? Поиск часто отдаёт соседние машины — такие страницы не берём
function coversModel(text, cand) {
  const toks = distinctiveTokens(cand)
  if (!toks.length) return true
  const hay = ' ' + tokenize(text).join(' ') + ' '
  const hit = toks.filter(t => hay.includes(' ' + t + ' ')).length
  return hit >= Math.max(1, Math.ceil(toks.length / 2))
}

const BOILER = /cookie|privacy|subscribe|newsletter|sign up|all rights reserved|advertisement/i
// Абзацы статьи. На агрегаторах среди <p> попадаются тизеры ДРУГИХ машин — берём только абзацы с брендом или названием модели
function articleText(html, cand, maxChars = 3500) {
  const title = stripHtml((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '')
  const og = (/property=["']og:description["'][^>]+content=["']([^"']+)["']/i.exec(html) || /content=["']([^"']+)["'][^>]+property=["']og:description["']/i.exec(html) || [])[1] || ''
  const key = [...distinctiveTokens(cand), ...tokenize(cand.brand)]
  const paras = []
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi
  let m
  while ((m = re.exec(html)) !== null) {
    const t = stripHtml(m[1])
    if (t.length < 60 || BOILER.test(t)) continue
    const hay = ' ' + tokenize(t).join(' ') + ' '
    if (!key.length || key.some(k => hay.includes(' ' + k + ' '))) paras.push(t)
    if (paras.join(' ').length > maxChars) break
  }
  return [title, stripHtml(og), ...paras].filter(Boolean).join(' ').slice(0, maxChars)
}

const SKIP_HOSTS = /(youtube|youtu\.be|facebook|instagram|twitter|x\.com|tiktok|pinterest|reddit|quora|duckduckgo|google\.|wikipedia\.org)/i

async function ddg(query) {
  const html = await httpText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`)
  if (!html) return { snippets: [], urls: [], blocked: true }
  const snippets = [], urls = [], seen = new Set()
  let m
  const snRe = /class="result__snippet"[^>]*>([\s\S]*?)<\/[as]/g
  while ((m = snRe.exec(html)) !== null) {
    const t = stripHtml(m[1])
    if (t.length > 40 && t.length < 500) snippets.push(t)
    if (snippets.length >= 6) break
  }
  const urlRe = /uddg=([^"&\s]+)/g
  while ((m = urlRe.exec(html)) !== null) {
    try {
      const u = decodeURIComponent(m[1])
      if (u.startsWith('http') && !SKIP_HOSTS.test(u) && !seen.has(u)) { seen.add(u); urls.push(u) }
    } catch { /* битая ссылка — пропускаем */ }
    if (urls.length >= 6) break
  }
  return { snippets, urls, blocked: !snippets.length && !urls.length }
}

async function wikiSummary(cand) {
  const q = encodeURIComponent(`${cand.brand} ${cand.name}`)
  const s = await httpText(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${q}&limit=3&namespace=0&format=json`)
  if (!s) return null
  let titles
  try { titles = JSON.parse(s)[1] } catch { return null }
  for (const title of titles || []) {
    if (!coversModel(title, cand)) continue // верхний результат часто про другую модель бренда
    const e = await httpText(`https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=extracts&exintro=1&exchars=2500&format=json&redirects=1`)
    if (!e) continue
    try {
      const page = Object.values(JSON.parse(e).query?.pages || {})[0]
      const text = page?.extract ? stripHtml(page.extract) : ''
      if (text.length > 80) return { url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, text }
    } catch { /* нет */ }
  }
  return null
}

/**
 * Пронумерованные источники для кандидата { brand, brandSlug, name, year, pageUrl?, description? }.
 * → { sources: [{ id, kind, url, text }], notes: [строки про проблемы поиска] }
 */
// Бюджет текста небольшой намеренно: запрос ≈4k токенов укладывается и в минутный лимит Groq (8000 токенов/мин на организацию)
async function gatherSources(cand, { perSource = 3000, total = 10_000 } = {}) {
  const sources = [], notes = []
  const add = (kind, url, text) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, perSource)
    if (t.length < 80) return false
    if (sources.reduce((a, s) => a + s.text.length, 0) + t.length > total) return false
    sources.push({ id: 'S' + (sources.length + 1), kind, url: url || null, text: t })
    return true
  }
  if (cand.description) add('scraper', cand.pageUrl, cand.description)
  if (cand.pageUrl) {
    const html = await httpText(cand.pageUrl)
    if (!html) notes.push('страница-источник не открылась')
    else {
      const t = articleText(html, cand)
      if (coversModel(t, cand)) add('article', cand.pageUrl, t)
      else notes.push('страница-источник не про эту модель (фотогалерея/агрегатор)')
    }
  }
  const q1 = await ddg(`${cand.brand} ${cand.name} ${cand.year || ''} specs`.replace(/\s+/g, ' ').trim())
  await sleep(1200)
  const q2 = await ddg(`${cand.brand} ${cand.name} official announcement`)
  if (q1.blocked && q2.blocked) notes.push('DuckDuckGo не ответил (возможна блокировка)')
  const urls = [...new Set([...q1.urls, ...q2.urls])].filter(u => u !== cand.pageUrl).slice(0, 4)
  const pages = await Promise.all(urls.slice(0, 3).map(async u => ({ u, html: await httpText(u) })))
  for (const { u, html } of pages) {
    if (!html) continue
    const t = articleText(html, cand)
    if (coversModel(t, cand)) add('web', u, t)
  }
  const snip = [...q1.snippets, ...q2.snippets].filter(s => coversModel(s, cand))
  if (snip.length) add('snippets', null, [...new Set(snip)].slice(0, 6).join(' … '))
  const w = await wikiSummary(cand)
  if (w) add('wiki', w.url, w.text)
  return { sources, notes }
}

module.exports = { httpText, stripHtml, tokenize, distinctiveTokens, coversModel, gatherSources }
