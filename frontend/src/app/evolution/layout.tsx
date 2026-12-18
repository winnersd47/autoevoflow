import type { ReactNode } from 'react'
import { IndustryGate } from '@/components/industry/IndustryGate'

// Для автомобилей (справочник по умолчанию) показывается сама страница раздела; для других справочников — их представление раздела
// либо «подключается» (см. components/industry/IndustryGate.tsx и реестр справочников).
export default function Layout({ children }: { children: ReactNode }) {
  return <IndustryGate section="evolution">{children}</IndustryGate>
}
