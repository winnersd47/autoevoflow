'use client'

import React, { useMemo } from 'react'
import type { IndustryDef } from '@/lib/industries/registry'
import type {
  PackCompany, PackEdge, PackEdgeType, PackFamily, PackNode, PackPayload,
} from '@/lib/industries/pack-types'
import { industryIcon } from '../icons'

export interface PackIndex {
  byId: Map<string, PackNode>
  incoming: Map<string, PackEdge[]>
  outgoing: Map<string, PackEdge[]>
  company: Map<string, PackCompany>
  family: Map<string, PackFamily>
  nodesByFamily: Map<string, PackNode[]>
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k)
  if (list) list.push(v)
  else m.set(k, [v])
}

export function indexPack(pack: PackPayload): PackIndex {
  const idx: PackIndex = {
    byId: new Map(pack.nodes.map(n => [n.id, n])),
    incoming: new Map(), outgoing: new Map(),
    company: new Map(pack.companies.map(c => [c.id, c])),
    family: new Map(pack.families.map(f => [f.id, f])),
    nodesByFamily: new Map(),
  }
  for (const e of pack.edges) { push(idx.incoming, e.target, e); push(idx.outgoing, e.source, e) }
  for (const n of pack.nodes) push(idx.nodesByFamily, n.family, n)
  return idx
}

export function usePackIndex(pack: PackPayload | null): PackIndex | null {
  return useMemo(() => (pack ? indexPack(pack) : null), [pack])
}

/** Как называется источник связи для её цели («предшественник» и т.п.). */
export const RELATION_FROM: Record<PackEdgeType, string> = {
  evolves_into: 'Предшественник', variant_of: 'Базовая версия', derived_from: 'Донор', shares_platform: 'Общая платформа',
}
/** Как называется цель связи для её источника. */
export const RELATION_TO: Record<PackEdgeType, string> = {
  evolves_into: 'Следующее поколение', variant_of: 'Вариант', derived_from: 'Производная', shares_platform: 'Общая платформа',
}

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="glass rounded-xl border border-border px-4 py-3">
      <div className="text-xl font-display font-black text-text-primary">{value}</div>
      <div className="text-xs text-text-muted">{label}</div>
    </div>
  )
}

export function ViewHeader({ industry, kicker, title, text, children }: {
  industry: IndustryDef
  kicker: string
  title: string
  text?: string
  children?: React.ReactNode
}) {
  const Icon = industryIcon(industry.icon)
  return (
    <header className="flex items-start gap-4 mb-6">
      <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
        style={{ background: `${industry.accent}22`, border: `1px solid ${industry.accent}44` }}>
        <Icon className="w-6 h-6" style={{ color: industry.accent }} />
      </div>
      <div className="min-w-0 flex-1">
        <span className="text-2xs font-semibold uppercase tracking-[0.2em]" style={{ color: industry.accent }}>{kicker}</span>
        <h1 className="font-display text-2xl md:text-3xl font-black text-text-primary mt-1">{title}</h1>
        {text && <p className="text-sm text-text-secondary mt-1.5 max-w-3xl">{text}</p>}
        {children}
      </div>
    </header>
  )
}

export const verifiedShare = (pack: PackPayload): number =>
  pack.meta.totalCount ? Math.round((100 * pack.meta.verifiedCount) / pack.meta.totalCount) : 0
