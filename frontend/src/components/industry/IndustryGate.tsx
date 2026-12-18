'use client'

import React, { Suspense } from 'react'
import { DEFAULT_INDUSTRY, type IndustryDef, type SectionKey } from '@/lib/industries/registry'
import { Spinner } from '@/components/community/ui'
import { useIndustry } from './IndustryContext'
import ComingSoon from './views/ComingSoon'
import IndustryBrands from './views/IndustryBrands'
import IndustryEvolution from './views/IndustryEvolution'
import IndustryHome from './views/IndustryHome'
import IndustryLatest from './views/IndustryLatest'
import IndustrySearch from './views/IndustrySearch'

function Section({ section, industry }: { section: SectionKey; industry: IndustryDef }) {
  if (!industry.sections.includes(section)) return <ComingSoon section={section} industry={industry} />
  switch (section) {
    case 'home': return <IndustryHome industry={industry} />
    case 'evolution': return <IndustryEvolution industry={industry} />
    case 'brands': return <IndustryBrands industry={industry} />
    case 'latest': return <IndustryLatest industry={industry} />
    case 'search': return <IndustrySearch industry={industry} />
    default: return <ComingSoon section={section} industry={industry} />
  }
}

/**
 * Обёртка раздела сайта. Автомобили (справочник по умолчанию) — существующая страница как есть (children);
 * любой другой справочник — своё представление этого раздела либо честное «подключается».
 * Используется в layout.tsx каждого раздела и на главной — коды самих страниц не меняются.
 */
export function IndustryGate({ section, children }: { section: SectionKey; children: React.ReactNode }) {
  const { active } = useIndustry()
  if (active.id === DEFAULT_INDUSTRY) return <>{children}</>
  return (
    <Suspense fallback={<div className="flex justify-center py-24"><Spinner /></div>}>
      <Section section={section} industry={active} />
    </Suspense>
  )
}
