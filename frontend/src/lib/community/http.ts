import { NextResponse } from 'next/server'

// Ошибка с HTTP-статусом и текстом для пользователя (текст показывается в интерфейсе как есть).
export class HttpError extends Error {
  status: number
  extra?: Record<string, unknown>
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.extra = extra
  }
}

// Хранилище недоступно (нет прав на запись / нет постоянного диска) — отвечаем 503, а не теряем данные молча.
export class StorageError extends Error {}

const NO_STORE = { 'Cache-Control': 'no-store' }

export function ok(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE })
}

export function handle<P = Record<string, string>>(
  fn: (req: Request, ctx: { params: P }) => Promise<NextResponse>,
) {
  return async (req: Request, ctx: { params: P }): Promise<NextResponse> => {
    try {
      return await fn(req, ctx)
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: e.message, ...(e.extra ?? {}) }, { status: e.status, headers: NO_STORE })
      }
      if (e instanceof StorageError) {
        console.error('[community] хранилище недоступно:', e.message)
        return NextResponse.json(
          { error: 'Хранилище сообщества сейчас недоступно. Попробуйте позже.' },
          { status: 503, headers: NO_STORE },
        )
      }
      console.error('[community] непредвиденная ошибка:', e)
      return NextResponse.json({ error: 'Внутренняя ошибка сервера.' }, { status: 500, headers: NO_STORE })
    }
  }
}

export function idParam(raw: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'Не найдено.')
  return n
}

export async function readJson(req: Request, maxBytes = 40_000): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > maxBytes) throw new HttpError(413, 'Слишком большой запрос.')
  // Обязательный JSON-заголовок — часть защиты от CSRF: обычная HTML-форма с чужого сайта его выставить не может.
  const ct = (req.headers.get('content-type') ?? '').toLowerCase()
  if (!ct.includes('application/json')) throw new HttpError(415, 'Ожидается JSON.')
  const text = await req.text()
  if (text.length > maxBytes) throw new HttpError(413, 'Слишком большой запрос.')
  try {
    const v: unknown = JSON.parse(text)
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object')
    return v as Record<string, unknown>
  } catch {
    throw new HttpError(400, 'Некорректный запрос.')
  }
}

// Браузер всегда присылает Origin на POST/PATCH/DELETE; чужой сайт подделать его не может.
// Нет заголовка — это не браузер (скрипты, curl), для них CSRF неприменим.
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get('origin')
  if (!origin) return
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  let same = false
  try {
    same = !!host && new URL(origin).host === host
  } catch {
    same = false
  }
  if (!same) throw new HttpError(403, 'Запрос отклонён: источник не совпадает с сайтом.')
}

export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0]?.trim() || 'local'
  return req.headers.get('x-real-ip')?.trim() || 'local'
}

// ── Ограничитель частоты (в памяти процесса; при перезапуске сбрасывается) ──
const hits = new Map<string, number[]>()

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfter: number } {
  const now = Date.now()
  const arr = (hits.get(key) ?? []).filter(t => now - t < windowMs)
  if (arr.length >= max) {
    hits.set(key, arr)
    return { ok: false, retryAfter: Math.max(1, Math.ceil(((arr[0] ?? now) + windowMs - now) / 1000)) }
  }
  arr.push(now)
  hits.set(key, arr)
  if (hits.size > 5000) {
    hits.forEach((times, k) => {
      if (!times.some(t => now - t < 3_600_000)) hits.delete(k)
    })
  }
  return { ok: true, retryAfter: 0 }
}

function fmtWait(sec: number): string {
  return sec < 60 ? `${sec} сек.` : `${Math.ceil(sec / 60)} мин.`
}

export function limit(key: string, max: number, windowMs: number, message: string): void {
  const r = rateLimit(key, max, windowMs)
  if (!r.ok) throw new HttpError(429, `${message} Повторите через ${fmtWait(r.retryAfter)}.`, { retryAfter: r.retryAfter })
}
