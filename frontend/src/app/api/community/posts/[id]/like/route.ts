import { handle, ok, assertSameOrigin, idParam } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { likeSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST — поставить/снять «полезно».
export const POST = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  return ok(likeSvc(await resolveViewer(), idParam(params.id)))
})
