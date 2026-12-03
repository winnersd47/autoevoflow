import { handle, ok, readJson, assertSameOrigin, idParam } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { createPostSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST { body, replyTo? } — ответ в теме или сообщение в чате.
export const POST = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  const body = await readJson(req)
  return ok({ post: createPostSvc(viewer, idParam(params.id), body) }, 201)
})
