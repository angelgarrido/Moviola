// «Recargar la última versión»: for a TV or phone that keeps showing an old copy of the game
// after a deploy. Everything the browser touches comes in through `ReloadEnv`, so the steps can
// be tested without a browser.

export interface ReloadEnv {
	cacheKeys: () => Promise<string[]>
	deleteCache: (key: string) => Promise<unknown>
	workers: () => Promise<{ unregister: () => Promise<unknown> }[]>
	/** Fetches the page again from the network, replacing the browser's stored copy */
	refetch: (path: string) => Promise<unknown>
	path: string
	/** The page's current query string, kept across the reload (demo mode lives there) */
	search: string
	now: () => number
	go: (url: string) => void
}

/** A step that fails (an old TV browser without the Cache API, no network) must not stop the reload */
async function attempt(step: () => Promise<unknown>) {
	try {
		await step()
	} catch {
		// carry on with the next step
	}
}

export async function reloadLatest(env: ReloadEnv) {
	await attempt(async () => {
		for (const key of await env.cacheKeys()) await attempt(() => env.deleteCache(key))
	})
	await attempt(async () => {
		for (const worker of await env.workers()) await attempt(() => worker.unregister())
	})
	await attempt(() => env.refetch(env.path))
	// A new query string is a new address, so even a browser that ignored all of the above asks again
	const query = new URLSearchParams(env.search)
	query.set('v', String(env.now()))
	env.go(`${env.path}?${query}`)
}

/** What the real browser gives `reloadLatest` */
export function browserReloadEnv(): ReloadEnv {
	return {
		cacheKeys: () => caches.keys(),
		deleteCache: (key) => caches.delete(key),
		workers: async () => [...(await navigator.serviceWorker.getRegistrations())],
		refetch: (path) => fetch(path, { cache: 'reload' }),
		path: location.pathname,
		search: location.search,
		now: () => Date.now(),
		go: (url) => location.replace(url),
	}
}

/** «Versión del 26 dic, 17:05», so two devices can be compared at a glance; empty without a build time */
export function buildLabel(stamp: string | undefined, timeZone?: string): string {
	const built = new Date(stamp ?? '')
	if (!stamp || Number.isNaN(built.getTime())) return ''
	const parts = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).formatToParts(built)
	const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
	return `Versión del ${part('day')} ${part('month').replace('.', '')}, ${part('hour')}:${part('minute')}`
}
