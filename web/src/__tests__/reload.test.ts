import { describe, expect, it, vi } from 'vitest'
import { type ReloadEnv, buildLabel, offersReload, reloadLatest } from '../reload'

function fakeEnv(overrides: Partial<ReloadEnv> = {}) {
	const deleted: string[] = []
	const unregistered: string[] = []
	const env: ReloadEnv = {
		cacheKeys: async () => ['assets-v1', 'pages'],
		deleteCache: async (key) => { deleted.push(key) },
		workers: async () => [{ unregister: async () => { unregistered.push('a') } }, { unregister: async () => { unregistered.push('b') } }],
		refetch: vi.fn(async () => {}),
		loaded: () => ['/assets/index-abc.js', '/logo.svg', '/sounds/clapper.mp3'],
		path: '/',
		search: '',
		now: () => 1234,
		go: vi.fn(),
		...overrides,
	}
	return { env, deleted, unregistered }
}

describe('reloadLatest', () => {
	it('empties the caches, drops the workers, refetches the page and then navigates past the cache', async () => {
		const { env, deleted, unregistered } = fakeEnv()
		await reloadLatest(env)
		expect(deleted).toEqual(['assets-v1', 'pages'])
		expect(unregistered).toEqual(['a', 'b'])
		// The page itself and every file it had loaded, each fetched again past the browser's cache
		expect((env.refetch as ReturnType<typeof vi.fn>).mock.calls.map(([url]) => url)).toEqual(['/', '/assets/index-abc.js', '/logo.svg', '/sounds/clapper.mp3'])
		expect(env.go).toHaveBeenCalledTimes(1)
		expect(env.go).toHaveBeenCalledWith('/?v=1234')
	})

	it.each([
		['the cache list', { cacheKeys: async () => { throw new Error('no caches') } }],
		['deleting a cache', { deleteCache: async () => { throw new Error('denied') } }],
		['the worker list', { workers: async () => { throw new Error('no workers') } }],
		['the refetch', { refetch: async () => { throw new Error('offline') } }],
	] as [string, Partial<ReloadEnv>][])('still reloads when %s fails', async (_what, broken) => {
		const { env } = fakeEnv(broken)
		await reloadLatest(env)
		expect(env.go).toHaveBeenCalledWith('/?v=1234')
	})

	it('refetches each file once, and a file that fails does not stop the others', async () => {
		const asked: string[] = []
		const { env } = fakeEnv({
			loaded: () => ['/logo.svg', '/logo.svg', '/', '/gone.png', '/favicon.svg'],
			refetch: async (url) => {
				asked.push(url)
				if (url === '/gone.png') throw new Error('404')
			},
		})
		await reloadLatest(env)
		expect(asked).toEqual(['/', '/logo.svg', '/gone.png', '/favicon.svg'])
		expect(env.go).toHaveBeenCalledWith('/?v=1234')
	})

	it('still reloads when the list of loaded files cannot be read', async () => {
		const { env } = fakeEnv({ loaded: () => { throw new Error('no performance api') } })
		await reloadLatest(env)
		expect(env.refetch).toHaveBeenCalledWith('/')
		expect(env.go).toHaveBeenCalledWith('/?v=1234')
	})

	it.each([
		['/juego/', '', '/juego/?v=1234'],
		// Demo mode lives in the query and has to survive the reload
		['/', '?demo', '/?demo=&v=1234'],
		// A second press replaces the first stamp instead of piling them up
		['/', '?demo&v=99', '/?demo=&v=1234'],
	])('keeps the page %s%s and stamps it once', async (path, search, expected) => {
		const { env } = fakeEnv({ path, search })
		await reloadLatest(env)
		expect(env.go).toHaveBeenCalledWith(expected)
	})
})

describe('buildLabel', () => {
	it('says when this copy of the game was built, in Spanish', () => {
		expect(buildLabel('2026-12-26T16:05:00Z', 'Europe/Madrid')).toBe('Versión del 26 dic, 17:05')
	})

	it.each([[undefined], [''], ['not a date']])('says nothing without a build time (%j)', (stamp) => {
		expect(buildLabel(stamp, 'Europe/Madrid')).toBe('')
	})
})

describe('offersReload', () => {
	it.each([
		['dev', true],
		['angel', true],
		// No stage: demo mode or a local build
		[undefined, true],
		['', true],
		['prod', false],
	])('on stage %j the reload button shows: %s', (stage, shown) => {
		expect(offersReload(stage)).toBe(shown)
	})
})
