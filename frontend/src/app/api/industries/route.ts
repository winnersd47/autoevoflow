import { handle, ok } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { industriesSvc } from '@/lib/community/entitlements'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET — реестр отраслей с учётом того, кто спрашивает: доступна ли отрасль, по какой причине, до какого срока, есть ли пробный период.
// Зависит от пользователя → НЕ кэшируется на CDN.
export const GET = handle(async () => ok(industriesSvc(await resolveViewer())))
