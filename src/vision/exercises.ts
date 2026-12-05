import { angle, createRepCounter, createSmoother, type RepConfig } from './geometry.ts'
import type { Angles, ExerciseId, Feedback, Landmark, Phase } from './types'

// Indices MediaPipe Pose : [gauche, droite]
const IDX = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16],
  hip: [23, 24], knee: [25, 26], ankle: [27, 28],
} as const
type Joint = keyof typeof IDX

/** Seuils de depart a calibrer sur de vraies videos. */
export const CONFIG = {
  minVisibility: 0.5,
  squat: { rep: { upAbove: 160, downBelow: 100, partialBelow: 140 } as RepConfig, maxTorsoLean: 65, kneeCaveRatio: 0.75 },
  pushup: { rep: { upAbove: 155, downBelow: 100, partialBelow: 135 } as RepConfig, minBodyLine: 160 },
}

const CHAIN: Record<ExerciseId, Joint[]> = {
  squat: ['shoulder', 'hip', 'knee', 'ankle'],
  pushup: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
}
const FRAMING_MSG: Record<ExerciseId, string> = {
  squat: 'Reculez, corps entier visible',
  pushup: 'Reculez, placez-vous de profil, corps entier visible',
}

export interface Analysis {
  angles: Angles
  reps: number
  phase: Phase
  feedback: Feedback[]
  formScore: number | null
  framingOk: boolean
  framingMessage?: string
}

const warn = (id: string, message: string): Feedback => ({ id, severity: 'warn', message })

const visible = (l: Landmark) =>
  l.visibility >= CONFIG.minVisibility && l.x >= 0 && l.x <= 1 && l.y >= 0 && l.y <= 1

/** Cote (0 gauche / 1 droite) dont toute la chaine est visible, le plus visible d'abord ; -1 sinon. */
export function pickSide(lms: Landmark[], joints: Joint[]): number {
  let best = -1, bestScore = -1
  for (const s of [0, 1]) {
    const pts = joints.map((j) => lms[IDX[j][s]])
    if (!pts.every(visible)) continue
    const score = pts.reduce((a, p) => a + p.visibility, 0)
    if (score > bestScore) { best = s; bestScore = score }
  }
  return best
}

export function createTracker(initial: ExerciseId) {
  let exercise = initial
  let counter = createRepCounter(CONFIG[exercise].rep)
  const smoother = createSmoother(0.5)
  let issues = new Map<string, Feedback>()
  let formScore: number | null = null
  let depthHint = false

  function reset() {
    counter = createRepCounter(CONFIG[exercise].rep)
    smoother.reset()
    issues = new Map()
    formScore = null
    depthHint = false
  }

  return {
    setExercise(e: ExerciseId) { exercise = e; reset() },
    reset,
    /** @param aspect largeur/hauteur de la video : les coords sont normalisees, il faut les remettre a l'echelle pour des angles justes. */
    update(raw: Landmark[], aspect = 1): Analysis {
      const base = { reps: counter.reps, phase: counter.phase as Phase, formScore }
      const side = raw.length ? pickSide(raw, CHAIN[exercise]) : -1
      if (side < 0) {
        return { ...base, angles: {}, feedback: [warn('framing', FRAMING_MSG[exercise])], framingOk: false, framingMessage: FRAMING_MSG[exercise] }
      }
      const lms = smoother.apply(raw)
      const p = (j: Joint) => { const l = lms[IDX[j][side]]; return { x: l.x * aspect, y: l.y } }
      const [sh, el, wr, hi, kn, an] = (['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] as Joint[]).map(p)
      const angles: Angles = {}
      const feedback: Feedback[] = []
      let primary: number

      if (exercise === 'squat') {
        angles.knee = angle(hi, kn, an)
        angles.hip = angle(sh, hi, kn)
        angles.torsoLean = (Math.atan2(Math.abs(sh.x - hi.x), Math.abs(hi.y - sh.y)) * 180) / Math.PI
        primary = angles.knee
        if (primary < CONFIG.squat.rep.upAbove) {
          if (angles.torsoLean > CONFIG.squat.maxTorsoLean) feedback.push(warn('back', 'Gardez le dos droit'))
          // Valgus : lisible seulement de face (les 2 genoux et chevilles visibles et separes).
          const [kL, kR, aL, aR] = [25, 26, 27, 28].map((i) => lms[i])
          if ([kL, kR, aL, aR].every(visible)) {
            const ankleW = Math.abs(aL.x - aR.x) * aspect
            const kneeW = Math.abs(kL.x - kR.x) * aspect
            if (ankleW > 0.1 && kneeW < ankleW * CONFIG.squat.kneeCaveRatio) feedback.push(warn('knees', 'Genoux vers l\'exterieur'))
          }
        }
      } else {
        angles.elbow = angle(sh, el, wr)
        angles.bodyLine = angle(sh, hi, an)
        primary = angles.elbow
        if (primary < CONFIG.pushup.rep.upAbove && angles.bodyLine < CONFIG.pushup.minBodyLine) {
          // Position de la hanche par rapport a la droite epaule-cheville (y image vers le bas).
          const t = (hi.x - sh.x) / (an.x - sh.x || 1)
          const lineY = sh.y + t * (an.y - sh.y)
          feedback.push(hi.y > lineY ? warn('hips-low', 'Remontez les hanches') : warn('hips-high', 'Baissez les hanches'))
        }
      }

      for (const f of feedback) issues.set(f.id, f)
      const ev = counter.update(primary)
      if (ev?.type === 'rep') {
        formScore = Math.max(0, 100 - 25 * issues.size)
        issues = new Map()
      } else if (ev?.type === 'partial') {
        depthHint = true
        issues = new Map()
      }
      if (ev?.type !== 'partial' && counter.moving) depthHint = false // nouvelle descente
      if (depthHint) feedback.push(warn('depth', 'Descendez plus bas'))
      return {
        angles, reps: counter.reps, phase: counter.phase, formScore, framingOk: true,
        feedback,
      }
    },
  }
}
