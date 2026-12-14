/**
 * A QR code, drawn here and not by a library.
 *
 * One page needs one: turning on two-step sign-in shows the address an
 * authenticator app reads (`otpauth://…`), and a phone reads it off a screen
 * far more easily than a person types 52 characters. That text is a secret,
 * so it is encoded in the browser, never by a service, and a dependency in the
 * sign-in path for one picture was not worth what it would add to watch.
 *
 * What is here is the part of the standard that text needs (ISO/IEC 18004,
 * model 2): byte mode, error correction level M, versions 1 to 20, which is
 * room for 666 bytes. `encode.test.ts` holds the output to codes made by
 * libqrencode, module for module.
 */

/** The error correction blocks of one version at level M. */
interface Blocks {
	/** Error correction codewords in every block. */
	ec: number;
	/** `[how many blocks, data codewords in each]`, shorter blocks first. */
	groups: [number, number][];
}

/** Index 0 is version 1. */
const BLOCKS_M: Blocks[] = [
	{ ec: 10, groups: [[1, 16]] },
	{ ec: 16, groups: [[1, 28]] },
	{ ec: 26, groups: [[1, 44]] },
	{ ec: 18, groups: [[2, 32]] },
	{ ec: 24, groups: [[2, 43]] },
	{ ec: 16, groups: [[4, 27]] },
	{ ec: 18, groups: [[4, 31]] },
	{
		ec: 22,
		groups: [
			[2, 38],
			[2, 39]
		]
	},
	{
		ec: 22,
		groups: [
			[3, 36],
			[2, 37]
		]
	},
	{
		ec: 26,
		groups: [
			[4, 43],
			[1, 44]
		]
	},
	{
		ec: 30,
		groups: [
			[1, 50],
			[4, 51]
		]
	},
	{
		ec: 22,
		groups: [
			[6, 36],
			[2, 37]
		]
	},
	{
		ec: 22,
		groups: [
			[8, 37],
			[1, 38]
		]
	},
	{
		ec: 24,
		groups: [
			[4, 40],
			[5, 41]
		]
	},
	{
		ec: 24,
		groups: [
			[5, 41],
			[5, 42]
		]
	},
	{
		ec: 28,
		groups: [
			[7, 45],
			[3, 46]
		]
	},
	{
		ec: 28,
		groups: [
			[10, 46],
			[1, 47]
		]
	},
	{
		ec: 26,
		groups: [
			[9, 43],
			[4, 44]
		]
	},
	{
		ec: 26,
		groups: [
			[3, 44],
			[11, 45]
		]
	},
	{
		ec: 26,
		groups: [
			[3, 41],
			[13, 42]
		]
	}
];

/** Where the centres of the alignment patterns go, per version. */
const ALIGNMENT: number[][] = [
	[],
	[6, 18],
	[6, 22],
	[6, 26],
	[6, 30],
	[6, 34],
	[6, 22, 38],
	[6, 24, 42],
	[6, 26, 46],
	[6, 28, 50],
	[6, 30, 54],
	[6, 32, 58],
	[6, 34, 62],
	[6, 26, 46, 66],
	[6, 26, 48, 70],
	[6, 26, 50, 74],
	[6, 30, 54, 78],
	[6, 30, 56, 82],
	[6, 30, 58, 86],
	[6, 34, 62, 90]
];

export const MAX_VERSION = BLOCKS_M.length;

export interface QrCode {
	version: number;
	/** Modules along one side: 17 + 4 × version. */
	size: number;
	/** Which of the eight masks was applied. */
	mask: number;
	/** `modules[row][column]`, true for a dark module. */
	modules: boolean[][];
}

function dataCodewords(version: number): number {
	return BLOCKS_M[version - 1].groups.reduce((sum, [count, each]) => sum + count * each, 0);
}

/** Bits in the length field of a byte-mode segment. */
function countBits(version: number): number {
	return version < 10 ? 8 : 16;
}

/** The smallest version that holds this many bytes, or null when none does. */
export function versionFor(byteLength: number): number | null {
	for (let version = 1; version <= MAX_VERSION; version++) {
		if (4 + countBits(version) + 8 * byteLength <= 8 * dataCodewords(version)) return version;
	}
	return null;
}

// --- Reed-Solomon over GF(2^8), the field polynomial x^8 + x^4 + x^3 + x^2 + 1 ---

function multiply(a: number, b: number): number {
	let product = 0;
	for (let bit = 7; bit >= 0; bit--) {
		product = (product << 1) ^ ((product >>> 7) * 0x11d);
		product ^= ((b >>> bit) & 1) * a;
	}
	return product;
}

/** The generator polynomial of this degree, without its leading 1. */
function generator(degree: number): number[] {
	const poly = new Array<number>(degree).fill(0);
	poly[degree - 1] = 1;
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < degree; j++) {
			poly[j] = multiply(poly[j], root);
			if (j + 1 < degree) poly[j] ^= poly[j + 1];
		}
		root = multiply(root, 0x02);
	}
	return poly;
}

function errorCorrection(data: number[], divisor: number[]): number[] {
	const remainder = new Array<number>(divisor.length).fill(0);
	for (const byte of data) {
		const factor = byte ^ (remainder.shift() as number);
		remainder.push(0);
		divisor.forEach((coefficient, i) => {
			remainder[i] ^= multiply(coefficient, factor);
		});
	}
	return remainder;
}

// --- The codewords: the text, padded, split into blocks and interleaved ---

function codewords(bytes: Uint8Array, version: number): number[] {
	const capacity = dataCodewords(version);
	const bits: number[] = [];
	const push = (value: number, length: number) => {
		for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
	};

	push(0b0100, 4);
	push(bytes.length, countBits(version));
	for (const byte of bytes) push(byte, 8);
	push(0, Math.min(4, capacity * 8 - bits.length));
	push(0, (8 - (bits.length % 8)) % 8);

	const data: number[] = [];
	for (let i = 0; i < bits.length; i += 8) {
		data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
	}
	for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

	const { ec, groups } = BLOCKS_M[version - 1];
	const divisor = generator(ec);
	const blocks: { data: number[]; ec: number[] }[] = [];
	let offset = 0;
	for (const [count, each] of groups) {
		for (let i = 0; i < count; i++) {
			const block = data.slice(offset, offset + each);
			offset += each;
			blocks.push({ data: block, ec: errorCorrection(block, divisor) });
		}
	}

	// Column by column across the blocks. The longer blocks have one codeword
	// more, which comes out on the last pass.
	const out: number[] = [];
	const longest = Math.max(...blocks.map((b) => b.data.length));
	for (let i = 0; i < longest; i++) {
		for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
	}
	for (let i = 0; i < ec; i++) {
		for (const block of blocks) out.push(block.ec[i]);
	}
	return out;
}

// --- The grid ---

const MASKS: ((row: number, column: number) => boolean)[] = [
	(r, c) => (r + c) % 2 === 0,
	(r) => r % 2 === 0,
	(_r, c) => c % 3 === 0,
	(r, c) => (r + c) % 3 === 0,
	(r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
	(r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
	(r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
	(r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

class Grid {
	readonly size: number;
	readonly modules: boolean[][];
	/** Modules that belong to a pattern and carry no data. */
	readonly reserved: boolean[][];

	constructor(readonly version: number) {
		this.size = 17 + 4 * version;
		this.modules = Array.from({ length: this.size }, () =>
			new Array<boolean>(this.size).fill(false)
		);
		this.reserved = Array.from({ length: this.size }, () =>
			new Array<boolean>(this.size).fill(false)
		);
	}

	private set(row: number, column: number, dark: boolean): void {
		if (row < 0 || column < 0 || row >= this.size || column >= this.size) return;
		this.modules[row][column] = dark;
		this.reserved[row][column] = true;
	}

	drawPatterns(): void {
		// Timing: alternating lines that tell a reader the module pitch.
		for (let i = 0; i < this.size; i++) {
			this.set(6, i, i % 2 === 0);
			this.set(i, 6, i % 2 === 0);
		}

		// Finders, each with its light border, in three corners.
		for (const [row, column] of [
			[3, 3],
			[3, this.size - 4],
			[this.size - 4, 3]
		]) {
			for (let dr = -4; dr <= 4; dr++) {
				for (let dc = -4; dc <= 4; dc++) {
					const ring = Math.max(Math.abs(dr), Math.abs(dc));
					this.set(row + dr, column + dc, ring !== 2 && ring !== 4);
				}
			}
		}

		// Alignment patterns, everywhere but under the finders.
		const centres = ALIGNMENT[this.version - 1];
		const last = centres.length - 1;
		centres.forEach((row, i) => {
			centres.forEach((column, j) => {
				const underFinder =
					(i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
				if (underFinder) return;
				for (let dr = -2; dr <= 2; dr++) {
					for (let dc = -2; dc <= 2; dc++) {
						this.set(row + dr, column + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
					}
				}
			});
		});

		// Room for the format and version fields, written once the mask is known.
		this.drawFormat(0);
		this.drawVersion();
	}

	/** The 15-bit field that names the correction level and the mask, twice. */
	drawFormat(mask: number): void {
		// Level M is 00, so the five data bits are the mask alone.
		let remainder = mask;
		for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
		const bits = ((mask << 10) | remainder) ^ 0x5412;
		const bit = (i: number) => ((bits >>> i) & 1) === 1;

		for (let i = 0; i <= 5; i++) this.set(i, 8, bit(i));
		this.set(7, 8, bit(6));
		this.set(8, 8, bit(7));
		this.set(8, 7, bit(8));
		for (let i = 9; i < 15; i++) this.set(8, 14 - i, bit(i));

		for (let i = 0; i < 8; i++) this.set(8, this.size - 1 - i, bit(i));
		for (let i = 8; i < 15; i++) this.set(this.size - 15 + i, 8, bit(i));
		this.set(this.size - 8, 8, true);
	}

	/** From version 7 on, the version itself, twice, so a reader need not count. */
	private drawVersion(): void {
		if (this.version < 7) return;
		let remainder = this.version;
		for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
		const bits = (this.version << 12) | remainder;
		for (let i = 0; i < 18; i++) {
			const dark = ((bits >>> i) & 1) === 1;
			const a = this.size - 11 + (i % 3);
			const b = Math.floor(i / 3);
			this.set(b, a, dark);
			this.set(a, b, dark);
		}
	}

	/** Lay the codewords out in the two-module-wide zigzag, bottom right first. */
	drawData(data: number[]): void {
		let i = 0;
		for (let right = this.size - 1; right >= 1; right -= 2) {
			if (right === 6) right = 5;
			for (let step = 0; step < this.size; step++) {
				for (let j = 0; j < 2; j++) {
					const column = right - j;
					const upward = ((right + 1) & 2) === 0;
					const row = upward ? this.size - 1 - step : step;
					if (this.reserved[row][column] || i >= data.length * 8) continue;
					this.modules[row][column] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
					i++;
				}
			}
		}
	}

	/** Flip the data modules a mask selects. Applying it twice undoes it. */
	applyMask(mask: number): void {
		for (let row = 0; row < this.size; row++) {
			for (let column = 0; column < this.size; column++) {
				if (!this.reserved[row][column] && MASKS[mask](row, column)) {
					this.modules[row][column] = !this.modules[row][column];
				}
			}
		}
	}

	/**
	 * How hard the grid is to read, by the standard's four rules: long runs of
	 * one colour, 2×2 blocks, anything that looks like a finder, and an uneven
	 * share of dark modules. Lower is better.
	 */
	penalty(): number {
		const { size, modules } = this;
		let penalty = 0;

		const lines: boolean[][] = [];
		for (let i = 0; i < size; i++) {
			lines.push(modules[i]);
			lines.push(modules.map((row) => row[i]));
		}
		for (const line of lines) {
			let run = 1;
			for (let i = 1; i <= size; i++) {
				if (i < size && line[i] === line[i - 1]) {
					run++;
					continue;
				}
				if (run >= 5) penalty += run - 2;
				run = 1;
			}
			// Dark, light, three dark, light, dark, with four light on one side.
			for (let i = 0; i + 6 < size; i++) {
				const core =
					line[i] &&
					!line[i + 1] &&
					line[i + 2] &&
					line[i + 3] &&
					line[i + 4] &&
					!line[i + 5] &&
					line[i + 6];
				if (!core) continue;
				const lightBefore = [1, 2, 3, 4].every((d) => i - d < 0 || !line[i - d]);
				const lightAfter = [7, 8, 9, 10].every((d) => i + d >= size || !line[i + d]);
				if (lightBefore || lightAfter) penalty += 40;
			}
		}

		let dark = 0;
		for (let row = 0; row < size; row++) {
			for (let column = 0; column < size; column++) {
				if (modules[row][column]) dark++;
				if (
					row + 1 < size &&
					column + 1 < size &&
					modules[row][column] === modules[row][column + 1] &&
					modules[row][column] === modules[row + 1][column] &&
					modules[row][column] === modules[row + 1][column + 1]
				) {
					penalty += 3;
				}
			}
		}
		penalty += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
		return penalty;
	}
}

/**
 * The QR code for a piece of text, or null when it is too long for one (more
 * than 666 bytes).
 *
 * `mask` forces one of the eight masks. Left out, the one the standard's
 * scoring likes best is taken. Any of them reads correctly: the mask is
 * written into the code.
 */
export function encodeQr(text: string, options: { mask?: number } = {}): QrCode | null {
	const bytes = new TextEncoder().encode(text);
	const version = versionFor(bytes.length);
	if (version === null) return null;

	const grid = new Grid(version);
	grid.drawPatterns();
	grid.drawData(codewords(bytes, version));

	let mask = options.mask;
	if (mask === undefined) {
		let best = Infinity;
		for (let candidate = 0; candidate < MASKS.length; candidate++) {
			grid.applyMask(candidate);
			grid.drawFormat(candidate);
			const score = grid.penalty();
			if (score < best) {
				best = score;
				mask = candidate;
			}
			grid.applyMask(candidate);
		}
	}
	const chosen = mask ?? 0;
	grid.applyMask(chosen);
	grid.drawFormat(chosen);

	return { version, size: grid.size, mask: chosen, modules: grid.modules };
}
