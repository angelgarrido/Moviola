// TMDB de mentira para probar el juego sin backend ni clave: 40 películas inventadas,
// con «fotogramas» generados como SVG. Se activa con ?demo o cuando no hay API configurada.
import type { Tmdb } from './types'

const MOVIES = Array.from({ length: 40 }, (_, i) => ({
	id: i + 1,
	title: `Película ${i + 1}`,
	original_title: `Movie ${i + 1}`,
	release_date: `${1975 + i}-06-01`,
	poster_path: `demo:${i + 1}:poster`,
	backdrop_path: `demo:${i + 1}:0`,
}))
const SAGA = { id: 7, name: 'Saga de Prueba' }
const GENRES = ['Aventura', 'Comedia', 'Misterio', 'Ciencia ficción', 'Drama']
const ACTORS = ['Alba Telón', 'Bruno Claqueta', 'Carla Foco', 'Dani Plano', 'Elsa Grúa', 'Fidel Atrezo', 'Gala Butaca', 'Hugo Rodaje']
const inSaga = (id: number) => id % 4 === 0

export const demoTmdb: Tmdb = async (path, params = {}) => {
	if (path === '/discover/movie') {
		const page = Number(params.page ?? 1)
		return { total_pages: 2, total_results: MOVIES.length, results: MOVIES.slice((page - 1) * 20, page * 20) }
	}
	if (path === '/search/movie') {
		const query = String(params.query ?? '').toLowerCase()
		return { results: MOVIES.filter((m) => m.title.toLowerCase().includes(query)).slice(0, 8) }
	}
	const detail = /^\/movie\/(\d+)$/.exec(path)
	if (detail) {
		const id = Number(detail[1])
		return {
			belongs_to_collection: inSaga(id) ? SAGA : null,
			// The title appears in the texts on purpose: the game has to hide it
			tagline: `Nada volverá a ser igual después de Película ${id}.`,
			overview: `Película ${id} cuenta el viaje de una proyeccionista que encuentra un rollo sin etiqueta. Al proyectarlo descubre que la historia cambia cada noche, y que alguien de la sala la está reescribiendo.`,
			genres: [0, 1].map((k) => ({ name: GENRES[(id + k * 2) % GENRES.length] })),
			credits: { cast: [0, 1, 2, 3, 4, 5].map((order) => ({ name: ACTORS[(id + order) % ACTORS.length], order, profile_path: `demo:${id + order}:actor` })) },
			images: {
				backdrops: [1, 2, 3, 4].map((k) => ({ file_path: `demo:${id}:${k}`, iso_639_1: null })),
				posters: [{ file_path: `demo:${id}:poster`, iso_639_1: null }],
			},
		}
	}
	return { results: [] }
}

/** Imagen SVG para una ruta `demo:id:variante` */
export function demoImage(path: string): string {
	const [, id, variant] = path.split(':')
	const hue = (Number(id) * 47 + (Number(variant) || 0) * 23) % 360
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 60% 30%)"/><stop offset="1" stop-color="hsl(${(hue + 80) % 360} 70% 14%)"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><circle cx="${60 + (hue % 200)}" cy="${50 + (hue % 80)}" r="34" fill="hsl(${(hue + 180) % 360} 80% 60% / .7)"/><rect x="${20 + (hue % 120)}" y="120" width="140" height="40" rx="6" fill="hsl(${(hue + 40) % 360} 60% 50% / .5)"/></svg>`
	return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
