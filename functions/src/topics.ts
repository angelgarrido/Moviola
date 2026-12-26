// Temas MQTT de una sala y qué puede hacer cada papel. La pantalla es la única que
// publica el estado; los mandos solo envían órdenes; el espectador solo escucha.
import type { Role } from './token.js'

export const stateTopic = (prefix: string, room: string) => `${prefix}/${room}/state`
export const commandTopic = (prefix: string, room: string) => `${prefix}/${room}/cmd`

export function grantsFor(role: Role, prefix: string, room: string): { subscribe: string[]; publish: string[] } {
	const state = stateTopic(prefix, room)
	const command = commandTopic(prefix, room)
	if (role === 'host') return { subscribe: [command], publish: [state] }
	if (role === 'pad') return { subscribe: [state], publish: [command] }
	return { subscribe: [state], publish: [] }
}
