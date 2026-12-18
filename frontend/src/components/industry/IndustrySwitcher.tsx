'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, Lock, User } from 'lucide-react'
import type { IndustryWithAccess } from '@/lib/industries/api-types'
import { useIndustry } from './IndustryContext'
import { industryIcon } from './icons'

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

/** Подпись состояния справочника для списка: что с доступом именно у этого зрителя. */
export function chipFor({ def, access }: IndustryWithAccess): { text: string; cls: string; lock: boolean } {
  if (access.reason === 'soon') return { text: 'Скоро', cls: 'text-text-muted', lock: false }
  if (!access.allowed) return { text: 'Подписка', cls: 'text-warning', lock: true }
  if (access.reason === 'trial') return { text: access.until ? `Проба до ${shortDate(access.until)}` : 'Проба', cls: 'text-primary', lock: false }
  if (access.reason === 'subscription') return { text: access.until ? `До ${shortDate(access.until)}` : 'Подписка', cls: 'text-success', lock: false }
  if (access.reason === 'admin') return { text: 'Владелец', cls: 'text-text-muted', lock: false }
  return { text: def.status === 'pilot' ? 'Пилот' : '', cls: 'text-text-muted', lock: false }
}

/** Список справочников: выбор переключает весь сайт. Используется и в выпадающем меню, и в мобильном меню. */
export function IndustryOptions({ onPick }: { onPick?: () => void }) {
  const { industries, active, setActive } = useIndustry()
  return (
    <ul role="listbox" aria-label="Справочник" className="py-1">
      {industries.map(item => {
        const { def, access } = item
        const Icon = industryIcon(def.icon)
        const chip = chipFor(item)
        const disabled = access.reason === 'soon'
        const selected = def.id === active.id
        return (
          <li key={def.id} role="option" aria-selected={selected} aria-disabled={disabled}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => { setActive(def.id); onPick?.() }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors
                ${disabled ? 'opacity-45 cursor-not-allowed' : 'hover:bg-white/5'} ${selected ? 'bg-white/5' : ''}`}
            >
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: `${def.accent}22`, border: `1px solid ${def.accent}44` }}>
                <Icon className="w-4 h-4" style={{ color: def.accent }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-white/90 truncate">{def.short}</span>
                <span className="block text-xs text-white/40 truncate">{def.title}</span>
              </span>
              <span className={`flex items-center gap-1 text-2xs font-semibold whitespace-nowrap ${chip.cls}`}>
                {chip.lock && <Lock className="w-3 h-3" />}
                {chip.text}
              </span>
              {selected && <Check className="w-4 h-4 text-primary shrink-0" aria-label="Выбрано" />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Переключатель справочников в шапке сайта. */
export function IndustrySwitcher() {
  const { active } = useIndustry()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [])

  const Icon = industryIcon(active.icon)
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Справочник: ${active.title}`}
        title="Выбрать справочник"
        className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-all duration-200"
      >
        <Icon className="w-4 h-4" style={{ color: active.accent }} />
        <span className="hidden sm:inline text-sm font-medium text-white/80">{active.short}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full mt-2 w-[22rem] max-w-[92vw] rounded-2xl overflow-hidden border border-white/10 z-50"
            style={{ background: 'rgba(10,10,20,0.97)', backdropFilter: 'blur(20px)', boxShadow: '0 16px 40px rgba(0,0,0,0.6)' }}
          >
            <div className="px-3.5 pt-3 pb-1 text-2xs font-semibold uppercase tracking-[0.2em] text-white/35">Справочник — меняет весь сайт</div>
            <IndustryOptions onPick={() => setOpen(false)} />
            <Link
              href="/directories"
              onClick={() => setOpen(false)}
              className="block px-3.5 py-3 border-t border-white/8 text-xs text-white/50 hover:text-primary transition-colors"
            >
              Все справочники, философия проекта и подписки →
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Вход/аккаунт в шапке для тех, кто не владелец сайта: ведёт на /account (форум и подписки используют один аккаунт). */
export function AccountLink() {
  const { viewer } = useIndustry()
  if (viewer) {
    return (
      <Link
        href="/account"
        className="flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-all duration-200"
        title="Аккаунт и подписки"
      >
        <span className="w-7 h-7 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center text-primary text-xs font-bold">
          {(Array.from(viewer.name)[0] ?? 'U').toUpperCase()}
        </span>
        <span className="hidden lg:inline text-sm text-white/80 max-w-[8rem] truncate">{viewer.name}</span>
      </Link>
    )
  }
  return (
    <Link
      href="/account"
      className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#00d4ff] text-black
        hover:bg-[#00e8ff] hover:shadow-[0_0_16px_rgba(0,212,255,0.4)] transition-all duration-200 active:scale-[0.97]"
    >
      <User className="w-4 h-4" />
      Войти
    </Link>
  )
}
