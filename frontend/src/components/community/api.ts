'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ChannelInfo, ThreadInfo, ViewerInfo } from '@/lib/community/types'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Запрос к /api/community/*: JSON внутрь и наружу, человекочитаемая ошибка из поля error. */
export async function cj<T = unknown>(url: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const hasBody = init.json !== undefined
  const res = await fetch(url, {
    method: init.method ?? (hasBody ? 'POST' : 'GET'),
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(init.json) : undefined,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const data: unknown = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error || 'Не удалось выполнить запрос.')
  return data as T
}

export const errText = (e: unknown): string => (e instanceof Error ? e.message : 'Что-то пошло не так.')

export interface ThreadsResponse {
  channel: ChannelInfo | null
  threads: ThreadInfo[]
  page: number
  pages: number
  total: number
}

/** Кто сейчас на форуме (гость → viewer: null) и открыта ли регистрация. */
export function useViewer() {
  const [viewer, setViewer] = useState<ViewerInfo | null>(null)
  const [registrationOpen, setRegistrationOpen] = useState(true)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const d = await cj<{ viewer: ViewerInfo | null; registrationOpen: boolean }>('/api/community/session')
      setViewer(d.viewer)
      setRegistrationOpen(d.registrationOpen)
    } catch {
      setViewer(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])
  return { viewer, registrationOpen, loading, refresh }
}
