'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Lock, Sparkles } from 'lucide-react'
import { TRIAL_DAYS, type IndustryDef } from '@/lib/industries/registry'
import type { IndustryAccessInfo } from '@/lib/industries/access'
import { Notice, Spinner, plural } from '@/components/community/ui'
import { useIndustry } from './IndustryContext'

/** Баннер «нужна подписка»: что видно сейчас (превью), что откроется, как получить доступ. */
export function Paywall({ industry, access, hidden }: { industry: IndustryDef; access: IndustryAccessInfo; hidden: number }) {
  const { viewer, refresh } = useIndustry()
  const pathname = usePathname()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function startTrial() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/industries/${industry.id}/trial`, { method: 'POST', credentials: 'same-origin' })
      const data: unknown = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string })?.error || 'Не удалось начать пробный период.')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка')
    } finally {
      setBusy(false)
    }
  }

  const trial = access.trial
  return (
    <div className="glass-primary rounded-2xl p-5 mb-6" role="region" aria-label="Нужна подписка">
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold text-text-primary">
            «{industry.title}» — по подписке
          </h2>
          <p className="text-sm text-text-secondary mt-1">
            Сейчас вам доступно превью — одно семейство целиком.
            {hidden > 0 && <> Ещё {hidden} {plural(hidden, ['поколение', 'поколения', 'поколений'])} и все остальные линейки откроются с доступом.</>}
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-4">
            {!viewer && (
              <Link href={`/account?next=${encodeURIComponent(pathname)}`} className="btn-primary">
                <Sparkles className="w-4 h-4" /> Войти и попробовать {TRIAL_DAYS} дней
              </Link>
            )}
            {viewer && trial.available && (
              <button className="btn-primary" disabled={busy} onClick={() => void startTrial()}>
                {busy ? <Spinner /> : <Sparkles className="w-4 h-4" />} Попробовать {TRIAL_DAYS} дней бесплатно
              </button>
            )}
            <Link href="/account" className="btn-ghost">Подписки и доступ</Link>
          </div>

          {viewer && !trial.available && (
            <Notice kind="info" className="mt-4">
              Пробный период по этому справочнику уже использован{trial.usedAt ? ` (${new Date(trial.usedAt).toLocaleDateString('ru-RU')})` : ''}.
              Оформление подписки появится позже; пока доступ выдаёт владелец проекта — напишите в канале{' '}
              <Link href="/community/site" className="underline">«Идеи и ошибки сайта»</Link>.
            </Notice>
          )}
          {error && <Notice kind="error" className="mt-4">{error}</Notice>}
        </div>
      </div>
    </div>
  )
}
