#!/usr/bin/env node
'use strict'
/**
 * game-cars-crawl-when-ready.js — «ждущий» запуск обхода базы автомобилей в играх: раз в N минут один лёгкий запрос к robots.txt; когда сайт
 * ответил — запускает бережный обход всех марок графа (scripts/scrape-game-cars.js --all). Если обход прервался из-за сети — ждёт и
 * продолжает (скачанные страницы лежат в кэше .cache/game-cars, повтор дёшев). Адрес базы — GAME_CARS_BASE_URL (frontend/.env.local).
 *
 * Защита от роботов (403/капча): защиту НЕ обходим (ни прокси, ни смены User-Agent). Первый общий 403 — признак того, что мы идём слишком
 * быстро: останавливаемся и ждём остывания (90 мин), второй — ждём 4 ч, третий — остановка насовсем (дальше — только письмо
 * администраторам базы). Нагрузка на сайт во время ожидания — один запрос к robots.txt раз в POLL_MIN минут.
 *
 * Зачем: 02.12.2026 база дважды переставала отвечать с компьютера владельца (сначала сброс соединений, потом 403 после ≈1 950 страниц
 * за 1 ч 45 мин при паузе 3 с); давить на сайт нельзя, а вручную проверять неудобно.
 *
 *   node scripts/game-cars-crawl-when-ready.js [--poll-min=30] [--max-hours=24] [--delay=8000] [--start-after-min=0]
 * Журнал: .cache/game-cars-crawl.log
 */
const { spawn } = require('child_process')
const { baseUrl } = require('./lib/game-cars')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? Number(a.slice(n.length + 3)) : d }
const POLL_MIN = arg('poll-min', 30), MAX_HOURS = arg('max-hours', 24), DELAY = arg('delay', 8000), START_AFTER = arg('start-after-min', 0)
const COOLDOWN_MIN = [90, 240] // после 1-го и 2-го «403»; третий — стоп
const LOG = path.join(ROOT, '.cache', 'game-cars-crawl.log')
const UA = 'AutoEvoFlow-research/1.0 (+https://autoevo.agc-flow.online)'
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(path.dirname(LOG), { recursive: true })
const log = s => { const line = `[${new Date().toISOString().slice(0, 19).replace('T', ' ')}] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n') }

async function reachable() {
  try {
    const r = await fetch(baseUrl() + 'robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
    if (r.status === 403) return 'blocked'
    return r.ok
  } catch { return false }
}
const run = () => new Promise(resolve => {
  const p = spawn(process.execPath, [path.join(__dirname, 'scrape-game-cars.js'), '--all', `--delay=${DELAY}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.on('data', d => fs.appendFileSync(LOG, d))
  p.stderr.on('data', d => fs.appendFileSync(LOG, d))
  p.on('close', code => resolve(code))
})

;(async () => {
  const t0 = Date.now()
  let blocks = 0
  log(`Ждущий обход базы игр: проверка раз в ${POLL_MIN} мин, не дольше ${MAX_HOURS} ч, пауза между запросами обхода ${DELAY} мс, старт через ${START_AFTER} мин`)
  if (START_AFTER > 0) await sleep(START_AFTER * 60e3)
  // после блокировки: остывание, потом снова проба; 3-я блокировка — стоп насовсем
  const blocked = async where => {
    blocks++
    if (blocks > COOLDOWN_MIN.length) { log(`⛔ 403 (${where}) в ${blocks}-й раз — останавливаюсь совсем, защиту не обходим. Дальше — письмо администраторам базы.`); process.exit(3) }
    const m = COOLDOWN_MIN[blocks - 1]
    log(`⛔ 403 (${where}) — защита от роботов, идём слишком быстро. Не обходим: жду ${m} мин и пробую один раз.`)
    await sleep(m * 60e3)
  }
  while (Date.now() - t0 < MAX_HOURS * 3600e3) {
    const ok = await reachable()
    if (ok === 'blocked') { await blocked('robots.txt'); continue }
    if (ok) {
      log('База отвечает — запускаю обход всех марок')
      const code = await run()
      if (code === 0) { log('✅ обход завершён без ошибок'); return }
      if (code === 3) { await blocked('обход'); continue }
      log(`обход прервался (код ${code}) — подожду и продолжу по кэшу`)
    } else log('База пока не отвечает')
    await sleep(POLL_MIN * 60e3)
  }
  log('Время ожидания вышло (max-hours) — остановился.')
})()
