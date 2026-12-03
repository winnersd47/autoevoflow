'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import {
  ChevronRight, Flag, Lock, Pencil, Pin, PinOff, Quote, RotateCcw, ThumbsUp, Trash2, Unlock, Check, X,
} from 'lucide-react'
import { LIMITS, type ChannelInfo, type PostInfo, type ThreadView, type ViewerInfo } from '@/lib/community/types'
import { ApiError, cj, errText, useViewer } from '@/components/community/api'
import { AuthCard } from '@/components/community/AuthCard'
import { Composer } from '@/components/community/Composer'
import { PostBody } from '@/components/community/PostBody'
import { Avatar, Notice, Pagination, RoleBadge, Spinner, fullDate, plural, timeAgo } from '@/components/community/ui'

type Msg = { kind: 'error' | 'success'; text: string } | null

function ReasonForm({ onSend, onCancel, busy }: { onSend: (reason: string) => void; onCancel: () => void; busy: boolean }) {
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col sm:flex-row gap-2 mt-3">
      <input
        className="input-base flex-1 !py-2"
        value={reason}
        onChange={e => setReason(e.target.value)}
        placeholder="Что не так? (спам, оскорбление, неточность…)"
        aria-label="Причина жалобы"
        maxLength={LIMITS.REASON_MAX}
        autoFocus
      />
      <div className="flex gap-2">
        <button className="btn-primary !py-2" disabled={busy || reason.trim().length < LIMITS.REASON_MIN} onClick={() => onSend(reason)}>
          Отправить
        </button>
        <button className="btn-ghost" onClick={onCancel}>Отмена</button>
      </div>
    </div>
  )
}

function PostCard({ post, viewer, canReply, onQuote, onChanged }: {
  post: PostInfo
  viewer: ViewerInfo | null
  canReply: boolean
  onQuote: (p: PostInfo) => void
  onChanged: (openingDeleted?: boolean) => void | Promise<void>
}) {
  const [liked, setLiked] = useState(post.likedByMe)
  const [likes, setLikes] = useState(post.likeCount)
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState(post.body)
  const [confirmDel, setConfirmDel] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  useEffect(() => { setLiked(post.likedByMe); setLikes(post.likeCount) }, [post.likedByMe, post.likeCount])

  const mine = !!viewer && viewer.id === post.authorId

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setMsg(null)
    try { await fn() } catch (e) { setMsg({ kind: 'error', text: errText(e) }) } finally { setBusy(false) }
  }

  const like = () => run(async () => {
    const d = await cj<{ liked: boolean; likeCount: number }>(`/api/community/posts/${post.id}/like`, { method: 'POST' })
    setLiked(d.liked)
    setLikes(d.likeCount)
  })
  const saveEdit = () => run(async () => {
    await cj(`/api/community/posts/${post.id}`, { method: 'PATCH', json: { body: editText } })
    setEditing(false)
    await onChanged()
  })
  const remove = () => run(async () => {
    await cj(`/api/community/posts/${post.id}`, { method: 'DELETE' })
    setConfirmDel(false)
    await onChanged(post.isOpening)
  })
  const report = (reason: string) => run(async () => {
    await cj('/api/community/reports', { json: { postId: post.id, reason } })
    setReporting(false)
    setMsg({ kind: 'success', text: 'Жалоба отправлена модераторам.' })
  })

  const act = 'inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition-colors disabled:opacity-50'

  return (
    <article id={`p${post.id}`} className={`glass rounded-2xl border p-4 scroll-mt-24 ${post.isOpening ? 'border-primary/25' : 'border-border'}`}>
      <div className="flex gap-3">
        <Avatar name={post.authorName} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <span className="font-semibold text-text-primary">{post.authorName}</span>
            <RoleBadge role={post.authorRole} />
            <a href={`#p${post.id}`} className="text-xs text-text-muted hover:text-text-secondary" title={fullDate(post.createdAt)}>
              {timeAgo(post.createdAt)}
            </a>
            {post.editedAt && <span className="text-xs text-text-muted" title={fullDate(post.editedAt)}>(изменено)</span>}
          </div>

          {post.deleted ? (
            <>
              <p className="text-sm italic text-text-muted">
                Сообщение удалено{post.deletedBy === 'moderator' ? ' модератором' : post.deletedBy === 'author' ? ' автором' : ''}.
              </p>
              {post.body && (
                <div className="mt-2 p-3 rounded-xl border border-dashed border-border opacity-70">
                  <p className="text-xs text-text-muted mb-1">Видно только модераторам:</p>
                  <PostBody text={post.body} />
                </div>
              )}
            </>
          ) : editing ? (
            <Composer
              value={editText}
              onChange={setEditText}
              onSubmit={() => void saveEdit()}
              max={LIMITS.POST_MAX}
              busy={busy}
              submitLabel="Сохранить"
              rows={5}
            />
          ) : (
            <PostBody text={post.body} />
          )}

          {!post.deleted && (
            <div className="flex items-center gap-4 flex-wrap mt-3">
              <button
                className={`${act} ${liked ? '!text-primary' : ''}`}
                disabled={busy || !viewer || mine}
                onClick={() => void like()}
                title={!viewer ? 'Войдите, чтобы отметить' : mine ? 'Свои сообщения отмечать нельзя' : 'Полезно'}
                aria-pressed={liked}
              >
                <ThumbsUp className="w-3.5 h-3.5" /> {likes > 0 ? likes : 'Полезно'}
              </button>
              {canReply && !editing && (
                <button className={act} onClick={() => onQuote(post)}><Quote className="w-3.5 h-3.5" /> Цитировать</button>
              )}
              {post.canEdit && !editing && (
                <button className={act} onClick={() => { setEditText(post.body); setEditing(true) }}><Pencil className="w-3.5 h-3.5" /> Изменить</button>
              )}
              {editing && (
                <button className={act} onClick={() => setEditing(false)}><X className="w-3.5 h-3.5" /> Отмена</button>
              )}
              {post.canDelete && !confirmDel && (
                <button className={`${act} hover:!text-danger`} onClick={() => setConfirmDel(true)}><Trash2 className="w-3.5 h-3.5" /> Удалить</button>
              )}
              {confirmDel && (
                <span className="inline-flex items-center gap-2 text-xs">
                  <span className="text-danger">{post.isOpening ? 'Удалить всю тему?' : 'Удалить сообщение?'}</span>
                  <button className="text-danger font-semibold hover:underline" disabled={busy} onClick={() => void remove()}>Да</button>
                  <button className="text-text-secondary hover:underline" onClick={() => setConfirmDel(false)}>Нет</button>
                </span>
              )}
              {viewer && !mine && !reporting && (
                <button className={act} onClick={() => setReporting(true)}><Flag className="w-3.5 h-3.5" /> Пожаловаться</button>
              )}
            </div>
          )}

          {reporting && <ReasonForm busy={busy} onSend={r => void report(r)} onCancel={() => setReporting(false)} />}
          {msg && <Notice kind={msg.kind} className="mt-3">{msg.text}</Notice>}
        </div>
      </div>
    </article>
  )
}

export default function ThreadClient() {
  const { id } = useParams<{ id: string }>()
  const sp = useSearchParams()
  const router = useRouter()
  const page = sp.get('page') ?? '1'
  const { viewer, registrationOpen, refresh } = useViewer()
  const [data, setData] = useState<ThreadView | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [forums, setForums] = useState<ChannelInfo[]>([])
  const [threadMsg, setThreadMsg] = useState<Msg>(null)
  const [reporting, setReporting] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const composerRef = useRef<HTMLTextAreaElement>(null)

  const load = useCallback(async (p: string = page) => {
    try {
      const d = await cj<ThreadView>(`/api/community/threads/${id}?page=${encodeURIComponent(p)}`)
      setData(d)
      setError('')
      setNotFound(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true)
      else setError(errText(e))
    }
  }, [id, page])

  const viewerId = viewer?.id ?? null
  useEffect(() => { void load() }, [load, viewerId])

  useEffect(() => {
    if (data) document.title = `${data.thread.title} — AutoEvoFlow`
  }, [data])

  const canModerate = !!data?.perms.canModerate
  useEffect(() => {
    if (!canModerate) return
    cj<{ channels: ChannelInfo[] }>('/api/community/channels')
      .then(d => setForums(d.channels.filter(c => c.kind === 'forum')))
      .catch(() => undefined)
  }, [canModerate])

  async function reply() {
    setBusy(true)
    setFormError('')
    try {
      await cj(`/api/community/threads/${id}/posts`, { json: { body: draft } })
      setDraft('')
      if (page === 'last') await load('last')
      else router.push(`/community/t/${id}?page=last`)
      requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }))
    } catch (e) {
      setFormError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  function quote(p: PostInfo) {
    const text = p.body.split('\n').filter(l => !l.trimStart().startsWith('>')).join(' ').replace(/\s+/g, ' ').slice(0, 280)
    setDraft(d => `${d ? `${d.trimEnd()}\n\n` : ''}> ${p.authorName}: ${text}\n\n`)
    document.getElementById('composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    composerRef.current?.focus()
  }

  async function patchThread(json: Record<string, unknown>, okText?: string) {
    setThreadMsg(null)
    try {
      await cj(`/api/community/threads/${id}`, { method: 'PATCH', json })
      if (okText) setThreadMsg({ kind: 'success', text: okText })
      await load()
    } catch (e) {
      setThreadMsg({ kind: 'error', text: errText(e) })
    }
  }

  async function reportThread(reason: string) {
    setBusy(true)
    try {
      await cj('/api/community/reports', { json: { threadId: Number(id), reason } })
      setReporting(false)
      setThreadMsg({ kind: 'success', text: 'Жалоба отправлена модераторам.' })
    } catch (e) {
      setThreadMsg({ kind: 'error', text: errText(e) })
    } finally {
      setBusy(false)
    }
  }

  async function deleteThread() {
    try {
      await cj(`/api/community/threads/${id}`, { method: 'DELETE' })
      router.push(`/community/${data?.channel.slug ?? ''}`)
    } catch (e) {
      setConfirmDel(false)
      setThreadMsg({ kind: 'error', text: errText(e) })
    }
  }

  if (notFound) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-black text-text-primary mb-2">Тема не найдена</h1>
        <p className="text-text-secondary text-sm mb-6">Возможно, её удалили или ссылка неверна.</p>
        <Link href="/community" className="btn-secondary">В сообщество</Link>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        {error ? <Notice kind="error">{error}</Notice> : <div className="flex justify-center"><Spinner /></div>}
      </div>
    )
  }

  const { thread, channel, perms } = data
  const isAuthor = !!viewer && viewer.id === thread.authorId
  const modBtn = 'btn-ghost !px-3 !py-1.5 text-xs'

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-8">
      <nav className="flex items-center gap-1.5 text-xs text-text-muted mb-4 flex-wrap" aria-label="Навигация">
        <Link href="/community" className="hover:text-primary">Сообщество</Link>
        <ChevronRight className="w-3 h-3" />
        <Link href={`/community/${channel.slug}`} className="hover:text-primary">{channel.title}</Link>
      </nav>

      <header className="mb-6">
        <div className="flex items-start gap-2 flex-wrap">
          {thread.pinned && <Pin className="w-5 h-5 text-primary mt-1 shrink-0" aria-label="Закреплено" />}
          {thread.locked && <Lock className="w-5 h-5 text-text-muted mt-1 shrink-0" aria-label="Тема закрыта" />}
          <h1 className="font-display text-2xl font-black text-text-primary break-words min-w-0">{thread.title}</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-xs text-text-muted mt-2">
          <span>Начал(а) {thread.authorName}</span>
          <RoleBadge role={thread.authorRole} />
          <span>· {timeAgo(thread.createdAt)}</span>
          <span>· {thread.replyCount} {plural(thread.replyCount, ['ответ', 'ответа', 'ответов'])}</span>
          {thread.modelSlug && (
            <Link href={`/model/${thread.modelSlug}`} className="badge-primary hover:bg-primary/25">
              модель: {thread.modelSlug.replace(/-/g, ' ')}
            </Link>
          )}
        </div>

        {thread.deleted && (
          <Notice kind="warn" className="mt-4">
            Тема удалена и видна только модераторам.
            <button className="ml-2 underline" onClick={() => void patchThread({ deleted: false }, 'Тема восстановлена.')}>
              <RotateCcw className="inline w-3.5 h-3.5 mr-1" />Восстановить
            </button>
          </Notice>
        )}

        <div className="flex items-center gap-2 flex-wrap mt-4">
          {viewer && !isAuthor && !reporting && (
            <button className={modBtn} onClick={() => setReporting(true)}><Flag className="w-3.5 h-3.5" /> Пожаловаться на тему</button>
          )}
          {isAuthor && thread.replyCount === 0 && !thread.deleted && !confirmDel && (
            <button className={modBtn} onClick={() => setConfirmDel(true)}><Trash2 className="w-3.5 h-3.5" /> Удалить тему</button>
          )}
          {confirmDel && (
            <span className="inline-flex items-center gap-2 text-xs">
              <span className="text-danger">Удалить тему?</span>
              <button className="text-danger font-semibold hover:underline" onClick={() => void deleteThread()}>Да</button>
              <button className="text-text-secondary hover:underline" onClick={() => setConfirmDel(false)}>Нет</button>
            </span>
          )}
          {canModerate && (
            <>
              <button className={modBtn} onClick={() => void patchThread({ pinned: !thread.pinned })}>
                {thread.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                {thread.pinned ? 'Открепить' : 'Закрепить'}
              </button>
              <button className={modBtn} onClick={() => void patchThread({ locked: !thread.locked })}>
                {thread.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {thread.locked ? 'Открыть' : 'Закрыть'}
              </button>
              {!thread.deleted && (
                <button className={`${modBtn} hover:!text-danger`} onClick={() => void patchThread({ deleted: true }, 'Тема удалена.')}>
                  <Trash2 className="w-3.5 h-3.5" /> Удалить
                </button>
              )}
              <label className="inline-flex items-center gap-2 text-xs text-text-muted">
                Перенести в
                <select
                  className="input-base !py-1.5 !w-auto text-xs"
                  value={channel.slug}
                  onChange={e => void patchThread({ channel: e.target.value }, 'Тема перенесена.')}
                  aria-label="Перенести в канал"
                >
                  {forums.map(c => <option key={c.id} value={c.slug}>{c.title}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
        {reporting && <ReasonForm busy={busy} onSend={r => void reportThread(r)} onCancel={() => setReporting(false)} />}
        {threadMsg && <Notice kind={threadMsg.kind} className="mt-3">{threadMsg.text}</Notice>}
      </header>

      {error && <Notice kind="error" className="mb-4">{error}</Notice>}

      <div className="space-y-3">
        {data.posts.map(p => (
          <PostCard
            key={p.id}
            post={p}
            viewer={viewer}
            canReply={perms.canReply}
            onQuote={quote}
            onChanged={async openingDeleted => {
              if (openingDeleted) router.push(`/community/${channel.slug}`)
              else await load()
            }}
          />
        ))}
      </div>

      <Pagination page={data.page} pages={data.pages} onPage={p => router.push(`/community/t/${id}?page=${p}`)} />

      <section className="mt-8" aria-label="Ответ">
        <h2 className="font-display text-sm font-bold text-text-primary mb-3">Ваш ответ</h2>
        {perms.canReply ? (
          <Composer
            id="composer"
            inputRef={composerRef}
            value={draft}
            onChange={setDraft}
            onSubmit={() => void reply()}
            max={LIMITS.POST_MAX}
            busy={busy}
            submitLabel="Ответить"
            placeholder="Напишите ответ…"
            error={formError}
          />
        ) : (
          <div id="composer" className="space-y-4">
            <Notice kind={viewer ? 'warn' : 'info'}>{perms.blockedReason}</Notice>
            {!viewer && (
              <div className="max-w-sm">
                <AuthCard viewer={viewer} registrationOpen={registrationOpen} onChange={refresh} title="Войдите, чтобы ответить" />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
