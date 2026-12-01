import type { App, BasesEntry, BasesPropertyId } from 'obsidian';
import { NullValue, parsePropertyId } from 'obsidian';
import { computeAutoStatuses } from './utils/autoStatus.ts';
import { readStatusTerms, sameStatus, type StatusTerms } from './utils/parentStatus.ts';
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
	/** Frontmatter key set on a note whose automatic status was overridden by hand. */
	overrideName: string;
	terms: StatusTerms;
}

export const DISABLED_AUTO_STATUS: AutoStatusSettings = {
	enabled: false,
	statusName: null,
	statusPropertyId: null,
	dependencyPropertyId: null,
	overrideName: DEFAULT_OVERRIDE_PROPERTY,
	terms: { todo: 'TODO', inProgress: 'In progress', waiting: 'Waiting', done: 'Done' },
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
		this.hiddenChildren = new Set();
		const { statusPropertyId, dependencyPropertyId } = settings;
		if (!settings.enabled || !statusPropertyId) return;

		const overrideId: BasesPropertyId = `note.${settings.overrideName}`;
		const byPath = new Map(entries.map((entry) => [entry.file.path, entry]));
		const dependsOn = new Map<string, string[]>();
		for (const entry of entries) {
			if (valueText(entry.getValue(overrideId)).toLowerCase() === 'true') this.overridden.add(entry.file.path);
			if (!dependencyPropertyId) continue;
			const targets: string[] = [];
			for (const text of parseLinkTexts(entry.getValue(dependencyPropertyId))) {
				const target = app.metadataCache.getFirstLinkpathDest(text, entry.file.path);
				if (target) targets.push(target.path);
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
	}

	/** Write the statuses `refresh` found out of date. Skipped while `hold` is set (a drop is settling). */
	flush(app: App, entries: BasesEntry[], settings: AutoStatusSettings, hold: boolean): void {
		const statusName = settings.statusName;
		if (hold || !statusName || this.pending.size === 0) return;
		const now = Date.now();
		this.recent.forEach((write, path) => {
			if (now - write.at > RECENT_WRITE_MS) this.recent.delete(path);
		});
		const byPath = new Map(entries.map((entry) => [entry.file.path, entry]));
		this.pending.forEach((status, path) => {
			const entry = byPath.get(path);
			const recent = this.recent.get(path);
			if (!entry || (recent && sameStatus(recent.status, status))) return;
			this.recent.set(path, { status, at: now });
			void app.fileManager
				.processFrontMatter(entry.file, (frontmatter: Record<string, unknown>) => {
					frontmatter[statusName] = status;
				})
				.catch((error: unknown) => {
					this.recent.delete(path);
					console.error('KanbanView: could not update the automatic status', error);
				});
		});
		this.pending = new Map();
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
