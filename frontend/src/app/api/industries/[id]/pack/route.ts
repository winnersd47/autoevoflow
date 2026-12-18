import { handle, ok } from '@/lib/community/http'
import { resolveViewer } from '@/lib/community/auth'
import { packSvc } from '@/lib/industries/pack-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET — пакет данных справочника. Есть доступ — полный; нет — только превью одного семейства (locked: true).
// Проверка доступа на сервере: файлы пакетов лежат вне public/, прямой ссылкой их не скачать.
export const GET = handle<{ id: string }>(async (_req, { params }) => ok(packSvc(await resolveViewer(), params.id)))
