/** The five status values the automatic rules read and write. */
export interface StatusTerms {
	todo: string;
	inProgress: string;
	waiting: string;
	done: string;
	discarded: string;
}

export const DEFAULT_STATUS_TERMS: StatusTerms = {
	todo: 'TODO',
	inProgress: 'In progress',
	waiting: 'Waiting',
	done: 'Done',
	discarded: 'Discarded',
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
		discarded: read('statusDiscarded', DEFAULT_STATUS_TERMS.discarded),
	};
}

/** True when nothing is left to do on a page: it is done or was discarded. */
export function isClosedStatus(status: string | null | undefined, terms: StatusTerms): boolean {
	return sameStatus(status, terms.done) || sameStatus(status, terms.discarded);
}

/**
 * Status of a parent card derived from its children, or null without children.
 *  - all to do → to do
 *  - all discarded → discarded
 *  - all done or discarded, at least one done → done
 *  - only waiting, done or discarded, at least one waiting → waiting
 *  - anything else (including unknown or empty statuses) → in progress
 */
export function computeParentStatus(childStatuses: readonly string[], terms: StatusTerms): string | null {
	if (childStatuses.length === 0) return null;
	if (childStatuses.every((status) => sameStatus(status, terms.todo))) return terms.todo;
	if (childStatuses.every((status) => sameStatus(status, terms.discarded))) return terms.discarded;
	if (childStatuses.every((status) => isClosedStatus(status, terms))) return terms.done;
	const onlyWaitingOrClosed = childStatuses.every(
		(status) => sameStatus(status, terms.waiting) || isClosedStatus(status, terms),
	);
	return onlyWaitingOrClosed ? terms.waiting : terms.inProgress;
}
