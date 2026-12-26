// Quiz clues: other ways to guess the film besides a frame. Each one is built from the film's
// TMDB details and has three levels, from hardest to easiest, worth 3, 2 and 1 points like the
// frame, its wider shot and the moviola. Pure: no DOM, no network, no randomness.
import type { Clue, ClueKind } from './types'

export const CLUE_KINDS: { id: ClueKind; name: string }[] = [
	{ id: 'frame', name: 'Fotograma' },
	{ id: 'poster', name: 'Póster oculto' },
	{ id: 'cast', name: 'Reparto' },
	{ id: 'tagline', name: 'Eslogan' },
	{ id: 'synopsis', name: 'Sinopsis' },
]

const MASK = '███'
const CAST_SIZE = 6
/** A shorter overview is usually a placeholder and gives nothing to guess from */
const MIN_SYNOPSIS_LENGTH = 80
const GENRES_SHOWN = 2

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

function billedCast(detail: any): { name: string; photo?: string }[] {
	return [...(detail.credits?.cast ?? [])]
		.filter((person: any) => person.name)
		.sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
		.map((person: any) => ({ name: person.name, photo: person.profile_path ?? undefined }))
}

/**
 * The three levels of a clue for this film, or null when the film lacks the material (no poster
 * without text, a short cast, no tagline…) and when `kind` is the frame, which the engine handles.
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
		return [3, 1, 0].map((from) => ({ kind, people: cast.slice(from) }))
	}
	if (kind === 'tagline') {
		const text = maskTitle(String(detail.tagline ?? '').trim(), titles)
		return text ? extras(detail).map((extra) => ({ kind, text, extra })) : null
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
