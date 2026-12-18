'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, ShieldCheck, BookOpen } from 'lucide-react'
import type { ChannelInfo, ThreadInfo } from '@/lib/community/types'
import { cj, errText, useViewer } from '@/components/community/api'
import { AuthCard } from '@/components/community/AuthCard'
import { Avatar, CHANNEL_ICONS, Notice, Spinner, plural, timeAgo } from '@/components/community/ui'
import { useIndustry } from '@/components/industry/IndustryContext'

export default function CommunityHome() {
  const { viewer, registrationOpen, refresh } = useViewer()
  const [channels, setChannels] = useState<ChannelInfo[] | null>(null)
  const [recent, setRecent] = useState<ThreadInfo[]>([])
  const [error, setError] = useState('')
  const { active } = useIndustry()

  // Каналы и свежие темы — общие плюс принадлежащие выбранному справочнику (переключатель в шапке)
  useEffect(() => {
    const q = `industry=${encodeURIComponent(active.id)}`
    setChannels(null)
    cj<{ channels: ChannelInfo[] }>(`/api/community/channels?${q}`)
      .then(d => setChannels(d.channels))
      .catch(e => setError(errText(e)))
    cj<{ threads: ThreadInfo[] }>(`/api/community/threads?channel=all&recent=1&limit=8&${q}`)
      .then(d => setRecent(d.threads))
      .catch(() => undefined)
  }, [active.id])

  const isMod = viewer?.role === 'admin' || viewer?.role === 'moderator'

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8">
      <div className="mb-8">
        <span className="section-label block mb-3">СООБЩЕСТВО</span>
        <h1 className="font-display text-3xl font-black text-text-primary mb-2">
          Обсуждаем <span className="text-primary">{active.id === 'auto' ? 'автомобили' : `справочник «${active.short}»`}</span>
        </h1>
        <p className="text-text-secondary text-sm max-w-2xl">
          {active.id === 'auto'
            ? 'Форумы по темам и живой чат. Поколения и родство моделей, новинки, классика, электромобили, рынок — спрашивайте, спорьте, поправляйте граф эволюции.'
            : `Форумы по темам и живой чат справочника «${active.title}». ${active.lineage} Спрашивайте, спорьте, поправляйте родословную — справочник выбирается переключателем в шапке сайта.`}
        </p>
      </div>

      <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
        <section aria-label="Каналы" className="space-y-3">
          {error && <Notice kind="error">{error}</Notice>}
          {!channels && !error && <div className="flex justify-center py-12"><Spinner /></div>}
          {channels?.map(c => {
            const Icon = CHANNEL_ICONS[c.icon] ?? MessageCircle
            const count = c.kind === 'chat' ? c.postCount : c.threadCount
            const unit: [string, string, string] = c.kind === 'chat'
              ? ['сообщение', 'сообщения', 'сообщений']
              : ['тема', 'темы', 'тем']
            return (
              <Link key={c.id} href={`/community/${c.slug}`} className="card-hover flex items-start gap-4 p-4">
                <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-semibold text-text-primary">{c.title}</h2>
                    {c.kind === 'chat' && <span className="badge-primary">Живой чат</span>}
                    {c.locked && <span className="badge-surface">закрыт</span>}
                  </div>
                  <p className="text-xs text-text-secondary mt-1">{c.description}</p>
                </div>
                <div className="text-right text-xs text-text-muted shrink-0">
                  <div>{count} {plural(count, unit)}</div>
                  <div>{c.lastActivityAt ? timeAgo(c.lastActivityAt) : 'пока пусто'}</div>
                </div>
              </Link>
            )
          })}
        </section>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <AuthCard viewer={viewer} registrationOpen={registrationOpen} onChange={refresh} />

          <div className="glass rounded-2xl border border-border p-4">
            <h3 className="font-display text-sm font-bold text-text-primary mb-3">Свежие обсуждения</h3>
            {recent.length === 0 ? (
              <p className="text-xs text-text-muted">Пока ни одной темы — начните первую.</p>
            ) : (
              <ul className="space-y-3">
                {recent.map(t => (
                  <li key={t.id}>
                    <Link href={`/community/t/${t.id}`} className="flex gap-2.5 group">
                      <Avatar name={t.authorName} size={28} />
                      <div className="min-w-0">
                        <div className="text-sm text-text-primary group-hover:text-primary transition-colors line-clamp-2">{t.title}</div>
                        <div className="text-xs text-text-muted">
                          {t.channelTitle} · {t.replyCount} {plural(t.replyCount, ['ответ', 'ответа', 'ответов'])} · {timeAgo(t.lastPostAt)}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass rounded-2xl border border-border p-4 space-y-2 text-sm">
            <Link href="/community/rules" className="flex items-center gap-2 text-text-secondary hover:text-primary transition-colors">
              <BookOpen className="w-4 h-4" /> Правила сообщества
            </Link>
            {isMod && (
              <Link href="/community/moderation" className="flex items-center gap-2 text-text-secondary hover:text-primary transition-colors">
                <ShieldCheck className="w-4 h-4" /> Модерация
              </Link>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
