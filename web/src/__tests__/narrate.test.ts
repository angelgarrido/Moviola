import { describe, expect, it } from 'vitest'
import { defaultOptions } from '../game'
import { attentionKey, padStep, tvLine } from '../narrate'
import type { Snapshot } from '../types'

const guess = (extra: Partial<NonNullable<Snapshot['guess']>> = {}): Snapshot['guess'] => ({
	msg: '', triesLeft: 2, canHint: true, canOpen: true, hinting: false, stealable: true, worth: 3, ...extra,
})

function snapshot(extra: Partial<Snapshot> = {}): Snapshot {
	const teams = ['Rojos', 'Azules', 'Verdes'].map((name, id) => ({ id, name, color: '#fff', avatar: 'a', score: 0, steals: 2, timeline: [], pads: 1 }))
	return { v: 1, room: 'TEST1', phase: 'guess', opts: defaultOptions(), teams, turn: 0, owner: 0, actor: 0, kind: 'turn', guess: guess(), ...extra }
}

describe('TV line', () => {
	it.each([
		['the team in turn guessing', snapshot(), 'Adivina Rojos · vale 3'],
		['a rebound', snapshot({ actor: 1, kind: 'rebound', guess: guess({ worth: 2 }) }), 'Rebote para Azules · vale 2'],
		['a steal', snapshot({ actor: 2, kind: 'steal', guess: guess({ worth: 3 }) }), '¡Verdes roba! · vale 3 · −3 si falla'],
		['the moviola running', snapshot({ guess: guess({ hinting: true, worth: 1 }) }), 'Moviola en marcha · vale 1'],
		['«¡Lo sé!»', snapshot({ guess: guess({ claimed: true }) }), '¡Rojos lo sabe! Escuchad su respuesta'],
		['the uncovered title', snapshot({ guess: guess({ claimed: true, answer: { title: 'Tiburón' } }) }), '«Tiburón» · ¿lo ha dicho bien Rojos?'],
		['the uncovered title of a saga', snapshot({ guess: guess({ claimed: true, answer: { title: 'Tiburón 2', saga: 'Tiburón' } }) }), '«Tiburón 2» (saga Tiburón) · ¿lo ha dicho bien Rojos?'],
		['the pass screen', snapshot({ phase: 'pass', guess: undefined }), 'Le toca a Rojos: que pulse «¡Acción!»'],
		['the reveal', snapshot({ phase: 'reveal', guess: undefined, reveal: { title: 'Tiburón', year: 1975, log: [], last: false } }), 'Era «Tiburón» (1975)'],
	])('says what is happening during %s', (_, s, text) => {
		expect(tvLine(s)?.text).toBe(text)
	})

	it.each([
		['a failed guess', 'bad', '✗ Rojos falla: -1 · ahora coloca Rojos'],
		['a right guess', 'good', '✓ Rojos acierta la película: +3 · ahora coloca Rojos'],
		['«No lo sé»', 'info', 'Rojos no la sabe · ahora coloca Rojos'],
	] as const)('keeps the movie result on screen while the team places, after %s', (_, tone, text) => {
		const msg = `${text.replace(/^[✓✗] /, '').replace(' · ahora coloca Rojos', '')}.` // the log line ends with a period
		const s = snapshot({ phase: 'place', guess: undefined, place: { msg, tone, help: '', line: [] } })
		expect(tvLine(s)).toEqual({ text, tone })
	})

	it('puts the title first once the guessing is over', () => {
		const s = snapshot({ phase: 'place', guess: undefined, place: { msg: 'Rojos no la sabe.', tone: 'info', help: '', line: [], title: 'Tiburón' } })
		expect(tvLine(s)?.text).toBe('«Tiburón» · Rojos no la sabe · ahora coloca Rojos')
	})

	it('says who places a line rebound', () => {
		const s = snapshot({ phase: 'place', actor: 1, kind: 'lineRebound', guess: undefined, place: { msg: 'Rojos la coloca mal: -1.', tone: 'bad', help: '', line: [] } })
		expect(tvLine(s)?.text).toBe('✗ Rojos la coloca mal: -1 · rebote de línea para Azules')
	})

	it.each([['lobby'], ['end']] as const)('says nothing in the %s', (phase) => {
		expect(tvLine(snapshot({ phase, guess: undefined }))).toBeNull()
	})
})

describe('step on each phone', () => {
	it.each([
		['the answering team, aloud', snapshot(), 0, 'Os toca. Si la sabéis, pulsad «¡Lo sé!» y decidla en voz alta; si no, «No lo sé».'],
		['the answering team, typing', snapshot({ opts: { ...defaultOptions(), aloud: false } }), 0, 'Os toca: escribid el título y elegidlo de la lista.'],
		['the answering team after «¡Lo sé!»', snapshot({ guess: guess({ claimed: true }) }), 0, 'Decid la película en voz alta. Un rival la destapará.'],
		['the answering team once uncovered', snapshot({ guess: guess({ claimed: true, answer: { title: 'Tiburón' } }) }), 0, 'Un rival decide si la habéis acertado.'],
		['a rival after «¡Lo sé!»', snapshot({ guess: guess({ claimed: true }) }), 1, 'Escuchad a Rojos y, cuando la hayan dicho, pulsad «Destapar».'],
		['a rival once uncovered', snapshot({ guess: guess({ claimed: true, answer: { title: 'Tiburón' } }) }), 2, '¿La dijeron bien? Decidid: Acertó, Solo la saga o Falló.'],
		['a rival who can steal', snapshot(), 1, 'Responde Rojos. Si la sabéis, ¡robad! (−3 si falláis)'],
		['a rival who can\'t steal', snapshot({ guess: guess({ stealable: false }) }), 1, 'Responde Rojos. Esperad vuestro turno.'],
		['the placing team', snapshot({ phase: 'place', guess: undefined, place: { msg: '', tone: 'info', help: '', line: [] } }), 0, 'Colocad la película en vuestra línea: tocad un hueco y confirmad.'],
		['another team while placing', snapshot({ phase: 'place', guess: undefined, place: { msg: '', tone: 'info', help: '', line: [] } }), 2, 'Rojos está colocando la película.'],
		['the team on the pass screen', snapshot({ phase: 'pass', guess: undefined }), 0, 'Os toca: pulsad «¡Acción!» cuando estéis listos.'],
		['another team on the pass screen', snapshot({ phase: 'pass', guess: undefined }), 1, 'Le toca a Rojos.'],
	])('tells %s what to do', (_, s, team, text) => {
		expect(padStep(s, team)?.text).toBe(text)
	})

	it('a rival without steals left is told to wait', () => {
		const s = snapshot()
		s.teams[1].steals = 0
		expect(padStep(s, 1)?.text).toBe('Responde Rojos. Esperad vuestro turno.')
	})

	it('says nothing to a phone that has not picked a team', () => {
		expect(padStep(snapshot(), null)).toBeNull()
	})
})

describe('when a phone should buzz', () => {
	it.each([
		['its team guesses', snapshot(), 0, true],
		['another team guesses', snapshot(), 1, false],
		['it must uncover a rival\'s answer', snapshot({ guess: guess({ claimed: true }) }), 1, true],
		['it is the team that claimed', snapshot({ guess: guess({ claimed: true }) }), 0, false],
		['it places', snapshot({ phase: 'place', guess: undefined, place: { msg: '', tone: 'info', help: '', line: [] } }), 0, true],
		['its team is on the pass screen', snapshot({ phase: 'pass', guess: undefined }), 0, true],
		['the game is in the lobby', snapshot({ phase: 'lobby', guess: undefined }), 0, false],
		['the phone has no team', snapshot(), null, false],
	])('knows whether the phone has something to do when %s', (_, s, team, buzz) => {
		expect(attentionKey(s, team) != null).toBe(buzz)
	})

	it('changes when the team gets the control again in a new way, so the phone buzzes again', () => {
		const turn = attentionKey(snapshot(), 1)
		const rebound = attentionKey(snapshot({ actor: 1, kind: 'rebound' }), 1)
		const placing = attentionKey(snapshot({ actor: 1, phase: 'place', guess: undefined, place: { msg: '', tone: 'info', help: '', line: [] } }), 1)
		expect(turn).toBeNull()
		expect(new Set([rebound, placing]).size).toBe(2)
	})

	it('stays the same while the moment lasts, so it buzzes once and not on every snapshot', () => {
		expect(attentionKey(snapshot({ v: 1 }), 0)).toBe(attentionKey(snapshot({ v: 9, guess: guess({ worth: 2 }) }), 0))
		const uncover = attentionKey(snapshot({ guess: guess({ claimed: true }) }), 1)
		expect(attentionKey(snapshot({ guess: guess({ claimed: true, answer: { title: 'X' } }) }), 1)).toBe(uncover)
	})
})

describe('a rebound on offer', () => {
	const film = snapshot({ phase: 'rebound', guess: undefined, offer: { kind: 'rebound', from: 0 } })
	const line = snapshot({ phase: 'rebound', guess: undefined, offer: { kind: 'lineRebound', from: 1, title: 'Tiburón' } })

	it.each([
		['the film', film, '¡Rebote! El primer equipo que lo pida se lo lleva · vale 2'],
		['the line, with the title already out', line, '«Tiburón» · ¡Rebote de línea! El primer equipo que lo pida la coloca en la suya'],
	])('the TV says %s is up for grabs', (_, s, text) => {
		expect(tvLine(s)).toEqual({ text, tone: 'info' })
	})

	it.each([
		['a rival, for the film', film, 1, 'Si la sabéis, pulsad «¡Rebote!»: solo se lo lleva el primero.'],
		['a rival, for the line', line, 2, 'Si creéis que encaja en vuestra línea, pulsad «¡Rebote!»: solo el primero.'],
		['the team that missed the film', film, 0, 'El rebote está en juego: a ver quién lo pide.'],
		['the team that missed the gap', line, 1, 'El rebote está en juego: a ver quién lo pide.'],
	])('the phone tells %s what to do', (_, s, team, text) => {
		expect(padStep(s, team)).toEqual({ text, tone: 'info' })
	})

	it('buzzes every phone that can ask for it, and not the team that missed', () => {
		expect(attentionKey(film, 1)).not.toBeNull()
		expect(attentionKey(film, 2)).toBe(attentionKey(film, 1))
		expect(attentionKey(film, 0)).toBeNull()
		expect(attentionKey(line, 1)).toBeNull()
		expect(attentionKey(line, 0)).not.toBeNull()
	})
})
