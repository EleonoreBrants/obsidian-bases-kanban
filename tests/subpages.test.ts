import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BasesPropertyId } from 'obsidian';
import { KanbanView } from '../src/kanbanView.ts';
import {
	arrangeSubpages,
	groupCollapseKey,
	hiddenSubpagePaths,
	isParentBadgeHidden,
	parseParentLinkText,
	readHiddenParentNames,
} from '../src/utils/subpages.ts';
import { ListValue, NullValue, StringValue } from './mocks/obsidian.ts';
import {
	createDivWithMethods,
	createMockApp,
	createMockBasesEntry,
	createMockQueryController,
	createMockTFile,
	setupKanbanViewWithApp,
	setupTestEnvironment,
	triggerDataUpdate,
} from './helpers.ts';

setupTestEnvironment();

const parents = (pairs: Record<string, string>) => new Map(Object.entries(pairs));

test('arrangeSubpages nests children under their parent and keeps sibling order', () => {
	const { order, info } = arrangeSubpages(['E', 'C', 'A', 'B', 'D'], parents({ B: 'A', C: 'A', D: 'B' }));
	assert.deepEqual(order, ['E', 'A', 'C', 'B', 'D']);
	assert.deepEqual(
		['E', 'A', 'C', 'B', 'D'].map((path) => info.get(path)?.depth),
		[0, 0, 1, 1, 2],
	);
});

test('a parent outside the cell leaves its child top-level and records the parent', () => {
	const { order, info } = arrangeSubpages(['B', 'A'], parents({ B: 'Elsewhere', A: 'Elsewhere' }));
	assert.deepEqual(order, ['B', 'A']);
	assert.equal(info.get('B')?.depth, 0);
	assert.equal(info.get('B')?.orphanParentPath, 'Elsewhere');
	assert.equal(arrangeSubpages(['A', 'B'], parents({ B: 'A' })).info.get('B')?.orphanParentPath, null);
});

test('cycles and self-parents cannot hide or duplicate cards', () => {
	const cycle = arrangeSubpages(['A', 'B', 'C'], parents({ A: 'B', B: 'A', C: 'C' }));
	assert.deepEqual([...cycle.order].sort(), ['A', 'B', 'C']);
	assert.equal(cycle.order.length, 3);
});

test('parseParentLinkText reads wikilinks, aliases, lists and empty values', () => {
	const text = (value: string) => new StringValue(value);
	assert.equal(parseParentLinkText(text('[[Folder/Parent#Heading|Shown]]')), 'Folder/Parent');
	assert.equal(parseParentLinkText(text('Plain name')), 'Plain name');
	assert.equal(parseParentLinkText(new ListValue([text('[[First]]'), text('[[Second]]')])), 'First');
	assert.equal(parseParentLinkText(new ListValue([])), null);
	assert.equal(parseParentLinkText(text('  ')), null);
	assert.equal(parseParentLinkText(new NullValue()), null);
	assert.equal(parseParentLinkText(null), null);
});

const status = 'note.status' as BasesPropertyId;
const parent = 'note.parent' as BasesPropertyId;

function buildBoard(t: { mock: { method: (...args: any[]) => any } }) {
	const specs: Array<[string, string, string | null]> = [
		['E', 'Todo', null],
		['B', 'Todo', 'A'],
		['A', 'Todo', null],
		['C', 'Todo', 'B'],
		['D', 'Done', 'A'],
	];
	const entries = specs.map(([name, phase, parentName]) =>
		createMockBasesEntry(createMockTFile(`${name}.md`), {
			[status]: phase,
			...(parentName ? { [parent]: `[[${parentName}]]` } : {}),
		}),
	);
	const app = createMockApp({}, { A: [], B: [], C: [], D: [], E: [] });
	const writes: Array<{ path: string; fm: Record<string, unknown> }> = [];
	t.mock.method(app.fileManager, 'processFrontMatter', async (file: { path: string }, fn: (fm: any) => void) => {
		const fm: Record<string, unknown> = {};
		fn(fm);
		writes.push({ path: file.path, fm });
	});
	const controller: any = createMockQueryController(entries, [status, parent]);
	controller.app = app;
	controller.config.getAsPropertyId = (key: string) =>
		key === 'groupByProperty' ? status : key === 'subpageParentProperty' ? parent : null;
	const view: any = new KanbanView(controller, createDivWithMethods());
	setupKanbanViewWithApp(view, app);
	triggerDataUpdate(view);
	const body = (column: string) =>
		view.containerEl.querySelector(`[data-column-value="${column}"] .obk-column-body`) as HTMLElement;
	const cards = (column: string) =>
		Array.from(body(column).querySelectorAll<HTMLElement>('.obk-card')).map((el) => [
			el.getAttribute('data-entry-path'),
			el.getAttribute('data-subpage-depth'),
		]);
	return { view, body, cards, writes };
}

test('cards are grouped parent-first with depth, and orphans show their parent', (t) => {
	const { view, body, cards } = buildBoard(t);
	assert.deepEqual(cards('Todo'), [
		['E.md', null],
		['A.md', null],
		['B.md', '1'],
		['C.md', '2'],
	]);
	assert.deepEqual(cards('Done'), [['D.md', '1']]);
	const header = body('Done').querySelector('.obk-subpage-group');
	assert.equal(header?.querySelector('.obk-subpage-group-name')?.textContent, '↳ A');
	assert.equal(body('Done').firstElementChild, header);
	assert.equal(body('Todo').querySelector('.obk-subpage-group'), null);
	view.onClose();
});

test('every card offers a sub-page button only when the option is set', (t) => {
	const { view } = buildBoard(t);
	assert.equal(view.containerEl.querySelectorAll('.obk-card-add-child').length, 5);
	view.onClose();
});

test('dragging a parent moves only the parent, its sub-pages stay put', async (t) => {
	const { view, body, cards, writes } = buildBoard(t);
	const parentCard = body('Todo').querySelector<HTMLElement>('[data-entry-path="A.md"]')!;
	const from = body('Todo');
	const to = body('Done');
	assert.equal(from.querySelectorAll('.obk-card--group-hidden').length, 0);
	to.appendChild(parentCard);
	const evt = { item: parentCard, from, to, oldIndex: 1, newIndex: 0 };
	await view.handleCardDrop(evt);
	assert.deepEqual(
		writes.map((w) => w.path),
		['A.md'],
	);
	assert.equal(writes[0].fm.status, 'Done');
	assert.ok(!('kanban-override' in writes[0].fm), 'no override while automatic status is off');
	assert.deepEqual(
		cards('Todo').map(([path]) => path),
		['E.md', 'B.md', 'C.md'],
	);
	view.onClose();
});

test('a child dropped outside its group snaps back, among siblings it reorders', async (t) => {
	const { view, body, cards, writes } = buildBoard(t);
	const todo = body('Todo');
	const child = todo.querySelector<HTMLElement>('[data-entry-path="C.md"]')!;
	// Dropped above its own parent: it must return under B.
	todo.insertBefore(child, todo.firstElementChild);
	view._normalizeSubpageDom(todo);
	const evt = { item: child, from: todo, to: todo, oldIndex: 3, newIndex: 0 };
	await view.handleCardDrop(evt);
	assert.deepEqual(
		cards('Todo').map(([path]) => path),
		['E.md', 'A.md', 'B.md', 'C.md'],
	);
	assert.equal(writes.length, 0);
	view.onClose();
});

test('parent badge hides the host page and listed names, ignoring path, extension and case', () => {
	assert.equal(isParentBadgeHidden('A/Projet.md', [], 'A/Projet.md'), true);
	assert.equal(isParentBadgeHidden('A/Projet.md', ['projet'], null), true);
	assert.equal(isParentBadgeHidden('A/Projet.md', ['Autre'], 'B/Autre.md'), false);
});

test('hidden parent names are read from lists and delimited text', () => {
	assert.deepEqual(readHiddenParentNames(' a, b\nc '), ['a', 'b', 'c']);
	assert.deepEqual(readHiddenParentNames(['x', ' ']), ['x']);
	assert.deepEqual(readHiddenParentNames(undefined), []);
});

test('arrangeSubpages gathers children of an absent parent under one group, indented', () => {
	const { order, info } = arrangeSubpages(['B', 'X', 'C', 'D'], parents({ B: 'P', C: 'P', D: 'C' }), {
		groupParent: () => true,
	});
	assert.deepEqual(order, ['B', 'C', 'D', 'X']);
	assert.deepEqual(
		order.map((path) => [info.get(path)?.depth, info.get(path)?.groupParentPath ?? null]),
		[
			[1, 'P'],
			[1, 'P'],
			[2, 'P'],
			[0, null],
		],
	);
	assert.equal(info.get('C')?.descendants, 1);
});

test('hiddenSubpagePaths hides descendants of a collapsed card and members of a collapsed group', () => {
	const { info } = arrangeSubpages(['A', 'B', 'C', 'G'], parents({ B: 'A', C: 'B', G: 'P' }), {
		groupParent: () => true,
	});
	assert.deepEqual([...hiddenSubpagePaths(info, new Set(['A']), 'Todo')].sort(), ['B', 'C']);
	assert.deepEqual([...hiddenSubpagePaths(info, new Set(['B']), 'Todo')], ['C']);
	assert.deepEqual([...hiddenSubpagePaths(info, new Set([groupCollapseKey('Todo', 'P')]), 'Todo')], ['G']);
	assert.deepEqual([...hiddenSubpagePaths(info, new Set([groupCollapseKey('Done', 'P')]), 'Todo')], []);
});

test('the fold button of a parent hides its sub-pages and is remembered', (t) => {
	const { view, body } = buildBoard(t);
	const toggle = body('Todo').querySelector<HTMLElement>('[data-entry-path="A.md"] .obk-card-collapse-toggle');
	assert.ok(toggle, 'a parent has a fold button');
	assert.equal(body('Todo').querySelector('[data-entry-path="E.md"] .obk-card-collapse-toggle'), null);
	toggle.click();
	const hidden = Array.from(body('Todo').querySelectorAll('.obk-card--subpage-hidden')).map((el) =>
		el.getAttribute('data-entry-path'),
	);
	assert.deepEqual(hidden, ['B.md', 'C.md']);
	view.onClose();
});

test('a group whose absent parent is a child of another group nests under it', () => {
	// B sits under absent M, M is a child of absent P, and C sits directly under P.
	const { order, info } = arrangeSubpages(['B', 'C'], parents({ B: 'M', M: 'P', C: 'P' }), { groupParent: () => true });
	assert.deepEqual(order, ['C', 'B']);
	assert.deepEqual(
		order.map((path) => [info.get(path)?.depth, info.get(path)?.groupParentPath, info.get(path)?.outerGroups]),
		[
			[1, 'P', []],
			[2, 'M', ['P']],
		],
	);
	assert.deepEqual([...hiddenSubpagePaths(info, new Set([groupCollapseKey('Todo', 'P')]), 'Todo')].sort(), ['B', 'C']);
	assert.deepEqual([...hiddenSubpagePaths(info, new Set([groupCollapseKey('Todo', 'M')]), 'Todo')], ['B']);
});

test("groups that are each other's parent stay at the top level", () => {
	const { order, info } = arrangeSubpages(['B', 'C'], parents({ B: 'M', M: 'P', C: 'P', P: 'M' }), {
		groupParent: () => true,
	});
	assert.deepEqual([...order].sort(), ['B', 'C']);
	assert.deepEqual(
		order.map((path) => info.get(path)?.outerGroups.length),
		[0, 0],
	);
});
