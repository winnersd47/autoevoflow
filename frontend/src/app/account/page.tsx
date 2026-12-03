import type { Metadata } from 'next'
import { Suspense } from 'react'
import AccountClient from './_client'

export const metadata: Metadata = {
  title: 'Аккаунт и подписки — AutoEvoFlow',
  robots: { index: false, follow: false },
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AccountClient />
    </Suspense>
  )
}
