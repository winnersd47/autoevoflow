import { handle, ok } from '@/lib/community/http'
import { listChannelsSvc } from '@/lib/community/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET ?industry=<id> — список каналов со статистикой (публично); с industry — только общие и каналы этого справочника.
export const GET = handle(async req =>
  ok({ channels: listChannelsSvc(new URL(req.url).searchParams.get('industry')) }))
