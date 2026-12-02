/**
 * racing-games.ts — к какому виду относится игра в списке «В играх» (определяется по названию).
 *
 * Зачем: гоночные симуляторы теснее всего связаны с автомобилями — в них машины воссозданы в 3D, с реальной
 * физикой и посадкой, поэтому на вкладке «Виртуальный тест-драйв» они идут первыми и с отдельной плашкой.
 *   sim    — серьёзные симуляторы вождения/гонок (Gran Turismo, Forza Motorsport, Assetto Corsa, iRacing, rFactor…);
 *   racing — остальные гоночные игры (аркадные, ралли, дрифт, открытый мир);
 *   other  — всё прочее (шутеры, экшены, симуляторы жизни, где машина — часть мира).
 * Правила намеренно простые и консервативные: сомнительное название остаётся в «other», а не получает ложную плашку.
 */
export type GameKind = 'sim' | 'racing' | 'other'

const SIM_RULES: RegExp[] = [
  /\bgran turismo\b/i, /\bforza motorsport\b/i, /\bassetto corsa\b/i, /\biracing\b/i, /\brfactor\b/i, /\bproject cars\b/i,
  /\bautomobilista\b/i, /\braceroom\b/i, /\blive for speed\b/i, /\bgtr\b/i, /\bgt legends\b/i, /\brace 07\b/i,
  /\brichard burns rally\b/i, /\bdirt rally\b/i, /\bwrc\b/i, /\bbeamng\b/i, /\bcity car driving\b/i, /\bautomobilista\b/i,
]

const RACING_RULES: RegExp =
  /\b(racing|race|races|racer|rally|drift|drifting|speed|motorsport|grand prix|horizon|burnout|midnight club|test drive|ridge racer|wreckfest|flatout|trackmania|the crew|grid|dirt|asphalt|hot wheels|daytona|outrun|nitro|gymkhana|autosport|gonki|gonka|gonok)\b/i

export function classifyGame(title: string): GameKind {
  if (SIM_RULES.some(r => r.test(title))) return 'sim'
  if (RACING_RULES.test(title)) return 'racing'
  return 'other'
}

const KIND_ORDER: Record<GameKind, number> = { sim: 0, racing: 1, other: 2 }
export const kindRank = (k: GameKind): number => KIND_ORDER[k]
