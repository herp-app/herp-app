import type { IAppPaletteEntry, IListResponse } from "herp-types";
import { PALETTE_ENTRY_WEIGHT_DEFAULT } from "herp-types/utils";
import { t } from "../../translation/Translation";
import { registerPaletteSource } from "../registry";
import AppPalettePanel from "../AppPalettePanel";
import { readResumes } from "../paletteResume";
import type { PalettePanelVia } from "herp-widget";
import { APPS_GROUP, type PaletteCtx, type PaletteItem, type PalettePanel, type PaletteSource } from "../types";

/**
 * @file Palette source of the entries apps add to the search palette (`app.paletteEntry(...)` in
 * herp-app), from the entries the core serves this user (`GET /apps/palette-entries`, only apps the
 * user may read). Choosing an item opens the entry's panel inside the palette.
 *
 * - While the user types, each entry is an item "<label>: <typed text>" with the typed text as the
 *   question, listed by the entry's weight (500 when the app set none): above navigation and
 *   records, so Enter runs the first of them; only a calculator result (900) stays above.
 * - A search that starts with `/` lists the entries with a command (the palette asks no other
 *   source then). The typed word is read in lowercase and may be the start of a command; the
 *   command typed in full comes first. Without text the items are "/<command>" with the entry's
 *   label, and the panel opens with an empty question. `/<command> text` lists "<label>: text"
 *   with "text" as the question, so Enter runs it. Two apps with the same command are both listed,
 *   in the order the core serves them.
 * - The panel learns how it was opened (`via`): "search" from a normal search, "command" by a slash
 *   command, "resume" by the row "Continue".
 * - An empty search lists a row "Continue: <label>" for each entry whose panel left one for this
 *   tab (`setResume`), opening the panel with an empty question. A label whose app or entry the user
 *   no longer gets shows no row. Without any label the core is not asked.
 * - The items are built at once from the entries in react-query's cache, so a row always carries
 *   the text typed now; entries older than a minute are read again in the background. Without a
 *   cache the items come once the entries are read, and the palette shows no rows of them meanwhile.
 * - Opening the palette reads the entries ahead when they are missing or older than a minute, so
 *   the first keystrokes find them. Nothing else uses them, so they are kept in the cache for as
 *   long as the tab lives instead of react-query's five minutes.
 * - One read at a time: keystrokes while it runs wait for it. After a failed read no keystroke
 *   reads again for a minute; the palette opening again does. Meanwhile there are no rows of this
 *   source, or the rows of the entries read before.
 */

/** The icon of an entry that names none. */
const DEFAULT_ICON = "apps";

/** A slash command: the word after the slash, and the text after a space when there is one. */
const SLASH_COMMAND = /^\/(\S*)(?:\s+([\s\S]*))?$/;

const ENTRIES_KEY = ["/apps/palette-entries"];
/** Entries read less than this long ago are not read again, nor after a read that failed this long ago. */
const ENTRIES_STALE_MS = 60_000;
/**
 * How the entries are read. No component watches them, so react-query would drop them five minutes
 * after the last read and the next search would wait for the core again. They stay instead
 * (cacheTime Infinity, react-query 4) and are read again when older than a minute.
 */
const ENTRIES_QUERY = { queryKey: ENTRIES_KEY, staleTime: ENTRIES_STALE_MS, cacheTime: Infinity };

/** Whether the last read of the entries failed less than a minute ago, with no read running now. */
function failedLately(ctx: PaletteCtx): boolean {
    const state = ctx.queryClient.getQueryState(ENTRIES_KEY);
    return state?.status === "error" && state.fetchStatus === "idle" && Date.now() - state.errorUpdatedAt < ENTRIES_STALE_MS;
}

/**
 * Builds the items from the entries. With entries in the cache the items come at once, so they
 * always carry the text typed now, and entries older than a minute are read again in the
 * background for the next search. Without a cache they come once the entries are read; the palette
 * shows no rows of this source meanwhile. A read that runs is shared, and after a failed read no
 * keystroke reads again for a minute: no rows meanwhile, or the rows of the entries read before.
 */
function withEntries(ctx: PaletteCtx, build: (entries: IAppPaletteEntry[]) => PaletteItem[]): PaletteItem[] | Promise<PaletteItem[]> {
    const cached = ctx.queryClient.getQueryData<IListResponse<IAppPaletteEntry>>(ENTRIES_KEY);
    const failed = failedLately(ctx);
    if (cached) {
        if (!failed) {
            void ctx.queryClient.prefetchQuery(ENTRIES_QUERY);
        }
        return build(cached.data ?? []);
    }
    if (failed) {
        return [];
    }
    return ctx.queryClient.fetchQuery<IListResponse<IAppPaletteEntry>>(ENTRIES_QUERY)
        .then((entries) => build(entries?.data ?? []));
}

/** The panel of an entry, opened with the question, and how: from a search, by a command, or by the row "Continue". */
function panelOf(entry: IAppPaletteEntry, question: string, via: PalettePanelVia): PalettePanel {
    return {
        id: entry.id,
        title: t(entry.label),
        iconName: entry.icon ?? DEFAULT_ICON,
        render: (host) => <AppPalettePanel entry={entry} question={question} via={via} {...host} />,
    };
}

/** The items of a search that starts with `/`. */
function commandItems(entries: IAppPaletteEntry[], query: string): PaletteItem[] {
    const match = SLASH_COMMAND.exec(query.trim());
    if (!match) {
        return [];
    }
    const typed = match[1].toLowerCase();
    const text = (match[2] ?? "").trim();
    const withCommand = entries.filter((entry): entry is IAppPaletteEntry & { command: string } => typeof entry.command === "string" && entry.command !== "");
    // The command typed in full comes first, then the ones it begins.
    const matching = withCommand.filter((entry) => entry.command.startsWith(typed));
    return [...matching.filter((entry) => entry.command === typed), ...matching.filter((entry) => entry.command !== typed)]
        .map((entry) => ({
            id: `appCommand:${entry.id}`,
            label: text ? `${t(entry.label)}: ${text}` : `/${entry.command}`,
            sublabel: text ? `/${entry.command}` : t(entry.label),
            iconName: entry.icon ?? DEFAULT_ICON,
            group: "Commands",
            panel: panelOf(entry, text, "command"),
        }));
}

/** The rows that lead back to a panel, for an empty search. */
function resumeItems(ctx: PaletteCtx): PaletteItem[] | Promise<PaletteItem[]> {
    const resumes = readResumes();
    if (Object.keys(resumes).length === 0) {
        return [];
    }
    return withEntries(ctx, (entries) => entries
        .filter((entry) => resumes[entry.id] !== undefined)
        .map((entry) => ({
            id: `appResume:${entry.id}`,
            label: t("Continue: $label", { "$label": resumes[entry.id] }),
            sublabel: t(entry.label),
            iconName: entry.icon ?? DEFAULT_ICON,
            group: "Continue",
            panel: panelOf(entry, "", "resume"),
        })));
}

/** The items of a normal search: each entry with the typed text as the question. */
function searchItems(entries: IAppPaletteEntry[], question: string): PaletteItem[] {
    return entries.map((entry): PaletteItem => ({
        id: `appEntry:${entry.id}`,
        label: `${t(entry.label)}: ${question}`,
        sublabel: entry.description ? t(entry.description) : undefined,
        iconName: entry.icon ?? DEFAULT_ICON,
        group: APPS_GROUP,
        weight: entry.weight ?? PALETTE_ENTRY_WEIGHT_DEFAULT,
        panel: panelOf(entry, question, "search"),
    }));
}

export const appEntriesSource: PaletteSource = {
    id: "appEntries",
    // An entry without its own weight lists above navigation (400) and records (300), so Enter runs
    // "<label>: <text>"; the calculator (900) stays above. Instant: the items come at once from
    // react-query's cache.
    weight: PALETTE_ENTRY_WEIGHT_DEFAULT,
    instant: true,
    emptyQuery: true,
    slashQuery: true,
    // Opening the palette reads the entries ahead when they are missing or older than a minute, also
    // within a minute of a failed read. A failure here is quiet: the next search shows it.
    prepare(ctx): void {
        void ctx.queryClient.prefetchQuery(ENTRIES_QUERY);
    },
    search(query, ctx): PaletteItem[] | Promise<PaletteItem[]> {
        const question = query.trim();
        if (!question) {
            return resumeItems(ctx);
        }
        if (question.startsWith("/")) {
            return withEntries(ctx, (entries) => commandItems(entries, question));
        }
        return withEntries(ctx, (entries) => searchItems(entries, question));
    },
};

registerPaletteSource(appEntriesSource);
