import { describe, expect, it } from 'vitest'
import { CLUE_KINDS, CLUE_WEIGHTS, buildClue, firstSentence, maskTitle, pickWeighted } from '../clues'

const movie = { title: 'El Faro Rojo', original: 'The Red Lighthouse' }
const characters = ['Marina Vega', 'Himself', 'El farero de El Faro Rojo', 'Tomás Llor (uncredited)', 'Sí mismo', '', 'Doctora Paz']
const cast = ['Ana Uno', 'Luis Dos', 'Eva Tres', 'Iker Cuatro', 'Noa Cinco', 'Pau Seis', 'Mar Siete'].map((name, order) => ({ name, order, character: characters[order], profile_path: `/p${order}.jpg` }))
const crew = [{ name: 'Rita Guion', job: 'Screenplay' }, { name: 'Lola Mar', job: 'Director' }]
const detail = {
	release_date: '1987-03-12',
	overview: 'Un farero llega a El Faro Rojo en pleno invierno. Allí descubre que la luz esconde un secreto que nadie del pueblo quiere contar, y que The Red Lighthouse fue su nombre en los mapas antiguos.',
	genres: [{ id: 9648, name: 'Misterio' }, { name: 'Drama' }, { name: 'Terror' }],
	credits: { cast, crew },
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

	it('marks the roles tagged as a voice in the cast', () => {
		const voiced = cast.map((person, order) => ({ ...person, character: order === 3 ? 'Ratón (voice)' : order === 4 ? 'Gata (voz)' : person.character }))
		const [, , easiest] = buildClue('cast', { ...detail, credits: { cast: voiced } }, movie) as { people: { name: string; voice?: boolean }[] }[]
		expect(easiest.people.filter((person) => person.voice).map((person) => person.name)).toEqual(['Iker Cuatro', 'Noa Cinco'])
	})

	it('marks every voice in an animated film', () => {
		const animated = { ...detail, genres: [{ id: 16, name: 'Animación' }] }
		const [, , easiest] = buildClue('cast', animated, movie) as { people: { voice?: boolean }[] }[]
		expect(easiest.people.every((person) => person.voice === true)).toBe(true)
	})

	it('does not mark live-action roles as voices', () => {
		const [, , easiest] = buildClue('cast', detail, movie) as { people: { voice?: boolean }[] }[]
		expect(easiest.people.some((person) => 'voice' in person)).toBe(false)
	})

	it('shows two supporting characters, then the decade and director, then the lead', () => {
		const names = ['El farero de ███', 'Tomás Llor']
		const extra = ['Años 80', 'Dirigida por Lola Mar']
		expect(buildClue('characters', detail, movie)).toEqual([
			{ kind: 'characters', names, extra: [] },
			{ kind: 'characters', names, extra },
			{ kind: 'characters', names: ['Marina Vega', ...names], extra },
		])
	})

	it.each(['Himself', 'Herself', 'Themselves', 'Self', 'Sí mismo', 'Él mismo', 'Ella misma', 'Himself (uncredited)', 'Self (archive footage)', '  ', 'El Faro Rojo'])(
		'skips the character «%s», which says nothing about the film',
		(character) => {
			const withSelf = { ...detail, credits: { crew, cast: cast.map((person, order) => ({ ...person, character: order === 2 ? character : person.character })) } }
			const [hardest] = buildClue('characters', withSelf, movie) as { names: string[] }[]
			expect(hardest.names).toEqual(['Tomás Llor', 'Doctora Paz'])
		},
	)

	it('hides the «(voice)» tag in a character name', () => {
		const voiced = { ...detail, credits: { crew, cast: cast.map((person, order) => ({ ...person, character: order === 2 ? 'Ratón (voice)' : order === 3 ? 'Gata (voz)' : person.character })) } }
		expect((buildClue('characters', voiced, movie) as { names: string[] }[])[0].names).toEqual(['Ratón', 'Gata'])
	})

	it('skips a lead whose character is just the title and takes the next one', () => {
		const titled = { ...detail, credits: { crew, cast: cast.map((person, order) => ({ ...person, character: order === 0 ? 'The Red Lighthouse' : person.character })) } }
		const levels = buildClue('characters', titled, movie) as { names: string[] }[]
		expect(levels[0].names).toEqual(['Tomás Llor', 'Doctora Paz'])
		expect(levels[2].names).toEqual(['El farero de ███', 'Tomás Llor', 'Doctora Paz'])
	})

	it('shows each character once even when several actors play it', () => {
		const shared = { ...detail, credits: { crew, cast: cast.map((person, order) => ({ ...person, character: order === 3 ? 'El farero de El Faro Rojo' : person.character })) } }
		expect((buildClue('characters', shared, movie) as { names: string[] }[])[0].names).toEqual(['El farero de ███', 'Doctora Paz'])
	})

	it.each([
		['1987-03-12', 'Años 80'],
		['1999-12-31', 'Años 90'],
		['1925-01-01', 'Años 20'],
		['2004-05-05', 'Años 2000'],
		['2016-07-01', 'Años 2010'],
		['2023-01-20', 'Años 2020'],
	])('names the decade of %s as «%s»', (date, decade) => {
		const [, opened] = buildClue('characters', { ...detail, release_date: date }, movie) as { extra: string[] }[]
		expect(opened.extra[0]).toBe(decade)
	})

	it.each([
		['only the director when the year is unknown', { release_date: '' }, ['Dirigida por Lola Mar']],
		['only the decade when there is no director', { credits: { cast } }, ['Años 80']],
		['every director', { credits: { cast, crew: [...crew, { name: 'Jon Mar', job: 'Director' }] } }, ['Años 80', 'Dirigida por Lola Mar y Jon Mar']],
	])('the characters clue shows %s', (_name, change, extra) => {
		const [, opened] = buildClue('characters', { ...detail, ...change }, movie) as { extra: string[] }[]
		expect(opened.extra).toEqual(extra)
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
		['characters', { ...detail, credits: { crew, cast: cast.map((person) => ({ ...person, character: 'Himself' })) } }],
		['characters', { ...detail, credits: { crew, cast: cast.slice(0, 3) } }],
		['characters', { ...detail, release_date: undefined, credits: { cast } }],
		['synopsis', { ...detail, overview: 'Demasiado corta.' }],
		['frame', detail],
	] as const)('gives no %s clue when the film lacks the material', (kind, lacking) => {
		expect(buildClue(kind, lacking, movie)).toBeNull()
	})

	it('gives no clue at all for a film with no details', () => {
		for (const { id } of CLUE_KINDS) expect(buildClue(id, undefined, movie)).toBeNull()
	})
})

describe('how often each kind comes up', () => {
	const all = ['frame', 'poster', 'cast', 'characters', 'synopsis'] as const

	it('weighs the frame most, then the poster, then the synopsis, then the cast and the characters', () => {
		expect(CLUE_WEIGHTS).toEqual({ frame: 4, poster: 3, cast: 1, characters: 1, synopsis: 2 })
	})

	it.each([
		[0, 'frame'], [0.36, 'frame'], // 4 of 11
		[0.37, 'poster'], [0.63, 'poster'], // 3 of 11
		[0.64, 'cast'], [0.72, 'cast'], // 1 of 11
		[0.73, 'characters'], [0.81, 'characters'], // 1 of 11
		[0.82, 'synopsis'], [0.999, 'synopsis'], // 2 of 11
	])('with every kind on, a draw of %f picks %s', (r, kind) => {
		expect(pickWeighted([...all], (k) => CLUE_WEIGHTS[k], r)).toBe(kind)
	})

	it('shares the weight among the kinds left, such as when a film has no poster', () => {
		const left = ['frame', 'cast'] as const
		expect([0.79, 0.81].map((r) => pickWeighted([...left], (k) => CLUE_WEIGHTS[k], r))).toEqual(['frame', 'cast'])
	})
})
