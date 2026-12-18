// Общие типы и лимиты раздела «Сообщество» (форумы и каналы обсуждений).
// Используются и сервером (API, хранилище), и клиентом (страницы /community).

import type { AccessGrant } from '@/lib/industries/access'

export type Role = 'user' | 'moderator' | 'admin'
export type ChannelKind = 'forum' | 'chat'

export const LIMITS = {
  NAME_MIN: 3,
  NAME_MAX: 20,
  PASS_MIN: 8,
  PASS_MAX: 128,
  TITLE_MIN: 5,
  TITLE_MAX: 120,
  OPENING_MIN: 10,
  POST_MAX: 8000,
  CHAT_MAX: 500,
  REASON_MIN: 3,
  REASON_MAX: 300,
  EDIT_WINDOW_MIN: 60,
  PAGE_SIZE_THREADS: 20,
  PAGE_SIZE_POSTS: 25,
} as const

export interface ViewerInfo {
  id: string
  name: string
  role: Role
  postCount: number
  /** Новичок (меньше 3 сообщений): ссылки запрещены, лимиты строже. */
  isNewbie: boolean
  banned: { reason: string; until: string | null } | null
}

export interface ChannelInfo {
  id: string
  slug: string
  title: string
  description: string
  icon: string
  kind: ChannelKind
  locked: boolean
  threadCount: number
  postCount: number
  lastActivityAt: string | null
  /** Для чата: id скрытой темы-потока, в которой лежат сообщения. */
  streamThreadId: number | null
  /** Справочник канала (id из реестра справочников); null — общий канал, виден при любом выбранном справочнике. */
  industry: string | null
}

export interface ThreadInfo {
  id: number
  channelId: string
  channelSlug: string
  channelTitle: string
  title: string
  authorId: string
  authorName: string
  authorRole: Role
  createdAt: string
  lastPostAt: string
  lastPostBy: string
  replyCount: number
  pinned: boolean
  locked: boolean
  deleted: boolean
  modelSlug: string | null
  excerpt: string
}

export interface PostInfo {
  id: number
  threadId: number
  authorId: string
  authorName: string
  authorRole: Role
  body: string
  createdAt: string
  editedAt: string | null
  deleted: boolean
  deletedBy: 'author' | 'moderator' | null
  likeCount: number
  likedByMe: boolean
  isOpening: boolean
  canEdit: boolean
  canDelete: boolean
}

export interface ThreadPerms {
  canModerate: boolean
  canReply: boolean
  blockedReason: string | null
}

export interface ThreadView {
  thread: ThreadInfo
  channel: { id: string; slug: string; title: string; kind: ChannelKind; locked: boolean }
  posts: PostInfo[]
  page: number
  pages: number
  total: number
  perms: ThreadPerms
}

export interface ReportInfo {
  id: number
  targetType: 'post' | 'thread'
  targetId: number
  threadId: number
  threadTitle: string
  reporterName: string
  reason: string
  createdAt: string
  excerpt: string
  targetAuthor: string
}

export interface AdminOverview {
  settings: { registrationOpen: boolean }
  stats: { users: number; threads: number; posts: number; openReports: number }
  moderators: string[]
  banned: { name: string; reason: string; until: string | null }[]
  reports: ReportInfo[]
  channels: ChannelInfo[]
  /** Участники с действующим доступом к платным справочникам. */
  subscribers: { name: string; grants: AccessGrant[] }[]
}
