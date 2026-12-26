import { describe, expect, it } from 'vitest'
import { deviceName, joinMessage } from '../device'

describe('device name from the browser', () => {
	it.each([
		['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', 'iPhone'],
		['an iPad', 'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1', 'iPad'],
		['an Android phone with its model', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', 'Android (Pixel 7)'],
		['an Android phone that hides its model', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', 'Android'],
		['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Mac'],
		['a Windows PC', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'PC con Windows'],
		['anything else', 'SomethingUnusual/1.0', 'Un dispositivo'],
	])('names %s', (_, userAgent, name) => {
		expect(deviceName(userAgent)).toBe(name)
	})
})

describe('join bubble', () => {
	it('says which device joined which team', () => {
		expect(joinMessage('iPhone', 'Los Spoilers')).toBe('«iPhone» se ha unido a «Los Spoilers»')
	})

	it('says when a device only watches', () => {
		expect(joinMessage('iPad', null)).toBe('«iPad» mira como espectador')
	})

	it.each([
		['a missing name', undefined, '«Un dispositivo» se ha unido a «Rojos»'],
		['a blank name', '   ', '«Un dispositivo» se ha unido a «Rojos»'],
		['a very long name', 'x'.repeat(100), `«${'x'.repeat(40)}» se ha unido a «Rojos»`],
	])('copes with %s sent by a phone', (_, device, text) => {
		expect(joinMessage(device as string | undefined, 'Rojos')).toBe(text)
	})
})
