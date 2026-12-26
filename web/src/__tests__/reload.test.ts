import { describe, expect, it, vi } from 'vitest'
import { type ReloadEnv, buildLabel, reloadLatest } from '../reload'

function fakeEnv(overrides: Partial<ReloadEnv> = {}) {
	const deleted: string[] = []
	const unregistered: string[] = []
	const env: ReloadEnv = {
		cacheKeys: async () => ['assets-v1', 'pages'],
		deleteCache: async (key) => { deleted.push(key) },
		workers: async () => [{ unregister: async () => { unregistered.push('a') } }, { unregister: async () => { unregistered.push('b') } }],
		refetch: vi.fn(async () => {}),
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
		expect(env.refetch).toHaveBeenCalledWith('/')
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
