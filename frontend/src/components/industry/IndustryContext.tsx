'use client'

// Выбранный справочник и доступ к нему — на уровне всего сайта.
// Источник правды о том, что за справочники и кому что открыто, — сервер (/api/industries); до его ответа зритель считается гостем.
// Выбор сохраняется в браузере (localStorage) и может быть задан ссылкой: любой адрес + ?industry=electronics.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { IndustriesResponse, IndustryWithAccess } from '@/lib/industries/api-types'
import { DEFAULT_INDUSTRY, INDUSTRIES, getIndustry, isConnected, type IndustryDef } from '@/lib/industries/registry'
import { accessFor, type IndustryAccessInfo } from '@/lib/industries/access'

const STORAGE_KEY = 'autoevoflow_industry'

interface IndustryCtx {
  industries: IndustryWithAccess[]
  active: IndustryDef
  /** Доступ зрителя к выбранному справочнику. */
  access: IndustryAccessInfo
  viewer: IndustriesResponse['viewer']
  grants: IndustriesResponse['grants']
  loaded: boolean
  /** Растёт после каждого refresh(): представления перезапрашивают данные (после входа, пробного периода и т.п.). */
  version: number
  setActive: (id: string) => void
  refresh: () => Promise<void>
}

const guestList = (): IndustryWithAccess[] => INDUSTRIES.map(def => ({ def, access: accessFor(def, null, []) }))

const Ctx = createContext<IndustryCtx | null>(null)

export function IndustryProvider({ children }: { children: React.ReactNode }) {
  const [activeId, setActiveId] = useState(DEFAULT_INDUSTRY)
  const [data, setData] = useState<IndustriesResponse | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('industry')
      const wanted = getIndustry(fromUrl) ?? getIndustry(window.localStorage.getItem(STORAGE_KEY))
      if (wanted && isConnected(wanted)) {
        setActiveId(wanted.id)
        if (fromUrl) window.localStorage.setItem(STORAGE_KEY, wanted.id)
      }
    } catch { /* localStorage недоступен — остаёмся на справочнике по умолчанию */ }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/industries', { cache: 'no-store', credentials: 'same-origin' })
      if (res.ok) {
        setData((await res.json()) as IndustriesResponse)
        setVersion(v => v + 1)
      }
    } catch { /* оставляем прежнее состояние */ }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const setActive = useCallback((id: string) => {
    const def = getIndustry(id)
    if (!def || !isConnected(def)) return
    setActiveId(def.id)
    try { window.localStorage.setItem(STORAGE_KEY, def.id) } catch { /* не критично */ }
  }, [])

  const value = useMemo<IndustryCtx>(() => {
    const industries = data?.industries ?? guestList()
    const current = industries.find(i => i.def.id === activeId) ?? industries[0]!
    return {
      industries, active: current.def, access: current.access,
      viewer: data?.viewer ?? null, grants: data?.grants ?? [], loaded: data !== null,
      version, setActive, refresh,
    }
  }, [data, activeId, version, setActive, refresh])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useIndustry(): IndustryCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useIndustry нужно вызывать внутри IndustryProvider')
  return v
}
