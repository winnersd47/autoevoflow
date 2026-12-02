#!/usr/bin/env node
'use strict'
/**
 * igcd-crawl-when-ready.js — «ждущий» запуск обхода IGCD: раз в N минут один лёгкий запрос к robots.txt; когда сайт ответил —
 * запускает бережный обход всех марок графа (scripts/scrape-igcd.js --all --delay=3000). Если обход прервался из-за сети —
 * ждёт и продолжает (скачанные страницы лежат в кэше .cache/igcd, повтор дёшев). При 403/капче останавливается совсем.
 *
 * Зачем: 02.12.2026 IGCD перестал отвечать с компьютера владельца; давить на сайт частыми запросами нельзя, а вручную
 * проверять неудобно. Нагрузка на сайт — один запрос раз в 30 минут, пока он молчит.
 *
 *   node scripts/igcd-crawl-when-ready.js [--poll-min=30] [--max-hours=24] [--delay=3000]
 * Журнал: .cache/igcd-crawl.log
 */
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? Number(a.slice(n.length + 3)) : d }
const POLL_MIN = arg('poll-min', 30), MAX_HOURS = arg('max-hours', 24), DELAY = arg('delay', 3000)
const LOG = path.join(ROOT, '.cache', 'igcd-crawl.log')
const UA = 'AutoEvoFlow-research/1.0 (+https://autoevo.agc-flow.online)'
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(path.dirname(LOG), { recursive: true })
const log = s => { const line = `[${new Date().toISOString().slice(0, 19).replace('T', ' ')}] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n') }

async function reachable() {
  try {
    const r = await fetch('https://www.igcd.net/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
    if (r.status === 403) return 'blocked'
    return r.ok
  } catch { return false }
}
const run = () => new Promise(resolve => {
  const p = spawn(process.execPath, [path.join(__dirname, 'scrape-igcd.js'), '--all', `--delay=${DELAY}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.on('data', d => fs.appendFileSync(LOG, d))
  p.stderr.on('data', d => fs.appendFileSync(LOG, d))
  p.on('close', code => resolve(code))
})

;(async () => {
  const t0 = Date.now()
  log(`Ждущий обход IGCD: проверка раз в ${POLL_MIN} мин, не дольше ${MAX_HOURS} ч, пауза между запросами обхода ${DELAY} мс`)
  while (Date.now() - t0 < MAX_HOURS * 3600e3) {
    const ok = await reachable()
    if (ok === 'blocked') { log('⛔ 403 — защита от роботов. Останавливаюсь, обход защиты запрещён.'); process.exit(3) }
    if (ok) {
      log('IGCD отвечает — запускаю обход всех марок')
      const code = await run()
      if (code === 0) { log('✅ обход завершён без ошибок'); return }
      if (code === 3) { log('⛔ защита от роботов — стоп'); process.exit(3) }
      log(`обход прервался (код ${code}) — подожду и продолжу по кэшу`)
    } else log('IGCD пока не отвечает')
    await sleep(POLL_MIN * 60e3)
  }
  log('Время ожидания вышло (max-hours) — остановился.')
})()
