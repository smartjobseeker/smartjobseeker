/** How deep a value is read. Nothing the app logs is nested further. */
const MAX_DEPTH = 8;

/**
 * Every string in a plain value put through `change`, at any level of its
 * arrays and objects. Class instances stay as they are.
 */
export function mapStrings<T>(value: T, change: (text: string) => string, depth = 0): T {
	if (typeof value === 'string') return change(value) as T;
	if (!value || typeof value !== 'object' || depth >= MAX_DEPTH) return value;
	if (Array.isArray(value)) {
		return value.map((item) => mapStrings(item, change, depth + 1)) as T;
	}
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [key, mapStrings(item, change, depth + 1)])
	) as T;
}
