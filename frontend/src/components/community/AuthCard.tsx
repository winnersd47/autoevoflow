'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { LogIn, UserPlus, LogOut, Lock, User } from 'lucide-react'
import { LIMITS, type ViewerInfo } from '@/lib/community/types'
import { cj, errText } from './api'
import { Avatar, RoleBadge, Notice, Spinner } from './ui'

interface Props {
  viewer: ViewerInfo | null
  registrationOpen: boolean
  onChange: () => void | Promise<void>
  title?: string
}

export function AuthCard({ viewer, registrationOpen, onChange, title }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [accept, setAccept] = useState(false)
  const [website, setWebsite] = useState('')   // скрытое поле-ловушка для ботов
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await cj('/api/community/session', { json: { mode, name, password, accept, website } })
      setPassword('')
      await onChange()
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    try { await cj('/api/community/session', { method: 'DELETE' }) } catch { /* выйти не удалось — перечитаем состояние */ }
    await onChange()
  }

  if (viewer) {
    const owner = viewer.id === 'owner'
    return (
      <div className="glass rounded-2xl border border-border p-4">
        <div className="flex items-center gap-3">
          <Avatar name={viewer.name} size={40} />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-text-primary truncate">{viewer.name}</div>
            <div className="flex items-center gap-2 mt-0.5">
              <RoleBadge role={viewer.role} />
              {!owner && <span className="text-xs text-text-muted">сообщений: {viewer.postCount}</span>}
            </div>
          </div>
          {!owner && (
            <button onClick={logout} className="btn-ghost !px-2.5 !py-2" title="Выйти" aria-label="Выйти">
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
        {owner && <p className="text-xs text-text-muted mt-3">Вы вошли как владелец сайта (через /login).</p>}
        {viewer.isNewbie && (
          <p className="text-xs text-text-muted mt-3">
            Первые три сообщения — без ссылок и с паузами между ними. Это защита от спама.
          </p>
        )}
        {viewer.banned && (
          <Notice kind="warn" className="mt-3">
            Ваша учётная запись ограничена{viewer.banned.reason ? `: ${viewer.banned.reason}` : ''}
            {viewer.banned.until ? ` (до ${new Date(viewer.banned.until).toLocaleDateString('ru-RU')})` : ''}.
            Читать можно, писать — нет.
          </Notice>
        )}
      </div>
    )
  }

  const registering = mode === 'register'
  return (
    <div className="glass rounded-2xl border border-border p-4">
      <h3 className="font-display text-sm font-bold text-text-primary mb-3">
        {title ?? (registering ? 'Регистрация' : 'Вход в сообщество')}
      </h3>

      <div className="flex gap-1 p-1 rounded-xl bg-white/5 mb-4" role="tablist">
        {(['login', 'register'] as const).map(m => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => { setMode(m); setError('') }}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === m ? 'bg-primary/15 text-primary' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {m === 'login' ? 'Войти' : 'Регистрация'}
          </button>
        ))}
      </div>

      {registering && !registrationOpen ? (
        <Notice kind="warn">Регистрация временно закрыта. Войти могут уже зарегистрированные участники.</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-3" autoComplete="on">
          <label className="block">
            <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">Имя</span>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input
                className="input-base !pl-10"
                value={name}
                onChange={e => setName(e.target.value)}
                autoComplete="username"
                placeholder="Как вас показывать"
                maxLength={LIMITS.NAME_MAX + 8}
                required
              />
            </div>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">Пароль</span>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input
                className="input-base !pl-10"
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete={registering ? 'new-password' : 'current-password'}
                placeholder={registering ? `Не короче ${LIMITS.PASS_MIN} символов` : '••••••••'}
                maxLength={LIMITS.PASS_MAX}
                required
              />
            </div>
          </label>

          {/* Ловушка для спам-ботов: человек не видит это поле, бот его заполняет. */}
          <input
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            name="website"
            value={website}
            onChange={e => setWebsite(e.target.value)}
            className="absolute -left-[9999px] w-0 h-0 opacity-0"
          />

          {registering && (
            <>
              <label className="flex items-start gap-2 text-xs text-text-secondary cursor-pointer select-none">
                <input type="checkbox" checked={accept} onChange={e => setAccept(e.target.checked)} className="mt-0.5 w-4 h-4 accent-primary" />
                <span>
                  Принимаю{' '}
                  <Link href="/community/rules" className="text-primary hover:underline" target="_blank">правила сообщества</Link>
                  {' '}и{' '}
                  <Link href="/privacy" className="text-primary hover:underline" target="_blank">политику конфиденциальности</Link>
                </span>
              </label>
              <p className="text-xs text-text-muted">
                Почта не нужна. Восстановить пароль нельзя — запишите его.
              </p>
            </>
          )}

          {error && <Notice kind="error">{error}</Notice>}

          <button type="submit" disabled={busy || (registering && !accept)} className="btn-primary w-full">
            {busy ? <Spinner /> : registering ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
            {registering ? 'Создать аккаунт' : 'Войти'}
          </button>
        </form>
      )}
    </div>
  )
}
