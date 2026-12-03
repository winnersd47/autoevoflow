import type { Metadata } from 'next'
import { Suspense } from 'react'
import CommunityHome from './_client'

export const metadata: Metadata = {
  title: 'Сообщество — AutoEvoFlow',
  description: 'Форумы и каналы обсуждений об автомобилях: поколения, новинки, классика, электромобили, рынок.',
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CommunityHome />
    </Suspense>
  )
}
