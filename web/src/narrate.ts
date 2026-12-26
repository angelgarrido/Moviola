// Plain words for what is happening, so nobody in the room has to work it out. The TV line is the
// same for everyone; the phone step depends on whose move it is. Pure: reads only the snapshot.
import { POINTS } from './game'
import type { Snapshot, Tone } from './types'

export interface Narration {
	text: string
	tone: Tone
}

const info = (text: string): Narration => ({ text, tone: 'info' })

export function tvLine(s: Snapshot): Narration | null {
	const actor = s.teams[s.actor]?.name ?? ''
	if (s.phase === 'pass') return info(`Le toca a ${actor}: que pulse «¡Acción!»`)
	if (s.phase === 'loading') return info(s.error ? s.error : 'Preparando la película…')
	if (s.phase === 'reveal' && s.reveal) return info(`Era «${s.reveal.title}» (${s.reveal.year})`)
	if (s.phase === 'rebound' && s.offer) {
		return info(s.offer.kind === 'rebound'
			? `¡Rebote! El primer equipo que lo pida se lo lleva · vale ${POINTS.rebound}`
			: `«${s.offer.title ?? ''}» · ¡Rebote de línea! El primer equipo que lo pida la coloca en la suya`)
	}
	if (s.phase === 'place' && s.place) {
		// The movie's result stays up while the card is placed: a fail shouldn't vanish with the card
		const mark = s.place.tone === 'good' ? '✓ ' : s.place.tone === 'bad' ? '✗ ' : ''
		const next = s.kind === 'lineRebound' ? `rebote de línea para ${actor}` : `ahora coloca ${actor}`
		const result = s.place.msg.replace(/\.$/, '') // the log line's period would sit oddly before «·»
		const title = s.place.title ? `«${s.place.title}» · ` : ''
		return { text: `${title}${mark}${result ? `${result} · ` : ''}${next}`, tone: s.place.tone }
	}
	if (s.phase === 'guess' && s.guess) {
		const g = s.guess
		if (g.answer) return info(`«${g.answer.title}»${g.answer.saga ? ` (saga ${g.answer.saga})` : ''} · ¿lo ha dicho bien ${actor}?`)
		if (g.claimed) return info(`¡${actor} lo sabe! Escuchad su respuesta`)
		const worth = g.worth != null ? ` · vale ${g.worth}` : ''
		if (g.hinting) return info(`Moviola en marcha${worth}`)
		if (s.kind === 'rebound') return info(`Rebote para ${actor}${worth}`)
		if (s.kind === 'steal') return info(`¡${actor} roba!${worth} · −${-POINTS.stealPenalty} si falla`)
		return info(`Adivina ${actor}${worth}`)
	}
	return null
}

/** What the phone of `team` should do now; null for a phone that hasn't picked a team */
export function padStep(s: Snapshot, team: number | null): Narration | null {
	if (team == null || !s.teams[team]) return null
	const ours = team === s.actor
	const actor = s.teams[s.actor]?.name ?? ''
	if (s.phase === 'pass') return info(ours ? 'Os toca: pulsad «¡Acción!» cuando estéis listos.' : `Le toca a ${actor}.`)
	if (s.phase === 'rebound' && s.offer) {
		if (team === s.offer.from) return info('El rebote está en juego: a ver quién lo pide.')
		return info(s.offer.kind === 'rebound' ? 'Si la sabéis, pulsad «¡Rebote!»: solo se lo lleva el primero.' : 'Si creéis que encaja en vuestra línea, pulsad «¡Rebote!»: solo el primero.')
	}
	if (s.phase === 'place') return info(ours ? 'Colocad la película en vuestra línea: tocad un hueco y confirmad.' : `${actor} está colocando la película.`)
	if (s.phase !== 'guess' || !s.guess) return null
	const g = s.guess
	if (ours) {
		if (g.answer) return info('Un rival decide si la habéis acertado.')
		if (g.claimed) return info('Decid la película en voz alta. Un rival la destapará.')
		return info(s.opts.aloud
			? 'Os toca. Si la sabéis, pulsad «¡Lo sé!» y decidla en voz alta; si no, «No lo sé».'
			: 'Os toca: escribid el título y elegidlo de la lista.')
	}
	if (g.answer) return info('¿La dijeron bien? Decidid: Acertó, Solo la saga o Falló.')
	if (g.claimed) return info(`Escuchad a ${actor} y, cuando la hayan dicho, pulsad «Destapar».`)
	if (g.stealable && s.teams[team].steals > 0) return info(`Responde ${actor}. Si la sabéis, ¡robad! (−${-POINTS.stealPenalty} si falláis)`)
	return info(`Responde ${actor}. Esperad vuestro turno.`)
}

/**
 * Something for this team's phone to do right now, as a key that stays the same while the moment
 * lasts: the phone buzzes when it changes, not on every snapshot. Null when there is nothing to do.
 */
export function attentionKey(s: Snapshot, team: number | null): string | null {
	if (team == null || !s.teams[team]) return null
	const moment = `${s.turn}:${s.phase}:${s.kind}`
	// A rebound on offer is for every team but the one that missed
	if (s.phase === 'rebound') return s.offer && team !== s.offer.from ? `offer:${s.turn}:${s.offer.kind}` : null
	if (team === s.actor && (s.phase === 'guess' || s.phase === 'place' || s.phase === 'pass')) {
		// Once it has claimed, the team is talking, not reading its phone
		return s.phase === 'guess' && s.guess?.claimed ? null : `act:${moment}`
	}
	// A rival is asked to uncover the answer, and then judge it: one buzz for both
	if (s.phase === 'guess' && s.guess?.claimed && team !== s.actor) return `judge:${moment}`
	return null
}
