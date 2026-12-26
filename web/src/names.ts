// Identidad de los equipos: color, personaje y un nombre gracioso por defecto (se puede cambiar).
import { CHARACTERS } from './characters'

export const TEAM_COLORS = ['#ff5d5d', '#4da3ff', '#3ecf8e', '#c77dff', '#ffb347', '#ff7ac6']
/** Personajes disponibles (ver `characters.ts`) */
export const AVATARS: string[] = [...CHARACTERS]

const FUNNY_NAMES = [
	'Palomiteros Anónimos', 'Los Spoilers', 'Butaca Rota', 'Los del Fondo', 'Corten y Peguen', 'Sin Subtítulos',
	'Los Extras', 'Tomas Falsas', 'Final Alternativo', 'Los Cameos', 'Versión Extendida', 'Doblaje Dudoso',
	'Los Créditos Finales', 'Plano Secuencia', 'Fundido a Negro', 'Los Figurantes', 'Fila Cero', 'Sesión Golfa',
	'Efectos Especiales', 'Los Tráilers Engañosos', 'Guion Perdido', 'Los Sin Entrada', 'Nachos con Queso', 'Los Rebobinados',
]

export function pickUnused<T>(all: T[], used: T[], random: () => number): T {
	const free = all.filter((item) => !used.includes(item))
	const from = free.length ? free : all
	return from[Math.floor(random() * from.length)]
}

export const funnyName = (used: string[], random: () => number) => pickUnused(FUNNY_NAMES, used, random)
export const freshAvatar = (used: string[], random: () => number) => pickUnused(AVATARS, used, random)
