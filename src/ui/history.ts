import type { ExerciseId } from '../vision'

export interface SessionEntry { date: number; exercise: ExerciseId; reps: number; score: number | null; duration: number }
const KEY = 'sportvision.history'

export function loadHistory(): SessionEntry[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}

export function saveSession(e: SessionEntry) {
  try { localStorage.setItem(KEY, JSON.stringify([e, ...loadHistory()].slice(0, 50))) } catch { /* stockage plein ou bloque : non critique */ }
}
