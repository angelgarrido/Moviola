// Who the game owes what to, shown on the end screen. CC0 sounds need no credit, but they get one
// anyway; TMDB's notice is required by its terms (it is also in the page footer).

export interface Credit {
	/** What they gave the game */
	what: string
	who: string
	/** Licence or notice, when there is one to state */
	note?: string
}

export const CREDITS: Credit[] = [
	{ what: 'Películas, fotogramas y carteles', who: 'TMDB (The Movie Database)', note: 'Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.' },
	{ what: 'Tipografías', who: 'Bebas Neue, de Ryoichi Tsunekawa, y DM Sans, de Colophon Foundry', note: 'SIL Open Font License' },
	{ what: 'Códigos QR', who: 'qrcode-generator, de Kazuhiko Arase', note: 'MIT' },
	{ what: 'Conexión entre la pantalla y los móviles', who: 'MQTT.js', note: 'MIT' },
	{ what: 'Sonidos', who: 'Generados en el navegador por el propio juego' },
]

/**
 * The recordings in web/public/sounds/, one entry per file added (see docs/sounds.md), e.g.
 * { what: 'Aplausos', who: 'Autora, en freesound.org', note: 'CC0' }
 */
export const SOUND_CREDITS: Credit[] = []

/** People to thank by name */
export const SPECIAL_THANKS: string[] = []
