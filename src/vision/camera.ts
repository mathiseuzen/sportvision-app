import type { CameraFacing, VisionError } from './types'

export function cameraError(e: unknown): VisionError {
  const name = (e as DOMException)?.name
  if (!navigator.mediaDevices?.getUserMedia) return { code: 'unsupported', message: 'Caméra non supportée (HTTPS requis).' }
  if (name === 'NotAllowedError' || name === 'SecurityError') return { code: 'camera-denied', message: 'Accès à la caméra refusé. Autorisez-la dans le navigateur.' }
  return { code: 'camera-unavailable', message: 'Caméra introuvable ou déjà utilisée.' }
}

/** Ouvre la camera (resolution moderee pour tenir la fluidite sur mobile) et la branche sur la video. */
export async function openCamera(video: HTMLVideoElement, facing: CameraFacing): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw cameraError(null)
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } },
    })
  } catch (e) {
    throw cameraError(e)
  }
  video.srcObject = stream
  video.muted = true
  video.playsInline = true // iOS
  await video.play()
  return stream
}

export function closeCamera(video: HTMLVideoElement, stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
  video.srcObject = null
}
