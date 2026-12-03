import { handle, ok, readJson, assertSameOrigin } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { listThreadsSvc, createThreadSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET ?channel=<slug|all>&model=<slug>&q=<поиск>&page=N&recent=1&limit=N — список тем (публично).
export const GET = handle(async req => {
  const viewer = await resolveViewer()
  const sp = new URL(req.url).searchParams
  return ok(listThreadsSvc(viewer, {
    channel: sp.get('channel'),
    model: sp.get('model'),
    industry: sp.get('industry'),
    q: sp.get('q'),
    page: Number(sp.get('page') ?? 1) || 1,
    limit: Number(sp.get('limit') ?? 0) || undefined,
    recent: sp.get('recent') === '1',
  }))
})

// POST { channel, title, body, modelSlug? } — новая тема.
export const POST = handle(async req => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  const body = await readJson(req)
  return ok({ thread: createThreadSvc(viewer, body) }, 201)
})
