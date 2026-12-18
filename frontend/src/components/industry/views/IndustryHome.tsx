'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { termsOf, type IndustryDef } from '@/lib/industries/registry'
import { Notice, Spinner } from '@/components/community/ui'
import { useIndustry } from '../IndustryContext'
import { usePack } from '../usePack'
import { Paywall } from '../Paywall'
import { Stat, ViewHeader, verifiedShare } from './shared'

const stepsFor = (sources: string, nodes: string) => [
  ['Источники', sources],
  [nodes, 'что от чего произошло'],
  ['Проверка фактов', 'год и источник у каждого узла'],
  ['Новости и разборы', 'только подтверждённое'],
  ['Сообщество', 'читатели поправляют граф'],
] as const

/** Главная страница выбранного не-автомобильного справочника. */
export default function IndustryHome({ industry }: { industry: IndustryDef }) {
  const { pack, error, loading } = usePack(industry.id)
  const { access } = useIndustry()
  const terms = termsOf(industry)

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-10">
      <ViewHeader industry={industry} kicker={`СПРАВОЧНИК · ${industry.short.toUpperCase()}`} title={industry.title} text={industry.tagline}>
        <div className="flex flex-wrap gap-3 mt-5">
          <Link href="/evolution" className="btn-primary">Родословная <ArrowRight className="w-4 h-4" /></Link>
          <Link href="/brands" className="btn-secondary">{terms.brandsNav}</Link>
          <Link href="/community" className="btn-ghost">Сообщество</Link>
          <Link href="/directories" className="btn-ghost">Все справочники</Link>
        </div>
      </ViewHeader>

      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {loading && !pack && <div className="flex justify-center py-10"><Spinner /></div>}

      {pack && (
        <>
          {pack.locked && <Paywall industry={industry} access={access} hidden={pack.meta.totalCount - pack.nodes.length} />}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
            <Stat label={terms.nodesStat} value={pack.meta.totalCount} />
            <Stat label={terms.familiesStat} value={pack.families.length} />
            <Stat label={terms.companiesStat} value={pack.companies.length} />
            <Stat label="сверено с источником" value={`${verifiedShare(pack)}%`} />
          </div>
        </>
      )}

      <section className="glass rounded-2xl border border-border p-5 mb-6" aria-label="Почему этот справочник">
        <h2 className="font-display text-sm font-bold text-text-primary mb-2">Почему этот справочник</h2>
        <p className="text-sm text-text-secondary">{industry.why}</p>
        {industry.trend && (
          <>
            <p className="text-sm text-text-secondary mt-3">{industry.trend.text}</p>
            <ul className="mt-2 space-y-1">
              {industry.trend.sources.map(s => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                    <ExternalLink className="w-3.5 h-3.5" /> {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-label="Как это работает">
        <h2 className="font-display text-sm font-bold text-text-primary mb-3">Как это работает: справочник обновляется автоматически</h2>
        <ol className="grid sm:grid-cols-5 gap-3">
          {stepsFor(terms.stepSources, terms.stepNodes).map(([title, text], i) => (
            <li key={title} className="glass rounded-xl border border-border p-4">
              <span className="text-2xs font-semibold text-primary">ШАГ {i + 1}</span>
              <div className="font-semibold text-sm text-text-primary mt-1">{title}</div>
              <div className="text-xs text-text-muted mt-1">{text}</div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
