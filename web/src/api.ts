// Llamadas al backend: crear sala, unirse y TMDB a través del proxy (la clave vive en el servidor).
// Sin backend configurado, o con ?demo en la dirección, todo funciona en local con datos inventados.
import { demoImage, demoTmdb } from './demo'
import type { Role, Tmdb } from './types'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '')
export const DEMO = !API_URL || new URLSearchParams(location.search).has('demo')

export interface Session {
	room: string
	role: Role
	token: string
}

const ROOM_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789'
const demoRoomCode = () => Array.from({ length: 5 }, () => ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]).join('')

async function post<T>(path: string, body?: unknown): Promise<T> {
	let response: Response
	try {
		response = await fetch(`${API_URL}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
	} catch {
		throw new Error('No se ha podido conectar con el servidor. Comprueba la conexión.')
	}
	const data = await response.json().catch(() => ({}))
	if (!response.ok) throw new Error(data.error ?? `El servidor ha respondido con el error ${response.status}.`)
	return data as T
}

export const createRoom = (): Promise<Session> =>
	DEMO ? Promise.resolve({ room: demoRoomCode(), role: 'host', token: 'demo' }) : post<Session>('rooms')

export const joinRoom = (room: string): Promise<Session> =>
	DEMO ? Promise.resolve({ room, role: 'pad', token: 'demo' }) : post<Session>(`rooms/${encodeURIComponent(room)}/join`, { role: 'pad' })

export function makeTmdb(token: string): Tmdb {
	if (DEMO) return demoTmdb
	return async (path, params = {}) => {
		const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
		let response: Response
		try {
			response = await fetch(`${API_URL}/tmdb${path}?${query}`, { headers: { authorization: `Bearer ${token}` } })
		} catch {
			throw new Error('No se ha podido conectar con TMDB. Comprueba la conexión.')
		}
		if (!response.ok) throw new Error(`TMDB ha respondido con el error ${response.status}. Prueba otra vez en un momento.`)
		return response.json()
	}
}

export const imageUrl = (path: string, size: 'w1280' | 'w780' | 'w185') => (path.startsWith('demo:') ? demoImage(path) : `https://image.tmdb.org/t/p/${size}${path}`)
