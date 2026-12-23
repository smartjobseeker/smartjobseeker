/**
 * HTML from outside, parsed so that no page can be too deep for us.
 *
 * The packages under cheerio walk a document by calling themselves once per
 * level, or rescan what they have at every level. A 16 KB page of nested lists
 * ran out of call stack, and 250 KB of nested blocks held the process for
 * seconds. domutils 4.1 fixes that, but cheerio 1.2.0 cannot run on it.
 *
 * So use `loadHtml` for anything a site, a feed, a mail or a user hands us.
 */

import * as cheerio from 'cheerio';
import { type ChildNode, hasChildren, type ParentNode } from 'domhandler';
import { setChildren } from './tree';

/**
 * The deepest level, `<html>` being 1. Chrome's own (measured 2026-12-23), so a
 * page read from a browser is never changed.
 */
export const MAX_HTML_DEPTH = 513;

export function loadHtml(html: string, options?: cheerio.CheerioOptions): cheerio.CheerioAPI {
	const $ = cheerio.load(html, options);
	limitDepth($.root()[0]);
	return $;
}

/**
 * Elements below the deepest level become siblings on it, as in Chrome. Their
 * content stays: only the nesting goes.
 */
function limitDepth(root: ParentNode): void {
	const todo: { node: ParentNode; depth: number }[] = [{ node: root, depth: 0 }];
	for (let next = todo.pop(); next; next = todo.pop()) {
		const { node, depth } = next;
		if (depth === MAX_HTML_DEPTH - 1) {
			flattenBelow(node);
			continue;
		}
		for (const child of node.children) {
			if (hasChildren(child)) todo.push({ node: child, depth: depth + 1 });
		}
	}
}

function flattenBelow(parent: ParentNode): void {
	const flat: ChildNode[] = [];
	const todo = [...parent.children].reverse();
	for (let node = todo.pop(); node; node = todo.pop()) {
		flat.push(node);
		if (!hasChildren(node)) continue;
		const nested = node.children.filter((child) => hasChildren(child));
		if (nested.length === 0) continue;
		setChildren(
			node,
			node.children.filter((child) => !hasChildren(child))
		);
		for (const child of nested.reverse()) todo.push(child);
	}
	if (flat.length > parent.children.length) setChildren(parent, flat);
}
