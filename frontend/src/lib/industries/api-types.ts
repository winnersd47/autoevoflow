// Ответ GET /api/industries — реестр справочников с учётом того, кто спрашивает (гость / участник / владелец).

import type { Role } from '@/lib/community/types'
import type { IndustryDef } from './registry'
import type { AccessGrant, IndustryAccessInfo } from './access'

export interface IndustryWithAccess {
  def: IndustryDef
  access: IndustryAccessInfo
}

export interface IndustriesResponse {
  viewer: { name: string; role: Role } | null
  industries: IndustryWithAccess[]
  /** Гранты зрителя (в том числе истёкшие — для истории пробных периодов). */
  grants: (AccessGrant & { active: boolean })[]
}
