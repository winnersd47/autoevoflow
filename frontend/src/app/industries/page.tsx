import type { Metadata } from 'next'
import { Suspense } from 'react'
import IndustriesClient from './_client'

export const metadata: Metadata = {
  title: 'Отрасли — AutoEvoFlow',
  description: 'Автоматическая эволюция отраслей промышленности: родословная изделий, проверенные факты, новости и сообщество.',
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <IndustriesClient />
    </Suspense>
  )
}
