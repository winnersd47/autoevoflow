'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check, ChevronRight, ExternalLink, HelpCircle, Lock, MessageSquare, X } from 'lucide-react'
import { termsOf, type IndustryDef, type IndustryTerms } from '@/lib/industries/registry'
import type { PackEdgeType, PackFamily, PackNode } from '@/lib/industries/pack-types'
import { Notice, Spinner, plural } from '@/components/community/ui'
import { useIndustry } from '../IndustryContext'
import { usePack } from '../usePack'
import { Paywall } from '../Paywall'
import { Stat, ViewHeader, usePackIndex, verifiedShare, type PackIndex } from './shared'

function Connector({ type }: { type: PackEdgeType | null }) {
  return (
    <div className="flex items-center text-text-muted shrink-0 px-0.5" aria-hidden>
      {type === 'variant_of' ? <span className="text-sm">⇢</span> : type ? <ChevronRight className="w-4 h-4" /> : <span className="text-xs">·</span>}
    </div>
  )
}

function NodeCard({ node, prev, idx, selected, onSelect }: {
  node: PackNode
  prev: PackNode | null
  idx: PackIndex
  selected: boolean
  onSelect: (id: string) => void
}) {
  const incoming = idx.incoming.get(node.id) ?? []
  const isVariant = incoming.some(e => e.type === 'variant_of')
  const first = incoming[0]
  const fromElsewhere = first && (!prev || first.source !== prev.id) ? idx.byId.get(first.source) : null
  return (
    <button
      type="button"
      onClick={() => onSelect(node.id)}
      aria-pressed={selected}
      className={`min-w-[9.5rem] max-w-[11rem] text-left rounded-xl border p-3 transition-colors flex flex-col
        ${selected ? 'border-primary bg-primary/10' : 'border-border bg-white/5 hover:bg-white/10'}`}
    >
      <span className="text-xs text-text-muted">{node.year}</span>
      {node.yearLabel && <span className="text-2xs text-text-muted leading-tight">{node.yearLabel}</span>}
      <span className="font-semibold text-sm text-text-primary leading-snug">{node.label}</span>
      {node.platform && <span className="mt-1 text-2xs text-text-secondary">{node.platform}</span>}
      <span className="mt-auto pt-2 flex items-center gap-1.5 flex-wrap text-2xs">
        {node.verified
          ? <span className="inline-flex items-center gap-1 text-success"><Check className="w-3 h-3" />сверено</span>
          : <span className="inline-flex items-center gap-1 text-warning"><HelpCircle className="w-3 h-3" />не проверено</span>}
        {isVariant && <span className="badge-surface">вариант</span>}
      </span>
      {fromElsewhere && <span className="mt-1 text-2xs text-text-muted">← от {fromElsewhere.label}</span>}
    </button>
  )
}

function FamilyRow({ family, idx, terms, selectedId, onSelect }: {
  family: PackFamily
  idx: PackIndex
  terms: IndustryTerms
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const nodes = idx.nodesByFamily.get(family.id) ?? []
  const company = idx.company.get(family.company)
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  return (
    <section className="glass rounded-2xl border border-border p-4" aria-label={`${company?.name ?? ''} ${family.title}`}>
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: company?.color ?? '#888' }} />
        <h2 className="font-display text-sm font-bold text-text-primary">
          {terms.companyInFamilyTitle ? `${company?.name ?? ''} ${family.title}` : family.title}
        </h2>
        <span className="text-xs text-text-muted">
          {!terms.companyInFamilyTitle && company ? `· ${company.name} ` : ''}· {family.nodeCount} {plural(family.nodeCount, terms.node)}
          {first && last ? ` · ${first.year}–${last.year}` : ''}
        </span>
      </div>
      {nodes.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-text-muted py-3">
          <Lock className="w-4 h-4" /> {family.nodeCount} {plural(family.nodeCount, terms.node)} — по подписке
        </div>
      ) : (
        <div className="flex items-stretch gap-1 overflow-x-auto pb-2">
          {nodes.map((n, i) => {
            const prev = i > 0 ? nodes[i - 1] ?? null : null
            const link = prev ? (idx.incoming.get(n.id) ?? []).find(e => e.source === prev.id) : undefined
            return (
              <React.Fragment key={n.id}>
                {i > 0 && <Connector type={link ? link.type : null} />}
                <NodeCard node={n} prev={prev} idx={idx} selected={n.id === selectedId} onSelect={onSelect} />
              </React.Fragment>
            )
          })}
        </div>
      )}
    </section>
  )
}

function Detail({ node, idx, terms, onSelect, onClose }: {
  node: PackNode
  idx: PackIndex
  terms: IndustryTerms
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const incoming = idx.incoming.get(node.id) ?? []
  const outgoing = idx.outgoing.get(node.id) ?? []
  const family = idx.family.get(node.family)
  const company = idx.company.get(node.company)
  const rel = (id: string, label: string, type: PackEdgeType, dir: 'in' | 'out') => {
    const other = idx.byId.get(id)
    if (!other) return null
    return (
      <li key={`${dir}-${id}-${type}`} className="text-sm">
        <span className="text-text-muted">{label}: </span>
        <button className="text-primary hover:underline" onClick={() => onSelect(other.id)}>{other.label}</button>
        <span className="text-text-muted"> ({other.year})</span>
      </li>
    )
  }
  return (
    <aside className="glass rounded-2xl border border-primary/25 p-5" aria-label={terms.nodeDetails}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-black text-text-primary">{node.label}</h3>
          <p className="text-xs text-text-muted mt-0.5">{company?.name} · {family?.title} · {node.year}{node.yearLabel ? ` (${node.yearLabel})` : ''}</p>
        </div>
        <button onClick={onClose} className="text-text-muted hover:text-text-primary" aria-label="Закрыть"><X className="w-4 h-4" /></button>
      </div>
      {node.platform && <p className="text-sm text-text-secondary mt-3">{terms.platform}: <span className="text-text-primary">{node.platform}</span></p>}
      {node.note && <p className="text-sm text-text-secondary mt-2">{node.note}</p>}
      {(incoming.length > 0 || outgoing.length > 0) && (
        <ul className="mt-3 space-y-1">
          {incoming.map(e => rel(e.source, terms.relationFrom[e.type], e.type, 'in'))}
          {outgoing.map(e => rel(e.target, terms.relationTo[e.type], e.type, 'out'))}
        </ul>
      )}
      <div className="mt-4 pt-4 border-t border-border space-y-2 text-sm">
        {node.verified
          ? <p className="text-success inline-flex items-center gap-1.5"><Check className="w-4 h-4" /> {terms.yearVerified}</p>
          : <p className="text-warning inline-flex items-center gap-1.5"><HelpCircle className="w-4 h-4" /> Не проверено автоматически: {node.verifyNote}</p>}
        <div className="flex flex-wrap gap-3">
          {node.wiki && (
            <a href={node.wiki.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
              <ExternalLink className="w-4 h-4" /> Wikipedia: {node.wiki.title}
            </a>
          )}
          <Link href={`/community/all?model=${encodeURIComponent(node.id)}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
            <MessageSquare className="w-4 h-4" /> Обсудить в сообществе
          </Link>
        </div>
      </div>
    </aside>
  )
}

/** Раздел «Эволюция» для не-автомобильного справочника: цепочки поколений по семействам, связи, источники. */
export default function IndustryEvolution({ industry }: { industry: IndustryDef }) {
  const { pack, error, loading } = usePack(industry.id)
  const { access } = useIndustry()
  const terms = termsOf(industry)
  const idx = usePackIndex(pack)
  const sp = useSearchParams()
  const company = sp.get('company')
  const familyParam = sp.get('family')
  const [category, setCategory] = useState('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const families = useMemo(() => {
    if (!pack) return []
    return pack.families.filter(f =>
      (category === 'all' || f.category === category) && (!company || f.company === company) && (!familyParam || f.id === familyParam))
  }, [pack, category, company, familyParam])

  const selected = selectedId && idx ? idx.byId.get(selectedId) ?? null : null
  const filterName = company ? idx?.company.get(company)?.name : familyParam ? idx?.family.get(familyParam)?.title : null

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8">
      <ViewHeader industry={industry} kicker={`ЭВОЛЮЦИЯ · ${industry.short.toUpperCase()}`} title={industry.title} text={industry.lineage} />

      {error && <Notice kind="error" className="mb-4">{error}</Notice>}
      {loading && !pack && <div className="flex justify-center py-16"><Spinner /></div>}

      {pack && (
        <>
          {pack.locked && <Paywall industry={industry} access={access} hidden={pack.meta.totalCount - pack.nodes.length} />}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <Stat label={terms.nodesStat} value={pack.meta.totalCount} />
            <Stat label={terms.familiesStat} value={pack.families.length} />
            <Stat label={terms.companiesStat} value={pack.companies.length} />
            <Stat label="сверено с источником" value={`${verifiedShare(pack)}%`} />
          </div>

          <div className="flex flex-wrap items-center gap-2 mb-5" role="tablist" aria-label="Категории">
            {[{ id: 'all', title: 'Все' }, ...pack.categories].map(c => (
              <button
                key={c.id}
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                  category === c.id ? 'bg-primary/15 border-primary/40 text-primary' : 'border-border text-text-secondary hover:bg-white/5'}`}
              >
                {c.title}
              </button>
            ))}
            {filterName && (
              <Link href="/evolution" className="ml-auto inline-flex items-center gap-1.5 badge-surface hover:bg-white/10">
                Фильтр: {filterName} <X className="w-3 h-3" />
              </Link>
            )}
          </div>

          <div className="space-y-4">
            {families.length === 0 && <Notice kind="info">В этой категории пока ничего нет.</Notice>}
            {families.map(f => (
              <FamilyRow key={f.id} family={f} idx={idx!} terms={terms} selectedId={selectedId} onSelect={setSelectedId} />
            ))}
          </div>

          {selected && idx && (
            <div className="mt-6 sticky bottom-4 z-10">
              <Detail node={selected} idx={idx} terms={terms} onSelect={setSelectedId} onClose={() => setSelectedId(null)} />
            </div>
          )}

          <p className="text-xs text-text-muted mt-8">{pack.meta.notes}</p>
        </>
      )}
    </div>
  )
}
