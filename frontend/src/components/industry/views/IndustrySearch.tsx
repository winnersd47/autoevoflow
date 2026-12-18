'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import type { IndustryDef } from '@/lib/industries/registry'
import { Notice, Spinner } from '@/components/community/ui'
import { useIndustry } from '../IndustryContext'
import { usePack } from '../usePack'
import { Paywall } from '../Paywall'
import { ViewHeader, usePackIndex } from './shared'

/** Раздел «Поиск» для не-автомобильного справочника: поиск по названию, компании, платформе и году. */
export default function IndustrySearch({ industry }: { industry: IndustryDef }) {
  const { pack, error, loading } = usePack(industry.id)
  const { access } = useIndustry()
  const idx = usePackIndex(pack)
  const [q, setQ] = useState('')

  const results = useMemo(() => {
    if (!pack || !idx) return []
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return []
    return pack.nodes
      .filter(n => {
        const hay = `${n.label} ${idx.company.get(n.company)?.name ?? ''} ${idx.family.get(n.family)?.title ?? ''} ${n.platform ?? ''} ${n.year}`.toLowerCase()
        return tokens.every(t => hay.includes(t))
      })
      .slice(0, 60)
  }, [pack, idx, q])

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-8">
      <ViewHeader
        industry={industry}
        kicker={`ПОИСК · ${industry.short.toUpperCase()}`}
        title="Найти поколение"
        text="Название, компания, платформа или год: например «RTX 40», «Apple M3», «2019»."
      />
      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {loading && !pack && <div className="flex justify-center py-16"><Spinner /></div>}

      {pack && (
        <>
          {pack.locked && <Paywall industry={industry} access={access} hidden={pack.meta.totalCount - pack.nodes.length} />}
          <div className="relative mb-5">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              className="input-base !pl-11"
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Что ищем?"
              aria-label="Поиск по родословной справочника"
              autoFocus
            />
          </div>
          {q.trim() && results.length === 0 && <Notice kind="info">Ничего не нашли{pack.locked ? ' — в превью доступна только часть данных' : ''}.</Notice>}
          <ul className="space-y-2">
            {results.map(n => {
              const company = idx?.company.get(n.company)
              return (
                <li key={n.id}>
                  <Link href={`/evolution?family=${encodeURIComponent(n.family)}`} className="card-hover flex items-center gap-4 p-4">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: company?.color ?? '#888' }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-text-primary">{n.label}</span>
                      <span className="block text-xs text-text-muted">{company?.name} · {idx?.family.get(n.family)?.title}{n.platform ? ` · ${n.platform}` : ''}</span>
                    </span>
                    <span className="text-sm text-text-secondary">{n.year}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
