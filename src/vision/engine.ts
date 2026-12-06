import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { closeCamera, openCamera } from './camera'
import { createTracker } from './exercises'
import type { CameraFacing, ExerciseId, FrameCallback, Landmark, VisionEngine, VisionEngineOptions, VisionError } from './types'

// Modele : public/models/pose_landmarker_lite.task (servi en statique, aucune cle). Variante "full"/"heavy" : changer modelUrl.
export const DEFAULT_MODEL_URL = '/models/pose_landmarker_lite.task'
// Runtime WASM : CDN pinne sur la version installee (1.3.0). Pour du 100 % local, copier node_modules/@mediapipe/tasks-vision/wasm vers public/ et passer wasmUrl.
export const DEFAULT_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm'

async function loadLandmarker(wasmUrl: string, modelUrl: string): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(wasmUrl)
  const make = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    })
  try {
    return await make('GPU')
  } catch {
    return await make('CPU')
  }
}

const isVisionError = (e: unknown): e is VisionError => typeof e === 'object' && e !== null && 'code' in e

export function createVisionEngine(opts: VisionEngineOptions): VisionEngine {
  const { video } = opts
  const tracker = createTracker(opts.exercise)
  const frameCbs = new Set<FrameCallback>()
  const errCbs = new Set<(e: VisionError) => void>()
  let facing: CameraFacing = opts.facing ?? 'user'
  let stream: MediaStream | null = null
  let landmarker: PoseLandmarker | null = null
  let raf = 0
  let running = false
  let lastVideoTime = -1
  let lastTs = 0
  let fps = 0

  const fail = (e: unknown) => {
    const err: VisionError = isVisionError(e) ? e : { code: 'model-load', message: 'Chargement du modèle impossible.' }
    errCbs.forEach((cb) => cb(err))
    return err
  }

  function loop() {
    if (!running) return
    raf = requestAnimationFrame(loop)
    if (!landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return
    lastVideoTime = video.currentTime
    const now = performance.now()
    const res = landmarker.detectForVideo(video, now)
    if (lastTs) fps = fps ? fps * 0.9 + (1000 / (now - lastTs)) * 0.1 : 1000 / (now - lastTs)
    lastTs = now
    const landmarks: Landmark[] = (res.landmarks[0] ?? []).map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 0 }))
    const a = tracker.update(landmarks, video.videoWidth / (video.videoHeight || 1), now)
    const frame = { landmarks, ...a, fps: Math.round(fps), timestamp: now }
    frameCbs.forEach((cb) => cb(frame))
  }

  async function start() {
    if (running) return
    try {
      stream = await openCamera(video, facing)
      landmarker ??= await loadLandmarker(opts.wasmUrl ?? DEFAULT_WASM_URL, opts.modelUrl ?? DEFAULT_MODEL_URL)
    } catch (e) {
      closeCamera(video, stream)
      stream = null
      throw fail(e)
    }
    running = true
    lastVideoTime = -1
    lastTs = 0
    loop()
  }

  function stop() {
    running = false
    cancelAnimationFrame(raf)
    closeCamera(video, stream)
    stream = null
  }

  return {
    start,
    stop,
    setExercise: (e: ExerciseId) => tracker.setExercise(e),
    onFrame(cb) { frameCbs.add(cb); return () => frameCbs.delete(cb) },
    onError(cb) { errCbs.add(cb); return () => errCbs.delete(cb) },
    reset: () => tracker.reset(),
    async switchCamera() {
      facing = facing === 'user' ? 'environment' : 'user'
      const wasRunning = running
      stop()
      if (wasRunning) await start()
    },
  }
}
