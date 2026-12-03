// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import type { IAppPaletteEntry, IListResponse } from "herp-types";
import type { PaletteCtx, PaletteItem } from "../types";

/**
 * @file Specs of the palette source of the apps' palette entries: while the user types, every entry
 * the user gets from the core is an item "<label>: <typed text>" with its icon. Choosing it opens the
 * entry's panel with the typed text. An entry lists by its app's weight (500 without one), above
 * navigation (400) and records (300) and below only a calculator result (900). A query that starts with `/` lists the entries with a command:
 * `/` and a part of a command list the commands, `/<command> text` (or a part of it, in any case) lists the matching
 * commands with the text as the question, the full command first, and a command alone opens its panel with an empty question. An empty
 * query lists a row "Continue: <label>" for each entry whose panel left one for this tab, and asks the
 * core nothing when there is none. A failed read of the entries reaches the palette, which drops
 * this source's items and keeps the others. With the entries in the cache every answer comes at
 * once with the text typed now, and entries older than a minute are read again in the background;
 * without a cache the answer comes once the entries are read.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string, replace?: Record<string, string>) => Object.entries(replace ?? {})
        .reduce((result, [key, value]) => result.replace(key, value), text === "Ask the helper" ? "Frag den Helfer" : text),
    useT: () => (text: string) => text,
}));
// The panel itself has its own spec: here only what it is given matters.
vi.mock("../AppPalettePanel", () => ({
    default: (props: { entry: IAppPaletteEntry; question: string; via: string; visible: boolean }) => (
        <span>{`${props.entry.id}|${props.question}|${props.visible ? "visible" : "hidden"}|${props.via}`}</span>
    ),
}));
vi.mock("../registry", () => ({ registerPaletteSource: () => undefined }));

const { appEntriesSource } = await import("./appEntriesSource");

const ENTRIES: IAppPaletteEntry[] = [
    { id: "App.1/ask", app: "App.1", appName: "helper", name: "ask", label: "Ask the helper", icon: "help", url: "/apps/helper/ui/palette.js?v=1", command: "ask" },
    { id: "App.2/note", app: "App.2", appName: "notes", name: "note", label: "Write a note", url: "/apps/notes/ui/note.js?v=1" },
    { id: "App.3/ask", app: "App.3", appName: "other", name: "ask", label: "Ask the other", url: "/apps/other/ui/palette.js?v=1", command: "ask" },
    { id: "App.4/assign", app: "App.4", appName: "tasks", name: "assign", label: "Assign a task", url: "/apps/tasks/ui/assign.js?v=1", command: "assign" },
];

/** The question the panel of an item gets, as the spec panel shows it. */
function shownOf(item: PaletteItem): string[] {
    render(<>{item.panel?.render({ visible: true, openedAt: 1, notify: () => undefined, close: () => undefined, hide: () => undefined })}</>);
    const shown = screen.getByText(new RegExp(`^${item.panel?.id ?? ""}\\|`)).textContent ?? "";
    cleanup();
    return shown.split("|");
}

function questionOf(item: PaletteItem): string {
    return shownOf(item)[1];
}

/** How the panel of an item is opened: from a normal search, a slash command or the row "Continue". */
function viaOf(item: PaletteItem): string {
    return shownOf(item)[3];
}

function ctxWith(answer: () => Promise<IListResponse<IAppPaletteEntry>>): { ctx: PaletteCtx; keys: unknown[] } {
    const keys: unknown[] = [];
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, "fetchQuery").mockImplementation((options: unknown) => {
        keys.push((options as { queryKey: unknown }).queryKey);
        return answer() as never;
    });
    return { ctx: { menus: [], go: () => undefined, goToContent: () => undefined, queryClient }, keys };
}

/**
 * A context whose cache already holds the entries, read `ageMs` ago. A refresh asks the default
 * query function, which the spec counts and never answers.
 */
function cachedCtx(entries: IAppPaletteEntry[], ageMs: number): { ctx: PaletteCtx; fetched: unknown[] } {
    const fetched: unknown[] = [];
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: {
                queryFn: ({ queryKey }) => {
                    fetched.push(queryKey);
                    return new Promise<never>(() => undefined);
                },
            },
        },
    });
    const cached: IListResponse<IAppPaletteEntry> = { data: entries, length: entries.length };
    queryClient.setQueryData(["/apps/palette-entries"], cached, { updatedAt: Date.now() - ageMs });
    return { ctx: { menus: [], go: () => undefined, goToContent: () => undefined, queryClient }, fetched };
}

/** The items of an answer given at once; fails for an answer that comes later. */
function answeredAtOnce(answer: ReturnType<typeof appEntriesSource.search>): PaletteItem[] {
    if (answer instanceof Promise) {
        throw new Error("The source answered later, not at once.");
    }
    return Array.isArray(answer) ? answer : answer.items;
}

async function search(query: string, ctx: PaletteCtx): Promise<PaletteItem[]> {
    const answer = await appEntriesSource.search(query, ctx);
    return Array.isArray(answer) ? answer : answer.items;
}

/**
 * A context on a real react-query client whose reads of the entries the spec counts and answers:
 * `answer` is asked once per read.
 */
function liveCtx(answer: () => Promise<IListResponse<IAppPaletteEntry>>): { ctx: PaletteCtx; reads: () => number } {
    let reads = 0;
    const queryClient = new QueryClient({
        defaultOptions: { queries: { queryFn: () => { reads++; return answer(); } } },
        // A failed read is part of what is under test, not a failure of the spec.
        logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
    });
    return { ctx: { menus: [], go: () => undefined, goToContent: () => undefined, queryClient }, reads: () => reads };
}

/** Lets a read that was answered reach the cache. */
async function flush() {
    for (let round = 0; round < 5; round++) {
        await Promise.resolve();
    }
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("appEntriesSource", () => {
    it("lists every entry with the typed text and its icon, above the other sources", async () => {
        const { ctx, keys } = ctxWith(async () => ({ data: ENTRIES, length: 2 }));

        const items = await search("  why is it late? ", ctx);

        expect(keys).toEqual([["/apps/palette-entries"]]);
        expect(items.map((item) => [item.label, item.iconName, item.group])).toEqual([
            ["Frag den Helfer: why is it late?", "help", "Apps"],
            ["Write a note: why is it late?", "apps", "Apps"],
            ["Ask the other: why is it late?", "apps", "Apps"],
            ["Assign a task: why is it late?", "apps", "Apps"],
        ]);
        // Above navigation (400) and records (300), below the calculator (900), which only answers an expression.
        expect(appEntriesSource.weight).toBe(500);
        expect(items.map((item) => item.weight)).toEqual([500, 500, 500, 500]);
        expect(appEntriesSource.instant).toBe(true);
    });

    it("opens the entry's panel with the typed text", async () => {
        const { ctx } = ctxWith(async () => ({ data: ENTRIES, length: ENTRIES.length }));
        const [item] = await search("why", ctx);

        expect(item.execute).toBeUndefined();
        expect(item.panel?.id).toBe("App.1/ask");
        expect(item.panel?.title).toBe("Frag den Helfer");
        render(<>{item.panel?.render({ visible: true, openedAt: 1, notify: () => undefined, close: () => undefined, hide: () => undefined })}</>);
        expect(screen.getByText("App.1/ask|why|visible|search")).toBeTruthy();
    });

    it("lists nothing for an empty query without a row to continue, and does not ask the core", async () => {
        const { ctx, keys } = ctxWith(async () => ({ data: ENTRIES, length: 2 }));

        expect(await search("   ", ctx)).toEqual([]);
        expect(keys).toEqual([]);
    });

    it("hands a failed read of the entries to the palette", async () => {
        const { ctx } = ctxWith(async () => { throw new Error("offline"); });

        await expect(search("why", ctx)).rejects.toThrow("offline");
    });

    describe("with the entries in the cache", () => {
        it("answers at once with the text typed now, and refreshes old entries in the background", () => {
            const { ctx, fetched } = cachedCtx(ENTRIES.slice(0, 2), 120_000);

            const items = answeredAtOnce(appEntriesSource.search("why is it late", ctx));

            expect(items.map((item) => item.label)).toEqual(["Frag den Helfer: why is it late", "Write a note: why is it late"]);
            expect(questionOf(items[0])).toBe("why is it late");
            expect(fetched).toEqual([["/apps/palette-entries"]]);
        });

        it("does not ask the core while the entries are less than a minute old", () => {
            const { ctx, fetched } = cachedCtx(ENTRIES, 1_000);

            expect(answeredAtOnce(appEntriesSource.search("why", ctx))).toHaveLength(ENTRIES.length);
            expect(fetched).toEqual([]);
        });

        it("answers a slash command and an empty search at once too", async () => {
            const { writeResume } = await import("../paletteResume");
            writeResume("App.1/ask", "Why late?");
            const { ctx } = cachedCtx(ENTRIES, 1_000);

            expect(answeredAtOnce(appEntriesSource.search("/ask why", ctx)).map((item) => item.label)).toEqual(["Frag den Helfer: why", "Ask the other: why"]);
            expect(answeredAtOnce(appEntriesSource.search("", ctx)).map((item) => item.label)).toEqual(["Continue: Why late?"]);
            window.sessionStorage.clear();
        });
    });

    it("without the entries in the cache, answers once they came", async () => {
        const { ctx } = ctxWith(async () => ({ data: ENTRIES, length: ENTRIES.length }));

        const answer = appEntriesSource.search("why", ctx);

        expect(answer).toBeInstanceOf(Promise);
        expect((await search("why", ctx)).map((item) => item.label)[0]).toBe("Frag den Helfer: why");
    });

    describe("when the palette opens", () => {
        it("reads the entries ahead, so the first keystroke answers at once", async () => {
            const { ctx, reads } = liveCtx(async () => ({ data: ENTRIES.slice(0, 1), length: 1 }));

            appEntriesSource.prepare?.(ctx);
            await flush();

            expect(reads()).toBe(1);
            expect(answeredAtOnce(appEntriesSource.search("why", ctx)).map((item) => item.label)).toEqual(["Frag den Helfer: why"]);
            expect(reads()).toBe(1);
        });

        it("does not read entries again that are less than a minute old", async () => {
            const { ctx, reads } = liveCtx(async () => ({ data: ENTRIES, length: ENTRIES.length }));

            appEntriesSource.prepare?.(ctx);
            await flush();
            appEntriesSource.prepare?.(ctx);
            await flush();

            expect(reads()).toBe(1);
        });
    });

    it("keeps the entries while nothing else uses them, longer than react-query's five minutes", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const { ctx } = liveCtx(async () => ({ data: ENTRIES, length: ENTRIES.length }));

        await search("why", ctx);
        vi.advanceTimersByTime(30 * 60_000);

        expect(ctx.queryClient.getQueryData(["/apps/palette-entries"])).toEqual({ data: ENTRIES, length: ENTRIES.length });
        expect(answeredAtOnce(appEntriesSource.search("why", ctx))).toHaveLength(ENTRIES.length);
    });

    describe("a read that keeps failing", () => {
        it("is sent once while it is in flight, however many keys are typed", async () => {
            let fail: (error: Error) => void = () => undefined;
            const { ctx, reads } = liveCtx(() => new Promise((_resolve, reject) => { fail = reject; }));

            const answers = ["w", "wh", "why"].map((query) => Promise.resolve(appEntriesSource.search(query, ctx)).catch(() => "failed"));
            fail(new Error("offline"));

            expect(await Promise.all(answers)).toEqual(["failed", "failed", "failed"]);
            expect(reads()).toBe(1);
        });

        it("is not sent again on the next keystrokes, but a minute after the failure or when the palette opens again", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
            const { ctx, reads } = liveCtx(async () => { throw new Error("offline"); });

            await expect(search("w", ctx)).rejects.toThrow("offline");
            expect(answeredAtOnce(appEntriesSource.search("wh", ctx))).toEqual([]);
            expect(answeredAtOnce(appEntriesSource.search("why", ctx))).toEqual([]);
            expect(reads()).toBe(1);

            vi.advanceTimersByTime(61_000);
            await expect(search("why ", ctx)).rejects.toThrow("offline");
            expect(reads()).toBe(2);

            appEntriesSource.prepare?.(ctx);
            await flush();
            expect(reads()).toBe(3);
        });

        it("does not refresh entries in the cache on every keystroke after a failed refresh", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
            let fails = false;
            const { ctx, reads } = liveCtx(async () => {
                if (fails) throw new Error("offline");
                return { data: ENTRIES, length: ENTRIES.length };
            });
            await search("w", ctx);
            fails = true;
            vi.advanceTimersByTime(61_000);

            // The old entries answer at once; the one refresh fails in the background.
            expect(answeredAtOnce(appEntriesSource.search("wh", ctx))).toHaveLength(ENTRIES.length);
            await flush();
            expect(answeredAtOnce(appEntriesSource.search("why", ctx))).toHaveLength(ENTRIES.length);
            expect(answeredAtOnce(appEntriesSource.search("why ", ctx))).toHaveLength(ENTRIES.length);
            await flush();

            expect(reads()).toBe(2);
        });
    });

    it("lists an entry by the weight its app set", async () => {
        const { ctx } = ctxWith(async () => ({ data: [{ ...ENTRIES[1], weight: 250 }], length: 1 }));

        expect((await search("why", ctx)).map((item) => item.weight)).toEqual([250]);
    });

    it("gives the built-in sources their fixed weights: calculator, app entries, navigation, records", async () => {
        const { calculatorSource } = await import("./calculatorSource");
        const { navigateSource } = await import("./navigateSource");
        const { recordsSource } = await import("./recordsSource");

        expect([calculatorSource.weight, appEntriesSource.weight, navigateSource.weight, recordsSource.weight]).toEqual([900, 500, 400, 300]);
    });

    it("answers an empty query and a query that starts with a slash", () => {
        expect(appEntriesSource.emptyQuery).toBe(true);
        expect(appEntriesSource.slashQuery).toBe(true);
    });

    describe("a query that starts with a slash", () => {
        const all = () => ctxWith(async () => ({ data: ENTRIES, length: ENTRIES.length }));

        it("lists every command for a slash alone, with its label, both apps for a shared command", async () => {
            const items = await search("/", all().ctx);

            expect(items.map((item) => [item.label, item.sublabel, item.group])).toEqual([
                ["/ask", "Frag den Helfer", "Commands"],
                ["/ask", "Ask the other", "Commands"],
                ["/assign", "Assign a task", "Commands"],
            ]);
        });

        it("narrows the commands to the part typed, and opens a panel with an empty question", async () => {
            const items = await search("/ask", all().ctx);

            expect(items.map((item) => item.panel?.id)).toEqual(["App.1/ask", "App.3/ask"]);
            expect(questionOf(items[0])).toBe("");
            expect(await search("/as", all().ctx)).toHaveLength(3);
            expect(await search("/zz", all().ctx)).toEqual([]);
        });

        it("puts the entries of a command with text at the top, with the text as the question", async () => {
            const items = await search("/ask  why is it late? ", all().ctx);

            expect(items.map((item) => [item.label, item.sublabel])).toEqual([
                ["Frag den Helfer: why is it late?", "/ask"],
                ["Ask the other: why is it late?", "/ask"],
            ]);
            expect(questionOf(items[0])).toBe("why is it late?");
        });

        it("lists the commands a part begins, with the text as the question, the full command first", async () => {
            const items = await search("/as why", all().ctx);

            expect(items.map((item) => [item.label, item.sublabel])).toEqual([
                ["Frag den Helfer: why", "/ask"],
                ["Ask the other: why", "/ask"],
                ["Assign a task: why", "/assign"],
            ]);
            expect(questionOf(items[2])).toBe("why");
            expect((await search("/assign why", all().ctx)).map((item) => item.panel?.id)).toEqual(["App.4/assign"]);
        });

        it("reads the command in any case", async () => {
            expect((await search("/ASK why", all().ctx)).map((item) => item.panel?.id)).toEqual(["App.1/ask", "App.3/ask"]);
            expect((await search("/As", all().ctx))).toHaveLength(3);
        });
    });

    describe("an empty query", () => {
        afterEach(() => { window.sessionStorage.clear(); });

        it("lists a row \"Continue\" for each entry that left one for the tab, opening it with an empty question", async () => {
            const { writeResume } = await import("../paletteResume");
            writeResume("App.1/ask", "Why late?");
            writeResume("App.9/gone", "Old");
            const { ctx } = ctxWith(async () => ({ data: ENTRIES, length: ENTRIES.length }));

            const items = await search("", ctx);

            expect(items.map((item) => [item.label, item.sublabel, item.iconName, item.group, item.panel?.id])).toEqual([
                ["Continue: Why late?", "Frag den Helfer", "help", "Continue", "App.1/ask"],
            ]);
            expect(questionOf(items[0])).toBe("");
        });
    });

    it("tells the panel how it was opened: from a search, by a command, or by the row Continue", async () => {
        const { writeResume } = await import("../paletteResume");
        const { ctx } = ctxWith(async () => ({ data: ENTRIES, length: ENTRIES.length }));

        expect(viaOf((await search("why", ctx))[0])).toBe("search");
        expect(viaOf((await search("/ask why", ctx))[0])).toBe("command");
        expect(viaOf((await search("/ask", ctx))[0])).toBe("command");
        writeResume("App.1/ask", "Why late?");
        expect(viaOf((await search("", ctx))[0])).toBe("resume");
        window.sessionStorage.clear();
    });
});
