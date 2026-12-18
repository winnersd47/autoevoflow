// Доступ к справочникам: чистые функции без побочных эффектов (используются и сервером, и клиентом).
// Подписка = список «грантов»: доступ к одному справочнику ('electronics') или ко всем ('*') до даты (или бессрочно).
// Источник гранта: trial — пробный период, grant — выдал администратор, payment — оплата (подключается позже).

import { TRIAL_DAYS, type IndustryDef } from './registry'
import type { Role } from '@/lib/community/types'

export type GrantSource = 'trial' | 'grant' | 'payment'

export interface AccessGrant {
  /** id справочника или '*' (все справочники). */
  industry: string
  /** До какого момента действует; null — бессрочно. */
  until: string | null
  source: GrantSource
  at: string
}

export type AccessReason = 'public' | 'admin' | 'subscription' | 'trial' | 'locked' | 'soon'

export interface IndustryAccessInfo {
  allowed: boolean
  reason: AccessReason
  /** Когда закончится доступ (null — бессрочно или не применимо). */
  until: string | null
  trial: { available: boolean; usedAt: string | null }
}

export const grantActive = (g: AccessGrant, now = Date.now()): boolean =>
  g.until === null || Date.parse(g.until) > now

export function accessFor(
  ind: IndustryDef,
  role: Role | null,
  grants: AccessGrant[],
  now = Date.now(),
): IndustryAccessInfo {
  const trialUsed = grants.find(g => g.source === 'trial' && g.industry === ind.id)
  const trial = {
    available: role !== null && TRIAL_DAYS > 0 && ind.access === 'paid' && ind.status !== 'planned' && !trialUsed,
    usedAt: trialUsed ? trialUsed.at : null,
  }
  if (ind.status === 'planned') return { allowed: false, reason: 'soon', until: null, trial: { available: false, usedAt: null } }
  if (ind.access === 'public') return { allowed: true, reason: 'public', until: null, trial }
  if (role === 'admin') return { allowed: true, reason: 'admin', until: null, trial }

  const active = grants.filter(g => (g.industry === ind.id || g.industry === '*') && grantActive(g, now))
  if (active.length > 0) {
    // самый длинный из действующих грантов определяет срок; бессрочный — бессрочно
    const unlimited = active.some(g => g.until === null)
    const until = unlimited ? null : active.map(g => g.until as string).sort().pop() ?? null
    const reason: AccessReason = active.every(g => g.source === 'trial') ? 'trial' : 'subscription'
    return { allowed: true, reason, until, trial }
  }
  return { allowed: false, reason: 'locked', until: null, trial }
}

export const REASON_LABELS: Record<AccessReason, string> = {
  public: 'Открыта всем',
  admin: 'Доступ владельца',
  subscription: 'По подписке',
  trial: 'Пробный период',
  locked: 'Нужна подписка',
  soon: 'Скоро',
}
