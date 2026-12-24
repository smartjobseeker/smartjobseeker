import { describe, expect, it } from 'vitest';
import { assistantRequest, isAssistantRequest, readyTo } from '../assistant-requests.ts';

describe('asking for a review', () => {
	it('asks for a verdict that fits the text', () => {
		expect(readyTo('cover letter')).toBe('ready to send');
		expect(readyTo('answer')).toBe('ready to send');
		expect(readyTo('interview cheat sheet')).toBe('ready to use');
		expect(readyTo('story')).toBe('ready to use');
		expect(readyTo('post')).toBe('ready to publish');
	});

	it('does not ask what to change, which always gets an answer', () => {
		expect(assistantRequest('review', 'answer')).toBe(
			'Review the latest version of this answer: is it ready to send, or does something need fixing first?'
		);
	});

	it('is known as a button, and a typed message is not', () => {
		expect(isAssistantRequest(assistantRequest('review', 'interview cheat sheet'))).toBe(true);
		expect(isAssistantRequest('Is this answer ready to send?')).toBe(false);
	});
});
