'use strict'
// Сборщик пакета справочника («домен-пак»): сид → проверка структуры → сверка фактов с Wikipedia → src/data/industries/<id>.json
//
//   node scripts/build-industry-pack.js electronics             — полная сборка (нужна сеть до Wikipedia)
//   node scripts/build-industry-pack.js electronics --offline   — без сверки (все узлы verified:false)
//
// Принцип проекта: факты принимаются только с подтверждением источника. Здесь это значит: год выхода каждого
// поколения должен встретиться во вводной части его статьи в Wikipedia, иначе узел помечается verified:false
// и в интерфейсе показывается как «не проверено» (а не молча считается правдой).
// Новый справочник = новый файл scripts/industries/<id>.seed.js с тем же форматом экспорта.
// Необязательные параметры сида: minYear — нижняя граница года (по умолчанию 1970; у пород и прочей «старины» — раньше);
// verify: 'fulltext' — сверять год по всему тексту статьи рядом со словами-подсказками узла (yearWords), а не по вводной части;
// yearWiki — статья, подтверждающая год, если это не статья самого узла; yearLabel — короткая подпись «что за год»; meta — свои source/notes.

const fs = require('fs')
const path = require('path')

const id = process.argv[2]
const offline = process.argv.includes('--offline')
if (!id) { console.error('Укажите справочник: node scripts/build-industry-pack.js <id> [--offline]'); process.exit(2) }

const seedFile = path.join(__dirname, 'industries', `${id}.seed.js`)
if (!fs.existsSync(seedFile)) { console.error('Нет сида:', seedFile); process.exit(2) }
const seed = require(seedFile)

const MIN_YEAR = Number.isInteger(seed.minYear) ? seed.minYear : 1970
const FULL_TEXT = seed.verify === 'fulltext'

const EDGE_TYPES = new Set(['evolves_into', 'variant_of', 'derived_from', 'shares_platform'])

// ── 1. Проверка структуры и хронологии ──────────────────────────────────────
function validate(s) {
  const errors = []
  const warns = []
  const ids = new Set()
  const byId = new Map()
  for (const n of s.nodes) {
    if (ids.has(n.id)) errors.push(`дубль id: ${n.id}`)
    ids.add(n.id); byId.set(n.id, n)
    if (!s.families.some(f => f.id === n.family)) errors.push(`${n.id}: нет семейства ${n.family}`)
    if (!s.companies.some(c => c.id === n.company)) errors.push(`${n.id}: нет компании ${n.company}`)
    if (!s.categories.some(c => c.id === n.category)) errors.push(`${n.id}: нет категории ${n.category}`)
    if (!Number.isInteger(n.year) || n.year < MIN_YEAR || n.year > new Date().getFullYear() + 1) errors.push(`${n.id}: странный год ${n.year}`)
  }
  const seen = new Set()
  for (const e of s.edges) {
    const key = `${e.source}>${e.target}:${e.type}`
    if (seen.has(key)) errors.push(`дубль ребра: ${key}`)
    seen.add(key)
    if (!EDGE_TYPES.has(e.type)) errors.push(`${key}: неизвестный тип связи`)
    const a = byId.get(e.source), b = byId.get(e.target)
    if (!a || !b) { errors.push(`${key}: нет узла`); continue }
    if (a.id === b.id) errors.push(`${key}: петля`)
    if (a.year > b.year) errors.push(`${key}: хронология нарушена (${a.year} → ${b.year})`)
  }
  // циклы (DFS по evolves_into/derived_from/variant_of)
  const adj = new Map()
  for (const e of s.edges) { if (!adj.has(e.source)) adj.set(e.source, []); adj.get(e.source).push(e.target) }
  const state = new Map()
  const dfs = u => {
    state.set(u, 1)
    for (const v of adj.get(u) || []) {
      if (state.get(v) === 1) { errors.push(`цикл через ${u} → ${v}`); continue }
      if (!state.get(v)) dfs(v)
    }
    state.set(u, 2)
  }
  for (const n of s.nodes) if (!state.get(n.id)) dfs(n.id)
  // у каждого узла, кроме первого в семействе, должен быть предок
  const hasIn = new Set(s.edges.map(e => e.target))
  for (const f of s.families) {
    const list = s.nodes.filter(n => n.family === f.id)
    const roots = list.filter(n => !hasIn.has(n.id))
    if (roots.length !== 1) warns.push(`семейство ${f.id}: корней ${roots.length} (ожидался 1)`)
  }
  if (!s.families.some(f => f.id === s.previewFamily)) errors.push(`previewFamily ${s.previewFamily} не найден`)
  return { errors, warns }
}

// ── 2. Сверка с Wikipedia ───────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function wikiBatch(titles) {
  const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', prop: 'extracts|pageprops', exintro: '1', explaintext: '1',
    redirects: '1', exlimit: 'max', ppprop: 'wikibase_item', titles: titles.join('|'),
  })
  let last
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'AutoEvoFlowPackBuilder/1.0' }, signal: AbortSignal.timeout(25000) })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return await res.json()
    } catch (e) { last = e; await sleep(1500 * attempt) }
  }
  throw last
}

async function verifyAgainstWikipedia(nodes) {
  const titles = [...new Set(nodes.map(n => n.wiki).filter(Boolean))]
  const pages = new Map()   // запрошенный заголовок → { title, extract, qid, missing }
  for (let i = 0; i < titles.length; i += 20) {
    const batch = titles.slice(i, i + 20)
    const data = await wikiBatch(batch)
    const q = data.query || {}
    const norm = new Map((q.normalized || []).map(x => [x.from, x.to]))
    const redir = new Map((q.redirects || []).map(x => [x.from, x.to]))
    const byTitle = new Map(Object.values(q.pages || {}).map(p => [p.title, p]))
    for (const t of batch) {
      let cur = norm.get(t) || t
      cur = redir.get(cur) || cur
      const p = byTitle.get(cur)
      pages.set(t, p && p.missing === undefined
        ? { title: p.title, extract: p.extract || '', qid: p.pageprops && p.pageprops.wikibase_item || null, missing: false }
        : { title: cur, extract: '', qid: null, missing: true })
    }
    await sleep(300)
  }
  return pages
}

// Второй проход: год в карточке статьи (вики-разметка вводной секции содержит инфобокс с датой выхода).
// Только для статей, которые принадлежат ровно одному поколению: у общих статей («MacBook Pro (Apple silicon)»)
// год встречается для многих моделей сразу, и такая проверка ничего бы не доказывала.
async function wikiLeadWikitext(finalTitles) {
  const out = new Map()
  for (let i = 0; i < finalTitles.length; i += 20) {
    const batch = finalTitles.slice(i, i + 20)
    const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', prop: 'revisions', rvprop: 'content', rvslots: 'main',
      rvsection: '0', redirects: '1', titles: batch.join('|'),
    })
    let data = null
    for (let attempt = 1; attempt <= 3 && !data; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'AutoEvoFlowPackBuilder/1.0' }, signal: AbortSignal.timeout(25000) })
        if (!res.ok) throw new Error('HTTP ' + res.status)
        data = await res.json()
      } catch (e) { if (attempt === 3) return out; await sleep(1500 * attempt) }
    }
    for (const p of (data.query && data.query.pages) || []) {
      const text = p.revisions && p.revisions[0] && p.revisions[0].slots && p.revisions[0].slots.main && p.revisions[0].slots.main.content
      if (text) out.set(p.title, text)
    }
    await sleep(300)
  }
  return out
}

// ── 2б. Режим verify: 'fulltext' (породы и другие события до 1970 года) ──────────────────────────────
// Статья берётся целиком, а год должен стоять рядом с одним из «слов-подсказок» узла (yearWords: «recognised»,
// «standard», «mated» …). Так «год найден» значит не «число где-то встретилось», а «число рядом со словом о нужном событии».
// yearWiki — заголовок статьи, где подтверждается год, если это не статья самого узла (например, первое упоминание слова).
async function wikiFullText(title) {
  const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', prop: 'extracts|pageprops', explaintext: '1',
    redirects: '1', ppprop: 'wikibase_item', titles: title,
  })
  let last
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'AutoEvoFlowPackBuilder/1.0' }, signal: AbortSignal.timeout(30000) })
      if (res.status === 429 || res.status >= 500) {
        last = new Error('HTTP ' + res.status)
        await sleep(Math.min(Number(res.headers.get('retry-after')) || 5 * attempt, 30) * 1000)
        continue
      }
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const j = await res.json()
      const p = ((j.query && j.query.pages) || [])[0]
      if (!p || p.missing) return { title, text: '', qid: null, missing: true }
      return { title: p.title, text: p.extract || '', qid: (p.pageprops && p.pageprops.wikibase_item) || null, missing: false }
    } catch (e) { last = e; await sleep(1500 * attempt) }
  }
  throw last
}

async function loadFullTexts(nodes) {
  const titles = [...new Set(nodes.flatMap(n => [n.wiki, n.yearWiki]).filter(Boolean))]
  const out = new Map()
  for (const t of titles) { out.set(t, await wikiFullText(t)); await sleep(900) }
  return out
}

function checkYearInText(text, year, words) {
  const lw = (words || []).map(w => w.toLowerCase())
  const re = new RegExp('(?<!\\d)' + year + '(?!\\d)', 'g')
  let found = false
  for (const m of text.matchAll(re)) {
    found = true
    if (!lw.length) return { ok: true, note: 'год найден в тексте статьи' }
    const ctx = text.slice(Math.max(0, m.index - 200), m.index + 200).toLowerCase()
    const w = lw.find(x => ctx.includes(x))
    if (w) return { ok: true, note: 'год найден в тексте статьи рядом со словом «' + w + '»' }
  }
  return { ok: false, note: found ? 'год есть в статье, но не рядом с ожидаемым словом — проверить вручную' : 'года нет в тексте статьи — проверить вручную' }
}

function verifyFullText(n, texts) {
  const page = n.wiki ? texts.get(n.wiki) : null
  if (!page) return { wiki: null, verified: false, verifyNote: 'нет статьи для сверки' }
  if (page.missing) return { wiki: null, verified: false, verifyNote: 'статья не найдена' }
  const wiki = { title: page.title, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_')), qid: page.qid }
  const evid = n.yearWiki ? texts.get(n.yearWiki) : page
  if (!evid || evid.missing) return { wiki, verified: false, verifyNote: 'статья, подтверждающая год, не найдена' }
  const r = checkYearInText(evid.text, n.year, n.yearWords)
  return { wiki, verified: r.ok, verifyNote: r.note + (n.yearWiki && n.yearWiki !== n.wiki ? ' (статья «' + evid.title + '»)' : '') }
}

;(async () => {
  const { errors, warns } = validate(seed)
  warns.forEach(w => console.log('⚠️ ', w))
  if (errors.length) { console.error('❌ Ошибки структуры:\n - ' + errors.join('\n - ')); process.exit(1) }
  console.log(`✅ Структура: ${seed.nodes.length} узлов, ${seed.edges.length} связей, ${seed.families.length} семейств, ${seed.companies.length} компаний`)

  let pages = new Map()
  let texts = new Map()
  if (!offline) {
    try { if (FULL_TEXT) texts = await loadFullTexts(seed.nodes); else pages = await verifyAgainstWikipedia(seed.nodes) } catch (e) {
      console.error('❌ Не удалось связаться с Wikipedia:', e.message, '\n   Повторите позже или соберите с --offline (все узлы будут «не проверено»).')
      process.exit(3)
    }
  }

  // Второй проход для узлов, чей год не найден во вводном абзаце (см. wikiLeadWikitext).
  const titleUse = new Map()
  for (const n of seed.nodes) if (n.wiki) titleUse.set(n.wiki, (titleUse.get(n.wiki) || 0) + 1)
  const needLead = []
  for (const n of seed.nodes) {
    const p = n.wiki ? pages.get(n.wiki) : null
    if (!p || p.missing || titleUse.get(n.wiki) !== 1) continue
    const years = new Set((p.extract.match(/\b(19[89]\d|20[0-3]\d)\b/g) || []).map(Number))
    if (!years.has(n.year)) needLead.push(p.title)
  }
  const lead = !offline && needLead.length ? await wikiLeadWikitext([...new Set(needLead)]) : new Map()

  const unverified = []
  const nodes = seed.nodes.map(n => {
    if (FULL_TEXT) {
      const r = offline ? { wiki: null, verified: false, verifyNote: 'сверка не выполнялась' } : verifyFullText(n, texts)
      if (!r.verified) unverified.push(n.id + ' (' + n.label + ', ' + n.year + '): ' + r.verifyNote)
      const { wiki: _w, yearWiki: _yw, yearWords: _yws, ...restFull } = n
      return { ...restFull, wiki: r.wiki, verified: r.verified, verifyNote: r.verifyNote }
    }
    const p = n.wiki ? pages.get(n.wiki) : null
    let verified = false
    let verifyNote = offline ? 'сверка не выполнялась' : 'нет статьи для сверки'
    let wiki = null
    if (p) {
      wiki = p.missing ? null : { title: p.title, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')), qid: p.qid }
      if (p.missing) verifyNote = 'статья не найдена'
      else {
        const years = new Set((p.extract.match(/\b(19[89]\d|20[0-3]\d)\b/g) || []).map(Number))
        verified = years.has(n.year)
        verifyNote = verified ? 'год найден во вводной части статьи' : 'года нет во вводной части статьи — проверить вручную'
        if (!verified && titleUse.get(n.wiki) === 1) {
          const wt = lead.get(p.title)
          if (wt && new RegExp('\\b' + n.year + '\\b').test(wt)) {
            verified = true
            verifyNote = 'год найден в карточке статьи (инфобокс)'
          }
        }
      }
    }
    if (!verified) unverified.push(`${n.id} (${n.label}, ${n.year}): ${verifyNote}`)
    const { wiki: _drop, ...rest } = n
    return { ...rest, wiki, verified, verifyNote }
  })

  const pack = {
    schema: 1,
    industry: seed.industry,
    title: seed.title,
    generatedAt: new Date().toISOString(),
    previewFamily: seed.previewFamily,
    categories: seed.categories,
    companies: seed.companies,
    families: seed.families,
    nodes,
    edges: seed.edges,
    meta: {
      source: (seed.meta && seed.meta.source) || 'Курируемая родословная; годы сверены со статьями Wikipedia',
      notes: (seed.meta && seed.meta.notes) || 'verified:true означает, что год выхода найден в статье Wikipedia (во вводной части или в карточке) — необходимое, но не достаточное условие. Поле platform (архитектура/чип) курируется вручную и автоматически не сверяется.',
      verifiedCount: nodes.filter(n => n.verified).length,
      totalCount: nodes.length,
      offline,
    },
  }

  const outDir = path.join(__dirname, '..', 'src', 'data', 'industries')
  fs.mkdirSync(outDir, { recursive: true })
  const outFile = path.join(outDir, `${id}.json`)
  fs.writeFileSync(outFile, JSON.stringify(pack, null, 1))
  console.log(`\n✅ Записано: ${outFile}`)
  console.log(`   Сверено с источником: ${pack.meta.verifiedCount} из ${pack.meta.totalCount}`)
  if (unverified.length) console.log(`\nНе подтверждено автоматически (${unverified.length}):\n - ` + unverified.join('\n - '))
})().catch(e => { console.error('ОШИБКА:', e); process.exit(1) })
