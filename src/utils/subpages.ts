export interface SubpageInfo {
	/** Nesting level inside the cell: 0 for top-level cards. */
	depth: number;
	/** Parent note path when the parent exists but is not in the same cell. */
	orphanParentPath: string | null;
	/** Parent card in the same cell, or null for top-level cards and group members. */
	parentInCell: string | null;
	/** Number of cards nested under this one in the cell, at any depth. */
	descendants: number;
	/** Absent parent whose group header this card sits under, or null when it is not grouped. */
	groupParentPath: string | null;
	/** Absent parents of the groups this card's group is nested in, outermost first. */
	outerGroups: string[];
}

export interface ArrangeOptions {
	/** Whether children of an absent parent are gathered under a group header. Defaults to never. */
	groupParent?: (parentPath: string) => boolean;
}

export interface SubpageLayout {
	order: string[];
	info: Map<string, SubpageInfo>;
}

/** Levels beyond this render with the same indentation as this one. */
export const MAX_RENDERED_DEPTH = 4;

const WIKILINK_RE = /^\[\[([^\]]+)\]\]$/;

interface ListLike {
	length: () => number;
	get: (index: number) => { toString(): string };
}

function isListLike(value: unknown): value is ListLike {
	return (
		typeof value === 'object' &&
		value !== null &&
		'length' in value &&
		typeof value.length === 'function' &&
		'get' in value &&
		typeof value.get === 'function'
	);
}

function linkTarget(raw: string): string | null {
	const text = raw.trim();
	if (!text) return null;
	const link = text.match(WIKILINK_RE);
	const target = (link ? link[1].split('|')[0] : text).replace(/[#^].*$/, '').trim();
	return target || null;
}

/**
 * Link text of the parent stored in a property value, or null when empty.
 * Only the first item of a list counts. `[[Note|alias]]`/`[[Note#Heading]]`
 * reduce to `Note`; any other text is used as-is.
 */
export function parseParentLinkText(value: { toString(): string } | null | undefined): string | null {
	if (!value) return null;
	const raw = isListLike(value) ? (value.length() > 0 ? value.get(0).toString() : '') : value.toString();
	return linkTarget(raw);
}

/** Link texts of every item stored in a property value, empty items dropped. */
export function parseLinkTexts(value: { toString(): string } | null | undefined): string[] {
	if (!value) return [];
	const raws: string[] = [];
	if (isListLike(value)) {
		for (let index = 0; index < value.length(); index++) raws.push(value.get(index).toString());
	} else {
		raws.push(value.toString());
	}
	return raws.map(linkTarget).filter((target): target is string => target !== null);
}

/**
 * Group cards of one cell under their parents. Siblings keep their relative
 * input order (manual or sorted), and a parent absent from `paths` leaves its
 * children as top-level cards, unless `groupParent` accepts it: its children
 * are then gathered (in input order, at the first one's place) and indented one
 * level, as members of a group named after the absent parent.
 * Cycles are broken at the first card seen.
 */
export function arrangeSubpages(
	paths: readonly string[],
	parentOf: ReadonlyMap<string, string>,
	options: ArrangeOptions = {},
): SubpageLayout {
	const inCell = new Set(paths);
	const children = new Map<string, string[]>();
	const roots: string[] = [];
	for (const path of paths) {
		const parent = parentOf.get(path);
		if (parent && parent !== path && inCell.has(parent)) {
			const siblings = children.get(parent) ?? [];
			siblings.push(path);
			children.set(parent, siblings);
		} else {
			roots.push(path);
		}
	}

	const groupOf = (root: string): string | null => {
		const parent = parentOf.get(root);
		return parent && parent !== root && options.groupParent?.(parent) ? parent : null;
	};
	const groups = new Map<string, string[]>();
	for (const root of roots) {
		const group = groupOf(root);
		if (group) groups.set(group, [...(groups.get(group) ?? []), root]);
	}

	// A group whose absent parent is itself a child of another group nests under it.
	const outerGroupOf = (group: string): string | null => {
		const outer = parentOf.get(group);
		if (!outer || !groups.has(outer)) return null;
		for (let step: string | undefined = outer, seen = 0; step; step = parentOf.get(step), seen++) {
			if (step === group || seen > groups.size) return null;
		}
		return outer;
	};
	const innerGroups = new Map<string, string[]>();
	groups.forEach((_members, group) => {
		const outer = outerGroupOf(group);
		if (outer) innerGroups.set(outer, [...(innerGroups.get(outer) ?? []), group]);
	});

	const order: string[] = [];
	const info = new Map<string, SubpageInfo>();
	const visit = (
		path: string,
		depth: number,
		parentInCell: string | null,
		group: string | null,
		outerGroups: string[] = [],
	): number => {
		if (info.has(path)) return 0;
		const entry: SubpageInfo = {
			depth,
			orphanParentPath: null,
			parentInCell,
			descendants: 0,
			groupParentPath: group,
			outerGroups,
		};
		info.set(path, entry);
		order.push(path);
		for (const child of children.get(path) ?? []) {
			const before = order.length;
			visit(child, depth + 1, path, group, outerGroups);
			entry.descendants += order.length - before;
		}
		return 1;
	};

	const emitted = new Set<string>();
	const emitGroup = (group: string, outerGroups: string[]): void => {
		if (emitted.has(group)) return;
		emitted.add(group);
		for (const member of groups.get(group) ?? []) visit(member, outerGroups.length + 1, null, group, outerGroups);
		for (const inner of innerGroups.get(group) ?? []) emitGroup(inner, [...outerGroups, group]);
	};
	for (const root of roots) {
		const group = groupOf(root);
		if (group) {
			if (!outerGroupOf(group)) emitGroup(group, []);
			continue;
		}
		visit(root, 0, null, null);
		const parent = parentOf.get(root);
		if (parent && parent !== root) {
			const entry = info.get(root);
			if (entry) entry.orphanParentPath = parent;
		}
	}
	for (const path of paths) visit(path, 0, null, null);
	return { order, info };
}

/** Collapse-state key of a card that has sub-pages. */
export function cardCollapseKey(path: string): string {
	return path;
}

/** Collapse-state key of the group of an absent parent in one column. */
export function groupCollapseKey(column: string, parentPath: string): string {
	return `group:${column}:${parentPath}`;
}

/** Cards of one cell hidden because they, or an ancestor, or their group, is collapsed. */
export function hiddenSubpagePaths(
	info: ReadonlyMap<string, SubpageInfo>,
	collapsed: ReadonlySet<string>,
	column: string,
): Set<string> {
	const hidden = new Set<string>();
	if (collapsed.size === 0) return hidden;
	info.forEach((entry, path) => {
		const groups = entry.groupParentPath ? [...entry.outerGroups, entry.groupParentPath] : [];
		if (groups.some((group) => collapsed.has(groupCollapseKey(column, group)))) {
			hidden.add(path);
			return;
		}
		for (let ancestor = entry.parentInCell; ancestor; ancestor = info.get(ancestor)?.parentInCell ?? null) {
			if (collapsed.has(cardCollapseKey(ancestor))) {
				hidden.add(path);
				return;
			}
		}
	});
	return hidden;
}

function noteName(pathOrName: string): string {
	return (pathOrName.split('/').pop() ?? pathOrName).replace(/\.md$/i, '').trim().toLowerCase();
}

/** Whether a card's "parent" badge is redundant: parent is listed by name, or is the note hosting the view. */
export function isParentBadgeHidden(parentPath: string, hiddenNames: string[], hostPath: string | null): boolean {
	if (hostPath && parentPath === hostPath) return true;
	const name = noteName(parentPath);
	return hiddenNames.some((hidden) => noteName(hidden) === name);
}

/** Names from the "hide parent badge" option: a list, or text separated by commas/newlines. */
export function readHiddenParentNames(raw: unknown): string[] {
	const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\n]/) : [];
	return items.map((item) => String(item).trim()).filter(Boolean);
}
