import { describe, expect, it } from 'vitest';
import { environmentForHost } from '../environment.ts';

describe('environmentForHost', () => {
	it('files each box under its own environment', () => {
		expect(environmentForHost('https://dev.smartjobseeker.com')).toBe('development');
		expect(environmentForHost('https://preview.smartjobseeker.com')).toBe('preview');
		expect(environmentForHost('https://www.smartjobseeker.com')).toBe('production');
	});

	it('files the bare domain as production, as the browser sees it', () => {
		expect(environmentForHost('smartjobseeker.com')).toBe('production');
		expect(environmentForHost('www.smartjobseeker.com')).toBe('production');
	});

	it('files anything else as development', () => {
		expect(environmentForHost('localhost')).toBe('development');
		expect(environmentForHost('')).toBe('development');
	});
});
