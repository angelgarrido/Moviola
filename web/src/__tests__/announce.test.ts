import { describe, expect, it } from 'vitest'
import { HEADLINES, announce } from '../announce'
import { defaultOptions } from '../game'
import type { Fx, Snapshot } from '../types'

function snapshot(scores = [0, 0]): Snapshot {
	const teams = scores.map((score, id) => ({ id, name: `Equipo ${'AB'[id]}`, color: '#fff', avatar: 'a', score, steals: 2, timeline: [], pads: 0 }))
	return { v: 1, room: 'TEST1', phase: 'guess', opts: defaultOptions(), teams, turn: 0, owner: 0, actor: 0, kind: 'turn' }
}

let nextId = 1
const fx = (kind: Fx['kind'], team?: number, text?: string): Fx => ({ id: nextId++, kind, team, text })

describe('announcer card', () => {
	it.each([
		['correct', 'good', true],
		['wrong', 'bad', false],
		['placed', 'good', false],
		['misplaced', 'bad', false],
		['steal', 'info', true],
	] as const)('a %s effect makes a %s card (flash: %s)', (kind, tone, big) => {
		const card = announce(snapshot(), [fx(kind, 1)])
		expect(card).toMatchObject({ kind, tone, big, team: 1 })
		expect(HEADLINES[kind]).toContain(card!.headline)
	})

	it('picks the same headline for the same effect, so every device shows the same one', () => {
		const effect = fx('wrong', 0)
		expect(announce(snapshot(), [effect])!.headline).toBe(announce(snapshot(), [effect])!.headline)
	})

	it("adds the announced team's points, and only that team's", () => {
		const card = announce(snapshot(), [fx('score', 1, '+2'), fx('score', 0, '+5'), fx('placed', 0)])
		expect(card!.detail).toBe('Equipo A · +5')
	})

	it('a fail followed by a rebound says who gets the rebound', () => {
		const card = announce(snapshot(), [fx('score', 0, '-2'), fx('wrong', 0), fx('rebound', 1, '¡Rebote!')])
		expect(card).toMatchObject({ kind: 'wrong', team: 0, detail: 'Equipo A · -2 · Rebote para Equipo B' })
	})

	it('a rebound on its own says who gets it', () => {
		const card = announce(snapshot(), [fx('rebound', 1, '¡Rebote!')])
		expect(card).toMatchObject({ kind: 'rebound', headline: '¡Rebote!', detail: 'para Equipo B', big: false })
	})

	it('«¡Lo sé!» asks the team to say it aloud', () => {
		const card = announce(snapshot(), [fx('know', 0)])
		expect(card).toMatchObject({ kind: 'know', team: 0, tone: 'info', big: false, detail: 'Equipo A · ¡decidlo en voz alta!' })
		expect(HEADLINES.know).toContain(card!.headline)
	})

	it('uncovering shows the title big, so the room can judge the answer', () => {
		const card = announce(snapshot(), [fx('uncover', 1, 'La película secreta')])
		expect(card).toMatchObject({ kind: 'uncover', team: 1, headline: 'La película secreta', detail: '¿Lo ha dicho bien Equipo B?' })
	})

	it('a steal names the thief and the team robbed', () => {
		const card = announce({ ...snapshot(), owner: 0 }, [fx('steal', 1, '¡Robo!')])
		expect(card).toMatchObject({ headline: '¡Robo!', detail: 'Equipo B roba a Equipo A' })
	})

	it.each([
		['the winner', [3, 7], 'Gana Equipo B', 1],
		['a tie', [4, 4], '¡Empate!', undefined],
	])('the end of the game announces %s', (_, scores, detail, team) => {
		const card = announce(snapshot(scores), [fx('end')])
		expect(card).toMatchObject({ kind: 'end', big: true, detail })
		expect(card!.team).toBe(team)
	})

	it('breaks a tie on points by the longer timeline, like the end screen', () => {
		const s = snapshot([4, 4])
		s.teams[0].timeline = [{ year: 1999, title: 'X' }]
		expect(announce(s, [fx('end')])!.detail).toBe('Gana Equipo A')
	})

	it.each([
		['nothing', []],
		['a manual score correction', [fx('score', 0, '+1')]],
	])('announces nothing for %s', (_, effects) => {
		expect(announce(snapshot(), effects)).toBeNull()
	})
})
