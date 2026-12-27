/**
 * What one run reads at the most, whatever its task says. A feed run loads that
 * many postings at once and stores them in one statement (SEC-027).
 */
export const MAX_JOBS_PER_RUN = 100;
