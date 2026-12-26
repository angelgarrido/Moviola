/* Tipos de los recursos enlazados. `sst dev` y `sst deploy` regeneran este archivo. */
import 'sst'
declare module 'sst' {
	export interface Resource {
		App: { name: string; stage: string }
		TmdbKey: { type: 'sst.sst.Secret'; value: string }
		TokenSecret: { type: 'sst.sst.Secret'; value: string }
	}
}
export {}
