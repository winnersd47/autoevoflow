'use client'

import { useQuery } from '@tanstack/react-query'

/**
 * Цифры платформы, посчитанные по graph.json (GET /api/stats/platform) — те же, что на главной.
 * Нужны там, где раньше стояли зашитые числа («322 узла», «11 брендов»): пока данных нет, хук отдаёт undefined,
 * а страница показывает прочерк, а не выдуманное значение.
 */
export interface PlatformStats {
  totalBrands: number
  totalModels: number
  totalGenerations: number
  evolutionConnections: number
}

async function fetchPlatformStats(): Promise<PlatformStats> {
  const res = await fetch('/api/stats/platform')
  if (!res.ok) throw new Error(`stats ${res.status}`)
  return res.json()
}

export function usePlatformStats() {
  return useQuery<PlatformStats>({ queryKey: ['platform-stats'], queryFn: fetchPlatformStats, staleTime: 10 * 60 * 1000 })
}
