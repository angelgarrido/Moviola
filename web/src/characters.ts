// Los personajes de los equipos: doce «butaqueros» dibujados en SVG, con el cuerpo del color
// del equipo, un rasgo propio (antena, sombrero, aleta…) y la cara que toque según cómo les va.
// La expresión sale de `Mood`; los gestos sueltos (mirar a los lados, bostezar…) son clases CSS
// que la interfaz pone y quita al azar.

export const CHARACTERS = ['robot', 'alien', 'mago', 'dino', 'vampiro', 'vaquero', 'heroe', 'zombi', 'ninja', 'pulpo', 'tiburon', 'fantasma'] as const
export type Character = (typeof CHARACTERS)[number]

export type Mood =
	| 'calm' | 'happy' | 'proud' | 'smug' | 'ecstatic' | 'party'
	| 'thinking' | 'eager' | 'nervous' | 'plotting' | 'sneaky'
	| 'shocked' | 'sad' | 'crying' | 'angry' | 'hate' | 'sulk' | 'sleepy'
	// Variantes para que la misma jugada no se celebre ni se llore siempre igual
	| 'dance' | 'starstruck' | 'laugh' | 'cool' | 'kiss'
	| 'dizzy' | 'deflate' | 'frozen' | 'tantrum' | 'facepalm'
	| 'evil' | 'betrayed' | 'chatter' | 'gulp' | 'idea' | 'hmm' | 'bored' | 'whistle'

/** Varias expresiones para una misma situación; se elige una con `pickMood` */
export const MOOD_SETS = {
	correct: ['ecstatic', 'party', 'dance', 'starstruck', 'laugh', 'cool', 'kiss'],
	wrong: ['sad', 'angry', 'crying', 'dizzy', 'deflate', 'frozen', 'tantrum', 'facepalm'],
	penalty: ['crying', 'deflate', 'tantrum', 'dizzy'],
	stealing: ['sneaky', 'evil', 'smug'],
	robbed: ['shocked', 'betrayed', 'hate'],
	resentful: ['hate', 'angry', 'sulk'],
	nervous: ['nervous', 'chatter', 'gulp'],
	thinking: ['thinking', 'hmm', 'idea'],
	eager: ['eager', 'dance', 'happy'],
	waiting: ['calm', 'calm', 'bored', 'whistle', 'sleepy'],
	plotting: ['plotting', 'evil', 'smug'],
	winner: ['party', 'dance', 'cool', 'starstruck'],
	loser: ['sulk', 'sad', 'deflate', 'facepalm'],
	lobby: ['happy', 'calm', 'whistle', 'dance'],
} satisfies Record<string, Mood[]>

/** Elige una variante de forma estable: la misma semilla da la misma cara en todos los dispositivos */
export const pickMood = (set: keyof typeof MOOD_SETS, seed: number): Mood => MOOD_SETS[set][Math.abs(Math.floor(seed)) % MOOD_SETS[set].length]

/** Gestos de reposo: cada cierto tiempo un personaje tranquilo hace uno al azar */
export const IDLE_ACTS = ['act-look-l', 'act-look-r', 'act-hop', 'act-wiggle', 'act-nod', 'act-stretch', 'act-peek', 'act-spin'] as const

const INK = '#0b0f18'
const WHITE = '#f4f7fb'
const AMBER = '#f6b93b'

type Eyes = 'open' | 'wide' | 'squint' | 'arc' | 'shut' | 'cross' | 'star' | 'dot'
interface Face {
	eyes: Eyes
	/** Hacia dónde miran las pupilas */
	look?: [number, number]
	/** Inclinación de las cejas: positivo = enfado, negativo = pena, 0 = levantadas */
	brows?: number
	mouth: keyof typeof MOUTHS
	extras?: (keyof typeof EXTRAS)[]
}

const MOUTHS = {
	smile: `<path d="M25 43 Q32 49 39 43" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
	grin: `<path d="M23 41 Q32 54 41 41 Z" fill="${INK}"/><path d="M27 47 Q32 51 37 47 Q32 49 27 47Z" fill="#ff6b81"/>`,
	open: `<ellipse cx="32" cy="45" rx="4.2" ry="5.2" fill="${INK}"/>`,
	flat: `<path d="M26 45 H38" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
	frown: `<path d="M25 47 Q32 41 39 47" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
	wail: `<path d="M24 49 Q32 38 40 49 Z" fill="${INK}"/>`,
	wavy: `<path d="M23 45 q3 -3 6 0 t6 0 t6 0" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
	smirk: `<path d="M26 45 Q34 48 40 41" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
	teeth: `<rect x="24" y="41" width="16" height="7" rx="2" fill="${WHITE}" stroke="${INK}" stroke-width="2"/><path d="M28 41v7M32 41v7M36 41v7" stroke="${INK}" stroke-width="1.2"/>`,
	pout: `<path d="M28 46 Q32 42 36 46" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
	hum: `<circle cx="34" cy="45" r="2.2" fill="${INK}"/>`,
	tongue: `<path d="M24 42 Q32 52 40 42 Z" fill="${INK}"/><path d="M29 46 q3 7 6 0z" fill="#ff6b81"/>`,
	laugh: `<path class="x-jaw" d="M22 40 H42 Q42 54 32 54 Q22 54 22 40 Z" fill="${INK}"/><path d="M24 41h16v3H24z" fill="${WHITE}"/>`,
	kiss: `<path d="M30 42 q5 1.5 0 3 q5 1.5 0 3" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
	whistle: `<circle cx="32" cy="45" r="2.6" fill="none" stroke="${INK}" stroke-width="2.2"/>`,
	zigzag: `<path d="M23 46 l3 -3 3 3 3 -3 3 3 3 -3 3 3" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
	fangs: `<path d="M22 41 Q32 53 42 41 Z" fill="${INK}"/><path d="M26 42l2 4 2-4zM34 42l2 4 2-4z" fill="${WHITE}"/>`,
	tiny: `<path d="M30 46 h4" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
}

const EXTRAS = {
	sweat: `<path class="x-drop" d="M51 18 q3.4 5.5 0 8 q-3.4 -2.5 0 -8z" fill="#7fd3ff"/>`,
	tears: `<path class="x-tear" d="M21 36 q-2.6 6 0 9 q2.6 -3 0 -9z M43 36 q-2.6 6 0 9 q2.6 -3 0 -9z" fill="#7fd3ff"/>`,
	steam: `<g class="x-steam" fill="${WHITE}" opacity=".85"><circle cx="15" cy="9" r="3"/><circle cx="10" cy="5" r="2"/><circle cx="49" cy="9" r="3"/><circle cx="54" cy="5" r="2"/></g>`,
	stars: `<g class="x-stars" fill="${AMBER}"><path d="M7 22l1.4 3 3 .4-2.2 2 .6 3-2.8-1.5L4.2 30.4l.6-3-2.2-2 3-.4z"/><path d="M57 14l1.2 2.6 2.8.3-2 1.9.5 2.8-2.5-1.4-2.5 1.4.5-2.8-2-1.9 2.8-.3z"/></g>`,
	blush: `<g fill="#ff6b81" opacity=".55"><ellipse cx="18.5" cy="39" rx="3.4" ry="2.2"/><ellipse cx="45.5" cy="39" rx="3.4" ry="2.2"/></g>`,
	zzz: `<text class="x-zzz" x="47" y="14" font-family="sans-serif" font-weight="700" font-size="10" fill="${WHITE}">z</text><text class="x-zzz" x="53" y="7" font-family="sans-serif" font-weight="700" font-size="7" fill="${WHITE}">z</text>`,
	question: `<text class="x-pop" x="49" y="16" font-family="sans-serif" font-weight="700" font-size="14" fill="${AMBER}">?</text>`,
	bang: `<text class="x-pop" x="50" y="16" font-family="sans-serif" font-weight="700" font-size="15" fill="#ff5d5d">!</text>`,
	vein: `<path class="x-pop" d="M48 12h5M50.5 9.5v5M46 15l2-2M55 15l-2-2M46 9l2 2M55 9l-2 2" stroke="#ff5d5d" stroke-width="1.8" stroke-linecap="round"/>`,
	cloud: `<g class="x-cloud" fill="#5b6478"><circle cx="24" cy="6" r="5"/><circle cx="32" cy="4" r="6"/><circle cx="40" cy="6" r="5"/></g>`,
	joy: `<path class="x-tear" d="M15 30 q-3 5 0 7 q3 -2 0 -7z M49 30 q-3 5 0 7 q3 -2 0 -7z" fill="#7fd3ff"/>`,
	shades: `<g class="x-shades"><path d="M15 26 h34 v6 q0 5 -7 5 h-3 q-6 0 -6 -6 h-2 q0 6 -6 6 h-3 q-7 0 -7 -5z" fill="${INK}"/><path d="M19 28 l5 5 M39 28 l5 5" stroke="${WHITE}" stroke-width="1.4" opacity=".6"/></g>`,
	heart: `<path class="x-float" d="M52 14 q-3 -5 -6 -2 q-3 3 6 9 q9 -6 6 -9 q-3 -3 -6 2z" fill="#ff5d7a"/>`,
	note: `<g class="x-float" fill="${AMBER}"><ellipse cx="50" cy="16" rx="3" ry="2.2"/><path d="M52.2 16 V5 l6 2 v3 l-4.5 -1.5 V16z"/></g>`,
	bulb: `<g class="x-pop"><circle cx="50" cy="9" r="5.5" fill="${AMBER}"/><rect x="47.5" y="14" width="5" height="3.5" rx="1" fill="${WHITE}"/><path d="M50 0v-3M58 3l2.5-2M42 3l-2.5-2" stroke="${AMBER}" stroke-width="1.8" stroke-linecap="round"/></g>`,
	spiral: `<g class="x-orbit" fill="${AMBER}"><circle cx="14" cy="14" r="2.2"/><circle cx="50" cy="12" r="2.2"/><circle cx="32" cy="6" r="2.2"/></g>`,
	ice: `<g fill="#bfe9ff" opacity=".9"><path d="M14 60 l3 -8 3 8z M26 60 l3 -10 3 10z M40 60 l3 -9 3 9z"/><path class="x-pop" d="M6 26h6M9 23v6M52 34h6M55 31v6" stroke="#bfe9ff" stroke-width="1.6" stroke-linecap="round"/></g>`,
	hand: `<g class="x-hand"><rect x="20" y="24" width="24" height="13" rx="6" fill="${WHITE}" stroke="${INK}" stroke-width="1.6"/><path d="M26 25v11M32 25v11M38 25v11" stroke="${INK}" stroke-width="1" opacity=".5"/></g>`,
	crack: `<path class="x-pop" d="M46 22 l4 -5 -3 -1 4 -5" fill="none" stroke="#ff5d5d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
	gulp: `<path class="x-drop" d="M51 18 q3.4 5.5 0 8 q-3.4 -2.5 0 -8z M13 22 q2.6 4.4 0 6.4 q-2.6 -2 0 -6.4z" fill="#7fd3ff"/>`,
}

const FACES: Record<Mood, Face> = {
	calm: { eyes: 'open', mouth: 'smile' },
	happy: { eyes: 'arc', mouth: 'grin', extras: ['blush'] },
	proud: { eyes: 'squint', brows: 0, mouth: 'smile', extras: ['blush'] },
	smug: { eyes: 'squint', look: [2, 0], brows: 1.5, mouth: 'smirk' },
	ecstatic: { eyes: 'arc', brows: 0, mouth: 'grin', extras: ['stars', 'blush'] },
	party: { eyes: 'wide', brows: 0, mouth: 'tongue', extras: ['stars'] },
	thinking: { eyes: 'open', look: [1.5, -2.5], brows: -1, mouth: 'hum', extras: ['question'] },
	eager: { eyes: 'wide', brows: 0, mouth: 'open', extras: ['bang'] },
	nervous: { eyes: 'wide', look: [0, 1], brows: -2.5, mouth: 'wavy', extras: ['sweat'] },
	plotting: { eyes: 'squint', look: [-2.4, 0], brows: 2, mouth: 'smirk' },
	sneaky: { eyes: 'squint', look: [2.4, 0], brows: 2.5, mouth: 'teeth' },
	shocked: { eyes: 'wide', brows: 0, mouth: 'open', extras: ['bang'] },
	sad: { eyes: 'open', look: [0, 2], brows: -2.5, mouth: 'frown' },
	crying: { eyes: 'shut', brows: -3, mouth: 'wail', extras: ['tears'] },
	angry: { eyes: 'squint', brows: 3, mouth: 'teeth', extras: ['vein'] },
	hate: { eyes: 'squint', look: [2, 0], brows: 3.5, mouth: 'frown', extras: ['steam'] },
	sulk: { eyes: 'open', look: [-2, 2], brows: 2, mouth: 'pout', extras: ['cloud'] },
	sleepy: { eyes: 'shut', mouth: 'flat', extras: ['zzz'] },
	dance: { eyes: 'arc', mouth: 'grin', extras: ['note', 'blush'] },
	starstruck: { eyes: 'star', brows: 0, mouth: 'open', extras: ['stars'] },
	laugh: { eyes: 'arc', mouth: 'laugh', extras: ['joy'] },
	cool: { eyes: 'open', mouth: 'smirk', extras: ['shades'] },
	kiss: { eyes: 'arc', mouth: 'kiss', extras: ['heart', 'blush'] },
	dizzy: { eyes: 'cross', mouth: 'wavy', extras: ['spiral'] },
	deflate: { eyes: 'dot', brows: -2, mouth: 'tiny' },
	frozen: { eyes: 'wide', mouth: 'zigzag', extras: ['ice'] },
	tantrum: { eyes: 'shut', brows: 3.5, mouth: 'wail', extras: ['vein', 'steam'] },
	facepalm: { eyes: 'shut', mouth: 'flat', extras: ['hand'] },
	evil: { eyes: 'squint', brows: 3.5, mouth: 'fangs' },
	betrayed: { eyes: 'wide', look: [0, 1], brows: -3, mouth: 'wavy', extras: ['tears', 'crack'] },
	chatter: { eyes: 'wide', brows: -2, mouth: 'teeth', extras: ['sweat'] },
	gulp: { eyes: 'wide', look: [0, -1], brows: -2.5, mouth: 'tiny', extras: ['gulp'] },
	idea: { eyes: 'wide', look: [1.5, -2.5], brows: 0, mouth: 'open', extras: ['bulb'] },
	hmm: { eyes: 'squint', look: [-2.2, -1.5], brows: 1, mouth: 'pout', extras: ['question'] },
	bored: { eyes: 'squint', look: [0, -2.4], mouth: 'flat' },
	whistle: { eyes: 'open', look: [2.4, -1.5], mouth: 'whistle', extras: ['note'] },
}

function eyes(kind: Eyes, [dx, dy]: [number, number] = [0, 0]) {
	const each = (draw: (cx: number) => string) => draw(24) + draw(40)
	if (kind === 'arc') return each((cx) => `<path d="M${cx - 5} 33 q5 -7 10 0" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`)
	if (kind === 'shut') return each((cx) => `<path d="M${cx - 5} 32 q5 3 10 0" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`)
	if (kind === 'star') return `<g class="x-stars">${each((cx) => `<path d="M${cx} 24.5l2 4.3 4.7.6-3.4 3.2.9 4.7-4.2-2.3-4.2 2.3.9-4.7-3.4-3.2 4.7-.6z" fill="${AMBER}" stroke="${INK}" stroke-width="1"/>`)}</g>`
	if (kind === 'dot') return each((cx) => `<circle cx="${cx}" cy="32" r="2" fill="${INK}"/>`)
	if (kind === 'cross') return each((cx) => `<path d="M${cx - 4} 27l8 8M${cx + 4} 27l-8 8" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`)
	const ry = kind === 'wide' ? 7.2 : kind === 'squint' ? 3.2 : 6
	const pupil = kind === 'wide' ? 2.1 : 2.7
	return `<g class="eyes">${each((cx) => `<ellipse cx="${cx}" cy="31" rx="${kind === 'wide' ? 6 : 5.3}" ry="${ry}" fill="${WHITE}"/>`)}<g class="pupils">${each((cx) => `<circle cx="${cx + dx}" cy="${31 + dy}" r="${pupil}" fill="${INK}"/>`)}</g></g>`
}

function brows(tilt: number | undefined) {
	if (tilt === undefined) return ''
	const y = tilt === 0 ? 20 : 22.5
	return `<path d="M18 ${y - tilt} L29 ${y + tilt} M46 ${y - tilt} L35 ${y + tilt}" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`
}

const BLOB = 'M12 60 V30 a20 20 0 0 1 40 0 V60 Z'
const WAVY = 'M12 58 V30 a20 20 0 0 1 40 0 V58 l-6.7 -5 -6.6 5 -6.7 -5 -6.7 5 -6.6 -5 Z'

/** Cuerpo y rasgo propio de cada personaje. `behind` se pinta bajo la cara y `front` encima. */
function traits(kind: Character, color: string): { body: string; behind?: string; front?: string } {
	switch (kind) {
		case 'robot': return { body: BLOB, front: `<path d="M32 10V4" stroke="${INK}" stroke-width="2.6"/><circle class="x-blink" cx="32" cy="3" r="3.2" fill="${AMBER}"/><rect x="7.5" y="30" width="5" height="9" rx="2" fill="${INK}"/><rect x="51.5" y="30" width="5" height="9" rx="2" fill="${INK}"/>` }
		case 'alien': return { body: BLOB, front: `<path d="M24 12 Q20 6 17 3 M40 12 Q44 6 47 3" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/><circle cx="17" cy="3" r="3" fill="${AMBER}"/><circle cx="47" cy="3" r="3" fill="${AMBER}"/>` }
		case 'mago': return { body: BLOB, front: `<path d="M17 17 L33 -4 L47 17 Z" fill="#4a3791"/><path d="M11 17 H53" stroke="#4a3791" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="8" r="2.4" fill="${AMBER}"/>` }
		case 'dino': return { body: BLOB, front: `<path d="M20 14l4-8 4 8z M28 11l4-9 4 9z M36 14l4-8 4 8z" fill="${AMBER}"/>` }
		case 'vampiro': return { body: BLOB, behind: `<path d="M12 46 L3 30 L15 37 Z M52 46 L61 30 L49 37 Z" fill="#e5484d"/>`, front: `<path d="M17 18 Q32 7 47 18 L32 23 Z" fill="${INK}"/>` }
		case 'vaquero': return { body: BLOB, front: `<path d="M21 14 V7 q11 -6 22 0 V14 Z" fill="#a06a35"/><ellipse cx="32" cy="14" rx="24" ry="4.4" fill="#8a5a2b"/>` }
		case 'heroe': return { body: BLOB, behind: `<path d="M12 40 L2 58 H14 Z M52 40 L62 58 H50 Z" fill="#e5484d"/><rect x="12" y="23" width="40" height="15" fill="${INK}" opacity=".82"/>` }
		case 'zombi': return { body: BLOB, front: `<path d="M36 15l8 5M39 13l-2 6M43 15l-2 6" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/><path d="M14 50h7v6h-7z" fill="${INK}" opacity=".3"/>` }
		case 'ninja': return { body: BLOB, front: `<rect x="12" y="17" width="40" height="6" fill="${INK}"/><path d="M52 19 l9 -4 M52 21 l9 4" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>` }
		case 'pulpo': return { body: 'M12 54 V30 a20 20 0 0 1 40 0 V54 Z', behind: `<g fill="${color}"><circle cx="16" cy="56" r="5.5"/><circle cx="27" cy="57.5" r="5.5"/><circle cx="37" cy="57.5" r="5.5"/><circle cx="48" cy="56" r="5.5"/></g>`, front: `<g fill="${WHITE}" opacity=".35"><circle cx="19" cy="20" r="2.2"/><circle cx="45" cy="18" r="1.8"/><circle cx="40" cy="14" r="1.4"/></g>` }
		case 'tiburon': return { body: BLOB, behind: `<path d="M27 13 L39 -4 L43 13 Z" fill="${color}"/>`, front: `<path d="M17 60 V50 q15 -8 30 0 V60 Z" fill="${WHITE}" opacity=".35"/>` }
		case 'fantasma': return { body: WAVY, front: `<path d="${WAVY}" fill="${WHITE}" opacity=".28"/>` }
	}
}

export const isCharacter = (value: string): value is Character => (CHARACTERS as readonly string[]).includes(value)

/** SVG de un personaje con el color y la expresión dados */
export function characterSvg(kind: string, color: string, mood: Mood = 'calm'): string {
	const character: Character = isCharacter(kind) ? kind : 'robot'
	const face = FACES[mood]
	const { body, behind = '', front = '' } = traits(character, color)
	return `<svg class="chr mood-${mood}" viewBox="0 -6 64 68" role="img" aria-label="${character}"><g class="chr-body">${behind}<path d="${body}" fill="${color}"/><path d="M12 60V47h40v13z" fill="#000" opacity=".14"/>${front}${eyes(face.eyes, face.look)}${brows(face.brows)}${MOUTHS[face.mouth]}${(face.extras ?? []).map((e) => EXTRAS[e]).join('')}</g></svg>`
}
