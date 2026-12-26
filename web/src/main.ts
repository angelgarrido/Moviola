// Arranque: pantalla de inicio, y según el caso, pantalla de juego (crea la sala y ejecuta
// el motor) o mando/espectador (se une a una sala y solo pinta lo que publica la pantalla).
import './style.css'
import { DEMO, type Session, createRoom, joinRoom, makeTmdb } from './api'
import { characterSvg } from './characters'
import { deviceName, joinMessage } from './device'
import { Game, MAX_TEAMS, type PlayedMovies } from './game'
import { type Channel, openChannel } from './realtime'
import { browserReloadEnv, buildLabel, offersReload, reloadLatest } from './reload'
import { readSavedHost } from './session'
import { unlockSound } from './sound'
import { cachedDiscover } from './tmdbCache'
import type { Options, PadMessage, Snapshot } from './types'
import { createUi } from './ui'

const app = document.getElementById('app')!
const params = new URLSearchParams(location.search)
const OPTIONS_KEY = 'moviolaOptions'
/** In the tab's sessionStorage: survives a reload, not closing the tab, which suits a room token */
const HOST_KEY = 'moviolaHost'
const PLAYED_KEY = 'moviolaPlayed'
/** Enough for many evenings; past it the oldest are forgotten first */
const PLAYED_LIMIT = 3000
const HEARTBEAT_MS = 4000
const PAD_HELLO_MS = 15000
const PAD_TIMEOUT_MS = 40000
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function withParams(extra: Record<string, string>) {
	const next = new URLSearchParams(DEMO && params.has('demo') ? { demo: '' } : {})
	for (const [key, value] of Object.entries(extra)) next.set(key, value)
	return `${location.origin}${location.pathname}?${next}`.replace(/=(&|$)/g, '$1')
}

function showMessage(title: string, text: string, action?: { label: string; href: string }) {
	app.innerHTML = `<div class="home"><h1><img src="/logo.svg" alt="Moviola"></h1><div class="panel"><h2>${esc(title)}</h2><p>${esc(text)}</p>${action ? `<a href="${action.href}"><button class="primary wide">${esc(action.label)}</button></a>` : ''}</div></div>`
}

// ── Inicio ──────────────────────────────────────────────────────────────────

function home() {
	app.innerHTML = `<div class="home">
		<h1><img src="/logo.svg" alt="Moviola"></h1>
		<p class="muted">Adivina la película por un fotograma, colócala en tu línea de tiempo y roba cuando puedas.</p>
		<div class="panel">
			<h2>Crear partida</h2>
			<p class="muted">Este dispositivo será la pantalla: ponlo en la tele o donde lo vea todo el mundo.</p>
			<button class="primary wide big" id="create">Crear partida</button>
			<p class="bad" id="createError" hidden></p>
		</div>
		<form class="panel" id="joinForm">
			<h2>Unirse a una partida</h2>
			<label>Código de sala<input id="code" type="text" autocomplete="off" autocapitalize="characters" maxlength="5" placeholder="BCDFG"></label>
			<button class="wide">Unirse</button>
		</form>
		${DEMO ? '<p class="muted">Modo demostración: películas inventadas y sin servidor. Abre el enlace de unirse en otra pestaña de este navegador.</p>' : ''}
		<p class="muted version">${esc(buildLabel(import.meta.env.VITE_BUILD_TIME))}
			${offersReload(import.meta.env.VITE_STAGE) ? '<button class="ghost small" id="reload">Recargar la última versión</button>' : ''}</p>
	</div>`
	const reload = document.getElementById('reload') as HTMLButtonElement | null
	reload?.addEventListener('click', () => {
		reload.disabled = true
		reload.textContent = 'Recargando…'
		void reloadLatest(browserReloadEnv())
	})
	const create = document.getElementById('create') as HTMLButtonElement
	create.addEventListener('click', async () => {
		create.disabled = true
		try {
			await host(await createRoom())
		} catch (error) {
			const box = document.getElementById('createError')!
			box.textContent = error instanceof Error ? error.message : 'No se ha podido crear la partida.'
			box.hidden = false
			create.disabled = false
		}
	})
	document.getElementById('joinForm')!.addEventListener('submit', (event) => {
		event.preventDefault()
		const code = (document.getElementById('code') as HTMLInputElement).value.trim().toUpperCase()
		if (code) location.href = withParams({ sala: code })
	})
}

// ── Pantalla ────────────────────────────────────────────────────────────────

async function host(session: Session, saved?: unknown) {
	let channel: Channel | null = null
	let ui: ReturnType<typeof createUi> | null = null
	const pads = new Map<string, { team: number | null; seen: number; device?: string }>()

	// Saving starts once the game exists: its constructor already publishes while it sets up its teams
	let save: (() => void) | null = null
	const publish = (snapshot: Snapshot) => {
		ui?.update(snapshot)
		channel?.publish(snapshot)
		if (snapshot.phase === 'lobby') saveOptions(snapshot.opts)
		save?.()
	}
	const tmdb = DEMO ? makeTmdb(session.token) : cachedDiscover(makeTmdb(session.token), browserStorage())
	const game = new Game({ tmdb, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => performance.now(), random: Math.random, played: playedMovies(), onChange: publish }, session.room)
	save = () => saveHost(session, game.save())
	game.setOptions(loadOptions())
	// Back from a reload: the same room, scores, turn and movie
	if (saved) {
		// A save it can't use (an older format, a damaged one) must not break the screen on every reload
		const restored = await game.restore(saved).catch(() => false)
		if (!restored) forgetHost()
	}
	if (DEMO) Object.assign(window, { moviola: game }) // para curiosear y para las pruebas de navegador

	const countPads = () => {
		const counts: Record<number, number> = {}
		const now = Date.now()
		for (const [id, pad] of pads) {
			if (now - pad.seen > PAD_TIMEOUT_MS) pads.delete(id)
			else if (pad.team != null) counts[pad.team] = (counts[pad.team] ?? 0) + 1
		}
		game.setPads(counts)
	}

	const onPadMessage = (message: PadMessage) => {
		if (!message || typeof message.pad !== 'string') return
		if (message.t === 'hello') {
			// Hellos repeat every few seconds: only a new phone, or one that switched team, gets a bubble
			const known = pads.get(message.pad)
			const announced = known?.device != null
			if (message.device != null && (!announced || known.team !== message.team)) {
				const team = message.team == null ? null : game.snap.teams[message.team]?.name
				if (message.team == null || team) ui?.toast(joinMessage(message.device, team ?? null))
			}
			pads.set(message.pad, { team: message.team, seen: Date.now(), device: message.device })
			countPads()
			channel?.publish(structuredClone(game.snap)) // quien acaba de llegar necesita el estado ya
		} else if (message.t === 'addTeam') {
			game.addTeam() // the engine ignores it outside the lobby or with the room full
		} else if (message.t === 'cmd') {
			pads.set(message.pad, { ...pads.get(message.pad), team: message.team, seen: Date.now() }) // keeps its name, so no second bubble
			void game.command(message.team, message.cmd)
		}
	}

	app.innerHTML = ''
	ui = createUi(app, { role: 'host', team: null, host: game, joinUrl: withParams({ sala: session.room }), search: makeTmdb(session.token), act: (team, cmd) => void game.command(team, cmd) })
	channel = openChannel(session, onPadMessage, (status) => ui?.setStatus(status))
	ui.update(structuredClone(game.snap))

	// El latido repara mensajes perdidos y pone al día a los espectadores, que no pueden pedir el estado
	setInterval(() => { countPads(); channel?.publish(structuredClone(game.snap)) }, HEARTBEAT_MS)
	addEventListener('beforeunload', (event) => { if (game.snap.phase !== 'lobby' && game.snap.phase !== 'end') event.preventDefault() })
}

function loadOptions(): Partial<Options> {
	try {
		return JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}')
	} catch {
		return {}
	}
}
/** Some browsers throw on merely reading `localStorage` when site data is blocked */
function browserStorage(): Storage | null {
	try {
		return localStorage
	} catch {
		return null
	}
}

/** Movies played on this screen, kept in the browser so the next games skip them */
function playedMovies(): PlayedMovies {
	if (DEMO) return new Set() // demo ids would clash with real TMDB ids
	const ids = new Set<number>()
	try {
		const stored = JSON.parse(localStorage.getItem(PLAYED_KEY) ?? '[]')
		if (Array.isArray(stored)) for (const id of stored) if (Number.isInteger(id)) ids.add(id)
	} catch {
		// nothing remembered: every movie is new
	}
	const save = () => {
		try {
			localStorage.setItem(PLAYED_KEY, JSON.stringify([...ids])) // a Set keeps insertion order, oldest first
		} catch {
			// without storage they are only remembered until the page closes
		}
	}
	return {
		has: (id) => ids.has(id),
		add: (id) => {
			ids.delete(id) // re-adding moves a replayed movie to the end, so it is not among the first forgotten
			ids.add(id)
			for (const oldest of ids) {
				if (ids.size <= PLAYED_LIMIT) break
				ids.delete(oldest)
			}
			save()
		},
		clear: () => { ids.clear(); save() },
		get size() { return ids.size },
	}
}

function saveHost(session: Session, game: unknown) {
	try {
		sessionStorage.setItem(HOST_KEY, JSON.stringify({ session, game }))
	} catch {
		// full or blocked: a reload will start from the home screen, as before
	}
}

function forgetHost() {
	try {
		sessionStorage.removeItem(HOST_KEY)
	} catch {
		// nothing stored, nothing to forget
	}
}

function savedHost() {
	try {
		return readSavedHost(sessionStorage.getItem(HOST_KEY))
	} catch {
		return null
	}
}

function saveOptions(options: Options) {
	try {
		localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
	} catch {
		// sin almacenamiento, simplemente no se recuerdan
	}
}

// ── Mando y espectador ──────────────────────────────────────────────────────

async function join(room: string) {
	showMessage(`Sala ${room}`, 'Conectando…')
	let session: Session
	try {
		session = await joinRoom(room)
	} catch (error) {
		return showMessage('No se ha podido entrar', error instanceof Error ? error.message : 'Revisa el código de sala.', { label: 'Volver', href: withParams({}) })
	}
	const padId = sessionStorage.getItem('moviolaPad') ?? Math.random().toString(36).slice(2, 12)
	sessionStorage.setItem('moviolaPad', padId)
	const teamKey = `moviolaTeam:${room}`
	const stored = sessionStorage.getItem(teamKey)
	let choice: number | null | undefined = stored == null ? undefined : stored === 'viewer' ? null : Number(stored)
	let latest: Snapshot | null = null
	let ui: ReturnType<typeof createUi> | null = null

	const device = deviceName(navigator.userAgent)
	// The name goes only once the phone has chosen a team or to watch: before that it isn't a viewer yet
	const hello = () => channel.publish({ t: 'hello', pad: padId, team: choice ?? null, device: choice === undefined ? undefined : device } satisfies PadMessage)

	function startUi() {
		app.innerHTML = ''
		const team = choice ?? null
		ui = createUi(app, {
			role: team == null ? 'viewer' : 'pad', team, search: makeTmdb(session.token), changeTeam,
			act: (teamId, cmd) => channel.publish({ t: 'cmd', pad: padId, team: teamId, cmd } satisfies PadMessage),
		})
		if (latest) ui.update(latest)
		hello()
	}

	function showPicker(snapshot: Snapshot) {
		// A team can only be added while the teams are being set up, and up to the room's limit
		const canAdd = snapshot.phase === 'lobby' && snapshot.teams.length < MAX_TEAMS
		app.innerHTML = `<div class="home"><h1><img src="/logo.svg" alt="Moviola"></h1><div class="panel"><h2>Sala ${esc(room)}</h2><p>¿Con qué equipo jugáis?</p>
			<div class="teams-pick">${snapshot.teams.map((t) => `<button class="team-pick" data-team="${t.id}" style="--c:${t.color}"><span class="token">${characterSvg(t.avatar, t.color, 'happy')}</span>${esc(t.name)}</button>`).join('')}
			${canAdd ? '<button class="ghost" data-add-team>Añadir otro equipo</button>' : ''}
			<button data-team="viewer">Solo mirar (espectador)</button></div>
			<p class="muted">Después podréis cambiar el nombre del equipo, o cambiar de equipo.</p></div></div>`
	}

	/** Back to the picker. A reload is the simplest way to drop the running screen and its listeners. */
	function changeTeam() {
		sessionStorage.removeItem(teamKey)
		location.reload()
	}

	app.addEventListener('click', (event) => {
		if (ui) return
		if ((event.target as HTMLElement).closest('[data-add-team]')) return channel.publish({ t: 'addTeam', pad: padId } satisfies PadMessage)
		const button = (event.target as HTMLElement).closest<HTMLElement>('[data-team]')
		if (!button) return
		unlockSound() // this tap is what lets an iPhone play the «your turn» chime later
		choice = button.dataset.team === 'viewer' ? null : Number(button.dataset.team)
		sessionStorage.setItem(teamKey, choice == null ? 'viewer' : String(choice))
		startUi()
	})

	const channel = openChannel(session, (snapshot: Snapshot) => {
		if (!snapshot || snapshot.room !== room) return
		latest = snapshot
		if (ui) return ui.update(snapshot)
		if (choice !== undefined && (choice === null || snapshot.teams[choice])) return startUi()
		showPicker(snapshot)
	}, (status) => { ui?.setStatus(status); if (status === 'online') hello() })

	setInterval(hello, PAD_HELLO_MS)
	setTimeout(() => {
		if (!latest) showMessage('No encuentro esa sala', `Comprueba el código ${room} y que la pantalla tenga la partida abierta.`, { label: 'Volver', href: withParams({}) })
	}, 8000)
}

const room = params.get('sala')?.trim().toUpperCase()
const resumed = room ? null : savedHost()
if (room) void join(room)
else if (resumed) void host(resumed.session, resumed.game)
else home()
