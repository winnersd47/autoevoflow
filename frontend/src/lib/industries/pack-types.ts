// Типы «пакета справочника» (результат scripts/build-industry-pack.js) и его ответа API /api/industries/[id]/pack.

export interface PackCategory { id: string; title: string }
export interface PackCompany { id: string; name: string; country: string; color: string }
export interface PackFamily { id: string; company: string; category: string; title: string; nodeCount: number }

export interface PackNode {
  id: string
  label: string
  year: number
  family: string
  company: string
  category: string
  /** Архитектура/чип у изделий, статус («вымершая порода») у пород — курируемое поле, автоматически не сверяется. */
  platform: string | null
  note: string | null
  wiki: { title: string; url: string; qid: string | null } | null
  /** Год выхода найден в статье-источнике. */
  verified: boolean
  verifyNote: string
  /** Что за год: короткая подпись вехи («признание Kennel Club»). У изделий не задаётся. */
  yearLabel?: string | null
}

export type PackEdgeType = 'evolves_into' | 'variant_of' | 'derived_from' | 'shares_platform'
export interface PackEdge { source: string; target: string; type: PackEdgeType }

export interface PackPayload {
  industry: string
  title: string
  /** true — у зрителя нет доступа: в nodes/edges только превью. */
  locked: boolean
  generatedAt: string
  categories: PackCategory[]
  companies: PackCompany[]
  families: PackFamily[]
  nodes: PackNode[]
  edges: PackEdge[]
  /** Семейство, показанное в превью (только при locked). */
  previewFamily: string | null
  meta: { verifiedCount: number; totalCount: number; notes: string; source: string }
}
