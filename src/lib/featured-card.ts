/**
 * How long a featured card's own two lines may be (`featured_summary`,
 * `featured_result` on roles, role projects and side projects). Shared by the
 * schema that saves them and the fields that edit them, which a browser loads,
 * so not under server/. Capped where a card still reads as a card; the full
 * story is the description and the achievements.
 */
export const FEATURED_SUMMARY_MAX = 200;
export const FEATURED_RESULT_MAX = 120;
