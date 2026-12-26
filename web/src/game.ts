// Motor del juego. Solo lo ejecuta la pantalla: recibe órdenes (de sus propios botones o de
// los mandos), cambia el estado y avisa con una instantánea que todos los dispositivos pintan.
// No toca el DOM ni la red directamente: todo entra por `Deps`, así se puede probar entero.
import { CATEGORIES } from './categories'
import { CLUE_KINDS, CLUE_WEIGHTS, buildClue, pickWeighted } from './clues'
import { AVATARS, TEAM_COLORS, freshAvatar, funnyName } from './names'
import type { ActorKind, Card, Clue, ClueKind, Command, Fx, LineItem, LogLine, Options, PosterEffect, Snapshot, Team, Tmdb, Tone } from './types'

/** «No lo sé» never costs anything: only a wrong answer or a wrong gap does, and a failed steal the most */
export const POINTS = { clean: 3, opened: 2, hinted: 1, saga: 1, rebound: 2, placed: 2, wrong: -1, misplaced: -1, stealPenalty: -3 }
export const MAX_TEAMS = 6
const TRIES_PER_TURN = 2
/** Past this, a draw replays a played movie rather than keep the screen waiting on more pages */
const REFILLS_PER_DRAW = 5
const HINT_FRAME_MS = 1000
/** The timed poster reveals itself over this long; its value drops a point every third of it */
export const POSTER_MS = 15000
/** How long a rebound stays on offer when several teams could take it. Fixed, so it ends even with «Sin límite». */
export const REBOUND_OFFER_MS = 10000
const POSTER_STEP_MS = POSTER_MS / 3
/** The screens open the curtain and count 3-2-1 first: the clock waits for them */
export const POSTER_LEAD_MS = 2000
const BUSY_RETRY_MS = 100
const POSTER_EFFECTS: PosterEffect[] = ['blur', 'pixels', 'tiles', 'spotlight']
const TRAILER_MS = 6200

export interface Deps {
	tmdb: Tmdb
	sleep: (ms: number) => Promise<void>
	random: () => number
	/** Milliseconds from any fixed point, for the timed poster's clock */
	now: () => number
	/** Movies already played on this screen, in this game or earlier ones. A `Set` will do. */
	played: PlayedMovies
	onChange: (snapshot: Snapshot) => void
}

export interface PlayedMovies {
	has(id: number): boolean
	add(id: number): void
	clear(): void
	readonly size: number
}

interface Movie extends Card {
	id: number
	original: string
	poster?: string
	backdrop: string
	saga?: { id: number; name: string } | null
}

/** Lo que la pantalla sabe del turno y nadie más debe ver hasta el final */
interface Turn {
	movie: Movie
	/** The three levels of this turn's quiz clue; null on a frame turn */
	clue: Clue[] | null
	main: string
	extra: string[]
	pos: string
	tries: number
	hintUsed: boolean
	opened: boolean
	sagaHit: boolean
	/** The team in turn's clock: the poster's reveal, or the time to answer; null when untimed */
	clock: Clock | null
	/** The rebound team's or the thief's clock, with half the time to answer */
	guest: Clock | null
	/** The time to place the card on the timeline: the full time, or half for a line rebound */
	placeClock: Clock | null
	/** Puntos de película que el dueño del turno cobrará al colocar */
	ownerPoints: number
	busy: boolean
	log: LogLine[]
}

/** Running since `since` (null when stopped) on top of `base`; `run` cancels a superseded tick */
interface Clock {
	total: number
	/** The hidden poster: its value drops at each third of the time */
	reveals: boolean
	base: number
	since: number | null
	run: number
	/** The curtain is open: until then nothing may start the clock but the lead-in */
	ready: boolean
	/** Typing: the team pressed «¡Para!» and answers now; nothing restarts the clock or steals */
	held: boolean
}

interface CategoryDeck {
	params: Record<string, string | number>
	minVotes: number
	pagesLeft?: number[]
	empty?: boolean
}

export const norm = (text: string | undefined) =>
	(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

export const defaultOptions = (): Options => ({
	// En voz alta por defecto: es un juego de grupo, no de teclear cada uno en su móvil
	cats: [0], clues: CLUE_KINDS.map((kind) => kind.id), rounds: 8, zoom: false, aloud: true, trailer: false,
	rebound: true, lineRebound: true, steal: true, stealsPerTeam: 2, depth: 50, answerTime: 30,
	noShorts: true,
})

/** 2: clocks carry their length; saves from before the time limits are refused, not half-read */
const SAVE_VERSION = 2

/** What the screen keeps to pick the game up after a reload. Plain JSON; it never leaves that screen. */
export interface SavedGame {
	version: typeof SAVE_VERSION
	snap: Snapshot
	current: Turn | null
	/** A clock's start time means nothing on a new page: only whether it was running */
	clockRunning: boolean
	guestRunning: boolean
	placeRunning: boolean
	pool: Movie[]
	replays: Movie[]
	seen: number[]
	decks: CategoryDeck[]
	fxId: number
	frameId: number
}

/** Checks the whole shape before anything is touched: a half-applied restore would leave the screen broken */
const newClock = (total: number, reveals: boolean): Clock => ({ total, reveals, base: 0, since: null, run: 0, ready: false, held: false })

const isSavedGame = (value: unknown): value is SavedGame => {
	const saved = value as SavedGame | null
	if (!saved || saved.version !== SAVE_VERSION) return false
	if (typeof saved.snap?.phase !== 'string' || !Array.isArray(saved.snap.teams) || typeof saved.snap.v !== 'number') return false
	const turn = saved.current
	if (turn !== null && (typeof turn !== 'object' || typeof turn.movie?.title !== 'string' || !Array.isArray(turn.log))) return false
	const lists = [saved.pool, saved.replays, saved.seen, saved.decks]
	return lists.every(Array.isArray) && typeof saved.fxId === 'number' && typeof saved.frameId === 'number'
}

export class Game {
	readonly snap: Snapshot
	private current: Turn | null = null
	private pool: Movie[] = []
	/** Movies played in earlier games, kept apart so they only come back once nothing else is left */
	private replays: Movie[] = []
	private seen = new Set<number>()
	private decks: CategoryDeck[] = []
	private fxId = 0
	private pendingFx: Fx[] = []
	private frameId = 0
	/** Counts rebound offers, so a countdown only closes the offer it was started for */
	private offerId = 0

	constructor(private readonly deps: Deps, room: string) {
		this.snap = { v: 0, room, phase: 'lobby', opts: defaultOptions(), teams: [], turn: 0, owner: 0, actor: 0, kind: 'turn' }
		this.addTeam()
		this.addTeam()
	}

	// ── Sala de espera ──────────────────────────────────────────────────────────

	addTeam() {
		const { teams } = this.snap
		if (this.snap.phase !== 'lobby' || teams.length >= MAX_TEAMS) return
		teams.push({
			id: teams.length,
			name: funnyName(teams.map((t) => t.name), this.deps.random),
			color: TEAM_COLORS[teams.length % TEAM_COLORS.length],
			avatar: freshAvatar(teams.map((t) => t.avatar), this.deps.random),
			score: 0, steals: this.snap.opts.stealsPerTeam, timeline: [], pads: 0,
		})
		this.emit()
	}

	removeLastTeam() {
		if (this.snap.phase !== 'lobby' || this.snap.teams.length <= 1) return
		this.snap.teams.pop()
		this.emit()
	}

	renameTeam(id: number, name: string) {
		const team = this.snap.teams[id]
		if (!team || !name.trim()) return
		team.name = name.trim().slice(0, 28)
		this.emit()
	}

	/** Cambia de personaje al siguiente de la lista */
	cycleAvatar(id: number) {
		const team = this.snap.teams[id]
		if (!team) return
		team.avatar = AVATARS[(AVATARS.indexOf(team.avatar) + 1) % AVATARS.length]
		this.emit()
	}

	setOptions(change: Partial<Options>) {
		if (this.snap.phase !== 'lobby') return
		Object.assign(this.snap.opts, change)
		// Saved options may name a kind an older version had: «Personajes» replaced the tagline, and
		// anything else unknown is dropped
		if (change.clues) {
			const renamed = change.clues.map((kind) => ((kind as string) === 'tagline' ? 'characters' : kind))
			this.snap.opts.clues = [...new Set(renamed)].filter((kind) => CLUE_KINDS.some((known) => known.id === kind))
		}
		this.emit()
	}

	/** Mandos conectados por equipo (lo calcula la pantalla con los saludos que recibe) */
	setPads(counts: Record<number, number>) {
		let changed = false
		for (const team of this.snap.teams) {
			const pads = counts[team.id] ?? 0
			if (team.pads !== pads) { team.pads = pads; changed = true }
		}
		if (changed) this.emit()
	}

	get playedCount() {
		return this.deps.played.size
	}

	forgetPlayed() {
		this.deps.played.clear()
		this.emit()
	}

	// ── Reload ──────────────────────────────────────────────────────────────────

	save(): SavedGame {
		const current = this.current && structuredClone(this.current)
		const { clock, guest, placeClock } = this.current ?? { clock: null, guest: null, placeClock: null }
		if (current?.clock && clock) current.clock = { ...current.clock, base: this.elapsed(clock), since: null }
		if (current?.guest && guest) current.guest = { ...current.guest, base: this.elapsed(guest), since: null }
		if (current?.placeClock && placeClock) current.placeClock = { ...current.placeClock, base: this.elapsed(placeClock), since: null }
		return structuredClone({
			version: SAVE_VERSION, snap: { ...this.snap, fx: undefined }, current, clockRunning: clock?.since != null, guestRunning: guest?.since != null, placeRunning: placeClock?.since != null,
			pool: this.pool, replays: this.replays, seen: [...this.seen], decks: this.decks, fxId: this.fxId, frameId: this.frameId,
		})
	}

	/**
	 * Picks up a game saved before a reload. What was in flight is settled: an unfinished moviola
	 * ends (its lower value stays), a running poster clock carries on, and a turn caught loading
	 * its movie loads one again. Returns false, and changes nothing, for anything it can't read.
	 */
	async restore(saved: unknown): Promise<boolean> {
		if (!isSavedGame(saved)) return false
		for (const key of Object.keys(this.snap)) delete (this.snap as unknown as Record<string, unknown>)[key]
		Object.assign(this.snap, saved.snap, { fx: undefined })
		this.current = saved.current
		this.pool = saved.pool
		this.replays = saved.replays
		this.seen = new Set(saved.seen)
		this.decks = saved.decks
		this.fxId = saved.fxId
		this.frameId = saved.frameId
		this.pendingFx = []
		if (this.snap.phase === 'loading' && !this.snap.error) {
			await this.startTurn()
			return true
		}
		const turn = this.current
		if (turn) {
			turn.busy = false // a typed title's saga check died with the old page
			if (this.snap.guess?.hinting) {
				this.snap.guess.hinting = false
				this.snap.trailer = undefined
				this.showClue()
				this.refreshFlags()
				// The moviola had paused the clock: it ends here, so the clock carries on as it would have
				if (turn.clock?.ready && !turn.clock.held && this.snap.kind === 'turn') this.startClock(turn, turn.clock)
			}
			const guessing = this.snap.phase === 'guess'
			if (turn.clock && saved.clockRunning && guessing && this.snap.kind === 'turn') {
				if (turn.clock.ready) this.startClock(turn, turn.clock)
				else this.leadIn(turn)
			}
			if (turn.guest && saved.guestRunning && guessing && this.snap.kind !== 'turn') this.startClock(turn, turn.guest)
			if (turn.placeClock && saved.placeRunning && this.snap.phase === 'place') this.startClock(turn, turn.placeClock)
			// An offer's countdown died with the old page: it starts again, whole
			if (this.snap.phase === 'rebound' && this.snap.offer) this.armOffer()
		}
		this.emit()
		return true
	}

	/** Corrección manual del marcador desde la pantalla */
	adjustScore(id: number, delta: number) {
		const team = this.snap.teams[id]
		if (!team) return
		team.score += delta
		this.fx('score', id, signed(delta))
		this.emit()
	}

	async start() {
		const s = this.snap
		if (s.phase !== 'lobby' && s.phase !== 'end') return
		if (!s.opts.cats.length) return this.fail('Elige al menos una categoría.')
		this.pool = []
		this.replays = []
		this.seen.clear()
		this.decks = s.opts.cats.map((i) => ({ params: CATEGORIES[i].params, minVotes: CATEGORIES[i].minVotes ?? 800 }))
		for (const team of s.teams) Object.assign(team, { score: 0, steals: s.opts.stealsPerTeam, timeline: [] })
		s.turn = 0
		s.phase = 'loading'
		s.error = undefined
		this.emit()
		try {
			for (const team of s.teams) team.timeline.push(toCard(await this.draw())) // each team starts with one card on its timeline
		} catch (error) {
			s.phase = 'lobby'
			return this.fail(messageOf(error))
		}
		await this.startTurn()
	}

	backToLobby() {
		this.current = null
		Object.assign(this.snap, { phase: 'lobby', frame: undefined, clue: undefined, timer: undefined, unveil: undefined, guess: undefined, place: undefined, reveal: undefined, trailer: undefined, error: undefined })
		this.emit()
	}

	// ── Órdenes ─────────────────────────────────────────────────────────────────

	/** Orden de un equipo, venga de un mando o de los botones de la pantalla */
	async command(teamId: number, cmd: Command): Promise<void> {
		const s = this.snap
		const turn = this.current
		if (!s.teams[teamId]) return
		if (cmd.a === 'rename') {
			// The name arrives from a phone: only text, and only while the teams are being set up
			if (s.phase === 'lobby' && typeof cmd.name === 'string') this.renameTeam(teamId, cmd.name)
			return
		}
		if (s.phase === 'rebound') return cmd.a === 'rebound' ? this.takeRebound(teamId) : undefined
		if (s.phase === 'reveal' && cmd.a === 'next') return this.next()
		if (s.phase === 'pass' && cmd.a === 'ready' && teamId === s.actor) return this.startTurn()
		if (s.phase === 'loading' && cmd.a === 'ready' && s.error) return this.startTurn() // reintento tras un error
		if (s.phase === 'place' && cmd.a === 'aim' && teamId === s.actor) return this.aim(cmd.i)
		if (s.phase === 'place' && cmd.a === 'slot' && teamId === s.actor) return this.place(cmd.i)
		if (s.phase === 'place' && cmd.a === 'skip' && teamId === s.actor) return this.skipPlace()
		if (s.phase !== 'guess' || !turn || !s.guess || turn.busy || s.guess.hinting) return

		// Voice mode: the answering team never uncovers or judges its own answer; a rival does
		if (cmd.a === 'uncover') return this.isRival(teamId) && s.guess.claimed && !s.guess.answer ? this.uncover() : undefined
		if (cmd.a === 'judge') return this.isRival(teamId) && s.guess.answer ? this.judge(cmd.v) : undefined
		if (cmd.a === 'steal') return this.steal(teamId)
		if (teamId !== s.actor) return
		if (s.guess.claimed) return // after «¡Lo sé!» only the rival's verdict can follow
		switch (cmd.a) {
			case 'guess':
				if (s.opts.aloud) return
				return this.isExact(cmd) ? this.onCorrect() : this.onWrong(cmd)
			case 'giveup':
				return this.onWrong(null)
			case 'hint':
				return s.kind === 'turn' && s.guess.canHint ? this.hint() : undefined
			case 'open':
				return s.kind === 'turn' && s.guess.canOpen ? this.openFrame() : undefined
			case 'know':
				if (s.opts.aloud) return this.claim()
				// Typing: on a timed poster «¡Para!» only stops the clock, then the team types
				if (turn.clock?.reveals && turn.clock.since != null) {
					turn.clock.held = true
					this.stopClock(turn, turn.clock)
					return this.emit()
				}
				return
		}
	}

	// ── Turno ───────────────────────────────────────────────────────────────────

	private async startTurn() {
		const s = this.snap
		this.current = null
		Object.assign(s, { phase: 'loading', owner: s.turn % s.teams.length, kind: 'turn', frame: undefined, clue: undefined, timer: undefined, unveil: undefined, guess: undefined, place: undefined, reveal: undefined, trailer: undefined, error: undefined })
		s.actor = s.owner
		this.emit()
		try {
			const movie = await this.draw()
			const { main, extra, detail } = await this.loadFrames(movie)
			const picked = this.pickClue(detail, movie)
			const r = this.deps.random
			// The hidden poster is a race against the clock, hidden a different way each turn
			const effect = picked?.[0].kind === 'poster' ? POSTER_EFFECTS[Math.floor(r() * POSTER_EFFECTS.length)] : undefined
			const clue = effect ? picked!.map((level) => ({ ...level, effect })) : picked
			// The poster brings its own 15 seconds; any other kind gets the time chosen in the lobby
			const answerMs = (s.opts.answerTime ?? 0) * 1000
			const clock = effect ? newClock(POSTER_MS, true) : answerMs ? newClock(answerMs, false) : null
			this.current = { movie, clue, main, extra, pos: `${15 + r() * 70}% ${15 + r() * 70}%`, tries: 0, hintUsed: false, opened: false, sagaHit: false, clock, guest: null, placeClock: null, ownerPoints: 0, busy: false, log: [] }
		} catch (error) {
			return this.fail(messageOf(error))
		}
		s.phase = 'guess'
		this.showClue()
		this.setGuess('', TRIES_PER_TURN)
		if (this.current.clock) this.leadIn(this.current)
		this.emit()
	}

	private isExact(cmd: { id: number; title: string }) {
		const movie = this.current!.movie
		const title = norm(cmd.title) // mismo título cuenta como acierto (remakes, ediciones duplicadas)
		return cmd.id === movie.id || title === norm(movie.title) || title === norm(movie.original)
	}

	/** Valor de acertar ahora, según las ayudas ya usadas */
	private filmValue() {
		const turn = this.current!
		return turn.hintUsed ? POINTS.hinted : turn.opened ? POINTS.opened : POINTS.clean
	}

	private onCorrect() {
		const s = this.snap
		const turn = this.current!
		const actor = s.teams[s.actor]
		this.fx('correct', actor.id)
		if (s.kind === 'steal') {
			this.award(actor, this.filmValue())
			this.log(`¡Robo! ${actor.name} la adivina y se queda la película.`, 'good')
			return this.toPlace(actor.id, 'stealLine')
		}
		if (s.kind === 'rebound') {
			this.award(actor, POINTS.rebound)
			this.log(`¡Rebote! ${actor.name} la adivina: +${POINTS.rebound}.`, 'good')
		} else {
			turn.ownerPoints = this.filmValue()
			this.log(`${actor.name} acierta la película: +${turn.ownerPoints}.`, 'good')
		}
		this.toPlace(s.owner, 'turn')
	}

	/**
	 * A wrong answer: a typed title (`guess`), or one said aloud and judged wrong by a rival
	 * (`judgedWrong`). With neither, it is «No lo sé» / «Paso», which costs nothing except for a thief.
	 */
	private async onWrong(guess: { id: number; title: string } | null, judgedWrong = false) {
		const s = this.snap
		const turn = this.current!
		const actor = s.teams[s.actor]
		const revealed = !!s.guess!.answer
		const answered = !!guess || judgedWrong
		if (answered || s.kind === 'steal') this.fx('wrong', actor.id)

		if (s.kind === 'steal') {
			this.award(actor, POINTS.stealPenalty)
			this.log(`Robo fallido de ${actor.name}: ${POINTS.stealPenalty}.`, 'bad')
			if (revealed) return this.toPlace(s.owner, 'turn') // con el título a la vista ya nadie puede adivinar
			this.setActor(s.owner, 'turn')
			this.setGuess(`Robo fallido de ${actor.name}. Sigue ${s.teams[s.owner].name}.`, TRIES_PER_TURN - turn.tries)
			this.endGuestClock(turn)
			// The team in turn carries on against its clock, once the curtain is open
			if (turn.clock?.ready && !turn.clock.held) this.startClock(turn, turn.clock)
			return this.emit()
		}
		if (s.kind === 'rebound') {
			if (answered) this.award(actor, POINTS.wrong)
			this.log(answered ? `${actor.name} tampoco la acierta: ${POINTS.wrong}.` : `${actor.name} pasa.`, answered ? 'bad' : 'info')
			return this.toPlace(s.owner, 'turn')
		}

		turn.tries++
		if (guess && (await this.isSameSaga(guess.id))) turn.sagaHit = true
		if (this.current !== turn) return
		const outOfTries = !guess || revealed || turn.tries >= TRIES_PER_TURN
		if (outOfTries) return this.ownerMisses(guess?.title, revealed, answered)
		this.setGuess(
			turn.sagaHit
				? `Casi: «${guess.title}» es de la misma saga. Punto de saga asegurado; queda un intento.`
				: `No es «${guess.title}». Queda un intento.`,
			TRIES_PER_TURN - turn.tries,
		)
		this.emit()
	}

	/** `answered`: the team ran out by answering wrong (−1), not by saying «No lo sé» (0) */
	private ownerMisses(title: string | undefined, revealed: boolean, answered: boolean) {
		const s = this.snap
		const turn = this.current!
		this.stopClock(turn, turn.clock) // its time is over, whatever comes next
		const owner = s.teams[s.owner]
		turn.ownerPoints = turn.sagaHit ? POINTS.saga : 0
		const what = title ? `${owner.name} falla («${title}»)` : answered ? `${owner.name} falla` : `${owner.name} no la sabe`
		if (turn.sagaHit) this.log(`${what}, pero acierta la saga: +${POINTS.saga}.`, 'good')
		else if (answered) this.log(`${what}: ${POINTS.wrong}.`, 'bad')
		else this.log(`${what}.`, 'info')
		if (answered && !turn.sagaHit) this.award(owner, POINTS.wrong)
		if (!s.opts.rebound || s.teams.length < 2 || revealed) return this.toPlace(s.owner, 'turn')
		if (this.severalRivals()) return this.offerRebound('rebound', s.owner)
		this.giveFilmRebound(this.nextTeam(s.owner))
	}

	// ── Rebounds ────────────────────────────────────────────────────────────────
	// A rebound goes to one team, once. With a single rival it passes on by itself. With several,
	// it is offered: the first team to ask gets it, and if nobody asks in time there is none.

	private severalRivals() {
		return this.snap.teams.length > 2
	}

	private giveFilmRebound(teamId: number) {
		const s = this.snap
		const rebounder = s.teams[teamId]
		s.phase = 'guess'
		this.setActor(rebounder.id, 'rebound')
		this.fx('rebound', rebounder.id, '¡Rebote!')
		this.setGuess(`${rebounder.name}: un intento para llevaros ${POINTS.rebound} puntos.`, 1)
		this.startGuestClock(this.current!)
		this.emit()
	}

	private giveLineRebound(teamId: number) {
		this.fx('rebound', teamId, '¡Rebote!')
		this.toPlace(teamId, 'lineRebound')
	}

	private offerRebound(kind: 'rebound' | 'lineRebound', from: number) {
		const s = this.snap
		s.phase = 'rebound'
		s.guess = undefined
		s.place = undefined
		s.trailer = undefined
		// The title is public once the guessing is over, which a line rebound always is
		s.offer = kind === 'lineRebound' ? { kind, from, title: this.current!.movie.title } : { kind, from }
		this.armOffer()
		this.emit()
	}

	/** Starts the offer's countdown. A newer offer, or a team taking this one, leaves the old timer behind. */
	private armOffer() {
		const turn = this.current!
		const id = ++this.offerId
		this.snap.timer = { total: REBOUND_OFFER_MS, elapsed: 0, running: true }
		void this.deps.sleep(REBOUND_OFFER_MS).then(() => {
			if (this.current === turn && this.offerId === id && this.snap.phase === 'rebound') this.nobodyTakesRebound()
		})
	}

	private closeOffer() {
		const offer = this.snap.offer!
		this.offerId++
		this.snap.offer = undefined
		this.snap.timer = undefined
		return offer
	}

	private takeRebound(teamId: number) {
		const s = this.snap
		if (!s.offer || teamId === s.offer.from) return
		const { kind } = this.closeOffer()
		if (kind === 'rebound') this.giveFilmRebound(teamId)
		else this.giveLineRebound(teamId)
	}

	private nobodyTakesRebound() {
		const s = this.snap
		const { kind } = this.closeOffer()
		this.log('Nadie pide el rebote.', 'info')
		if (kind === 'rebound') this.toPlace(s.owner, 'turn')
		else this.reveal()
	}

	private steal(teamId: number) {
		const s = this.snap
		const thief = s.teams[teamId]
		if (!s.guess!.stealable || teamId === s.actor || thief.steals < 1) return
		thief.steals--
		this.setActor(teamId, 'steal')
		this.fx('steal', teamId, '¡Robo!')
		const turn = this.current!
		this.stopClock(turn, turn.clock) // the thief answers at the value it stole it at
		this.setGuess(`${thief.name} roba el turno: un intento. Si falla, ${POINTS.stealPenalty}.`, 1)
		this.startGuestClock(turn)
		this.emit()
	}

	private async isSameSaga(movieId: number) {
		const turn = this.current!
		if (!turn.movie.saga) return false
		turn.busy = true
		try {
			const detail = await this.deps.tmdb(`/movie/${movieId}`, { language: 'es-ES' })
			return detail.belongs_to_collection?.id === turn.movie.saga.id
		} catch {
			return false
		} finally {
			turn.busy = false
		}
	}

	// ── Ayudas ──────────────────────────────────────────────────────────────────

	private openFrame() {
		const turn = this.current!
		turn.opened = true
		this.showClue()
		this.setGuess(`${turn.clue ? 'Más pista' : 'Plano abierto'}: acertar ahora vale ${POINTS.opened}.`, this.snap.guess!.triesLeft)
		this.emit()
	}

	/** La moviola: 5 segundos de tráiler o una ráfaga de fotogramas a imagen completa */
	private async hint() {
		const s = this.snap
		const turn = this.current!
		turn.hintUsed = true
		if (turn.clue) {
			// A quiz clue has no moviola to play: its easiest level simply appears
			this.showClue()
			this.setGuess(`Última pista: acertar ahora vale ${POINTS.hinted}.`, s.guess!.triesLeft)
			return this.emit()
		}
		this.setGuess(`Moviola en marcha… acertar ahora vale ${POINTS.hinted}.`, s.guess!.triesLeft, true)
		this.stopClock(turn, turn.clock) // nobody can answer while it plays, so those seconds don't count
		this.emit()

		const trailer = s.opts.trailer ? await this.findTrailer(turn.movie.id) : null
		if (this.current !== turn) return
		if (trailer) {
			s.trailer = { key: trailer, start: 20 + Math.floor(this.deps.random() * 60) } // evita logos iniciales y el rótulo final
			this.emit()
			await this.deps.sleep(TRAILER_MS)
			if (this.current !== turn) return
			s.trailer = undefined
		} else {
			for (const path of turn.extra.length ? turn.extra : [turn.main]) {
				s.frame = { path, zoomed: false, pos: turn.pos, n: ++this.frameId }
				this.emit()
				await this.deps.sleep(turn.extra.length ? HINT_FRAME_MS : 5 * HINT_FRAME_MS)
				if (this.current !== turn) return
			}
		}
		this.showMainFrame()
		this.setGuess(`Se acabó la pista: acertar ahora vale ${POINTS.hinted}.`, s.guess!.triesLeft)
		if (turn.clock?.ready && !turn.clock.held) this.startClock(turn, turn.clock)
		this.emit()
	}

	private async findTrailer(movieId: number): Promise<string | null> {
		try {
			const data = await this.deps.tmdb(`/movie/${movieId}/videos`, { language: 'es-ES', include_video_language: 'es,en,null' })
			const videos = (data.results ?? []).filter((v: any) => v.site === 'YouTube' && v.key)
			return (videos.find((v: any) => v.type === 'Trailer') ?? videos.find((v: any) => v.type === 'Teaser'))?.key ?? null
		} catch {
			return null
		}
	}

	// ── Voz alta ────────────────────────────────────────────────────────────────

	/** Any team but the one answering; with a single team there is nobody else, so it judges itself */
	private isRival(teamId: number) {
		return teamId !== this.snap.actor || this.snap.teams.length === 1
	}

	private claim() {
		const s = this.snap
		this.stopActiveClock(this.current!)
		s.guess!.claimed = true
		this.refreshFlags()
		this.fx('know', s.actor)
		this.emit()
	}

	private uncover() {
		const s = this.snap
		const { movie } = this.current!
		s.guess!.answer = { title: movie.title, saga: movie.saga?.name }
		this.fx('uncover', s.actor, movie.title) // the title is public from here on
		this.emit()
	}

	private judge(verdict: 'right' | 'wrong' | 'saga') {
		const s = this.snap
		const turn = this.current!
		if (verdict === 'right') return this.onCorrect()
		if (verdict === 'wrong') return this.onWrong(null, true)
		// The saga point needs a movie that has a saga; anything else, such as a verdict from an older
		// pad, is ignored rather than counted as a fail
		if (verdict !== 'saga' || !turn.movie.saga) return
		if (s.kind === 'turn') {
			turn.sagaHit = true
			return this.onWrong(null) // the title is out, so this ends the guessing with the saga point
		}
		// A rebound team or a thief: the saga point and no penalty, and with the title out the team in turn places
		const actor = s.teams[s.actor]
		this.award(actor, POINTS.saga)
		this.log(`${actor.name} acierta la saga: +${POINTS.saga}.`, 'good')
		return this.toPlace(s.owner, 'turn')
	}

	// ── Clocks ──────────────────────────────────────────────────────────────────
	// The team in turn's clock is the hidden poster's reveal or the time to answer; the rebound team
	// and a thief get a guest clock with half the time. `timer` is whichever is counting now, for the
	// bar and the ticking; `unveil` is how far the poster has revealed itself, which outlives its clock.

	private elapsed(clock: Clock) {
		return Math.min(clock.total, clock.base + (clock.since == null ? 0 : this.deps.now() - clock.since))
	}

	private showClock(clock: Clock) {
		const state = { total: clock.total, elapsed: this.elapsed(clock), running: clock.since != null }
		this.snap.timer = state
		if (clock.reveals) this.snap.unveil = { ...state }
	}

	/** Shows the clock full and starts it once the curtain is open */
	private leadIn(turn: Turn) {
		const clock = turn.clock!
		this.showClock(clock)
		void this.deps.sleep(POSTER_LEAD_MS).then(() => {
			const s = this.snap
			clock.ready = true
			// Not if the turn moved on, or a team already claimed or stole it during the countdown
			// Nor during a moviola: it starts the clock itself when it ends
			if (this.current !== turn || s.phase !== 'guess' || s.kind !== 'turn' || s.guess?.claimed || s.guess?.hinting || clock.run > 0) return
			this.startClock(turn, clock)
			this.emit()
		})
	}

	private startClock(turn: Turn, clock: Clock) {
		if (clock.since != null) return
		if (clock.base >= clock.total) {
			// It ran out while stopped, e.g. a steal landed just after the deadline: time is up now
			void Promise.resolve().then(() => {
				const s = this.snap
				if (this.current === turn && s.phase === 'guess' && (clock === turn.clock) === (s.kind === 'turn')) void this.timeUp(turn, clock)
			})
			return
		}
		clock.since = this.deps.now()
		this.showClock(clock)
		void this.tickClock(turn, clock, ++clock.run)
	}

	private stopClock(turn: Turn, clock: Clock | null) {
		if (!clock || clock.since == null) return
		clock.base = this.elapsed(clock)
		clock.since = null
		clock.run++ // the pending tick wakes up to a newer run and stops
		this.showClock(clock)
		if (!clock.reveals) return
		// The poster's value follows the time on its clock, even when its tick is running late
		turn.opened = clock.base >= POSTER_STEP_MS
		turn.hintUsed = clock.base >= 2 * POSTER_STEP_MS
		this.showClue()
		if (this.snap.guess) this.refreshFlags()
	}

	/** Whoever is answering now: the team in turn, or the rebound team or thief */
	private stopActiveClock(turn: Turn) {
		this.stopClock(turn, this.snap.kind === 'turn' ? turn.clock : turn.guest)
	}

	/** Half the time to answer for the rebound team or a thief; none with «Sin límite» */
	private startGuestClock(turn: Turn) {
		this.endGuestClock(turn)
		const ms = (this.snap.opts.answerTime ?? 0) * 500
		if (!ms) {
			this.snap.timer = undefined
			return
		}
		turn.guest = { ...newClock(ms, false), ready: true }
		this.startClock(turn, turn.guest)
	}

	private endGuestClock(turn: Turn) {
		if (turn.guest) {
			turn.guest.since = null
			turn.guest.run++
		}
		turn.guest = null
		this.snap.timer = turn.clock ? { total: turn.clock.total, elapsed: this.elapsed(turn.clock), running: turn.clock.since != null } : undefined
	}

	/** Wakes when time is up, and on the hidden poster at each step too: its value drops 3 → 2 → 1 */
	private async tickClock(turn: Turn, clock: Clock, run: number) {
		for (;;) {
			const before = this.elapsed(clock)
			const due = clock.reveals ? Math.min(clock.total, (Math.floor(before / POSTER_STEP_MS) + 1) * POSTER_STEP_MS) : clock.total
			await this.deps.sleep(due - before)
			const placing = clock === turn.placeClock
			if (this.current !== turn || clock.run !== run || this.snap.phase !== (placing ? 'place' : 'guess')) return
			// A guessing clock only counts while its team is the one answering
			if (!placing && (clock === turn.clock) !== (this.snap.kind === 'turn')) return
			// A typed title is being checked: let that answer land before time can run out
			if (turn.busy) {
				await this.deps.sleep(BUSY_RETRY_MS)
				continue
			}
			const now = this.elapsed(clock)
			if (now < due) continue // woke early: sleep the rest
			if (now >= clock.total) return this.timeUp(turn, clock)
			turn.opened = now >= POSTER_STEP_MS
			turn.hintUsed = now >= 2 * POSTER_STEP_MS
			this.showClue()
			this.showClock(clock)
			this.refreshFlags()
			this.emit()
		}
	}

	/**
	 * Nobody answered in time: for the team in turn it is «No lo sé», for a rebound «Paso», and a
	 * thief fails its steal. After the poster, whoever comes next sees all of it.
	 */
	private timeUp(turn: Turn, clock: Clock) {
		this.stopClock(turn, clock)
		if (clock === turn.placeClock) return this.skipPlace() // «No lo sé» on the timeline
		if (clock.reveals) {
			turn.opened = true
			turn.hintUsed = true
			this.showClue()
		}
		return this.onWrong(null)
	}

	// ── Línea de tiempo ─────────────────────────────────────────────────────────

	private toPlace(teamId: number, kind: ActorKind) {
		const s = this.snap
		const turn = this.current!
		this.stopClock(turn, turn.clock) // typing the right title doesn't need «¡Para!» first
		this.endGuestClock(turn)
		s.timer = undefined
		s.phase = 'place'
		s.guess = undefined
		s.trailer = undefined
		this.setActor(teamId, kind)
		const last = this.current!.log.at(-1)
		const help =
			kind === 'stealLine' ? `Colocadla en vuestra línea: +${POINTS.placed} si encaja, ${POINTS.stealPenalty} si no. «No lo sé» no resta.`
			: kind === 'lineRebound' ? `Rebote de línea: si encaja en la vuestra, os la quedáis y +${POINTS.placed}. Fallar no resta.`
			: `Colocadla en vuestra línea de tiempo por año de estreno: +${POINTS.placed} si encaja, ${POINTS.misplaced} si no. «No lo sé» no resta.`
		// The guessing is over, so the title can be said; the year is what the timeline is about
		s.place = { msg: last?.text ?? '', tone: last?.tone ?? 'info', help, line: lineItems(s.teams[teamId].timeline), title: turn.movie.title }
		this.startPlaceClock(turn, kind)
		this.emit()
	}

	/** The time chosen for answering, or half for a line rebound; nothing with «Sin límite» */
	private startPlaceClock(turn: Turn, kind: ActorKind) {
		this.endPlaceClock(turn)
		const ms = (this.snap.opts.answerTime ?? 0) * (kind === 'lineRebound' ? 500 : 1000)
		if (!ms) return
		turn.placeClock = { ...newClock(ms, false), ready: true }
		this.startClock(turn, turn.placeClock)
	}

	private endPlaceClock(turn: Turn) {
		if (turn.placeClock) {
			turn.placeClock.since = null
			turn.placeClock.run++
		}
		turn.placeClock = null
		this.snap.timer = undefined
	}

	private aim(slot: number) {
		const place = this.snap.place!
		if (place.aim === slot) return // a mashed button shouldn't republish the snapshot
		if (!place.line.some((item) => 'slot' in item && item.slot === slot)) return // only gaps on offer
		place.aim = slot
		this.emit()
	}

	private place(slot: number) {
		const s = this.snap
		const turn = this.current!
		if (slot < 0 || slot > s.teams[s.actor].timeline.length) return
		this.endPlaceClock(turn)
		const team = s.teams[s.actor]
		const year = turn.movie.year
		const before = team.timeline[slot - 1]
		const after = team.timeline[slot]
		if (slot < 0 || slot > team.timeline.length) return
		const fits = (!before || before.year <= year) && (!after || year <= after.year)
		if (fits) team.timeline.splice(slot, 0, toCard(turn.movie))

		if (s.kind === 'turn') {
			this.award(team, turn.ownerPoints + (fits ? POINTS.placed : POINTS.misplaced))
			this.log(fits ? `${team.name} la coloca bien: +${POINTS.placed} y se la queda.` : `${team.name} la coloca mal: ${POINTS.misplaced}.`, fits ? 'good' : 'bad')
		} else if (s.kind === 'stealLine') {
			this.award(team, fits ? POINTS.placed : POINTS.stealPenalty)
			this.log(fits ? `${team.name} la coloca bien: +${POINTS.placed}.` : `${team.name} la coloca mal: ${POINTS.stealPenalty}.`, fits ? 'good' : 'bad')
		} else {
			if (fits) this.award(team, POINTS.placed)
			this.log(fits ? `Rebote de línea: ${team.name} se la queda, +${POINTS.placed}.` : `${team.name} tampoco acierta el hueco.`, fits ? 'good' : 'bad')
		}
		this.fx(fits ? 'placed' : 'misplaced', team.id)
		if (fits) return this.reveal()
		this.missedLine(team.id)
	}

	/** «No lo sé» on the timeline: no points for the gap, but the line rebounds as after a wrong one */
	private skipPlace() {
		const s = this.snap
		const team = s.teams[s.actor]
		this.endPlaceClock(this.current!)
		if (s.kind === 'turn') this.award(team, this.current!.ownerPoints) // the movie points are still earned
		this.log(`${team.name} no la coloca.`, 'info')
		this.missedLine(team.id)
	}

	/** The card didn't go in: the next team may try it on its own line, once */
	private missedLine(teamId: number) {
		const s = this.snap
		const canRebound = s.kind !== 'lineRebound' && s.opts.lineRebound && s.teams.length > 1
		if (!canRebound) return this.reveal()
		if (this.severalRivals()) return this.offerRebound('lineRebound', teamId)
		this.giveLineRebound(this.nextTeam(teamId))
	}

	private reveal() {
		const s = this.snap
		const { movie, main, pos, log } = this.current!
		s.phase = 'reveal'
		s.place = undefined
		s.timer = undefined
		s.actor = s.owner
		s.kind = 'turn'
		s.clue = undefined
		s.frame = { path: main, zoomed: false, pos, n: ++this.frameId }
		s.reveal = { title: movie.title, year: movie.year, poster: movie.poster, saga: movie.saga?.name, log, last: s.turn + 1 >= s.opts.rounds * s.teams.length }
		this.emit()
	}

	private next() {
		const s = this.snap
		s.turn++
		if (s.turn >= s.opts.rounds * s.teams.length) {
			Object.assign(s, { phase: 'end', frame: undefined, clue: undefined, reveal: undefined })
			this.current = null
			this.fx('end')
			return this.emit()
		}
		if (s.teams.length < 2) return this.startTurn()
		Object.assign(s, { phase: 'pass', owner: s.turn % s.teams.length, kind: 'turn', frame: undefined, clue: undefined, reveal: undefined })
		s.actor = s.owner
		this.current = null
		this.emit()
	}

	// ── Mazo ────────────────────────────────────────────────────────────────────

	/** Añade al mazo una página de películas conocidas de cada categoría elegida */
	private async refill() {
		const { tmdb, random } = this.deps
		for (const deck of shuffle(this.decks.filter((d) => !d.empty), random)) {
			const base = {
				language: 'es-ES', include_adult: false, sort_by: 'vote_count.desc', 'vote_count.gte': deck.minVotes,
				// Missing counts as on: a game saved before the option existed should leave shorts out too
				...(this.snap.opts.noShorts !== false ? { 'with_runtime.gte': 30 } : {}),
				...deck.params,
			}
			if (!deck.pagesLeft) {
				const first = await tmdb('/discover/movie', { ...base, page: 1 })
				if (!first.total_results) { deck.empty = true; continue }
				deck.pagesLeft = shuffle(Array.from({ length: Math.min(first.total_pages || 1, this.snap.opts.depth) }, (_, i) => i + 1), random)
			}
			const pages = this.decks.length > 1 ? 1 : 2
			for (let n = 0; n < pages && deck.pagesLeft.length; n++) {
				const data = await tmdb('/discover/movie', { ...base, page: deck.pagesLeft.pop()! })
				for (const m of data.results ?? []) {
					if (!m.backdrop_path || !m.release_date || this.seen.has(m.id)) continue
					this.seen.add(m.id)
					const movie = { id: m.id, title: m.title, original: m.original_title, year: Number(m.release_date.slice(0, 4)), poster: m.poster_path ?? undefined, backdrop: m.backdrop_path }
					;(this.deps.played.has(m.id) ? this.replays : this.pool).push(movie)
				}
			}
			if (!deck.pagesLeft.length) deck.empty = true
		}
		shuffle(this.pool, random)
		shuffle(this.replays, random)
	}

	private async draw(): Promise<Movie> {
		// A page can bring only played movies, so keep fetching: up to a few pages while a replay is
		// available, and for as long as it takes when there is nothing at all to show
		for (let refills = 0; this.pool.length < 2 && this.decks.some((d) => !d.empty); refills++) {
			if (refills >= REFILLS_PER_DRAW && this.pool.length + this.replays.length > 0) break
			await this.refill()
		}
		const movie = this.pool.pop() ?? this.replays.pop()
		if (!movie) throw new Error(this.seen.size ? 'Se han acabado las películas de estas categorías.' : 'No hay películas suficientes en las categorías elegidas.')
		this.deps.played.add(movie.id)
		return movie
	}

	/** Ficha (para la saga) e imágenes en una llamada. Solo fotogramas sin texto. */
	private async loadFrames(movie: Movie) {
		let paths: string[] = []
		let detail: any
		try {
			// The credits come along for the quiz clues, in the same call
			detail = await this.deps.tmdb(`/movie/${movie.id}`, { language: 'es-ES', append_to_response: 'images,credits', include_image_language: 'null' })
			paths = (detail.images?.backdrops ?? []).filter((b: any) => !b.iso_639_1).map((b: any) => b.file_path)
			const collection = detail.belongs_to_collection
			movie.saga = collection ? { id: collection.id, name: collection.name } : null
		} catch {
			// sin ficha seguimos con el fotograma principal
		}
		// El fotograma principal de TMDB suele ser el más icónico: se evita si hay alternativas
		const alternatives = paths.filter((p) => p !== movie.backdrop)
		if (alternatives.length >= 2) paths = alternatives
		if (!paths.length) paths = [movie.backdrop]
		shuffle(paths, this.deps.random)
		return { main: paths[0], extra: paths.slice(1, 6), detail }
	}

	/** One of the chosen clue kinds that this film has material for; null means the frame */
	private pickClue(detail: unknown, movie: Movie): Clue[] | null {
		const chosen = this.snap.opts.clues?.length ? this.snap.opts.clues : ['frame' as const]
		const options: { kind: ClueKind; clue: Clue[] | null }[] = []
		for (const kind of chosen) {
			const clue = kind === 'frame' ? null : buildClue(kind, detail, movie)
			if (kind === 'frame' || clue) options.push({ kind, clue })
		}
		// With nothing to choose from there is no draw, so a frames-only game uses no extra randomness
		if (options.length < 2) return options[0]?.clue ?? null
		return pickWeighted(options, (option) => CLUE_WEIGHTS[option.kind], this.deps.random()).clue
	}

	// ── Utilidades de estado ────────────────────────────────────────────────────

	private nextTeam(id: number) {
		return (id + 1) % this.snap.teams.length
	}

	private setActor(teamId: number, kind: ActorKind) {
		this.snap.actor = teamId
		this.snap.kind = kind
	}

	/** Puts this turn's clue on screen at the level the helps used so far allow */
	private showClue() {
		const turn = this.current!
		if (!turn.clue) return this.showMainFrame()
		this.snap.clue = turn.clue[turn.hintUsed ? 2 : turn.opened ? 1 : 0]
	}

	private showMainFrame() {
		const turn = this.current!
		this.snap.frame = { path: turn.main, zoomed: this.snap.opts.zoom && !turn.opened, pos: turn.pos, n: ++this.frameId }
	}

	private setGuess(msg: string, triesLeft: number, hinting = false) {
		this.snap.guess = { msg, triesLeft, hinting, canHint: false, canOpen: false, stealable: false, answer: undefined }
		this.refreshFlags()
	}

	/** Qué botones tienen sentido ahora mismo */
	private refreshFlags() {
		const s = this.snap
		const turn = this.current!
		const g = s.guess!
		const ownersMove = s.kind === 'turn' && !g.hinting && !g.answer && !g.claimed
		const timed = !!turn.clock?.reveals // time gives the clues on the hidden poster
		g.canHint = ownersMove && !timed && !turn.hintUsed && (!!turn.clue || s.opts.trailer || turn.extra.length > 0 || s.opts.zoom)
		g.canOpen = ownersMove && !timed && (!!turn.clue || s.opts.zoom) && !turn.opened && !turn.hintUsed
		g.stealable = ownersMove && s.opts.steal && s.teams.length > 1 && !turn.clock?.held
		g.worth = s.kind === 'rebound' ? POINTS.rebound : this.filmValue()
	}

	private award(team: Team, points: number) {
		if (!points) return
		team.score += points
		this.fx('score', team.id, signed(points))
	}

	private log(text: string, tone: Tone) {
		this.current!.log.push({ text, tone })
	}

	/** Los efectos se acumulan y viajan juntos en la siguiente instantánea */
	private fx(kind: Fx['kind'], team?: number, text?: string) {
		this.pendingFx.push({ id: ++this.fxId, kind, team, text })
	}

	private fail(message: string) {
		this.snap.error = message
		this.emit()
	}

	private emit() {
		this.snap.v++
		if (this.pendingFx.length) this.snap.fx = this.pendingFx
		this.pendingFx = []
		this.deps.onChange(structuredClone(this.snap))
	}
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const toCard = (movie: Card): Card => ({ year: movie.year, title: movie.title })
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Algo ha fallado al hablar con TMDB.')

function shuffle<T>(items: T[], random: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[items[i], items[j]] = [items[j], items[i]]
	}
	return items
}

/** Cartas y huecos de una línea. Entre dos cartas del mismo año no se ofrece hueco. */
export function lineItems(timeline: Card[]): LineItem[] {
	const items: LineItem[] = []
	for (let slot = 0; slot <= timeline.length; slot++) {
		const before = timeline[slot - 1]
		const after = timeline[slot]
		if (!(before && after && before.year === after.year)) {
			const label = !before ? (after ? `Antes de ${after.year}` : 'Aquí') : !after ? `Después de ${before.year}` : `Entre ${before.year} y ${after.year}`
			items.push({ slot, label })
		}
		if (after) items.push({ card: after })
	}
	return items
}
