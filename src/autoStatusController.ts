import type { App, BasesEntry, BasesPropertyId } from 'obsidian';
import { NullValue, parsePropertyId } from 'obsidian';
import { computeAutoStatuses } from './utils/autoStatus.ts';
import { readStatusTerms, type StatusTerms } from './utils/parentStatus.ts';
import { parseLinkTexts } from './utils/subpages.ts';

export const DEFAULT_OVERRIDE_PROPERTY = 'kanban-override';

/** A write that is still waiting for the query to report it is not repeated for this long. */
const RECENT_WRITE_MS = 3000;

interface ConfigReader {
	get(key: string): unknown;
	getAsPropertyId(key: string): BasesPropertyId | null;
}

export interface AutoStatusSettings {
	enabled: boolean;
	/** Frontmatter key of the status (the view's group-by property). */
	statusName: string | null;
	statusPropertyId: BasesPropertyId | null;
	dependencyPropertyId: BasesPropertyId | null;
	/** Frontmatter key of the dependency property. */
	dependencyName: string | null;
	/** Remove the dependency link from a note once everything it waited for is done or discarded. */
	clearDependencies: boolean;
	/** Frontmatter key set on a note whose automatic status was overridden by hand. */
	overrideName: string;
	terms: StatusTerms;
}

export const DISABLED_AUTO_STATUS: AutoStatusSettings = {
	enabled: false,
	statusName: null,
	statusPropertyId: null,
	dependencyPropertyId: null,
	dependencyName: null,
	clearDependencies: true,
	overrideName: DEFAULT_OVERRIDE_PROPERTY,
	terms: { todo: 'TODO', inProgress: 'In progress', waiting: 'Waiting', done: 'Done', discarded: 'Discarded' },
};

function notePropertyName(id: BasesPropertyId | null): string | null {
	if (!id) return null;
	const parsed = parsePropertyId(id);
	return parsed.type === 'note' ? parsed.name : null;
}

export function readAutoStatusSettings(config: ConfigReader, groupBy: BasesPropertyId | null): AutoStatusSettings {
	const statusName = notePropertyName(groupBy);
	const dependency = config.getAsPropertyId('dependencyProperty');
	const rawOverride = config.get('overrideProperty');
	return {
		enabled: config.get('autoStatus') === true && statusName !== null,
		statusName,
		statusPropertyId: statusName ? groupBy : null,
		dependencyPropertyId: notePropertyName(dependency) ? dependency : null,
		dependencyName: notePropertyName(dependency),
		clearDependencies: config.get('clearDependencies') !== false,
		overrideName: typeof rawOverride === 'string' && rawOverride.trim() ? rawOverride.trim() : DEFAULT_OVERRIDE_PROPERTY,
		terms: readStatusTerms((key) => config.get(key)),
	};
}

function valueText(value: { toString(): string } | null | undefined): string {
	if (value === null || value === undefined || value instanceof NullValue) return '';
	return value.toString().trim();
}

/**
 * Notes outside the view whose parent link points at a card in the view, as child -> parent.
 * Read from the metadata cache (frontmatter links), so no file is opened. Only the first
 * link of the property counts, like the hierarchy inside the view.
 */
function findHiddenChildren(
	app: App,
	shown: ReadonlyMap<string, BasesEntry>,
	propertyName: string,
): Map<string, string> {
	const hidden = new Map<string, string>();
	for (const file of app.vault.getMarkdownFiles()) {
		if (shown.has(file.path)) continue;
		const links = app.metadataCache.getFileCache(file)?.frontmatterLinks;
		const link = links?.find((candidate) => candidate.key === propertyName || candidate.key === `${propertyName}.0`);
		if (!link) continue;
		const parent = app.metadataCache.getFirstLinkpathDest(link.link.split(/[#^]/)[0], file.path);
		if (parent && parent.path !== file.path && shown.has(parent.path)) hidden.set(file.path, parent.path);
	}
	return hidden;
}

/**
 * Keeps parent statuses and dependent pages in step with the notes they follow.
 *
 * `refresh` is a pure computation over the view's entries; `flush` writes only
 * the statuses that differ, so a second pass over unchanged data writes nothing.
 */
export class AutoStatusController {
	private overridden = new Set<string>();
	private governed = new Set<string>();
	private pending = new Map<string, string>();
	private pendingClears = new Set<string>();
	private hiddenChildren = new Set<string>();
	private recent = new Map<string, { status: string; at: number }>();

	isOverridden(path: string): boolean {
		return this.overridden.has(path);
	}

	isGoverned(path: string): boolean {
		return this.governed.has(path);
	}

	/** True for a sub-page of a card in the view that the view's filters hide. */
	isHiddenChild(path: string): boolean {
		return this.hiddenChildren.has(path);
	}

	overriddenPaths(): string[] {
		return [...this.overridden];
	}

	refresh(
		app: App,
		entries: BasesEntry[],
		parentOf: ReadonlyMap<string, string>,
		settings: AutoStatusSettings,
		parentPropertyName: string | null = null,
	): void {
		this.overridden = new Set();
		this.governed = new Set();
		this.pending = new Map();
		this.pendingClears = new Set();
		this.hiddenChildren = new Set();
		const { statusPropertyId, dependencyPropertyId } = settings;
		if (!settings.enabled || !statusPropertyId) return;

		const overrideId: BasesPropertyId = `note.${settings.overrideName}`;
		const byPath = new Map(entries.map((entry) => [entry.file.path, entry]));
		const dependsOn = new Map<string, string[]>();
		const unresolved = new Set<string>();
		for (const entry of entries) {
			if (valueText(entry.getValue(overrideId)).toLowerCase() === 'true') this.overridden.add(entry.file.path);
			if (!dependencyPropertyId) continue;
			const targets: string[] = [];
			for (const text of parseLinkTexts(entry.getValue(dependencyPropertyId))) {
				const target = app.metadataCache.getFirstLinkpathDest(text, entry.file.path);
				if (target) targets.push(target.path);
				else unresolved.add(entry.file.path);
			}
			if (targets.length > 0) dependsOn.set(entry.file.path, targets);
		}

		const hiddenParentOf = parentPropertyName
			? findHiddenChildren(app, byPath, parentPropertyName)
			: new Map<string, string>();
		this.hiddenChildren = new Set(hiddenParentOf.keys());

		const getStatus = (path: string): string => {
			const entry = byPath.get(path);
			if (entry) return valueText(entry.getValue(statusPropertyId));
			const raw: unknown = app.metadataCache.getCache(path)?.frontmatter?.[settings.statusName ?? ''];
			return typeof raw === 'string' ? raw.trim() : '';
		};

		const result = computeAutoStatuses({
			paths: entries.map((entry) => entry.file.path),
			parentOf,
			hiddenParentOf,
			dependsOn,
			getStatus,
			overridden: this.overridden,
			terms: settings.terms,
		});
		this.governed = result.governed;
		this.pending = result.changes;
		if (settings.clearDependencies && settings.dependencyName) {
			// A link that does not resolve may be a page that is not created yet: keep the property then.
			this.pendingClears = new Set([...result.unblocked].filter((path) => !unresolved.has(path)));
		}
	}

	/**
	 * Write the statuses `refresh` found out of date, and remove the dependency
	 * link of notes that are no longer blocked, in one write per note. Skipped
	 * while `hold` is set (a drop is settling).
	 */
	flush(app: App, entries: BasesEntry[], settings: AutoStatusSettings, hold: boolean): void {
		const { statusName, dependencyName } = settings;
		if (hold || !statusName || (this.pending.size === 0 && this.pendingClears.size === 0)) return;
		const now = Date.now();
		this.recent.forEach((write, path) => {
			if (now - write.at > RECENT_WRITE_MS) this.recent.delete(path);
		});
		const byPath = new Map(entries.map((entry) => [entry.file.path, entry]));
		const paths = new Set([...this.pending.keys(), ...this.pendingClears]);
		paths.forEach((path) => {
			const entry = byPath.get(path);
			const status = this.pending.get(path);
			const clear = this.pendingClears.has(path) && dependencyName !== null;
			// The dependency link is its own marker: a note whose link is gone has nothing left to clear.
			const marker = `${status ?? ''}\0${clear ? 'clear' : ''}`;
			const recent = this.recent.get(path);
			if (!entry || (recent && recent.status === marker)) return;
			this.recent.set(path, { status: marker, at: now });
			void app.fileManager
				.processFrontMatter(entry.file, (frontmatter: Record<string, unknown>) => {
					if (status !== undefined) frontmatter[statusName] = status;
					if (clear && dependencyName) delete frontmatter[dependencyName];
				})
				.catch((error: unknown) => {
					this.recent.delete(path);
					console.error('KanbanView: could not update the automatic status', error);
				});
		});
		this.pending = new Map();
		this.pendingClears = new Set();
	}

	/** Remove the override from the given notes so the automatic status applies again. */
	async reset(app: App, entries: BasesEntry[], settings: AutoStatusSettings, paths: readonly string[]): Promise<void> {
		const wanted = new Set(paths);
		const files = entries.filter((entry) => wanted.has(entry.file.path)).map((entry) => entry.file);
		await Promise.all(
			files.map((file) =>
				app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
					delete frontmatter[settings.overrideName];
				}),
			),
		);
	}
}
