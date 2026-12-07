import { Keymap, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import { CSS_CLASSES, DATA_ATTRIBUTES } from '../constants.ts';
import { groupCollapseKey, hiddenSubpagePaths, MAX_RENDERED_DEPTH, type SubpageInfo } from '../utils/subpages.ts';

export interface SubpageDecorationCtx {
	app: App;
	info: ReadonlyMap<string, SubpageInfo>;
	collapsed: ReadonlySet<string>;
	collapsible: boolean;
	onToggle: (key: string) => void;
}

function cardsOf(bodyEl: HTMLElement): HTMLElement[] {
	return Array.from(bodyEl.children).filter(
		(el): el is HTMLElement => el.instanceOf(HTMLElement) && el.classList.contains(CSS_CLASSES.CARD),
	);
}

function renderGroupHeader(
	parentPath: string,
	level: number,
	count: number,
	column: string,
	ctx: SubpageDecorationCtx,
): HTMLElement {
	const key = groupCollapseKey(column, parentPath);
	const collapsed = ctx.collapsed.has(key);
	const name = parentPath.split('/').pop()?.replace(/\.md$/i, '') ?? parentPath;
	const header = createDiv({ cls: CSS_CLASSES.SUBPAGE_GROUP });
	if (level > 0) header.style.setProperty('--obk-depth', String(Math.min(level, MAX_RENDERED_DEPTH)));
	if (ctx.collapsible) {
		const toggle = header.createDiv({ cls: CSS_CLASSES.SUBPAGE_GROUP_TOGGLE });
		toggle.setAttribute('role', 'button');
		toggle.setAttribute('tabindex', '0');
		toggle.setAttribute('aria-expanded', String(!collapsed));
		toggle.setAttribute('aria-label', `${collapsed ? 'Show' : 'Hide'} ${count} sub-pages of ${name}`);
		setIcon(toggle, collapsed ? 'chevron-right' : 'chevron-down');
		const onToggle = (e: Event) => {
			e.stopPropagation();
			e.preventDefault();
			ctx.onToggle(key);
		};
		toggle.addEventListener('click', onToggle);
		toggle.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') onToggle(e);
		});
	}
	const link = header.createSpan({ cls: CSS_CLASSES.SUBPAGE_GROUP_NAME, text: `↳ ${name}` });
	link.setAttribute('title', `Parent: ${name}`);
	link.addEventListener('click', (e) => {
		e.stopPropagation();
		void ctx.app.workspace.openLinkText(parentPath, '', Keymap.isModEvent(e));
	});
	if (collapsed) header.createSpan({ cls: 'obk-subpage-group-count', text: String(count) });
	return header;
}

/** Remove the group headers of a column body. Call before moving cards around. */
export function clearSubpageGroups(bodyEl: HTMLElement): void {
	bodyEl.querySelectorAll(`:scope > .${CSS_CLASSES.SUBPAGE_GROUP}`).forEach((el) => el.remove());
}

/**
 * Fold the cards hidden by a collapsed parent or group, and put a header before
 * each group of sub-pages whose parent is not in the column. Headers are not
 * cards: they are never dragged and hold no order.
 */
export function syncSubpageDecorations(bodyEl: HTMLElement, ctx: SubpageDecorationCtx): void {
	clearSubpageGroups(bodyEl);
	const column = bodyEl.closest(`.${CSS_CLASSES.COLUMN}`)?.getAttribute(DATA_ATTRIBUTES.COLUMN_VALUE) ?? '';
	const cards = cardsOf(bodyEl);
	const local = new Map<string, SubpageInfo>();
	const pathOf = (card: HTMLElement) => card.getAttribute(DATA_ATTRIBUTES.ENTRY_PATH) ?? '';
	for (const card of cards) {
		const entry = ctx.info.get(pathOf(card));
		if (entry) local.set(pathOf(card), entry);
	}
	const hidden = ctx.collapsible ? hiddenSubpagePaths(local, ctx.collapsed, column) : new Set<string>();
	const counts = new Map<string, number>();
	for (const entry of local.values()) {
		if (!entry.groupParentPath) continue;
		for (const group of [...entry.outerGroups, entry.groupParentPath]) counts.set(group, (counts.get(group) ?? 0) + 1);
	}
	let previous: string | null = null;
	for (const card of cards) {
		card.classList.toggle(CSS_CLASSES.CARD_SUBPAGE_HIDDEN, hidden.has(pathOf(card)));
		const group = local.get(pathOf(card))?.groupParentPath ?? null;
		if (group && group !== previous) {
			const level = local.get(pathOf(card))?.outerGroups.length ?? 0;
			bodyEl.insertBefore(renderGroupHeader(group, level, counts.get(group) ?? 0, column, ctx), card);
		}
		previous = group;
	}
}
