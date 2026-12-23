/** What a run that waits for the user needs from them, and how they answer it. */
export interface InterventionProps {
	/** The run waits for a login link, rather than for something in the browser. */
	isMagicLink: boolean | undefined;
	/** The run waits for a verification email, which may be forwarded instead. */
	isVerification: boolean | undefined;
	verificationEmailAddress: string | null | undefined;
	copiedVerifyEmail: boolean;
	copyVerificationEmail: () => void;
	isSendingFeedback: boolean;
	/** Answered, and the run has not picked it up yet. */
	feedbackSent: boolean;
	sendFeedback: (response: 'continue' | 'skip' | 'cancel') => void;
}
