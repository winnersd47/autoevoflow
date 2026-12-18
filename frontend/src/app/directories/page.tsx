import type { Metadata } from 'next'
import { Suspense } from 'react'
import IndustriesClient from './_client'

export const metadata: Metadata = {
  title: 'Справочники — AutoEvoFlow',
  description: 'Автоматические справочники эволюции: родословная моделей, изделий и пород, проверенные факты, новости и сообщество.',
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <IndustriesClient />
    </Suspense>
  )
}
