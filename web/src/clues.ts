// Quiz clues: other ways to guess the film besides a frame. Each one is built from the film's
// TMDB details and has three levels, from hardest to easiest, worth 3, 2 and 1 points like the
// frame, its wider shot and the moviola. Pure: no DOM, no network, no randomness.
import type { Clue, ClueKind } from './types'

export const CLUE_KINDS: { id: ClueKind; name: string }[] = [
	{ id: 'frame', name: 'Fotograma' },
	{ id: 'poster', name: 'Póster oculto' },
	{ id: 'cast', name: 'Reparto' },
	{ id: 'characters', name: 'Personajes' },
	{ id: 'synopsis', name: 'Sinopsis' },
]

/** How often each kind comes up when chosen: the pictures are the heart of the game */
export const CLUE_WEIGHTS: Record<ClueKind, number> = { frame: 3, poster: 3, cast: 1, characters: 1, synopsis: 1 }

/** One of `items` by weight, for a draw `r` in [0, 1) */
export function pickWeighted<T>(items: T[], weight: (item: T) => number, r: number): T {
	const total = items.reduce((sum, item) => sum + weight(item), 0)
	let point = r * total
	for (const item of items) {
		point -= weight(item)
		if (point < 0) return item
	}
	return items[items.length - 1]
}

const MASK = '███'
const CAST_SIZE = 6
/** A shorter overview is usually a placeholder and gives nothing to guess from */
const MIN_SYNOPSIS_LENGTH = 80
const GENRES_SHOWN = 2
const ANIMATION_GENRE = 16
/** Two supporting characters to start with and the lead for the last level */
const CHARACTERS_SHOWN = 3
/** «(voice)», «(uncredited)», «(archive footage)»…: credit notes, not part of the character */
const CREDIT_NOTE = /\s*\([^)]*\)/g
const VOICE_NOTE = /\((voice|voz)\)/i
/** People playing themselves: the name says nothing about the film */
const SELF = /^(himself|herself|themselves|self|s[ií] mism[oa]|[ée]l mismo|ella misma)$/iu

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Hides the film's titles in a text. Whole words only, so «Up» does not blank out «grupo». */
export function maskTitle(text: string, titles: (string | undefined)[]): string {
	let masked = text
	for (const title of titles) {
		if (!title?.trim()) continue
		masked = masked.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(title.trim())}(?![\\p{L}\\p{N}])`, 'giu'), MASK)
	}
	return masked
}

export function firstSentence(text: string): string {
	return /^.*?[.!?…](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim()
}

interface Titles {
	title: string
	original?: string
}

/** Extra lines that make a text clue easier: the genres first, then the lead */
function extras(detail: any): string[][] {
	const genres = (detail.genres ?? []).map((genre: any) => genre.name).filter(Boolean).slice(0, GENRES_SHOWN).join(', ')
	const lead = billedCast(detail)[0]?.name
	const withGenres = genres ? [genres] : []
	return [[], withGenres, lead ? [...withGenres, `Con ${lead}`] : withGenres]
}

function billedCast(detail: any): { name: string; photo?: string; character: string }[] {
	return [...(detail.credits?.cast ?? [])]
		.filter((person: any) => person.name)
		.sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
		.map((person: any) => ({ name: person.name, photo: person.profile_path ?? undefined, character: String(person.character ?? '') }))
}

/** Characters worth showing, by billing: without credit notes, self-references, repeats or bare titles */
function usableCharacters(detail: any, titles: (string | undefined)[]): string[] {
	const names: string[] = []
	for (const { character } of billedCast(detail)) {
		const name = maskTitle(character.replace(CREDIT_NOTE, '').trim(), titles)
		if (!name || name === MASK || SELF.test(name) || names.includes(name)) continue
		names.push(name)
	}
	return names
}

/** «Años 80» in the twentieth century; from 2000 the decade needs all four digits to be clear */
function decade(releaseDate: unknown): string | undefined {
	const year = Number(String(releaseDate ?? '').slice(0, 4))
	if (!year) return undefined
	const start = year - (year % 10)
	return `Años ${start < 2000 ? String(start).slice(2) : start}`
}

function directedBy(detail: any): string | undefined {
	const directors = (detail.credits?.crew ?? []).filter((person: any) => person.job === 'Director' && person.name).map((person: any) => person.name)
	const unique = [...new Set<string>(directors)]
	if (!unique.length) return undefined
	return `Dirigida por ${unique.length > 1 ? `${unique.slice(0, -1).join(', ')} y ${unique.at(-1)}` : unique[0]}`
}

/**
 * The three levels of a clue for this film, or null when the film lacks the material (no poster
 * without text, a short cast, too few characters…) and when `kind` is the frame, which the engine handles.
 */
export function buildClue(kind: ClueKind, detail: any, movie: Titles): Clue[] | null {
	if (!detail) return null
	const titles = [movie.title, movie.original]
	if (kind === 'poster') {
		// Posters tagged with a language carry the title in print
		const path = (detail.images?.posters ?? []).find((poster: any) => !poster.iso_639_1)?.file_path
		return path ? [2, 1, 0].map((blur) => ({ kind, path, blur })) : null
	}
	if (kind === 'cast') {
		const cast = billedCast(detail).slice(0, CAST_SIZE)
		if (cast.length < CAST_SIZE) return null
		// Players looking at a face should know it is only a voice in the film
		const animated = (detail.genres ?? []).some((genre: any) => genre.id === ANIMATION_GENRE)
		const people = cast.map(({ name, photo, character }) => ({ name, photo, ...(animated || VOICE_NOTE.test(character) ? { voice: true } : {}) }))
		return [3, 1, 0].map((from) => ({ kind, people: people.slice(from) }))
	}
	if (kind === 'characters') {
		const characters = usableCharacters(detail, titles).slice(0, CHARACTERS_SHOWN)
		const extra = [decade(detail.release_date), directedBy(detail)].filter((line): line is string => Boolean(line))
		if (characters.length < CHARACTERS_SHOWN || !extra.length) return null
		const [lead, ...supporting] = characters
		return [
			{ kind, names: supporting, extra: [] },
			{ kind, names: supporting, extra },
			{ kind, names: [lead, ...supporting], extra },
		]
	}
	if (kind === 'synopsis') {
		const overview = String(detail.overview ?? '').trim()
		if (overview.length < MIN_SYNOPSIS_LENGTH) return null
		const text = maskTitle(overview, titles)
		const [, , easiest] = extras(detail)
		return [
			{ kind, text: firstSentence(text), extra: [] },
			{ kind, text, extra: [] },
			{ kind, text, extra: easiest },
		]
	}
	return null
}
