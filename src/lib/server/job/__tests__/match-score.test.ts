import { describe, expect, it } from 'vitest';
import { blendMatchScore } from '../match-score.js';

const withDescription = { descriptionLength: 6000, skillCount: 15 };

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

	it('lifts that cap once a posting with no skills says enough', () => {
		const noSkills = { llmScore: 90, skillMatchPercentage: 0, skillCount: 0 };
		expect(blendMatchScore({ ...noSkills, descriptionLength: 600 })).toBe(47);
		expect(blendMatchScore({ ...noSkills, descriptionLength: 6000 })).toBe(58);
	});

	it('scores a perfect match higher the more the posting says', () => {
		const perfect = (skillCount: number, descriptionLength: number) =>
			blendMatchScore({
				llmScore: 100,
				skillMatchPercentage: 100,
				descriptionLength,
				skillCount
			});
		// Three skills and a few sentences used to score 100.
		expect(perfect(3, 752)).toBe(81);
		expect(perfect(6, 1000)).toBe(90);
		expect(perfect(10, 2000)).toBe(98);
		expect(perfect(15, 3000)).toBe(100);
	});

	it('leaves a weak match alone however little the posting says', () => {
		const weak = { llmScore: 40, skillMatchPercentage: 40, skillCount: 3 };
		expect(blendMatchScore({ ...weak, descriptionLength: 300 })).toBe(40);
		expect(blendMatchScore({ ...weak, descriptionLength: 6000 })).toBe(40);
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
