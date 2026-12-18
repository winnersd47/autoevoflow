'use client'

import React from 'react'
import {
  MessagesSquare, Sparkles, GitBranch, Clock, Zap, Globe, Wrench, Lightbulb, Radio, MessageCircle,
  Cpu, Smartphone, Laptop, CircuitBoard, Rocket, Bot, Plane, BatteryCharging, Car, Dog, Cat, PawPrint,
  ChevronLeft, ChevronRight, AlertCircle, CheckCircle2, Info, Loader2, type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/lib/community/types'

export const CHANNEL_ICONS: Record<string, LucideIcon> = {
  MessagesSquare, Sparkles, GitBranch, Clock, Zap, Globe, Wrench, Lightbulb, Radio, MessageCircle,
  Cpu, Smartphone, Laptop, CircuitBoard, Rocket, Bot, Plane, BatteryCharging, Car, Dog, Cat, PawPrint,
}

const PALETTE = ['#F97316', '#22C55E', '#38BDF8', '#A78BFA', '#F472B6', '#FBBF24', '#2DD4BF', '#FB7185']

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  let h = 0
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0
  const color = PALETTE[h % PALETTE.length]
  return (
    <div
      className="rounded-xl flex items-center justify-center font-bold shrink-0 select-none"
      style={{ width: size, height: size, fontSize: size * 0.42, color, background: `${color}22`, border: `1px solid ${color}44` }}
      aria-hidden
    >
      {(Array.from(name)[0] ?? '?').toUpperCase()}
    </div>
  )
}

export function RoleBadge({ role }: { role: Role }) {
  if (role === 'admin') return <span className="badge-primary">Автор проекта</span>
  if (role === 'moderator') return <span className="badge-gold">Модератор</span>
  return null
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—'
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (s < 45) return 'только что'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} мин. назад`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} ч. назад`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} дн. назад`
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Склонение: plural(5, ['ответ', 'ответа', 'ответов']) → «ответов». */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 className={`w-4 h-4 animate-spin ${className}`} aria-label="Загрузка" />
}

const NOTICE_STYLES = {
  error: { cls: 'bg-red-500/10 border-red-500/20 text-red-400', Icon: AlertCircle },
  warn: { cls: 'bg-warning/10 border-warning/25 text-warning', Icon: AlertCircle },
  info: { cls: 'bg-primary/10 border-primary/25 text-primary', Icon: Info },
  success: { cls: 'bg-success/10 border-success/25 text-success', Icon: CheckCircle2 },
} as const

export function Notice({ kind = 'info', children, className = '' }: {
  kind?: keyof typeof NOTICE_STYLES
  children: React.ReactNode
  className?: string
}) {
  const { cls, Icon } = NOTICE_STYLES[kind]
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 p-3 rounded-xl border text-sm ${cls} ${className}`}>
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null
  const set = Array.from(new Set([1, page - 1, page, page + 1, pages].filter(n => n >= 1 && n <= pages))).sort((a, b) => a - b)
  const items: (number | string)[] = []
  set.forEach((n, i) => {
    if (i > 0 && n - (set[i - 1] ?? 0) > 1) items.push(`gap-${n}`)
    items.push(n)
  })
  const btn = 'min-w-9 h-9 px-2 rounded-lg text-sm border border-border flex items-center justify-center transition-colors'
  return (
    <nav className="flex items-center justify-center gap-1.5 mt-6" aria-label="Страницы">
      <button className={`${btn} text-text-secondary hover:bg-white/5 disabled:opacity-40`} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Назад">
        <ChevronLeft className="w-4 h-4" />
      </button>
      {items.map(it =>
        typeof it === 'string'
          ? <span key={it} className="text-text-muted px-1">…</span>
          : (
            <button
              key={it}
              onClick={() => onPage(it)}
              aria-current={it === page ? 'page' : undefined}
              className={`${btn} ${it === page ? 'bg-primary/15 border-primary/40 text-primary font-semibold' : 'text-text-secondary hover:bg-white/5'}`}
            >
              {it}
            </button>
          ),
      )}
      <button className={`${btn} text-text-secondary hover:bg-white/5 disabled:opacity-40`} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Вперёд">
        <ChevronRight className="w-4 h-4" />
      </button>
    </nav>
  )
}
