import { describe, expect, it } from 'vitest'
import { demoTmdb } from '../demo'
import { Game, POINTS, lineItems } from '../game'
import type { ClueKind, Options, Snapshot } from '../types'

/** Azar determinista para que cada prueba sea repetible */
function seeded(seed: number) {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296
		return seed / 4294967296
	}
}

async function newGame(options: Partial<Options> = {}, teams = 2) {
	const snapshots: Snapshot[] = []
	const game = new Game({ tmdb: demoTmdb, sleep: async () => {}, random: seeded(7), onChange: (s) => snapshots.push(s) }, 'TEST1')
	while (game.snap.teams.length < teams) game.addTeam()
	// The frame is the clue unless a test asks for another: these tests are about the turn rules
	game.setOptions({ rounds: 3, aloud: false, clues: ['frame'], ...options })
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
		expect(s.teams[owner].score).toBe(before + POINTS.saga)
	})
})

describe('rebote de película', () => {
	it('tras dos fallos el siguiente equipo tiene un intento que vale 2', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, wrongGuess(game))
		await game.command(0, wrongGuess(game))
		expect([s.phase, s.actor, s.kind]).toEqual(['guess', 1, 'rebound'])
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
		expect(s.teams[0].score).toBe(POINTS.clean) // conserva los puntos de adivinar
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

	it('fallar el robo resta 2 y devuelve el turno a su dueño con sus intentos', async () => {
		const { game, s } = await newGame()
		await game.command(0, wrongGuess(game))
		await game.command(1, { a: 'steal' })
		await game.command(1, wrongGuess(game))
		expect(s.teams[1].score).toBe(POINTS.stealPenalty)
		expect([s.phase, s.actor, s.kind, s.guess?.triesLeft]).toEqual(['guess', 0, 'turn', 1])
	})

	it('el ladrón que coloca mal pierde 2 y la línea rebota al siguiente', async () => {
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

describe('voz alta', () => {
	it('enseña la respuesta y el grupo decide', async () => {
		const { game, s } = await newGame({ aloud: true, steal: false })
		await game.command(0, rightGuess(game)) // escribir no vale en voz alta
		expect(s.phase).toBe('guess')
		await game.command(0, { a: 'show' })
		expect(s.guess?.answer?.title).toBe(secret(game).title)
		await game.command(0, { a: 'judge', v: 'rebound' })
		expect(s.teams[1].score).toBe(POINTS.rebound)
		expect([s.phase, s.actor]).toEqual(['place', 0])
	})
})

describe('pista y fin de partida', () => {
	it('la moviola deja el acierto en 1 punto', async () => {
		const { game, s } = await newGame({ steal: false })
		await game.command(0, { a: 'hint' })
		expect(s.guess?.hinting).toBe(false)
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect(s.teams[0].score).toBe(POINTS.hinted)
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

describe('huecos de la línea de tiempo', () => {
	it('no ofrece hueco entre dos cartas del mismo año', () => {
		const labels = lineItems([{ year: 2020, title: 'A' }, { year: 2020, title: 'B' }, { year: 2021, title: 'C' }])
			.flatMap((item) => ('slot' in item ? [item.label] : []))
		expect(labels).toEqual(['Antes de 2020', 'Entre 2020 y 2021', 'Después de 2021'])
	})
})

describe('quiz clues', () => {
	const QUIZ_KINDS: ClueKind[] = ['poster', 'cast', 'tagline', 'synopsis']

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
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect(s.teams[0].score).toBe(POINTS.hinted)
	})

	it.each([
		['no extra clue', [], POINTS.clean],
		['one extra clue', ['open'], POINTS.opened],
		['the last clue straight away', ['hint'], POINTS.hinted],
	] as const)('guessing with %s is worth the matching points', async (_name, helps, points) => {
		const { game, s } = await newGame({ clues: ['synopsis'] })
		for (const help of helps) await game.command(0, { a: help })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, false) })
		expect(s.teams[0].score).toBe(points)
	})

	it('only the team whose turn it is can ask for more clues', async () => {
		const { game, s } = await newGame({ clues: ['tagline'] })
		await game.command(1, { a: 'open' })
		await game.command(1, { a: 'hint' })
		expect((s.clue as { extra: string[] }).extra).toEqual([])
	})

	it('the reveal shows the frame and the title, and the clue goes away', async () => {
		const { game, s } = await newGame({ clues: ['poster'], lineRebound: false })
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
		const { game, s, snapshots } = await newGame({ clues: ['poster'], lineRebound: false })
		await game.command(0, rightGuess(game))
		await game.command(0, { a: 'slot', i: slotFor(game, 0, true) })
		await game.command(0, { a: 'next' })
		expect(s.phase).toBe('pass')
		expect(s.clue).toBeUndefined()
		await game.command(1, { a: 'ready' })
		expect((s.clue as { blur: number }).blur).toBe(2)
		expect(snapshots.filter((snapshot) => snapshot.phase === 'loading').every((snapshot) => !snapshot.clue)).toBe(true)
	})

	it('mixes the chosen kinds over a game', async () => {
		const { game, s } = await newGame({ clues: ['frame', 'poster', 'cast', 'tagline', 'synopsis'], rounds: 6, lineRebound: false, rebound: false })
		const seen = new Set<string>()
		for (let turn = 0; turn < 12; turn++) {
			const team = s.owner
			expect(s.phase).toBe('guess')
			seen.add(s.clue?.kind ?? 'frame')
			// Exactly one of the two is on screen
			expect(Boolean(s.clue)).not.toBe(Boolean(s.frame))
			await game.command(team, rightGuess(game))
			await game.command(team, { a: 'slot', i: slotFor(game, team, true) })
			await game.command(team, { a: 'next' })
			if (s.phase === 'pass') await game.command(s.actor, { a: 'ready' })
		}
		expect(s.phase).toBe('end')
		expect(seen.size).toBeGreaterThanOrEqual(4)
	})

	it('falls back to the frame when the film has no material for the chosen kind', async () => {
		const bare: typeof demoTmdb = async (path, params) => {
			const data = await demoTmdb(path, params)
			return /^\/movie\/\d+$/.test(path) ? { ...data, tagline: '', overview: '', credits: undefined, images: { backdrops: data.images.backdrops } } : data
		}
		const game = new Game({ tmdb: bare, sleep: async () => {}, random: seeded(7), onChange: () => {} }, 'TEST1')
		game.setOptions({ clues: ['poster', 'cast', 'tagline', 'synopsis'] })
		await game.start()
		expect(game.snap.clue).toBeUndefined()
		expect(game.snap.frame?.path).toBeTruthy()
	})

	it.each([[[]], [undefined]])('plays with frames when the saved options have no clue kinds (%j)', async (clues) => {
		const { s } = await newGame({ clues: clues as unknown as ClueKind[] })
		expect(s.clue).toBeUndefined()
		expect(s.frame?.path).toBeTruthy()
	})

	it('offers every kind by default', async () => {
		const game = new Game({ tmdb: demoTmdb, sleep: async () => {}, random: seeded(1), onChange: () => {} }, 'TEST1')
		expect(game.snap.opts.clues).toEqual(['frame', 'poster', 'cast', 'tagline', 'synopsis'])
	})
})
