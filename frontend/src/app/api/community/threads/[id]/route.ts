import { handle, ok, readJson, assertSameOrigin, idParam } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { getThreadSvc, moderateThreadSvc, deleteThreadSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET ?page=N|last — страница сообщений; ?after=<id> — только новые (опрос чата); ?tail=N — последние N.
export const GET = handle<{ id: string }>(async (req, { params }) => {
  const viewer = await resolveViewer()
  const sp = new URL(req.url).searchParams
  const after = sp.get('after')
  const tail = Number(sp.get('tail') ?? 0)
  return ok(getThreadSvc(viewer, idParam(params.id), {
    page: sp.get('page'),
    after: after !== null && Number.isInteger(Number(after)) ? Number(after) : undefined,
    tail: Number.isFinite(tail) && tail > 0 ? tail : undefined,
  }))
})

// PATCH { pinned?, locked?, deleted?, title?, channel? } — модерация темы (модератор/админ).
export const PATCH = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  const viewer = await resolveViewer()
  return ok({ thread: moderateThreadSvc(viewer, idParam(params.id), await readJson(req)) })
})

// DELETE — удалить тему (автор, пока нет ответов; модератор — всегда).
export const DELETE = handle<{ id: string }>(async (req, { params }) => {
  assertSameOrigin(req)
  return ok(deleteThreadSvc(await resolveViewer(), idParam(params.id)))
})
