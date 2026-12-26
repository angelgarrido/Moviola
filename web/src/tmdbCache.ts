// Keeps TMDB's movie lists (`/discover/movie`, 20 movies a page) in the host's browser, so playing
// the same categories again doesn't fetch the same pages again. Only the lists: a movie's detail and
// frames are fetched once per turn anyway.
import type { Tmdb } from './types'

/** Rankings by vote count move slowly; a month keeps new releases from staying out for long */
export const PAGE_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** About 2 KB each once slimmed, so about 1 MB: well inside the usual 5 MB of localStorage */
export const MAX_PAGES = 500
const KEY = 'moviolaPages'

type PageStorage = Pick<Storage, 'getItem' | 'setItem'>

interface CachedPage {
	at: number
	data: { total_pages: number; total_results: number; results: unknown[] }
}

export function cachedDiscover(tmdb: Tmdb, storage: PageStorage | null, now: () => number = Date.now): Tmdb {
	// Insertion order is age order: a page fetched again is deleted and added back at the end
	const pages = new Map<string, CachedPage>(load(storage))
	return async (path, params = {}) => {
		if (path !== '/discover/movie') return tmdb(path, params)
		const key = JSON.stringify(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)))
		const hit = pages.get(key)
		if (hit && now() - hit.at < PAGE_TTL_MS) return hit.data
		const data = slim(await tmdb(path, params))
		pages.delete(key)
		pages.set(key, { at: now(), data })
		for (const oldest of pages.keys()) {
			if (pages.size <= MAX_PAGES) break
			pages.delete(oldest)
		}
		save(storage, pages)
		return data
	}
}

/** Only what the game reads from each movie */
function slim(data: any): CachedPage['data'] {
	return {
		total_pages: data.total_pages,
		total_results: data.total_results,
		results: (data.results ?? []).map((m: any) => ({
			id: m.id, title: m.title, original_title: m.original_title, release_date: m.release_date, poster_path: m.poster_path, backdrop_path: m.backdrop_path,
		})),
	}
}

function load(storage: PageStorage | null): [string, CachedPage][] {
	try {
		const stored = JSON.parse(storage?.getItem(KEY) ?? '[]')
		return Array.isArray(stored) ? stored : []
	} catch {
		return [] // unreadable: start empty and overwrite it on the next save
	}
}

function save(storage: PageStorage | null, pages: Map<string, CachedPage>) {
	try {
		storage?.setItem(KEY, JSON.stringify([...pages]))
	} catch {
		// full or blocked: the pages stay cached until the page closes
	}
}
