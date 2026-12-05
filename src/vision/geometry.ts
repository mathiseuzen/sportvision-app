import type { Landmark } from './types'

type P = { x: number; y: number }

/** Angle ABC en degres (0..180), en 2D. */
export function angle(a: P, b: P, c: P): number {
  const v1x = a.x - b.x, v1y = a.y - b.y
  const v2x = c.x - b.x, v2y = c.y - b.y
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)
  if (n === 0) return 0
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n))
  return (Math.acos(cos) * 180) / Math.PI
}

/** Lissage exponentiel des landmarks (alpha 1 = pas de lissage). */
// shortcut: EMA simple au lieu d'un one-euro filter, a upgrader si latence/jitter genants en vrai.
export function createSmoother(alpha = 0.5) {
  let prev: Landmark[] | null = null
  return {
    apply(lms: Landmark[]): Landmark[] {
      if (!prev || prev.length !== lms.length) prev = lms.map((l) => ({ ...l }))
      else
        prev = lms.map((l, i) => {
          const p = prev![i]
          return {
            x: p.x + alpha * (l.x - p.x),
            y: p.y + alpha * (l.y - p.y),
            z: p.z + alpha * (l.z - p.z),
            visibility: l.visibility,
          }
        })
      return prev
    },
    reset() {
      prev = null
    },
  }
}

export interface RepConfig {
  /** angle au-dessus duquel on est "haut" (extension) */
  upAbove: number
  /** angle en dessous duquel on est "bas" */
  downBelow: number
  /** si on descend sous cet angle sans atteindre downBelow puis qu'on remonte : rep partielle */
  partialBelow: number
}

export interface RepEvent {
  type: 'rep' | 'partial'
  /** angle minimal atteint pendant le mouvement */
  minAngle: number
}

/** Machine a etats haut/bas avec hysteresis (down < upAbove). */
export function createRepCounter(cfg: RepConfig) {
  let phase: 'up' | 'down' = 'up'
  let reps = 0
  let min = Infinity
  return {
    update(a: number): RepEvent | null {
      if (a < cfg.upAbove) min = Math.min(min, a)
      if (phase === 'up') {
        if (a < cfg.downBelow) phase = 'down'
        else if (a >= cfg.upAbove) {
          const m = min
          min = Infinity
          if (m < cfg.partialBelow) return { type: 'partial', minAngle: m }
        }
      } else if (a >= cfg.upAbove) {
        phase = 'up'
        reps++
        const m = min
        min = Infinity
        return { type: 'rep', minAngle: m }
      }
      return null
    },
    get phase() {
      return phase
    },
    get reps() {
      return reps
    },
    get moving() {
      return min !== Infinity
    },
    reset() {
      phase = 'up'
      reps = 0
      min = Infinity
    },
  }
}
