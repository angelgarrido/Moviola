// What the screen keeps in its tab so a reload goes back into the same room: the room session
// and the saved game. Pure: the caller reads and writes the storage.
import type { Session } from './api'

/** Too close to expiring to be worth going back in: the room would close mid-turn */
const MARGIN_MS = 60_000

export interface SavedHost {
	session: Session
	game: unknown
}

/** The saved screen session, or null when there is none, it is unreadable, or its room token has run out */
export function readSavedHost(raw: string | null, now = Date.now()): SavedHost | null {
	if (!raw) return null
	let parsed: Partial<SavedHost> | null
	try {
		parsed = JSON.parse(raw)
	} catch {
		return null
	}
	const session = parsed?.session
	if (!session || session.role !== 'host' || typeof session.room !== 'string' || typeof session.token !== 'string') return null
	if (session.token !== 'demo' && !(expiresAt(session.token) > now + MARGIN_MS)) return null
	return { session, game: parsed?.game }
}

/** When a room token expires, in ms; 0 when it can't be read. Only reads it: the server checks the signature. */
function expiresAt(token: string): number {
	try {
		const payload = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')
		const exp = JSON.parse(atob(payload)).exp
		return typeof exp === 'number' ? exp * 1000 : 0
	} catch {
		return 0
	}
}
