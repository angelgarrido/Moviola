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
