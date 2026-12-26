// Contrato entre la pantalla (que ejecuta el juego) y los mandos y espectadores (que lo pintan).

export type Role = 'host' | 'pad' | 'viewer'
/** `rebound`: a rebound is on offer and no team has asked for it yet (only with several rival teams) */
export type Phase = 'lobby' | 'loading' | 'guess' | 'rebound' | 'place' | 'reveal' | 'pass' | 'end'
/** Por qué actúa el equipo que tiene el control ahora mismo */
export type ActorKind = 'turn' | 'rebound' | 'steal' | 'stealLine' | 'lineRebound'
export type Tone = 'good' | 'bad' | 'info'

/** How the film is shown for guessing: the classic frame or one of the quiz clues */
export type PosterEffect = 'blur' | 'pixels' | 'tiles' | 'spotlight'
export type ClueKind = 'frame' | 'poster' | 'cast' | 'characters' | 'synopsis'

/** A quiz clue as everyone sees it. It never carries the title or the year. */
export type Clue =
	| { kind: 'poster'; path: string; /** 2 is the blurriest, 0 almost clear */ blur: number; /** How the timed poster hides itself this turn */ effect?: PosterEffect }
	| { kind: 'cast'; people: { name: string; photo?: string; /** Only a voice in the film: animated, or credited as «(voice)» */ voice?: boolean }[] }
	| { kind: 'characters'; names: string[]; extra: string[] }
	| { kind: 'synopsis'; text: string; extra: string[] }

export interface Card {
	year: number
	title: string
}

export interface Team {
	id: number
	name: string
	color: string
	avatar: string
	score: number
	/** Robos que le quedan en la partida */
	steals: number
	timeline: Card[]
	/** Mandos conectados: si hay alguno, sus controles no salen en la pantalla */
	pads: number
}

export interface Options {
	cats: number[]
	/** Clue kinds in play; each turn uses one of them at random */
	clues: ClueKind[]
	rounds: number
	zoom: boolean
	aloud: boolean
	trailer: boolean
	rebound: boolean
	lineRebound: boolean
	steal: boolean
	stealsPerTeam: number
	/** How many TMDB pages (20 movies each, by vote count) each category draws from: fewer means better-known movies */
	depth: number
	/** Seconds the team in turn has to answer (the rebound team and a thief get half); 0 for no limit */
	answerTime: number
	/** Leaves out movies under 30 minutes, so shorts don't slip into the deck */
	noShorts: boolean
}

export interface LogLine {
	text: string
	tone: Tone
}

/** Un hueco o una carta de la línea de tiempo del equipo que coloca */
export type LineItem = { slot: number; label: string } | { card: Card }

export interface Snapshot {
	/** Sube con cada cambio; los clientes descartan los atrasados */
	v: number
	room: string
	phase: Phase
	opts: Options
	teams: Team[]
	turn: number
	/** Equipo dueño del turno */
	owner: number
	/** Equipo que tiene el control ahora */
	actor: number
	kind: ActorKind
	error?: string
	frame?: { path: string; zoomed: boolean; pos: string; n: number }
	/** Shown instead of the frame on a quiz turn */
	clue?: Clue
	trailer?: { key: string; start: number }
	guess?: {
		msg: string
		triesLeft: number
		canHint: boolean
		canOpen: boolean
		hinting: boolean
		stealable: boolean
		/** What a right answer scores now, so the screens can say what is at stake */
		worth?: number
		/** Voice mode: the acting team said «¡Lo sé!» and is saying the title aloud; a rival uncovers it */
		claimed?: boolean
		/** Voice mode: the title, once a rival has uncovered it so the room can judge the answer */
		answer?: { title: string; saga?: string }
	}
	/**
	 * A rebound up for grabs: any team but `from` may ask for it, and the first one gets it. `title`
	 * comes only with a line rebound, when the guessing is over; the year never does.
	 */
	offer?: { kind: 'rebound' | 'lineRebound'; from: number; title?: string }
	place?: {
		msg: string
		tone: Tone
		help: string
		line: LineItem[]
		/** The gap the placing team is pointing at, so the room can see and argue before it is placed */
		aim?: number
		/** The movie's title, public once the guessing is over; the year stays secret until the reveal */
		title?: string
	}
	/** The clock counting now (the bar and the ticking): the team in turn's, or the rebound's or thief's. Times in ms. */
	timer?: { total: number; elapsed: number; running: boolean }
	/** How far the hidden poster has revealed itself; it stays after its clock, e.g. during a rebound */
	unveil?: { total: number; elapsed: number; running: boolean }
	reveal?: { title: string; year: number; poster?: string; saga?: string; log: LogLine[]; last: boolean }
	/** Efectos del último cambio; cada cliente reproduce una sola vez los que no ha visto */
	fx?: Fx[]
}

/** One-off effect: confetti, the announcer card, points that jump… */
export interface Fx {
	id: number
	/** `correct` and `wrong` are about the movie; `placed` and `misplaced` about the timeline */
	kind: 'correct' | 'wrong' | 'placed' | 'misplaced' | 'know' | 'uncover' | 'steal' | 'rebound' | 'score' | 'end'
	team?: number
	text?: string
}

export type Command =
	| { a: 'guess'; id: number; title: string }
	| { a: 'giveup' }
	| { a: 'hint' }
	| { a: 'open' }
	| { a: 'steal' }
	/** Asks for the rebound on offer; the first team to ask gets it */
	| { a: 'rebound' }
	/** Voice mode: the acting team knows it and says it aloud */
	| { a: 'know' }
	/** Voice mode: a rival puts the title on screen to judge the answer */
	| { a: 'uncover' }
	/** Voice mode: a rival's verdict on the answer it just heard */
	| { a: 'judge'; v: 'right' | 'wrong' | 'saga' }
	/** «No lo sé» on the timeline: the team doesn't place the card */
	| { a: 'skip' }
	| { a: 'aim'; i: number }
	| { a: 'slot'; i: number }
	| { a: 'next' }
	| { a: 'ready' }
	/** Lobby only: a controller renames its own team */
	| { a: 'rename'; name: string }

/** Lo que viaja de un mando a la pantalla */
export type PadMessage =
	| { t: 'hello'; pad: string; team: number | null; /** A friendly name for the TV's join bubble (untrusted) */ device?: string }
	| { t: 'cmd'; pad: string; team: number; cmd: Command }
	/** From the team picker, before the phone belongs to any team, so it cannot be a team's `Command` */
	| { t: 'addTeam'; pad: string }

export type Tmdb = (path: string, params?: Record<string, string | number | boolean>) => Promise<any>
