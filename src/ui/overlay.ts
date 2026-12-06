import type { VisionFrame } from '../vision'

// Liaisons MediaPipe Pose (corps, sans le visage detaille)
const LINKS = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32],[0,11],[0,12]]
const MIN_VIS = 0.5

/** Dessin du squelette. Les mesures de layout ne sont lues que dans layout() (resize), jamais dans draw(). */
export function createOverlay(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  const ctx = canvas.getContext('2d')!
  let w = 0, h = 0, scale = 1, ox = 0, oy = 0, dpr = 1

  function layout() {
    dpr = Math.min(devicePixelRatio || 1, 2)
    w = canvas.clientWidth; h = canvas.clientHeight
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
    const vw = video.videoWidth || w, vh = video.videoHeight || h
    // la video est en object-fit: cover : meme transformation pour les points
    scale = Math.max(w / vw, h / vh)
    ox = (w - vw * scale) / 2; oy = (h - vh * scale) / 2
  }
  addEventListener('resize', layout)
  video.addEventListener('loadedmetadata', layout)
  video.addEventListener('resize', layout)

  function draw(f: VisionFrame, mirror: boolean, bad: boolean) {
    if (!w) layout()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const L = f.landmarks
    if (!L.length) return
    const vw = video.videoWidth, vh = video.videoHeight
    const px = (i: number) => { const x = mirror ? 1 - L[i].x : L[i].x; return x * vw * scale + ox }
    const py = (i: number) => L[i].y * vh * scale + oy
    const ok = (i: number) => L[i] && L[i].visibility >= MIN_VIS
    ctx.lineCap = 'round'
    ctx.strokeStyle = bad ? '#ff5a2c' : '#d4ff1a'
    ctx.fillStyle = '#fff'
    ctx.lineWidth = 5
    ctx.beginPath()
    for (const [a, b] of LINKS) if (ok(a) && ok(b)) { ctx.moveTo(px(a), py(a)); ctx.lineTo(px(b), py(b)) }
    ctx.stroke()
    ctx.beginPath()
    for (let i = 11; i <= 32; i++) if (ok(i)) { ctx.moveTo(px(i) + 5, py(i)); ctx.arc(px(i), py(i), 5, 0, 6.2832) }
    ctx.fill()
  }
  return { draw }
}
