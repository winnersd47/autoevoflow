'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { ChevronRight, Lock, MessageCircle, Pin, Plus, Search, X } from 'lucide-react'
import { LIMITS, type ChannelInfo, type ThreadInfo, type ViewerInfo } from '@/lib/community/types'
import { ApiError, cj, errText, useViewer, type ThreadsResponse } from '@/components/community/api'
import { AuthCard } from '@/components/community/AuthCard'
import { ChatView } from '@/components/community/ChatView'
import { Composer } from '@/components/community/Composer'
import { Avatar, CHANNEL_ICONS, Notice, Pagination, RoleBadge, Spinner, plural, timeAgo } from '@/components/community/ui'
import { useIndustry } from '@/components/industry/IndustryContext'

function ThreadRow({ t, showChannel }: { t: ThreadInfo; showChannel: boolean }) {
  return (
    <Link href={`/community/t/${t.id}`} className="card-hover block p-4">
      <div className="flex gap-3">
        <Avatar name={t.authorName} size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {t.pinned && <Pin className="w-3.5 h-3.5 text-primary shrink-0" aria-label="Закреплено" />}
            {t.locked && <Lock className="w-3.5 h-3.5 text-text-muted shrink-0" aria-label="Закрыто" />}
            <h3 className="font-semibold text-text-primary break-words">{t.title}</h3>
            {t.deleted && <span className="badge-surface">удалена</span>}
          </div>
          {t.excerpt && <p className="text-xs text-text-secondary line-clamp-2 mt-1">{t.excerpt}</p>}
          <div className="flex items-center gap-2 flex-wrap text-xs text-text-muted mt-2">
            <span>{t.authorName}</span>
            <RoleBadge role={t.authorRole} />
            <span>· {timeAgo(t.createdAt)}</span>
            {showChannel && <span className="badge-surface">{t.channelTitle}</span>}
            {t.modelSlug && <span className="badge-surface">модель: {t.modelSlug}</span>}
          </div>
        </div>
        <div className="text-right text-xs text-text-muted shrink-0">
          <div className="text-text-secondary">{t.replyCount} {plural(t.replyCount, ['ответ', 'ответа', 'ответов'])}</div>
          <div className="mt-0.5">{timeAgo(t.lastPostAt)}</div>
        </div>
      </div>
    </Link>
  )
}

function NewThread({ slug, model, viewer, registrationOpen, onAuth, onCancel }: {
  slug: string
  model: string | null
  viewer: ViewerInfo | null
  registrationOpen: boolean
  onAuth: () => void | Promise<void>
  onCancel: () => void
}) {
  const router = useRouter()
  const [forums, setForums] = useState<ChannelInfo[]>([])
  const [target, setTarget] = useState(slug === 'all' ? '' : slug)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (slug !== 'all') return
    cj<{ channels: ChannelInfo[] }>('/api/community/channels')
      .then(d => setForums(d.channels.filter(c => c.kind === 'forum' && !c.locked)))
      .catch(() => undefined)
  }, [slug])

  if (!viewer) {
    return (
      <div className="max-w-sm">
        <AuthCard viewer={viewer} registrationOpen={registrationOpen} onChange={onAuth} title="Войдите, чтобы создать тему" />
      </div>
    )
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const d = await cj<{ thread: { id: number } }>('/api/community/threads', {
        json: { channel: target, title, body, modelSlug: model ?? undefined },
      })
      router.push(`/community/t/${d.thread.id}`)
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  return (
    <div className="glass rounded-2xl border border-border p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-sm font-bold text-text-primary">Новая тема</h2>
        <button onClick={onCancel} className="text-text-muted hover:text-text-primary" aria-label="Отмена"><X className="w-4 h-4" /></button>
      </div>
      {model && <Notice kind="info">Тема будет связана с моделью «{model.replace(/-/g, ' ')}».</Notice>}
      {slug === 'all' && (
        <label className="block">
          <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">Канал</span>
          <select className="input-base" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="" disabled>Выберите канал…</option>
            {forums.map(c => <option key={c.id} value={c.slug}>{c.title}</option>)}
          </select>
        </label>
      )}
      <label className="block">
        <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">Заголовок</span>
        <input
          className="input-base"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="О чём тема?"
          aria-label="Заголовок темы"
        />
        <span className="text-xs text-text-muted mt-1 block">{Array.from(title).length}/{LIMITS.TITLE_MAX}</span>
      </label>
      <Composer
        value={body}
        onChange={setBody}
        onSubmit={() => void submit()}
        max={LIMITS.POST_MAX}
        busy={busy}
        submitLabel="Создать тему"
        placeholder="Опишите вопрос или мысль. Ссылки на источники приветствуются (после третьего сообщения)."
        rows={6}
        error={error}
      />
    </div>
  )
}

export default function ChannelClient() {
  const { channel: slug } = useParams<{ channel: string }>()
  const sp = useSearchParams()
  const router = useRouter()
  const model = sp.get('model')
  const q = sp.get('q') ?? ''
  const page = Number(sp.get('page') ?? 1) || 1
  const { viewer, registrationOpen, refresh } = useViewer()
  const { active } = useIndustry()
  const [data, setData] = useState<ThreadsResponse | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [search, setSearch] = useState(q)
  const [composing, setComposing] = useState(sp.get('new') === '1')

  useEffect(() => { setSearch(q) }, [q])

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ channel: slug, page: String(page) })
      if (q) qs.set('q', q)
      if (model) qs.set('model', model)
      setData(await cj<ThreadsResponse>(`/api/community/threads?${qs}`))
      setError('')
      setNotFound(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true)
      else setError(errText(e))
    }
  }, [slug, page, q, model])

  const viewerId = viewer?.id ?? null
  useEffect(() => { void load() }, [load, viewerId])

  const go = (patch: Record<string, string | null>) => {
    const qs = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(patch)) {
      if (v) qs.set(k, v)
      else qs.delete(k)
    }
    const s = qs.toString()
    router.push(`/community/${slug}${s ? `?${s}` : ''}`)
  }

  if (notFound) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-black text-text-primary mb-2">Канал не найден</h1>
        <p className="text-text-secondary text-sm mb-6">Такого канала нет или он был удалён.</p>
        <Link href="/community" className="btn-secondary">К списку каналов</Link>
      </div>
    )
  }

  const ch = data?.channel ?? null
  const isAll = slug === 'all'
  const title = isAll ? (model ? `Обсуждения модели «${model.replace(/-/g, ' ')}»` : 'Все обсуждения') : ch?.title ?? 'Загрузка…'
  const Icon = ch ? CHANNEL_ICONS[ch.icon] ?? MessageCircle : MessageCircle
  const chat = ch?.kind === 'chat'

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-8">
      <nav className="flex items-center gap-1.5 text-xs text-text-muted mb-4" aria-label="Навигация">
        <Link href="/community" className="hover:text-primary">Сообщество</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-text-secondary">{title}</span>
      </nav>

      <header className="flex items-start gap-4 mb-6">
        <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
          <Icon className="w-6 h-6 text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-black text-text-primary">{title}</h1>
          {ch?.description && <p className="text-sm text-text-secondary mt-1">{ch.description}</p>}
          {model && (
            <p className="text-xs text-text-muted mt-1">
              {active.id === 'auto' && (
                <>
                  <Link href={`/model/${model}`} className="text-primary hover:underline">Страница модели</Link>
                  {' · '}
                </>
              )}
              <button className="hover:text-text-primary underline" onClick={() => go({ model: null, page: null })}>показать все темы</button>
            </p>
          )}
        </div>
      </header>

      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {!data && !error && <div className="flex justify-center py-12"><Spinner /></div>}

      {data && chat && ch?.streamThreadId && (
        <ChatView streamId={ch.streamThreadId} viewer={viewer} registrationOpen={registrationOpen} onAuthChange={refresh} />
      )}

      {data && !chat && (
        <>
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <form
              className="relative flex-1"
              onSubmit={e => { e.preventDefault(); go({ q: search.trim() || null, page: null }) }}
              role="search"
            >
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input
                className="input-base !pl-10"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Поиск по темам…"
                aria-label="Поиск по темам"
              />
            </form>
            {!(ch?.locked && !(viewer?.role === 'admin' || viewer?.role === 'moderator')) && (
              <button className="btn-primary" onClick={() => setComposing(c => !c)}>
                <Plus className="w-4 h-4" /> Новая тема
              </button>
            )}
          </div>

          {ch?.locked && <Notice kind="warn" className="mb-4">Канал закрыт для новых тем.</Notice>}

          {composing && (
            <div className="mb-6">
              <NewThread
                slug={slug}
                model={model}
                viewer={viewer}
                registrationOpen={registrationOpen}
                onAuth={refresh}
                onCancel={() => setComposing(false)}
              />
            </div>
          )}

          {q && (
            <p className="text-sm text-text-secondary mb-3">
              Найдено: {data.total} · запрос «{q}» ·{' '}
              <button className="text-primary hover:underline" onClick={() => go({ q: null, page: null })}>сбросить</button>
            </p>
          )}

          {data.threads.length === 0 ? (
            <div className="glass rounded-2xl border border-border p-10 text-center">
              <p className="text-text-secondary text-sm">
                {q ? 'Ничего не нашли — попробуйте другой запрос.' : 'Здесь пока нет тем. Начните первую!'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {data.threads.map(t => <ThreadRow key={t.id} t={t} showChannel={isAll} />)}
            </div>
          )}

          <Pagination page={data.page} pages={data.pages} onPage={p => go({ page: p > 1 ? String(p) : null })} />
        </>
      )}
    </div>
  )
}
