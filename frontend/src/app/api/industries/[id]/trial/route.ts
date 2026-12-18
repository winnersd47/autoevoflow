import { handle, ok, assertSameOrigin } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { startTrialSvc } from '@/lib/community/entitlements'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST — начать пробный период по справочнику (один на справочник, без оплаты). Нужен вход в аккаунт.
export const POST = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  return ok(startTrialSvc(await resolveViewer(), params.id))
})
