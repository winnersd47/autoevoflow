// Бизнес-правила раздела «Сообщество»: кто что может, лимиты, защита от спама, модерация.
// Роуты API — тонкие обёртки над этими функциями. Порядок везде один: проверить → потратить лимит → изменить.

import * as S from './store'
import type { Db, UserRec, ThreadRec, PostRec, ChannelRec } from './store'
import { HttpError, limit } from './http'
import { hashPassword, verifyPassword, type Viewer } from './auth'
import { grantAccess, revokeAccess, subscribersSvc } from './entitlements'
import { getIndustry } from '@/lib/industries/registry'
import {
  LIMITS,
  type Role, type ViewerInfo, type ChannelInfo, type ThreadInfo, type PostInfo,
  type ThreadView, type ThreadPerms, type ReportInfo, type AdminOverview,
} from './types'
import { cleanLine, cleanBody, countLinks, hasFlood, skeleton, hashBody, excerptOf } from './text'

const MOD = (r: Role): boolean => r === 'moderator' || r === 'admin'
const iso = (): string => new Date().toISOString()

// Строгая проверка индексов (noUncheckedIndexedAccess): запись, которую мы только что проверили,
// пропасть может лишь при сбое состояния — это ошибка сервера, а не «не найдено».
function need<T>(v: T | undefined): T {
  if (v === undefined) throw new HttpError(500, 'Внутренняя ошибка: запись не найдена.')
  return v
}

// ───────────────────────── общее ─────────────────────────

function activeBan(u: UserRec | null | undefined): UserRec['banned'] {
  const b = u?.banned
  if (!b) return null
  if (b.until && Date.parse(b.until) <= Date.now()) return null
  return b
}

function roleOf(db: Db, authorId: string): Role {
  if (authorId === 'owner') return 'admin'
  return db.users[authorId]?.role ?? 'user'
}

const isNewbie = (v: Viewer): boolean => !MOD(v.role) && (v.user?.postCount ?? 0) < 3

export function viewerInfo(v: Viewer | null): ViewerInfo | null {
  if (!v) return null
  const ban = activeBan(v.user)
  return {
    id: v.id, name: v.name, role: v.role, postCount: v.user?.postCount ?? 0, isNewbie: isNewbie(v),
    banned: ban ? { reason: ban.reason, until: ban.until } : null,
  }
}

function requireLogin(v: Viewer | null): Viewer {
  if (!v) throw new HttpError(401, 'Войдите или зарегистрируйтесь, чтобы участвовать в обсуждениях.')
  return v
}

function assertCanWrite(v: Viewer | null): Viewer {
  const viewer = requireLogin(v)
  const ban = activeBan(viewer.user)
  if (ban) {
    const until = ban.until ? ` до ${new Date(ban.until).toLocaleDateString('ru-RU')}` : ''
    throw new HttpError(403, `Ваша учётная запись ограничена${until}${ban.reason ? `: ${ban.reason}` : ''}.`)
  }
  return viewer
}

function assertMod(v: Viewer | null): Viewer {
  const viewer = requireLogin(v)
  if (!MOD(viewer.role)) throw new HttpError(403, 'Нужны права модератора.')
  return viewer
}

function assertAdmin(v: Viewer | null): Viewer {
  const viewer = requireLogin(v)
  if (viewer.role !== 'admin') throw new HttpError(403, 'Нужны права администратора.')
  return viewer
}

// ───────────────────────── аккаунты ─────────────────────────

const RESERVED_NAMES = new Set(
  ['admin', 'administrator', 'moderator', 'mod', 'support', 'autoevoflow', 'autoevo', 'system', 'staff', 'owner',
    'root', 'bot', 'редакция', 'админ', 'модератор', 'поддержка', 'администратор', 'администрация'].map(skeleton),
)
// RegExp(…, 'u') вместо литерала: у проекта в tsconfig нет target, и TS не принимает флаг u в литералах.
const NAME_RE = new RegExp('^[\\p{L}\\p{N}][\\p{L}\\p{N}_.-]{2,19}$', 'u')
const HAS_LETTER_RE = new RegExp('\\p{L}', 'u')
const REPEATED_RE = new RegExp('^(.)\\1+$', 'u')
const WEAK_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '11111111', '00000000', '87654321', 'qwertyui', 'qwerty123', 'qwertyuiop',
  'password', 'password1', 'password123', 'iloveyou', 'abcd1234', 'admin123', '1q2w3e4r', '1qaz2wsx', '123123123',
  'йцукенгш', 'йцукен123',
])

function validateName(raw: unknown): string {
  const name = String(raw ?? '').normalize('NFKC').trim()
  if (!NAME_RE.test(name) || !HAS_LETTER_RE.test(name)) {
    throw new HttpError(400, `Имя: ${LIMITS.NAME_MIN}–${LIMITS.NAME_MAX} символов — буквы, цифры, «_», «-», «.»; нужна хотя бы одна буква.`)
  }
  return name
}

function validatePassword(raw: unknown, name: string): string {
  const pw = String(raw ?? '')
  if (pw.length < LIMITS.PASS_MIN || pw.length > LIMITS.PASS_MAX) {
    throw new HttpError(400, `Пароль: от ${LIMITS.PASS_MIN} до ${LIMITS.PASS_MAX} символов.`)
  }
  if (WEAK_PASSWORDS.has(pw.toLowerCase()) || pw.toLowerCase() === name.toLowerCase() || REPEATED_RE.test(pw)) {
    throw new HttpError(400, 'Слишком простой пароль — придумайте другой.')
  }
  return pw
}

export async function registerSvc(input: Record<string, unknown>, ip: string): Promise<UserRec> {
  if (!S.db().settings.registrationOpen) throw new HttpError(403, 'Регистрация временно закрыта.')
  // Скрытое поле-ловушка: человек его не видит и не заполняет, спам-бот — заполняет.
  if (typeof input.website === 'string' && input.website.trim() !== '') throw new HttpError(400, 'Не удалось зарегистрироваться.')
  if (input.accept !== true) throw new HttpError(400, 'Нужно принять правила сообщества.')
  const name = validateName(input.name)
  const password = validatePassword(input.password, name)
  const key = skeleton(name)
  if (RESERVED_NAMES.has(key)) throw new HttpError(400, 'Это имя зарезервировано.')
  if (S.findUserByKey(key)) throw new HttpError(409, 'Такое имя уже занято.')
  limit(`reg:${ip}`, 3, 3_600_000, 'Слишком много регистраций с вашего адреса.')
  const passHash = await hashPassword(password)
  return S.mutate(db => {
    if (S.findUserByKey(key)) throw new HttpError(409, 'Такое имя уже занято.')
    const id = String(++db.seq.user)
    const u: UserRec = {
      id, name, key, passHash, role: 'user', createdAt: iso(), sv: 1, postCount: 0,
      acceptedRulesAt: iso(), banned: null, lastBodyHash: null, lastBodyAt: 0,
    }
    db.users[id] = u
    S.indexUser(u)
    return u
  })
}

export async function loginSvc(input: Record<string, unknown>, ip: string): Promise<UserRec> {
  const name = String(input.name ?? '').normalize('NFKC').trim()
  const password = String(input.password ?? '')
  if (!name || !password || password.length > LIMITS.PASS_MAX || name.length > 64) throw new HttpError(400, 'Введите имя и пароль.')
  const key = skeleton(name)
  limit(`login:${ip}:${key}`, 8, 900_000, 'Слишком много попыток входа.')
  limit(`login-ip:${ip}`, 40, 900_000, 'Слишком много попыток входа с вашего адреса.')
  const u = S.findUserByKey(key)
  const okPass = await verifyPassword(password, u?.passHash ?? null)
  if (!u || !okPass) throw new HttpError(401, 'Неверное имя или пароль.')
  return u
}

export function sessionSvc(v: Viewer | null): { viewer: ViewerInfo | null; registrationOpen: boolean } {
  return { viewer: viewerInfo(v), registrationOpen: S.db().settings.registrationOpen }
}

// ───────────────────────── представления ─────────────────────────

function channelInfo(db: Db, ch: ChannelRec): ChannelInfo {
  let threadCount = 0
  let postCount = 0
  let last: string | null = null
  if (ch.kind === 'chat' && ch.streamThreadId) {
    const t = db.threads[ch.streamThreadId]
    postCount = db.threadPosts[ch.streamThreadId]?.length ?? 0
    last = postCount && t ? t.lastPostAt : null
  } else {
    for (const t of Object.values(db.threads)) {
      if (t.channelId !== ch.id || t.deleted || t.hidden) continue
      threadCount += 1
      postCount += t.replyCount + 1
      if (!last || t.lastPostAt > last) last = t.lastPostAt
    }
  }
  return {
    id: ch.id, slug: ch.slug, title: ch.title, description: ch.description, icon: ch.icon, kind: ch.kind,
    locked: ch.locked, threadCount, postCount, lastActivityAt: last, streamThreadId: ch.streamThreadId,
    industry: ch.industry ?? null,
  }
}

/** Каналы; industry задан — только общие и принадлежащие этому справочнику (переключатель справочников на сайте). */
export function listChannelsSvc(industry?: string | null): ChannelInfo[] {
  const db = S.db()
  return [...db.channels]
    .filter(c => !industry || !c.industry || c.industry === industry)
    .sort((a, b) => a.order - b.order)
    .map(c => channelInfo(db, c))
}

function threadInfo(db: Db, t: ThreadRec): ThreadInfo {
  const ch = db.channels.find(c => c.id === t.channelId)
  const fid = db.threadPosts[t.id]?.[0]
  const first = fid ? db.posts[fid] : undefined
  return {
    id: t.id, channelId: t.channelId, channelSlug: ch?.slug ?? t.channelId, channelTitle: ch?.title ?? '',
    title: t.title, authorId: t.authorId, authorName: t.authorName, authorRole: roleOf(db, t.authorId),
    createdAt: t.createdAt, lastPostAt: t.lastPostAt, lastPostBy: t.lastPostBy, replyCount: t.replyCount,
    pinned: t.pinned, locked: t.locked, deleted: t.deleted, modelSlug: t.modelSlug,
    excerpt: first && !first.deleted ? excerptOf(first.body) : '',
  }
}

function postInfo(db: Db, p: PostRec, t: ThreadRec, viewer: Viewer | null): PostInfo {
  const mod = !!viewer && MOD(viewer.role)
  const mine = !!viewer && viewer.id === p.authorId
  const opening = !t.hidden && db.threadPosts[t.id]?.[0] === p.id
  const inWindow = Date.now() - Date.parse(p.createdAt) < LIMITS.EDIT_WINDOW_MIN * 60_000
  return {
    id: p.id, threadId: p.threadId, authorId: p.authorId, authorName: p.authorName, authorRole: roleOf(db, p.authorId),
    body: p.deleted && !mod ? '' : p.body,
    createdAt: p.createdAt, editedAt: p.editedAt, deleted: p.deleted, deletedBy: p.deletedBy,
    likeCount: p.likes.length, likedByMe: !!viewer && p.likes.includes(viewer.id), isOpening: opening,
    canEdit: mine && !p.deleted && inWindow && !t.locked && !activeBan(viewer?.user),
    canDelete: !p.deleted && (mod || (mine && !(opening && t.replyCount > 0))),
  }
}

function threadPerms(v: Viewer | null, t: ThreadRec, ch: ChannelRec): ThreadPerms {
  const mod = !!v && MOD(v.role)
  let blocked: string | null = null
  if (!v) blocked = 'Войдите или зарегистрируйтесь, чтобы ответить.'
  else if (activeBan(v.user)) blocked = 'Ваша учётная запись ограничена.'
  else if (!mod && t.locked) blocked = 'Тема закрыта модератором.'
  else if (!mod && ch.locked) blocked = 'Канал закрыт для новых сообщений.'
  return { canModerate: mod, canReply: blocked === null, blockedReason: blocked }
}

export function listThreadsSvc(
  viewer: Viewer | null,
  q: { channel?: string | null; model?: string | null; q?: string | null; page?: number; limit?: number; recent?: boolean; industry?: string | null },
) {
  const db = S.db()
  const mod = !!viewer && MOD(viewer.role)
  let channel: ChannelRec | null = null
  if (q.channel && q.channel !== 'all') {
    channel = db.channels.find(c => c.slug === q.channel) ?? null
    if (!channel) throw new HttpError(404, 'Канал не найден.')
  }
  const needle = (q.q ?? '').trim().toLowerCase().slice(0, 80)
  // справочник: тема видна, если её канал общий или принадлежит выбранному справочнику
  const inIndustry = (t: ThreadRec): boolean => {
    if (!q.industry) return true
    const ch = db.channels.find(c => c.id === t.channelId)
    return !ch?.industry || ch.industry === q.industry
  }
  let list = Object.values(db.threads).filter(t =>
    !t.hidden && (mod || !t.deleted) && (!channel || t.channelId === channel.id) && (!q.model || t.modelSlug === q.model) && inIndustry(t))
  if (needle) {
    list = list.filter(t => {
      const fid = db.threadPosts[t.id]?.[0]
      const body = fid ? db.posts[fid]?.body ?? '' : ''
      return t.title.toLowerCase().includes(needle) || body.toLowerCase().includes(needle)
    })
  }
  list.sort((a, b) =>
    (q.recent ? 0 : Number(b.pinned) - Number(a.pinned)) ||
    (a.lastPostAt < b.lastPostAt ? 1 : a.lastPostAt > b.lastPostAt ? -1 : b.id - a.id))
  const size = q.recent ? Math.min(Math.max(q.limit ?? 8, 1), 20) : LIMITS.PAGE_SIZE_THREADS
  const total = list.length
  const pages = Math.max(1, Math.ceil(total / size))
  const page = Math.min(Math.max(q.page ?? 1, 1), pages)
  return {
    channel: channel ? channelInfo(db, channel) : null,
    threads: list.slice((page - 1) * size, page * size).map(t => threadInfo(db, t)),
    page, pages, total,
  }
}

export function getThreadSvc(
  viewer: Viewer | null,
  id: number,
  q: { page?: string | null; after?: number; tail?: number },
): ThreadView {
  const db = S.db()
  const t = db.threads[id]
  const mod = !!viewer && MOD(viewer.role)
  if (!t || (t.deleted && !mod)) throw new HttpError(404, 'Тема не найдена.')
  const ch = db.channels.find(c => c.id === t.channelId)
  if (!ch) throw new HttpError(404, 'Тема не найдена.')
  const ids = db.threadPosts[t.id] ?? []
  let slice: number[]
  let page = 1
  let pages = 1
  if (q.after !== undefined) {
    slice = ids.filter(i => i > (q.after as number)).slice(0, 100)
  } else if (q.tail) {
    slice = ids.slice(-Math.min(Math.max(q.tail, 1), 100))
  } else {
    const size = LIMITS.PAGE_SIZE_POSTS
    pages = Math.max(1, Math.ceil(ids.length / size))
    page = q.page === 'last' ? pages : Math.min(Math.max(parseInt(q.page ?? '1', 10) || 1, 1), pages)
    slice = ids.slice((page - 1) * size, page * size)
  }
  return {
    thread: threadInfo(db, t),
    channel: { id: ch.id, slug: ch.slug, title: ch.title, kind: ch.kind, locked: ch.locked },
    posts: slice.flatMap(pid => { const p = db.posts[pid]; return p ? [postInfo(db, p, t, viewer)] : [] }),
    page, pages, total: ids.length,
    perms: threadPerms(viewer, t, ch),
  }
}

// ───────────────────────── защита от спама ─────────────────────────

function screenContent(v: Viewer, text: string, opts: { dup: boolean } = { dup: true }): void {
  const links = countLinks(text)
  if (!MOD(v.role)) {
    if (isNewbie(v) && links > 0) throw new HttpError(400, 'Ссылки можно вставлять после трёх сообщений — это защита от спама.')
    if (links > 3) throw new HttpError(400, 'Слишком много ссылок (не более 3).')
  }
  if (hasFlood(text)) throw new HttpError(400, 'Сообщение похоже на флуд — сократите повторы символов.')
  const u = v.user
  if (opts.dup && u?.lastBodyHash && Date.now() - u.lastBodyAt < 10 * 60_000 && u.lastBodyHash === hashBody(text)) {
    throw new HttpError(409, 'Вы уже отправляли такое сообщение.')
  }
}

function threadLimits(v: Viewer): void {
  if (MOD(v.role)) return
  const nb = isNewbie(v)
  limit(`thr:${v.id}:cd`, 1, nb ? 120_000 : 30_000, 'Слишком часто создаёте темы.')
  limit(`thr:${v.id}:h`, nb ? 3 : 10, 3_600_000, 'Лимит новых тем за час исчерпан.')
  limit(`thr:${v.id}:d`, 20, 86_400_000, 'Лимит новых тем за сутки исчерпан.')
}

function postLimits(v: Viewer, chat: boolean): void {
  if (MOD(v.role)) return
  if (chat) {
    limit(`msg:${v.id}:cd`, 1, 3_000, 'Слишком часто.')
    limit(`msg:${v.id}:m`, 40, 600_000, 'Лимит сообщений в чате исчерпан.')
    return
  }
  limit(`pst:${v.id}:cd`, 1, isNewbie(v) ? 15_000 : 8_000, 'Слишком часто отвечаете.')
  limit(`pst:${v.id}:h`, 120, 3_600_000, 'Лимит ответов за час исчерпан.')
}

// ───────────────────────── темы и сообщения ─────────────────────────

function appendPost(db: Db, t: ThreadRec, v: Viewer, body: string, replyTo: number | null): PostRec {
  const id = ++db.seq.post
  const at = iso()
  const list = (db.threadPosts[t.id] ??= [])
  const first = list.length === 0
  const p: PostRec = {
    id, threadId: t.id, authorId: v.id, authorName: v.name, body, createdAt: at,
    editedAt: null, deleted: false, deletedBy: null, likes: [], replyTo,
  }
  db.posts[id] = p
  list.push(id)
  if (!first && !t.hidden) t.replyCount += 1
  t.lastPostAt = at
  t.lastPostBy = v.name
  const u = db.users[v.id]
  if (u) u.postCount += 1
  return p
}

function rememberBody(db: Db, v: Viewer, text: string): void {
  const u = db.users[v.id]
  if (u) { u.lastBodyHash = hashBody(text); u.lastBodyAt = Date.now() }
}

// Чат хранит только последние сообщения — иначе файл будет бесконечно расти.
function trimStream(db: Db, t: ThreadRec): void {
  const ids = db.threadPosts[t.id]
  if (!ids || ids.length <= 2000) return
  for (const id of ids.splice(0, ids.length - 1800)) delete db.posts[id]
}

// Мягкое удаление. Автор — текст стирается совсем; модератор — текст остаётся видимым только модераторам.
function removePost(db: Db, postId: number, byMod: boolean): void {
  const p = db.posts[postId]
  if (!p) return
  const t = db.threads[p.threadId]
  const opening = !!t && !t.hidden && db.threadPosts[t.id]?.[0] === p.id
  if (opening) t.deleted = true
  else if (!p.deleted && t && !t.hidden) t.replyCount = Math.max(0, t.replyCount - 1)
  p.deleted = true
  p.deletedBy = byMod ? 'moderator' : 'author'
  if (!byMod) p.body = ''
}

export function createThreadSvc(viewer: Viewer | null, input: Record<string, unknown>): ThreadInfo {
  const v = assertCanWrite(viewer)
  const channel = S.db().channels.find(c => c.slug === String(input.channel ?? ''))
  if (!channel) throw new HttpError(404, 'Канал не найден.')
  if (channel.kind !== 'forum') throw new HttpError(400, 'В чате нет тем — просто напишите сообщение.')
  if (channel.locked && !MOD(v.role)) throw new HttpError(403, 'Канал закрыт для новых тем.')
  const title = cleanLine(input.title, LIMITS.TITLE_MIN, LIMITS.TITLE_MAX, 'Заголовок')
  const body = cleanBody(input.body, LIMITS.OPENING_MIN, LIMITS.POST_MAX, 'Текст темы')
  const modelSlug = typeof input.modelSlug === 'string' && /^[a-z0-9][a-z0-9-]{1,80}$/.test(input.modelSlug) ? input.modelSlug : null
  const text = `${title}\n${body}`
  screenContent(v, text)
  threadLimits(v)
  return S.mutate(db => {
    const id = ++db.seq.thread
    const now = iso()
    const t: ThreadRec = {
      id, channelId: channel.id, title, authorId: v.id, authorName: v.name, createdAt: now, lastPostAt: now,
      lastPostBy: v.name, replyCount: 0, pinned: false, locked: false, deleted: false, hidden: false, modelSlug,
    }
    db.threads[id] = t
    db.threadPosts[id] = []
    appendPost(db, t, v, body, null)
    rememberBody(db, v, text)
    return threadInfo(db, t)
  })
}

export function createPostSvc(viewer: Viewer | null, threadId: number, input: Record<string, unknown>): PostInfo {
  const v = assertCanWrite(viewer)
  const db0 = S.db()
  const t0 = db0.threads[threadId]
  if (!t0 || (t0.deleted && !MOD(v.role))) throw new HttpError(404, 'Тема не найдена.')
  const ch = db0.channels.find(c => c.id === t0.channelId)
  if (!ch) throw new HttpError(404, 'Тема не найдена.')
  if (!MOD(v.role)) {
    if (t0.locked) throw new HttpError(403, 'Тема закрыта модератором.')
    if (ch.locked) throw new HttpError(403, 'Канал закрыт для новых сообщений.')
  }
  const chat = ch.kind === 'chat'
  const body = cleanBody(input.body, 1, chat ? LIMITS.CHAT_MAX : LIMITS.POST_MAX, 'Сообщение')
  screenContent(v, body)
  postLimits(v, chat)
  const rt = typeof input.replyTo === 'number' ? input.replyTo : null
  const replyTo = rt !== null && db0.posts[rt]?.threadId === t0.id ? rt : null
  return S.mutate(db => {
    const t = need(db.threads[threadId])
    const p = appendPost(db, t, v, body, replyTo)
    rememberBody(db, v, body)
    if (chat) trimStream(db, t)
    return postInfo(db, p, t, v)
  })
}

export function editPostSvc(viewer: Viewer | null, postId: number, input: Record<string, unknown>): PostInfo {
  const v = assertCanWrite(viewer)
  const db0 = S.db()
  const p0 = db0.posts[postId]
  const t0 = p0 ? db0.threads[p0.threadId] : undefined
  if (!p0 || !t0) throw new HttpError(404, 'Сообщение не найдено.')
  const info = postInfo(db0, p0, t0, v)
  if (!info.canEdit) throw new HttpError(403, `Редактировать можно только своё сообщение в течение ${LIMITS.EDIT_WINDOW_MIN} минут.`)
  const chat = db0.channels.find(c => c.id === t0.channelId)?.kind === 'chat'
  const body = cleanBody(input.body, info.isOpening ? LIMITS.OPENING_MIN : 1, chat ? LIMITS.CHAT_MAX : LIMITS.POST_MAX, 'Текст')
  screenContent(v, body, { dup: false })
  return S.mutate(db => {
    const p = need(db.posts[postId])
    p.body = body
    p.editedAt = iso()
    return postInfo(db, p, need(db.threads[p.threadId]), v)
  })
}

export function deletePostSvc(viewer: Viewer | null, postId: number): { ok: true } {
  const v = requireLogin(viewer)
  const db0 = S.db()
  const p0 = db0.posts[postId]
  const t0 = p0 ? db0.threads[p0.threadId] : undefined
  if (!p0 || !t0) throw new HttpError(404, 'Сообщение не найдено.')
  if (!postInfo(db0, p0, t0, v).canDelete) throw new HttpError(403, 'Это сообщение удалить нельзя.')
  const byMod = MOD(v.role) && v.id !== p0.authorId
  S.mutate(db => removePost(db, postId, byMod))
  return { ok: true }
}

export function deleteThreadSvc(viewer: Viewer | null, id: number): { ok: true } {
  const v = requireLogin(viewer)
  const t0 = S.db().threads[id]
  if (!t0 || t0.hidden || t0.deleted) throw new HttpError(404, 'Тема не найдена.')
  const mod = MOD(v.role)
  if (!(mod || (v.id === t0.authorId && t0.replyCount === 0))) throw new HttpError(403, 'Эту тему удалить нельзя.')
  S.mutate(db => {
    const fid = db.threadPosts[id]?.[0]
    if (fid) removePost(db, fid, mod && v.id !== t0.authorId)
    need(db.threads[id]).deleted = true
  })
  return { ok: true }
}

export function moderateThreadSvc(viewer: Viewer | null, id: number, input: Record<string, unknown>): ThreadInfo {
  assertMod(viewer)
  const db0 = S.db()
  const t0 = db0.threads[id]
  if (!t0 || t0.hidden) throw new HttpError(404, 'Тема не найдена.')
  const patch: Partial<Pick<ThreadRec, 'pinned' | 'locked' | 'deleted' | 'title' | 'channelId'>> = {}
  if (typeof input.pinned === 'boolean') patch.pinned = input.pinned
  if (typeof input.locked === 'boolean') patch.locked = input.locked
  if (typeof input.deleted === 'boolean') patch.deleted = input.deleted
  if (input.title !== undefined) patch.title = cleanLine(input.title, LIMITS.TITLE_MIN, LIMITS.TITLE_MAX, 'Заголовок')
  if (input.channel !== undefined) {
    const ch = db0.channels.find(c => c.slug === input.channel && c.kind === 'forum')
    if (!ch) throw new HttpError(404, 'Канал не найден.')
    patch.channelId = ch.id
  }
  if (Object.keys(patch).length === 0) throw new HttpError(400, 'Нечего менять.')
  return S.mutate(db => {
    const t = need(db.threads[id])
    Object.assign(t, patch)
    return threadInfo(db, t)
  })
}

export function likeSvc(viewer: Viewer | null, postId: number): { liked: boolean; likeCount: number } {
  const v = assertCanWrite(viewer)
  const p0 = S.db().posts[postId]
  if (!p0 || p0.deleted) throw new HttpError(404, 'Сообщение не найдено.')
  if (p0.authorId === v.id) throw new HttpError(400, 'Свои сообщения отмечать нельзя.')
  limit(`like:${v.id}`, 60, 60_000, 'Слишком часто.')
  return S.mutate(db => {
    const p = need(db.posts[postId])
    const i = p.likes.indexOf(v.id)
    if (i >= 0) p.likes.splice(i, 1)
    else p.likes.push(v.id)
    return { liked: i < 0, likeCount: p.likes.length }
  })
}

export function reportSvc(viewer: Viewer | null, input: Record<string, unknown>): { ok: true } {
  const v = assertCanWrite(viewer)
  const reason = cleanLine(input.reason, LIMITS.REASON_MIN, LIMITS.REASON_MAX, 'Причина')
  const db0 = S.db()
  let type: 'post' | 'thread'
  let targetId: number
  let threadId: number
  if (typeof input.postId === 'number') {
    const p = db0.posts[input.postId]
    if (!p || p.deleted) throw new HttpError(404, 'Сообщение не найдено.')
    type = 'post'; targetId = p.id; threadId = p.threadId
  } else if (typeof input.threadId === 'number') {
    const t = db0.threads[input.threadId]
    if (!t || t.deleted || t.hidden) throw new HttpError(404, 'Тема не найдена.')
    type = 'thread'; targetId = t.id; threadId = t.id
  } else {
    throw new HttpError(400, 'Не указано, на что жалоба.')
  }
  if (db0.reports.some(r => !r.resolved && r.reporterId === v.id && r.targetType === type && r.targetId === targetId)) {
    throw new HttpError(409, 'Вы уже отправили жалобу на это.')
  }
  limit(`rep:${v.id}`, 10, 3_600_000, 'Слишком много жалоб.')
  S.mutate(db => {
    db.reports.push({
      id: ++db.seq.report, targetType: type, targetId, threadId, reporterId: v.id, reporterName: v.name,
      reason, createdAt: iso(), resolved: null,
    })
  })
  return { ok: true }
}

// ───────────────────────── модерация и администрирование ─────────────────────────

const ICONS = new Set([
  'MessagesSquare', 'Sparkles', 'GitBranch', 'Clock', 'Zap', 'Globe', 'Wrench', 'Lightbulb', 'Radio', 'MessageCircle',
  'Cpu', 'Smartphone', 'Laptop', 'CircuitBoard', 'Rocket', 'Bot', 'Plane', 'BatteryCharging', 'Car', 'Dog', 'Cat', 'PawPrint',
])
const RESERVED_SLUGS = new Set(['all', 't', 'moderation', 'rules', 'new', 'u', 'api', 'admin', 'community'])

export function adminOverviewSvc(viewer: Viewer | null): AdminOverview {
  assertMod(viewer)
  const db = S.db()
  const open = db.reports.filter(r => !r.resolved)
  const reports = open.slice().reverse().map(r => {
    const th = db.threads[r.threadId]
    const fid = db.threadPosts[r.threadId]?.[0]
    const p = r.targetType === 'post' ? db.posts[r.targetId] : fid ? db.posts[fid] : undefined
    return {
      id: r.id, targetType: r.targetType, targetId: r.targetId, threadId: r.threadId,
      threadTitle: th?.title ?? '(тема удалена)', reporterName: r.reporterName, reason: r.reason,
      createdAt: r.createdAt, excerpt: p ? excerptOf(p.body, 240) : '', targetAuthor: p?.authorName ?? '',
    }
  })
  const users = Object.values(db.users)
  return {
    settings: { registrationOpen: db.settings.registrationOpen },
    stats: {
      users: users.length,
      threads: Object.values(db.threads).filter(t => !t.hidden && !t.deleted).length,
      posts: Object.keys(db.posts).length,
      openReports: open.length,
    },
    moderators: users.filter(u => u.role !== 'user').map(u => u.name),
    banned: users.filter(u => activeBan(u)).map(u => ({ name: u.name, reason: u.banned?.reason ?? '', until: u.banned?.until ?? null })),
    reports,
    channels: listChannelsSvc(),
    subscribers: subscribersSvc(),
  }
}

function findTarget(name: unknown): UserRec {
  const u = S.findUserByKey(skeleton(String(name ?? '').normalize('NFKC').trim()))
  if (!u) throw new HttpError(404, 'Пользователь не найден.')
  return u
}

export function adminActionSvc(viewer: Viewer | null, input: Record<string, unknown>): { ok: true } {
  const v = assertMod(viewer)
  switch (String(input.action ?? '')) {
    case 'ban': {
      const target = findTarget(input.name)
      if (target.role !== 'user' && v.role !== 'admin') throw new HttpError(403, 'Модератора может ограничить только администратор.')
      const days = typeof input.days === 'number' && input.days > 0 ? Math.min(Math.floor(input.days), 365) : null
      const reason = cleanLine(input.reason ?? 'нарушение правил', 0, 200, 'Причина') || 'нарушение правил'
      S.mutate(db => {
        need(db.users[target.id]).banned = {
          reason, until: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null, at: iso(), by: v.name,
        }
      })
      return { ok: true }
    }
    case 'unban': {
      const target = findTarget(input.name)
      S.mutate(db => { need(db.users[target.id]).banned = null })
      return { ok: true }
    }
    case 'setRole': {
      assertAdmin(v)
      const target = findTarget(input.name)
      const role: Role = input.role === 'moderator' ? 'moderator' : 'user'
      S.mutate(db => { need(db.users[target.id]).role = role })
      return { ok: true }
    }
    case 'setRegistration': {
      assertAdmin(v)
      if (typeof input.open !== 'boolean') throw new HttpError(400, 'Не указано значение.')
      const open = input.open
      S.mutate(db => { db.settings.registrationOpen = open })
      return { ok: true }
    }
    case 'setChannelLocked': {
      assertAdmin(v)
      const slug = String(input.slug ?? '')
      const locked = input.locked === true
      if (!S.db().channels.some(c => c.slug === slug)) throw new HttpError(404, 'Канал не найден.')
      S.mutate(db => { const ch = db.channels.find(c => c.slug === slug); if (ch) ch.locked = locked })
      return { ok: true }
    }
    case 'createChannel': {
      assertAdmin(v)
      const slug = String(input.slug ?? '').trim().toLowerCase()
      if (!/^[a-z0-9][a-z0-9-]{1,23}$/.test(slug) || RESERVED_SLUGS.has(slug)) {
        throw new HttpError(400, 'Адрес канала: 2–24 символа, латиница, цифры и «-».')
      }
      const title = cleanLine(input.title, 3, 60, 'Название')
      const description = cleanLine(input.description ?? '', 0, 200, 'Описание')
      const kind = input.kind === 'chat' ? 'chat' : 'forum'
      const icon = ICONS.has(String(input.icon)) ? String(input.icon) : kind === 'chat' ? 'Radio' : 'MessagesSquare'
      const industry = typeof input.industry === 'string' ? input.industry : ''
      if (industry && !getIndustry(industry)) throw new HttpError(400, 'Неизвестный справочник.')
      if (S.db().channels.some(c => c.slug === slug)) throw new HttpError(409, 'Канал с таким адресом уже есть.')
      S.mutate(db => {
        const ch: ChannelRec = {
          id: slug, slug, title, description, icon, kind, locked: false, order: db.channels.length,
          streamThreadId: null, createdAt: iso(), ...(industry ? { industry } : {}),
        }
        if (kind === 'chat') ch.streamThreadId = S.makeStream(db, ch)
        db.channels.push(ch)
      })
      return { ok: true }
    }
    // Подписки: выдача и отзыв доступа к справочнику ('*' — ко всем). Пока платёжного провайдера нет — это единственный
    // способ дать платный доступ, кроме самообслуживаемого пробного периода.
    case 'grantAccess': {
      assertAdmin(v)
      const target = findTarget(input.name)
      let days: number | null = null
      if (input.days !== undefined && input.days !== null) {
        if (typeof input.days !== 'number' || !(input.days > 0) || input.days > 3650) {
          throw new HttpError(400, 'Срок: число дней больше 0 и не более 3650 (не указывайте — бессрочно).')
        }
        days = input.days
      }
      grantAccess(target.id, String(input.industry ?? ''), days)
      return { ok: true }
    }
    case 'revokeAccess': {
      assertAdmin(v)
      const target = findTarget(input.name)
      revokeAccess(target.id, String(input.industry ?? ''))
      return { ok: true }
    }
    case 'resolveReport': {
      const id = Number(input.id)
      const resolution: 'dismissed' | 'removed' = input.resolution === 'removed' ? 'removed' : 'dismissed'
      if (!S.db().reports.some(r => r.id === id && !r.resolved)) throw new HttpError(404, 'Жалоба не найдена.')
      S.mutate(db => {
        const rep = db.reports.find(r => r.id === id)
        if (!rep) return
        if (resolution === 'removed') {
          if (rep.targetType === 'post') removePost(db, rep.targetId, true)
          else {
            const th = db.threads[rep.targetId]
            if (th) th.deleted = true
          }
        }
        rep.resolved = { by: v.name, at: iso(), resolution }
        const done = db.reports.filter(r => r.resolved)
        if (done.length > 500) {
          const drop = new Set(done.slice(0, done.length - 500).map(r => r.id))
          db.reports = db.reports.filter(r => !drop.has(r.id))
        }
      })
      return { ok: true }
    }
    default:
      throw new HttpError(400, 'Неизвестное действие.')
  }
}
