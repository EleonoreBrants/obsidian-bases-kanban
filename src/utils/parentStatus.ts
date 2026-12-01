/** The four status values the automatic rules read and write. */
export interface StatusTerms {
	todo: string;
	inProgress: string;
	waiting: string;
	done: string;
}

export const DEFAULT_STATUS_TERMS: StatusTerms = {
	todo: 'TODO',
	inProgress: 'In progress',
	waiting: 'Waiting',
	done: 'Done',
};

export function normalizeStatus(status: string | null | undefined): string {
	return (status ?? '').trim().toLowerCase();
}

export function sameStatus(a: string | null | undefined, b: string | null | undefined): boolean {
	return normalizeStatus(a) === normalizeStatus(b);
}

/** Read the status terms from view options, falling back to the defaults for blank entries. */
export function readStatusTerms(get: (key: string) => unknown): StatusTerms {
	const read = (key: string, fallback: string): string => {
		const value = get(key);
		return typeof value === 'string' && value.trim() ? value.trim() : fallback;
	};
	return {
		todo: read('statusTodo', DEFAULT_STATUS_TERMS.todo),
		inProgress: read('statusInProgress', DEFAULT_STATUS_TERMS.inProgress),
		waiting: read('statusWaiting', DEFAULT_STATUS_TERMS.waiting),
		done: read('statusDone', DEFAULT_STATUS_TERMS.done),
	};
}

/**
 * Status of a parent card derived from its children, or null without children.
 *  - all to do → to do
 *  - all done → done
 *  - only waiting or done, at least one waiting → waiting
 *  - anything else (including unknown or empty statuses) → in progress
 */
export function computeParentStatus(childStatuses: readonly string[], terms: StatusTerms): string | null {
	if (childStatuses.length === 0) return null;
	if (childStatuses.every((status) => sameStatus(status, terms.todo))) return terms.todo;
	if (childStatuses.every((status) => sameStatus(status, terms.done))) return terms.done;
	const onlyWaitingOrDone = childStatuses.every(
		(status) => sameStatus(status, terms.waiting) || sameStatus(status, terms.done),
	);
	return onlyWaitingOrDone ? terms.waiting : terms.inProgress;
}
