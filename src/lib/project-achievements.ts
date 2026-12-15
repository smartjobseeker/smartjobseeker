/**
 * A role project's achievements, as text arrives for them.
 *
 * A role project had one `outcome` field until 2026-12, written as paragraphs,
 * and achievements replaced it (planning/ROLE-PROJECT-PARITY.md). The prose
 * that still arrives in one block (an archive from before, a drafted outcome
 * from the interview or from code) becomes one achievement per paragraph,
 * which is how migration 0135 moved the stored ones.
 */
export function achievementParagraphs(text: string | null | undefined): string[] {
	return String(text ?? '')
		.split(/\n[ \t]*\n/)
		.map((part) => part.trim())
		.filter(Boolean);
}
