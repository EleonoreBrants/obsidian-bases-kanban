import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeAutoStatuses } from '../src/utils/autoStatus.ts';
import { computeParentStatus, DEFAULT_STATUS_TERMS, readStatusTerms } from '../src/utils/parentStatus.ts';
import { parseLinkTexts } from '../src/utils/subpages.ts';
import { ListValue, StringValue } from './mocks/obsidian.ts';

const terms = DEFAULT_STATUS_TERMS;

interface RunOptions {
	paths: string[];
	parents?: Record<string, string>;
	deps?: Record<string, string[]>;
	statuses: Record<string, string>;
	overridden?: string[];
}

function run(options: RunOptions) {
	return computeAutoStatuses({
		paths: options.paths,
		parentOf: new Map(Object.entries(options.parents ?? {})),
		dependsOn: new Map(Object.entries(options.deps ?? {})),
		getStatus: (path) => options.statuses[path] ?? '',
		overridden: new Set(options.overridden ?? []),
		terms,
	});
}

// computeParentStatus

test('computeParentStatus returns null without children', () => {
	assert.equal(computeParentStatus([], terms), null);
});

test('computeParentStatus gives to do when all children are to do', () => {
	assert.equal(computeParentStatus(['TODO', 'TODO'], terms), terms.todo);
});

test('computeParentStatus gives done when all children are done', () => {
	assert.equal(computeParentStatus(['Done', 'Done'], terms), terms.done);
});

test('computeParentStatus gives discarded when all children are discarded', () => {
	assert.equal(computeParentStatus(['Discarded', ' discarded '], terms), terms.discarded);
});

test('computeParentStatus gives done for a mix of done and discarded', () => {
	assert.equal(computeParentStatus(['Done', 'Discarded', 'Discarded'], terms), terms.done);
});

test('computeParentStatus counts discarded children as handled among unfinished ones', () => {
	assert.equal(computeParentStatus(['TODO', 'Discarded'], terms), terms.inProgress);
	assert.equal(computeParentStatus(['In progress', 'Discarded'], terms), terms.inProgress);
	assert.equal(computeParentStatus(['Waiting', 'Discarded'], terms), terms.waiting);
});

test('computeParentStatus gives waiting for a mix of waiting and done', () => {
	assert.equal(computeParentStatus(['Waiting', 'Done'], terms), terms.waiting);
});

test('computeParentStatus gives waiting when all children are waiting', () => {
	assert.equal(computeParentStatus(['Waiting', 'Waiting'], terms), terms.waiting);
});

test('computeParentStatus gives in progress for a mix of to do and done', () => {
	assert.equal(computeParentStatus(['TODO', 'Done'], terms), terms.inProgress);
});

test('computeParentStatus gives in progress for unknown or empty statuses among done children', () => {
	assert.equal(computeParentStatus(['Done', 'Blocked'], terms), terms.inProgress);
	assert.equal(computeParentStatus(['Done', ''], terms), terms.inProgress);
});

test('computeParentStatus compares statuses ignoring case and surrounding spaces', () => {
	assert.equal(computeParentStatus(['  done ', 'DONE'], terms), terms.done);
	assert.equal(computeParentStatus(['  todo', 'Todo '], terms), terms.todo);
});

// readStatusTerms

test('readStatusTerms falls back to defaults when the config is missing or blank', () => {
	assert.deepEqual(
		readStatusTerms(() => null),
		DEFAULT_STATUS_TERMS,
	);
	assert.deepEqual(
		readStatusTerms(() => ''),
		DEFAULT_STATUS_TERMS,
	);
	assert.deepEqual(
		readStatusTerms(() => '   '),
		DEFAULT_STATUS_TERMS,
	);
});

test('readStatusTerms uses custom values, trimmed', () => {
	const custom: Record<string, string> = {
		statusTodo: ' Backlog ',
		statusInProgress: 'Doing',
		statusWaiting: '  On hold',
		statusDone: 'Finished ',
		statusDiscarded: ' Dropped',
	};
	assert.deepEqual(
		readStatusTerms((key) => custom[key]),
		{
			todo: 'Backlog',
			inProgress: 'Doing',
			waiting: 'On hold',
			done: 'Finished',
			discarded: 'Dropped',
		},
	);
});

// computeAutoStatuses: parents

test('a parent with two done children becomes done', () => {
	const result = run({
		paths: ['P', 'C1', 'C2'],
		parents: { C1: 'P', C2: 'P' },
		statuses: { P: 'TODO', C1: 'Done', C2: 'Done' },
	});
	assert.equal(result.changes.get('P'), 'Done');
	assert.equal(result.changes.has('C1'), false);
	assert.equal(result.changes.has('C2'), false);
});

test('the status computed through three levels propagates to the top', () => {
	const result = run({
		paths: ['A', 'B', 'C'],
		parents: { B: 'A', C: 'B' },
		statuses: { A: 'TODO', B: 'TODO', C: 'Done' },
	});
	assert.equal(result.changes.get('B'), 'Done');
	assert.equal(result.changes.get('A'), 'Done');
	assert.equal(result.changes.has('C'), false);
});

test('a note already at the right status is not written', () => {
	const result = run({
		paths: ['P', 'C1'],
		parents: { C1: 'P' },
		statuses: { P: 'Done', C1: 'Done' },
	});
	assert.equal(result.changes.size, 0);
});

test('an overridden parent keeps its status and is not written', () => {
	const result = run({
		paths: ['G', 'P', 'C1', 'C2'],
		parents: { P: 'G', C1: 'P', C2: 'P' },
		statuses: { G: 'TODO', P: 'In progress', C1: 'Done', C2: 'Done' },
		overridden: ['P'],
	});
	assert.equal(result.changes.has('P'), false);
	// The grandparent is computed from P's current status, not from its children.
	assert.equal(result.changes.get('G'), 'In progress');
});

// computeAutoStatuses: dependencies

test('a note waiting on a page that is not done becomes waiting', () => {
	const result = run({
		paths: ['P', 'Q'],
		deps: { P: ['Q'] },
		statuses: { P: 'TODO', Q: 'TODO' },
	});
	assert.equal(result.changes.get('P'), 'Waiting');
	assert.equal(result.changes.has('Q'), false);
});

test('a waiting note goes back to to do once its page is done', () => {
	const result = run({
		paths: ['P', 'Q'],
		deps: { P: ['Q'] },
		statuses: { P: 'Waiting', Q: 'Done' },
	});
	assert.equal(result.changes.get('P'), 'TODO');
});

test('a discarded page unblocks the notes waiting for it', () => {
	const result = run({
		paths: ['P', 'Q1', 'Q2'],
		deps: { P: ['Q1', 'Q2'] },
		statuses: { P: 'Waiting', Q1: 'Done', Q2: 'Discarded' },
	});
	assert.equal(result.changes.get('P'), 'TODO');
	assert.equal(result.unblocked.has('P'), true);
});

test('a note in progress is left alone once its page is done', () => {
	const result = run({
		paths: ['P', 'Q'],
		deps: { P: ['Q'] },
		statuses: { P: 'In progress', Q: 'Done' },
	});
	assert.equal(result.changes.size, 0);
});

test('a single unfinished target among several blocks the note', () => {
	const result = run({
		paths: ['P', 'Q1', 'Q2'],
		deps: { P: ['Q1', 'Q2'] },
		statuses: { P: 'TODO', Q1: 'Done', Q2: 'In progress' },
	});
	assert.equal(result.changes.get('P'), 'Waiting');
});

test('a note blocked by a dependency stays waiting even if all its children are done', () => {
	const blocked = run({
		paths: ['P', 'C1', 'C2', 'Q'],
		parents: { C1: 'P', C2: 'P' },
		deps: { P: ['Q'] },
		statuses: { P: 'TODO', C1: 'Done', C2: 'Done', Q: 'TODO' },
	});
	assert.equal(blocked.changes.get('P'), 'Waiting');

	const unblocked = run({
		paths: ['P', 'C1', 'C2', 'Q'],
		parents: { C1: 'P', C2: 'P' },
		deps: { P: ['Q'] },
		statuses: { P: 'Waiting', C1: 'Done', C2: 'Done', Q: 'Done' },
	});
	assert.equal(unblocked.changes.get('P'), 'Done');
});

test('a dependency outside the view is read through getStatus', () => {
	const done = run({
		paths: ['P'],
		deps: { P: ['Q'] },
		statuses: { P: 'Waiting', Q: 'Done' },
	});
	assert.equal(done.changes.get('P'), 'TODO');

	const pending = run({
		paths: ['P'],
		deps: { P: ['Q'] },
		statuses: { P: 'TODO', Q: 'TODO' },
	});
	assert.equal(pending.changes.get('P'), 'Waiting');
});

// computeAutoStatuses: cycles

test('mutual dependencies terminate without throwing', () => {
	const result = run({
		paths: ['A', 'B'],
		deps: { A: ['B'], B: ['A'] },
		statuses: { A: 'TODO', B: 'TODO' },
	});
	assert.ok(result.changes instanceof Map);
	assert.ok(result.governed.has('A'));
	assert.ok(result.governed.has('B'));
});

test('a self dependency is ignored and does not make the note governed', () => {
	const result = run({
		paths: ['A'],
		deps: { A: ['A'] },
		statuses: { A: 'TODO' },
	});
	assert.equal(result.changes.size, 0);
	assert.equal(result.governed.has('A'), false);
});

test('mutual parents terminate without throwing', () => {
	const result = run({
		paths: ['A', 'B'],
		parents: { A: 'B', B: 'A' },
		statuses: { A: 'TODO', B: 'TODO' },
	});
	assert.equal(result.changes.size, 0);
	assert.ok(result.governed.has('A'));
	assert.ok(result.governed.has('B'));
});

// computeAutoStatuses: governed

test('governed holds notes with sub-pages in the view or a non self dependency only', () => {
	const result = run({
		paths: ['P', 'C', 'D', 'Q', 'X', 'Z', 'C2'],
		parents: { C: 'P', C2: 'Outside' },
		deps: { D: ['Q'], Z: ['Z'] },
		statuses: { P: 'TODO', C: 'TODO', D: 'TODO', Q: 'TODO', X: 'TODO', Z: 'TODO', C2: 'TODO' },
	});
	assert.deepEqual([...result.governed].sort(), ['D', 'P']);
});

// parseLinkTexts

test('parseLinkTexts reduces wikilinks with aliases and anchors to bare names', () => {
	const value = new ListValue([
		new StringValue('[[Alpha|alias]]'),
		new StringValue('[[Beta#Heading]]'),
		new StringValue('Gamma'),
	]);
	assert.deepEqual(parseLinkTexts(value), ['Alpha', 'Beta', 'Gamma']);
});

test('parseLinkTexts reads a single value as a one-item list', () => {
	assert.deepEqual(parseLinkTexts(new StringValue('[[Solo]]')), ['Solo']);
	assert.deepEqual(parseLinkTexts(new StringValue('Plain')), ['Plain']);
});

test('parseLinkTexts returns an empty array for an empty list or no value', () => {
	assert.deepEqual(parseLinkTexts(new ListValue([])), []);
	assert.deepEqual(parseLinkTexts(null), []);
	assert.deepEqual(parseLinkTexts(undefined), []);
});

test('parseLinkTexts drops empty items', () => {
	const value = new ListValue([new StringValue('  '), new StringValue('[[Kept]]'), new StringValue('')]);
	assert.deepEqual(parseLinkTexts(value), ['Kept']);
});

test('a note whose pages are all done is reported as unblocked, whatever its status', () => {
	const waiting = run({ paths: ['A', 'B'], deps: { A: ['B'] }, statuses: { A: 'Waiting', B: 'Done' } });
	assert.deepEqual([...waiting.unblocked], ['A']);
	assert.equal(waiting.changes.get('A'), terms.todo);
	const inProgress = run({ paths: ['A', 'B'], deps: { A: ['B'] }, statuses: { A: 'In progress', B: 'Done' } });
	assert.deepEqual([...inProgress.unblocked], ['A']);
	assert.equal(inProgress.changes.size, 0);
});

test('a note still waiting for a page is not unblocked, nor is one in a cycle', () => {
	const pending = run({
		paths: ['A', 'B', 'C'],
		deps: { A: ['B', 'C'] },
		statuses: { A: 'Waiting', B: 'Done', C: 'TODO' },
	});
	assert.equal(pending.unblocked.size, 0);
	const cycle = run({ paths: ['A', 'B'], deps: { A: ['B'], B: ['A'] }, statuses: { A: 'TODO', B: 'TODO' } });
	assert.equal(cycle.unblocked.size, 0);
});
