// API mínima detrás de una Function URL: crear sala, unirse y proxy de TMDB.
// La clave de TMDB nunca sale de aquí; el proxy solo acepta las rutas que usa el juego
// y exige un token de sala válido.
import { randomInt } from 'node:crypto'
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda'
import { Resource } from 'sst'
import { type Role, isRoomCode, newRoomCode, signToken, verifyToken } from './token.js'

const TOKEN_TTL_SECONDS = 12 * 60 * 60
const TMDB_ALLOWED = /^(discover\/movie|search\/movie|movie\/\d+|movie\/\d+\/videos)$/
const JOIN_ROLES: Role[] = ['pad', 'viewer']

const json = (statusCode: number, body: unknown, headers: Record<string, string> = {}): APIGatewayProxyResultV2 => ({
	statusCode,
	headers: { 'content-type': 'application/json', ...headers },
	body: JSON.stringify(body),
})

function issue(room: string, role: Role) {
	const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
	return { room, role, token: signToken({ room, role, exp }, Resource.SecretRoomTokenKey.value) }
}

function bearer(event: APIGatewayProxyEventV2) {
	const header = event.headers.authorization ?? ''
	return header.startsWith('Bearer ') ? verifyToken(header.slice(7), Resource.SecretRoomTokenKey.value) : null
}

/** Papel pedido en el cuerpo; un cuerpo ilegible se trata como mando */
function requestedRole(body: string | undefined): Role {
	try {
		return (JSON.parse(body || '{}') as { role?: Role }).role ?? 'pad'
	} catch {
		return 'pad'
	}
}

async function proxyTmdb(path: string, event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
	if (!TMDB_ALLOWED.test(path)) return json(404, { error: 'Ruta no permitida' })
	if (!bearer(event)) return json(401, { error: 'Falta un token de sala válido' })
	const query = new URLSearchParams(event.rawQueryString)
	// Clients never choose the credentials: drop any key they send. TMDB gets the read access
	// token in a header, so it never ends up in a URL or in request logs.
	query.delete('api_key')
	const response = await fetch(`https://api.themoviedb.org/3/${path}?${query}`, {
		headers: { authorization: `Bearer ${Resource.SecretTmdbToken.value}`, accept: 'application/json' },
	})
	return {
		statusCode: response.status,
		headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=300' },
		body: await response.text(),
	}
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
	const method = event.requestContext.http.method
	const path = event.rawPath.replace(/^\/+|\/+$/g, '')

	if (method === 'POST' && path === 'rooms') return json(200, issue(newRoomCode(randomInt), 'host'))

	const join = /^rooms\/([^/]+)\/join$/.exec(path)
	if (method === 'POST' && join) {
		const room = join[1].toUpperCase()
		const role = requestedRole(event.body)
		if (!isRoomCode(room)) return json(400, { error: 'Código de sala no válido' })
		if (!JOIN_ROLES.includes(role)) return json(400, { error: 'Papel no válido' })
		return json(200, issue(room, role))
	}

	if (method === 'GET' && path.startsWith('tmdb/')) return proxyTmdb(path.slice(5), event)

	return json(404, { error: 'No encontrado' })
}
