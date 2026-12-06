import { angle, createAngleSmoother, createRepCounter, createSmoother, type RepConfig } from './geometry.ts'
import type { Angles, ExerciseId, Feedback, Landmark, Phase } from './types'

// Indices MediaPipe Pose : [gauche, droite]
const IDX = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16],
  hip: [23, 24], knee: [25, 26], ankle: [27, 28],
} as const
type Joint = keyof typeof IDX

/** Seuils de depart a calibrer sur de vraies videos. */
export const CONFIG = {
  minVisibility: 0.4,
  /** frames consecutives sans cadrage valide tolerees avant de signaler (reps/angles conserves) */
  lostTolerance: 8,
  squat: { rep: { upAbove: 155, downBelow: 110, partialBelow: 135, minRepMs: 400 } as RepConfig, maxTorsoLean: 65, kneeCaveRatio: 0.75 },
  pushup: { rep: { upAbove: 150, downBelow: 105, partialBelow: 130, minRepMs: 400 } as RepConfig, minBodyLine: 160 },
}

// Articulations requises par exercice, sur le seul cote suivi (tete, mains en squat, autre cote : ignores).
// Pompe : la cheville peut etre remplacee par le genou (bodyLine degrade, comptage non bloque).
const REQUIRED: Record<ExerciseId, Joint[]> = {
  squat: ['shoulder', 'hip', 'knee', 'ankle'],
  pushup: ['shoulder', 'elbow', 'wrist', 'hip'],
}
const JOINT_FR: Record<Joint, string> = { shoulder: 'Épaule', elbow: 'Coude', wrist: 'Poignet', hip: 'Hanche', knee: 'Genou', ankle: 'Cheville' }
const NO_PERSON_MSG = 'Personne non détectée. Place-toi dans le cadre.'
const missingMsg = (j: Joint) => `${JOINT_FR[j]} hors cadre, recule un peu`

export interface Analysis {
  angles: Angles
  reps: number
  phase: Phase
  feedback: Feedback[]
  formScore: number | null
  progress: number
  hint: string | null
  framingOk: boolean
  framingMessage?: string
}

const warn = (id: string, message: string): Feedback => ({ id, severity: 'warn', message })

// Marge large : un point legerement hors cadre reste exploitable tant que la visibilite estimee est correcte.
const visible = (l: Landmark) =>
  l.visibility >= CONFIG.minVisibility && l.x >= -0.15 && l.x <= 1.15 && l.y >= -0.15 && l.y <= 1.15

/** Pompe : cheville, sinon genou. Squat : []. */
const legEnd = (ex: ExerciseId, lms: Landmark[], s: number): Joint[] =>
  ex === 'squat' ? [] : visible(lms[IDX.ankle[s]]) || !visible(lms[IDX.knee[s]]) ? ['ankle'] : ['knee']

/** Articulations requises manquantes pour un cote. */
export function missingJoints(ex: ExerciseId, lms: Landmark[], s: number): Joint[] {
  return [...REQUIRED[ex], ...legEnd(ex, lms, s)].filter((j) => !visible(lms[IDX[j][s]]))
}

/** Cote (0 gauche / 1 droite) dont les articulations requises sont visibles, le plus visible d'abord ; sinon -1 et le cote le moins incomplet. */
export function pickSide(ex: ExerciseId, lms: Landmark[], prefer = -1): { side: number; missing: Joint[] } {
  if (prefer >= 0 && !missingJoints(ex, lms, prefer).length) return { side: prefer, missing: [] } // evite les sauts d'angle
  let best = { side: -1, missing: [] as Joint[] }, bestKey = [99, -1]
  for (const s of [0, 1]) {
    const missing = missingJoints(ex, lms, s)
    const vis = [...REQUIRED[ex], ...legEnd(ex, lms, s)].reduce((a, j) => a + lms[IDX[j][s]].visibility, 0)
    if (missing.length < bestKey[0] || (missing.length === bestKey[0] && vis > bestKey[1])) { best = { side: missing.length ? -1 : s, missing }; bestKey = [missing.length, vis] }
  }
  return best
}

export function createTracker(initial: ExerciseId) {
  let exercise = initial
  let counter = createRepCounter(CONFIG[exercise].rep)
  const smoother = createSmoother(0.6)
  const angleSmoother = createAngleSmoother()
  let side = -1
  let lost = 0
  let last: Analysis | null = null
  let progress = 0
  let prevAngle: number | null = null
  let frames = 0
  let issues = new Map<string, Feedback>()
  let formScore: number | null = null
  let depthHint = false

  function reset() {
    counter = createRepCounter(CONFIG[exercise].rep)
    smoother.reset()
    issues = new Map()
    formScore = null
    depthHint = false
    angleSmoother.reset()
    side = -1; lost = 0; last = null; progress = 0; prevAngle = null
  }

  return {
    setExercise(e: ExerciseId) { exercise = e; reset() },
    reset,
    /** @param aspect largeur/hauteur de la video : les coords sont normalisees, il faut les remettre a l'echelle pour des angles justes. */
    update(raw: Landmark[], aspect = 1, t = frames * 33): Analysis {
      frames++
      const base = { reps: counter.reps, phase: counter.phase as Phase, formScore, progress, hint: null }
      const { side: picked, missing } = raw.length ? pickSide(exercise, raw, side) : { side: -1, missing: [] }
      if (picked < 0) {
        const msg = missing.length ? missingMsg(missing[0]) : NO_PERSON_MSG
        // perte breve : on garde la derniere analyse (reps/angles) au lieu de geler l'ecran
        if (last && ++lost <= CONFIG.lostTolerance) return last
        return { ...base, angles: {}, feedback: [warn('framing', msg)], framingOk: false, framingMessage: msg }
      }
      lost = 0
      side = picked
      const lms = smoother.apply(raw)
      const p = (j: Joint) => { const l = lms[IDX[j][side]]; return { x: l.x * aspect, y: l.y } }
      const [sh, el, wr, hi, kn, an0] = (['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] as Joint[]).map(p)
      const an = exercise === 'pushup' && legEnd(exercise, lms, side)[0] === 'knee' ? kn : an0 // cheville hors cadre : bodyLine degrade via le genou
      const angles: Angles = {}
      const feedback: Feedback[] = []
      let primary: number

      if (exercise === 'squat') {
        angles.knee = angle(hi, kn, an)
        angles.hip = angle(sh, hi, kn)
        angles.torsoLean = (Math.atan2(Math.abs(sh.x - hi.x), Math.abs(hi.y - sh.y)) * 180) / Math.PI
        primary = angles.knee
        if (primary < CONFIG.squat.rep.upAbove) {
          if (angles.torsoLean > CONFIG.squat.maxTorsoLean) feedback.push(warn('back', 'Garde le dos droit'))
          // Valgus : lisible seulement de face (les 2 genoux et chevilles visibles et separes).
          const [kL, kR, aL, aR] = [25, 26, 27, 28].map((i) => lms[i])
          if ([kL, kR, aL, aR].every(visible)) {
            const ankleW = Math.abs(aL.x - aR.x) * aspect
            const kneeW = Math.abs(kL.x - kR.x) * aspect
            if (ankleW > 0.1 && kneeW < ankleW * CONFIG.squat.kneeCaveRatio) feedback.push(warn('knees', "Pousse les genoux vers l'extérieur"))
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
          feedback.push(hi.y > lineY ? warn('hips-low', 'Remonte les hanches') : warn('hips-high', 'Baisse les hanches'))
        }
      }

      for (const f of feedback) issues.set(f.id, f)
      primary = angleSmoother.apply(primary)
      if (angles.knee !== undefined) angles.knee = primary
      else angles.elbow = primary
      const cfg = CONFIG[exercise].rep
      progress = Math.max(0, Math.min(1, (cfg.upAbove - primary) / (cfg.upAbove - cfg.downBelow)))
      const rising = prevAngle !== null && primary > prevAngle + 0.5
      const ev = counter.update(primary, t)
      prevAngle = primary
      if (ev?.type === 'rep') {
        formScore = Math.max(0, 100 - 25 * issues.size)
        issues = new Map()
      } else if (ev?.type === 'partial') {
        depthHint = true
        issues = new Map()
      }
      if (ev?.type !== 'partial' && counter.moving) depthHint = false // nouvelle descente
      if (depthHint) feedback.push(warn('depth', 'Descends plus bas'))
      let hint: string | null
      if (counter.phase === 'down') hint = rising && primary > cfg.downBelow + 10 ? 'Remonte complètement' : 'Remonte'
      else if (depthHint) hint = 'Descends plus bas'
      else if (counter.moving) hint = rising && primary > counter.minAngle + 8 ? 'Descends plus bas' : 'Descends encore'
      else hint = 'Descends'
      last = {
        angles, reps: counter.reps, phase: counter.phase, formScore, progress, hint, framingOk: true,
        feedback,
      }
      return last
    },
  }
}
