// Canal en tiempo real de una sala. La pantalla publica el estado y escucha órdenes;
// los mandos escuchan el estado y publican órdenes. En producción es MQTT sobre WebSocket
// contra IoT Core (el token de sala va como contraseña); en demo, un BroadcastChannel entre pestañas.
import mqtt from 'mqtt'
import { DEMO, type Session } from './api'

export type ChannelStatus = 'connecting' | 'online' | 'offline'

export interface Channel {
	publish(message: unknown): void
	close(): void
}

const ENDPOINT = import.meta.env.VITE_REALTIME_ENDPOINT as string | undefined
const AUTHORIZER = import.meta.env.VITE_REALTIME_AUTHORIZER as string | undefined
const TOPIC_PREFIX = (import.meta.env.VITE_TOPIC_PREFIX as string | undefined) ?? 'moviola/local'

function topicsFor(session: Session) {
	const state = `${TOPIC_PREFIX}/${session.room}/state`
	const command = `${TOPIC_PREFIX}/${session.room}/cmd`
	return session.role === 'host' ? { listen: command, speak: state } : { listen: state, speak: command }
}

export function openChannel(session: Session, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void = () => {}): Channel {
	const { listen, speak } = topicsFor(session)
	return DEMO ? openLocalChannel(listen, speak, onMessage, onStatus) : openMqttChannel(session, listen, speak, onMessage, onStatus)
}

function openLocalChannel(listen: string, speak: string, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void): Channel {
	const input = new BroadcastChannel(listen)
	const output = new BroadcastChannel(speak)
	input.onmessage = (event) => onMessage(event.data)
	queueMicrotask(() => onStatus('online'))
	return { publish: (message) => output.postMessage(message), close: () => { input.close(); output.close() } }
}

function openMqttChannel(session: Session, listen: string, speak: string, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void): Channel {
	onStatus('connecting')
	const url = `wss://${ENDPOINT}/mqtt?x-amz-customauthorizer-name=${encodeURIComponent(AUTHORIZER ?? '')}`
	const client = mqtt.connect(url, {
		protocolVersion: 5,
		username: '',
		password: session.token,
		clientId: `moviola-${session.role}-${Math.random().toString(36).slice(2, 12)}`,
		reconnectPeriod: 2000,
		// Un mensaje atrasado no sirve: el estado se republica cada pocos segundos
		clean: true,
	})
	client.on('connect', () => {
		client.subscribe(listen, { qos: 1 }, (error, granted) => {
			// Un SUBACK con código ≥ 128 es un rechazo: sin esto estaríamos «conectados» sin recibir nada
			const refused = !!error || !!granted?.some((g) => g.qos >= 128)
			onStatus(refused ? 'offline' : 'online')
		})
	})
	client.on('message', (_topic, payload) => {
		try {
			onMessage(JSON.parse(new TextDecoder().decode(payload)))
		} catch {
			// se ignora lo que no sea JSON
		}
	})
	client.on('close', () => onStatus('offline'))
	client.on('error', () => onStatus('offline'))
	return {
		publish: (message) => { if (client.connected) client.publish(speak, JSON.stringify(message), { qos: 0 }) },
		close: () => client.end(true),
	}
}
