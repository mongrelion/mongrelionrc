/**
 * Searchable list picker built from the TUI primitives.
 *
 * `ctx.ui.select()` cannot filter, which is unusable against a full model
 * catalogue, so the model and thinking pickers use this instead.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import {
	Container,
	fuzzyFilter,
	getKeybindings,
	Input,
	SelectList,
	type SelectItem,
	Text,
} from "@earendil-works/pi-tui";

export interface PickerItem {
	value: string;
	label: string;
	description?: string;
	/** Extra text the fuzzy filter matches but does not display. */
	searchText?: string;
}

export interface PickerOptions {
	/** Hint line under the list. */
	footer?: string;
	/** Rows visible at once; the rest scroll. */
	maxVisible?: number;
	/** Value highlighted when the picker opens. */
	selectedValue?: string;
}

/**
 * Show a filter-as-you-type selector. Returns the chosen value, or `null` when
 * the user cancelled. Returns `null` without showing anything when there is no
 * UI or no items.
 */
export async function pickFromList(
	ctx: ExtensionContext,
	title: string,
	items: PickerItem[],
	options: PickerOptions = {},
): Promise<string | null> {
	if (!ctx.hasUI || items.length === 0) return null;

	const maxVisible = options.maxVisible ?? 12;

	return ctx.ui.custom<string | null>((tui, theme, _keybindings, done) => {
		const container = new Container();
		const border = new DynamicBorder((text: string) => theme.fg("accent", text));

		container.addChild(border);
		container.addChild(new Text(theme.fg("accent", theme.bold(title)), 0, 0));

		const search = new Input({
			placeholder: "filter…",
			placeholderStyle: (text) => theme.fg("dim", text),
		});
		container.addChild(search);

		const listContainer = new Container();
		container.addChild(listContainer);

		if (options.footer) {
			container.addChild(new Text(theme.fg("dim", options.footer), 0, 0));
		}
		container.addChild(border);

		const selectListTheme = {
			selectedPrefix: (text: string) => theme.fg("accent", text),
			selectedText: (text: string) => theme.fg("accent", text),
			description: (text: string) => theme.fg("muted", text),
			scrollInfo: (text: string) => theme.fg("dim", text),
			noMatch: (text: string) => theme.fg("warning", text),
		};

		let list = new SelectList([], maxVisible, selectListTheme);
		let filtered = items;

		const buildList = () => {
			const selectItems: SelectItem[] = filtered.map((item) => ({
				value: item.value,
				label: item.label,
				description: item.description,
			}));
			list = new SelectList(selectItems, Math.max(1, Math.min(maxVisible, selectItems.length)), selectListTheme);
			list.onSelect = (item) => done(item.value);
			list.onCancel = () => done(null);

			const query = search.getValue().trim();
			if (!query && options.selectedValue) {
				const index = filtered.findIndex((item) => item.value === options.selectedValue);
				if (index > 0) list.setSelectedIndex(index);
			}

			listContainer.clear();
			listContainer.addChild(list);
		};

		const applyFilter = () => {
			const query = search.getValue().trim();
			filtered = query
				? fuzzyFilter(items, query, (item) => item.searchText ?? `${item.value} ${item.label} ${item.description ?? ""}`)
				: items;
			buildList();
		};

		buildList();

		const component = {
			get focused(): boolean {
				return search.focused;
			},
			set focused(value: boolean) {
				search.focused = value;
			},
			render(width: number) {
				return container.render(width);
			},
			invalidate() {
				container.invalidate();
			},
			handleInput(data: string) {
				const keybindings = getKeybindings();

				if (keybindings.matches(data, "tui.select.cancel")) {
					// Escape clears the filter first, then closes the picker.
					if (search.getValue()) {
						search.setValue("");
						applyFilter();
						tui.requestRender();
						return;
					}
					done(null);
					return;
				}

				if (
					keybindings.matches(data, "tui.select.up") ||
					keybindings.matches(data, "tui.select.down") ||
					keybindings.matches(data, "tui.select.pageUp") ||
					keybindings.matches(data, "tui.select.pageDown") ||
					keybindings.matches(data, "tui.select.confirm")
				) {
					if (filtered.length > 0) list.handleInput(data);
					tui.requestRender();
					return;
				}

				search.handleInput(data);
				applyFilter();
				tui.requestRender();
			},
		};

		return component;
	});
}
