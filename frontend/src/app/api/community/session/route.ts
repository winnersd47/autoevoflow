import { NextResponse } from 'next/server'
import { handle, ok, readJson, assertSameOrigin, clientIp, HttpError } from '@/lib/community/http'
import { resolveViewer, signSession, attachSession, clearSession, authConfigured } from '@/lib/community/auth'
import { sessionSvc, registerSvc, loginSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET — кто я (гость → viewer: null) и открыта ли регистрация.
export const GET = handle(async () => ok(sessionSvc(await resolveViewer())))

// POST { mode: 'login' | 'register', name, password, accept?, website? } — вход или регистрация.
export const POST = handle(async req => {
  assertSameOrigin(req)
  if (!authConfigured()) throw new HttpError(503, 'Сообщество не настроено: на сервере не задан JWT_SECRET.')
  const body = await readJson(req)
  const ip = clientIp(req)
  const registering = body.mode === 'register'
  const user = registering ? await registerSvc(body, ip) : await loginSvc(body, ip)
  const token = await signSession(user)
  const res = NextResponse.json(
    { ok: true, ...sessionSvc({ id: user.id, name: user.name, role: user.role, user }) },
    { status: registering ? 201 : 200, headers: { 'Cache-Control': 'no-store' } },
  )
  attachSession(res, token)
  return res
})

// DELETE — выход.
export const DELETE = handle(async req => {
  assertSameOrigin(req)
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  clearSession(res)
  return res
})
