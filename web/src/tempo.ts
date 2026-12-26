// The pace of the tension under a clock: a heartbeat that speeds up as time runs out, with an
// alarm in the last seconds. Pure: the TV plays it, this only says when.

/** Between beats with the whole clock left, and with none */
export const SLOWEST_MS = 900
export const FASTEST_MS = 220
/** The last stretch, when the beat turns into an alarm */
export const ALARM_MS = 3000

/** The gap before the next beat, and whether it is an alarm. By share of time left, so any clock feels the same. */
export function beat(leftMs: number, totalMs: number): { gap: number; alarm: boolean } {
	const share = Number.isFinite(leftMs) && totalMs > 0 ? Math.min(1, Math.max(0, leftMs / totalMs)) : 0
	return { gap: FASTEST_MS + (SLOWEST_MS - FASTEST_MS) * share, alarm: share > 0 && leftMs <= ALARM_MS }
}

// The hidden poster's reveal. It has to feel as fast as its clock: the eye sees detail double, not
// add up, so every effect moves by equal factors in equal times, and the poster is whole a little
// before the time is up instead of at the last instant.

/** The share of the clock at which the poster is completely revealed */
export const REVEAL_DONE = 0.9
const MOSAIC_FIRST = 4
const MOSAIC_LAST = 64

/** How far the reveal has got (0 to 1) when `progress` (0 to 1) of the clock has gone */
export function revealShare(progress: number): number {
	return Number.isFinite(progress) ? Math.min(1, Math.max(0, progress / REVEAL_DONE)) : 0
}

/** Blocks across the mosaic: 4, 8, 16, 32 and 64 at equal steps of the reveal */
export function mosaicCells(progress: number): number {
	return Math.round(MOSAIC_FIRST * (MOSAIC_LAST / MOSAIC_FIRST) ** revealShare(progress))
}
