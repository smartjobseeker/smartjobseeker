/**
 * Every load, form action and endpoint under `/admin` and `/api/admin` checks
 * for an admin itself.
 *
 * The hook refuses these requests first and the admin layout's load refuses the
 * page, so this is not what keeps a non-admin out today. It is what keeps one
 * out when a file moves, the hook's matcher changes, or a new action is written
 * by copying one that leaned on the layout: SvelteKit runs an action before any
 * load, which is how 21 admin actions once ran for anyone signed in.
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOTS = ['src/routes/(app)/admin', 'src/routes/api/admin'];
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** What counts as a check inside a function body. */
const CHECKS = /requireAdmin\(|\.is_admin\b/;

function serverFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return serverFiles(path);
		return /^\+(page|layout)?\.?server\.ts$/.test(entry.name) ? [path] : [];
	});
}

function isCallTo(node: ts.Expression, name: string): node is ts.CallExpression {
	return (
		ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
	);
}

/** The exported things in one file that run on a request and have no check of their own. */
function unguarded(path: string): string[] {
	const source = ts.createSourceFile(
		path,
		readFileSync(path, 'utf8'),
		ts.ScriptTarget.Latest,
		true
	);
	const missing: string[] = [];
	const checks = (node: ts.Node) => CHECKS.test(node.getText(source));

	for (const statement of source.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		const exported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
		if (!exported) continue;
		for (const declaration of statement.declarationList.declarations) {
			if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
			const name = declaration.name.text;
			const value = declaration.initializer;

			if (name === 'load') {
				if (!isCallTo(value, 'adminLoad') && !checks(value)) missing.push('load');
			} else if (name === 'actions') {
				if (isCallTo(value, 'adminActions')) continue;
				if (!ts.isObjectLiteralExpression(value)) {
					missing.push('actions');
					continue;
				}
				for (const action of value.properties) {
					if (!checks(action)) missing.push(`actions.${action.name?.getText(source)}`);
				}
			} else if (HTTP_METHODS.includes(name)) {
				if (!checks(value)) missing.push(name);
			}
		}
	}
	return missing;
}

describe('admin routes check for an admin themselves', () => {
	const files = ROOTS.flatMap(serverFiles);

	it('finds the admin routes', () => {
		expect(files.length).toBeGreaterThan(30);
	});

	it.each(files)('%s', (path) => {
		expect(unguarded(path)).toEqual([]);
	});

	it('notices a load, an action and an endpoint that have none', () => {
		const sample = join(import.meta.dirname, 'fixtures/unguarded-admin.server.ts');
		expect(unguarded(sample)).toEqual(['load', 'actions.remove', 'DELETE']);
	});
});
