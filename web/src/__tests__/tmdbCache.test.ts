import { describe, expect, it } from 'vitest'
import { MAX_PAGES, PAGE_TTL_MS, cachedDiscover } from '../tmdbCache'
import type { Tmdb } from '../types'

/** In-memory stand-in for localStorage */
function memoryStorage() {
	const items = new Map<string, string>()
	return {
		items,
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
	}
}

/** TMDB that answers every page with one movie and counts the requests */
function countingTmdb() {
	const calls: string[] = []
	const tmdb: Tmdb = async (path, params = {}) => {
		calls.push(`${path}?page=${params.page}`)
		const page = Number(params.page ?? 1)
		return {
			total_pages: 9, total_results: 180,
			results: [{ id: page, title: `T${page}`, original_title: `O${page}`, release_date: '2001-02-03', poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: 'long text the game never uses' }],
		}
	}
	return { tmdb, calls }
}

const page = (n: number) => ({ language: 'es-ES', sort_by: 'vote_count.desc', page: n })

describe('TMDB page cache', () => {
	it('serves a page fetched before from the browser, even after a reload', async () => {
		const storage = memoryStorage()
		const { tmdb, calls } = countingTmdb()
		const first = await cachedDiscover(tmdb, storage, () => 0)('/discover/movie', page(3))
		const reloaded = cachedDiscover(tmdb, storage, () => 1000) // a new wrapper reads what the last one saved
		const again = await reloaded('/discover/movie', page(3))
		expect(calls).toEqual(['/discover/movie?page=3'])
		expect(again).toEqual(first)
		expect(again.results[0]).toEqual({ id: 3, title: 'T3', original_title: 'O3', release_date: '2001-02-03', poster_path: '/p.jpg', backdrop_path: '/b.jpg' })
	})

	it('keeps a different entry for each set of parameters', async () => {
		const { tmdb, calls } = countingTmdb()
		const cached = cachedDiscover(tmdb, memoryStorage(), () => 0)
		await cached('/discover/movie', page(1))
		await cached('/discover/movie', { ...page(1), with_genres: 27 })
		expect(calls).toHaveLength(2)
	})

	it('fetches a page again once it is older than the time to live', async () => {
		const { tmdb, calls } = countingTmdb()
		let now = 0
		const cached = cachedDiscover(tmdb, memoryStorage(), () => now)
		await cached('/discover/movie', page(1))
		now = PAGE_TTL_MS - 1
		await cached('/discover/movie', page(1))
		now = PAGE_TTL_MS
		await cached('/discover/movie', page(1))
		expect(calls).toHaveLength(2)
	})

	it('never caches anything but the movie lists', async () => {
		const { tmdb, calls } = countingTmdb()
		const storage = memoryStorage()
		const cached = cachedDiscover(tmdb, storage, () => 0)
		await cached('/movie/7', { language: 'es-ES' })
		await cached('/movie/7', { language: 'es-ES' })
		expect(calls).toHaveLength(2)
		expect(storage.items.size).toBe(0)
	})

	it('keeps only the most recent pages, forgetting the oldest first', async () => {
		const { tmdb, calls } = countingTmdb()
		let now = 0
		const storage = memoryStorage()
		const cached = cachedDiscover(tmdb, storage, () => now++)
		for (let n = 1; n <= MAX_PAGES + 1; n++) await cached('/discover/movie', page(n))
		const reloaded = cachedDiscover(tmdb, storage, () => now)
		await reloaded('/discover/movie', page(MAX_PAGES + 1)) // newest: still cached
		await reloaded('/discover/movie', page(1)) // oldest: forgotten
		expect(calls).toHaveLength(MAX_PAGES + 2)
		expect(calls.at(-1)).toBe('/discover/movie?page=1')
	})

	it.each([
		['no storage at all', null],
		['storage that refuses to save', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }],
		['storage holding garbage', { getItem: () => '{not json', setItem: () => {} }],
	])('still answers with %s', async (_, storage) => {
		const { tmdb, calls } = countingTmdb()
		const data = await cachedDiscover(tmdb, storage, () => 0)('/discover/movie', page(2))
		expect(data.results[0].id).toBe(2)
		expect(calls).toHaveLength(1)
	})
})
