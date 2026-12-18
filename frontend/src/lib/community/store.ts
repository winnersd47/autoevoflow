// Хранилище раздела «Сообщество»: один JSON-файл с атомарной записью (временный файл + rename).
//
// ⚠️ Требования к хостингу: ПОСТОЯННЫЙ ДИСК и ОДИН процесс сервера (VPS / обычный `next start`).
// На serverless (Vercel) диск только для чтения / временный — запись упадёт со StorageError → API ответит 503,
// данные молча теряться не будут. Для serverless нужна внешняя БД: достаточно заменить функции db()/mutate()
// (весь остальной код работает только через них).
//
// Файл: <COMMUNITY_DATA_DIR или frontend/.data>/community.json (+ .bak — копия не чаще раза в 5 минут).
// В git не коммитится (frontend/.gitignore). Содержит хэши паролей — права доступа к файлу ограничьте.

import fs from 'fs'
import path from 'path'
import { StorageError } from './http'
import type { Role, ChannelKind } from './types'
import type { AccessGrant } from '@/lib/industries/access'

export interface UserRec {
  id: string
  name: string
  /** «Скелет» имени для проверки уникальности (см. text.skeleton). */
  key: string
  passHash: string
  role: Role
  createdAt: string
  /** Версия сессии: смена пароля/сброс увеличивает её и отзывает выданные токены. */
  sv: number
  postCount: number
  acceptedRulesAt: string
  banned: { reason: string; until: string | null; at: string; by: string } | null
  lastBodyHash: string | null
  lastBodyAt: number
  /** Подписка: гранты на доступ к справочникам (lib/industries/access.ts). У записей, созданных до подписок, поля нет. */
  access?: AccessGrant[]
}

export interface ChannelRec {
  id: string
  slug: string
  title: string
  description: string
  icon: string
  kind: ChannelKind
  locked: boolean
  order: number
  streamThreadId: number | null
  createdAt: string
  /** Справочник канала (id из lib/industries/registry.ts). Нет поля — канал общий для всех справочников. */
  industry?: string
}

export interface ThreadRec {
  id: number
  channelId: string
  title: string
  /** 'owner' — владелец сайта (без записи в users). */
  authorId: string
  authorName: string
  createdAt: string
  lastPostAt: string
  lastPostBy: string
  replyCount: number
  pinned: boolean
  locked: boolean
  deleted: boolean
  /** Скрытая тема-поток чата: в списках тем не показывается. */
  hidden: boolean
  modelSlug: string | null
}

export interface PostRec {
  id: number
  threadId: number
  authorId: string
  authorName: string
  body: string
  createdAt: string
  editedAt: string | null
  deleted: boolean
  deletedBy: 'author' | 'moderator' | null
  likes: string[]
  replyTo: number | null
}

export interface ReportRec {
  id: number
  targetType: 'post' | 'thread'
  targetId: number
  threadId: number
  reporterId: string
  reporterName: string
  reason: string
  createdAt: string
  resolved: { by: string; at: string; resolution: 'dismissed' | 'removed' } | null
}

export interface Db {
  version: 1
  seq: { user: number; thread: number; post: number; report: number }
  settings: { registrationOpen: boolean }
  users: Record<string, UserRec>
  channels: ChannelRec[]
  threads: Record<string, ThreadRec>
  posts: Record<string, PostRec>
  /** id темы → упорядоченный список id её сообщений (первое — открывающее). */
  threadPosts: Record<string, number[]>
  reports: ReportRec[]
}

const DATA_DIR = process.env.COMMUNITY_DATA_DIR || path.join(process.cwd(), '.data')
const FILE = path.join(DATA_DIR, 'community.json')

// industry не задан — канал общий для всех справочников и виден при любом выбранном переключателе.
const SEED_CHANNELS: { slug: string; title: string; icon: string; kind: ChannelKind; description: string; industry?: string }[] = [
  { slug: 'general', title: 'Общие разговоры', icon: 'MessagesSquare', kind: 'forum',
    description: 'Всё, что не вошло в другие темы: истории, находки, вопросы к сообществу.' },
  { slug: 'new-cars', title: 'Новинки и премьеры', icon: 'Sparkles', kind: 'forum', industry: 'auto',
    description: 'Свежие модели, анонсы и премьеры. Делитесь ссылками на первоисточники.' },
  { slug: 'evolution', title: 'Эволюция моделей', icon: 'GitBranch', kind: 'forum', industry: 'auto',
    description: 'Поколения, рестайлинги, платформы и родство моделей — обсуждаем граф эволюции.' },
  { slug: 'classics', title: 'Классика и ретро', icon: 'Clock', kind: 'forum', industry: 'auto',
    description: 'Автомобили прошлых десятилетий, реставрация, редкие и забытые модели.' },
  { slug: 'ev', title: 'Электромобили и технологии', icon: 'Zap', kind: 'forum', industry: 'auto',
    description: 'Электро- и гибридные модели, батареи, зарядка, новые технологии.' },
  { slug: 'market', title: 'Рынок России и Китая', icon: 'Globe', kind: 'forum', industry: 'auto',
    description: 'Что продаётся, какие бренды приходят и уходят, налоги и ввоз.' },
  { slug: 'tech', title: 'Техника и эксплуатация', icon: 'Wrench', kind: 'forum', industry: 'auto',
    description: 'Двигатели, трансмиссии, обслуживание и ремонт — вопросы и опыт владельцев.' },
  { slug: 'site', title: 'Идеи и ошибки сайта', icon: 'Lightbulb', kind: 'forum',
    description: 'Нашли неточность в графе или хотите новую функцию? Пишите сюда.' },
  { slug: 'chat', title: 'Живой чат', icon: 'Radio', kind: 'chat',
    description: 'Быстрый разговор в реальном времени. Хранятся только последние сообщения.' },
  // Каналы справочников: видны только когда в переключателе выбран этот справочник (industry — id из lib/industries/registry.ts).
  { slug: 'el-evolution', title: 'Родословная электроники', icon: 'GitBranch', kind: 'forum', industry: 'electronics',
    description: 'Поколения iPhone, Galaxy, Pixel, MacBook, GeForce и Radeon — что от чего произошло.' },
  { slug: 'el-gpu', title: 'Видеокарты', icon: 'Cpu', kind: 'forum', industry: 'electronics',
    description: 'GeForce, Radeon, Arc: архитектуры, поколения, выбор и сравнение.' },
  { slug: 'el-phones', title: 'Смартфоны', icon: 'Smartphone', kind: 'forum', industry: 'electronics',
    description: 'iPhone, Galaxy, Pixel и другие: поколения, обновления, чипы.' },
  { slug: 'el-laptops', title: 'Ноутбуки', icon: 'Laptop', kind: 'forum', industry: 'electronics',
    description: 'MacBook и другие линейки: переход на новые платформы, обзоры, вопросы.' },
  { slug: 'pets-evolution', title: 'Родословная пород', icon: 'GitBranch', kind: 'forum', industry: 'pets',
    description: 'Какая порода от какой произошла: скрещивания, предки и спорные места в родословной. Вопросы о здоровье и лечении — к ветеринару.' },
  { slug: 'pets-dogs', title: 'Собаки', icon: 'Dog', kind: 'forum', industry: 'pets',
    description: 'Бульдоги, ретриверы, овчарки и другие породы: история, происхождение, признание реестрами.' },
  { slug: 'pets-cats', title: 'Кошки', icon: 'Cat', kind: 'forum', industry: 'pets',
    description: 'Сиамские, персидские, безволосые и другие породы: история и происхождение.' },
]

export function makeStream(db: Db, ch: ChannelRec): number {
  const id = ++db.seq.thread
  const now = new Date().toISOString()
  db.threads[id] = {
    id, channelId: ch.id, title: ch.title, authorId: 'owner', authorName: 'AutoEvoFlow',
    createdAt: now, lastPostAt: now, lastPostBy: '', replyCount: 0,
    pinned: false, locked: false, deleted: false, hidden: true, modelSlug: null,
  }
  db.threadPosts[id] = []
  return id
}

// Идемпотентно: добавляет недостающие стартовые каналы и проставляет справочник тем, у кого его ещё нет.
// Вызывается и при создании базы, и при загрузке существующей (так новые каналы появляются у уже работающего форума).
// Возвращает true, если что-то изменилось (тогда файл нужно записать).
export function ensureSeedChannels(db: Db): boolean {
  let changed = false
  const now = new Date().toISOString()
  for (const c of SEED_CHANNELS) {
    const existing = db.channels.find(x => x.slug === c.slug)
    if (existing) {
      if (existing.industry === undefined && c.industry) { existing.industry = c.industry; changed = true }
      continue
    }
    const ch: ChannelRec = {
      id: c.slug, slug: c.slug, title: c.title, description: c.description, icon: c.icon, kind: c.kind,
      locked: false, order: db.channels.length, streamThreadId: null, createdAt: now,
      ...(c.industry ? { industry: c.industry } : {}),
    }
    if (c.kind === 'chat') ch.streamThreadId = makeStream(db, ch)
    db.channels.push(ch)
    changed = true
  }
  return changed
}

function seed(): Db {
  const db: Db = {
    version: 1,
    seq: { user: 0, thread: 0, post: 0, report: 0 },
    settings: { registrationOpen: true },
    users: {}, channels: [], threads: {}, posts: {}, threadPosts: {}, reports: [],
  }
  ensureSeedChannels(db)
  return db
}

interface State {
  db: Db
  byKey: Map<string, string>
  lastBackup: number
}
const G = globalThis as unknown as { __communityState?: State }

function readDbFile(file: string): Db | null {
  try {
    if (!fs.existsSync(file)) return null
    const db = JSON.parse(fs.readFileSync(file, 'utf8')) as Db
    return db && db.version === 1 ? db : null
  } catch {
    return null
  }
}

function writeDb(st: State): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const data = JSON.stringify(st.db)
    const tmp = `${FILE}.tmp`
    fs.writeFileSync(tmp, data)
    if (fs.existsSync(FILE) && Date.now() - st.lastBackup > 5 * 60_000) {
      fs.copyFileSync(FILE, `${FILE}.bak`)
      st.lastBackup = Date.now()
    }
    try {
      fs.renameSync(tmp, FILE)
    } catch {
      // Windows/антивирус иногда держат файл: пишем напрямую
      fs.writeFileSync(FILE, data)
      try { fs.unlinkSync(tmp) } catch { /* временный файл не критичен */ }
    }
  } catch (e) {
    throw new StorageError(e instanceof Error ? e.message : String(e))
  }
}

function buildState(): State {
  let db = readDbFile(FILE)
  let fresh = false
  if (!db) {
    if (fs.existsSync(FILE)) {
      // Файл есть, но не читается — не затираем, откладываем в сторону и пробуем резервную копию.
      try { fs.renameSync(FILE, `${FILE}.corrupt-${Date.now()}`) } catch { /* не критично */ }
    }
    db = readDbFile(`${FILE}.bak`)
    if (!db) { db = seed(); fresh = true }
  }
  db.settings = { registrationOpen: db.settings?.registrationOpen ?? true }
  const st: State = { db, byKey: new Map(), lastBackup: 0 }
  for (const u of Object.values(db.users)) st.byKey.set(u.key, u.id)
  const migrated = ensureSeedChannels(db)
  if (fresh || migrated || !fs.existsSync(FILE)) writeDb(st)
  return st
}

function state(): State {
  if (!G.__communityState) G.__communityState = buildState()
  return G.__communityState
}

/** Текущее состояние (только чтение; любые изменения — через mutate). */
export function db(): Db {
  return state().db
}

/**
 * Изменение базы: fn выполняется синхронно, затем состояние атомарно записывается на диск.
 * Любая ошибка (в том числе из fn) сбрасывает кэш в памяти — следующий запрос перечитает диск,
 * поэтому память и файл не расходятся.
 */
export function mutate<T>(fn: (db: Db) => T): T {
  const st = state()
  try {
    const out = fn(st.db)
    writeDb(st)
    return out
  } catch (e) {
    G.__communityState = undefined
    throw e
  }
}

export function findUserByKey(key: string): UserRec | null {
  const st = state()
  const id = st.byKey.get(key)
  return id ? st.db.users[id] ?? null : null
}

export function indexUser(u: UserRec): void {
  state().byKey.set(u.key, u.id)
}
