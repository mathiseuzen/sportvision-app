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
  const evs = seq.map((a, i) => c.update(a, i * 1000)).filter(Boolean)
  return { c, evs }
}
let r = run(undefined, [170, 150, 120, 95, 90, 110, 150, 165])
eq(r.c.reps, 1, 'squat complet = 1 rep')
r = run(undefined, [170, 150, 120, 125, 150, 165])
eq(r.c.reps, 0, 'descente partielle = 0 rep')
eq(r.evs[0]?.type, 'partial', 'evenement partial')
r = run(undefined, [170, 101, 99, 101, 99, 101, 150, 170]) // bruit autour du seuil bas
eq(r.c.reps, 1, 'hysteresis: bruit au seuil = 1 seule rep')
r = run(undefined, [170, 90, 152, 90, 152, 90, 165]) // remonte sans repasser au-dessus de upAbove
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
eq(bad.feedback[0].message, 'Épaule hors cadre, recule un peu', 'message de cadrage precis')
eq(createTracker('pushup').update([]).framingOk, false, 'aucune personne: framingOk=false')

// cadrage reduit : tete/mains/autre cote ignores, point legerement hors cadre tolere, cheville absente nommee
const sq = squatPose(175)
for (const i of [0, 15, 16, 12, 24, 26, 28]) sq[i] = { ...sq[i], visibility: 0 } // tete, mains, cote droit
eq(createTracker('squat').update(sq).framingOk, true, 'squat: seuls epaule/hanche/genou/cheville du cote suivi requis')
const edge = squatPose(175); edge[27] = { ...edge[27], y: 1.1 }
eq(createTracker('squat').update(edge).framingOk, true, 'cheville legerement hors cadre tolérée')
const noAnkle = squatPose(175); noAnkle[27] = { ...noAnkle[27], visibility: 0 }; noAnkle[28] = { ...noAnkle[28], visibility: 0 }
eq(createTracker('squat').update(noAnkle).feedback[0].message, 'Cheville hors cadre, recule un peu', 'message cheville')
// pompe : cheville absente -> genou, comptage non bloque
const pushPose = (elbowDeg: number, ankle = true): Landmark[] => {
  const a = (elbowDeg * Math.PI) / 180
  const sh: [number, number] = [0.3, 0.5], el: [number, number] = [0.3, 0.7]
  const wr: [number, number] = [0.3 + 0.2 * Math.sin(a), 0.7 - 0.2 * Math.cos(a)]
  const hip: [number, number] = [0.5, 0.5], kn: [number, number] = [0.7, 0.5], an: [number, number] = [0.9, 0.5]
  const p = pose({ 11: sh, 13: el, 15: wr, 23: hip, 25: kn, 27: an })
  if (!ankle) p[27] = { ...p[27], visibility: 0 }
  return p
}
const pu = createTracker('pushup').update(pushPose(170, false))
eq(pu.framingOk && pu.angles.bodyLine !== undefined, true, 'pompe: genou remplace cheville (bodyLine degrade)')
const puBad = pushPose(170, false); puBad[25] = { ...puBad[25], visibility: 0 }
eq(createTracker('pushup').update(puBad).feedback[0].message, 'Cheville hors cadre, recule un peu', 'pompe: ni cheville ni genou')

// --- progress, hint, bruit, perte de visibilite
const ang = (seq: number[], per = 4) => seq.flatMap((k) => Array(per).fill(k) as number[])
const t2 = createTracker('squat')
const prog: number[] = [], hints = new Set<string | null>()
for (const k of ang([175, 160, 145, 130, 115, 100, 90])) { const o = t2.update(squatPose(k)); prog.push(o.progress); hints.add(o.hint) }
eq(prog.every((p, i) => i === 0 || p >= prog[i - 1] - 1e-9), true, 'progress monotone a la descente')
eq(prog[0] < 0.05 && prog[prog.length - 1] > 0.95, true, 'progress 0 en haut, ~1 en bas')
eq(hints.has('Descends encore'), true, 'hint descente')
eq(t2.update(squatPose(90)).hint, 'Remonte', 'hint au fond')
for (let i = 0; i < 4; i++) t2.update(squatPose(130))
eq(t2.update(squatPose(130)).hint, 'Remonte complètement', 'hint a la remontee')

// bruit gaussien-ish deterministe + 5 reps
let seed = 1
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2
const t3 = createTracker('squat')
let o3 = t3.update(squatPose(175))
for (let rep = 0; rep < 5; rep++)
  for (const k of ang([175, 150, 125, 100, 95, 100, 125, 150, 175], 5)) o3 = t3.update(squatPose(k + rnd() * 6))
eq(o3.reps, 5, 'bruit +-6deg : 5 reps comptees')
// perte brève : reps conservees et framingOk tenu, puis signalement
const lostFrames = Array.from({ length: 3 }, () => t3.update(squatPose(175, 0.1)))
eq(lostFrames.every((f) => f.framingOk && f.reps === 5), true, 'perte breve tolerée')
for (let i = 0; i < 10; i++) o3 = t3.update(squatPose(175, 0.1))
eq(o3.framingOk, false, 'perte longue signalee')
eq(o3.reps, 5, 'reps conservees apres perte')
// rep partielle signalee
const t4 = createTracker('squat')
for (const k of ang([175, 140, 125, 140, 175])) t4.update(squatPose(k))
eq(t4.update(squatPose(175)).hint, 'Descends plus bas', 'rep partielle: hint profondeur')
// anti-rebond
const rb = createRepCounter({ ...CONFIG.squat.rep, minRepMs: 400 })
rb.update(90, 0); rb.update(170, 33); rb.update(90, 66); rb.update(170, 99)
eq(rb.reps, 1, 'anti-rebond: 2e rep < 400ms ignoree')

console.log('tous les tests passent')
