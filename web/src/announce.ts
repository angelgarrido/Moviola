// What the announcer card says about the last change. A change can bring several effects (a fail,
// its points and the rebound that follows); the card tells them as one moment, so the room reads
// a single message instead of several competing ones.
import type { Fx, Snapshot, Tone } from './types'

export type AnnouncedKind = Exclude<Fx['kind'], 'score'>

export interface Announcement {
	/** The effect that drives the card; also the seed for its variants */
	id: number
	kind: AnnouncedKind
	headline: string
	detail: string
	team?: number
	tone: Tone
	/** Big enough for the full-screen flash: kept for a few moments so it keeps meaning something */
	big: boolean
}

/** Several per moment so the game doesn't repeat itself; picked by effect id, the same on every device */
export const HEADLINES: Record<AnnouncedKind, string[]> = {
	correct: ['¡Acierto!', '¡Clavada!', '¡Premio!', '¡De cine!'],
	wrong: ['¡Fallo!', '¡Ay, no!', '¡Frío, frío!', '¡Corten!'],
	placed: ['¡En su sitio!', '¡Bien colocada!', '¡Año clavado!'],
	misplaced: ['¡Fuera de sitio!', '¡Año equivocado!', '¡Se ha colado!'],
	steal: ['¡Robo!'],
	rebound: ['¡Rebote!'],
	end: ['¡Fin!'],
}

/** When one change brings several, the most important one leads the card */
const PRIORITY: AnnouncedKind[] = ['end', 'steal', 'correct', 'placed', 'misplaced', 'wrong', 'rebound']
const TONE: Record<AnnouncedKind, Tone> = { correct: 'good', placed: 'good', end: 'good', wrong: 'bad', misplaced: 'bad', steal: 'info', rebound: 'info' }
const BIG = new Set<AnnouncedKind>(['correct', 'steal', 'end'])

export function announce(s: Snapshot, effects: Fx[]): Announcement | null {
	const lead = PRIORITY.map((kind) => effects.find((fx) => fx.kind === kind)).find((fx) => fx != null)
	if (!lead) return null
	const kind = lead.kind as AnnouncedKind
	const variants = HEADLINES[kind]
	const headline = kind === 'steal' || kind === 'rebound' ? (lead.text ?? variants[0]) : variants[lead.id % variants.length]
	return { id: lead.id, kind, headline, detail: detailOf(s, effects, lead), team: lead.team, tone: TONE[kind], big: BIG.has(kind) }
}

function detailOf(s: Snapshot, effects: Fx[], lead: Fx): string {
	const name = (id: number | undefined) => (id != null ? s.teams[id]?.name : undefined) ?? ''
	if (lead.kind === 'end') return winnerOf(s)
	if (lead.kind === 'steal') return `${name(lead.team)} roba a ${name(s.owner)}`
	if (lead.kind === 'rebound') return `para ${name(lead.team)}`
	const points = effects.filter((fx) => fx.kind === 'score' && fx.team === lead.team).map((fx) => fx.text ?? '')
	const rebound = effects.find((fx) => fx.kind === 'rebound')
	const parts = [name(lead.team), ...points]
	if (rebound) parts.push(`Rebote para ${name(rebound.team)}`)
	return parts.filter(Boolean).join(' · ')
}

/** Same order as the end screen: points first, then the longer timeline */
function winnerOf(s: Snapshot): string {
	const [first, second] = [...s.teams].sort((a, b) => b.score - a.score || b.timeline.length - a.timeline.length)
	const tie = second && first.score === second.score && first.timeline.length === second.timeline.length
	return tie ? '¡Empate!' : `Gana ${first.name}`
}
