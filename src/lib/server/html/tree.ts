/**
 * Changing a parsed page in bulk. cheerio's own `remove()` and `before()` look
 * a node up among its siblings every time, so on a parent with tens of
 * thousands of children they take seconds.
 */

import type { ChildNode, ParentNode } from 'domhandler';

export function setChildren(parent: ParentNode, children: ChildNode[]): void {
	parent.children = children;
	children.forEach((child, i) => {
		child.parent = parent;
		child.prev = children[i - 1] ?? null;
		child.next = children[i + 1] ?? null;
	});
}

export function removeNodes(nodes: ChildNode[]): void {
	const gone = new Set(nodes);
	const parents = new Set(nodes.map((node) => node.parent));
	for (const parent of parents) {
		if (!parent) continue;
		setChildren(
			parent,
			parent.children.filter((child) => !gone.has(child))
		);
	}
	for (const node of gone) node.parent = node.prev = node.next = null;
}
