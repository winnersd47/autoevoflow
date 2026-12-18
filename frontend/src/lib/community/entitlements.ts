// Подписки на справочники: кто к чему имеет доступ, пробный период, выдача и отзыв доступа администратором.
// Платёжного провайдера пока нет: доступ появляется тремя путями — пробный период (самообслуживание),
// выдача администратором и (позже) оплата. Все пути сводятся к записи AccessGrant у участника.

import * as S from './store'
import type { Viewer } from './auth'
import { HttpError, limit } from './http'
import { INDUSTRIES, TRIAL_DAYS, getIndustry, type IndustryDef } from '@/lib/industries/registry'
import { accessFor, grantActive, type AccessGrant, type IndustryAccessInfo } from '@/lib/industries/access'
import type { IndustriesResponse } from '@/lib/industries/api-types'

const iso = (): string => new Date().toISOString()

export const grantsOf = (v: Viewer | null): AccessGrant[] => v?.user?.access ?? []

export function accessInfo(v: Viewer | null, ind: IndustryDef): IndustryAccessInfo {
  return accessFor(ind, v ? v.role : null, grantsOf(v))
}

export function industriesSvc(v: Viewer | null): IndustriesResponse {
  return {
    viewer: v ? { name: v.name, role: v.role } : null,
    industries: INDUSTRIES.map(def => ({ def, access: accessInfo(v, def) })),
    grants: grantsOf(v).map(g => ({ ...g, active: grantActive(g) })),
  }
}

/** Пробный период: один на справочник, TRIAL_DAYS дней, без оплаты. */
export function startTrialSvc(viewer: Viewer | null, industryId: string): { until: string } {
  if (!viewer) throw new HttpError(401, 'Войдите или зарегистрируйтесь, чтобы начать пробный период.')
  if (!viewer.user) throw new HttpError(400, 'Владельцу пробный период не нужен: у него доступ ко всем справочникам.')
  const ind = getIndustry(industryId)
  if (!ind) throw new HttpError(404, 'Справочник не найден.')
  if (ind.status === 'planned') throw new HttpError(400, 'Этот справочник ещё не подключён.')
  if (ind.access !== 'paid') throw new HttpError(400, 'Этот справочник открыт всем — пробный период не нужен.')
  if (TRIAL_DAYS <= 0) throw new HttpError(400, 'Пробный период отключён.')
  const info = accessInfo(viewer, ind)
  if (info.allowed) throw new HttpError(409, 'У вас уже есть доступ к этому справочнику.')
  if (!info.trial.available) throw new HttpError(409, 'Пробный период для этого справочника уже использован.')
  limit(`trial:${viewer.id}`, 5, 3_600_000, 'Слишком часто.')
  const userId = viewer.user.id
  const until = new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString()
  S.mutate(db => {
    const u = db.users[userId]
    if (!u) throw new HttpError(404, 'Пользователь не найден.')
    ;(u.access ??= []).push({ industry: ind.id, until, source: 'trial', at: iso() })
  })
  return { until }
}

/** Выдача доступа администратором: industry — id справочника или '*' (все); days — срок (null — бессрочно). */
export function grantAccess(userId: string, industry: string, days: number | null): void {
  if (industry !== '*' && !getIndustry(industry)) throw new HttpError(404, 'Справочник не найден.')
  const until = days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString()
  S.mutate(db => {
    const u = db.users[userId]
    if (!u) throw new HttpError(404, 'Пользователь не найден.')
    const list = (u.access ??= [])
    // новый грант заменяет прежний выданный/оплаченный того же объёма; историю пробных периодов сохраняем
    for (let i = list.length - 1; i >= 0; i--) {
      const g = list[i]
      if (g && g.industry === industry && g.source !== 'trial') list.splice(i, 1)
    }
    list.push({ industry, until, source: 'grant', at: iso() })
  })
}

/** Отзыв: действующие гранты на справочник заканчиваются сейчас (записи остаются — по ним видно, что пробный период использован). */
export function revokeAccess(userId: string, industry: string): number {
  return S.mutate(db => {
    const u = db.users[userId]
    if (!u) throw new HttpError(404, 'Пользователь не найден.')
    let n = 0
    for (const g of u.access ?? []) {
      if (g.industry === industry && grantActive(g)) { g.until = iso(); n += 1 }
    }
    if (n === 0) throw new HttpError(404, 'Нет действующего доступа к этому справочнику.')
    return n
  })
}

/** Подписчики с действующим доступом — для панели администратора. */
export function subscribersSvc(): { name: string; grants: AccessGrant[] }[] {
  return Object.values(S.db().users)
    .map(u => ({ name: u.name, grants: (u.access ?? []).filter(g => grantActive(g)) }))
    .filter(s => s.grants.length > 0)
}
