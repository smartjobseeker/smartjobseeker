/**
 * Email Digest — HTML template and send logic
 *
 * Generates and sends a periodic email with top job matches for a profile.
 */

import { sendEmail } from './index';
import {
	button,
	card,
	escapeHtml,
	FONT,
	heading,
	INK,
	link,
	mailPage,
	MUTED,
	RULE
} from './layout';
import { getScoreGradient } from '#lib/score-colors.ts';
import { formatWorkLocation, formatJobType, formatExperienceLevel } from '#lib/format.ts';
import { PAY_VERDICT_LABELS, type PayVerdict } from '#lib/salary/pay-fit.ts';

export interface DigestJob {
	id: number;
	title: string;
	company: string | null;
	score: number;
	source_url: string | null;
	office_location: string | null;
	salary_min: number | null;
	salary_max: number | null;
	salary_currency: string | null;
	salary_period: string | null;
	/** Whether it pays their ask, when that could be read. */
	pay: PayVerdict | null;
	work_location: string[] | null;
	job_types: string[] | null;
	experience_levels: string[] | null;
	skills_required: string[] | null;
	skills_preferred: string[] | null;
	matched_skills: string[] | null;
	job_description: string | null;
	job_platform_name: string | null;
}

export interface DigestOptions {
	to: string;
	profileName: string;
	jobs: DigestJob[];
	minScore: number;
	appUrl: string;
	/** New matches left out for paying below the ask (Job Preferences' setting). */
	belowAsk?: number;
	/** When their daily jobs stop if they don't open SJS before then (job/daily-jobs.ts). */
	dailyJobsPauseAt?: Date | null;
}

const PAY_PILL_COLORS: Record<PayVerdict, [string, string]> = {
	meets: ['#dcfce7', '#15803d'],
	close: ['#fef3c7', '#b45309'],
	below: ['#fee2e2', '#b91c1c']
};

function formatSalary(
	min: number | null,
	max: number | null,
	currency: string | null,
	period: string | null
): string {
	if (!min && !max) return '';
	const curr = currency || 'USD';
	// Simple formatting for email (no Intl in all runtimes)
	const fmt = (n: number) => {
		const sym = curr === 'EUR' ? '€' : curr === 'GBP' ? '£' : curr === 'USD' ? '$' : `${curr} `;
		return `${sym}${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
	};
	let result = '';
	if (min && max && min === max) {
		result = fmt(min);
	} else if (min && max) {
		result = `${fmt(min)} – ${fmt(max)}`;
	} else if (min) {
		result = `From ${fmt(min)}`;
	} else if (max) {
		result = `Up to ${fmt(max)}`;
	}
	if (result && period) {
		result += ` / ${period}`;
	}
	return result;
}

function pillHtml(text: string, bgColor: string, textColor: string): string {
	return `<span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; background-color: ${bgColor}; color: ${textColor}; margin: 2px 2px 2px 0;">${escapeHtml(text)}</span>`;
}

function skillPillHtml(skill: string, isMatched: boolean): string {
	return isMatched
		? pillHtml(`✓ ${skill}`, '#dcfce7', '#15803d')
		: pillHtml(skill, '#f3f4f6', '#374151');
}

const SHOWN_SKILLS = 10;

/** A titled row of skills, the first ten and how many more; nothing without any. */
function skillsHtml(title: string, skills: string[] | null, matched: Set<string>): string {
	if (!skills?.length) return '';
	const pills = skills
		.slice(0, SHOWN_SKILLS)
		.map((s) => skillPillHtml(s, matched.has(s.toLowerCase())))
		.join('');
	const more =
		skills.length > SHOWN_SKILLS
			? `<span style="font-size:11px;color:${MUTED};">+${skills.length - SHOWN_SKILLS} more</span>`
			: '';
	return `<div style="margin-top:10px;">${sectionTitle(title)}${pills}${more}</div>`;
}

function sectionTitle(title: string): string {
	return `<div style="margin-bottom:4px;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${MUTED};">${title}</div>`;
}

function jobCard(job: DigestJob, appUrl: string): string {
	const salary = formatSalary(
		job.salary_min,
		job.salary_max,
		job.salary_currency,
		job.salary_period
	);
	const score = getScoreGradient(job.score);
	const pills = [
		...(job.work_location ?? []).map((l) => pillHtml(formatWorkLocation(l), '#ede9fe', '#6d28d9')),
		...(job.job_types ?? []).map((t) => pillHtml(formatJobType(t), '#dbeafe', '#1d4ed8')),
		...(job.experience_levels ?? []).map((e) =>
			pillHtml(formatExperienceLevel(e), '#fef3c7', '#92400e')
		)
	].join('');
	const matched = new Set((job.matched_skills ?? []).map((s) => s.toLowerCase()));
	const where = [job.company, job.office_location].filter(Boolean).join(' · ');
	const description = job.job_description
		? escapeHtml(job.job_description.slice(0, 300)) + (job.job_description.length > 300 ? '…' : '')
		: '';
	const details =
		skillsHtml('Required skills', job.skills_required, matched) +
		skillsHtml('Preferred skills', job.skills_preferred, matched) +
		(description
			? `<div style="margin-top:10px;">${sectionTitle('Description')}<div style="font-size:12px;line-height:1.5;color:${MUTED};white-space:pre-wrap;">${description}</div></div>`
			: '');
	const url = `${appUrl}/jobs/${job.id}`;

	return card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td valign="top" style="${FONT};color:${INK};">
            <div style="margin-bottom:4px;font-size:16px;font-weight:600;">${link(url, job.title || 'Untitled')}</div>
            ${where ? `<div style="margin-bottom:6px;font-size:13px;color:${MUTED};">${escapeHtml(where)}</div>` : ''}
            ${job.job_platform_name ? `<div style="margin-bottom:6px;font-size:12px;color:${MUTED};">via ${escapeHtml(job.job_platform_name)}</div>` : ''}
            ${pills ? `<div style="margin-bottom:6px;">${pills}</div>` : ''}
            ${salary ? `<div style="font-size:13px;font-weight:500;color:#15803d;">${escapeHtml(salary)}${job.pay ? ` ${pillHtml(PAY_VERDICT_LABELS[job.pay], ...PAY_PILL_COLORS[job.pay])}` : ''}</div>` : ''}
          </td>
          <td valign="top" align="right" width="52" style="padding-left:12px;">
            <div style="width:52px;height:48px;line-height:48px;border-radius:8px;text-align:center;${FONT};font-size:17px;font-weight:700;background:${score.bg};color:${score.text};">${job.score}%</div>
          </td>
        </tr></table>
        ${details ? `<div style="margin-top:12px;border-top:1px solid ${RULE};">${details}</div>` : ''}
        <div style="height:16px;line-height:16px;font-size:0;">&nbsp;</div>
        ${button(url, 'View job')}`);
}

/** From a week before the daily jobs pause, what keeps them going. Nothing before that. */
function pauseHtml({ dailyJobsPauseAt: at, appUrl }: DigestOptions): string {
	const left = at ? at.getTime() - Date.now() : Infinity;
	if (!at || left > 7 * 86_400_000) return '';
	const open = link(`${appUrl}/jobs`, 'Open Smart Job Seeker');
	if (left <= 0) {
		return `<p>Your daily jobs are paused: it is more than two weeks since you were here. ${open} and they start again.</p>`;
	}
	const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
	return `<p>Your daily jobs pause on ${day}, two weeks after your last visit. ${open} before then and they go on.</p>`;
}

function buildDigestHtml(opts: DigestOptions): string {
	const matches = `${opts.appUrl}/jobs?minScore=${opts.minScore}`;
	const n = opts.belowAsk ?? 0;
	const leftOut = n
		? `<p>${n} more paying below your ask ${n === 1 ? 'was' : 'were'} left out. ${link(`${matches}&pay=below`, n === 1 ? 'See it' : 'See them')}</p>`
		: '';

	return mailPage(
		card(`${heading(`New matches for ${opts.profileName}`)}
        <p>${opts.jobs.length} job${opts.jobs.length === 1 ? '' : 's'} matching score ${opts.minScore}+</p>
        ${leftOut}
        ${pauseHtml(opts)}
        ${button(matches, 'View all matches')}`) +
			opts.jobs.map((job) => jobCard(job, opts.appUrl)).join(''),
		`<p>You're receiving this because top matches by email are on for your "${escapeHtml(opts.profileName)}" profile. ${link(`${opts.appUrl}/jobs/import/notifications`, 'Email settings')}</p>`
	);
}

export async function sendDigestEmail(opts: DigestOptions): Promise<void> {
	const html = buildDigestHtml(opts);
	const subject = `${opts.jobs.length} new job match${opts.jobs.length === 1 ? '' : 'es'} for ${opts.profileName}`;

	await sendEmail({
		to: opts.to,
		subject,
		html,
		type: 'digest',
		metadata: {
			profileName: opts.profileName,
			jobCount: opts.jobs.length,
			minScore: opts.minScore,
			belowAsk: opts.belowAsk ?? 0
		}
	});
}
