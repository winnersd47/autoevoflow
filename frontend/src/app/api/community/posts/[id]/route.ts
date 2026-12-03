import { handle, ok, readJson, assertSameOrigin, idParam } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { editPostSvc, deletePostSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// PATCH { body } — править своё сообщение (в течение часа).
export const PATCH = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  return ok({ post: editPostSvc(viewer, idParam(params.id), await readJson(req)) })
})

// DELETE — удалить сообщение (автор или модератор).
export const DELETE = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  return ok(deletePostSvc(await resolveViewer(), idParam(params.id)))
})
