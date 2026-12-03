import type { ReactNode } from 'react'
import { IndustryGate } from '@/components/industry/IndustryGate'

// Для автомобилей (отрасль по умолчанию) показывается сама страница раздела; для других отраслей — их представление раздела
// либо «подключается» (см. components/industry/IndustryGate.tsx и реестр отраслей).
export default function Layout({ children }: { children: ReactNode }) {
  return <IndustryGate section="evolution">{children}</IndustryGate>
}
