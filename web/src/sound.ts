// Sounds for the host screen, synthesised with the Web Audio API: no audio files to license or
// download. Only the screen plays them (a phone plays one chime when it can't vibrate); ten phones
// playing the same sound slightly out of sync would be noise. Without Web Audio, or until someone
// taps the page, the game is silent.
import type { AnnouncedKind } from './announce'

export type SoundKind = AnnouncedKind | 'clapper' | 'tick' | 'turn' | 'clock' | 'alarm' | 'reel'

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
	const fresh = !audio
	audio ??= new AudioContext()
	if (audio.state === 'suspended') void audio.resume()
	if (fresh) void loadRecordings(audio)
}

/** Plays one variant of the sound, picked by `seed` so a repeated moment doesn't always sound the same */
export function playSound(kind: SoundKind, seed = 0) {
	if (muted || !audio || audio.state !== 'running') return
	const variants = SOUNDS[kind]
	const start = audio.currentTime + 0.01
	if (variants.length) variants[Math.abs(Math.floor(seed)) % variants.length](audio, start)
	const recording = RECORDINGS[kind]
	const buffer = recording && recordings.get(recording.file)
	if (buffer) playRecording(audio, buffer, start, recording.volume)
}

// ── Recordings ──────────────────────────────────────────────────────────────
// A few moments sound better with a real recording than synthesised (a crowd, applause, a
// projector). They are optional files in `web/public/sounds/` (see docs/sounds.md): each one
// plays under the moment's synthesised sound, and a missing file just leaves the synthesised one.

const RECORDINGS: Partial<Record<SoundKind, { file: string; volume: number }>> = {
	correct: { file: 'applause', volume: 0.55 },
	end: { file: 'cheer', volume: 0.7 },
	wrong: { file: 'aww', volume: 0.6 },
	steal: { file: 'ooh', volume: 0.6 },
	reel: { file: 'projector', volume: 0.5 },
}
/** Long enough for the moment; a long applause shouldn't run over the next one */
const RECORDING_MAX_S = 3.5
const recordings = new Map<string, AudioBuffer>()

async function loadRecordings(a: AudioContext) {
	const files = new Set(Object.values(RECORDINGS).map((recording) => recording!.file))
	await Promise.all([...files].map(async (file) => {
		try {
			const response = await fetch(`${import.meta.env.BASE_URL}sounds/${file}.mp3`)
			// Not added: the synthesised sound plays alone. A site answers a missing file with its page, as HTML.
			if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return
			recordings.set(file, await a.decodeAudioData(await response.arrayBuffer()))
		} catch {
			// unreadable or offline: the synthesised sound plays alone
		}
	}))
}

function playRecording(a: AudioContext, buffer: AudioBuffer, start: number, volume: number) {
	const source = a.createBufferSource()
	const gain = a.createGain()
	const length = Math.min(buffer.duration, RECORDING_MAX_S)
	source.buffer = buffer
	gain.gain.setValueAtTime(volume, start)
	gain.gain.setValueAtTime(volume, start + Math.max(0, length - 0.6))
	gain.gain.linearRampToValueAtTime(0.0001, start + length) // fades out rather than cutting
	source.connect(gain)
	out(a, gain, 0.15) // a recording has its own room; just a touch of ours
	source.start(start)
	source.stop(start + length + 0.05)
}

// ── Output chain ────────────────────────────────────────────────────────────
// Everything goes through one compressor, so several sounds at once never clip, and part of it
// through a short room reverb, which makes the synthesised sounds feel less like a test tone.
// Built once per audio context, so an offline context (for checking) gets its own.

interface Bus {
	dry: GainNode
	wet: GainNode
}

const buses = new WeakMap<BaseAudioContext, Bus>()

function bus(a: BaseAudioContext): Bus {
	const known = buses.get(a)
	if (known) return known
	const compressor = a.createDynamicsCompressor()
	compressor.threshold.value = -16
	compressor.knee.value = 12
	compressor.ratio.value = 5
	compressor.attack.value = 0.004
	compressor.release.value = 0.2
	compressor.connect(a.destination)
	const master = a.createGain()
	master.gain.value = 0.85
	master.connect(compressor)
	const dry = a.createGain()
	dry.connect(master)
	const reverb = a.createConvolver()
	reverb.buffer = roomImpulse(a, 1.4)
	const wet = a.createGain()
	wet.gain.value = 0.3
	wet.connect(reverb).connect(master)
	const created = { dry, wet }
	buses.set(a, created)
	return created
}

/** A decaying burst of noise: the sound of a small room, for the reverb */
function roomImpulse(a: BaseAudioContext, seconds: number) {
	const length = Math.floor(a.sampleRate * seconds)
	const impulse = a.createBuffer(2, length, a.sampleRate)
	for (let channel = 0; channel < 2; channel++) {
		const data = impulse.getChannelData(channel)
		for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
	}
	return impulse
}

/** Sends a sound to the output, with `reverb` of it also going to the room (0 = dry) */
function out(a: BaseAudioContext, node: AudioNode, reverb = 1) {
	const { dry, wet } = bus(a)
	node.connect(dry)
	if (!reverb) return
	const send = a.createGain()
	send.gain.value = reverb
	node.connect(send).connect(wet)
}

// ── Building blocks ─────────────────────────────────────────────────────────

interface VoiceOptions {
	type?: OscillatorType
	volume?: number
	attack?: number
	/** Glides to this frequency by the end of the note */
	slideTo?: number
	/** Wobble depth in Hz, and its speed */
	vibrato?: number
	vibratoRate?: number
	/** Cents between the oscillators of one note: a few make it thicker, like an ensemble */
	detune?: number
	voices?: number
	/** A lowpass that opens or closes over the note, for brass and «wah» sounds */
	filter?: number
	filterTo?: number
	reverb?: number
}

function voice(a: BaseAudioContext, start: number, freq: number, duration: number, options: VoiceOptions = {}) {
	const { type = 'triangle', volume = 0.25, attack = 0.012, slideTo, vibrato, vibratoRate = 6, detune = 0, voices = 1, filter, filterTo, reverb = 1 } = options
	const gain = a.createGain()
	// Short attack, a little sustain, then an exponential release: no clicks at either end
	gain.gain.setValueAtTime(0.0001, start)
	gain.gain.exponentialRampToValueAtTime(volume, start + attack)
	gain.gain.setValueAtTime(volume, start + Math.max(attack, duration * 0.6))
	gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
	let head: AudioNode = gain
	if (filter) {
		const lowpass = a.createBiquadFilter()
		lowpass.type = 'lowpass'
		lowpass.Q.value = 4
		lowpass.frequency.setValueAtTime(filter, start)
		if (filterTo) lowpass.frequency.exponentialRampToValueAtTime(filterTo, start + duration)
		gain.connect(lowpass)
		head = lowpass
	}
	out(a, head, reverb)
	for (let n = 0; n < voices; n++) {
		const osc = a.createOscillator()
		osc.type = type
		osc.frequency.setValueAtTime(freq, start)
		if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration)
		osc.detune.value = voices > 1 ? detune * (n / (voices - 1) - 0.5) * 2 : 0
		if (vibrato) {
			const lfo = a.createOscillator()
			const depth = a.createGain()
			lfo.frequency.value = vibratoRate
			depth.gain.value = vibrato
			lfo.connect(depth).connect(osc.frequency)
			lfo.start(start)
			lfo.stop(start + duration)
		}
		const share = a.createGain()
		share.gain.value = 1 / voices
		osc.connect(share).connect(gain)
		osc.start(start)
		osc.stop(start + duration + 0.05)
	}
}

/** A bell: inharmonic partials that die away at different speeds */
function bell(a: BaseAudioContext, start: number, freq: number, duration = 1.2, volume = 0.22) {
	const partials: [number, number][] = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]]
	for (const [ratio, level] of partials) voice(a, start, freq * ratio, duration / ratio ** 0.4, { type: 'sine', volume: volume * level, attack: 0.003 })
}

interface NoiseOptions {
	volume?: number
	type?: BiquadFilterType
	filter?: number
	filterTo?: number
	q?: number
	attack?: number
	reverb?: number
}

/** Filtered noise: hits, whooshes, cymbals, the clapperboard */
function noise(a: BaseAudioContext, start: number, duration: number, options: NoiseOptions = {}) {
	const { volume = 0.4, type = 'bandpass', filter = 2000, filterTo, q = 1, attack = 0.002, reverb = 1 } = options
	const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * duration), a.sampleRate)
	const data = buffer.getChannelData(0)
	for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
	const source = a.createBufferSource()
	const shape = a.createBiquadFilter()
	const gain = a.createGain()
	source.buffer = buffer
	shape.type = type
	shape.Q.value = q
	shape.frequency.setValueAtTime(filter, start)
	if (filterTo) shape.frequency.exponentialRampToValueAtTime(filterTo, start + duration)
	gain.gain.setValueAtTime(0.0001, start)
	gain.gain.exponentialRampToValueAtTime(volume, start + attack)
	gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
	source.connect(shape).connect(gain)
	out(a, gain, reverb)
	source.start(start)
}

/** A drum: a quick pitch drop, the body of a kick or a timpani */
function drum(a: BaseAudioContext, start: number, freq: number, duration: number, volume = 0.5) {
	voice(a, start, freq, duration, { type: 'sine', volume, attack: 0.002, slideTo: freq * 0.45, reverb: 0.5 })
}

const notes = (a: BaseAudioContext, start: number, freqs: number[], step: number, options?: VoiceOptions) =>
	freqs.forEach((freq, i) => voice(a, start + i * step, freq, step * 1.7, options))

const chord = (a: BaseAudioContext, start: number, freqs: number[], duration: number, options?: VoiceOptions) =>
	freqs.forEach((freq) => voice(a, start, freq, duration, options))

const BRASS: VoiceOptions = { type: 'sawtooth', voices: 3, detune: 12, filter: 900, filterTo: 2600, attack: 0.03, volume: 0.13 }

// Note frequencies, so the sounds read as music
const C4 = 261.6, E4 = 329.6, F4 = 349.2, G4 = 392, A4 = 440, B4 = 493.9
const C5 = 523.3, E5 = 659.3, G5 = 784, C6 = 1046.5, E6 = 1318.5, G6 = 1568

// ── The sounds ──────────────────────────────────────────────────────────────

type Sound = (a: BaseAudioContext, start: number) => void

/** Every sound, with its variants. Exported only so they can be rendered offline and checked. */
export const SOUNDS: Record<SoundKind, Sound[]> = {
	correct: [
		(a, t) => { notes(a, t, [C5, E5, G5, C6], 0.08, { volume: 0.2 }); chord(a, t + 0.34, [C5, E5, G5, C6], 0.9, { type: 'triangle', volume: 0.1 }); bell(a, t + 0.34, G6, 0.8, 0.08) }, // arpeggio into a chord
		(a, t) => { bell(a, t, E6, 1.1); bell(a, t + 0.14, G6, 1.3) }, // ding-ding
		(a, t) => { voice(a, t, B4 * 2, 0.07, { type: 'square', volume: 0.1, reverb: 0.4 }); voice(a, t + 0.07, E6, 0.5, { type: 'square', volume: 0.1, reverb: 0.6 }); chord(a, t + 0.1, [C5, E5, G5], 0.7, { type: 'sine', volume: 0.07 }) }, // coin with a pad
	],
	wrong: [
		(a, t) => { chord(a, t, [110, 116.5], 0.22, { type: 'square', volume: 0.14, filter: 1100, reverb: 0.3 }); chord(a, t + 0.27, [104, 110], 0.42, { type: 'square', volume: 0.14, filter: 1100, filterTo: 500, reverb: 0.3 }) }, // buzzer
		(a, t) => { // sad trombone: each note sags a little, the last one wobbles and fades
			const tone: VoiceOptions = { type: 'sawtooth', voices: 2, detune: 8, filter: 700, filterTo: 1400, volume: 0.15, attack: 0.04 }
			;[G4, 370, F4].forEach((f, i) => voice(a, t + i * 0.32, f, 0.36, { ...tone, slideTo: f * 0.97 }))
			voice(a, t + 0.96, E4, 1.1, { ...tone, slideTo: E4 * 0.94, vibrato: 7, vibratoRate: 5.5, filterTo: 500 })
		},
		(a, t) => { voice(a, t, 330, 0.32, { type: 'sine', volume: 0.4, slideTo: 70, attack: 0.002, reverb: 0.4 }); noise(a, t, 0.05, { filter: 1500, volume: 0.25, reverb: 0 }) }, // bonk
		(a, t) => voice(a, t, 1500, 0.8, { type: 'sine', volume: 0.18, slideTo: 240, vibrato: 18, vibratoRate: 9 }), // slide whistle down
		(a, t) => [0, 0.32].forEach((d, i) => voice(a, t + d, i ? 233 : 247, 0.34, { type: 'sawtooth', voices: 2, detune: 10, volume: 0.26, filter: 350, filterTo: 1800, attack: 0.02 })), // muted «wah-wah»
	],
	placed: [
		(a, t) => { noise(a, t, 0.05, { filter: 1800, q: 6, volume: 0.45, reverb: 0.3 }); voice(a, t, 880, 0.05, { type: 'sine', volume: 0.2, reverb: 0.2 }); bell(a, t + 0.07, E6, 0.7, 0.15); bell(a, t + 0.17, B4 * 4, 0.9, 0.12) }, // wood block and chime
		(a, t) => notes(a, t, [E5, B4 * 2], 0.11, { volume: 0.18 }), // two notes up
	],
	misplaced: [
		(a, t) => { drum(a, t, 120, 0.35, 0.5); noise(a, t, 0.14, { type: 'lowpass', filter: 400, volume: 0.3, reverb: 0.3 }) }, // thud
		(a, t) => notes(a, t, [C5, G4], 0.18, { type: 'triangle', volume: 0.18 }), // «uh-oh»
	],
	steal: [
		(a, t) => { // whoosh, hit and a minor brass stab
			noise(a, t, 0.32, { filter: 300, filterTo: 5000, q: 2, volume: 0.28, attack: 0.15 })
			drum(a, t + 0.3, 85, 0.45, 0.55)
			noise(a, t + 0.3, 0.2, { type: 'lowpass', filter: 900, volume: 0.35, reverb: 0.4 })
			chord(a, t + 0.3, [A4 / 2, C4, E4], 0.6, { ...BRASS, filterTo: 1200 })
		},
		(a, t) => { drum(a, t, 70, 0.5, 0.6); noise(a, t, 0.25, { type: 'lowpass', filter: 700, volume: 0.4 }); chord(a, t + 0.02, [110, 130.8, 164.8], 0.7, { ...BRASS, volume: 0.12 }) }, // a heavy hit
	],
	rebound: [
		(a, t) => { voice(a, t, 160, 0.16, { type: 'sine', volume: 0.32, slideTo: 640, reverb: 0.4 }); voice(a, t + 0.16, 640, 0.42, { type: 'sine', volume: 0.26, slideTo: 300, vibrato: 30, vibratoRate: 14, reverb: 0.5 }) }, // spring
	],
	end: [
		(a, t) => { // brass fanfare over a timpani roll
			for (let i = 0; i < 10; i++) drum(a, t + i * 0.06, 65, 0.12, 0.08 + i * 0.02)
			notes(a, t, [G4, G4, G4], 0.14, BRASS)
			voice(a, t + 0.42, C5, 0.3, BRASS)
			chord(a, t + 0.72, [C4, E4, G4, C5], 1.4, { ...BRASS, volume: 0.12, filterTo: 3200 })
			bell(a, t + 0.72, C6, 1.4, 0.1)
		},
	],
	know: [
		(a, t) => { chord(a, t, [440, 660], 0.12, { type: 'square', volume: 0.12, reverb: 0.3 }); chord(a, t + 0.12, [660, 990], 0.32, { type: 'square', volume: 0.12, filter: 4000, filterTo: 1500 }); bell(a, t + 0.12, E6, 0.6, 0.08) }, // buzz-in
		(a, t) => { bell(a, t, C6, 0.6); bell(a, t + 0.08, E6, 0.8) }, // bright ding
	],
	uncover: [
		(a, t) => { // drum roll, cymbal and a chord
			for (let i = 0; i < 12; i++) noise(a, t + i * 0.045, 0.06, { filter: 1200, q: 0.8, volume: 0.08 + i * 0.02, reverb: 0.3 })
			noise(a, t + 0.56, 1.3, { type: 'highpass', filter: 6000, volume: 0.22 })
			drum(a, t + 0.56, 90, 0.4, 0.4)
			chord(a, t + 0.56, [G4, C5, E5], 0.9, { type: 'triangle', volume: 0.1 })
		},
	],
	clapper: [(a, t) => { noise(a, t, 0.05, { filter: 2500, q: 1.5, volume: 1, reverb: 0.5 }); noise(a, t + 0.018, 0.06, { filter: 1800, q: 1.5, volume: 0.8, reverb: 0.5 }) }],
	tick: [(a, t) => noise(a, t, 0.025, { type: 'highpass', filter: 4500, volume: 0.25, reverb: 0.2 })],
	// On a phone that can't vibrate: «it's your turn»
	turn: [(a, t) => { bell(a, t, G5, 0.5, 0.3); bell(a, t + 0.15, C6, 0.7, 0.3) }],
	// Tension under a clock: a clock going «tic-tac», played alternately, faster as time runs out
	clock: [
		(a, t) => { noise(a, t, 0.03, { filter: 3800, q: 9, volume: 0.9, reverb: 0.25 }); voice(a, t, 2100, 0.035, { type: 'sine', volume: 0.2, attack: 0.001, reverb: 0.2 }) }, // tic
		(a, t) => { noise(a, t, 0.035, { filter: 2300, q: 9, volume: 0.9, reverb: 0.25 }); voice(a, t, 1300, 0.04, { type: 'sine', volume: 0.2, attack: 0.001, reverb: 0.2 }) }, // tac
	],
	// The last seconds
	alarm: [(a, t) => voice(a, t, 1760, 0.1, { type: 'square', volume: 0.16, filter: 3500, reverb: 0.2 })],
	// The countdown's projector: only a recording, when there is one; the ticks carry it otherwise
	reel: [],
}
