'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Ban, ChevronRight, Lock, Plus, ShieldCheck, Trash2, Unlock, UserCheck, UserMinus } from 'lucide-react'
import type { AdminOverview } from '@/lib/community/types'
import { INDUSTRIES } from '@/lib/industries/registry'
import { cj, errText, useViewer } from '@/components/community/api'
import { Notice, Spinner, timeAgo } from '@/components/community/ui'

type Act = (json: Record<string, unknown>, okText: string) => Promise<void>

function UserTools({ isAdmin, data, act }: { isAdmin: boolean; data: AdminOverview; act: Act }) {
  const [name, setName] = useState('')
  const [days, setDays] = useState('')
  const [reason, setReason] = useState('')
  const n = name.trim()
  const btn = 'btn-ghost !px-3 !py-1.5 text-xs'
  return (
    <section className="glass rounded-2xl border border-border p-5 space-y-4" aria-label="Участники">
      <h2 className="font-display text-sm font-bold text-text-primary">Участники</h2>
      <div className="grid sm:grid-cols-3 gap-3">
        <input className="input-base" placeholder="Имя участника" value={name} onChange={e => setName(e.target.value)} aria-label="Имя участника" />
        <input className="input-base" placeholder="Срок, дней (пусто — бессрочно)" inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} aria-label="Срок ограничения в днях" />
        <input className="input-base" placeholder="Причина" value={reason} onChange={e => setReason(e.target.value)} aria-label="Причина" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={!n} onClick={() => void act({ action: 'ban', name: n, days: days ? Number(days) : undefined, reason: reason || undefined }, `«${n}» ограничен(а).`)}>
          <Ban className="w-3.5 h-3.5" /> Ограничить
        </button>
        <button className={btn} disabled={!n} onClick={() => void act({ action: 'unban', name: n }, `С «${n}» снято ограничение.`)}>
          <UserCheck className="w-3.5 h-3.5" /> Снять ограничение
        </button>
        {isAdmin && (
          <>
            <button className={btn} disabled={!n} onClick={() => void act({ action: 'setRole', name: n, role: 'moderator' }, `«${n}» — модератор.`)}>
              <ShieldCheck className="w-3.5 h-3.5" /> Назначить модератором
            </button>
            <button className={btn} disabled={!n} onClick={() => void act({ action: 'setRole', name: n, role: 'user' }, `«${n}» — обычный участник.`)}>
              <UserMinus className="w-3.5 h-3.5" /> Снять роль
            </button>
          </>
        )}
      </div>
      <div className="grid sm:grid-cols-2 gap-4 text-sm">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">Ограничены ({data.banned.length})</h3>
          {data.banned.length === 0 ? <p className="text-xs text-text-muted">Никого.</p> : (
            <ul className="space-y-1">
              {data.banned.map(b => (
                <li key={b.name} className="text-text-secondary">
                  <button className="text-text-primary hover:text-primary" onClick={() => setName(b.name)}>{b.name}</button>
                  <span className="text-xs text-text-muted"> — {b.reason}{b.until ? `, до ${new Date(b.until).toLocaleDateString('ru-RU')}` : ', бессрочно'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">Модераторы ({data.moderators.length})</h3>
          {data.moderators.length === 0 ? <p className="text-xs text-text-muted">Пока нет. Владелец сайта всегда администратор.</p> : (
            <ul className="space-y-1">
              {data.moderators.map(m => <li key={m}><button className="text-text-primary hover:text-primary" onClick={() => setName(m)}>{m}</button></li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

function SubscriptionTools({ data, act }: { data: AdminOverview; act: Act }) {
  const [name, setName] = useState('')
  const [industry, setIndustry] = useState('electronics')
  const [days, setDays] = useState('')
  const n = name.trim()
  const options = [
    { id: '*', title: 'Все справочники' },
    ...INDUSTRIES.filter(i => i.status !== 'planned' && i.access === 'paid').map(i => ({ id: i.id, title: i.title })),
  ]
  const label = (id: string) => options.find(o => o.id === id)?.title ?? id
  const btn = 'btn-ghost !px-3 !py-1.5 text-xs'
  return (
    <section className="glass rounded-2xl border border-border p-5 space-y-4" aria-label="Подписки">
      <h2 className="font-display text-sm font-bold text-text-primary">Подписки и доступ к справочникам</h2>
      <p className="text-xs text-text-muted">
        Платёжного провайдера пока нет: платный доступ выдаётся здесь (или участник сам берёт пробный период). Владелец сайта видит все справочники без выдачи.
      </p>
      <div className="grid sm:grid-cols-3 gap-3">
        <input className="input-base" placeholder="Имя участника" value={name} onChange={e => setName(e.target.value)} aria-label="Имя участника для выдачи доступа" />
        <select className="input-base" value={industry} onChange={e => setIndustry(e.target.value)} aria-label="Справочник">
          {options.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
        </select>
        <input className="input-base" placeholder="Срок, дней (пусто — бессрочно)" inputMode="numeric" value={days}
          onChange={e => setDays(e.target.value.replace(/\D/g, ''))} aria-label="Срок доступа в днях" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={!n}
          onClick={() => void act({ action: 'grantAccess', name: n, industry, days: days ? Number(days) : undefined }, `«${n}»: доступ выдан — ${label(industry)}.`)}>
          Выдать доступ
        </button>
        <button className={btn} disabled={!n}
          onClick={() => void act({ action: 'revokeAccess', name: n, industry }, `«${n}»: доступ отозван — ${label(industry)}.`)}>
          Отозвать
        </button>
      </div>
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">С доступом ({data.subscribers.length})</h3>
        {data.subscribers.length === 0 ? <p className="text-xs text-text-muted">Пока никого.</p> : (
          <ul className="space-y-1 text-sm text-text-secondary">
            {data.subscribers.map(s => (
              <li key={s.name}>
                <button className="text-text-primary hover:text-primary" onClick={() => setName(s.name)}>{s.name}</button>
                <span className="text-xs text-text-muted"> — {s.grants.map(g => `${label(g.industry)}${g.until ? ` до ${new Date(g.until).toLocaleDateString('ru-RU')}` : ', бессрочно'}`).join('; ')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function ChannelTools({ data, act }: { data: AdminOverview; act: Act }) {
  const [slug, setSlug] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<'forum' | 'chat'>('forum')
  return (
    <section className="glass rounded-2xl border border-border p-5 space-y-4" aria-label="Каналы и настройки">
      <h2 className="font-display text-sm font-bold text-text-primary">Каналы и настройки</h2>

      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/5">
        <div>
          <div className="text-sm text-text-primary">Регистрация новых участников</div>
          <div className="text-xs text-text-muted">Закройте, если на форум идёт волна спама. Вход для текущих участников остаётся.</div>
        </div>
        <button
          className={data.settings.registrationOpen ? 'btn-secondary !py-2' : 'btn-primary !py-2'}
          onClick={() => void act({ action: 'setRegistration', open: !data.settings.registrationOpen }, data.settings.registrationOpen ? 'Регистрация закрыта.' : 'Регистрация открыта.')}
        >
          {data.settings.registrationOpen ? 'Закрыть' : 'Открыть'}
        </button>
      </div>

      <ul className="divide-y divide-border">
        {data.channels.map(c => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0">
              <Link href={`/community/${c.slug}`} className="text-text-primary hover:text-primary">{c.title}</Link>
              <span className="text-xs text-text-muted"> · /{c.slug} · {c.kind === 'chat' ? 'чат' : 'форум'}</span>
            </span>
            <button
              className="btn-ghost !px-3 !py-1.5 text-xs"
              onClick={() => void act({ action: 'setChannelLocked', slug: c.slug, locked: !c.locked }, c.locked ? 'Канал открыт.' : 'Канал закрыт.')}
            >
              {c.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {c.locked ? 'Открыть' : 'Закрыть'}
            </button>
          </li>
        ))}
      </ul>

      <form
        className="grid sm:grid-cols-2 gap-3"
        onSubmit={e => {
          e.preventDefault()
          void act({ action: 'createChannel', slug, title, description, kind }, 'Канал создан.').then(() => { setSlug(''); setTitle(''); setDescription('') })
        }}
      >
        <input className="input-base" placeholder="Адрес (латиница): cars-2025" value={slug} onChange={e => setSlug(e.target.value)} aria-label="Адрес канала" required />
        <input className="input-base" placeholder="Название канала" value={title} onChange={e => setTitle(e.target.value)} aria-label="Название канала" required />
        <input className="input-base sm:col-span-2" placeholder="Описание (необязательно)" value={description} onChange={e => setDescription(e.target.value)} aria-label="Описание канала" />
        <select className="input-base" value={kind} onChange={e => setKind(e.target.value === 'chat' ? 'chat' : 'forum')} aria-label="Тип канала">
          <option value="forum">Форум (темы)</option>
          <option value="chat">Живой чат</option>
        </select>
        <button type="submit" className="btn-primary"><Plus className="w-4 h-4" /> Создать канал</button>
      </form>
    </section>
  )
}

export default function ModerationClient() {
  const { viewer, loading } = useViewer()
  const [data, setData] = useState<AdminOverview | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const isMod = viewer?.role === 'admin' || viewer?.role === 'moderator'
  const isAdmin = viewer?.role === 'admin'

  const load = useCallback(async () => {
    try {
      setData(await cj<AdminOverview>('/api/community/admin'))
      setError('')
    } catch (e) {
      setError(errText(e))
    }
  }, [])

  useEffect(() => { if (isMod) void load() }, [isMod, load])

  const act: Act = async (json, okText) => {
    setMsg('')
    setError('')
    try {
      await cj('/api/community/admin', { json })
      setMsg(okText)
      await load()
    } catch (e) {
      setError(errText(e))
    }
  }

  if (loading) return <div className="flex justify-center py-16"><Spinner /></div>
  if (!isMod) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-black text-text-primary mb-2">Только для модераторов</h1>
        <p className="text-text-secondary text-sm mb-6">
          Владелец сайта попадает сюда после входа через <Link href="/login" className="text-primary hover:underline">/login</Link>.
        </p>
        <Link href="/community" className="btn-secondary">В сообщество</Link>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-8 space-y-6">
      <nav className="flex items-center gap-1.5 text-xs text-text-muted" aria-label="Навигация">
        <Link href="/community" className="hover:text-primary">Сообщество</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-text-secondary">Модерация</span>
      </nav>
      <h1 className="font-display text-2xl font-black text-text-primary">Модерация</h1>

      {error && <Notice kind="error">{error}</Notice>}
      {msg && <Notice kind="success">{msg}</Notice>}
      {!data && !error && <div className="flex justify-center py-8"><Spinner /></div>}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Участников', data.stats.users],
              ['Тем', data.stats.threads],
              ['Сообщений', data.stats.posts],
              ['Жалоб', data.stats.openReports],
            ].map(([label, value]) => (
              <div key={String(label)} className="glass rounded-xl border border-border p-4">
                <div className="text-2xl font-display font-black text-text-primary">{value}</div>
                <div className="text-xs text-text-muted">{label}</div>
              </div>
            ))}
          </div>

          <section className="glass rounded-2xl border border-border p-5" aria-label="Жалобы">
            <h2 className="font-display text-sm font-bold text-text-primary mb-4">Открытые жалобы</h2>
            {data.reports.length === 0 ? (
              <p className="text-sm text-text-muted">Жалоб нет.</p>
            ) : (
              <ul className="space-y-4">
                {data.reports.map(r => (
                  <li key={r.id} className="p-4 rounded-xl bg-white/5 space-y-2">
                    <div className="text-xs text-text-muted">
                      {r.targetType === 'post' ? 'Сообщение' : 'Тема'} · от {r.reporterName} · {timeAgo(r.createdAt)}
                    </div>
                    <Link href={`/community/t/${r.threadId}${r.targetType === 'post' ? `#p${r.targetId}` : ''}`} className="font-semibold text-text-primary hover:text-primary">
                      {r.threadTitle}
                    </Link>
                    {r.excerpt && <p className="text-sm text-text-secondary">«{r.excerpt}» <span className="text-text-muted">— {r.targetAuthor}</span></p>}
                    <p className="text-sm text-warning">Причина: {r.reason}</p>
                    <div className="flex gap-2">
                      <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => void act({ action: 'resolveReport', id: r.id, resolution: 'dismissed' }, 'Жалоба отклонена.')}>
                        Отклонить
                      </button>
                      <button className="btn-ghost !px-3 !py-1.5 text-xs hover:!text-danger" onClick={() => void act({ action: 'resolveReport', id: r.id, resolution: 'removed' }, 'Материал удалён.')}>
                        <Trash2 className="w-3.5 h-3.5" /> Удалить материал
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <UserTools isAdmin={isAdmin} data={data} act={act} />
          {isAdmin && <SubscriptionTools data={data} act={act} />}
          {isAdmin && <ChannelTools data={data} act={act} />}
        </>
      )}
    </div>
  )
}
