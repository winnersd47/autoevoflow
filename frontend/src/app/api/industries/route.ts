import { handle, ok } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { industriesSvc } from '@/lib/community/entitlements'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET — реестр справочников с учётом того, кто спрашивает: доступен ли справочник, по какой причине, до какого срока, есть ли пробный период.
// Зависит от пользователя → НЕ кэшируется на CDN.
export const GET = handle(async () => ok(industriesSvc(await resolveViewer())))
