'use client'

import { useEffect, useState } from 'react'
import type { PackPayload } from '@/lib/industries/pack-types'
import { useIndustry } from './IndustryContext'

/** Пакет данных справочника с учётом доступа зрителя (сервер сам решает: полный или превью). Перезапрашивается после входа/пробного периода. */
export function usePack(industryId: string) {
  const { version } = useIndustry()
  const [pack, setPack] = useState<PackPayload | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/industries/${industryId}/pack`, { cache: 'no-store', credentials: 'same-origin' })
      .then(async res => {
        const data: unknown = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error((data as { error?: string })?.error || 'Не удалось загрузить данные справочника.')
        return data as PackPayload
      })
      .then(d => { if (!cancelled) { setPack(d); setError('') } })
      .catch(e => { if (!cancelled) { setPack(null); setError(e instanceof Error ? e.message : 'Ошибка загрузки') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [industryId, version])

  return { pack, error, loading }
}
