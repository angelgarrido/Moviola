// Categorías: parámetros de /discover/movie y mínimo de votos para que sean películas conocidas.
export interface Category {
	name: string
	params: Record<string, string | number>
	minVotes?: number
}

const decade = (from: number) => ({ 'primary_release_date.gte': `${from}-01-01`, 'primary_release_date.lte': `${from + 9}-12-31` })

export const CATEGORIES: Category[] = [
	{ name: 'Populares de siempre', params: {} },
	{ name: 'En Netflix', params: { with_watch_providers: 8, watch_region: 'ES' } },
	{ name: 'En Disney+', params: { with_watch_providers: 337, watch_region: 'ES' } },
	{ name: 'En Prime Video', params: { with_watch_providers: 119, watch_region: 'ES' } },
	{ name: 'Años 80', params: decade(1980) },
	{ name: 'Años 90', params: decade(1990) },
	{ name: 'Años 2000', params: decade(2000) },
	{ name: 'Años 2010', params: decade(2010) },
	{ name: 'Acción', params: { with_genres: 28 } },
	{ name: 'Aventura', params: { with_genres: 12 } },
	{ name: 'Animación', params: { with_genres: 16 } },
	{ name: 'Comedia', params: { with_genres: 35 } },
	{ name: 'Ciencia ficción', params: { with_genres: 878 } },
	{ name: 'Terror', params: { with_genres: 27 } },
	{ name: 'Drama', params: { with_genres: 18 } },
	{ name: 'Romance', params: { with_genres: 10749 } },
	{ name: 'Pixar', params: { with_companies: 3 }, minVotes: 200 },
	{ name: 'Marvel Studios', params: { with_companies: 420 }, minVotes: 200 },
	{ name: 'Studio Ghibli', params: { with_companies: 10342 }, minVotes: 200 },
	{ name: 'Cine español', params: { with_origin_country: 'ES' }, minVotes: 300 },
]
