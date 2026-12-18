'use client'

import React, { useMemo } from 'react'
import Link from 'next/link'
import { Check, HelpCircle, MessageSquare } from 'lucide-react'
import type { IndustryDef } from '@/lib/industries/registry'
import { Notice, Spinner } from '@/components/community/ui'
import { useIndustry } from '../IndustryContext'
import { usePack } from '../usePack'
import { Paywall } from '../Paywall'
import { ViewHeader, usePackIndex } from './shared'

/** Раздел «Новинки»: пока автоматической ленты новостей для справочника нет — показываем последние поколения из родословной. */
export default function IndustryLatest({ industry }: { industry: IndustryDef }) {
  const { pack, error, loading } = usePack(industry.id)
  const { access } = useIndustry()
  const idx = usePackIndex(pack)

  const recent = useMemo(() => {
    if (!pack || pack.nodes.length === 0) return []
    const maxYear = Math.max(...pack.nodes.map(n => n.year))
    return pack.nodes.filter(n => n.year >= maxYear - 1).sort((a, b) => b.year - a.year || a.label.localeCompare(b.label))
  }, [pack])

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8">
      <ViewHeader
        industry={industry}
        kicker={`НОВИНКИ · ${industry.short.toUpperCase()}`}
        title="Последние поколения"
        text="Самые свежие поколения линеек из родословной справочника."
      />
      <Notice kind="info" className="mb-6">
        Автоматическая лента новостей по этому справочнику подключается: источники и проверка фактов настраиваются так же, как для автомобилей.
        Пока здесь — последние поколения из родословной с пометкой, сверен ли год выхода с источником.
      </Notice>

      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {loading && !pack && <div className="flex justify-center py-16"><Spinner /></div>}

      {pack && (
        <>
          {pack.locked && <Paywall industry={industry} access={access} hidden={pack.meta.totalCount - pack.nodes.length} />}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {recent.map(n => {
              const company = idx?.company.get(n.company)
              const family = idx?.family.get(n.family)
              return (
                <article key={n.id} className="glass rounded-2xl border border-border p-5">
                  <div className="flex items-center gap-2 text-xs text-text-muted">
                    <span className="w-2 h-2 rounded-full" style={{ background: company?.color ?? '#888' }} />
                    {company?.name} · {family?.title} · {n.year}
                  </div>
                  <h2 className="font-display text-lg font-black text-text-primary mt-2">{n.label}</h2>
                  {n.platform && <p className="text-sm text-text-secondary mt-1">{n.platform}</p>}
                  <p className="mt-3 text-xs">
                    {n.verified
                      ? <span className="inline-flex items-center gap-1 text-success"><Check className="w-3.5 h-3.5" /> год сверен с источником</span>
                      : <span className="inline-flex items-center gap-1 text-warning"><HelpCircle className="w-3.5 h-3.5" /> год не проверен автоматически</span>}
                  </p>
                  <div className="flex flex-wrap gap-4 mt-4 text-sm">
                    <Link href={`/evolution?family=${encodeURIComponent(n.family)}`} className="text-primary hover:underline">Родословная</Link>
                    <Link href={`/community/all?model=${encodeURIComponent(n.id)}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                      <MessageSquare className="w-4 h-4" /> Обсудить
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
