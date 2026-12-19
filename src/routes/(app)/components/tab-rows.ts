/**
 * How a tab bar that does not fit on one line splits into rows: as few rows
 * as a greedy wrap would need, with the tabs spread over them so the widest
 * row is as narrow as it can be. Five tabs that need two rows go three and
 * two, not four and one, and the rows read as a set rather than a line that
 * spilled.
 *
 * Shared by both of TabNav's styles: the folder tabs stack the rows, and the
 * pills stretch each row across the bar.
 *
 * Returns the indexes of the tabs on each row, in order.
 */
export function splitEvenly(widths: number[], maxWidth: number, gap: number): number[][] {
	const n = widths.length;
	if (n === 0) return [];

	const rowWidth = (start: number, end: number) => {
		let w = 0;
		for (let i = start; i < end; i++) w += widths[i] + (i > start ? gap : 0);
		return w;
	};

	// How many rows a greedy wrap needs.
	let rowCount = 1;
	let current = 0;
	for (let i = 0; i < n; i++) {
		const needed = current > 0 ? gap + widths[i] : widths[i];
		if (current > 0 && current + needed > maxWidth) {
			rowCount++;
			current = widths[i];
		} else {
			current += needed;
		}
	}
	if (rowCount >= n) return widths.map((_, i) => [i]);

	// The split points that make the widest row narrowest. A tab wider than
	// the bar still gets a row of its own.
	const INF = 1e9;
	const best: number[][] = Array.from({ length: n + 1 }, () => Array(rowCount + 1).fill(INF));
	const choice: number[][] = Array.from({ length: n + 1 }, () => Array(rowCount + 1).fill(0));
	best[0][0] = 0;
	for (let r = 1; r <= rowCount; r++) {
		for (let i = r; i <= n; i++) {
			for (let j = r - 1; j < i; j++) {
				const w = rowWidth(j, i);
				if (w > maxWidth && j < i - 1) continue;
				const cost = Math.max(best[j][r - 1], w);
				if (cost < best[i][r]) {
					best[i][r] = cost;
					choice[i][r] = j;
				}
			}
		}
	}

	const rows: number[][] = [];
	let end = n;
	for (let r = rowCount; r >= 1; r--) {
		const start = choice[end][r];
		rows.unshift(Array.from({ length: end - start }, (_, k) => start + k));
		end = start;
	}
	return rows;
}
