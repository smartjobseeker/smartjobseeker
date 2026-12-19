import { describe, expect, it } from 'vitest';
import { blendMatchScore } from '../match-score.js';

const withDescription = { descriptionLength: 2000, skillCount: 8 };

describe('blendMatchScore', () => {
	it('weighs the model 65% and the skill match 35%', () => {
		expect(blendMatchScore({ llmScore: 80, skillMatchPercentage: 60, ...withDescription })).toBe(
			73
		);
	});

	it('rounds a half point up, as Math.round does', () => {
		// 15 * 0.65 + 25 * 0.35 = 18.5: a recorded match shows 19.
		expect(blendMatchScore({ llmScore: 15, skillMatchPercentage: 25, ...withDescription })).toBe(
			19
		);
	});

	it('caps a posting without a description at 60 when it lists five skills or fewer', () => {
		expect(
			blendMatchScore({
				llmScore: 95,
				skillMatchPercentage: 100,
				descriptionLength: 0,
				skillCount: 5
			})
		).toBe(60);
	});

	it('caps a posting without a description at 75 when it lists more skills', () => {
		expect(
			blendMatchScore({
				llmScore: 95,
				skillMatchPercentage: 100,
				descriptionLength: 50,
				skillCount: 6
			})
		).toBe(75);
	});

	it('caps a posting with no skills and a short description at 40', () => {
		// The shape of an Impactpool stub: a title, a few lines, no skill list.
		expect(
			blendMatchScore({
				llmScore: 85,
				skillMatchPercentage: 0,
				descriptionLength: 463,
				skillCount: 0
			})
		).toBe(40);
		// Stricter than the no-description cap, which a skill list earns.
		expect(
			blendMatchScore({
				llmScore: 95,
				skillMatchPercentage: 0,
				descriptionLength: 0,
				skillCount: 0
			})
		).toBe(40);
	});

	it('does not count a posting with no skills as thin once it says enough', () => {
		expect(
			blendMatchScore({
				llmScore: 90,
				skillMatchPercentage: 0,
				descriptionLength: 600,
				skillCount: 0
			})
		).toBe(59);
	});

	it('does not count a short posting as thin when it lists skills', () => {
		expect(
			blendMatchScore({
				llmScore: 90,
				skillMatchPercentage: 50,
				descriptionLength: 300,
				skillCount: 3
			})
		).toBe(76);
	});

	it('leaves a score below the cap alone', () => {
		expect(
			blendMatchScore({
				llmScore: 40,
				skillMatchPercentage: 20,
				descriptionLength: 0,
				skillCount: 2
			})
		).toBe(33);
	});
});
