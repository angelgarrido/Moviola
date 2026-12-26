import { describe, expect, it } from 'vitest'
import { CLUE_KINDS, buildClue, firstSentence, maskTitle } from '../clues'

const movie = { title: 'El Faro Rojo', original: 'The Red Lighthouse' }
const cast = ['Ana Uno', 'Luis Dos', 'Eva Tres', 'Iker Cuatro', 'Noa Cinco', 'Pau Seis', 'Mar Siete'].map((name, order) => ({ name, order, profile_path: `/p${order}.jpg` }))
const detail = {
	tagline: 'Nadie vuelve de El Faro Rojo.',
	overview: 'Un farero llega a El Faro Rojo en pleno invierno. Allí descubre que la luz esconde un secreto que nadie del pueblo quiere contar, y que The Red Lighthouse fue su nombre en los mapas antiguos.',
	genres: [{ name: 'Misterio' }, { name: 'Drama' }, { name: 'Terror' }],
	credits: { cast },
	images: { posters: [{ file_path: '/con-titulo.jpg', iso_639_1: 'es' }, { file_path: '/limpio.jpg', iso_639_1: null }] },
}

describe('maskTitle', () => {
	it.each([
		['Nadie vuelve de El Faro Rojo.', 'Nadie vuelve de ███.'],
		['EL FARO ROJO, la leyenda', '███, la leyenda'],
		['Conocida como The Red Lighthouse fuera de España', 'Conocida como ███ fuera de España'],
		['Sin mención alguna', 'Sin mención alguna'],
	])('hides the title in «%s»', (text, expected) => {
		expect(maskTitle(text, [movie.title, movie.original])).toBe(expected)
	})

	it('does not hide a short title inside a longer word', () => {
		expect(maskTitle('Subieron y Up empezó', ['Up'])).toBe('Subieron y ███ empezó')
		expect(maskTitle('Un grupo de amigos', ['Up'])).toBe('Un grupo de amigos')
	})

	it('copes with punctuation in the title and with empty titles', () => {
		expect(maskTitle('Vuelve ¿Qué pasa (ahora)? al cine', ['¿Qué pasa (ahora)?', ''])).toBe('Vuelve ███ al cine')
	})
})

describe('firstSentence', () => {
	it.each([
		['Primera frase. Segunda frase.', 'Primera frase.'],
		['¿Quién fue? Nadie lo sabe.', '¿Quién fue?'],
		['Solo una frase sin punto', 'Solo una frase sin punto'],
	])('takes the first sentence of «%s»', (text, expected) => {
		expect(firstSentence(text)).toBe(expected)
	})
})

describe('buildClue', () => {
	it('gives three levels for every kind, from hardest to easiest', () => {
		for (const { id } of CLUE_KINDS.filter((kind) => kind.id !== 'frame')) {
			const levels = buildClue(id, detail, movie)
			expect(levels, id).toHaveLength(3)
			expect(levels!.every((level) => level.kind === id)).toBe(true)
		}
	})

	it.each(CLUE_KINDS.filter((kind) => kind.id !== 'frame').map((kind) => kind.id))('never shows the title in a %s clue', (kind) => {
		const text = JSON.stringify(buildClue(kind, detail, movie))
		expect(text).not.toContain('El Faro Rojo')
		expect(text).not.toContain('The Red Lighthouse')
	})

	it('uses a poster without text and clears the blur step by step', () => {
		expect(buildClue('poster', detail, movie)).toEqual([
			{ kind: 'poster', path: '/limpio.jpg', blur: 2 },
			{ kind: 'poster', path: '/limpio.jpg', blur: 1 },
			{ kind: 'poster', path: '/limpio.jpg', blur: 0 },
		])
	})

	it('shows the cast from the supporting actors up to the lead', () => {
		const levels = buildClue('cast', detail, movie) as { people: { name: string }[] }[]
		const names = levels.map((level) => level.people.map((person) => person.name))
		expect(names[0]).toEqual(['Iker Cuatro', 'Noa Cinco', 'Pau Seis'])
		expect(names[1]).toEqual(['Luis Dos', 'Eva Tres', 'Iker Cuatro', 'Noa Cinco', 'Pau Seis'])
		expect(names[2]).toEqual(['Ana Uno', 'Luis Dos', 'Eva Tres', 'Iker Cuatro', 'Noa Cinco', 'Pau Seis'])
	})

	it('adds the genres and then the lead to the tagline', () => {
		expect(buildClue('tagline', detail, movie)).toEqual([
			{ kind: 'tagline', text: 'Nadie vuelve de ███.', extra: [] },
			{ kind: 'tagline', text: 'Nadie vuelve de ███.', extra: ['Misterio, Drama'] },
			{ kind: 'tagline', text: 'Nadie vuelve de ███.', extra: ['Misterio, Drama', 'Con Ana Uno'] },
		])
	})

	it('starts the synopsis with one sentence and then shows it whole', () => {
		const levels = buildClue('synopsis', detail, movie) as { text: string; extra: string[] }[]
		expect(levels[0]).toEqual({ kind: 'synopsis', text: 'Un farero llega a ███ en pleno invierno.', extra: [] })
		expect(levels[1].text).toContain('un secreto que nadie del pueblo quiere contar')
		expect(levels[1].extra).toEqual([])
		expect(levels[2].extra).toEqual(['Misterio, Drama', 'Con Ana Uno'])
	})

	it.each([
		['poster', { ...detail, images: { posters: [{ file_path: '/con-titulo.jpg', iso_639_1: 'es' }] } }],
		['poster', { ...detail, images: undefined }],
		['cast', { ...detail, credits: { cast: cast.slice(0, 5) } }],
		['tagline', { ...detail, tagline: '  ' }],
		['synopsis', { ...detail, overview: 'Demasiado corta.' }],
		['frame', detail],
	] as const)('gives no %s clue when the film lacks the material', (kind, lacking) => {
		expect(buildClue(kind, lacking, movie)).toBeNull()
	})

	it('gives no clue at all for a film with no details', () => {
		for (const { id } of CLUE_KINDS) expect(buildClue(id, undefined, movie)).toBeNull()
	})
})
