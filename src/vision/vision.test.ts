import { angle, createRepCounter } from './geometry.ts'
import { CONFIG, createTracker } from './exercises.ts'
import type { Landmark } from './types'

function eq(actual: unknown, expected: unknown, msg: string) {
  if (actual !== expected) throw new Error(`FAIL ${msg}: attendu ${expected}, obtenu ${actual}`)
  console.log('ok  ', msg)
}
const near = (a: number, b: number, msg: string) => eq(Math.abs(a - b) < 0.01, true, `${msg} (${a.toFixed(2)})`)

// --- angles
near(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }), 90, 'angle droit')
near(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: -1, y: 0 }), 180, 'angle plat')

// --- machine a etats sur sequences d'angles
const run = (cfg = CONFIG.squat.rep, seq: number[]) => {
  const c = createRepCounter(cfg)
  const evs = seq.map((a) => c.update(a)).filter(Boolean)
  return { c, evs }
}
let r = run(undefined, [170, 150, 120, 95, 90, 110, 150, 165])
eq(r.c.reps, 1, 'squat complet = 1 rep')
r = run(undefined, [170, 150, 120, 125, 150, 165])
eq(r.c.reps, 0, 'descente partielle = 0 rep')
eq(r.evs[0]?.type, 'partial', 'evenement partial')
r = run(undefined, [170, 101, 99, 101, 99, 101, 150, 170]) // bruit autour du seuil bas
eq(r.c.reps, 1, 'hysteresis: bruit au seuil = 1 seule rep')
r = run(undefined, [170, 90, 158, 90, 158, 90, 165]) // remonte sans repasser au-dessus de upAbove
eq(r.c.reps, 1, 'pas de double comptage sous le seuil haut')
r = run(CONFIG.pushup.rep, [170, 120, 80, 120, 170, 120, 85, 170])
eq(r.c.reps, 2, '2 pompes')

// --- chaine complete avec landmarks simules (profil, cote gauche)
function pose(pts: Record<number, [number, number]>, vis = 0.9): Landmark[] {
  return Array.from({ length: 33 }, (_, i) => ({ x: pts[i]?.[0] ?? 0.5, y: pts[i]?.[1] ?? 0.5, z: 0, visibility: pts[i] ? vis : 0 }))
}
// squat de profil : genou plie a theta, tibia vertical
function squatPose(kneeDeg: number, vis = 0.9): Landmark[] {
  const a = (kneeDeg * Math.PI) / 180
  const ankle: [number, number] = [0.5, 0.9]
  const knee: [number, number] = [0.5, 0.7]
  const hip: [number, number] = [0.5 + 0.2 * Math.sin(Math.PI - a), 0.7 - 0.2 * Math.cos(Math.PI - a)]
  const sh: [number, number] = [hip[0], hip[1] - 0.25]
  return pose({ 11: sh, 12: sh, 23: hip, 24: hip, 25: knee, 26: knee, 27: ankle, 28: ankle }, vis)
}
const t = createTracker('squat')
for (const k of [175, 150, 120, 90, 90, 120, 150, 175]) for (let i = 0; i < 4; i++) t.update(squatPose(k)) // 4 frames/pose : le lissage ajoute de la latence
const out = t.update(squatPose(175))
eq(out.reps, 1, 'tracker squat: 1 rep via landmarks')
eq(out.formScore, 100, 'tracker squat: score 100 (dos droit)')
const bad = createTracker('squat').update(squatPose(175, 0.2))
eq(bad.framingOk, false, 'visibilite faible: framingOk=false')
eq(bad.feedback[0].message, 'Reculez, corps entier visible', 'message de cadrage')
eq(createTracker('pushup').update([]).framingOk, false, 'aucune personne: framingOk=false')

console.log('tous les tests passent')
