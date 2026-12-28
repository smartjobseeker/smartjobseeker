/**
 * What of a job site a page or an agent may read. The row also holds who added
 * it and how its runs went for everyone, so nothing takes the whole row
 * (SEC-066).
 */
export const SITE_COLUMNS = {
	id: true,
	name: true,
	url: true,
	status: true,
	search_page_url: true,
	login_page_url: true,
	sign_in_first: true,
	unsupported_filters: true,
	fetch_mode: true
} as const;
