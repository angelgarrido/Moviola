import { describe, expect, it } from 'vitest'
import { ALARM_MS, FASTEST_MS, REVEAL_DONE, SLOWEST_MS, beat, mosaicCells, revealShare } from '../tempo'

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

describe('the hidden poster keeps pace with its clock', () => {
	it.each([
		[0, 0],
		[REVEAL_DONE / 2, 0.5],
		[REVEAL_DONE, 1],
		[1, 1],
		[-0.2, 0],
		[Number.NaN, 0],
	])('at %f of the time the reveal is %f done', (progress, share) => {
		expect(revealShare(progress)).toBeCloseTo(share, 5)
	})

	it('is whole before the time is up, not at the last instant', () => {
		expect(REVEAL_DONE).toBeLessThan(1)
		expect(REVEAL_DONE).toBeGreaterThanOrEqual(0.8)
	})

	it('the mosaic starts with a few big blocks and ends fine', () => {
		expect(mosaicCells(0)).toBe(4)
		expect(mosaicCells(REVEAL_DONE)).toBe(64)
		expect(mosaicCells(1)).toBe(64)
	})

	it('the mosaic gets finer by the same factor in equal times, so it never seems to stall', () => {
		const steps = [0, 0.25, 0.5, 0.75, 1].map((share) => mosaicCells(share * REVEAL_DONE))
		expect(steps).toEqual([4, 8, 16, 32, 64])
	})

	it('by a third of the time the mosaic already shows more than twice the detail it began with', () => {
		expect(mosaicCells(1 / 3)).toBeGreaterThan(8)
	})
})
