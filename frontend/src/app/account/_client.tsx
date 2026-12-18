'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Lock, Sparkles } from 'lucide-react'
import { TRIAL_DAYS } from '@/lib/industries/registry'
import { REASON_LABELS } from '@/lib/industries/access'
import { useViewer } from '@/components/community/api'
import { AuthCard } from '@/components/community/AuthCard'
import { Notice, Spinner } from '@/components/community/ui'
import { useIndustry } from '@/components/industry/IndustryContext'
import { chipFor } from '@/components/industry/IndustrySwitcher'
import { industryIcon } from '@/components/industry/icons'

const GRANT_SOURCE: Record<string, string> = { trial: 'пробный период', grant: 'выдан владельцем', payment: 'оплата' }

export default function AccountClient() {
  const router = useRouter()
  const sp = useSearchParams()
  const next = sp.get('next')
  const { viewer, registrationOpen, loading, refresh: refreshViewer } = useViewer()
  const { industries, grants, setActive, refresh: refreshIndustries } = useIndustry()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const afterAuth = async () => { await Promise.all([refreshViewer(), refreshIndustries()]) }

  // Пришли с платного раздела (?next=…): после входа возвращаем обратно. Только относительные адреса своего сайта.
  useEffect(() => {
    if (viewer && next && next.startsWith('/') && !next.startsWith('//')) router.replace(next)
  }, [viewer, next, router])

  async function startTrial(id: string) {
    setBusyId(id)
    setError('')
    try {
      const res = await fetch(`/api/industries/${id}/trial`, { method: 'POST', credentials: 'same-origin' })
      const data: unknown = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string })?.error || 'Не удалось начать пробный период.')
      await refreshIndustries()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка')
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <div className="flex justify-center py-24"><Spinner /></div>

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-6 py-10">
      <span className="section-label block mb-3">АККАУНТ</span>
      <h1 className="font-display text-3xl font-black text-text-primary mb-2">Аккаунт и подписки</h1>
      <p className="text-sm text-text-secondary max-w-2xl mb-8">
        Один аккаунт для форума и платных справочников. Почта не нужна — только имя и пароль.
      </p>

      <div className="grid lg:grid-cols-[340px_1fr] gap-6 items-start">
        <div className="space-y-3">
          <AuthCard viewer={viewer} registrationOpen={registrationOpen} onChange={afterAuth} />
          {!viewer && (
            <Notice kind="info">
              Новый справочник открывается пробным периодом на {TRIAL_DAYS} дней — без оплаты. Для него нужен аккаунт.
            </Notice>
          )}
          <p className="text-xs text-text-muted">
            Владелец сайта? Войдите через <Link href="/login" className="text-primary hover:underline">/login</Link> — все справочники открыты автоматически.
          </p>
        </div>

        <section aria-label="Доступ к справочникам" className="space-y-3">
          <h2 className="font-display text-sm font-bold text-text-primary">Доступ к справочникам</h2>
          {error && <Notice kind="error">{error}</Notice>}
          {industries.map(item => {
            const { def, access } = item
            const Icon = industryIcon(def.icon)
            const chip = chipFor(item)
            const connected = access.reason !== 'soon'
            return (
              <div key={def.id} className="glass rounded-2xl border border-border p-4 flex items-center gap-4 flex-wrap">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: `${def.accent}22`, border: `1px solid ${def.accent}44` }}>
                  <Icon className="w-5 h-5" style={{ color: def.accent }} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-text-primary">{def.title}</div>
                  <div className={`text-xs mt-0.5 inline-flex items-center gap-1 ${chip.cls}`}>
                    {chip.lock && <Lock className="w-3 h-3" />}
                    {REASON_LABELS[access.reason]}
                    {access.allowed && access.until ? ` · до ${new Date(access.until).toLocaleDateString('ru-RU')}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {connected && access.allowed && (
                    <button className="btn-secondary !py-2" onClick={() => { setActive(def.id); router.push('/evolution') }}>Открыть</button>
                  )}
                  {connected && !access.allowed && viewer && access.trial.available && (
                    <button className="btn-primary !py-2" disabled={busyId === def.id} onClick={() => void startTrial(def.id)}>
                      {busyId === def.id ? <Spinner /> : <Sparkles className="w-4 h-4" />} Попробовать {TRIAL_DAYS} дней
                    </button>
                  )}
                  {connected && !access.allowed && !viewer && (
                    <span className="text-xs text-text-muted">Войдите, чтобы попробовать</span>
                  )}
                  {connected && !access.allowed && viewer && !access.trial.available && (
                    <span className="text-xs text-text-muted">Пробный период использован</span>
                  )}
                  {!connected && <span className="text-xs text-text-muted">Скоро</span>}
                </div>
              </div>
            )
          })}

          <div className="glass rounded-2xl border border-border p-5 mt-6">
            <h3 className="font-display text-sm font-bold text-text-primary mb-2">Как получить платный доступ</h3>
            <ul className="text-sm text-text-secondary space-y-1.5 list-disc pl-5">
              <li>Пробный период — {TRIAL_DAYS} дней на каждый справочник, сразу после входа, без оплаты.</li>
              <li>Подписка на один справочник или на все — оплата ещё не подключена. Пока доступ выдаёт владелец проекта: напишите в канале <Link href="/community/site" className="text-primary hover:underline">«Идеи и ошибки сайта»</Link>.</li>
            </ul>
          </div>

          {viewer && grants.length > 0 && (
            <div className="glass rounded-2xl border border-border p-5">
              <h3 className="font-display text-sm font-bold text-text-primary mb-2">История доступа</h3>
              <ul className="text-sm text-text-secondary space-y-1">
                {grants.map((g, i) => (
                  <li key={`${g.industry}-${g.at}-${i}`}>
                    {g.industry === '*' ? 'Все справочники' : industries.find(x => x.def.id === g.industry)?.def.short ?? g.industry}
                    {' — '}{GRANT_SOURCE[g.source] ?? g.source}
                    {g.until ? `, до ${new Date(g.until).toLocaleDateString('ru-RU')}` : ', бессрочно'}
                    {g.active ? '' : ' (закончился)'}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
