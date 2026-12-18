'use client'

import React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, ExternalLink, Lock } from 'lucide-react'
import { sectionTitle, STATUS_LABELS } from '@/lib/industries/registry'
import { useIndustry } from '@/components/industry/IndustryContext'
import { chipFor } from '@/components/industry/IndustrySwitcher'
import { industryIcon } from '@/components/industry/icons'

const PRINCIPLES = [
  ['Эволюция, а не каталог', 'У каждой модели, изделия или породы есть предки, потомки и родня. Главное — не список, а связи происхождения между поколениями и этапами.'],
  ['Автоматически', 'Сбор источников, привязка новостей к объектам справочника, проверка и публикация идут без ручной работы. Человек разбирает только исключения.'],
  ['Только проверенное', 'В граф и в тексты попадает лишь то, что подтверждено источником. Год, цифра или «первый в мире» без источника — не публикуются.'],
  ['Справочник — это пакет', 'Общее ядро (граф, проверка фактов, публикация, сообщество) и пакет справочника: схема объектов, источники и единицы измерения.'],
] as const

const LOOP = ['Источники', 'Изделия и связи', 'Проверка фактов', 'Новости и исследования', 'Сообщество поправляет граф'] as const

const WAVE_TITLES: Record<number, string> = { 0: 'Основа', 1: 'Первая волна', 2: 'Вторая волна', 3: 'Третья волна' }

export default function IndustriesClient() {
  const router = useRouter()
  const { industries, active, setActive } = useIndustry()
  const waves = [0, 1, 2, 3].map(w => ({ w, items: industries.filter(i => i.def.wave === w) })).filter(g => g.items.length > 0)

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-10">
      <header className="mb-10 max-w-3xl">
        <span className="section-label block mb-3">ФИЛОСОФИЯ ПРОЕКТА</span>
        <h1 className="font-display text-3xl md:text-4xl font-black text-text-primary mb-4">
          Автоматические <span className="text-primary">справочники</span> эволюции
        </h1>
        <p className="text-text-secondary">
          Справочник здесь — не список, а родословная: у каждой модели, изделия или породы есть предки, потомки и родня.
          AutoEvoFlow автоматически собирает эту родословную из открытых источников, держит её живой и принимает в неё
          только то, что подтверждено источником. Автомобили — первый справочник; дальше — те направления, где поколения,
          платформы и поток новинок видны так же ясно.
        </p>
      </header>

      <section aria-label="Принципы" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        {PRINCIPLES.map(([title, text]) => (
          <div key={title} className="glass rounded-2xl border border-border p-5">
            <h2 className="font-semibold text-text-primary mb-2">{title}</h2>
            <p className="text-sm text-text-secondary">{text}</p>
          </div>
        ))}
      </section>

      <section aria-label="Цикл" className="mb-12">
        <h2 className="font-display text-sm font-bold text-text-primary mb-3">Как устроена система</h2>
        <ol className="flex flex-wrap items-center gap-2">
          {LOOP.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              <span className="glass rounded-lg border border-border px-3.5 py-2 text-sm text-text-primary">{s}</span>
              {i < LOOP.length - 1 && <ArrowRight className="w-4 h-4 text-text-muted" aria-hidden />}
            </li>
          ))}
        </ol>
      </section>

      {waves.map(({ w, items }) => (
        <section key={w} className="mb-10" aria-label={WAVE_TITLES[w]}>
          <h2 className="font-display text-sm font-bold text-text-primary mb-4">{WAVE_TITLES[w]}</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {items.map(item => {
              const { def, access } = item
              const Icon = industryIcon(def.icon)
              const chip = chipFor(item)
              const canOpen = access.reason !== 'soon'
              return (
                <article key={def.id} id={def.id}
                  className={`glass rounded-2xl border p-5 ${def.id === active.id ? 'border-primary/40' : 'border-border'}`}>
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: `${def.accent}22`, border: `1px solid ${def.accent}44` }}>
                      <Icon className="w-6 h-6" style={{ color: def.accent }} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-text-primary">{def.title}</h3>
                        <span className="badge-surface">{STATUS_LABELS[def.status]}</span>
                        <span className="badge-surface">{def.access === 'public' ? 'Открыта всем' : 'По подписке'}</span>
                      </div>
                      <p className="text-sm text-text-secondary mt-2">{def.tagline}</p>
                      <p className="text-xs text-text-muted mt-2"><span className="text-text-secondary">Что здесь «эволюция»:</span> {def.lineage}</p>
                      {def.trend && (
                        <div className="mt-3 p-3 rounded-xl bg-white/5">
                          <p className="text-xs text-text-secondary">{def.trend.text}</p>
                          <ul className="mt-1.5 space-y-0.5">
                            {def.trend.sources.map(s => (
                              <li key={s.url}>
                                <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-2xs text-primary hover:underline">
                                  <ExternalLink className="w-3 h-3" /> {s.title}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {def.sections.length > 0 && (
                        <p className="text-xs text-text-muted mt-3">Работают разделы: {def.sections.map(s => sectionTitle(def, s)).join(', ')}.</p>
                      )}
                      <div className="flex items-center gap-3 mt-4 flex-wrap">
                        {canOpen ? (
                          <button className="btn-secondary !py-2" onClick={() => { setActive(def.id); router.push('/evolution') }}>
                            {def.id === active.id ? 'Открыта сейчас' : 'Открыть'}
                          </button>
                        ) : (
                          <span className="text-sm text-text-muted">Подключается {w === 1 ? 'в первой' : w === 2 ? 'во второй' : 'в третьей'} волне</span>
                        )}
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${chip.cls}`}>
                          {chip.lock && <Lock className="w-3 h-3" />}{chip.text}
                        </span>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ))}

      <p className="text-sm text-text-muted">
        Доступ к платным справочникам — в <Link href="/account" className="text-primary hover:underline">аккаунте</Link>.
        Обсуждения по справочникам — в <Link href="/community" className="text-primary hover:underline">сообществе</Link>.
      </p>
    </div>
  )
}
