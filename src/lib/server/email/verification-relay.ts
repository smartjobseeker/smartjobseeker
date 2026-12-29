/**
 * Email Verification Relay Service
 *
 * Handles generating unique verification email addresses per profile,
 * processing inbound verification emails, and linking them to active scraper runs.
 */

import { randomBytes } from 'crypto';
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, or } from 'drizzle-orm';
import {
	inbound_emails,
	api_keys,
	profiles,
	search_task_runs,
	search_tasks,
	users,
	verification_email_addresses
} from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { isDemoAccount } from '#lib/server/utils/api-helpers.ts';
import { loggedSender } from './logged-recipient';
import { asBackgroundWork } from '#lib/server/llm/background-work.ts';
import { parseVerificationEmail } from './verification-parser';

/**
 * The domain relay addresses are made on: `SJS_VERIFY_EMAIL_DOMAIN`, or
 * smartjobseeker.com when unset.
 *
 * Each instance needs a domain whose mail reaches its own webhook. Production
 * has smartjobseeker.com; preview and dev share preview.smartjobseeker.com,
 * which preview receives and passes on to dev (ops planning/PROD-MAIL.md).
 * Routing reads only the token (`extractTokenFromRecipient`), so an address
 * made on an earlier domain still finds its profile if its mail arrives.
 */
export function verifyDomain(): string {
	const set = String(getEnv('SJS_VERIFY_EMAIL_DOMAIN', '')).trim().toLowerCase().replace(/^@/, '');
	return set || 'smartjobseeker.com';
}

/** The relay address for a token, on this instance's domain. */
export function relayAddress(token: string): string {
	return `verify-${token}@${verifyDomain()}`;
}

/**
 * Get or create the verification email address for a profile.
 */
export async function getOrCreateVerificationAddress(profileId: number): Promise<{
	id: number;
	fullAddress: string;
	emailToken: string;
	isActive: boolean;
}> {
	// Check for existing address
	const existing = await db.query.verification_email_addresses.findFirst({
		where: eq(verification_email_addresses.profile_id, profileId)
	});

	if (existing) {
		return {
			id: existing.id,
			fullAddress: existing.full_address,
			emailToken: existing.email_token,
			isActive: existing.is_active
		};
	}

	// Generate new token and address
	const emailToken = newEmailToken();
	const fullAddress = relayAddress(emailToken);

	const [created] = await db
		.insert(verification_email_addresses)
		.values({
			profile_id: profileId,
			email_token: emailToken,
			full_address: fullAddress
		})
		.returning();

	return {
		id: created.id,
		fullAddress: created.full_address,
		emailToken: created.email_token,
		isActive: created.is_active
	};
}

/**
 * The random part of a relay address.
 *
 * The address is the whole of the secret: mail sent to it is read for a code
 * or a link, and a waiting import acts on what it finds. It used to be four
 * random bytes, eight characters anyone could run through. Twelve bytes now.
 * An address made before keeps working until its owner makes a new one, since
 * it is on file at whichever job board they gave it to.
 */
function newEmailToken(): string {
	return randomBytes(12).toString('hex');
}

/**
 * Regenerate a verification email address token (e.g., if compromised).
 */
export async function regenerateVerificationAddress(profileId: number): Promise<{
	fullAddress: string;
	emailToken: string;
}> {
	const emailToken = newEmailToken();
	const fullAddress = relayAddress(emailToken);

	await db
		.insert(verification_email_addresses)
		.values({
			profile_id: profileId,
			email_token: emailToken,
			full_address: fullAddress
		})
		.onConflictDoUpdate({
			target: verification_email_addresses.profile_id,
			set: {
				email_token: emailToken,
				full_address: fullAddress
			}
		});

	return { fullAddress, emailToken };
}

/**
 * Process an inbound verification email.
 *
 * 1. Look up the profile by email token
 * 2. Find an active blocked run for that profile
 * 3. Parse the email for verification code/link
 * 4. Store the email and write verification_data to the run
 * 5. Set user_response = "continue" so the polling loop picks it up
 */
export async function processInboundEmail(params: {
	recipientToken: string;
	fromAddress: string;
	subject: string | null;
	bodyText: string | null;
	bodyHtml: string | null;
}): Promise<{
	success: boolean;
	message: string;
	/** No address here has this token: the mail belongs to another instance, if any. */
	unknownToken?: boolean;
	profileId?: number;
	runId?: number;
	extractedCode?: string;
	extractedLink?: string;
}> {
	const { recipientToken, fromAddress, subject, bodyText, bodyHtml } = params;
	const recipientAddress = relayAddress(recipientToken);

	// 1. Find the verification address
	const verifyAddr = await db.query.verification_email_addresses.findFirst({
		where: eq(verification_email_addresses.email_token, recipientToken),
		with: { profile: true }
	});

	// Mail that is dropped is stored as who, to whom and when, without its
	// subject or text (a code is as often in the subject as in the body). An
	// unknown token is another instance's profile or a guess, and a disabled
	// address's owner turned it off: neither is ours to read.
	if (!verifyAddr) {
		await db.insert(inbound_emails).values({
			recipient: recipientAddress,
			handler: 'verification-relay',
			from_address: fromAddress,
			subject: null,
			body_text: null,
			body_html: null,
			status: 'dropped'
		});
		console.log(`[verification-relay] Unknown address, mail from ${loggedSender(fromAddress)}`);
		return { success: false, message: 'Unknown verification email token', unknownToken: true };
	}

	if (!verifyAddr.is_active) {
		await db.insert(inbound_emails).values({
			recipient: recipientAddress,
			handler: 'verification-relay',
			verification_address_id: verifyAddr.id,
			from_address: fromAddress,
			subject: null,
			body_text: null,
			body_html: null,
			status: 'dropped'
		});
		console.log(
			`[verification-relay] Disabled address for profile ${verifyAddr.profile_id} from ${loggedSender(fromAddress)}`
		);
		return {
			success: false,
			message: 'Verification email address is disabled'
		};
	}

	const profileId = verifyAddr.profile_id;
	const ownerId = verifyAddr.profile?.user_id ?? null;

	// Update last_used_at
	await db
		.update(verification_email_addresses)
		.set({
			last_used_at: new Date()
		})
		.where(eq(verification_email_addresses.id, verifyAddr.id));

	// 2. Find an active blocked run for this profile.
	//
	// The run can be either:
	//   (a) on a task this profile owns (the normal case), OR
	//   (b) a demo's task, running on a device of this address's user: the demo is
	//       signed in there as that user, so the site mails the code to them.
	//
	// The demo never sees the address or the email, only the worker does.
	const blockedRunResults = await db
		.select({
			id: search_task_runs.id,
			started_at: search_task_runs.started_at,
			taskOwnerId: profiles.user_id
		})
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_task_runs.search_task_id, search_tasks.id))
		.leftJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.leftJoin(users, eq(users.id, profiles.user_id))
		.leftJoin(api_keys, eq(api_keys.id, search_task_runs.api_key_id))
		.where(
			and(
				eq(search_task_runs.status, 'blocked'),
				or(
					eq(search_tasks.profile_id, profileId),
					ownerId ? and(eq(users.is_demo, true), eq(api_keys.user_id, ownerId)) : undefined
				)
			)
		)
		.orderBy(desc(search_task_runs.started_at))
		.limit(1);

	const blockedRun = blockedRunResults[0] ?? null;

	// 3. Parse the email. When that takes the model, its tokens are charged to
	// whoever's run the email unblocks: through a demo that is the demo
	// running the task, not the owner whose inbox received it, just as
	// the scrape itself is charged to the task's owner. With no run the model is
	// not asked: nothing would use its answer, and anybody who has the address
	// could spend its owner's credits a mail at a time (SEC-092).
	const chargeTo = blockedRun?.taskOwnerId ?? verifyAddr.profile?.user_id ?? null;
	const parsed = await asBackgroundWork(() =>
		parseVerificationEmail(subject, bodyText, bodyHtml, chargeTo, {
			askModel: blockedRun !== null
		})
	);

	// The import opens the link, and a demo's imports run in somebody else's
	// browser. Whoever has the address can mail it any link, so for a demo only a
	// code is taken; see `isDemoAccount`.
	if (parsed?.link && verifyAddr.profile?.user_id) {
		const owner = await db.query.users.findFirst({
			where: eq(users.id, verifyAddr.profile.user_id),
			columns: { is_demo: true }
		});
		if (owner && isDemoAccount(owner)) delete parsed.link;
	}

	// 4. Store the email record
	const [emailRecord] = await db
		.insert(inbound_emails)
		.values({
			recipient: recipientAddress,
			handler: 'verification-relay',
			verification_address_id: verifyAddr.id,
			run_id: blockedRun?.id || null,
			from_address: fromAddress,
			subject: subject?.slice(0, 500) || null,
			body_text: bodyText,
			body_html: bodyHtml,
			extracted_code: parsed?.code?.slice(0, 50) || null,
			extracted_link: parsed?.link?.slice(0, 2000) || null,
			status: blockedRun ? 'matched' : 'received'
		})
		.returning();

	// Whether there was a code, never which: it signs somebody in.
	console.log(
		`[verification-relay] Email received for profile ${profileId}` +
			` from ${loggedSender(fromAddress)}: code=${parsed?.code ? 'yes' : 'none'}, link=${
				parsed?.link ? 'yes' : 'none'
			}` +
			` (confidence: ${parsed?.confidence || 'none'}, run: ${blockedRun?.id || 'none'})`
	);

	// 5. If we found a blocked run AND extracted verification data, inject it
	if (blockedRun && parsed && (parsed.code || parsed.link)) {
		await db
			.update(search_task_runs)
			.set({
				verification_data: {
					code: parsed.code || null,
					link: parsed.link || null,
					emailId: emailRecord.id,
					confidence: parsed.confidence
				},
				user_response: 'continue'
			})
			.where(eq(search_task_runs.id, blockedRun.id));

		// Mark email as applied
		await db
			.update(inbound_emails)
			.set({
				status: 'applied',
				applied_at: new Date()
			})
			.where(eq(inbound_emails.id, emailRecord.id));

		return {
			success: true,
			message: 'Verification data extracted and applied to active run',
			profileId,
			runId: blockedRun.id,
			extractedCode: parsed.code,
			extractedLink: parsed.link
		};
	}

	if (!blockedRun) {
		return {
			success: true,
			message: 'Email stored but no active blocked run found for this profile',
			profileId
		};
	}

	return {
		success: true,
		message: 'Email stored but no verification code or link could be extracted',
		profileId,
		runId: blockedRun.id
	};
}

/**
 * Extract the token from a recipient address like "verify-abc123@verify.smartjobseeker.com"
 */
export function extractTokenFromRecipient(recipient: string): string | null {
	const match = recipient.match(/^verify-([a-f0-9]+)@/i);
	return match ? match[1] : null;
}
