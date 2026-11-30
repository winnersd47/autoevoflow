'use strict'
/**
 * llm-chain.js — цепочка БЕСПЛАТНЫХ ИИ-провайдеров для задач графа (graph-gap-fill-llm.js и др.).
 *
 * Это ОТДЕЛЬНАЯ копия вызовов из publish-new-stories.js: боевой публикатор не трогаем, поэтому общий код здесь
 * продублирован. Эндпоинты и модели — те же, что проверены в бою у публикатора; уроки из его комментариев учтены:
 *  • Gemini и Groq недоступны из офисной сети (геоблок, 403) — работают из GitHub Actions. 401/402/403 или «квота»
 *    выключают провайдера до конца прогона (иначе каждый кандидат ждал бы его таймаут заново);
 *  • Groq на бесплатном тарифе: 8000 токенов в минуту на всю организацию, модель с «размышлением» тратит
 *    max_tokens на скрытые мысли и может вернуть пустой ответ → reasoning_effort low, на 429 ждём подсказанное время;
 *  • список бесплатных моделей OpenRouter меняется (модели исчезают с 404) — пробуем несколько с разных бэкендов;
 *  • ответ, не прошедший проверку, сбоем провайдера НЕ считается (он работает, просто ответ плохой).
 * Платные DeepSeek/Qwen/Яндекс сознательно не включены: цель — бесплатно.
 *
 * Порядок цепочки: переменная окружения GRAPH_AI_CHAIN="gemini,groq,mistral,..." или DEFAULT_CHAIN.
 */
const fs = require('fs')
const path = require('path')

// .env.local — как у публикатора: уже заданные переменные окружения (секреты GitHub Actions) не перезаписываем
function loadEnv(file = path.join(__dirname, '..', '..', '.env.local')) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.+)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const hasKey = envName => { const k = process.env[envName]; return !!k && !k.startsWith('your_') }

// JSON из ответа модели: снимаем ```-ограждения, берём от первой «{» до последней «}», чиним висячие запятые
function extractJson(text) {
  if (!text) return null
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const tryParse = s => { try { return JSON.parse(s) } catch { return undefined } }
  let v = tryParse(t)
  if (v !== undefined) return v
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a >= 0 && b > a) {
    const s = t.slice(a, b + 1)
    v = tryParse(s)
    if (v !== undefined) return v
    v = tryParse(s.replace(/,\s*([}\]])/g, '$1'))
    if (v !== undefined) return v
  }
  return null
}

// Сколько ждать при 429: подсказка Retry-After / «try again in …»; null — суточный лимит, ждать бессмысленно
function retryDelayMs(res, bodyText) {
  let sec = Number(res.headers.get('retry-after'))
  if (!(sec > 0)) {
    const m = /try again in\s+(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)\b/i.exec(bodyText || '')
    if (m) sec = Number(m[1] || 0) * 60 + (m[3].toLowerCase() === 'ms' ? Number(m[2]) / 1000 : Number(m[2]))
  }
  if (!(sec > 0)) sec = 15
  if (sec > 70) return null
  return Math.max(2000, Math.round(sec * 1000) + 1000)
}

// Универсальный вызов OpenAI-совместимого /chat/completions
async function openaiChat({ name, url, key, model, messages, maxTokens = 3000, temperature = 0.2, json = false, extra = {}, headers = {}, timeoutMs = 60_000 }) {
  let useJson = json
  for (let attempt = 1; attempt <= 3; attempt++) {
    const body = { model, messages, max_tokens: maxTokens, temperature, ...extra }
    if (useJson) body.response_format = { type: 'json_object' }
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.status === 429 && attempt < 3) {
      const text = await res.text()
      const wait = retryDelayMs(res, text)
      if (wait == null) throw new Error(`${name} 429 (суточный лимит): ${text.replace(/\s+/g, ' ').slice(0, 140)}`)
      await sleep(wait)
      continue
    }
    if (!res.ok) {
      const text = (await res.text()).replace(/\s+/g, ' ')
      // режим JSON не поддержан этой моделью — повторяем без него, а не теряем вызов
      if (res.status === 400 && useJson && /response_format|json/i.test(text)) { useJson = false; continue }
      throw new Error(`${name} ${res.status}: ${text.slice(0, 200)}`)
    }
    const data = await res.json()
    const choice = data.choices?.[0]
    const content = choice?.message?.content
    if (content && content.trim()) return content
    throw new Error(`${name}: пустой ответ (finish=${choice?.finish_reason ?? '?'}, completion_tokens=${data.usage?.completion_tokens ?? '?'})`)
  }
  throw new Error(`${name}: попытки исчерпаны`)
}

// Gemini (AI Studio, бесплатный ключ). flash-latest → pro-latest, как у публикатора; «мысли» модели отбрасываем
async function geminiCall(messages, { json, maxTokens = 8000, temperature = 0.2 } = {}) {
  const key = process.env.GEMINI_API_KEY
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
  const contents = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
  })
  let lastErr
  for (const model of ['gemini-flash-latest', 'gemini-pro-latest']) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(6000)
      let res
      try { res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(60_000) }) }
      catch (e) { lastErr = new Error(`Gemini ${model}: ${e.message}`); break }
      if (res.status === 503) { lastErr = new Error('Gemini 503 overloaded'); continue }
      if (!res.ok) { lastErr = new Error(`Gemini ${model} ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`); break }
      const data = await res.json()
      if (data.promptFeedback?.blockReason) { lastErr = new Error(`Gemini: запрос заблокирован (${data.promptFeedback.blockReason})`); break }
      const text = (data.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text || '').join('')
      if (text.trim()) return text
      lastErr = new Error(`Gemini ${model}: пустой ответ (finish=${data.candidates?.[0]?.finishReason ?? '?'})`)
      break
    }
    // 503/429/404 по одной модели — пробуем следующую; прочие ошибки (401/403 и т.п.) сразу наверх
    if (lastErr && !/503|overloaded|429|404|пустой ответ/.test(lastErr.message)) throw lastErr
  }
  throw lastErr || new Error('Gemini: все модели недоступны')
}

// OpenRouter: бесплатные модели с разных бэкендов (список проверен у публикатора 11.11.2026; каталог меняется — см. его комментарий)
const OPENROUTER_FREE_MODELS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free']
async function openrouterCall(messages, { maxTokens = 4500, temperature = 0.2 } = {}) {
  const errors = []
  for (const model of OPENROUTER_FREE_MODELS) {
    try {
      return await openaiChat({
        name: `OpenRouter ${model}`, url: 'https://openrouter.ai/api/v1/chat/completions', key: process.env.OPENROUTER_API_KEY,
        model, messages, maxTokens: Math.max(maxTokens, 4500), temperature,
        extra: { reasoning: { effort: 'low' } },
        headers: { 'HTTP-Referer': 'https://autoevoflow.local', 'X-Title': 'AutoEvoFlow' },
      })
    } catch (e) { errors.push(e.message.slice(0, 150)) }
  }
  throw new Error(`OpenRouter: ${errors.join(' | ')}`)
}

const oa = (name, url, envName, model, extra) => (messages, o = {}) =>
  openaiChat({ name, url, key: process.env[envName], model, messages, maxTokens: o.maxTokens, temperature: o.temperature, json: o.json, extra })

const PROVIDERS = {
  gemini:     { label: 'Gemini (flash-latest)',           env: 'GEMINI_API_KEY',     call: geminiCall },
  groq:       { label: 'Groq (gpt-oss-120b)',             env: 'GROQ_API_KEY',
                call: (m, o = {}) => openaiChat({ name: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: process.env.GROQ_API_KEY,
                  // Groq резервирует «запрос + max_tokens» из лимита 8000 токенов/мин ещё до ответа: большой max_tokens при запросе
                  // в ≈5k токенов упирается в лимит НАВСЕГДА (а не «подождать минуту»). 1800–2200 хватает на JSON при reasoning low.
                  model: 'openai/gpt-oss-120b', messages: m, maxTokens: Math.min(Math.max(o.maxTokens || 0, 1800), 2200), temperature: o.temperature, extra: { reasoning_effort: 'low' } }) },
  mistral:    { label: 'Mistral Small',                   env: 'MISTRAL_API_KEY',    call: oa('Mistral', 'https://api.mistral.ai/v1/chat/completions', 'MISTRAL_API_KEY', 'mistral-small-latest') },
  cerebras:   { label: 'Cerebras (Llama 3.3 70B)',        env: 'CEREBRAS_API_KEY',   call: oa('Cerebras', 'https://api.cerebras.ai/v1/chat/completions', 'CEREBRAS_API_KEY', 'llama-3.3-70b') },
  nvidia:     { label: 'NVIDIA NIM (Llama 3.3 70B)',      env: 'NVIDIA_API_KEY',     call: oa('NVIDIA NIM', 'https://integrate.api.nvidia.com/v1/chat/completions', 'NVIDIA_API_KEY', 'meta/llama-3.3-70b-instruct') },
  openrouter: { label: 'OpenRouter (Gemma 4, бесплатно)', env: 'OPENROUTER_API_KEY', call: openrouterCall },
  // ПЛАТНЫЙ (баланс на DeepSeek): в DEFAULT_CHAIN не входит, нужен только для локальных проверок, когда бесплатные недоступны
  // из офисной сети; включается явно: --chain=deepseek или GRAPH_AI_CHAIN=deepseek
  deepseek:   { label: 'DeepSeek (платный, для проверок)', env: 'DEEPSEEK_API_KEY',  call: oa('DeepSeek', 'https://api.deepseek.com/chat/completions', 'DEEPSEEK_API_KEY', 'deepseek-chat') },
}
const DEFAULT_CHAIN = ['gemini', 'groq', 'mistral', 'cerebras', 'nvidia', 'openrouter']
const MAX_FAILS = 2

class Chain {
  constructor({ names, log } = {}) {
    const raw = names || (process.env.GRAPH_AI_CHAIN ? process.env.GRAPH_AI_CHAIN.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_CHAIN)
    this.names = raw.filter(n => PROVIDERS[n])
    this.health = {}  // имя → { fails, dead } — живёт один запуск процесса
    this.usage = {}   // имя → { ok, badJson, rejected }
    this.log = log || (() => {})
  }
  available(exclude = []) {
    return this.names.filter(n => hasKey(PROVIDERS[n].env) && !this.health[n]?.dead && !exclude.includes(n))
  }
  bump(name, what) { const u = (this.usage[name] = this.usage[name] || { ok: 0, badJson: 0, rejected: 0 }); u[what]++ }
  /**
   * Спрашивает провайдеров по порядку, пока кто-то не даст годный ответ.
   * json — ждём JSON-объект; accept(data) → строка с причиной отказа (или falsy, если ответ годится).
   */
  async ask(messages, { json = true, exclude = [], maxTokens, temperature, accept } = {}) {
    const errors = []
    for (const name of this.available(exclude)) {
      const p = PROVIDERS[name]
      const h = (this.health[name] = this.health[name] || { fails: 0, dead: false })
      let text
      try { text = await p.call(messages, { json, maxTokens, temperature }); h.fails = 0 }
      catch (e) {
        h.fails++
        if (/\b(401|402|403)\b|quota|суточн|insufficient|billing|region|country|not available|permission/i.test(e.message) || h.fails >= MAX_FAILS) h.dead = true
        errors.push(`${name}: ${e.message.slice(0, 170)}${h.dead ? ' — отключён до конца прогона' : ''}`)
        this.log(`   ⚠️  ${errors[errors.length - 1]}`)
        continue
      }
      const data = json ? extractJson(text) : text
      if (json && (data == null || typeof data !== 'object')) { errors.push(`${name}: ответ не JSON`); this.bump(name, 'badJson'); this.log(`   ⚠️  ${name}: ответ не JSON`); continue }
      if (accept) {
        const why = accept(data)
        if (why) { errors.push(`${name}: ${why}`); this.bump(name, 'rejected'); this.log(`   ⚠️  ${name}: ${why}`); continue }
      }
      this.bump(name, 'ok')
      return { provider: name, label: p.label, text, data }
    }
    const err = new Error('ни один провайдер не дал годного ответа: ' + (errors.join(' | ') || 'нет доступных ключей'))
    err.errors = errors
    throw err
  }
}

module.exports = { loadEnv, hasKey, extractJson, Chain, PROVIDERS, DEFAULT_CHAIN, sleep }
