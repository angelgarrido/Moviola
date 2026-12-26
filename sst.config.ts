/// <reference path="./.sst/platform/config.d.ts" />

// Moviola: web estática + API mínima (salas y proxy de TMDB) + canal en tiempo real.
// Todo vive en eu-west-3 para poder borrarlo de una vez. Excepciones inevitables:
// CloudFront y su certificado (us-east-1) y el registro DNS en Route 53 (global).
export default $config({
	app(input) {
		return {
			name: 'moviola',
			removal: 'remove',
			home: 'aws',
			providers: {
				aws: {
					// En CI las credenciales llegan por variables de entorno
					profile: process.env.CI ? undefined : 'moviola-temp',
					region: 'eu-west-3',
					defaultTags: {
						tags: { project: 'moviola', owner: 'angelgarrido', managed_by: 'sst', environment: input?.stage ?? 'dev' },
					},
				},
			},
		}
	},
	async run() {
		const domain = $app.stage === 'prod' ? 'moviola.agp.cat' : `${$app.stage}.moviola.agp.cat`
		// `{app}/{stage}`: aísla los temas de cada despliegue en el endpoint IoT compartido de la cuenta
		const topicPrefix = `${$app.name}/${$app.stage}`

		// Secretos: se cargan desde `.secrets` con `npm run secrets:load` (ver `.secrets.template`)
		// TMDB read access token (sent as a Bearer header). The v3 API key is not used by the app.
		const tmdbToken = new sst.Secret('SecretTmdbToken')
		const tokenSecret = new sst.Secret('SecretRoomTokenKey')

		const realtime = new sst.aws.Realtime('Realtime', {
			authorizer: { handler: 'functions/src/authorizer.handler', link: [tokenSecret] },
		})

		const api = new sst.aws.Function('Api', {
			handler: 'functions/src/api.handler',
			link: [tmdbToken, tokenSecret],
			timeout: '15 seconds',
			url: { cors: { allowOrigins: [`https://${domain}`, 'http://localhost:5173'] } },
		})

		const web = new sst.aws.StaticSite('Web', {
			path: 'web',
			build: { command: 'npm run build', output: 'dist' },
			dev: { command: 'npm run dev' },
			domain,
			environment: {
				VITE_API_URL: api.url,
				VITE_REALTIME_ENDPOINT: realtime.endpoint,
				VITE_REALTIME_AUTHORIZER: realtime.authorizer,
				VITE_TOPIC_PREFIX: topicPrefix,
				// The home screen offers «Recargar la última versión» on every stage but prod
				VITE_STAGE: $app.stage,
				// Shown on the home screen, to tell at a glance whether a TV is running the latest deploy
				VITE_BUILD_TIME: new Date().toISOString(),
			},
		})

		return { web: web.url, api: api.url, realtimeEndpoint: realtime.endpoint }
	},
})
