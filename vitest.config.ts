import { configDefaults, defineConfig } from 'vitest/config'

/**
 * One coverage floor for statements, branches, functions and lines alike (same approach as
 * `today`): per-metric or per-file thresholds churn on every refactor.
 * Measured 2026-12-26: statements 94.4%, branches 89.3%, functions 92.8%, lines 94.4%.
 * Raise it as tests are added; never lower it to make a change pass.
 */
const COVERAGE_FLOOR = 85

export default defineConfig({
	test: {
		// Reviewer agents check the repo out under .claude/worktrees; their copies are not this repo's tests
		exclude: [...configDefaults.exclude, '.claude/**'],
		coverage: {
			provider: 'v8',
			// Pure logic that runs without a browser or AWS. The DOM/network glue (ui.ts, main.ts,
			// realtime.ts, api.ts) and the Lambda handlers are checked by hand in `npm run demo`.
			include: ['web/src/game.ts', 'web/src/announce.ts', 'web/src/tempo.ts', 'web/src/session.ts', 'web/src/device.ts', 'web/src/narrate.ts', 'web/src/clues.ts', 'web/src/reload.ts', 'web/src/categories.ts', 'web/src/names.ts', 'web/src/tmdbCache.ts', 'functions/src/token.ts', 'functions/src/topics.ts'],
			reporter: ['text', 'lcov'],
			thresholds: {
				statements: COVERAGE_FLOOR,
				branches: COVERAGE_FLOOR,
				functions: COVERAGE_FLOOR,
				lines: COVERAGE_FLOOR,
			},
		},
	},
})
