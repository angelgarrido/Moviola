// Pinta una instantánea del juego. La misma interfaz sirve para la pantalla, los mandos y
// los espectadores: solo cambia qué controles se muestran, según a quién le toca actuar.
import qrcode from 'qrcode-generator'
import { type Announcement, announce } from './announce'
import { imageUrl } from './api'
import { attentionKey, padStep, tvLine } from './narrate'
import { CATEGORIES } from './categories'
import { IDLE_ACTS, type Mood, characterSvg, pickMood } from './characters'
import { CLUE_KINDS } from './clues'
import { CREDITS, type Credit, SOUND_CREDITS, SPECIAL_THANKS } from './credits'
import { MOTION, confetti, replay } from './fx'
import { type Game, MAX_TEAMS, POINTS, POSTER_MS } from './game'
import type { ChannelStatus } from './realtime'
import { isMuted, playSound, setMuted, unlockSound } from './sound'
import { REVEAL_DONE, beat, mosaicCells, revealShare } from './tempo'
import type { Clue, ClueKind, Command, Fx, Options, Role, Snapshot, Team, Tmdb } from './types'

export interface UiContext {
	role: Role
	/** Equipo del mando; null en la pantalla y en un espectador */
	team: number | null
	act: (team: number, cmd: Command) => void
	search: Tmdb
	/** Solo en la pantalla: acciones de sala de espera y corrección del marcador */
	host?: Game
	joinUrl?: string
	/** Controllers and viewers: go back to the team picker */
	changeTeam?: () => void
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const SKELETON = `
<header class="marquee" id="marquee"></header>
<div class="layout" id="layout">
	<section class="stage">
		<p class="tv-line" id="tvLine" role="status"></p>
		<div class="screen-box"><div class="screen closed" id="screen">
			<div class="img" id="img"></div>
			<div class="clue" id="clue" hidden></div>
			<div class="trailer" id="trailer"></div>
			<div class="curtain left"></div><div class="curtain right"></div>
			<div class="leader" id="leader" hidden><span id="leaderNumber"></span></div>
			<div class="burn" id="burn" hidden></div>
		</div><div class="timebar" id="timebar" hidden><i></i></div></div>
	</section>
	<aside class="side">
		<section class="seats" id="seats"></section>
		<section class="panel" id="controls"></section>
	</aside>
</div>
<section class="full" id="full" hidden></section>
<div class="floats" id="floats"></div>
<div class="flash" id="flash" hidden></div>
<div class="announce" id="announce" role="status" hidden></div>
<div class="toasts" id="toasts" aria-live="polite"></div>`

const KICKER: Record<string, string> = {
	'guess:turn': 'Adivina', 'guess:rebound': 'Rebote para', 'guess:steal': 'Roba',
	'place:turn': 'Coloca', 'place:stealLine': 'Coloca su robo', 'place:lineRebound': 'Rebote de línea para',
	'reveal:turn': 'Turno de', 'pass:turn': 'Le toca a', 'loading:turn': 'Le toca a',
}

export function createUi(root: HTMLElement, ctx: UiContext) {
	root.innerHTML = SKELETON
	root.classList.add(`role-${ctx.role}`)
	const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
	let snap: Snapshot | null = null
	let status: ChannelStatus = 'online'
	let lastFx = 0
	let lastFrame = 0
	let leaderRunning = false
	let trailerKey = ''
	let searchTimer = 0
	let searchSeq = 0
	const lastHtml = new Map<string, string>()
	/** Expresiones pasajeras tras un efecto (alegría, enfado…), por equipo */
	const flashes = new Map<number, { mood: Mood; until: number }>()
	const FLASH_MS = 2600

	const chr = (team: Team, mood: Mood) => characterSvg(team.avatar, team.color, mood)

	/** Cómo se siente un equipo ahora mismo, según lo que pasa en la partida */
	function moodOf(team: Team, s: Snapshot): Mood {
		const flash = flashes.get(team.id)
		if (flash && flash.until > Date.now()) return flash.mood
		const acting = team.id === s.actor
		// Semilla estable mientras dura la situación: la cara no cambia en cada repintado,
		// pero sí de un turno a otro y de un equipo a otro
		const seed = s.turn * 7 + team.id * 3
		if (s.phase === 'lobby') return pickMood('lobby', team.id)
		if (s.phase === 'end') {
			const best = Math.max(...s.teams.map((t) => t.score))
			return pickMood(team.score === best ? 'winner' : 'loser', team.id + team.score)
		}
		if (s.phase === 'loading' || s.phase === 'pass') return acting ? pickMood('eager', seed) : pickMood('waiting', seed)
		if (s.phase === 'guess' && s.guess) {
			if (!acting) {
				if (s.kind === 'steal' && team.id === s.owner) return pickMood('resentful', seed)
				return s.guess.stealable && team.steals > 0 ? pickMood('plotting', seed) : pickMood('waiting', seed)
			}
			if (leaderRunning || s.guess.hinting) return pickMood('nervous', seed)
			if (s.kind === 'steal') return pickMood('stealing', seed)
			if (s.kind === 'rebound') return pickMood('eager', seed)
			return s.guess.triesLeft < 2 ? pickMood('nervous', seed + 1) : pickMood('thinking', seed)
		}
		// A rebound on offer: every team but the one that missed is itching to press
		if (s.phase === 'rebound') return team.id === s.offer?.from ? pickMood('waiting', seed) : pickMood('eager', seed)
		if (s.phase === 'place') return acting ? (s.kind === 'lineRebound' ? pickMood('eager', seed) : pickMood('thinking', seed + 1)) : pickMood('waiting', seed + 2)
		return team.score < 0 ? pickMood('loser', seed) : pickMood('waiting', seed + 4)
	}

	function flash(teamId: number, mood: Mood) {
		flashes.set(teamId, { mood, until: Date.now() + FLASH_MS })
		setTimeout(() => snap && renderSeats(snap), FLASH_MS + 60)
	}

	/** Solo toca el DOM si el HTML cambia: así no se pierden el foco ni las animaciones */
	function setHtml(id: string, html: string) {
		if (lastHtml.get(id) === html) return false
		const target = $(id)
		const typing = target.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.dataset.keep === '1'
		if (typing) return false // se repinta al salir del campo (ver focusout)
		lastHtml.set(id, html)
		target.innerHTML = html
		return true
	}

	/** ¿Puede este dispositivo actuar por ese equipo? La pantalla actúa por los equipos sin mando. */
	const mine = (team: Team) => (ctx.role === 'pad' ? ctx.team === team.id : ctx.role === 'host' ? team.pads === 0 : false)

	// ── Cabecera ────────────────────────────────────────────────────────────────

	function renderMarquee(s: Snapshot) {
		const actor = s.teams[s.actor]
		const inGame = s.phase !== 'lobby' && s.phase !== 'end'
		const myTurn = ctx.role === 'pad' && inGame && ctx.team === s.actor
		const kicker = myTurn ? '¡Os toca!' : (KICKER[`${s.phase}:${s.kind}`] ?? '')
		const me = ctx.role === 'pad' && ctx.team != null ? s.teams[ctx.team] : null
		const round = inGame ? `Ronda ${Math.floor(s.turn / s.teams.length) + 1} de ${s.opts.rounds} · ` : ''
		setHtml('marquee', `
			<img class="brand" src="/logo.svg" alt="Moviola">
			${s.phase === 'rebound' ? '<div class="turn"><span class="kicker">¡Rebote!</span><span class="who">¿Quién lo pide?</span></div>'
			: inGame && actor ? `<div class="turn${myTurn ? ' mine' : ''}"><span class="kicker">${esc(kicker)}</span><span class="who"><span class="ava">${chr(actor, moodOf(actor, s))}</span>${esc(actor.name)}</span></div>` : '<div class="turn"></div>'}
			<div class="meta">
				${me ? `<span class="me" style="--c:${me.color}">${esc(me.name)}</span>` : ''}
				<span>${round}Sala <b>${esc(s.room)}</b></span>
				<span class="dot ${status}" title="${status === 'online' ? 'Conectado' : 'Sin conexión'}"></span>
				${ctx.changeTeam ? `<button class="ghost small" data-ui="changeTeam">${ctx.role === 'viewer' ? 'Elegir equipo' : 'Cambiar de equipo'}</button>` : ''}
				${ctx.role === 'host' ? `<button class="ghost small" data-ui="sound">${isMuted() ? 'Activar sonido' : 'Silenciar'}</button>` : ''}
				${ctx.role === 'host' && 'requestFullscreen' in document.documentElement ? '<button class="ghost small" data-ui="fullscreen">Pantalla completa</button>' : ''}
			</div>`)
	}

	// ── Escenario ───────────────────────────────────────────────────────────────

	async function runLeader() {
		leaderRunning = true
		$('leader').hidden = false
		if (ctx.role === 'host') playSound('reel')
		for (const n of [3, 2, 1]) {
			$('leaderNumber').textContent = String(n)
			if (ctx.role === 'host') playSound('tick')
			await wait(330)
		}
		$('leader').hidden = true
		leaderRunning = false
		if (snap) { renderSeats(snap); renderMarquee(snap) }
		if (snap && snap.phase !== 'loading' && snap.phase !== 'pass') $('screen').classList.remove('closed')
	}

	const POSTER_SECONDS = POSTER_MS / 1000
	/** How long one cover takes to lift; the same as `tileOff` in style.css */
	const TILE_LIFT_SECONDS = 0.5

	/** Covers that lift one by one, in an order every screen agrees on because it comes from the poster's path */
	function tilesHtml(path: string) {
		const COUNT = 35
		let seed = [...path].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7)
		const order = Array.from({ length: COUNT }, (_, i) => i)
		for (let i = COUNT - 1; i > 0; i--) {
			seed = (seed * 1664525 + 1013904223) >>> 0
			const j = seed % (i + 1)
			;[order[i], order[j]] = [order[j], order[i]]
		}
		// The last tile lifts when the reveal is done (see REVEAL_DONE), half a second before it has gone
		const spread = POSTER_SECONDS * REVEAL_DONE - TILE_LIFT_SECONDS
		return `<div class="tiles">${order.map((rank) => `<i style="--d:${((rank / (COUNT - 1)) * spread).toFixed(2)}s"></i>`).join('')}</div>`
	}

	function clueHtml(clue: Clue) {
		const kicker = `<p class="clue-kind">${esc(CLUE_KINDS.find((kind) => kind.id === clue.kind)?.name ?? '')}</p>`
		if (clue.kind === 'poster') {
			const src = esc(imageUrl(clue.path, 'w780'))
			if (!clue.effect) return `${kicker}<div class="clue-poster blur-${clue.blur}"><img alt="" src="${src}"></div>`
			// Timed: the same markup for the whole turn; the reveal runs as animations synced to the clock
			const cover = clue.effect === 'tiles' ? tilesHtml(clue.path)
				: clue.effect === 'spotlight' ? '<div class="spot"></div>'
				: clue.effect === 'pixels' ? '<canvas class="pixels"></canvas>' : ''
			return `${kicker}<div class="clue-poster timed fx-${clue.effect} blur-${clue.blur}"><img alt="" src="${src}">${cover}</div>`
		}
		if (clue.kind === 'cast') {
			const person = (p: { name: string; photo?: string; voice?: boolean }) =>
				`<li>${p.photo ? `<img alt="" src="${esc(imageUrl(p.photo, 'w185'))}">` : '<span class="no-photo"></span>'}${p.voice ? '<small class="voice">Voz</small>' : ''}<b>${esc(p.name)}</b></li>`
			return `${kicker}<ul class="clue-cast" data-count="${clue.people.length}">${clue.people.map(person).join('')}</ul>`
		}
		const extra = clue.extra.length ? `<p class="clue-extra">${clue.extra.map((line) => `<span>${esc(line)}</span>`).join('')}</p>` : ''
		if (clue.kind === 'characters') {
			return `${kicker}<ul class="clue-characters">${clue.names.map((name) => `<li>${esc(name)}</li>`).join('')}</ul>${extra}`
		}
		return `${kicker}<p class="clue-text clue-${clue.kind}">${esc(clue.text)}</p>${extra}`
	}

	// ── Clocks ──────────────────────────────────────────────────────────────────

	/** A local estimate of one of the screen's clocks: the last elapsed time it sent, plus what has passed since */
	function localClock() {
		let key = ''
		let base = 0
		let since = 0
		let running = false
		return {
			now: () => base + (running ? performance.now() - since : 0),
			isRunning: () => running,
			/** Takes the screen's latest reading; true when it changed. The heartbeat repeats the same one. */
			update(turn: number, clock: Snapshot['timer']) {
				const next = clock ? `${turn}:${clock.total}:${clock.elapsed}:${clock.running}` : ''
				if (next === key) return false
				key = next
				base = clock?.elapsed ?? 0
				since = performance.now()
				running = !!clock?.running
				return true
			},
		}
	}

	const unveilClock = localClock()
	const answerClock = localClock()
	let tickTimer = 0
	let clockBeats = 0
	/** Only the latest mosaic loop draws: a resync starts a new one and the old one bows out */
	let pixelsRun = 0

	/**
	 * Lines the poster's reveal and the time bar up with the screen's clocks, and pauses them when
	 * someone stops a clock. Only when a clock changes, so animations aren't pulled back.
	 */
	function syncClocks(s: Snapshot) {
		const unveil = s.unveil
		if (unveilClock.update(s.turn, unveil)) {
			const box = $('clue')
			if (unveil) {
				box.style.setProperty('--elapsed', `${-unveil.elapsed}ms`)
				box.style.setProperty('--clock', unveil.running ? 'running' : 'paused')
				// Restart the animations so they read the new delay
				for (const el of box.querySelectorAll('.timed img, .timed .spot, .tiles i')) replay(el, 'go')
			}
			drawPixels() // one frame even when stopped, so a screen joining mid-turn shows the right mosaic
		}
		const timer = s.timer
		const wasRunning = answerClock.isRunning()
		if (answerClock.update(s.turn, timer)) {
			const bar = $('timebar')
			bar.hidden = !timer
			if (timer) {
				bar.style.setProperty('--total', `${timer.total}ms`)
				bar.style.setProperty('--elapsed', `${-timer.elapsed}ms`)
				bar.style.setProperty('--clock', timer.running ? 'running' : 'paused')
				replay(bar.firstElementChild, 'go')
			}
			// A tick rings when a clock starts or resumes; a resync mid-run keeps the cadence
			if (ctx.role === 'host') scheduleTick(timer, !wasRunning)
		}
	}

	/** The mosaic effect: the poster drawn tiny and blown up, a little finer each frame */
	function drawPixels() {
		const canvas = root.querySelector<HTMLCanvasElement>('.fx-pixels canvas')
		const img = root.querySelector<HTMLImageElement>('.fx-pixels img')
		if (!canvas || !img) return
		const run = ++pixelsRun
		// A freshly inserted poster may still be loading: draw once it has arrived
		if (!img.complete) return img.addEventListener('load', () => run === pixelsRun && drawPixels(), { once: true })
		const draw = () => {
			const unveil = snap?.unveil
			if (run !== pixelsRun || !unveil || !canvas.isConnected) return
			const progress = Math.min(1, unveilClock.now() / unveil.total)
			const whole = revealShare(progress) >= 1 // a little before time is up: the poster itself
			canvas.hidden = whole
			canvas.parentElement?.classList.toggle('done', whole)
			const width = (canvas.width = canvas.clientWidth || 200)
			const height = (canvas.height = canvas.clientHeight || 300)
			const cells = mosaicCells(progress) // a few big blocks first, twice as fine at each equal step
			const g = canvas.getContext('2d')
			if (g && img.complete && img.naturalWidth) {
				g.imageSmoothingEnabled = false
				const rows = Math.max(1, Math.round((cells * height) / width))
				g.drawImage(img, 0, 0, cells, rows)
				g.drawImage(canvas, 0, 0, cells, rows, 0, 0, width, height)
			}
			if (unveilClock.isRunning() && progress < 1) requestAnimationFrame(draw)
		}
		requestAnimationFrame(draw)
	}

	/** Tension under the clock: a clock's tic-tac that speeds up as time runs out, an alarm at the very end */
	function scheduleTick(timer: Snapshot['timer'], ring = true) {
		clearTimeout(tickTimer)
		if (!timer?.running) return
		const left = timer.total - answerClock.now()
		if (left <= 0) return
		const { gap, alarm } = beat(left, timer.total)
		// The beat count alternates the clock's «tic» and «tac»
		if (ring) playSound(alarm ? 'alarm' : 'clock', ++clockBeats)
		tickTimer = window.setTimeout(() => scheduleTick(snap?.timer), gap)
	}

	function renderStage(s: Snapshot, previous: Snapshot | null) {
		const screen = $('screen')
		const img = $('img')
		// Coming back from a rebound offer is the same film: no curtain, no countdown
		const enteringGuess = s.phase === 'guess' && previous?.phase !== 'guess' && previous?.phase !== 'place' && previous?.phase !== 'rebound'
		if (ctx.role === 'host' && s.phase === 'pass' && previous && previous.phase !== 'pass') playSound('clapper')
		if (s.phase === 'loading' || s.phase === 'pass') screen.classList.add('closed')
		else if (enteringGuess && MOTION && previous) void runLeader()
		else if (!leaderRunning) screen.classList.remove('closed')

		if (s.frame && s.frame.n !== lastFrame) {
			lastFrame = s.frame.n
			img.style.backgroundImage = `url("${imageUrl(s.frame.path, 'w1280')}")`
			img.style.backgroundSize = s.frame.zoomed ? '260%' : 'cover'
			img.style.backgroundPosition = s.frame.zoomed ? s.frame.pos : 'center'
			replay(img, 'in')
		}
		if (!s.frame) { img.style.backgroundImage = 'none'; lastFrame = 0 }

		const clue = $('clue')
		const clueMarkup = s.clue ? clueHtml(s.clue) : ''
		// Repainting only on change keeps the poster from flickering on every heartbeat
		if (clue.dataset.html !== clueMarkup) {
			clue.dataset.html = clueMarkup
			clue.innerHTML = clueMarkup
		}
		clue.hidden = !s.clue
		syncClocks(s)

		const key = s.trailer ? `${s.trailer.key}:${s.trailer.start}` : ''
		if (key !== trailerKey) {
			trailerKey = key
			// Sin sonido y recortado: el recorte tapa el título que YouTube pinta sobre el vídeo
			$('trailer').innerHTML = s.trailer
				? `<iframe title="Pista de vídeo" allow="autoplay; encrypted-media" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(s.trailer.key)}?autoplay=1&mute=1&controls=0&disablekb=1&playsinline=1&rel=0&iv_load_policy=3&start=${s.trailer.start}"></iframe>`
				: ''
		}
	}

	// ── Butacas (marcador) ──────────────────────────────────────────────────────

	function renderSeats(s: Snapshot) {
		const html = s.teams.map((team) => {
			const pips = s.opts.steal ? `<span class="pips" title="Robos que le quedan">${'<i class="on"></i>'.repeat(team.steals)}${'<i></i>'.repeat(Math.max(0, s.opts.stealsPerTeam - team.steals))}</span>` : ''
			const adjust = (delta: number, label: string) => ctx.host ? `<button class="adjust" data-ui="adjust" data-team="${team.id}" data-delta="${delta}" aria-label="${delta > 0 ? 'Sumar' : 'Quitar'} un punto a ${esc(team.name)}">${label}</button>` : ''
			return `<div class="seat${team.id === s.actor && s.phase !== 'end' ? ' on' : ''}" data-seat="${team.id}" style="--c:${team.color}">
				<div class="token">${chr(team, moodOf(team, s))}</div>
				<div class="who"><b>${esc(team.name)}</b><small>${team.timeline.length} en su línea${team.pads ? ` · ${team.pads} mando${team.pads > 1 ? 's' : ''}` : ''}</small>${pips}</div>
				${adjust(-1, '−')}<strong class="score">${team.score}</strong>${adjust(1, '+')}
			</div>`
		}).join('')
		setHtml('seats', html)
	}

	// ── Controles ───────────────────────────────────────────────────────────────

	const actButton = (team: number, act: string, label: string, cls = 'ghost', extra = '') => `<button class="${cls}" data-act="${act}" data-team="${team}" ${extra}>${label}</button>`

	/** A rebound up for grabs: one big button for each team this device plays for, except the one that missed */
	function offerHtml(s: Snapshot) {
		const offer = s.offer
		if (!offer) return ''
		const what = offer.kind === 'rebound'
			? `El primero que lo pida tiene un intento por ${POINTS.rebound} puntos.`
			: `El primero que lo pida la coloca en su línea: +${POINTS.placed} si encaja, y fallar no resta.`
		const buttons = s.teams
			.filter((team) => team.id !== offer.from && mine(team))
			.map((team) => `<button class="steal" data-act="rebound" data-team="${team.id}" style="--c:${team.color}"><b>¡Rebote!</b><small>${ctx.role === 'host' ? esc(team.name) : 'Pedidlo antes que nadie'}</small></button>`).join('')
		return `<p class="status">Rebote en juego${offer.title ? `: «${esc(offer.title)}»` : ''}.</p><p class="muted">${what}</p>${buttons ? `<div class="steals">${buttons}</div>` : ''}`
	}

	function stealButtons(s: Snapshot) {
		if (!s.guess?.stealable) return ''
		return s.teams
			.filter((team) => team.id !== s.actor && team.steals > 0 && mine(team))
			.map((team) => `<button class="steal" data-act="steal" data-team="${team.id}" style="--c:${team.color}"><b>¡Robo!</b><small>${ctx.role === 'host' ? `${esc(team.name)} · ` : ''}${team.steals === 1 ? 'queda 1' : `quedan ${team.steals}`} · ${POINTS.stealPenalty} si falláis</small></button>`)
			.join('')
	}

	/**
	 * The rival this device judges for: a phone's own team. The TV only stands in when no rival has
	 * a phone, so the people with a phone in hand are the ones who judge. Alone, the team itself.
	 */
	function judgeTeam(s: Snapshot): Team | undefined {
		const rivals = s.teams.length === 1 ? s.teams : s.teams.filter((team) => team.id !== s.actor)
		if (ctx.role === 'host' && rivals.some((team) => team.pads > 0)) return undefined
		return rivals.find((team) => mine(team))
	}

	/** Voice mode after «¡Lo sé!»: the same on every device, with the buttons only where a rival can use them */
	function claimedHtml(s: Snapshot) {
		const g = s.guess!
		const actor = s.teams[s.actor]
		const judge = judgeTeam(s)
		const who = `<b style="color:${actor.color}">${esc(actor.name)}</b>`
		if (!g.answer) {
			return `<p class="status">¡${who} lo sabe! Que lo diga en voz alta.</p>
				${judge ? actButton(judge.id, 'uncover', 'Destapar', 'primary wide') : '<p class="muted">Cuando lo hayan dicho, un rival destapa la respuesta.</p>'}`
		}
		// Whoever answered, naming another film of the saga is worth the saga point
		const sagaButton = g.answer.saga && judge ? actButton(judge.id, 'judge', 'Solo la saga', 'ghost', 'data-v="saga"') : ''
		return `<p class="answer">${esc(g.answer.title)}</p>${g.answer.saga ? `<p class="muted">Saga: ${esc(g.answer.saga)}</p>` : ''}
			${judge
				? `<p>¿Lo ha dicho bien ${who}?</p><div class="row">${actButton(judge.id, 'judge', 'Acertó', 'primary', 'data-v="right"')}${sagaButton}${actButton(judge.id, 'judge', 'Falló', 'ghost', 'data-v="wrong"')}</div>`
				: `<p class="muted">Un rival decide si ${who} lo ha dicho bien.</p>`}`
	}

	function guessHtml(s: Snapshot) {
		const g = s.guess!
		const actor = s.teams[s.actor]
		if (s.opts.aloud && g.claimed) return `${claimedHtml(s)}<p class="msg" id="msg"></p>`
		const steals = stealButtons(s)
		if (!mine(actor)) {
			const where = actor.pads && ctx.role !== 'pad' ? ' desde su mando' : ''
			return `<p class="status">${s.kind === 'steal' ? 'Roba' : 'Responde'} <b style="color:${actor.color}">${esc(actor.name)}</b>${where}.</p><p class="msg" id="msg"></p>${steals ? `<div class="steals">${steals}</div>` : ''}`
		}
		const t = actor.id
		const busy = g.hinting ? 'disabled' : ''
		// Against the clock, the button to stop it is the biggest thing on the phone
		// Aloud, «¡Lo sé!» stops any clock; typing, «¡Para!» only freezes the hidden poster's reveal
		const stop = !s.timer?.running ? ''
			: s.opts.aloud ? actButton(t, 'know', '¡Lo sé! ¡Para!', 'primary wide stop', busy)
			: s.unveil?.running ? actButton(t, 'know', '¡Para!', 'primary wide stop', busy) : ''
		const typing = `<label>¿Qué película es?<input id="guess" type="text" autocomplete="off" placeholder="Escribe el título y elige de la lista" data-team="${t}" ${busy}></label><ul class="sugg" id="sugg"></ul>`
		const body = s.opts.aloud
			? `<p>Si lo sabéis, pulsad y decidlo en voz alta.</p>${stop || actButton(t, 'know', '¡Lo sé!', 'primary wide', busy)}`
			: `${stop}${typing}`
		const helps = `${g.canOpen ? actButton(t, 'open', s.clue ? 'Más pista' : 'Abrir plano') : ''}${g.canHint ? actButton(t, 'hint', s.clue ? 'Última pista' : '¡A la moviola!') : ''}${actButton(t, 'giveup', s.kind === 'turn' ? 'No lo sé' : 'Paso', 'ghost', busy)}`
		return `${body}<p class="msg" id="msg"></p><div class="row">${helps}</div>${steals ? `<div class="steals">${steals}</div>` : ''}`
	}

	function placeHtml(s: Snapshot) {
		const p = s.place!
		const actor = s.teams[s.actor]
		const can = mine(actor)
		const aimed = p.line.find((item) => 'slot' in item && item.slot === p.aim)
		// Nobody can guess any more, so the room may know which film it was; the year is still to place
		const placeTitle = p.title ? `<p class="place-title">«${esc(p.title)}»</p>` : ''
		const aimLabel = aimed && 'label' in aimed ? aimed.label : ''
		if (!can) {
			// The whole line at a glance, with the gap the team is pointing at
			const row = p.line.map((item) => 'card' in item
				? `<div class="chip"><b>${item.card.year}</b><small>${esc(item.card.title)}</small></div>`
				: `<div class="mark${item.slot === p.aim ? ' aimed' : ''}">${item.slot === p.aim ? '<i>?</i>' : ''}</div>`).join('')
			return `${placeTitle}<p class="${p.tone}">${esc(p.msg)}</p>
				<p class="muted">Coloca <b style="color:${actor.color}">${esc(actor.name)}</b>${actor.pads && ctx.role !== 'pad' ? ' desde su mando' : ''}.</p>
				${aimLabel ? `<p class="aim-label" style="--c:${actor.color}">¿${esc(aimLabel)}?</p>` : ''}
				<div class="line-row" style="--c:${actor.color}">${row}</div>`
		}
		const line = p.line.map((item) => 'card' in item
			? `<div class="card"><span class="year">${item.card.year}</span><span>${esc(item.card.title)}</span></div>`
			: `<button class="slot${item.slot === p.aim ? ' aimed' : ''}" data-act="aim" data-team="${actor.id}" data-i="${item.slot}" aria-pressed="${item.slot === p.aim}">${esc(item.label)}</button>`).join('')
		const confirm = p.aim != null ? actButton(actor.id, 'slot', 'Colocar aquí', 'primary wide', `data-i="${p.aim}"`) : '<p class="muted">Tocad un hueco para elegirlo; la pantalla lo enseña a todos antes de colocar.</p>'
		return `${placeTitle}<p class="${p.tone}">${esc(p.msg)}</p>
			<p class="muted">${esc(p.help)}</p>
			<div class="strip" style="--c:${actor.color}">${line}</div>
			${confirm}
			<div class="row">${actButton(actor.id, 'skip', 'No lo sé', 'ghost')}</div>`
	}

	function revealHtml(s: Snapshot) {
		const r = s.reveal!
		const owner = s.teams[s.owner]
		const canNext = ctx.role === 'host' || mine(owner)
		return `<div class="reveal">${r.poster ? `<img alt="" src="${imageUrl(r.poster, 'w185')}">` : ''}
			<div><h2>${esc(r.title)}</h2><p class="muted">Estrenada en ${r.year}${r.saga ? ` · ${esc(r.saga)}` : ''}</p>
			${r.log.map((line) => `<p class="${line.tone}">${esc(line.text)}</p>`).join('')}</div></div>
			${canNext ? actButton(owner.id, 'next', r.last ? 'Ver resultado' : 'Siguiente turno', 'primary wide') : ''}`
	}

	function passHtml(s: Snapshot) {
		const actor = s.teams[s.actor]
		return `<div class="clap"><div class="clap-top"></div><div class="clap-body"><small>Escena ${s.turn + 1} · le toca a</small><strong style="color:${actor.color}">${esc(actor.name)}</strong></div></div>
			${mine(actor) ? actButton(actor.id, 'ready', '¡Acción!', 'primary wide') : `<p class="status">Esperando a que ${esc(actor.name)} diga acción…</p>`}`
	}

	function renderControls(s: Snapshot) {
		let html = ''
		if (s.error) html = `<p class="bad">${esc(s.error)}</p>${ctx.role === 'host' ? actButton(s.actor, 'ready', 'Reintentar', 'primary wide') : ''}`
		else if (s.phase === 'loading') html = '<div class="loading"><div class="reel"></div><p class="muted">Preparando la película…</p></div>'
		else if (s.phase === 'guess') html = guessHtml(s)
		else if (s.phase === 'rebound') html = offerHtml(s)
		else if (s.phase === 'place') html = placeHtml(s)
		else if (s.phase === 'reveal') html = revealHtml(s)
		else if (s.phase === 'pass') html = passHtml(s)
		// On a phone, the first thing to read is what your team should do now
		const step = ctx.role === 'pad' && !s.error ? padStep(s, ctx.team) : null
		if (step) html = `<p class="step ${step.tone}">${esc(step.text)}</p>${html}`
		const repainted = setHtml('controls', html)
		const msg = root.querySelector('#msg')
		if (msg) msg.textContent = s.guess?.msg ?? ''
		if (repainted && ctx.role !== 'viewer') root.querySelector<HTMLInputElement>('#guess:not([disabled])')?.focus({ preventScroll: true })
	}

	// ── Sala de espera y final ──────────────────────────────────────────────────

	function optionsHtml(o: Options) {
		const select = (key: keyof Options, label: string, options: [string | number | boolean, string][]) =>
			`<label>${label}<select data-opt="${key}">${options.map(([value, text]) => `<option value="${value}"${String(o[key]) === String(value) ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`
		const toggle = (key: keyof Options, label: string) => `<label class="check"><input type="checkbox" data-opt="${key}"${o[key] ? ' checked' : ''}> ${label}</label>`
		return `<p class="opt-title">Qué se adivina<small>en cada turno sale una de las elegidas</small></p>
			<div class="picks">${CLUE_KINDS.map((kind) => `<button class="pick" data-ui="clue" data-kind="${kind.id}" aria-pressed="${(o.clues ?? []).includes(kind.id)}">${esc(kind.name)}</button>`).join('')}</div>
			<p class="opt-title">Categorías<small>se mezclan las que elijas</small></p>
			<div class="picks">${CATEGORIES.map((c, i) => `<button class="pick" data-ui="cat" data-i="${i}" aria-pressed="${o.cats.includes(i)}">${esc(c.name)}</button>`).join('')}</div>
			<div class="row">
				${select('rounds', 'Rondas por equipo', [[5, '5'], [8, '8'], [12, '12']])}
				${select('answerTime', 'Tiempo para responder', [[20, '20 s'], [30, '30 s'], [45, '45 s'], [0, 'Sin límite']])}
				${select('zoom', 'Dificultad', [[false, 'Fotograma completo'], [true, 'Recorte ampliado']])}
				${select('aloud', 'Respuesta', [[true, 'En voz alta (en grupo)'], [false, 'Escribir el título']])}
				${select('trailer', 'Pista de 5 segundos', [[false, 'Ráfaga de fotogramas'], [true, 'Trozo del tráiler']])}
				${select('depth', 'Películas', [[15, 'Muy conocidas'], [50, 'Conocidas'], [150, 'Para cinéfilos']])}
			</div>
			<div class="row checks">
				${toggle('steal', 'Robo')}${select('stealsPerTeam', 'Robos por equipo', [[1, '1'], [2, '2'], [3, '3']])}
				${toggle('rebound', 'Rebote de película')}${toggle('lineRebound', 'Rebote de línea')}
				${toggle('noShorts', 'Sin cortos (menos de 30 min)')}
			</div>`
	}

	function qrSvg(url: string) {
		const qr = qrcode(0, 'M')
		qr.addData(url)
		qr.make()
		return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
	}

	let lobbyStep: 'config' | 'teams' = 'config'

	function lobbyHtml(s: Snapshot) {
		const teams = s.teams.map((team) => `<div class="seat" style="--c:${team.color}">
				${ctx.host ? `<button class="token" data-ui="avatar" data-team="${team.id}" title="Cambiar personaje">${chr(team, 'happy')}</button>` : `<div class="token">${chr(team, 'happy')}</div>`}
				${ctx.host ? `<input class="name" data-keep="1" data-ui="name" data-team="${team.id}" value="${esc(team.name)}" maxlength="28" aria-label="Nombre del equipo">` : `<div class="who"><b>${esc(team.name)}</b></div>`}
				<small>${team.pads ? `${team.pads} mando${team.pads > 1 ? 's' : ''}` : 'sin mando'}</small>
			</div>`).join('')
		if (!ctx.host) {
			const me = ctx.team != null ? s.teams[ctx.team] : null
			// A controller names its own team here; `data-keep` stops a repaint from eating the typing
			const naming = me ? `<label class="team-name" style="--c:${me.color}">El nombre de vuestro equipo
				<input class="name" data-keep="1" data-ui="name" data-team="${me.id}" value="${esc(me.name)}" maxlength="28"></label>` : ''
			return `<div class="panel"><h2>Sala ${esc(s.room)}</h2>
				<p>${me ? `Sois <b style="color:${me.color}">${esc(me.name)}</b>. ` : ''}Esperando a que empiece la partida en la pantalla…</p>
				${naming}
				<div class="seats">${teams}</div></div>`
		}
		// Two steps, so the QR code and the teams come once the game is set up and not all at once
		if (lobbyStep === 'config') {
			return `<div class="lobby one-step">
				<div class="panel">
					<p class="lobby-step">Paso 1 de 2</p>
					<h2>La partida</h2>
					${optionsHtml(s.opts)}
					${playedHtml(ctx.host.playedCount)}
					${s.error ? `<p class="bad">${esc(s.error)}</p>` : ''}
					<button class="primary wide big" data-ui="step" data-step="teams">Siguiente: equipos y mandos</button>
				</div>
			</div>`
		}
		return `<div class="lobby">
			<div class="panel join">
				<h2>Unirse con el móvil</h2>
				<div class="qr">${ctx.joinUrl ? qrSvg(ctx.joinUrl) : ''}</div>
				<p class="code">${esc(s.room)}</p>
				<p class="muted">Escanead el código o entrad en <b>${esc((ctx.joinUrl ?? '').replace(/^https?:\/\//, '').replace(/\?.*$/, ''))}</b> y escribid el código de sala. Cada móvil elige ser mando de un equipo o espectador.</p>
				<p class="muted">Los equipos sin mando juegan desde esta pantalla.</p>
			</div>
			<div class="panel">
				<p class="lobby-step">Paso 2 de 2</p>
				<h2>Equipos</h2>
				<div class="seats">${teams}</div>
				<div class="row">
					<button class="ghost" data-ui="addTeam"${s.teams.length >= MAX_TEAMS ? ' disabled' : ''}>Añadir equipo</button>
					<button class="ghost" data-ui="removeTeam"${s.teams.length <= 1 ? ' disabled' : ''}>Quitar el último</button>
				</div>
				<p class="muted">Cada equipo puede cambiar su nombre desde su mando.</p>
				${s.error ? `<p class="bad">${esc(s.error)}</p>` : ''}
				<button class="primary wide big" data-ui="start">Empezar</button>
				<button class="ghost wide" data-ui="step" data-step="config">Volver a los ajustes de la partida</button>
			</div>
		</div>`
	}

	function playedHtml(count: number) {
		if (!count) return ''
		const movies = count === 1 ? '1 película' : `${count} películas`
		return `<p class="muted">Ya se han jugado ${movies} en esta pantalla: no se repiten mientras queden otras.
			<button class="ghost small" data-ui="forget">Olvidar películas jugadas</button></p>`
	}

	function endHtml(s: Snapshot) {
		const sorted = [...s.teams].sort((a, b) => b.score - a.score || b.timeline.length - a.timeline.length)
		const top = Math.max(1, ...sorted.map((t) => t.score))
		const tie = sorted.length > 1 && sorted[0].score === sorted[1].score && sorted[0].timeline.length === sorted[1].timeline.length
		const title = sorted.length < 2 ? 'Fin de la partida' : tie ? '¡Empate!' : `Gana ${esc(sorted[0].name)}`
		return `<div class="panel end">
			<h2 class="winner" style="color:${tie ? 'inherit' : sorted[0].color}">${title}</h2>
			<div class="podium">${sorted.map((team, i) => `<div class="bar" style="--c:${team.color};--w:${Math.max(6, Math.round((Math.max(0, team.score) / top) * 100))}%;--d:${i * 0.15}s"><i></i><div><span class="pos">${i + 1}º</span><span class="token">${chr(team, i === 0 && !tie ? 'party' : tie ? 'happy' : 'sulk')}</span><span><b>${esc(team.name)}</b> · ${team.score} puntos · ${team.timeline.length} películas</span></div></div>`).join('')}</div>
			<h2>Líneas de tiempo</h2>
			${s.teams.map((team) => `<p><b style="color:${team.color}">${esc(team.name)}</b><br><span class="muted">${team.timeline.map((c) => `${c.year} ${esc(c.title)}`).join(' · ')}</span></p>`).join('')}
			${ctx.host ? '<div class="row"><button class="primary" data-ui="start">Jugar otra</button><button class="ghost" data-ui="lobby">Cambiar equipos o ajustes</button></div>' : ''}
			${creditsHtml()}
		</div>`
	}

	/** Who the game owes what to, at the end of every game, like a film's closing credits */
	function creditsHtml() {
		const line = (credit: Credit) => `<li><b>${esc(credit.what)}:</b> ${esc(credit.who)}${credit.note ? ` <span class="muted">· ${esc(credit.note)}</span>` : ''}</li>`
		const thanks = SPECIAL_THANKS.length ? `<p class="thanks"><b>Agradecimientos especiales:</b> ${SPECIAL_THANKS.map(esc).join(', ')}</p>` : ''
		return `<section class="credits"><h3>Créditos</h3><ul>${[...CREDITS, ...SOUND_CREDITS].map(line).join('')}</ul>${thanks}</section>`
	}

	// ── Efectos ─────────────────────────────────────────────────────────────────

	function playFx(s: Snapshot, effects: Fx[]) {
		for (const fx of effects) {
			const team = fx.team != null ? s.teams[fx.team] : undefined
			const seat = fx.team != null ? root.querySelector<HTMLElement>(`[data-seat="${fx.team}"]`) : null
			const good = fx.kind === 'correct' || fx.kind === 'placed'
			const bad = fx.kind === 'wrong' || fx.kind === 'misplaced'
			if (fx.kind === 'correct') confetti(70, team?.color)
			if (good) replay(seat, 'jump')
			if (bad) replay(seat, 'shake')
			// La cara acompaña, con una variante distinta cada vez. El id del efecto hace de semilla,
			// así todos los dispositivos ven la misma.
			if (team && good) flash(team.id, pickMood('correct', fx.id))
			if (team && bad) flash(team.id, pickMood('wrong', fx.id))
			if (team && fx.kind === 'rebound') flash(team.id, pickMood('eager', fx.id))
			if (team && fx.kind === 'score' && fx.text?.startsWith('-')) flash(team.id, pickMood('penalty', fx.id))
			if (fx.kind === 'steal' && s.owner !== fx.team) flash(s.owner, pickMood('robbed', fx.id))
			if (fx.kind === 'end') confetti(180)
			if (fx.kind === 'score' && seat && fx.text) {
				replay(seat.querySelector('.score'), 'bump')
				if (!MOTION) continue
				const box = seat.getBoundingClientRect()
				const float = document.createElement('span')
				float.className = `float${fx.text.startsWith('-') ? ' neg' : ''}`
				float.textContent = fx.text
				float.style.left = `${box.right - 70}px`
				float.style.top = `${box.top}px`
				$('floats').append(float)
				setTimeout(() => float.remove(), 1300)
			}
		}
	}

	// ── Phone nudge ─────────────────────────────────────────────────────────────

	let lastAttention: string | null = null

	/** Buzzes once when the team has something new to do: vibrates, or chimes where it can't (iPhones) */
	function nudge(s: Snapshot) {
		const key = attentionKey(s, ctx.team)
		if (key === lastAttention) return
		lastAttention = key
		if (!key) return
		const vibrated = 'vibrate' in navigator && navigator.vibrate([140, 70, 140])
		if (!vibrated) playSound('turn')
	}

	// ── Announcer card ──────────────────────────────────────────────────────────

	const CARD_MS = 2000
	let cardTimer = 0

	/** One big card for what just happened, so the whole room can follow from across the room */
	function showAnnouncement(s: Snapshot, card: Announcement) {
		const face = card.team != null ? s.teams[card.team] : undefined
		const moodSet = card.tone === 'good' ? 'correct' : card.tone === 'bad' ? 'wrong' : card.kind === 'steal' ? 'stealing' : 'eager'
		const color = face?.color ?? 'var(--amber)'
		const box = $('announce')
		box.innerHTML = `<div class="card-in ${card.tone} act-${card.kind}" style="--c:${color}">
			${face ? `<div class="hero">${chr(face, pickMood(moodSet, card.id))}</div>` : ''}
			<strong>${esc(card.headline)}</strong>
			${card.detail ? `<span>${esc(card.detail)}</span>` : ''}
		</div>`
		box.hidden = false
		replay(box.firstElementChild, 'pop')
		clearTimeout(cardTimer)
		// A timer rather than animationend: with reduced motion there is no animation to end
		cardTimer = window.setTimeout(() => { box.hidden = true }, CARD_MS)

		if (MOTION && card.big) {
			const wash = $('flash')
			wash.style.setProperty('--c', color)
			wash.hidden = false
			replay(wash, 'wash')
			setTimeout(() => { wash.hidden = true }, 700)
		}
		if (MOTION && card.kind === 'wrong') {
			const burn = $('burn')
			burn.hidden = false
			replay(burn, 'burning')
			setTimeout(() => { burn.hidden = true }, 1500)
		}
		if (ctx.role === 'host') playSound(card.kind, card.id)
	}

	// ── Entrada del usuario ─────────────────────────────────────────────────────

	if (ctx.role !== 'viewer') {
		// Sound needs a user gesture first; the tap on «Empezar» (or any other) unlocks it. Phones only
		// use it for the «your turn» chime when they can't vibrate.
		root.addEventListener('pointerdown', unlockSound)
		root.addEventListener('keydown', unlockSound)
	}

	root.addEventListener('click', (event) => {
		const button = (event.target as HTMLElement).closest<HTMLElement>('button')
		if (!button || !snap) return
		const data = button.dataset
		if (data.act) {
			const team = Number(data.team)
			const cmd = (data.act === 'guess' ? { a: 'guess', id: Number(data.id), title: data.title ?? '' }
				: data.act === 'slot' || data.act === 'aim' ? { a: data.act, i: Number(data.i) }
				: data.act === 'judge' ? { a: 'judge', v: data.v }
				: { a: data.act }) as Command
			return ctx.act(team, cmd)
		}
		const host = ctx.host
		if (data.ui === 'sound') {
			setMuted(!isMuted())
			return renderMarquee(snap)
		}
		if (data.ui === 'changeTeam') return ctx.changeTeam?.()
		if (data.ui === 'step') {
			lobbyStep = data.step === 'teams' ? 'teams' : 'config'
			return void setHtml('full', lobbyHtml(snap))
		}
		if (data.ui === 'fullscreen') {
			const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
			return void done.catch(() => {})
		}
		if (!host) return
		if (data.ui === 'adjust') host.adjustScore(Number(data.team), Number(data.delta))
		if (data.ui === 'avatar') host.cycleAvatar(Number(data.team))
		if (data.ui === 'addTeam') host.addTeam()
		if (data.ui === 'removeTeam') host.removeLastTeam()
		if (data.ui === 'start') void host.start()
		if (data.ui === 'lobby') host.backToLobby()
		if (data.ui === 'forget') host.forgetPlayed()
		if (data.ui === 'cat') {
			const index = Number(data.i)
			const cats = snap.opts.cats.includes(index) ? snap.opts.cats.filter((c) => c !== index) : [...snap.opts.cats, index]
			host.setOptions({ cats })
		}
		if (data.ui === 'clue') {
			const kind = data.kind as ClueKind
			const current = snap.opts.clues ?? []
			const clues = current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind]
			// At least one kind stays on: a game needs something to guess from
			if (clues.length) host.setOptions({ clues })
		}
	})

	// Tapping a team name selects it whole: the made-up name is there to be replaced, not edited
	root.addEventListener('focusin', (event) => {
		const field = event.target as HTMLInputElement
		if (field.dataset?.ui === 'name') field.select()
	})

	root.addEventListener('change', (event) => {
		const field = event.target as HTMLInputElement | HTMLSelectElement
		if (field.dataset.ui === 'name') {
			const team = Number(field.dataset.team)
			if (ctx.host) return ctx.host.renameTeam(team, field.value)
			// A controller may only name the team it plays for
			if (ctx.role === 'pad' && team === ctx.team) ctx.act(team, { a: 'rename', name: field.value })
			return
		}
		if (!ctx.host) return
		const key = field.dataset.opt as keyof Options | undefined
		if (!key) return
		const value = field instanceof HTMLInputElement && field.type === 'checkbox' ? field.checked
			: field.value === 'true' ? true : field.value === 'false' ? false : Number(field.value)
		ctx.host.setOptions({ [key]: value })
	})

	// Un campo de nombre con foco aplaza el repintado: se pone al día al salir de él
	root.addEventListener('focusout', () => setTimeout(() => snap && paint(snap, snap), 0))

	root.addEventListener('input', (event) => {
		const input = event.target as HTMLInputElement
		if (input.id !== 'guess') return
		clearTimeout(searchTimer)
		const query = input.value.trim()
		const list = root.querySelector('#sugg')
		if (query.length < 2) { if (list) list.innerHTML = ''; return }
		searchTimer = window.setTimeout(async () => {
			const seq = ++searchSeq
			const data = await ctx.search('/search/movie', { query, language: 'es-ES', include_adult: false }).catch(() => ({ results: [] }))
			const target = root.querySelector('#sugg')
			if (seq !== searchSeq || !target) return
			const seen = new Set<string>()
			// Sin año en la lista: sería una pista para la línea de tiempo
			target.innerHTML = (data.results ?? [])
				.filter((m: any) => m.title && !seen.has(m.title.toLowerCase()) && seen.add(m.title.toLowerCase()))
				.slice(0, 5)
				.map((m: any) => `<li><button data-act="guess" data-team="${esc(input.dataset.team)}" data-id="${m.id}" data-title="${esc(m.title)}">${esc(m.title)}</button></li>`)
				.join('')
		}, 300)
	})

	// Vida propia: cada poco, un personaje tranquilo hace un gesto al azar
	setInterval(() => {
		const idle = [...root.querySelectorAll('.seat .chr.mood-calm, .seat .chr.mood-plotting, .seat .chr.mood-happy, .seat .chr.mood-thinking, .seat .chr.mood-bored, .seat .chr.mood-hmm, .seat .chr.mood-smug')]
		const pick = idle[Math.floor(Math.random() * idle.length)]
		if (!pick) return
		const act = IDLE_ACTS[Math.floor(Math.random() * IDLE_ACTS.length)]
		pick.classList.add(act)
		setTimeout(() => pick.classList.remove(act), 1700)
	}, 2300)

	// ── Pintado ─────────────────────────────────────────────────────────────────

	function paint(s: Snapshot, previous: Snapshot | null) {
		const actor = s.teams[s.actor]
		const inGame = s.phase !== 'lobby' && s.phase !== 'end'
		root.style.setProperty('--team', inGame && actor ? actor.color : 'var(--amber)')
		root.dataset.phase = s.phase
		// The TV (and a viewer on another screen) fits the game in one screen; see `html.tv-game` in style.css
		document.documentElement.classList.toggle('tv-game', inGame && ctx.role !== 'pad')
		root.classList.toggle('my-turn', ctx.role === 'pad' && inGame && s.phase !== 'rebound' && ctx.team === s.actor) // on an offer it is nobody's turn yet
		if (ctx.role === 'pad') nudge(s)
		$('layout').hidden = !inGame
		$('full').hidden = inGame
		renderMarquee(s)
		if (inGame) {
			const line = tvLine(s)
			setHtml('tvLine', line ? `<span class="${line.tone}">${esc(line.text)}</span>` : '')
			renderStage(s, previous)
			renderSeats(s)
			renderControls(s)
		} else {
			$('screen').classList.add('closed')
			// A new visit to the lobby (after a game) starts again from the game's settings
			if (s.phase !== 'lobby') lobbyStep = 'config'
			setHtml('full', s.phase === 'lobby' ? lobbyHtml(s) : endHtml(s))
			lastHtml.delete('controls')
		}
	}

	return {
		update(s: Snapshot) {
			if (snap && s.room === snap.room && s.v < snap.v) return // llegó atrasada
			const previous = snap
			snap = s
			paint(s, previous)
			const fresh = (s.fx ?? []).filter((fx) => fx.id > lastFx)
			if (fresh.length) {
				lastFx = Math.max(...fresh.map((fx) => fx.id))
				if (previous) { // al entrar a mitad de partida no se reproducen efectos viejos
					playFx(s, fresh)
					const card = announce(s, fresh)
					if (card) showAnnouncement(s, card)
				}
			}
		},
		/** A short bubble in a corner of the screen, such as a phone joining a team */
		toast(text: string) {
			const bubble = document.createElement('p')
			bubble.className = 'toast'
			bubble.textContent = text // the device name comes from the phone: text, never HTML
			$('toasts').append(bubble)
			setTimeout(() => bubble.remove(), 4500)
		},
		setStatus(next: ChannelStatus) {
			status = next
			if (snap) renderMarquee(snap)
		},
	}
}
