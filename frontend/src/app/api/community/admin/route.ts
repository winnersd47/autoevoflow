import { handle, ok, readJson, assertSameOrigin } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { adminOverviewSvc, adminActionSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET — сводка для модератора: жалобы, статистика, ограничения, каналы.
export const GET = handle(async () => ok(adminOverviewSvc(await resolveViewer())))

// POST { action, ... } — действия: ban / unban / setRole / setRegistration / setChannelLocked / createChannel / resolveReport.
export const POST = handle(async req => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  return ok(adminActionSvc(viewer, await readJson(req)))
})
