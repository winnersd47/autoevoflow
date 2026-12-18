'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { DEFAULT_INDUSTRY, sectionTitle, type IndustryDef, type SectionKey } from '@/lib/industries/registry'
import { useIndustry } from '../IndustryContext'
import { industryIcon } from '../icons'

const SECTION_HREF: Record<SectionKey, string> = {
  home: '/', brands: '/brands', evolution: '/evolution', latest: '/latest', search: '/search',
  compare: '/compare', reels: '/reels', ask: '/ask', community: '/community',
}

/** Раздел ещё не подключён для выбранного справочника: честно говорим об этом и показываем, что уже работает. */
export default function ComingSoon({ section, industry }: { section: SectionKey; industry: IndustryDef }) {
  const { setActive } = useIndustry()
  const Icon = industryIcon(industry.icon)
  return (
    <div className="max-w-2xl mx-auto px-4 md:px-6 py-16 text-center">
      <div className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center"
        style={{ background: `${industry.accent}22`, border: `1px solid ${industry.accent}44` }}>
        <Icon className="w-8 h-8" style={{ color: industry.accent }} />
      </div>
      <span className="section-label block mb-3">ПОДКЛЮЧАЕТСЯ</span>
      <h1 className="font-display text-2xl font-black text-text-primary mb-3">
        Раздел «{sectionTitle(industry, section)}» для справочника «{industry.short}» пока недоступен
      </h1>
      <p className="text-sm text-text-secondary mb-6">
        Сейчас для этого справочника работают: {industry.sections.map(s => sectionTitle(industry, s)).join(', ') || 'ничего'}.
        Остальные разделы подключаются по мере того, как появляются данные и проверенные источники.
      </p>
      <div className="flex flex-wrap justify-center gap-3 mb-8">
        {industry.sections.filter(s => s !== section && s !== 'home').map(s => (
          <Link key={s} href={SECTION_HREF[s]} className="btn-secondary">{sectionTitle(industry, s)}</Link>
        ))}
      </div>
      <button className="btn-ghost" onClick={() => setActive(DEFAULT_INDUSTRY)}>
        Вернуться к автомобилям <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  )
}
