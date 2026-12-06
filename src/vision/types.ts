/** Contrat vision -> ui-ux. Les coordonnees sont normalisees 0..1 (repere image NON miroite). */
export type ExerciseId = 'squat' | 'pushup'
export type Phase = 'up' | 'down'
export type CameraFacing = 'user' | 'environment'

export interface Landmark {
  x: number
  y: number
  z: number
  /** 0..1 */
  visibility: number
}

/** Angles en degres, cote le mieux visible. Absent = non calculable cette frame. */
export interface Angles {
  elbow?: number
  knee?: number
  /** epaule-hanche-genou */
  hip?: number
  /** epaule-hanche-cheville : 180 = corps gisant bien aligne */
  bodyLine?: number
  /** inclinaison du tronc par rapport a la verticale (0 = droit) */
  torsoLean?: number
}

export interface Feedback {
  id: string
  severity: 'info' | 'warn' | 'error'
  /** Message court en francais */
  message: string
}

export interface VisionFrame {
  /** 33 points MediaPipe, vide si aucune personne detectee */
  landmarks: Landmark[]
  angles: Angles
  reps: number
  feedback: Feedback[]
  // extras
  /** Score de forme 0-100 de la derniere rep terminee (null avant la 1re rep) */
  formScore: number | null
  phase: Phase
  /** Vrai si les points cles sont visibles; sinon reps/angles sont gelés */
  framingOk: boolean
  /** Ex: "Reculez, corps entier visible" quand framingOk est faux */
  framingMessage?: string
  /** 0 = position haute, 1 = profondeur cible atteinte (angle principal, lisse) */
  progress: number
  /** Consigne courte FR selon la phase (ex. "Descends encore"), null si rien a dire */
  hint: string | null
  fps: number
  /** performance.now() ms */
  timestamp: number
}

export type VisionErrorCode = 'camera-denied' | 'camera-unavailable' | 'model-load' | 'unsupported'

export interface VisionError {
  code: VisionErrorCode
  message: string
}

export type FrameCallback = (frame: VisionFrame) => void

export interface VisionEngineOptions {
  video: HTMLVideoElement
  exercise: ExerciseId
  facing?: CameraFacing
  /** Defaut : /models/pose_landmarker_lite.task (fichier dans public/models) */
  modelUrl?: string
  /** Defaut : CDN jsdelivr epingle sur la version du paquet */
  wasmUrl?: string
}

export interface VisionEngine {
  start(): Promise<void>
  stop(): void
  setExercise(exercise: ExerciseId): void
  onFrame(cb: FrameCallback): () => void
  onError(cb: (e: VisionError) => void): () => void
  switchCamera(): Promise<void>
  /** Remet les reps a 0 */
  reset(): void
}
