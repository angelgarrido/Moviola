import { describe, expect, it } from 'vitest'
import { demoTmdb } from '../demo'
import { Game, POINTS, POSTER_LEAD_MS, REBOUND_OFFER_MS, lineItems, type Deps } from '../game'
import type { ClueKind, Command, Options, Snapshot, Tmdb } from '../types'

/** Azar determinista para que cada prueba sea repetible */
function seeded(seed: number) {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296
		return seed / 4294967296
	}
}

/** Time that never moves: sleeps wait forever, so a timed poster's clock stands still */
const stillTime = () => ({ sleep: () => new Promise<void>(() => {}), now: () => 0 })

/** Time that only moves when the test says so: `advance` wakes the sleeps that are due */
function steppedTime() {
	let now = 0
	let waiting: { at: number; wake: () => void }[] = []
	return {
		sleep: (ms: number) => new Promise<void>((wake) => waiting.push({ at: now + ms, wake })),
		now: () => now,
		async advance(ms: number) {
			now += ms
			const due = waiting.filter((sleeper) => sleeper.at <= now)
			waiting = waiting.filter((sleeper) => sleeper.at > now)
			for (const sleeper of due) sleeper.wake()
			await new Promise((resolve) => setTimeout(resolve, 0)) // let what woke up run
		},
	}
}

/** Time that passes exactly as long as each sleep asks, and at once, so `sleep` and `now` agree */
function instantTime() {
	let now = 0
	return { sleep: async (ms: number) => { now += ms }, now: () => now }
}

async function newGame(options: Partial<Options> = {}, teams = 2, deps: Partial<Deps> = {}) {
	const snapshots: Snapshot[] = []
	const game = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(7), played: new Set(), onChange: (s) => snapshots.push(s), ...deps }, 'TEST1')
	while (game.snap.teams.length < teams) game.addTeam()
	// The frame is the clue unless a test asks for another: these tests are about the turn rules
	game.setOptions({ rounds: 3, aloud: false, clues: ['frame'], answerTime: 0, ...options })
	await game.start()
	return { game, snapshots, s: game.snap }
}

/** La película secreta del turno, leída del estado privado solo para las pruebas */
const secret = (game: Game) => (game as any).current.movie as { id: number; title: string; year: number }
const wrongGuess = (game: Game) => ({ a: 'guess' as const, id: 9999, title: `No es ${secret(game).title}` })
const rightGuess = (game: Game) => ({ a: 'guess' as const, id: secret(game).id, title: secret(game).title })

function slotFor(game: Game, teamId: number, fits: boolean) {
	const { year } = secret(game)
	const line = game.snap.teams[teamId].timeline
	const right = line.filter((c) => c.year <= year).length
	if (fits) return right
	return right === 0 ? line.length : 0
}

describe('preparación', () => {
	it('crea equipos con nombre, color y personaje distintos', async () => {
		const { s } = await newGame({}, 4)
		expect(new Set(s.teams.map((t) => t.name)).size).toBe(4)
		expect(new Set(s.teams.map((t) => t.color)).size).toBe(4)
		expect(new Set(s.teams.map((t) => t.avatar)).size).toBe(4)
	})

	it('empieza con una carta por equipo y el primer equipo adivinando', async () => {
		const { s } = await newGame()
		expect(s.phase).toBe('guess')
		expect(s.teams.every((t) => t.timeline.length === 1 && t.steals === 2)).toBe(true)
		expect([s.owner, s.actor, s.kind]).toEqual([0, 0, 'turn'])
		expect(s.frame?.path).toBeTruthy()
	})

	it('no publica el título ni el año antes de revelar', async () => {
		const { game, snapshots } = await newGame()
		const { title } = secret(game)
		expect(JSON.stringify(snapshots.at(-1))).not.toContain(`"${title}"`)
	})
})

describe('turno normal', () => {
	it('acertar a la primera y colocar bien da 3 + 2 y la carta', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.phase).toBe('reveal')
		expect(s.teams[0].score).toBe(POINTS.clean + POINTS.placed)
		expect(s.teams[0].timeline).toHaveLength(2)
		expect(s.reveal?.title).toBeTruthy()
	})

	it('ignora las órdenes de un equipo que no tiene el control', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(1, rightGuess(game))
		expect(s.phase).toBe('guess')
	})

	it('otra película de la misma saga asegura el punto de saga', async () => {
		const { game, s } = await newGame({ steal: false, rebound: false, lineRebound: false, rounds: 12 })
		// avanza hasta un turno cuya película pertenezca a la saga de prueba (ids múltiplos de 4)
		while (secret(game).id % 4 !== 0) {
			await game.command(s.actor, { a: 'giveup' })
			await game.command(s.actor, { a: 'slot', i: slotFor(game, s.actor, false) })
			await game.command(0, { a: 'next' })
			if (s.phase === 'pass') await game.command(s.actor, { a: 'ready' })
		}
		const owner = s.owner
		const before = s.teams[owner].score
		const sibling = secret(game).id === 4 ? 8 : 4
		await game.command(owner, { a: 'guess', id: sibling, title: 'Otra de la saga' })
		expect(s.guess?.msg).toContain('misma saga')
		await game.command(owner, { a: 'giveup' })
		await game.command(owner, { a: 'slot', i: slotFor(game, owner, false) })
		expect(s.teams[owner].score).toBe(before + POINTS.saga + POINTS.misplaced)
	})
})

describe('rebote de película', () => {
	it('tras dos fallos el siguiente equipo tiene un intento que vale 2', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, wrongGuess(game))
		await game.command(0, wrongGuess(game))
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 1, 'rebound'])
		expect(s.teams[0].score).toBe(POINTS.wrong)
		await game.command(1, rightGuess(game))
		expect(s.teams[1].score).toBe(POINTS.rebound)
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn']) // el dueño del turno sigue colocando
	})

	it('si el rebote también falla nadie puntúa la película', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'giveup' })
		await game.command(1, { a: 'giveup' })
		expect(s.teams.map((t) => t.score)).toEqual([0, 0])
		expect(s.phase).toBe('place')
	})
})

describe('rebote de línea', () => {
	it('si el dueño coloca mal, el siguiente puede quedársela', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 1, 'lineRebound'])
		await game.command(1, { a: 'slot', i: slotFor(game, 1, true) })
		expect(s.phase).toBe('reveal')
		expect(s.teams[0].score).toBe(POINTS.clean + POINTS.misplaced) // keeps the guessing points, pays for the wrong gap
		expect(s.teams[1].score).toBe(POINTS.placed)
		expect(s.teams[1].timeline).toHaveLength(2)
	})
})

describe('robo', () => {
	it('el ladrón que acierta se lleva la película y coloca en su línea', async () => {
		const { game, s } = await newGame()
		await game.command(1, { a: 'steal' })
		expect([s.actor, s.kind, s.teams[1].steals]).toEqual([1, 'steal', 1])
		await game.command(0, rightGuess(game)) // el dueño ya no puede responder
		expect(s.phase).toBe('guess')
		await game.command(1, rightGuess(game))
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 1, 'stealLine'])
		await game.command(1, { a: 'slot', i: slotFor(game, 1, true) })
		expect(s.teams[1].score).toBe(POINTS.clean + POINTS.placed)
		expect(s.teams[0].score).toBe(0)
		expect(s.teams[1].timeline).toHaveLength(2)
	})

	it('a failed steal costs 3 and returns the turn to its owner with its tries', async () => {
		const { game, s } = await newGame()
		await game.command(0, wrongGuess(game))
		await game.command(1, { a: 'steal' })
		await game.command(1, wrongGuess(game))
		expect(s.teams[1].score).toBe(POINTS.stealPenalty)
		expect([s.phase, s.actor, s.kind, s.guess?.triesLeft]).toEqual(['guess', 0, 'turn', 1])
	})

	it('a thief who places in the wrong gap loses 3 and the line rebounds to the next team', async () => {
		const { game, s } = await newGame()
		await game.command(1, { a: 'steal' })
		await game.command(1, rightGuess(game))
		await game.command(1, { a: 'slot', i: slotFor(game, 1, false) })
		expect(s.teams[1].score).toBe(POINTS.clean + POINTS.stealPenalty)
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'lineRebound'])
	})

	it('los robos se agotan y no se puede robar durante un rebote', async () => {
		const { game, s } = await newGame({ stealsPerTeam: 1 })
		await game.command(1, { a: 'steal' })
		await game.command(1, wrongGuess(game))
		await game.command(1, { a: 'steal' })
		expect([s.actor, s.teams[1].steals]).toEqual([0, 0])
		await game.command(0, { a: 'giveup' })
		expect(s.kind).toBe('rebound')
		expect(s.guess?.stealable).toBe(false)
	})

	it('tras un robo fallido el dueño puede fallar y sigue habiendo rebote', async () => {
		const { game, s } = await newGame()
		await game.command(1, { a: 'steal' })
		await game.command(1, { a: 'giveup' })
		await game.command(0, { a: 'giveup' })
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 1, 'rebound'])
	})
})

describe('voice mode: «¡Lo sé!» and a rival judges', () => {
	const voice = (options: Partial<Options> = {}, teams = 2) => newGame({ aloud: true, steal: false, ...options }, teams)
	const kinds = (snapshots: Snapshot[]) => (snapshots.at(-1)?.fx ?? []).map((fx) => fx.kind)

	it('«¡Lo sé!» tells the room the team knows, without putting the title in the snapshot', async () => {
		const { game, s, snapshots } = await voice()
		await game.command(0, rightGuess(game)) // typing doesn't count when answering aloud
		expect(s.guess?.claimed).toBeFalsy()
		await game.command(0, { a: 'know' })
		expect([s.phase, s.actor, s.guess?.claimed, s.guess?.answer]).toEqual(['guess', 0, true, undefined])
		expect(kinds(snapshots)).toEqual(['know'])
		expect(JSON.stringify(snapshots.at(-1))).not.toContain(`"${secret(game).title}"`)
	})

	it('only a rival uncovers the title, and only after «¡Lo sé!»', async () => {
		const { game, s, snapshots } = await voice()
		await game.command(1, { a: 'uncover' })
		expect(s.guess?.answer).toBeUndefined()
		await game.command(0, { a: 'know' })
		await game.command(0, { a: 'uncover' }) // the team that answers can't uncover it
		expect(s.guess?.answer).toBeUndefined()
		await game.command(1, { a: 'uncover' })
		expect(s.guess?.answer?.title).toBe(secret(game).title)
		expect(snapshots.at(-1)?.fx?.map((fx) => [fx.kind, fx.text])).toEqual([['uncover', secret(game).title]])
	})

	it.each([
		['right', POINTS.clean + POINTS.placed],
		['saga', POINTS.saga + POINTS.placed],
		['wrong', POINTS.wrong + POINTS.placed],
	] as const)('a rival judging %s scores the team in turn and goes straight to placing (no rebound once the title is out)', async (verdict, total) => {
		const { game, s } = await voice({}, 3)
		await game.command(0, { a: 'know' })
		await game.command(2, { a: 'uncover' })
		await game.command(0, { a: 'judge', v: 'right' }) // the answering team can't judge itself
		expect(s.phase).toBe('guess')
		await game.command(2, { a: 'judge', v: verdict })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams.map((t) => t.score)).toEqual([total, 0, 0])
	})

	it('after «¡Lo sé!» the team can no longer ask for help, give up or be robbed', async () => {
		const { game, s } = await voice({ steal: true, zoom: true })
		await game.command(0, { a: 'know' })
		expect([s.guess?.canHint, s.guess?.canOpen, s.guess?.stealable]).toEqual([false, false, false])
		await game.command(0, { a: 'giveup' })
		await game.command(1, { a: 'steal' })
		expect([s.phase, s.actor, s.kind, s.teams[1].steals]).toEqual(['guess', 0, 'turn', 2])
	})

	it('«No lo sé» costs nothing and gives the next team a rebound it plays aloud too', async () => {
		const { game, s, snapshots } = await voice()
		await game.command(0, { a: 'giveup' })
		expect([s.phase, s.actor, s.kind, s.teams[0].score]).toEqual(['guess', 1, 'rebound', 0])
		expect(kinds(snapshots)).toEqual(['rebound']) // not shown as a fail
		await game.command(1, { a: 'know' })
		await game.command(0, { a: 'uncover' })
		await game.command(0, { a: 'judge', v: 'wrong' })
		expect([s.phase, s.actor, s.teams[1].score]).toEqual(['place', 0, POINTS.wrong])
	})

	it('a thief who claims and is judged wrong loses 3', async () => {
		const { game, s } = await voice({ steal: true })
		await game.command(1, { a: 'steal' })
		await game.command(1, { a: 'know' })
		await game.command(0, { a: 'uncover' })
		await game.command(0, { a: 'judge', v: 'wrong' })
		expect([s.phase, s.actor, s.teams[1].score]).toEqual(['place', 0, POINTS.stealPenalty])
	})

	it.each([
		['an unknown verdict, like the old «rebound»', 'turn', 'rebound'],
		['a missing verdict', 'turn', undefined],
		['«saga» for a rebound when the film has no saga', 'rebound', 'saga'],
	])('ignores %s instead of counting it as wrong', async (_, kind, verdict) => {
		const { game, s } = await voice()
		if (kind === 'rebound') await game.command(0, { a: 'giveup' })
		const answering = s.actor
		const rival = answering === 0 ? 1 : 0
		await game.command(answering, { a: 'know' })
		await game.command(rival, { a: 'uncover' })
		await game.command(rival, { a: 'judge', v: verdict } as unknown as Command)
		expect([s.phase, s.actor, s.teams[answering].score]).toEqual(['guess', answering, 0])
	})

	it.each([
		['a rebound team', 'rebound', 1],
		['a thief', 'steal', 1],
	] as const)('«Solo la saga» for %s scores the saga point, with no penalty, and the guessing ends', async (_, kind, team) => {
		const { game, s } = await voice({ steal: true })
		;(game as any).current.movie.saga = { id: 1, name: 'Saga de Prueba' }
		if (kind === 'rebound') await game.command(0, { a: 'giveup' })
		else await game.command(1, { a: 'steal' })
		await game.command(team, { a: 'know' })
		await game.command(0, { a: 'uncover' })
		expect(s.guess?.answer?.saga).toBe('Saga de Prueba')
		await game.command(0, { a: 'judge', v: 'saga' })
		expect([s.phase, s.actor, s.kind, s.teams[team].score, s.teams[0].score]).toEqual(['place', 0, 'turn', POINTS.saga, 0])
	})

	it('ignores «saga» when the movie has no saga', async () => {
		const { game, s } = await voice()
		expect((game as any).current.movie.saga).toBeFalsy() // the first demo movie has no saga
		await game.command(0, { a: 'know' })
		await game.command(1, { a: 'uncover' })
		await game.command(1, { a: 'judge', v: 'saga' })
		expect([s.phase, s.teams[0].score]).toEqual(['guess', 0])
	})

	it('with a single team there is no rival, so the team uncovers and judges itself', async () => {
		const game = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(7), played: new Set(), onChange: () => {} }, 'TEST1')
		game.removeLastTeam() // a game starts with two teams
		game.setOptions({ aloud: true, steal: false, answerTime: 0 }) // about judging, not the clock
		await game.start()
		const s = game.snap
		expect(s.teams).toHaveLength(1)
		await game.command(0, { a: 'know' })
		await game.command(0, { a: 'uncover' })
		await game.command(0, { a: 'judge', v: 'right' })
		expect([s.phase, s.actor]).toEqual(['place', 0])
	})
})

describe('scoring for wrong answers and «No lo sé»', () => {
	it('typing: one wrong title and then «No lo sé» costs nothing; only two wrong titles cost 1', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, wrongGuess(game))
		await game.command(0, { a: 'giveup' })
		expect([s.actor, s.kind, s.teams[0].score]).toEqual([1, 'rebound', 0])
	})

	it.each([
		['a wrong title', true, POINTS.wrong],
		['«Paso»', false, 0],
	])('the rebound team that answers with %s scores the matching points', async (_, answers, points) => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'giveup' })
		await game.command(1, answers ? wrongGuess(game) : { a: 'giveup' })
		expect([s.phase, s.actor, s.teams[1].score]).toEqual(['place', 0, points])
	})

	it.each([
		['the team in turn', 'turn', [POINTS.clean + POINTS.misplaced, 0]],
		['a line rebound', 'lineRebound', [POINTS.clean + POINTS.misplaced, 0]], // the rebound team's wrong gap costs nothing
	] as const)('a wrong gap for %s scores the matching points', async (_, kind, scores) => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		if (kind === 'lineRebound') await game.command(1, { a: 'slot', i: slotFor(game, 1, false) })
		expect(s.teams.map((t) => t.score)).toEqual(scores)
	})
	it.each([
		['the team in turn', 'turn', [POINTS.clean, 0], ['place', 1, 'lineRebound']],
		['a line rebound', 'lineRebound', [POINTS.clean + POINTS.misplaced, 0], ['reveal', 0, 'turn']],
	] as const)('«No lo sé» on the timeline: %s scores nothing for the gap and moves on as after a wrong gap', async (_, kind, scores, next) => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		if (kind === 'lineRebound') await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		await game.command(s.actor, { a: 'skip' })
		expect(s.teams.map((t) => t.score)).toEqual(scores)
		expect([s.phase, s.actor, s.kind]).toEqual(next)
	})

	it('a thief who says «No lo sé» on the timeline keeps the stolen points and the line rebounds', async () => {
		const { game, s } = await newGame()
		await game.command(1, { a: 'steal' })
		await game.command(1, rightGuess(game))
		await game.command(1, { a: 'skip' })
		expect([s.phase, s.actor, s.kind, s.teams[1].score]).toEqual(['place', 0, 'lineRebound', POINTS.clean])
	})

	it('only the placing team can say «No lo sé» on the timeline', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(1, { a: 'skip' })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
	})
})

describe('pista y fin de partida', () => {
	it('la moviola deja el acierto en 1 punto', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'hint' })
		expect(s.guess?.hinting).toBe(false)
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams[0].score).toBe(POINTS.hinted + POINTS.placed)
	})

	it('pasa por la claqueta entre turnos y termina tras las rondas', async () => {
		const { game, s } = await newGame({ steal: false, rebound: false, lineRebound: false, rounds: 1 })
		for (const team of [0, 1]) {
			expect(s.owner).toBe(team)
			await game.command(team, { a: 'giveup' })
			await game.command(team, { a: 'slot', i: 0 })
			await game.command(team, { a: 'next' })
			if (team === 0) {
				expect([s.phase, s.actor]).toEqual(['pass', 1])
				await game.command(1, { a: 'ready' })
			}
		}
		expect(s.phase).toBe('end')
	})
})

describe('what the answer is worth right now', () => {
	it('starts at 3, drops to 2 with the wider shot and 1 with the moviola', async () => {
		const { game, s } = await newGame({ steal: false, zoom: true, clues: ['frame'] })
		expect(s.guess?.worth).toBe(POINTS.clean)
		await game.command(0, { a: 'open' })
		expect(s.guess?.worth).toBe(POINTS.opened)
		await game.command(0, { a: 'hint' })
		expect(s.guess?.worth).toBe(POINTS.hinted)
	})

	it('a rebound is worth the rebound points', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'giveup' })
		expect([s.kind, s.guess?.worth]).toEqual(['rebound', POINTS.rebound])
	})
})

/** A clock the test moves by hand: sleeps resolve only when `advance` passes their deadline */
function manualClock() {
	let now = 0
	const waits: { at: number; resolve: () => void }[] = []
	const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
	return {
		now: () => now,
		sleep: (ms: number) => new Promise<void>((resolve) => waits.push({ at: now + ms, resolve })),
		async advance(ms: number) {
			const target = now + ms
			// One deadline at a time, so each tick sees the time it was due at
			for (;;) {
				const due = waits.filter((w) => w.at <= target).sort((a, b) => a.at - b.at)[0]
				if (!due) break
				now = due.at
				waits.splice(waits.indexOf(due), 1)
				due.resolve()
				await flush()
			}
			now = target
			await flush()
		},
		/** Time passes but no timer has fired yet, as when the event loop is late */
		jump(ms: number) {
			now += ms
		},
	}
}

describe('timed hidden poster', () => {
	const timed = async (options: Partial<Options> = {}) => {
		const clock = manualClock()
		const game = await newGame({ clues: ['poster'], ...options }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(POSTER_LEAD_MS) // the curtain and countdown
		return { ...game, clock }
	}

	it('waits for the curtain and countdown before the clock starts', async () => {
		const clock = manualClock()
		const { s } = await newGame({ clues: ['poster'] }, 2, { sleep: clock.sleep, now: clock.now })
		expect([s.timer?.running, s.timer?.elapsed, s.guess?.worth]).toEqual([false, 0, 3])
		await clock.advance(POSTER_LEAD_MS)
		expect(s.timer?.running).toBe(true)
	})

	it('a «¡Lo sé!» during the countdown keeps the clock from starting', async () => {
		const clock = manualClock()
		const { game, s } = await newGame({ clues: ['poster'], aloud: true }, 2, { sleep: clock.sleep, now: clock.now })
		await game.command(0, { a: 'know' })
		await clock.advance(POSTER_LEAD_MS + 20000)
		expect([s.phase, s.timer?.running, s.guess?.worth]).toEqual(['guess', false, 3])
	})

	it('starts the clock at 3 points and drops to 2 at 5 s and to 1 at 10 s, with no manual helps', async () => {
		const { s, clock } = await timed()
		expect([s.clue?.kind, s.timer?.running, s.timer?.total, s.guess?.worth]).toEqual(['poster', true, 15000, 3])
		expect([s.guess?.canOpen, s.guess?.canHint]).toEqual([false, false])
		await clock.advance(4999)
		expect(s.guess?.worth).toBe(3)
		await clock.advance(1)
		expect([s.guess?.worth, s.timer?.elapsed]).toEqual([2, 5000])
		await clock.advance(5000)
		expect(s.guess?.worth).toBe(1)
	})

	it('picks one of the four hiding effects for the turn', async () => {
		const { s } = await timed()
		expect(['blur', 'pixels', 'tiles', 'spotlight']).toContain((s.clue as { effect?: string }).effect)
	})

	it('when time runs out it counts as «No lo sé»: no points, and the rebound sees the whole poster', async () => {
		const { s, clock } = await timed({ steal: false })
		await clock.advance(15000)
		expect([s.phase, s.actor, s.kind, s.teams[0].score]).toEqual(['guess', 1, 'rebound', 0])
		expect([s.unveil?.running, s.unveil?.elapsed, s.guess?.worth]).toEqual([false, 15000, POINTS.rebound])
		expect(s.timer).toBeUndefined() // «Sin límite»: the rebound has no clock of its own
	})

	it('«¡Lo sé!» stops the clock and locks what the answer is worth', async () => {
		const { game, s, clock } = await timed({ aloud: true, steal: false })
		await clock.advance(6000)
		await game.command(0, { a: 'know' })
		expect([s.timer?.running, s.timer?.elapsed, s.guess?.worth]).toEqual([false, 6000, 2])
		await clock.advance(20000)
		expect([s.phase, s.guess?.worth, s.timer?.elapsed]).toEqual(['guess', 2, 6000])
		await game.command(1, { a: 'uncover' })
		await game.command(1, { a: 'judge', v: 'right' })
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams[0].score).toBe(POINTS.opened + POINTS.placed)
	})

	it('typing: «¡Para!» stops the clock and the team types at the locked value', async () => {
		const { game, s, clock } = await timed({ steal: false })
		await clock.advance(11000)
		await game.command(0, { a: 'know' })
		expect([s.timer?.running, s.guess?.claimed, s.guess?.worth]).toEqual([false, undefined, 1])
		await clock.advance(20000)
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams[0].score).toBe(POINTS.hinted + POINTS.placed)
	})

	it('a steal stops the clock for the thief, and a failed typed steal starts it again for the team in turn', async () => {
		const { game, s, clock } = await timed()
		await clock.advance(2000)
		await game.command(1, { a: 'steal' })
		expect([s.kind, s.unveil?.running, s.guess?.worth]).toEqual(['steal', false, 3])
		await clock.advance(20000)
		expect([s.kind, s.actor]).toEqual(['steal', 1]) // «Sin límite»: the thief has no clock
		await game.command(1, wrongGuess(game))
		expect([s.kind, s.actor, s.timer?.running, s.timer?.elapsed]).toEqual(['turn', 0, true, 2000])
		await clock.advance(3000)
		expect(s.guess?.worth).toBe(2)
	})

	it('a stop just past a step, before the late tick, scores the lower value', async () => {
		const { game, s, clock } = await timed({ aloud: true, steal: false })
		await clock.advance(4990)
		clock.jump(13) // 5.003 s, and the 5-second tick hasn't run yet
		await game.command(0, { a: 'know' })
		expect([s.timer?.elapsed, s.guess?.worth]).toEqual([5003, 2])
	})

	it('a steal that fails during the countdown leaves the clock to start when the curtain is open', async () => {
		const clock = manualClock()
		const { game, s } = await newGame({ clues: ['poster'] }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(500)
		await game.command(1, { a: 'steal' })
		await game.command(1, wrongGuess(game))
		expect([s.kind, s.timer?.running]).toEqual(['turn', false])
		await clock.advance(POSTER_LEAD_MS - 500)
		expect([s.timer?.running, s.timer?.elapsed]).toEqual([true, 0])
	})

	it('typing: after «¡Para!» nobody can steal, so the clock stays stopped', async () => {
		const { game, s, clock } = await timed()
		await clock.advance(7000)
		await game.command(0, { a: 'know' })
		expect(s.guess?.stealable).toBe(false)
		await game.command(1, { a: 'steal' })
		expect([s.kind, s.actor, s.timer?.running]).toEqual(['turn', 0, false])
	})

	it('time running out while a typed answer is being checked counts once', async () => {
		const clock = manualClock()
		let release = () => {}
		const held = new Promise<void>((resolve) => { release = resolve })
		// The saga check of a typed title takes a while: answer it only when the test says so
		const slow: Tmdb = async (path, params) => (path === '/movie/9999' ? held.then(() => ({ belongs_to_collection: null })) : demoTmdb(path, params))
		const { game, s } = await newGame({ clues: ['poster'], steal: false }, 2, { sleep: clock.sleep, now: clock.now, tmdb: slow })
		;(game as any).current.movie.saga = { id: 1, name: 'Saga' } // so a wrong title is checked against it
		await clock.advance(POSTER_LEAD_MS + 14000)
		const answering = game.command(0, wrongGuess(game))
		await clock.advance(1000) // time is up while the check is pending
		release()
		await answering
		await clock.advance(100) // the clock waited for the check; now time is up
		expect([s.phase, s.actor, s.kind, s.teams[0].score]).toEqual(['guess', 1, 'rebound', 0])
		expect((game as any).current.log.length).toBe(1)
	})

	it('never puts the title in the snapshot while the clock runs', async () => {
		const { game, snapshots, clock } = await timed()
		await clock.advance(15000)
		for (const snapshot of snapshots) expect(JSON.stringify(snapshot)).not.toContain(`"${secret(game).title}"`)
	})
})

describe('keeping the game when the screen reloads', () => {
	/** A screen that reloaded: a new Game on the same deps, fed what the old one saved, through JSON as storage does */
	const reload = async (game: Game, deps: Partial<Deps> = {}) => {
		const snapshots: Snapshot[] = []
		const again = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(3), played: new Set(), onChange: (s) => snapshots.push(s), ...deps }, 'TEST1')
		const restored = await again.restore(JSON.parse(JSON.stringify(game.save())))
		return { again, restored, snapshots, s: again.snap }
	}

	it('carries on mid-turn with the same scores, timelines, turn and secret movie', async () => {
		const { game, s: before } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		await game.command(0, { a: 'next' })
		await game.command(1, { a: 'ready' })
		const { title } = secret(game)
		const { again, restored, s } = await reload(game)
		expect(restored).toBe(true)
		expect([s.phase, s.turn, s.owner, s.actor]).toEqual(['guess', 1, 1, 1])
		expect(s.teams.map((t) => [t.score, t.timeline.length])).toEqual(before.teams.map((t) => [t.score, t.timeline.length]))
		expect(secret(again).title).toBe(title)
		await again.command(1, rightGuess(again))
		expect([s.phase, s.actor]).toEqual(['place', 1])
	})

	it('sends a newer snapshot than any the phones have, without replaying old effects', async () => {
		const { game, snapshots: old } = await newGame({ steal: false })
		await game.command(0, wrongGuess(game)) // leaves effects in the last snapshot
		const { snapshots } = await reload(game)
		const restored = snapshots.at(-1)! // a new Game also emits while it sets up its first teams
		expect(restored.v).toBeGreaterThan(old.at(-1)!.v)
		expect(restored.fx).toBeUndefined()
	})

	it('a reload during the moviola ends it, keeping the lower value', async () => {
		const { game } = await newGame({ steal: false }, 2, stillTime()) // the moviola never finishes on its own
		void game.command(0, { a: 'hint' })
		await Promise.resolve()
		expect(game.snap.guess?.hinting).toBe(true)
		const { s } = await reload(game)
		expect([s.guess?.hinting, s.guess?.worth, s.guess?.canHint]).toEqual([false, POINTS.hinted, false])
	})

	it('a reload during the moviola ends it and starts the clock again', async () => {
		const clock = manualClock()
		const { game } = await newGame({ answerTime: 30, zoom: true, steal: false }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(POSTER_LEAD_MS + 5000)
		void game.command(0, { a: 'hint' })
		await clock.advance(0)
		const later = manualClock()
		const { s } = await reload(game, { sleep: later.sleep, now: later.now })
		expect([s.guess?.hinting, s.timer?.running, s.timer?.elapsed]).toEqual([false, true, 5000])
		await later.advance(25000)
		expect(s.kind).toBe('rebound')
	})

	it('refuses a save from before the time limits, whose clocks lack their length', async () => {
		const { game } = await newGame({ steal: false })
		const old = { ...JSON.parse(JSON.stringify(game.save())), version: 1 }
		const fresh = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(3), played: new Set(), onChange: () => {} }, 'TEST1')
		expect(await fresh.restore(old)).toBe(false)
	})

	it('a running poster clock carries on from where it was', async () => {
		const clock = manualClock()
		const { game } = await newGame({ clues: ['poster'] }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(POSTER_LEAD_MS + 6000)
		const later = manualClock() // the new page's clock starts again from zero
		const { s } = await reload(game, { sleep: later.sleep, now: later.now })
		expect([s.timer?.running, s.timer?.elapsed, s.guess?.worth]).toEqual([true, 6000, 2])
		await later.advance(4000)
		expect(s.guess?.worth).toBe(1)
	})

	it('a turn caught while loading its movie loads one again', async () => {
		const { game } = await newGame({ steal: false })
		await game.command(0, { a: 'giveup' })
		await game.command(1, { a: 'giveup' })
		await game.command(0, { a: 'slot', i: 0 })
		await game.command(0, { a: 'next' })
		;(game as any).snap.phase = 'loading' // as if the screen reloaded while the next movie was on its way
		const { s } = await reload(game)
		expect(s.phase).toBe('guess')
	})

	it.each([
		['a broken deck', (saved: any) => { saved.pool = 'oops' }],
		['a broken turn', (saved: any) => { saved.current = 42 }],
		['broken counters', (saved: any) => { saved.fxId = 'x' }],
		['no seen list', (saved: any) => { delete saved.seen }],
	])('refuses a save with %s, before touching the game', async (_, spoil) => {
		const { game } = await newGame({ steal: false })
		const saved = JSON.parse(JSON.stringify(game.save()))
		spoil(saved)
		const fresh = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(3), played: new Set(), onChange: () => {} }, 'TEST1')
		expect(await fresh.restore(saved)).toBe(false)
		expect([fresh.snap.phase, fresh.snap.teams.length]).toEqual(['lobby', 2])
	})

	it.each([
		['nothing', null],
		['something else', { hello: 1 }],
		['another version', { version: 99 }],
	])('refuses to restore %s and stays in the lobby', async (_, saved) => {
		const game = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(3), played: new Set(), onChange: () => {} }, 'TEST1')
		expect(await game.restore(saved)).toBe(false)
		expect(game.snap.phase).toBe('lobby')
	})
})

describe('time to answer', () => {
	const timedGame = async (options: Partial<Options> = {}) => {
		const clock = manualClock()
		const game = await newGame({ answerTime: 30, ...options }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(POSTER_LEAD_MS) // the curtain and countdown
		return { ...game, clock }
	}

	it('gives the team in turn the chosen time, after the curtain', async () => {
		const clock = manualClock()
		const { s } = await newGame({ answerTime: 30 }, 2, { sleep: clock.sleep, now: clock.now })
		expect([s.timer?.running, s.timer?.total]).toEqual([false, 30000])
		await clock.advance(POSTER_LEAD_MS)
		expect([s.timer?.running, s.timer?.total, s.guess?.worth]).toEqual([true, 30000, 3])
	})

	it.each([[20], [45]])('takes %i seconds when chosen', async (seconds) => {
		const { s } = await timedGame({ answerTime: seconds })
		expect(s.timer?.total).toBe(seconds * 1000)
	})

	it('when time runs out it is «No lo sé», and the rebound gets half the time', async () => {
		const { s, clock } = await timedGame({ steal: false })
		await clock.advance(29999)
		expect([s.kind, s.actor]).toEqual(['turn', 0])
		await clock.advance(1)
		expect([s.phase, s.kind, s.actor, s.teams[0].score]).toEqual(['guess', 'rebound', 1, 0])
		expect([s.timer?.running, s.timer?.total, s.timer?.elapsed]).toEqual([true, 15000, 0])
	})

	it('a rebound that runs out of time is «Paso»: no points, and the team in turn places', async () => {
		const { game, s, clock } = await timedGame({ steal: false })
		await game.command(0, { a: 'giveup' })
		await clock.advance(15000)
		expect([s.phase, s.actor, s.teams[1].score]).toEqual(['place', 0, 0])
		expect([s.timer?.total, s.timer?.running]).toEqual([30000, true]) // now the time to place
	})

	it('a thief gets half the time; running out fails the steal and the team in turn carries on where it was', async () => {
		const { game, s, clock } = await timedGame()
		await clock.advance(8000)
		await game.command(1, { a: 'steal' })
		expect([s.kind, s.timer?.total, s.timer?.running]).toEqual(['steal', 15000, true])
		await clock.advance(15000)
		expect([s.kind, s.actor, s.teams[1].score]).toEqual(['turn', 0, POINTS.stealPenalty])
		expect([s.timer?.total, s.timer?.elapsed, s.timer?.running]).toEqual([30000, 8000, true])
	})

	it('the moviola pauses the clock while it plays', async () => {
		const clock = manualClock()
		const { game, s } = await newGame({ answerTime: 30, trailer: false, steal: false }, 2, { sleep: clock.sleep, now: clock.now })
		await clock.advance(POSTER_LEAD_MS + 10000)
		const hint = game.command(0, { a: 'hint' })
		await clock.advance(0)
		expect([s.guess?.hinting, s.timer?.running, s.timer?.elapsed]).toEqual([true, false, 10000])
		await clock.advance(20000) // more than the frames of the moviola take
		await hint
		expect([s.guess?.hinting, s.timer?.running]).toEqual([false, true])
		expect(s.timer!.elapsed).toBe(10000)
		expect([s.kind, s.actor]).toEqual(['turn', 0])
	})

	it('«¡Lo sé!» stops the clock, for the team in turn and for a rebound', async () => {
		const { game, s, clock } = await timedGame({ aloud: true, steal: false })
		await game.command(0, { a: 'giveup' })
		await game.command(1, { a: 'know' })
		await clock.advance(60000)
		expect([s.kind, s.actor, s.guess?.claimed, s.timer?.running]).toEqual(['rebound', 1, true, false])
	})

	it('typing: «¡Para!» can\'t freeze a plain deadline, only the hidden poster', async () => {
		const { game, s, clock } = await timedGame({ steal: false })
		await game.command(0, { a: 'know' })
		expect(s.timer?.running).toBe(true)
		await clock.advance(30000)
		expect(s.kind).toBe('rebound')
	})

	it('a moviola asked for during the curtain keeps the clock stopped until it ends', async () => {
		const clock = manualClock()
		const { game, s } = await newGame({ answerTime: 30, zoom: true, steal: false }, 2, { sleep: clock.sleep, now: clock.now })
		const hint = game.command(0, { a: 'hint' })
		await clock.advance(POSTER_LEAD_MS + 1)
		expect([s.guess?.hinting, s.timer?.running]).toEqual([true, false])
		await clock.advance(20000)
		await hint
		expect([s.guess?.hinting, s.timer?.running, s.timer?.elapsed]).toEqual([false, true, 0])
	})

	it('a steal that lands after the time was up, before its late tick, still ends the turn once the thief is done', async () => {
		const { game, s, clock } = await timedGame()
		clock.jump(30000) // time is up, but the tick hasn't run yet
		await game.command(1, { a: 'steal' })
		await clock.advance(15000) // the thief runs out too
		expect([s.kind, s.actor, s.teams[1].score]).toEqual(['rebound', 1, POINTS.stealPenalty])
	})

	it('«Sin límite» leaves the frame untimed, while the hidden poster keeps its 15 seconds', async () => {
		const { s } = await timedGame({ answerTime: 0 })
		expect(s.timer).toBeUndefined()
		const poster = await timedGame({ answerTime: 0, clues: ['poster'] })
		expect(poster.s.timer?.total).toBe(15000)
	})

	it('after the hidden poster runs out, the rebound gets half the chosen time and still sees the whole poster', async () => {
		const { s, clock } = await timedGame({ clues: ['poster'], steal: false })
		await clock.advance(15000)
		expect([s.kind, s.timer?.total, s.timer?.running]).toEqual(['rebound', 15000, true])
		expect([s.unveil?.elapsed, s.unveil?.running]).toEqual([15000, false])
	})
})

describe('the title once the guessing ends', () => {
	it.each([
		['nobody knew it', async (game: Game) => { await game.command(0, { a: 'giveup' }); await game.command(1, { a: 'giveup' }) }],
		['the team in turn guessed it', async (game: Game) => { await game.command(0, rightGuess(game)) }],
	])('shows the title while placing when %s, but never the year', async (_, play) => {
		const { game, s } = await newGame({ steal: false })
		const { title, year } = secret(game)
		await play(game)
		expect([s.phase, s.place?.title]).toEqual(['place', title])
		expect(Object.keys(s.place!)).not.toContain('year')
		expect(JSON.stringify(s.place)).not.toContain(String(year))
	})

	it('keeps the title hidden while anyone can still guess', async () => {
		const { game, snapshots } = await newGame({ steal: false })
		await game.command(0, { a: 'giveup' }) // the rebound can still guess
		expect(JSON.stringify(snapshots.at(-1))).not.toContain(`"${secret(game).title}"`)
	})
})

describe('time to place', () => {
	/** Guesses right at once (typing), so the test starts on the timeline with the clock fresh */
	const placing = async (options: Partial<Options> = {}) => {
		const clock = manualClock()
		const game = await newGame({ answerTime: 30, steal: false, ...options }, 2, { sleep: clock.sleep, now: clock.now })
		await game.game.command(0, rightGuess(game.game))
		return { ...game, clock }
	}

	it('the placing team gets the chosen time', async () => {
		const { s } = await placing()
		expect([s.phase, s.timer?.total, s.timer?.running]).toEqual(['place', 30000, true])
	})

	it('when time runs out it is «No lo sé» on the timeline: the film points stay, and the line rebounds with half the time', async () => {
		const { s, clock } = await placing()
		await clock.advance(29999)
		expect(s.actor).toBe(0)
		await clock.advance(1)
		expect([s.phase, s.actor, s.kind, s.teams[0].score]).toEqual(['place', 1, 'lineRebound', POINTS.clean])
		expect([s.timer?.total, s.timer?.running]).toEqual([15000, true])
	})

	it('a line rebound that runs out of time moves on to the reveal, scoring nothing', async () => {
		const { s, clock } = await placing()
		await clock.advance(30000 + 15000)
		expect([s.phase, s.teams[1].score, s.timer]).toEqual(['reveal', 0, undefined])
	})

	it('placing in time stops the clock for good', async () => {
		const { game, s, clock } = await placing()
		await clock.advance(10000)
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		await clock.advance(60000)
		expect([s.phase, s.teams[0].score, s.timer]).toEqual(['reveal', POINTS.clean + POINTS.placed, undefined])
	})

	it('a thief places with the full time', async () => {
		const clock = manualClock()
		const { game, s } = await newGame({ answerTime: 20 }, 2, { sleep: clock.sleep, now: clock.now })
		await game.command(1, { a: 'steal' })
		await game.command(1, rightGuess(game))
		expect([s.kind, s.timer?.total]).toEqual(['stealLine', 20000])
	})

	it('«Sin límite» leaves placing untimed', async () => {
		const { s } = await placing({ answerTime: 0 })
		expect([s.phase, s.timer]).toEqual(['place', undefined])
	})
})

describe('choosing a gap before placing', () => {
	it('the placing team aims at a gap and everyone sees it, without placing yet', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'aim', i: 1 })
		expect([s.phase, s.actor, s.place?.aim]).toEqual(['place', 0, 1])
		expect(s.teams[0].timeline).toHaveLength(1)
		expect(s.teams[0].score).toBe(0)
	})

	it.each([
		['another team', 1, 0],
		['a gap before the first', 0, -1],
		['a gap past the end', 0, 2],
	])('ignores an aim from %s', async (_, team, slot) => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(team, { a: 'aim', i: slot })
		expect(s.place?.aim).toBeUndefined()
	})

	it('the aim starts empty again when the line rebounds, and the next team aims on its own line', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'aim', i: slotFor(game, 0, false) })
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect([s.phase, s.actor, s.kind, s.place?.aim]).toEqual(['place', 1, 'lineRebound', undefined])
		await game.command(0, { a: 'aim', i: 0 }) // the team that just failed can't aim any more
		expect(s.place?.aim).toBeUndefined()
		await game.command(1, { a: 'aim', i: 1 })
		expect(s.place?.aim).toBe(1)
	})

	it('placing uses the gap chosen in the command, not the one aimed at', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'aim', i: slotFor(game, 0, false) })
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect([s.phase, s.teams[0].score, s.teams[0].timeline.length]).toEqual(['reveal', POINTS.clean + POINTS.placed, 2])
	})

	it('ignores an aim while the team is still guessing', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'aim', i: 0 })
		expect([s.phase, s.place]).toEqual(['guess', undefined])
	})

	it('ignores an aim at a gap the line does not offer (between two cards of the same year)', async () => {
		const { game, s } = await newGame({ steal: false })
		s.teams[0].timeline = [{ year: 1990, title: 'A' }, { year: 1990, title: 'B' }]
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'aim', i: 1 })
		expect(s.place?.aim).toBeUndefined()
	})

	it('a thief who guessed right aims on its own line', async () => {
		const { game, s } = await newGame()
		await game.command(1, { a: 'steal' })
		await game.command(1, rightGuess(game))
		await game.command(1, { a: 'aim', i: 1 })
		expect([s.phase, s.actor, s.kind, s.place?.aim]).toEqual(['place', 1, 'stealLine', 1])
	})

	it('aiming at the same gap again sends nothing new', async () => {
		const { game, snapshots } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'aim', i: 0 })
		const before = snapshots.length
		await game.command(0, { a: 'aim', i: 0 })
		expect(snapshots).toHaveLength(before)
	})
})

describe('effects for the TV', () => {
	const kinds = (snapshots: Snapshot[]) => (snapshots.at(-1)?.fx ?? []).map((fx) => fx.kind)

	it('a right guess and a right placement are told apart', async () => {
		const { game, snapshots } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		expect(kinds(snapshots)).toEqual(['correct'])
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(kinds(snapshots)).toEqual(['score', 'placed'])
	})

	it('a wrong placement is a misplacement, followed by the line rebound', async () => {
		const { game, snapshots } = await newGame({ steal: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect(kinds(snapshots)).toEqual(['score', 'misplaced', 'rebound'])
		expect(snapshots.at(-1)?.fx?.at(-1)?.team).toBe(1)
	})
})

describe('huecos de la línea de tiempo', () => {
	it('no ofrece hueco entre dos cartas del mismo año', () => {
		const labels = lineItems([{ year: 2020, title: 'A' }, { year: 2020, title: 'B' }, { year: 2021, title: 'C' }])
			.flatMap((item) => ('slot' in item ? [item.label] : []))
		expect(labels).toEqual(['Antes de 2020', 'Entre 2020 y 2021', 'Después de 2021'])
	})
})

describe('quiz clues', () => {
	const QUIZ_KINDS: ClueKind[] = ['poster', 'cast', 'characters', 'synopsis']

	it.each(QUIZ_KINDS)('a %s turn shows that clue instead of the frame', async (kind) => {
		const { s } = await newGame({ clues: [kind] })
		expect(s.phase).toBe('guess')
		expect(s.clue?.kind).toBe(kind)
		expect(s.frame).toBeUndefined()
	})

	it.each(QUIZ_KINDS)('a %s clue never publishes the title before the reveal', async (kind) => {
		const { game, snapshots } = await newGame({ clues: [kind] })
		const { title } = secret(game)
		await game.command(0, { a: 'open' })
		await game.command(0, { a: 'hint' })
		for (const snapshot of snapshots) expect(JSON.stringify(snapshot)).not.toContain(`"${title}"`)
		expect(JSON.stringify(snapshots.at(-1)!.clue)).not.toContain(title)
	})

	it('each extra clue lowers what the film is worth: 3, then 2, then 1', async () => {
		const { game, s } = await newGame({ clues: ['cast'] })
		const people = () => (s.clue as { people: unknown[] }).people.length
		expect([people(), s.guess!.canOpen, s.guess!.canHint]).toEqual([3, true, true])
		await game.command(0, { a: 'open' })
		expect([people(), s.guess!.canOpen, s.guess!.canHint]).toEqual([5, false, true])
		await game.command(0, { a: 'hint' })
		expect([people(), s.guess!.canOpen, s.guess!.canHint]).toEqual([6, false, false])
		expect(s.guess!.hinting).toBe(false)
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams[0].score).toBe(POINTS.hinted + POINTS.placed)
	})

	it.each([
		['no extra clue', [], POINTS.clean],
		['one extra clue', ['open'], POINTS.opened],
		['the last clue straight away', ['hint'], POINTS.hinted],
	] as const)('guessing with %s is worth the matching points', async (_name, helps, points) => {
		const { game, s } = await newGame({ clues: ['synopsis'] })
		for (const help of helps) await game.command(0, { a: help })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.teams[0].score).toBe(points + POINTS.placed)
	})

	it('only the team whose turn it is can ask for more clues', async () => {
		const { game, s } = await newGame({ clues: ['characters'] })
		await game.command(1, { a: 'open' })
		await game.command(1, { a: 'hint' })
		expect((s.clue as { extra: string[] }).extra).toEqual([])
	})

	it('the reveal shows the frame and the title, and the clue goes away', async () => {
		const { game, s } = await newGame({ clues: ['poster'], lineRebound: false }, 2, stillTime()) // the poster's clock stands still: this is about the clue
		const { title } = secret(game)
		await game.command(0, rightGuess(game))
		expect(s.clue?.kind).toBe('poster') // still on screen while the film is placed
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		expect(s.phase).toBe('reveal')
		expect(s.clue).toBeUndefined()
		expect(s.frame?.path).toBeTruthy()
		expect(s.reveal?.title).toBe(title)
	})

	it('the next turn starts without the previous clue', async () => {
		const { game, s, snapshots } = await newGame({ clues: ['poster'], lineRebound: false }, 2, stillTime()) // the poster's clock stands still: this is about the clue
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		await game.command(0, { a: 'next' })
		expect(s.phase).toBe('pass')
		expect(s.clue).toBeUndefined()
		await game.command(1, { a: 'ready' })
		expect((s.clue as { blur: number }).blur).toBe(2)
		expect(snapshots.filter((snapshot) => snapshot.phase === 'loading').every((snapshot) => !snapshot.clue)).toBe(true)
	})

	it('mixes the chosen kinds over a game, the frame and the poster most of all', async () => {
		const { game, s } = await newGame({ clues: ['frame', 'poster', 'cast', 'characters', 'synopsis'], rounds: 12, lineRebound: false, rebound: false }, 2, stillTime())
		const seen: string[] = []
		for (let turn = 0; turn < 24; turn++) {
			const team = s.owner
			expect(s.phase).toBe('guess')
			seen.push(s.clue?.kind ?? 'frame')
			// Exactly one of the two is on screen
			expect(Boolean(s.clue)).not.toBe(Boolean(s.frame))
			await game.command(team, rightGuess(game))
			await game.command(team, { a: 'slot', i: slotFor(game, team, true) })
			await game.command(team, { a: 'next' })
			if (s.phase === 'pass') await game.command(s.actor, { a: 'ready' })
		}
		expect(s.phase).toBe('end')
		const pictures = seen.filter((kind) => kind === 'frame' || kind === 'poster').length
		expect(seen).toContain('frame')
		expect(seen).toContain('poster')
		expect(pictures).toBeGreaterThan(seen.length - pictures)
		expect(seen.some((kind) => kind !== 'frame' && kind !== 'poster')).toBe(true)
	})

	it('falls back to the frame when the film has no material for the chosen kind', async () => {
		const bare: typeof demoTmdb = async (path, params) => {
			const data = await demoTmdb(path, params)
			return /^\/movie\/\d+$/.test(path) ? { ...data, overview: '', credits: undefined, images: { backdrops: data.images.backdrops } } : data
		}
		const game = new Game({ tmdb: bare, ...instantTime(), random: seeded(7), played: new Set(), onChange: () => {} }, 'TEST1')
		game.setOptions({ clues: ['poster', 'cast', 'characters', 'synopsis'] })
		await game.start()
		expect(game.snap.clue).toBeUndefined()
		expect(game.snap.frame?.path).toBeTruthy()
	})

	it.each([[[]], [undefined]])('plays with frames when the saved options have no clue kinds (%j)', async (clues) => {
		const { s } = await newGame({ clues: clues as unknown as ClueKind[] })
		expect(s.clue).toBeUndefined()
		expect(s.frame?.path).toBeTruthy()
	})

	it('turns a saved «Eslogan» into «Personajes», which replaced it', async () => {
		const { s } = await newGame({ clues: ['tagline', 'cast'] as unknown as ClueKind[] })
		expect(s.opts.clues).toEqual(['characters', 'cast'])
	})

	it('drops clue kinds the game has never had, and plays with frames when none is left', async () => {
		const { s } = await newGame({ clues: ['riddle'] as unknown as ClueKind[] })
		expect(s.opts.clues).toEqual([])
		expect(s.clue).toBeUndefined()
		expect(s.frame?.path).toBeTruthy()
	})

	it('offers every kind by default', async () => {
		const game = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(1), played: new Set(), onChange: () => {} }, 'TEST1')
		expect(game.snap.opts.clues).toEqual(['frame', 'poster', 'cast', 'characters', 'synopsis'])
	})
})

/** TMDB with `pages` pages of 20 movies, whose ids are `page * 100 + n`. Records each page asked for. */
function pagedTmdb(pages: number, requested: number[] = []): Tmdb {
	return async (path, params = {}) => {
		if (path !== '/discover/movie') return demoTmdb(path, params)
		const page = Number(params.page ?? 1)
		requested.push(page)
		const results = Array.from({ length: 20 }, (_, n) => ({
			id: page * 100 + n, title: `P${page}-${n}`, original_title: `P${page}-${n}`, release_date: `${1950 + n}-01-01`, backdrop_path: `demo:${page * 100 + n}:0`,
		}))
		return { total_pages: pages, total_results: pages * 20, results: page <= pages ? results : [] }
	}
}

const startingTitles = (s: Snapshot) => s.teams.flatMap((t) => t.timeline.map((c) => c.title)).sort()

describe('movie variety', () => {
	it('a new game skips the movies played in earlier games', async () => {
		const played = new Set<number>()
		await newGame({}, 2, { tmdb: pagedTmdb(3), played })
		const earlier = new Set(played)
		expect(earlier.size).toBe(3) // two starting cards and the first turn
		const { game } = await newGame({}, 2, { tmdb: pagedTmdb(3), played })
		expect(earlier.has(secret(game).id)).toBe(false)
		expect(played.size).toBe(6) // the same seed would draw the same three movies without the memory
	})

	it('prefers unplayed movies and replays played ones only when none are left', async () => {
		const played = new Set(Array.from({ length: 38 }, (_, i) => i + 1)) // demo movies 1–38
		const { game, s } = await newGame({}, 2, { played })
		expect(startingTitles(s)).toEqual(['Película 39', 'Película 40'])
		expect(secret(game).id).toBeLessThanOrEqual(38)
		expect([s.phase, s.error]).toEqual(['guess', undefined])
	})

	it('keeps fetching pages while they only bring played movies', async () => {
		const played = new Set(Array.from({ length: 9 * 20 }, (_, i) => (Math.floor(i / 20) + 1) * 100 + (i % 20))) // pages 1–9
		const { game, s } = await newGame({}, 2, { tmdb: pagedTmdb(10), played })
		expect(startingTitles(s).every((title) => title.startsWith('P10-'))).toBe(true)
		expect(secret(game).id).toBeGreaterThanOrEqual(1000)
	})

	it('replays a played movie after a few pages instead of fetching every page in one draw', async () => {
		const requested: number[] = []
		const played = new Set(Array.from({ length: 40 * 20 }, (_, i) => (Math.floor(i / 20) + 1) * 100 + (i % 20))) // all 40 pages
		const { s } = await newGame({}, 2, { tmdb: pagedTmdb(40, requested), played })
		expect(s.phase).toBe('guess')
		expect(requested.length).toBeLessThan(41) // fetching every page would be 1 + 40 requests
	})

	it('says there are no movies when the categories bring none', async () => {
		const empty: Tmdb = async (path, params) => (path === '/discover/movie' ? { total_pages: 0, total_results: 0, results: [] } : demoTmdb(path, params))
		const { s } = await newGame({}, 2, { tmdb: empty })
		expect([s.phase, s.error]).toEqual(['lobby', 'No hay películas suficientes en las categorías elegidas.'])
	})

	it('says the movies have run out when a game uses them all', async () => {
		const { game, s } = await newGame({ steal: false, rebound: false, lineRebound: false, rounds: 12 }, 2, { tmdb: pagedTmdb(1) })
		while (!s.error) { // 20 movies: two starting cards and 18 turns, then nothing left
			await game.command(s.actor, { a: 'giveup' })
			await game.command(s.actor, { a: 'slot', i: 0 })
			await game.command(0, { a: 'next' })
			if (s.phase === 'pass') await game.command(s.actor, { a: 'ready' })
		}
		expect([s.phase, s.turn, s.error]).toEqual(['loading', 18, 'Se han acabado las películas de estas categorías.'])
	})

	it.each([15, 50, 150])('with depth %i it draws only from that many pages', async (depth) => {
		const requested: number[] = []
		const { game } = await newGame({ depth }, 2, { tmdb: pagedTmdb(500, requested) })
		const pagesLeft: number[] = (game as any).decks[0].pagesLeft
		expect(Math.max(...requested, ...pagesLeft)).toBeLessThanOrEqual(depth)
		expect(requested.length - 1 + pagesLeft.length).toBe(depth) // the first request only counts the pages
	})

	// Options saved before «Sin cortos» existed have no `noShorts`: they must still leave shorts out
	it.each([
		['on by default, even for options saved without it', {}, 30],
		['off', { noShorts: false }, undefined],
	] as [string, Partial<Options>, number | undefined][])('with «Sin cortos» %s, every discover request asks for that minimum runtime', async (_, options, runtime) => {
		const discovered: Record<string, unknown>[] = []
		const recording: Tmdb = async (path, params = {}) => {
			if (path === '/discover/movie') discovered.push(params)
			return pagedTmdb(3)(path, params)
		}
		const { s } = await newGame(options, 2, { tmdb: recording })
		expect(s.phase).toBe('guess')
		expect(discovered.length).toBeGreaterThan(1)
		for (const params of discovered) expect(params['with_runtime.gte']).toBe(runtime)
		if (runtime === undefined) expect(discovered.every((params) => !('with_runtime.gte' in params))).toBe(true)
	})

	it('forgetting the played movies empties the memory and repaints the lobby', async () => {
		const played = new Set<number>()
		const { game, snapshots } = await newGame({}, 2, { played })
		expect(game.playedCount).toBe(3)
		const before = snapshots.length
		game.forgetPlayed()
		expect([played.size, game.playedCount]).toEqual([0, 0])
		expect(snapshots).toHaveLength(before + 1)
	})
})

describe('a rebound with several rival teams goes to whoever asks first', () => {
	/** Three teams, nobody's clock running, and time that only moves when the test advances it */
	const threeTeams = async (options: Partial<Options> = {}) => {
		const time = steppedTime()
		return { ...(await newGame(options, 3, time)), time }
	}

	it('with one rival the film rebound still passes on by itself', async () => {
		const { game, s, snapshots } = await newGame()
		await game.command(0, { a: 'giveup' })
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 1, 'rebound'])
		expect(snapshots.some((snapshot) => snapshot.phase === 'rebound')).toBe(false)
	})

	it('with two rivals the film rebound is offered, and nobody is answering yet', async () => {
		const { game, s } = await threeTeams()
		const { title } = secret(game)
		await game.command(0, { a: 'giveup' })
		expect(s.phase).toBe('rebound')
		expect(s.offer).toEqual({ kind: 'rebound', from: 0 })
		expect(s.guess).toBeUndefined()
		expect(s.timer).toEqual({ total: REBOUND_OFFER_MS, elapsed: 0, running: true })
		expect(JSON.stringify(s)).not.toContain(title) // the film is still to be guessed
	})

	it('the first team to ask gets the one attempt, and the other is too late', async () => {
		const { game, s } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		await game.command(2, { a: 'rebound' })
		expect([s.phase, s.actor, s.kind, s.guess?.triesLeft]).toEqual(['guess', 2, 'rebound', 1])
		expect(s.offer).toBeUndefined()
		await game.command(1, { a: 'rebound' })
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 2, 'rebound'])
		await game.command(2, rightGuess(game))
		expect(s.teams.map((team) => team.score)).toEqual([0, 0, POINTS.rebound])
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
	})

	it('the team that missed cannot ask for its own rebound', async () => {
		const { game, s } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		await game.command(0, { a: 'rebound' })
		expect(s.phase).toBe('rebound')
		expect(s.offer?.from).toBe(0)
	})

	it('there is only one rebound: when the team that took it fails, nobody else gets a go', async () => {
		const { game, s, snapshots } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		await game.command(1, { a: 'rebound' })
		const offers = () => snapshots.filter((snapshot) => snapshot.phase === 'rebound').length
		const before = offers()
		await game.command(1, wrongGuess(game))
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
		expect(s.teams.map((team) => team.score)).toEqual([0, POINTS.wrong, 0])
		expect(offers()).toBe(before)
	})

	it('if nobody asks in time there is no rebound and the team in turn places the film', async () => {
		const { game, s, time } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		await time.advance(REBOUND_OFFER_MS - 1)
		expect(s.phase).toBe('rebound')
		await time.advance(1)
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'turn'])
		expect(s.offer).toBeUndefined()
		expect(s.teams.map((team) => team.score)).toEqual([0, 0, 0])
		// Too late now
		await game.command(1, { a: 'rebound' })
		expect([s.phase, s.actor]).toEqual(['place', 0])
	})

	it('a rebound taken just in time is not cancelled by the offer running out', async () => {
		const { game, s, time } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		await time.advance(REBOUND_OFFER_MS - 1)
		await game.command(2, { a: 'rebound' })
		await time.advance(REBOUND_OFFER_MS)
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 2, 'rebound'])
	})

	it('only a rebound on offer can be asked for', async () => {
		const { game, s } = await threeTeams()
		await game.command(1, { a: 'rebound' })
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 0, 'turn'])
	})

	it('with one rival the line rebound still passes on by itself', async () => {
		const { game, s, snapshots } = await newGame()
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 1, 'lineRebound'])
		expect(snapshots.some((snapshot) => snapshot.phase === 'rebound')).toBe(false)
	})

	it('with two rivals the line rebound is offered with the title, never the year', async () => {
		const { game, s } = await threeTeams()
		const { title, year } = secret(game)
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect(s.phase).toBe('rebound')
		expect(s.offer).toEqual({ kind: 'lineRebound', from: 0, title })
		expect(s.place).toBeUndefined()
		expect(JSON.stringify(s.offer)).not.toContain(String(year))
	})

	it('the first team to ask places the film on its own line, once', async () => {
		const { game, s } = await threeTeams()
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		await game.command(2, { a: 'rebound' })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 2, 'lineRebound'])
		await game.command(1, { a: 'rebound' })
		expect(s.actor).toBe(2)
		// It misses too: the film is revealed, with no second line rebound
		await game.command(2, { a: 'slot', i: slotFor(game, 2, false) })
		expect(s.phase).toBe('reveal')
		expect(s.teams.map((team) => team.score)).toEqual([POINTS.clean + POINTS.misplaced, 0, 0])
	})

	it('a line rebound nobody asks for ends in the reveal', async () => {
		const { game, s, time } = await threeTeams()
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		await time.advance(REBOUND_OFFER_MS)
		expect(s.phase).toBe('reveal')
		expect(s.offer).toBeUndefined()
		expect(s.timer).toBeUndefined()
	})

	it('a thief who misplaces offers the line to everyone else, the team in turn included', async () => {
		const { game, s } = await threeTeams()
		await game.command(1, { a: 'steal' })
		await game.command(1, rightGuess(game))
		await game.command(1, { a: 'slot', i: slotFor(game, 1, false) })
		expect(s.offer?.from).toBe(1)
		await game.command(0, { a: 'rebound' })
		expect([s.phase, s.actor, s.kind]).toEqual(['place', 0, 'lineRebound'])
	})

	it('a screen that reloads during an offer still closes it on time', async () => {
		const { game, time } = await threeTeams()
		await game.command(0, { a: 'giveup' })
		const again = steppedTime()
		const restored = new Game({ tmdb: demoTmdb, ...again, random: seeded(7), played: new Set(), onChange: () => {} }, 'TEST1')
		expect(await restored.restore(game.save())).toBe(true)
		expect(restored.snap.phase).toBe('rebound')
		await again.advance(REBOUND_OFFER_MS)
		expect([restored.snap.phase, restored.snap.actor]).toEqual(['place', 0])
		void time
	})
})

describe('renaming a team from its controller', () => {
	const lobbyGame = () => {
		const snapshots: Snapshot[] = []
		const game = new Game({ tmdb: demoTmdb, ...instantTime(), random: seeded(7), played: new Set(), onChange: (s) => snapshots.push(s) }, 'TEST1')
		return { game, snapshots, s: game.snap }
	}

	it('a controller renames its own team in the lobby, and only its own', () => {
		const { game, s, snapshots } = lobbyGame()
		const other = s.teams[0].name
		const published = snapshots.length
		void game.command(1, { a: 'rename', name: 'Los del Sofá' })
		expect(s.teams[1].name).toBe('Los del Sofá')
		expect(s.teams[0].name).toBe(other)
		expect(snapshots.length).toBe(published + 1)
	})

	it.each([
		['  Butaca Rota  ', 'Butaca Rota'],
		['x'.repeat(40), 'x'.repeat(28)],
	])('tidies the name «%s»', (typed, kept) => {
		const { game, s } = lobbyGame()
		void game.command(0, { a: 'rename', name: typed })
		expect(s.teams[0].name).toBe(kept)
	})

	it.each([[''], ['   '], [undefined], [42]])('ignores a name that is not text (%j)', (name) => {
		const { game, s } = lobbyGame()
		const before = s.teams[0].name
		void game.command(0, { a: 'rename', name: name as unknown as string })
		expect(s.teams[0].name).toBe(before)
	})

	it('ignores a team that does not exist', () => {
		const { game, s } = lobbyGame()
		const names = s.teams.map((team) => team.name)
		void game.command(5, { a: 'rename', name: 'Fantasmas' })
		expect(s.teams.map((team) => team.name)).toEqual(names)
	})

	it('does not rename once the game has started', async () => {
		const { game, s } = await newGame()
		const before = s.teams[0].name
		await game.command(0, { a: 'rename', name: 'Tramposos' })
		expect(s.teams[0].name).toBe(before)
		expect(s.phase).toBe('guess')
	})
})
