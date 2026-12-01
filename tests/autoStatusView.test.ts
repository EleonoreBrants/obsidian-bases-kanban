import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BasesPropertyId } from 'obsidian';
import { KanbanView } from '../src/kanbanView.ts';
import { ListValue, StringValue } from './mocks/obsidian.ts';
import {
	createDivWithMethods,
	createMockApp,
	createMockBasesEntry,
	createMockTFile,
	createMockQueryController,
	setupKanbanViewWithApp,
	setupTestEnvironment,
	triggerDataUpdate,
} from './helpers.ts';

setupTestEnvironment();

const status = 'note.status' as BasesPropertyId;
const parent = 'note.parent' as BasesPropertyId;
const needs = 'note.needs' as BasesPropertyId;

interface Spec {
	name: string;
	status: string;
	parent?: string;
	needs?: string[];
	override?: boolean;
}

type Write = { path: string; fm: Record<string, unknown> };

function buildBoard(t: { mock: { method: (...args: any[]) => any } }, specs: Spec[], autoStatus = true) {
	const entries = specs.map((spec) => {
		const entry = createMockBasesEntry(createMockTFile(`${spec.name}.md`), {
			[status]: spec.status,
			...(spec.parent ? { [parent]: `[[${spec.parent}]]` } : {}),
			...(spec.override ? { 'note.kanban-override': 'true' } : {}),
		});
		if (spec.needs) {
			const base = entry.getValue.bind(entry);
			const links = spec.needs.map((name) => new StringValue(`[[${name}]]`));
			entry.getValue = ((id: BasesPropertyId) =>
				id === needs ? new ListValue(links) : base(id)) as typeof entry.getValue;
		}
		return entry;
	});
	const notes = Object.fromEntries(specs.map((spec): [string, never[]] => [spec.name, []]));
	const app = createMockApp({}, notes);
	const writes: Write[] = [];
	const initial = new Map(specs.map((spec) => [`${spec.name}.md`, spec.override ? { 'kanban-override': true } : {}]));
	t.mock.method(app.fileManager, 'processFrontMatter', async (file: { path: string }, fn: (fm: any) => void) => {
		const fm: Record<string, unknown> = { ...(initial.get(file.path) ?? {}) };
		fn(fm);
		writes.push({ path: file.path, fm });
	});
	const controller: any = createMockQueryController(entries, [status, parent, needs]);
	controller.app = app;
	controller.config.getAsPropertyId = (key: string) =>
		key === 'groupByProperty'
			? status
			: key === 'subpageParentProperty'
				? parent
				: key === 'dependencyProperty'
					? needs
					: null;
	if (autoStatus) controller.config.set('autoStatus', true);
	const view: any = new KanbanView(controller, createDivWithMethods());
	setupKanbanViewWithApp(view, app);
	triggerDataUpdate(view);
	return { view, writes };
}

const statusOf = (writes: Write[], path: string) => writes.find((write) => write.path === path)?.fm.status;

test('a parent takes the status computed from its sub-pages and is written once', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'TODO' },
		{ name: 'B', status: 'Done', parent: 'A' },
		{ name: 'C', status: 'Done', parent: 'A' },
	]);
	assert.deepEqual(
		writes.map((write) => write.path),
		['A.md'],
	);
	assert.equal(statusOf(writes, 'A.md'), 'Done');
	view.onClose();
});

test('nothing is written when every status already matches', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'Done' },
		{ name: 'B', status: 'Done', parent: 'A' },
	]);
	assert.equal(writes.length, 0);
	view.onClose();
});

test('nothing is written while automatic status is off', (t) => {
	const { view, writes } = buildBoard(
		t,
		[
			{ name: 'A', status: 'TODO' },
			{ name: 'B', status: 'Done', parent: 'A' },
		],
		false,
	);
	assert.equal(writes.length, 0);
	view.onClose();
});

test('a page waiting on an unfinished page is set to waiting', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'P', status: 'In progress', needs: ['Q'] },
		{ name: 'Q', status: 'TODO' },
	]);
	assert.deepEqual(
		writes.map((write) => write.path),
		['P.md'],
	);
	assert.equal(statusOf(writes, 'P.md'), 'Waiting');
	view.onClose();
});

test('a waiting page returns to to do once the pages it waits for are done', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'P', status: 'Waiting', needs: ['Q', 'R'] },
		{ name: 'Q', status: 'Done' },
		{ name: 'R', status: 'Done' },
	]);
	assert.equal(statusOf(writes, 'P.md'), 'TODO');
	view.onClose();
});

test('an overridden parent is left alone and offers a reset button', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'TODO', override: true },
		{ name: 'B', status: 'Done', parent: 'A' },
	]);
	assert.equal(writes.length, 0);
	assert.equal(view.containerEl.querySelectorAll('.obk-card-override-reset').length, 1);
	assert.ok(view.containerEl.querySelector('[data-entry-path="A.md"] .obk-card-override-reset'));
	view.onClose();
});

test('the reset button clears the override of its card', async (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'TODO', override: true },
		{ name: 'B', status: 'Done', parent: 'A' },
	]);
	const button = view.containerEl.querySelector('.obk-card-override-reset') as HTMLElement;
	button.click();
	await Promise.resolve();
	assert.deepEqual(
		writes.map((write) => write.path),
		['A.md'],
	);
	assert.ok(!('kanban-override' in writes[0].fm));
	view.onClose();
});

test('the reset-all button shows the count and needs a second click', async (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'TODO', override: true },
		{ name: 'B', status: 'Done', parent: 'A' },
		{ name: 'C', status: 'Waiting', needs: ['D'], override: true },
		{ name: 'D', status: 'TODO' },
	]);
	const button = view.containerEl.querySelector('.obk-override-bar button') as HTMLElement;
	assert.equal(button.textContent, 'Reset automatic status (2)');
	button.click();
	assert.equal(writes.length, 0, 'the first click only asks for confirmation');
	assert.equal(button.textContent, 'Select again to confirm');
	button.click();
	await Promise.resolve();
	assert.deepEqual(writes.map((write) => write.path).sort(), ['A.md', 'C.md']);
	view.onClose();
});

test('no reset-all bar without overrides', (t) => {
	const { view } = buildBoard(t, [
		{ name: 'A', status: 'Done' },
		{ name: 'B', status: 'Done', parent: 'A' },
	]);
	assert.equal(view.containerEl.querySelector('.obk-override-bar'), null);
	view.onClose();
});

function dropCard(view: any, path: string, from: string, to: string) {
	const body = (column: string) =>
		view.containerEl.querySelector(`[data-column-value="${column}"] .obk-column-body`) as HTMLElement;
	const item = body(from).querySelector<HTMLElement>(`[data-entry-path="${path}"]`)!;
	const target = body(to);
	target.appendChild(item);
	return view.handleCardDrop({ item, from: body(from), to: target, oldIndex: 0, newIndex: 0 });
}

test('dragging a parent that has sub-pages marks it overridden', async (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'In progress' },
		{ name: 'B', status: 'TODO', parent: 'A' },
		{ name: 'C', status: 'Done', parent: 'A' },
	]);
	writes.length = 0;
	await dropCard(view, 'A.md', 'In progress', 'Done');
	assert.equal(writes.length, 1);
	assert.equal(writes[0].fm.status, 'Done');
	assert.equal(writes[0].fm['kanban-override'], true);
	view.onClose();
});

test('dragging a card without sub-pages or dependencies does not set an override', async (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'A', status: 'TODO' },
		{ name: 'B', status: 'Done' },
	]);
	await dropCard(view, 'A.md', 'TODO', 'Done');
	assert.equal(writes.length, 1);
	assert.ok(!('kanban-override' in writes[0].fm));
	view.onClose();
});

test('the override property name is configurable', async (t) => {
	const specs: Spec[] = [
		{ name: 'A', status: 'In progress' },
		{ name: 'B', status: 'TODO', parent: 'A' },
		{ name: 'C', status: 'Done', parent: 'A' },
	];
	const { view, writes } = buildBoard(t, specs);
	view.config.set('overrideProperty', 'manual-status');
	triggerDataUpdate(view);
	writes.length = 0;
	await dropCard(view, 'A.md', 'In progress', 'Done');
	assert.equal(writes[0].fm['manual-status'], true);
	view.onClose();
});

test('custom status terms are used for the computed status', (t) => {
	const specs: Spec[] = [
		{ name: 'A', status: 'À faire' },
		{ name: 'B', status: 'Terminé', parent: 'A' },
	];
	const entries = specs.map((spec) =>
		createMockBasesEntry(createMockTFile(`${spec.name}.md`), {
			[status]: spec.status,
			...(spec.parent ? { [parent]: `[[${spec.parent}]]` } : {}),
		}),
	);
	const app = createMockApp({}, { A: [], B: [] });
	const writes: Write[] = [];
	t.mock.method(app.fileManager, 'processFrontMatter', async (file: { path: string }, fn: (fm: any) => void) => {
		const fm: Record<string, unknown> = {};
		fn(fm);
		writes.push({ path: file.path, fm });
	});
	const controller: any = createMockQueryController(entries, [status, parent]);
	controller.app = app;
	controller.config.getAsPropertyId = (key: string) =>
		key === 'groupByProperty' ? status : key === 'subpageParentProperty' ? parent : null;
	controller.config.set('autoStatus', true);
	controller.config.set('statusTodo', 'À faire');
	controller.config.set('statusDone', 'Terminé');
	const view: any = new KanbanView(controller, createDivWithMethods());
	setupKanbanViewWithApp(view, app);
	triggerDataUpdate(view);
	assert.equal(statusOf(writes, 'A.md'), 'Terminé');
	view.onClose();
});
