import { computeParentStatus, isClosedStatus, sameStatus, type StatusTerms } from './parentStatus.ts';

export interface AutoStatusInput {
	/** Notes shown in the view; only these can be rewritten. */
	paths: readonly string[];
	/** Child path -> parent path, for the notes shown in the view. */
	parentOf: ReadonlyMap<string, string>;
	/** Child path -> parent path for notes hidden by the view's filters. They count for their parent but are never written. */
	hiddenParentOf?: ReadonlyMap<string, string>;
	/** Page path -> pages it waits for. */
	dependsOn: ReadonlyMap<string, readonly string[]>;
	/** Current status of any note, in the view or not. */
	getStatus: (path: string) => string;
	/** Notes whose automatic status was switched off by a manual drag. */
	overridden: ReadonlySet<string>;
	terms: StatusTerms;
}

export interface AutoStatusResult {
	/** Path -> status to write, only where it differs from the current one. */
	changes: Map<string, string>;
	/** Notes an automatic rule applies to: they have sub-pages or wait for a page. */
	governed: Set<string>;
	/** Notes whose dependencies are all done or discarded: their dependency link has served its purpose. */
	unblocked: Set<string>;
}

/**
 * Resolve the automatic status of every note, bottom-up.
 *
 * A note waiting on a page that is neither done nor discarded is waiting, whatever its children
 * say. Otherwise a note with sub-pages takes the status derived from them. A
 * waiting note whose pages are all done or discarded goes back to the to-do status, and
 * is reported as unblocked, like any note whose pages are all done or discarded.
 * Overridden notes keep their status, and count with it for their own parent.
 * Children hidden by the view's filters still count for their parent.
 * Cycles are broken where they close, so they can never block a note forever.
 */
export function computeAutoStatuses(input: AutoStatusInput): AutoStatusResult {
	const { paths, parentOf, dependsOn, getStatus, overridden, terms } = input;
	const hiddenParentOf = input.hiddenParentOf ?? new Map<string, string>();
	const inView = new Set(paths);
	const children = new Map<string, string[]>();
	const addChild = (path: string, parent: string | undefined): void => {
		if (!parent || parent === path || !inView.has(parent)) return;
		const siblings = children.get(parent) ?? [];
		siblings.push(path);
		children.set(parent, siblings);
	};
	for (const path of paths) addChild(path, parentOf.get(path));
	hiddenParentOf.forEach((parent, path) => {
		if (!inView.has(path)) addChild(path, parent);
	});

	const memo = new Map<string, string>();
	const visiting = new Set<string>();

	const resolve = (path: string): string => {
		const current = getStatus(path);
		if (!inView.has(path) || overridden.has(path)) return current;

		const awaited = (dependsOn.get(path) ?? []).filter((target) => target !== path);
		const blocked = awaited.some((target) => !visiting.has(target) && !isClosedStatus(effective(target), terms));
		if (blocked) return terms.waiting;

		const kids = children.get(path);
		if (kids && kids.length > 0) return computeParentStatus(kids.map(effective), terms) ?? current;

		if (awaited.length > 0 && sameStatus(current, terms.waiting)) return terms.todo;
		return current;
	};

	const effective = (path: string): string => {
		const cached = memo.get(path);
		if (cached !== undefined) return cached;
		if (visiting.has(path)) return getStatus(path);
		visiting.add(path);
		const result = resolve(path);
		visiting.delete(path);
		memo.set(path, result);
		return result;
	};

	const changes = new Map<string, string>();
	const governed = new Set<string>();
	const unblocked = new Set<string>();
	for (const path of paths) {
		const awaited = (dependsOn.get(path) ?? []).filter((target) => target !== path);
		if (awaited.length > 0 && awaited.every((target) => isClosedStatus(effective(target), terms))) unblocked.add(path);
		if (children.has(path) || (dependsOn.get(path) ?? []).some((target) => target !== path)) governed.add(path);
		const status = effective(path);
		if (!sameStatus(status, getStatus(path))) changes.set(path, status);
	}
	return { changes, governed, unblocked };
}
