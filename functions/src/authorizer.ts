// Autorizador de IoT Core: el navegador se conecta con su token de sala como contraseña MQTT.
import { Resource } from 'sst'
import { realtime } from 'sst/aws/realtime'
import { verifyToken } from './token.js'
import { grantsFor } from './topics.js'

export const handler = realtime.authorizer(async (token) => {
	const claims = verifyToken(token, Resource.SecretRoomTokenKey.value)
	if (!claims) return { subscribe: [], publish: [] }
	return grantsFor(claims.role, `${Resource.App.name}/${Resource.App.stage}`, claims.room)
})
