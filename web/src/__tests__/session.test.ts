import { describe, expect, it } from 'vitest'
import { readSavedHost } from '../session'

const NOW = 1_800_000_000_000
const token = (exp: unknown) => `${Buffer.from(JSON.stringify({ room: 'ABCDE', role: 'host', exp })).toString('base64url')}.signature`
const saved = (tokenValue: string, extra: object = {}) => JSON.stringify({ session: { room: 'ABCDE', role: 'host', token: tokenValue }, game: { version: 1 }, ...extra })

describe('saved TV session after a reload', () => {
	it('gives back the room and the game while the room token is still good', () => {
		const result = readSavedHost(saved(token(NOW / 1000 + 3600)), NOW)
		expect(result?.session.room).toBe('ABCDE')
		expect(result?.game).toEqual({ version: 1 })
	})

	it('accepts the demo token, which never expires', () => {
		expect(readSavedHost(saved('demo'), NOW)?.session.token).toBe('demo')
	})

	it.each([
		['nothing saved', null],
		['broken JSON', '{nope'],
		['a token that has expired', saved(token(NOW / 1000 - 1))],
		['a token about to expire', saved(token(NOW / 1000 + 30))],
		['a token without an expiry', saved(token('soon'))],
		['a token that is not a token', saved('garbage')],
		['a phone session, not a screen', JSON.stringify({ session: { room: 'ABCDE', role: 'pad', token: 'demo' }, game: {} })],
		['no room', JSON.stringify({ session: { role: 'host', token: 'demo' }, game: {} })],
	])('ignores %s', (_, raw) => {
		expect(readSavedHost(raw, NOW)).toBeNull()
	})
})
