import type { Metadata } from 'next'
import { Suspense } from 'react'
import ModerationClient from './_client'

export const metadata: Metadata = {
  title: 'Модерация — AutoEvoFlow',
  robots: { index: false, follow: false },
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ModerationClient />
    </Suspense>
  )
}
