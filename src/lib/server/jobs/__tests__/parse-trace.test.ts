/**
 * An import's trace is in the `import` sample group, which development keeps a
 * quarter of (SAMPLE_RATES in telemetry.ts). In the default group every import
 * would be kept, and nothing else would show it but the month's usage.
 */
import { expect, it, vi } from 'vitest';

const startTrace = vi.hoisted(() =>
	vi.fn(async (_options: unknown, work: () => unknown) => work())
);
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({
	profileOwnerId: async () => 'owner',
	runProfileAiChat: vi.fn(async () => ({ success: false, message: 'provider down' }))
}));
vi.mock('#lib/server/monitoring/telemetry.ts', async (original) => ({
	...(await original<typeof import('#lib/server/monitoring/telemetry.ts')>()),
	isTelemetryEnabled: () => true,
	isInTrace: () => false,
	startTrace
}));

const { parseJobDescriptionResult } = await import('../parse-job-description');

it('traces an import in the import sample group', async () => {
	await parseJobDescriptionResult('Engineer at Acme', { profileId: 1 });
	expect(startTrace).toHaveBeenCalledOnce();
	expect(startTrace.mock.calls[0][0]).toMatchObject({ name: 'import_job', sampleGroup: 'import' });
});
