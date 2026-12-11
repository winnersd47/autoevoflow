/**
 * Выпускается ли модель — для бейджа «Снят с производства» на странице модели, для счётчиков и порядка
 * на страницах брендов и для подписи в OG-картинке. Раньше то же правило было скопировано в три места
 * и считало «выпускается» только модели, чьё самое свежее поколение вышло в этом или прошлом году
 * (либо не раньше чем за 3 года до самого свежего года графа). В итоге «снятой с производства»
 * показывалась, например, Camry девятого поколения 2024 года (в графе «V90»): таких моделей было 85%.
 *
 * В графе нет года окончания выпуска — только годы начала поколений, поэтому статус оценивается:
 *  1. как раньше: самый свежий узел этого или прошлого года, либо не старше чем за 3 года до самого
 *     свежего года в графе (там анонсы будущих лет);
 *  2. дополнительно: серийное поколение живёт 6–8 лет, поэтому модель считается выпускаемой, пока с года
 *     её последнего СЕРИЙНОГО узла не прошёл «запас» — медианный шаг между серийными узлами этой модели,
 *     зажатый в 6…8 лет (7, если шаг неизвестен). Концепты, гоночные, лимитированные и тюнинговые узлы
 *     запас не продлевают: «в производстве» у них нет смысла, и у группы только из таких узлов остаётся
 *     прежнее правило.
 * Второе условие только ДОБАВЛЯЕТ «выпускается»: всё, что считалось выпускаемым раньше, остаётся таким же.
 * Это оценка, а не факт: точный год окончания выпуска в данных появится, когда он будет записан в узлах.
 */

export interface StatusNode {
  year?: number
  isConcept?: boolean
  isLimited?: boolean
  isRacing?: boolean
  isTuning?: boolean
  zone?: string
  segment?: string
}

export interface ModelStatus {
  /** Модель выпускается (бейдж «Снят с производства» не показываем). */
  isActive: boolean
  /** Год самого свежего узла группы; у неактивных модели показывается как «Конец». */
  endYear: number
}

const MIN_LIFE = 6
const MAX_LIFE = 8
const DEFAULT_LIFE = 7

/** Серийное поколение или рестайлинг: не концепт, не гоночная, не лимитированная и не тюнинг-версия. */
export function isSeriesNode(n: StatusNode): boolean {
  return !(n.isConcept || n.isLimited || n.isRacing || n.isTuning
    || n.zone === 'racing' || n.zone === 'concept' || n.segment === 'racing')
}

function median(sorted: number[]): number {
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/**
 * @param group  все узлы одной модели (непустой список)
 * @param ctx    latestGraphYear — самый свежий год среди ВСЕХ узлов графа; now — текущий год (для проверки)
 */
export function modelStatus(group: StatusNode[], ctx: { latestGraphYear: number; now?: number }): ModelStatus {
  const now = ctx.now ?? new Date().getFullYear()
  const endYear = Math.max(...group.map(n => n.year ?? 0))
  if (endYear >= ctx.latestGraphYear - 3 || endYear >= now - 1) return { isActive: true, endYear }

  const series = Array.from(new Set(group.filter(isSeriesNode).map(n => n.year ?? 0).filter(y => y > 0))).sort((a, b) => a - b)
  if (series.length === 0) return { isActive: false, endYear }
  const gaps = series.slice(1).map((y, i) => y - series[i]!)
  const life = gaps.length
    ? Math.min(MAX_LIFE, Math.max(MIN_LIFE, Math.round(median(gaps))))
    : DEFAULT_LIFE
  return { isActive: series[series.length - 1]! + life >= now, endYear }
}
