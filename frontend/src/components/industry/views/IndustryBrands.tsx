'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { IndustryDef } from '@/lib/industries/registry'
import { Notice, Spinner, plural } from '@/components/community/ui'
import { useIndustry } from '../IndustryContext'
import { usePack } from '../usePack'
import { Paywall } from '../Paywall'
import { ViewHeader } from './shared'

/** Раздел «Производители» для не-автомобильного справочника: компании, их линейки и число поколений. */
export default function IndustryBrands({ industry }: { industry: IndustryDef }) {
  const { pack, error, loading } = usePack(industry.id)
  const { access } = useIndustry()

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8">
      <ViewHeader
        industry={industry}
        kicker={`ПРОИЗВОДИТЕЛИ · ${industry.short.toUpperCase()}`}
        title="Кто выпускает и какие у них линейки"
        text="Компании этого справочника, их семейства изделий и число поколений. Откройте родословную компании, чтобы увидеть, что от чего произошло."
      />
      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {loading && !pack && <div className="flex justify-center py-16"><Spinner /></div>}

      {pack && (
        <>
          {pack.locked && <Paywall industry={industry} access={access} hidden={pack.meta.totalCount - pack.nodes.length} />}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {pack.companies.map(c => {
              const fams = pack.families.filter(f => f.company === c.id)
              const total = fams.reduce((s, f) => s + f.nodeCount, 0)
              const years = pack.nodes.filter(n => n.company === c.id).map(n => n.year)
              const range = years.length ? `${Math.min(...years)}–${Math.max(...years)}` : '—'
              return (
                <Link key={c.id} href={`/evolution?company=${c.id}`} className="card-hover p-5 block">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl flex items-center justify-center font-display font-black"
                      style={{ background: `${c.color}22`, border: `1px solid ${c.color}55`, color: c.color }}>
                      {c.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <h2 className="font-semibold text-text-primary">{c.name}</h2>
                      <p className="text-xs text-text-muted">{c.country}</p>
                    </div>
                  </div>
                  <p className="text-sm text-text-secondary mt-3">{fams.map(f => f.title).join(' · ')}</p>
                  <p className="text-xs text-text-muted mt-2">
                    {total} {plural(total, ['поколение', 'поколения', 'поколений'])} · {range}
                  </p>
                  <span className="inline-flex items-center gap-1.5 text-sm text-primary mt-3">
                    Родословная <ArrowRight className="w-4 h-4" />
                  </span>
                </Link>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
