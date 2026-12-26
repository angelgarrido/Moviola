import { describe, expect, it } from 'vitest'
import { ALARM_MS, FASTEST_MS, SLOWEST_MS, beat } from '../tempo'

describe('tension under the clock', () => {
	it.each([
		['a full clock', 30000, 30000, SLOWEST_MS],
		['half the time left', 15000, 30000, (SLOWEST_MS + FASTEST_MS) / 2],
		['almost no time left', 0, 30000, FASTEST_MS],
	])('beats slowly to fast: %s', (_, left, total, gap) => {
		expect(beat(left, total).gap).toBeCloseTo(gap, 5)
	})

	it('beats faster as time runs out, at every step', () => {
		const gaps = [30000, 20000, 10000, 5000, 1000].map((left) => beat(left, 30000).gap)
		expect([...gaps].sort((a, b) => b - a)).toEqual(gaps)
	})

	it.each([
		[ALARM_MS + 1, false],
		[ALARM_MS, true],
		[500, true],
	])('sounds the alarm only in the last seconds (%i ms left: %s)', (left, alarm) => {
		expect(beat(left, 30000).alarm).toBe(alarm)
	})

	it('keeps the same pace for a short clock as for a long one at the same share of time left', () => {
		expect(beat(7500, 15000).gap).toBeCloseTo(beat(15000, 30000).gap, 5)
	})

	it.each([[-100], [Number.NaN]])('copes with a reading of %f ms left', (left) => {
		expect(beat(left, 30000).gap).toBe(FASTEST_MS)
	})
})
