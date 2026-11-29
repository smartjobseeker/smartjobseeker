/**
 * Render the brand logos in `static/brand/` as PNG and JPG.
 *
 * The Design page offers the logo as SVG, and not every upload form takes SVG
 * (job boards, freelance platforms, social profiles mostly want PNG or JPG).
 * The SVGs stay the source; rerun this after changing one:
 *
 *   docker compose exec -T app npx tsx scripts/render-brand-logos.ts
 *
 * PNGs keep the transparent background and the SVG's own framing. A JPG has no
 * transparency, so it is a filled square (white behind the indigo logo, indigo
 * behind the white one) with extra margin, because a square tile is usually
 * cropped to a circle as an avatar and the handle reaches into the corner.
 */
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';

const BRAND_DIR = join(import.meta.dirname, '..', 'static', 'brand');
const INDIGO = '#4f46e5';

/** The SVGs are drawn on a 40-unit square. */
const VIEWBOX = 40;
const PNG_SIZES = [512, 1024];
const JPG_SIZE = 1024;
/** Share of a JPG's side left empty on each edge. */
const JPG_MARGIN = 0.12;

const logos = [
	{ name: 'logo-indigo', background: '#ffffff' },
	{ name: 'logo-white', background: INDIGO }
];

/** Rasterise an SVG at `size` pixels square. */
function render(svg: string, size: number): Sharp {
	return sharp(join(BRAND_DIR, svg), { density: (72 * size) / VIEWBOX }).resize(size, size);
}

for (const { name, background } of logos) {
	const svg = `${name}.svg`;

	for (const size of PNG_SIZES) {
		const out = join(BRAND_DIR, `${name}-${size}.png`);
		await render(svg, size).png({ compressionLevel: 9 }).toFile(out);
		console.log(`wrote ${out}`);
	}

	const margin = Math.round(JPG_SIZE * JPG_MARGIN);
	const inner = JPG_SIZE - 2 * margin;
	const out = join(BRAND_DIR, `${name}-${JPG_SIZE}.jpg`);
	await sharp({
		create: { width: JPG_SIZE, height: JPG_SIZE, channels: 3, background }
	})
		.composite([{ input: await render(svg, inner).png().toBuffer(), top: margin, left: margin }])
		.jpeg({ quality: 92, mozjpeg: true })
		.toFile(out);
	console.log(`wrote ${out}`);
}
