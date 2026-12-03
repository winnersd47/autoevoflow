'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { LIMITS, type PostInfo, type ThreadPerms, type ThreadView, type ViewerInfo } from '@/lib/community/types'
import { cj, errText } from './api'
import { Avatar, RoleBadge, Notice, Spinner, timeAgo, fullDate } from './ui'
import { PostBody } from './PostBody'
import { AuthCard } from './AuthCard'

interface Props {
  streamId: number
  viewer: ViewerInfo | null
  registrationOpen: boolean
  onAuthChange: () => void | Promise<void>
}

const merge = (prev: PostInfo[], incoming: PostInfo[]): PostInfo[] => {
  const have = new Set(prev.map(p => p.id))
  return [...prev, ...incoming.filter(p => !have.has(p.id))].slice(-200)
}

/** Живой чат канала: последние сообщения + опрос новых раз в 4 секунды (пока вкладка открыта). */
export function ChatView({ streamId, viewer, registrationOpen, onAuthChange }: Props) {
  const [posts, setPosts] = useState<PostInfo[]>([])
  const [perms, setPerms] = useState<ThreadPerms | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const boxRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastId = useRef(0)

  const loadFull = useCallback(async () => {
    try {
      const d = await cj<ThreadView>(`/api/community/threads/${streamId}?tail=60`)
      setPosts(d.posts)
      setPerms(d.perms)
      lastId.current = d.posts[d.posts.length - 1]?.id ?? 0
    } catch (e) {
      setError(errText(e))
    } finally {
      setLoaded(true)
    }
  }, [streamId])

  const poll = useCallback(async () => {
    const d = await cj<ThreadView>(`/api/community/threads/${streamId}?after=${lastId.current}`)
    setPerms(d.perms)
    if (d.posts.length) {
      setPosts(prev => merge(prev, d.posts))
      lastId.current = Math.max(lastId.current, d.posts[d.posts.length - 1]?.id ?? 0)
    }
  }, [streamId])

  const viewerId = viewer?.id ?? null
  useEffect(() => {
    void loadFull()
    let n = 0
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      n += 1
      // раз в ~30 секунд — полная перезагрузка, чтобы подтянуть удаления модераторами
      void (n % 8 === 0 ? loadFull() : poll()).catch(() => undefined)
    }, 4000)
    return () => clearInterval(timer)
  }, [loadFull, poll, viewerId])

  useEffect(() => {
    const el = boxRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [posts])

  async function send() {
    const body = draft.trim()
    if (!body || busy) return
    setBusy(true)
    setError('')
    try {
      const d = await cj<{ post: PostInfo }>(`/api/community/threads/${streamId}/posts`, { json: { body } })
      setDraft('')
      stick.current = true
      setPosts(prev => merge(prev, [d.post]))
      lastId.current = Math.max(lastId.current, d.post.id)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: number) {
    try {
      await cj(`/api/community/posts/${id}`, { method: 'DELETE' })
      await loadFull()
    } catch (e) {
      setError(errText(e))
    }
  }

  const over = Array.from(draft).length > LIMITS.CHAT_MAX

  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl border border-border flex flex-col h-[60vh] min-h-[380px] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border text-xs text-text-muted flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
          Обновляется автоматически · хранятся последние сообщения
        </div>

        <div
          ref={boxRef}
          onScroll={e => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
          className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
        >
          {!loaded && <div className="flex justify-center py-8"><Spinner /></div>}
          {loaded && posts.length === 0 && (
            <p className="text-center text-sm text-text-muted py-10">Пока тихо. Напишите первым!</p>
          )}
          {posts.map(p => (
            <div key={p.id} className="flex gap-3 group">
              <Avatar name={p.authorName} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-text-primary">{p.authorName}</span>
                  <RoleBadge role={p.authorRole} />
                  <span className="text-xs text-text-muted" title={fullDate(p.createdAt)}>{timeAgo(p.createdAt)}</span>
                  {p.canDelete && (
                    <button
                      onClick={() => void remove(p.id)}
                      className="ml-auto opacity-0 group-hover:opacity-100 focus:opacity-100 text-text-muted hover:text-danger transition-opacity"
                      aria-label="Удалить сообщение"
                      title="Удалить"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {p.deleted
                  ? <p className="text-xs italic text-text-muted">сообщение удалено{p.deletedBy === 'moderator' ? ' модератором' : ''}</p>
                  : <PostBody text={p.body} />}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-border p-3 bg-surface/40">
          {perms?.canReply ? (
            <div className="flex items-center gap-2">
              <input
                className="input-base flex-1"
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
                placeholder="Сообщение в чат…"
                aria-label="Сообщение в чат"
              />
              <button className="btn-primary" disabled={busy || !draft.trim() || over} onClick={() => void send()} aria-label="Отправить">
                {busy ? <Spinner /> : <Send className="w-4 h-4" />}
                <span className="hidden sm:inline">Отправить</span>
              </button>
            </div>
          ) : (
            <p className="text-sm text-text-secondary text-center py-1.5">{perms?.blockedReason ?? 'Загрузка…'}</p>
          )}
          {over && <p className="text-xs text-danger mt-1.5">Не больше {LIMITS.CHAT_MAX} символов.</p>}
        </div>
      </div>

      {error && <Notice kind="error">{error}</Notice>}
      {!viewer && perms && !perms.canReply && (
        <div className="max-w-sm mx-auto">
          <AuthCard viewer={viewer} registrationOpen={registrationOpen} onChange={onAuthChange} title="Войдите, чтобы писать в чат" />
        </div>
      )}
    </div>
  )
}
