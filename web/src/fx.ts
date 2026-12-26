// Efectos visuales que no forman parte del estado: confeti y reinicio de animaciones CSS.
export const MOTION = !matchMedia('(prefers-reduced-motion: reduce)').matches

const COLORS = ['#f6b93b', '#ff7a45', '#3ecf8e', '#eef2f7', '#e5484d', '#4da3ff']

export function confetti(amount: number, tint?: string) {
	if (!MOTION) return
	const canvas = document.getElementById('fx') as HTMLCanvasElement | null
	const ctx = canvas?.getContext('2d')
	if (!canvas || !ctx) return
	const width = (canvas.width = innerWidth)
	const height = (canvas.height = innerHeight)
	const colors = tint ? [tint, tint, ...COLORS] : COLORS
	const parts = Array.from({ length: amount }, () => ({
		x: width / 2 + (Math.random() - 0.5) * width * 0.4, y: height * 0.4,
		vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 14 - 4,
		size: 5 + Math.random() * 8, angle: Math.random() * 6, spin: (Math.random() - 0.5) * 0.5,
		color: colors[Math.floor(Math.random() * colors.length)],
	}))
	const started = performance.now()
	const DURATION = 2400
	const tick = (now: number) => {
		const age = now - started
		ctx.clearRect(0, 0, width, height)
		if (age > DURATION) return
		ctx.globalAlpha = Math.max(0, 1 - age / DURATION)
		for (const p of parts) {
			p.vy += 0.42; p.x += p.vx; p.y += p.vy; p.angle += p.spin
			ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.fillStyle = p.color
			ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66); ctx.restore()
		}
		requestAnimationFrame(tick)
	}
	requestAnimationFrame(tick)
}

/** Vuelve a lanzar una animación CSS quitando y poniendo la clase */
export function replay(element: Element | null, className: string) {
	if (!element) return
	element.classList.remove(className)
	void (element as HTMLElement).offsetWidth
	element.classList.add(className)
}
