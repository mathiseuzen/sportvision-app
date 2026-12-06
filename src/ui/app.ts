import { createVisionEngine } from '../vision'
import type { CameraFacing, ExerciseId, VisionEngine, VisionError, VisionFrame } from '../vision'
import { createOverlay } from './overlay'
import { loadHistory, saveSession } from './history'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const NAMES: Record<ExerciseId, string> = { pushup: 'Pompes', squat: 'Squats' }

const ERRORS: Record<string, [string, string]> = {
  'camera-denied': ['Accès à la caméra refusé', "Autorisez la caméra dans les réglages de votre navigateur (icône cadenas près de l'adresse), puis réessayez."],
  'camera-unavailable': ['Caméra introuvable', "Aucune caméra utilisable (déjà utilisée par une autre application ?). Fermez-la puis réessayez."],
  'model-load': ['Modèle non chargé', 'Vérifiez votre connexion internet (premier chargement) puis réessayez.'],
  unsupported: ['Navigateur non compatible', "Utilisez une version récente de Chrome, Safari ou Firefox, en HTTPS."],
}

/** progress >= TARGET : profondeur atteinte (jauge allumee). A valider avec vision. */
const TARGET = 0.92
const screens = ['home', 'session', 'summary'].map((id) => $(id))
const show = (id: string) => screens.forEach((s) => (s.hidden = s.id !== id))
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export function initApp() {
  const video = $<HTMLVideoElement>('video')
  const overlay = createOverlay($<HTMLCanvasElement>('overlay'), video)
  const exercise = () => (document.querySelector<HTMLInputElement>('input[name=exercise]:checked')!.value as ExerciseId)
  const voiceOn = () => $<HTMLInputElement>('voice').checked

  let engine: VisionEngine | null = null
  let facing: CameraFacing = 'user'
  let runId = 0
  let live = false
  let t0 = 0
  let lastReps = 0
  let scores: number[] = []
  let lastSpoken = { id: '', at: 0 }
  let wake: WakeLockSentinel | null = null
  // dernier etat affiche : evite les ecritures DOM inutiles dans la boucle
  const shown = { hit: false, hint: '', reps: -1, score: '', msgs: '', guide: '', fps: -1 }

  const gauge = $('gauge'), gaugeFill = $('g-fill'), flash = $('flash'), repsEl = $('reps')
  gauge.style.setProperty('--target', String(TARGET))
  function flashRep() {
    for (const el of [flash, repsEl]) { el.classList.remove('go', 'bump'); void el.offsetWidth }
    flash.classList.add('go'); repsEl.classList.add('bump')
  }
  const speak = (text: string) => {
    if (!voiceOn() || !('speechSynthesis' in window)) return
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'fr-FR'
    speechSynthesis.speak(u)
  }
  const vibrate = (p: number | number[]) => voiceOn() && navigator.vibrate?.(p)

  function renderHistory() {
    const h = loadHistory().slice(0, 5)
    $('history-box').hidden = !h.length
    const ul = $('history')
    ul.replaceChildren(...h.map((e) => {
      const li = document.createElement('li')
      const a = document.createElement('span')
      a.textContent = `${new Date(e.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${NAMES[e.exercise]}`
      const b = document.createElement('span')
      b.textContent = `${e.reps} reps · forme ${e.score ?? '--'}`
      li.append(a, b)
      return li
    }))
  }

  function onFrame(f: VisionFrame) {
    overlay.draw(f, facing === 'user', f.feedback.some((x) => x.severity !== 'info'))
    if (!live) return
    // progress absent/NaN -> pas de jauge
    const p = typeof f.progress === 'number' && f.framingOk ? Math.min(1, Math.max(0, f.progress)) : null
    $('gauge').hidden = p === null
    if (p !== null) {
      gaugeFill.style.transform = `scaleY(${p})`
      const hit = p >= TARGET
      if (hit !== shown.hit) { shown.hit = hit; gauge.classList.toggle('hit', hit) }
    }
    const hint = f.hint ?? ''
    if (hint !== shown.hint) { shown.hint = hint; $('hint').textContent = hint }
    if (f.reps !== shown.reps) {
      $('reps').textContent = String(f.reps)
      shown.reps = f.reps
      if (f.reps > lastReps) {
        flashRep()
        if (f.formScore != null) scores.push(f.formScore)
        speak(String(f.reps))
        vibrate(60)
      }
      lastReps = f.reps
    }
    const sc = f.formScore == null ? '--' : String(Math.round(f.formScore))
    if (sc !== shown.score) { $('score').textContent = sc; shown.score = sc }
    if (f.fps !== shown.fps) { $('fps').textContent = `${f.fps} fps`; shown.fps = f.fps }

    const guide = f.framingOk ? '' : f.framingMessage ?? 'Placez votre corps entier dans le cadre'
    if (guide !== shown.guide) {
      shown.guide = guide
      $('frame-guide').hidden = !guide
      $('frame-guide').textContent = guide
    }
    const fb = f.framingOk ? f.feedback.slice(0, 2) : []
    const key = fb.map((x) => x.id + x.message).join('|')
    if (key !== shown.msgs) {
      shown.msgs = key
      $('messages').replaceChildren(...fb.map((x) => {
        const d = document.createElement('div')
        d.className = `msg ${x.severity}`
        d.textContent = x.message
        return d
      }))
      const w = fb.find((x) => x.severity !== 'info')
      if (w && (w.id !== lastSpoken.id || f.timestamp - lastSpoken.at > 4000)) {
        lastSpoken = { id: w.id, at: f.timestamp }
        speak(w.message)
        vibrate([80, 40, 80])
      }
    }
  }

  function showError(e: VisionError | { code: string }) {
    live = false
    $('overlay-msg').hidden = true
    $('countdown').hidden = true
    const [title, hint] = ERRORS[e.code] ?? ERRORS['model-load']
    $('error-title').textContent = title
    $('error-text').textContent = 'message' in e ? e.message : ''
    $('error-hint').textContent = hint
    $('error').hidden = false
    $<HTMLButtonElement>('retry').focus()
  }

  async function startSession() {
    const id = ++runId
    const cancelled = () => id !== runId
    show('session')
    $('error').hidden = true
    live = false
    Object.assign(shown, { hit: false, hint: '', reps: -1, score: '', msgs: '', guide: '', fps: -1 })
    $('reps').textContent = '0'
    $('score').textContent = '--'
    $('messages').replaceChildren()
    $('frame-guide').hidden = true
    $('gauge').hidden = true
    $('hint').textContent = ''
    $('overlay-text').textContent = 'Active ta caméra, on charge le modèle…'
    $('overlay-msg').hidden = false
    video.classList.toggle('mirror', facing === 'user')
    scores = []; lastReps = 0

    if (!navigator.mediaDevices?.getUserMedia) return showError({ code: 'unsupported' })
    engine = createVisionEngine({ video, exercise: exercise(), facing })
    engine.onFrame(onFrame)
    try {
      await engine.start()
    } catch (e) {
      if (!cancelled()) showError(e as VisionError)
      return
    }
    if (cancelled()) return
    wake = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null
    $('overlay-msg').hidden = true
    speak('Mets-toi de profil')
    const cd = $('countdown')
    cd.hidden = false
    for (const n of [3, 2, 1]) {
      const s = document.createElement('span')
      s.textContent = String(n)
      cd.replaceChildren(s)
      if (voiceOn() && n < 3) speak(String(n))
      await new Promise((r) => setTimeout(r, 1000))
      if (cancelled()) return
    }
    cd.hidden = true
    engine.reset()
    t0 = performance.now()
    live = true
    vibrate(100)
    speak('Go')
  }

  function stopEngine() {
    runId++
    live = false
    engine?.stop()
    engine = null
    speechSynthesis?.cancel()
    wake?.release().catch(() => {})
    wake = null
  }

  function finish() {
    const wasLive = lastReps > 0 || live
    const secs = (performance.now() - t0) / 1000
    const reps = lastReps
    const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
    const ex = exercise()
    stopEngine()
    if (!wasLive || !t0 || reps === 0) {
      show('home')
      return
    }
    saveSession({ date: Date.now(), exercise: ex, reps, score, duration: Math.round(secs) })
    $('sum-exo').textContent = NAMES[ex]
    $('sum-reps').textContent = String(reps)
    $('sum-score').textContent = score == null ? '--' : String(score)
    $('sum-time').textContent = fmtTime(secs)
    $('sum-note').textContent = score == null ? '' : score >= 80 ? 'Propre. Continue comme ça.' : 'Ralentis et soigne la forme.'
    renderHistory()
    show('summary')
    $<HTMLButtonElement>('again').focus()
  }

  $('start').addEventListener('click', startSession)
  $('end').addEventListener('click', finish)
  $('again').addEventListener('click', startSession)
  $('sum-home').addEventListener('click', () => show('home'))
  $('retry').addEventListener('click', () => { stopEngine(); startSession() })
  $('error-back').addEventListener('click', () => { stopEngine(); show('home') })
  $('switch').addEventListener('click', async () => {
    if (!engine) return
    facing = facing === 'user' ? 'environment' : 'user'
    video.classList.toggle('mirror', facing === 'user')
    try { await engine.switchCamera() } catch (e) { showError(e as VisionError) }
  })
  document.addEventListener('visibilitychange', () => { if (document.hidden && !$('session').hidden) finish() })

  renderHistory()
  show('home')
}
