'use strict'
/**
 * check-telegram-bot.js — предпроверка Telegram-бота перед публикацией
 *
 * Зачем. publish-new-stories.js ловит ошибку отправки на каждом кандидате, пишет её в лог и
 * завершается кодом 0 (чтобы не обрывать цепочку scrape-latest.js). Поэтому мёртвый токен, бот,
 * не добавленный в канал, или бот без права публикации давали «зелёный» прогон без единого
 * поста — так прошла неделя 02–09.12.2026. Этот скрипт проверяет токен и права ДО скрапера и
 * ИИ-генерации, а при проблеме завершается кодом 1: шаг падает, прогон краснеет, GitHub
 * присылает письмо о падении.
 *
 * Только чтение (getMe, getChat, getChatMember): ничего не публикует и не меняет.
 * Токен нигде не печатается.
 *
 * Что проверяется:
 *   1. Telegram принимает TELEGRAM_BOT_TOKEN (getMe).
 *   2. Оба канала — TELEGRAM_CHANNEL_ID (основной) и TELEGRAM_CHANNEL_SECONDARY (второй, тизеры) —
 *      видны боту, и он в них администратор с правом публикации сообщений.
 *   Право «править сообщения» нужно только для дополнения уже вышедших постов: его отсутствие
 *   даёт предупреждение, но не остановку.
 *
 * Запуск (локально — из frontend; в CI — шаг «Проверка Telegram-бота» в publish-stories.yml):
 *   node scripts/check-telegram-bot.js
 * Переменные берутся из окружения, а если их там нет — из frontend/.env.local.
 * Код выхода: 0 — всё в порядке; 1 — публикация невозможна.
 */
const fs   = require('fs')
const path = require('path')

// .env.local — как в остальных скриптах; окружение процесса сильнее файла (в CI это секреты репозитория)
const envPath = path.join(__dirname, '../.env.local')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.+)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
}

const IN_CI    = process.env.GITHUB_ACTIONS === 'true'
const TOKEN    = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
const CHANNELS = [
  { label: 'основной',       env: 'TELEGRAM_CHANNEL_ID',        id: (process.env.TELEGRAM_CHANNEL_ID || '').trim() },
  { label: 'второй (тизер)', env: 'TELEGRAM_CHANNEL_SECONDARY', id: (process.env.TELEGRAM_CHANNEL_SECONDARY || '').trim() },
]

const sleep = ms => new Promise(r => setTimeout(r, ms))
// В тексте ошибок токена быть не должно, но на всякий случай вычищаем всё токеноподобное.
const mask = s => String(s).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<скрыто>').replace(/\d{8,10}:[A-Za-z0-9_-]{35}/g, '<токен скрыт>')

// Один вызов Bot API. Временные сбои (сеть, таймаут, 429, 5xx) повторяем до 3 раз; чёткий
// ответ Telegram (401, 400, 403, 404…) возвращаем сразу — повтор ничего бы не изменил.
async function tg(method, params = {}) {
  let last = { ok: false, error_code: 0, description: 'нет ответа' }
  for (let attempt = 1; attempt <= 3; attempt++) {
    let wait = attempt * 5000
    try {
      const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(20000),
      })
      const data = await res.json()
      if (data.ok || !(data.error_code === 429 || data.error_code >= 500)) return data
      last = data
      if (data.error_code === 429) wait = Math.min(((data.parameters && data.parameters.retry_after) || 5) * 1000, 30000)
    } catch (e) {
      last = { ok: false, error_code: 0, description: 'сеть: ' + mask(e && e.message) }
    }
    if (attempt < 3) await sleep(wait)
  }
  return last
}

const problems = []   // { text, fix } — публикация невозможна, код выхода 1
const warnings = []   // предупреждения — код выхода 0
const problem  = (text, fix = '') => problems.push({ text, fix })

const fixToken = () => IN_CI
  ? 'Вставьте действующий токен в секрет TELEGRAM_BOT_TOKEN (Settings → Secrets and variables → Actions → TELEGRAM_BOT_TOKEN → Update secret) и запустите прогон заново.'
  : 'Вставьте действующий токен в TELEGRAM_BOT_TOKEN (frontend/.env.local); тот же токен должен стоять и в секрете репозитория GitHub.'

async function check() {
  if (!TOKEN) {
    problem('TELEGRAM_BOT_TOKEN не задан', fixToken())
    return
  }

  // 1. Токен
  const me = await tg('getMe')
  if (!me.ok) {
    if ([400, 401, 403, 404].includes(me.error_code)) {
      problem(`Telegram не принимает токен бота: ${me.description} (код ${me.error_code}) — токен неверный или отозван (бот удалён либо пересоздан)`, fixToken())
    } else {
      problem(`Telegram API недоступен или отвечает ошибкой: ${me.description}${me.error_code ? ` (код ${me.error_code})` : ''}`,
        'Проверка не смогла завершиться. Обычно это временный сбой сети или Telegram — запустите прогон ещё раз.')
    }
    return
  }
  const bot = me.result
  console.log(`✓ бот @${bot.username} «${bot.first_name}» (id ${bot.id}): токен принят`)

  // 2. Каналы
  for (const ch of CHANNELS) {
    if (!ch.id) { problem(`Канал «${ch.label}»: ${ch.env} не задан`, `Задайте ${ch.env}.`); continue }

    const chat = await tg('getChat', { chat_id: ch.id })
    if (!chat.ok) {
      problem(`Канал «${ch.label}» (${ch.env}): Telegram не видит чат — ${chat.description}`,
        `Проверьте ${ch.env} и что @${bot.username} добавлен в канал администратором с правом публикации.`)
      continue
    }
    const title = chat.result.title || ch.id

    const mem = await tg('getChatMember', { chat_id: ch.id, user_id: bot.id })
    if (!mem.ok) {
      problem(`Канал «${ch.label}» («${title}»): не удалось узнать роль бота — ${mem.description}`,
        `Добавьте @${bot.username} в канал администратором с правом публикации.`)
      continue
    }
    const m = mem.result
    if (m.status !== 'administrator' && m.status !== 'creator') {
      problem(`Канал «${ch.label}» («${title}»): бот не администратор (роль: ${m.status})`,
        `Сделайте @${bot.username} администратором канала с правом публикации сообщений.`)
      continue
    }

    // Права на публикацию/правку у администратора есть только в каналах (в группах поля нет).
    const isChannel = chat.result.type === 'channel'
    const adminOnly = m.status === 'administrator' && isChannel
    if (adminOnly && !m.can_post_messages) {
      problem(`Канал «${ch.label}» («${title}»): у бота нет права публиковать сообщения`,
        `Включите администратору @${bot.username} право «Публикация сообщений».`)
      continue
    }
    if (adminOnly && !m.can_edit_messages) {
      warnings.push(`Канал «${ch.label}» («${title}»): у бота нет права править сообщения — новые посты уйдут, но дополнять уже вышедшие он не сможет.`)
    }
    console.log(`✓ канал «${ch.label}» — «${title}»: ${m.status === 'creator' ? 'владелец' : 'администратор'}, публикация разрешена`)
  }
}

// Экранирование текста для команд рабочего процесса GitHub (::error::…)
const esc = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

function report() {
  for (const w of warnings) {
    console.warn(`⚠ ${w}`)
    if (IN_CI) console.log(`::warning title=Проверка Telegram-бота::${esc(w)}`)
  }
  if (!problems.length) {
    console.log('\nTelegram-бот в порядке: токен принят, права в обоих каналах есть.')
    return
  }
  for (const p of problems) {
    console.error(`✗ ${p.text}${p.fix ? `\n    → ${p.fix}` : ''}`)
    if (IN_CI) console.log(`::error title=Проверка Telegram-бота::${esc(p.text + (p.fix ? ' — ' + p.fix : ''))}`)
  }
  console.error('\nПроверка не пройдена: посты в Telegram не уйдут, пока это не исправлено. Скрапер и ИИ в этом прогоне не запускались.')
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        '### ❌ Публикация в Telegram остановлена\n\n' +
        problems.map(p => `- **${p.text}**${p.fix ? `\n  - ${p.fix}` : ''}`).join('\n') +
        '\n\nСкрапер и ИИ в этом прогоне не запускались, ничего не опубликовано. Исправьте и запустите workflow заново (Actions → Run workflow).\n')
    } catch { /* сводка — удобство, не критично */ }
  }
  process.exitCode = 1   // не process.exit(): дать выводу уйти в канал логов целиком
}

check().then(report, e => { problem('Непредвиденная ошибка проверки: ' + mask(e && e.message)); report() })
