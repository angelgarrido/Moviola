/* Tipos de los recursos enlazados. `sst dev` y `sst deploy` regeneran este archivo. */
import 'sst'
declare module 'sst' {
	export interface Resource {
		App: { name: string; stage: string }
		SecretTmdbApiKey: { type: 'sst.sst.Secret'; value: string }
		SecretRoomTokenKey: { type: 'sst.sst.Secret'; value: string }
	}
}
export {}
