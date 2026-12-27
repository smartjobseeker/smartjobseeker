/**
 * The tree without its rows' `tags`, which name the owner's other versions. For lists
 * that hold only rows the page shows: a row without tags is one the filter lets through.
 */
export function withoutTags<T>(tree: T): T {
	if (Array.isArray(tree)) return tree.map(withoutTags) as T;
	if (!tree || typeof tree !== 'object' || tree instanceof Date) return tree;
	return Object.fromEntries(
		Object.entries(tree)
			.filter(([key]) => key !== 'tags')
			.map(([key, value]) => [key, Array.isArray(value) ? withoutTags(value) : value])
	) as T;
}
