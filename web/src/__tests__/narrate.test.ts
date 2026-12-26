import { describe, expect, it } from 'vitest'
import { defaultOptions } from '../game'
import { padStep, tvLine } from '../narrate'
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
