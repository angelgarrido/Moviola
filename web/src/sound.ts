// Sounds for the host screen, synthesised with the Web Audio API: no audio files to license or
// download. Only the screen plays them; ten phones playing the same sound slightly out of sync
// would be noise. Without Web Audio, or until someone taps the page, the game is silent.
import type { AnnouncedKind } from './announce'

export type SoundKind = AnnouncedKind | 'clapper' | 'tick' | 'turn'

const MUTED_KEY = 'moviolaMuted'
let audio: AudioContext | null = null
let muted = readMuted()

function readMuted() {
	try {
		return localStorage.getItem(MUTED_KEY) === '1'
	} catch {
		return false
	}
}

export const isMuted = () => muted

export function setMuted(value: boolean) {
	muted = value
	try {
		localStorage.setItem(MUTED_KEY, value ? '1' : '0')
	} catch {
		// not remembered, but still applies until the page closes
	}
}

/** Browsers only allow sound after a user gesture: call this from a click or key press */
export function unlockSound() {
	if (typeof AudioContext === 'undefined') return
	audio ??= new AudioContext()
	if (audio.state === 'suspended') void audio.resume()
}

/** Plays one variant of the sound, picked by `seed` so a repeated moment doesn't always sound the same */
export function playSound(kind: SoundKind, seed = 0) {
	if (muted || !audio || audio.state !== 'running') return
	const variants = SOUNDS[kind]
	variants[Math.abs(Math.floor(seed)) % variants.length](audio, audio.currentTime + 0.01)
}

// ── Building blocks ─────────────────────────────────────────────────────────

interface ToneOptions {
	type?: OscillatorType
	volume?: number
	/** Glides to this frequency by the end of the note */
	slideTo?: number
	/** Wobble depth in Hz, for the sad trombone's last note */
	vibrato?: number
}

function tone(a: AudioContext, start: number, freq: number, duration: number, options: ToneOptions = {}) {
	const { type = 'triangle', volume = 0.25, slideTo, vibrato } = options
	const osc = a.createOscillator()
	const gain = a.createGain()
	osc.type = type
	osc.frequency.setValueAtTime(freq, start)
	if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration)
	if (vibrato) {
		const lfo = a.createOscillator()
		const depth = a.createGain()
		lfo.frequency.value = 6
		depth.gain.value = vibrato
		lfo.connect(depth).connect(osc.frequency)
		lfo.start(start)
		lfo.stop(start + duration)
	}
	// Short attack and release: without them every note starts and ends with a click
	gain.gain.setValueAtTime(0, start)
	gain.gain.linearRampToValueAtTime(volume, start + 0.015)
	gain.gain.setValueAtTime(volume, start + duration * 0.7)
	gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
	osc.connect(gain).connect(a.destination)
	osc.start(start)
	osc.stop(start + duration + 0.02)
}

/** A burst of filtered noise: clapperboard, hit, whoosh */
function noise(a: AudioContext, start: number, duration: number, options: { volume?: number; filter?: number; sweepTo?: number } = {}) {
	const { volume = 0.4, filter = 2000, sweepTo } = options
	const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * duration), a.sampleRate)
	const data = buffer.getChannelData(0)
	for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
	const source = a.createBufferSource()
	const band = a.createBiquadFilter()
	const gain = a.createGain()
	source.buffer = buffer
	band.type = 'bandpass'
	band.frequency.setValueAtTime(filter, start)
	if (sweepTo) band.frequency.exponentialRampToValueAtTime(sweepTo, start + duration)
	gain.gain.setValueAtTime(volume, start)
	gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
	source.connect(band).connect(gain).connect(a.destination)
	source.start(start)
}

const notes = (a: AudioContext, start: number, freqs: number[], step: number, options?: ToneOptions) =>
	freqs.forEach((freq, i) => tone(a, start + i * step, freq, step * 1.6, options))

// ── The sounds ──────────────────────────────────────────────────────────────

type Sound = (a: AudioContext, start: number) => void

const SOUNDS: Record<SoundKind, Sound[]> = {
	correct: [
		(a, t) => notes(a, t, [523, 659, 784, 1047], 0.09), // rising arpeggio
		(a, t) => { tone(a, t, 1319, 0.5, { type: 'sine' }); tone(a, t + 0.12, 1760, 0.7, { type: 'sine' }) }, // ding-ding
		(a, t) => { tone(a, t, 988, 0.08, { type: 'square', volume: 0.12 }); tone(a, t + 0.08, 1319, 0.4, { type: 'square', volume: 0.12 }) }, // coin
	],
	wrong: [
		(a, t) => { tone(a, t, 110, 0.22, { type: 'square', volume: 0.18 }); tone(a, t + 0.27, 104, 0.4, { type: 'square', volume: 0.18 }) }, // buzzer
		(a, t) => { notes(a, t, [392, 370, 349], 0.28, { type: 'sawtooth', volume: 0.14 }); tone(a, t + 0.84, 330, 0.9, { type: 'sawtooth', volume: 0.14, vibrato: 8 }) }, // sad trombone
		(a, t) => tone(a, t, 320, 0.35, { type: 'sine', volume: 0.35, slideTo: 70 }), // bonk
		(a, t) => tone(a, t, 1400, 0.7, { type: 'sine', volume: 0.2, slideTo: 260 }), // slide whistle down
		(a, t) => { tone(a, t, 150, 0.18, { type: 'sawtooth', volume: 0.16 }); tone(a, t + 0.22, 140, 0.3, { type: 'sawtooth', volume: 0.16 }) }, // honk
	],
	placed: [
		(a, t) => { noise(a, t, 0.05, { filter: 3000 }); notes(a, t + 0.06, [784, 1175], 0.1, { type: 'sine' }) }, // clack and chime
		(a, t) => notes(a, t, [659, 988], 0.11), // two notes up
	],
	misplaced: [
		(a, t) => { tone(a, t, 130, 0.3, { type: 'sine', volume: 0.4, slideTo: 60 }); noise(a, t, 0.12, { filter: 300, volume: 0.3 }) }, // thud
		(a, t) => notes(a, t, [494, 349], 0.16, { type: 'square', volume: 0.12 }), // two notes down
	],
	know: [
		(a, t) => { tone(a, t, 440, 0.12, { type: 'square', volume: 0.14 }); tone(a, t + 0.12, 660, 0.35, { type: 'square', volume: 0.14 }) }, // game-show buzz-in
		(a, t) => notes(a, t, [880, 1319], 0.08, { type: 'sine' }), // bright ding
	],
	uncover: [
		(a, t) => { for (let i = 0; i < 8; i++) noise(a, t + i * 0.05, 0.04, { filter: 900, volume: 0.25 }); [392, 523, 659].forEach((f) => tone(a, t + 0.42, f, 0.7, { volume: 0.14 })) }, // drum roll and chord
	],
	steal: [
		(a, t) => { noise(a, t, 0.25, { filter: 500, volume: 0.5 }); tone(a, t, 90, 0.35, { type: 'sine', volume: 0.5, slideTo: 45 }) }, // hard hit
		(a, t) => { noise(a, t, 0.35, { filter: 400, sweepTo: 4000, volume: 0.3 }); noise(a, t + 0.33, 0.2, { filter: 600, volume: 0.5 }) }, // whoosh and hit
	],
	rebound: [
		(a, t) => { tone(a, t, 180, 0.15, { type: 'sine', volume: 0.3, slideTo: 620 }); tone(a, t + 0.15, 620, 0.3, { type: 'sine', volume: 0.25, slideTo: 300 }) }, // boing
	],
	end: [
		(a, t) => { notes(a, t, [523, 523, 523, 659], 0.13); [523, 659, 784].forEach((f) => tone(a, t + 0.55, f, 1.1, { volume: 0.15 })) }, // short fanfare
	],
	clapper: [(a, t) => noise(a, t, 0.06, { filter: 2500, volume: 0.6 })],
	tick: [(a, t) => noise(a, t, 0.03, { filter: 5000, volume: 0.25 })],
	// On a phone that can't vibrate: «it's your turn»
	turn: [(a, t) => { tone(a, t, 784, 0.16, { type: 'sine', volume: 0.35 }); tone(a, t + 0.16, 1175, 0.3, { type: 'sine', volume: 0.35 }) }],
}
