import { handle, ok, readJson, assertSameOrigin } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { reportSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST { postId | threadId, reason } — пожаловаться на сообщение или тему.
export const POST = handle(async req => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  return ok(reportSvc(viewer, await readJson(req)), 201)
})
