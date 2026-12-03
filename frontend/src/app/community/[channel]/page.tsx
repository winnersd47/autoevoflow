import type { Metadata } from 'next'
import { Suspense } from 'react'
import ChannelClient from './_client'

export const metadata: Metadata = {
  title: 'Обсуждения — AutoEvoFlow',
  description: 'Темы и сообщения сообщества AutoEvoFlow.',
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ChannelClient />
    </Suspense>
  )
}
