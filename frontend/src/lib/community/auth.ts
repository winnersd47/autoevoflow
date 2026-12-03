// Авторизация раздела «Сообщество».
//
// Сознательно ОТДЕЛЬНА от входа владельца (cookie access_token, один аккаунт из ADMIN_EMAIL):
// участники форума получают свой cookie `community_token` и НЕ получают доступ к /dashboard и /compare
// (middleware про этот cookie ничего не знает). Владелец, вошедший через /login, на форуме — администратор.

import { cookies } from 'next/headers'
import type { NextResponse } from 'next/server'
import { SignJWT, jwtVerify } from 'jose'
import crypto from 'crypto'
import { promisify } from 'util'
import { HttpError } from './http'
import * as S from './store'
import type { UserRec } from './store'
import type { Role } from './types'

export const COOKIE = 'community_token'
export const OWNER_NAME = 'AutoEvoFlow'
const AUDIENCE = 'community'
const TTL_SECONDS = 30 * 24 * 3600

export interface Viewer {
  id: string
  name: string
  role: Role
  /** null — владелец сайта (в базе участников его нет). */
  user: UserRec | null
}

const scrypt = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike, salt: crypto.BinaryLike, keylen: number,
) => Promise<Buffer>

const secretKey = (): Uint8Array | null => {
  const s = process.env.JWT_SECRET
  return s ? new TextEncoder().encode(s) : null
}

export const authConfigured = (): boolean => secretKey() !== null

// ── Пароли: scrypt + случайная соль (хранится «соль:хэш» в hex) ──
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16)
  const hash = await scrypt(password.normalize('NFKC'), salt, 64)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

let dummyHash: Promise<string> | null = null

// stored === null (пользователя нет): всё равно считаем хэш, чтобы по времени ответа нельзя было угадать, занято ли имя.
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const target = stored ?? (await (dummyHash ??= hashPassword(crypto.randomBytes(8).toString('hex'))))
  const [saltHex, hashHex] = target.split(':')
  if (!saltHex || !hashHex) return false
  const expected = Buffer.from(hashHex, 'hex')
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(saltHex, 'hex'), expected.length)
  return crypto.timingSafeEqual(got, expected) && stored !== null
}

// ── Сессия ──
export async function signSession(user: UserRec): Promise<string> {
  const key = secretKey()
  if (!key) throw new HttpError(503, 'Сообщество не настроено: на сервере не задан JWT_SECRET.')
  return new SignJWT({ typ: 'community', sv: user.sv })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + TTL_SECONDS)
    .sign(key)
}

const cookieBase = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
})

export function attachSession(res: NextResponse, token: string): void {
  res.cookies.set(COOKIE, token, { ...cookieBase(), maxAge: TTL_SECONDS })
}

export function clearSession(res: NextResponse): void {
  res.cookies.set(COOKIE, '', { ...cookieBase(), maxAge: 0 })
}

export async function resolveViewer(): Promise<Viewer | null> {
  const key = secretKey()
  if (!key) return null
  const jar = cookies()

  // Владелец сайта (вход через /login) — старше любого участника: иначе, зарегистрировав в том же
  // браузере тестовый аккаунт, владелец потерял бы права модератора. Токен: роль admin и тип access.
  const owner = jar.get('access_token')?.value
  if (owner) {
    try {
      const { payload } = await jwtVerify(owner, key, { algorithms: ['HS256'] })
      if (payload['type'] === 'access' && payload['role'] === 'admin') {
        return { id: 'owner', name: OWNER_NAME, role: 'admin', user: null }
      }
    } catch { /* не владелец */ }
  }

  const own = jar.get(COOKIE)?.value
  if (own) {
    try {
      const { payload } = await jwtVerify(own, key, { algorithms: ['HS256'], audience: AUDIENCE })
      if (payload['typ'] === 'community' && payload.sub) {
        const u = S.db().users[payload.sub]
        if (u && u.sv === payload['sv']) return { id: u.id, name: u.name, role: u.role, user: u }
      }
    } catch { /* недействительный/просроченный токен — как гость */ }
  }
  return null
}
