import { describe, expect, it } from 'vitest';
import { defaultDeviceName, desktopServerFor, tunnelUrlFor } from './connect-target';

describe('connect target', () => {
	it("names the desktop app's server for the hosts it lists, Custom (null) otherwise", () => {
		expect(desktopServerFor('www.smartjobseeker.com')).toBe('Smart Job Seeker');
		expect(desktopServerFor('smartjobseeker.com')).toBe('Smart Job Seeker');
		expect(desktopServerFor('preview.smartjobseeker.com')).toBe('Preview');
		expect(desktopServerFor('dev.smartjobseeker.com')).toBe('Dev');
		expect(desktopServerFor('jobs.example.org')).toBeNull();
		expect(desktopServerFor(null)).toBe('Smart Job Seeker');
	});

	it('builds the tunnel URL from the host', () => {
		expect(tunnelUrlFor('jobs.example.org')).toBe('wss://jobs.example.org/tunnel');
		expect(tunnelUrlFor(null)).toBe('wss://www.smartjobseeker.com/tunnel');
	});

	it('names a first device after the system the browser runs on', () => {
		expect(defaultDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows PC');
		expect(defaultDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)')).toBe('Mac');
		expect(defaultDeviceName('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Linux PC');
		expect(defaultDeviceName('Mozilla/5.0 (Linux; Android 14)')).toBe('My computer');
		expect(defaultDeviceName(null)).toBe('My computer');
	});
});
