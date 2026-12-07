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

function buildBoard(
	t: { mock: { method: (...args: any[]) => any } },
	specs: Spec[],
	autoStatus = true,
	clearDependencies?: boolean,
) {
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
	const initial = new Map(
		specs.map((spec) => [
			`${spec.name}.md`,
			{ ...(spec.override ? { 'kanban-override': true } : {}), ...(spec.needs ? { needs: spec.needs } : {}) },
		]),
	);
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
	if (clearDependencies !== undefined) controller.config.set('clearDependencies', clearDependencies);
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
	assert.ok(!('needs' in writes[0].fm), 'the dependency link is removed with the status change');
	assert.equal(writes.length, 1);
	view.onClose();
});

test('the dependency link of a page that is not waiting is removed without moving it', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'P', status: 'In progress', needs: ['Q'] },
		{ name: 'Q', status: 'Done' },
	]);
	assert.equal(writes.length, 1);
	assert.equal(writes[0].fm.status, undefined);
	assert.ok(!('needs' in writes[0].fm));
	view.onClose();
});

test('the dependency link stays while one of the pages is not done', (t) => {
	const { view, writes } = buildBoard(t, [
		{ name: 'P', status: 'Waiting', needs: ['Q', 'R'] },
		{ name: 'Q', status: 'Done' },
		{ name: 'R', status: 'TODO' },
	]);
	assert.equal(writes.length, 0);
	view.onClose();
});

test('the dependency link is kept when clearing is switched off', (t) => {
	const { view, writes } = buildBoard(
		t,
		[
			{ name: 'P', status: 'Waiting', needs: ['Q'] },
			{ name: 'Q', status: 'Done' },
		],
		true,
		false,
	);
	assert.equal(statusOf(writes, 'P.md'), 'TODO');
	assert.deepEqual(writes[0].fm.needs, ['Q']);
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

interface HiddenSpec {
	name: string;
	status: string;
	parent: string;
}

/** A board whose filter hides some sub-pages: they are in the vault but absent from the view. */
function buildFilteredBoard(t: { mock: { method: (...args: any[]) => any } }, shown: Spec[], hidden: HiddenSpec[]) {
	const entries = shown.map((spec) =>
		createMockBasesEntry(createMockTFile(`${spec.name}.md`), {
			[status]: spec.status,
			...(spec.parent ? { [parent]: `[[${spec.parent}]]` } : {}),
		}),
	);
	const app = createMockApp({}, Object.fromEntries(shown.map((spec): [string, never[]] => [spec.name, []])));
	const hiddenFiles = hidden.map((spec) => createMockTFile(`${spec.name}.md`));
	const hiddenByPath = new Map(hidden.map((spec) => [`${spec.name}.md`, spec]));
	app.vault.getMarkdownFiles = () => [...entries.map((entry) => entry.file), ...hiddenFiles];
	app.metadataCache.getFileCache = (file: { path: string }) => {
		const spec = hiddenByPath.get(file.path);
		if (!spec) return null;
		return { frontmatterLinks: [{ key: 'parent', link: spec.parent, original: `[[${spec.parent}]]` }] };
	};
	app.metadataCache.getCache = (path: string) => {
		const spec = hiddenByPath.get(path);
		return spec ? { frontmatter: { status: spec.status } } : null;
	};
	const changeListeners: Array<(file: { path: string }) => void> = [];
	(app.metadataCache as any).on = (_name: string, listener: (file: { path: string }) => void) => {
		changeListeners.push(listener);
		return {};
	};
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
	const view: any = new KanbanView(controller, createDivWithMethods());
	setupKanbanViewWithApp(view, app);
	triggerDataUpdate(view);
	return { view, writes, changeListeners, hiddenByPath };
}

test('sub-pages hidden by the view filter still count for their parent', (t) => {
	const { view, writes } = buildFilteredBoard(
		t,
		[{ name: 'A', status: 'In progress' }],
		[
			{ name: 'B', status: 'Done', parent: 'A' },
			{ name: 'C', status: 'Done', parent: 'A' },
		],
	);
	assert.deepEqual(
		writes.map((write) => write.path),
		['A.md'],
	);
	assert.equal(statusOf(writes, 'A.md'), 'Done');
	view.onClose();
});

test('hidden and shown sub-pages are combined', (t) => {
	const { view, writes } = buildFilteredBoard(
		t,
		[
			{ name: 'A', status: 'TODO' },
			{ name: 'C', status: 'In progress', parent: 'A' },
		],
		[{ name: 'B', status: 'Done', parent: 'A' }],
	);
	assert.equal(statusOf(writes, 'A.md'), 'In progress');
	assert.ok(!writes.some((write) => write.path === 'B.md'), 'a hidden sub-page is never written');
	view.onClose();
});

test('hidden done and waiting sub-pages make their parent wait', (t) => {
	const { view, writes } = buildFilteredBoard(
		t,
		[{ name: 'A', status: 'In progress' }],
		[
			{ name: 'B', status: 'Done', parent: 'A' },
			{ name: 'C', status: 'Waiting', parent: 'A' },
		],
	);
	assert.equal(statusOf(writes, 'A.md'), 'Waiting');
	view.onClose();
});

test('a change to a hidden sub-page refreshes the board', (t) => {
	const { view, writes, changeListeners, hiddenByPath } = buildFilteredBoard(
		t,
		[{ name: 'A', status: 'In progress' }],
		[{ name: 'B', status: 'In progress', parent: 'A' }],
	);
	assert.equal(writes.length, 0);
	assert.equal(changeListeners.length, 1);
	hiddenByPath.get('B.md')!.status = 'Done';
	t.mock.timers.enable({ apis: ['setTimeout'] });
	changeListeners[0]({ path: 'B.md' });
	changeListeners[0]({ path: 'Unrelated.md' });
	t.mock.timers.tick(100);
	t.mock.timers.reset();
	assert.equal(statusOf(writes, 'A.md'), 'Done');
	view.onClose();
});
