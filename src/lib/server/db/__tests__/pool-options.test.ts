import { describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_POOL_ACQUIRE_TIMEOUT_MS,
	DEFAULT_POOL_MAX,
	logIdleClientError,
	poolOptions
} from '../pool-options';

describe('poolOptions', () => {
	it('bounds the wait for a connection by default', () => {
		expect(poolOptions({})).toEqual({
			max: DEFAULT_POOL_MAX,
			connectionTimeoutMillis: DEFAULT_POOL_ACQUIRE_TIMEOUT_MS
		});
		expect(DEFAULT_POOL_ACQUIRE_TIMEOUT_MS).toBeGreaterThan(0);
	});

	it('takes both numbers from the environment', () => {
		expect(poolOptions({ SJS_DB_POOL_MAX: '25', SJS_DB_POOL_ACQUIRE_TIMEOUT_MS: '5000' })).toEqual({
			max: 25,
			connectionTimeoutMillis: 5000
		});
	});

	it('lets 0 switch the wait limit off, but not the pool', () => {
		const o = poolOptions({ SJS_DB_POOL_MAX: '0', SJS_DB_POOL_ACQUIRE_TIMEOUT_MS: '0' });
		expect(o.connectionTimeoutMillis).toBe(0);
		expect(o.max).toBe(DEFAULT_POOL_MAX);
	});

	it('falls back on anything that is not a whole number', () => {
		for (const bad of ['', '  ', 'ten', '-3', '2.5', 'NaN']) {
			expect(poolOptions({ SJS_DB_POOL_MAX: bad, SJS_DB_POOL_ACQUIRE_TIMEOUT_MS: bad })).toEqual({
				max: DEFAULT_POOL_MAX,
				connectionTimeoutMillis: DEFAULT_POOL_ACQUIRE_TIMEOUT_MS
			});
		}
	});
});

describe('logIdleClientError', () => {
	it('logs and does not throw', () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(() => logIdleClientError('pool')(new Error('terminating connection'))).not.toThrow();
		expect(spy).toHaveBeenCalledWith(expect.stringContaining('terminating connection'));
		spy.mockRestore();
	});
});
