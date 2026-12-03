import type { Metadata } from 'next'
import { Suspense } from 'react'
import ThreadClient from './_client'

export const metadata: Metadata = {
  title: 'Тема — AutoEvoFlow',
  description: 'Обсуждение в сообществе AutoEvoFlow.',
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ThreadClient />
    </Suspense>
  )
}
