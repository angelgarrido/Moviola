// A friendly name for a phone joining the room, and the bubble the TV shows for it. Pure.
// The name comes from the phone itself, so the TV treats it as untrusted text: trimmed, cut
// short and escaped where it is shown.

const UNKNOWN = 'Un dispositivo'
const MAX_NAME = 40

/** «iPhone», «Android (Pixel 7)», «Mac»…: enough for the room to tell whose phone it is */
export function deviceName(userAgent: string): string {
	if (/iPhone/.test(userAgent)) return 'iPhone'
	if (/iPad/.test(userAgent)) return 'iPad'
	const android = /Android [\d.]+; ([^;)]+)/.exec(userAgent)
	if (android) {
		const model = android[1].trim()
		// Chrome's reduced user agent replaces the model with «K»
		return model && model !== 'K' ? `Android (${model})` : 'Android'
	}
	if (/Android/.test(userAgent)) return 'Android'
	if (/Macintosh/.test(userAgent)) return 'Mac'
	if (/Windows/.test(userAgent)) return 'PC con Windows'
	return UNKNOWN
}

export function joinMessage(device: string | undefined, team: string | null): string {
	const name = (typeof device === 'string' ? device.trim() : '').slice(0, MAX_NAME) || UNKNOWN
	return team == null ? `«${name}» mira como espectador` : `«${name}» se ha unido a «${team}»`
}
