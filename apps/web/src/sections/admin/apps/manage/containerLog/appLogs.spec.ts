import type { IAppLogLine } from "herp-types";
import { describe, expect, it } from "vitest";
import { filterLogLines, lastLogTime, logLineKeys, mergeLogLines } from "./appLogs";

/**
 * @file Spec of the pure helpers of the container log tab. A live poll asks for the lines since the
 * time of the last line the tab has. Docker sends that line again, so the merge drops every line
 * that is not newer, and keeps only the last lines up to the tail. Without any time a poll asks
 * for the whole tail again, so its answer takes the place of the lines the tab has. The key of a
 * line does not depend on its place, so lines that go at the front do not change the others. The filter keeps the lines that
 * hold its text, in any case.
 */

const line = (time: string, text: string, stream: IAppLogLine["stream"] = "stdout"): IAppLogLine => ({ stream, time, line: text });

const A = line("2026-11-15T10:00:00.100000000Z", "one");
const B = line("2026-11-15T10:00:01.000000000Z", "two", "stderr");
const C = line("2026-11-15T10:00:02.000000000Z", "three");
const D = line("2026-11-15T10:00:03.000000000Z", "four");

describe("lastLogTime", () => {
    it("is the time of the last line that has one", () => {
        expect(lastLogTime([A, B, line("", "no time")])).toBe(B.time);
    });

    it("is undefined without lines or times", () => {
        expect(lastLogTime([])).toBeUndefined();
        expect(lastLogTime([line("", "no time")])).toBeUndefined();
    });
});

describe("mergeLogLines", () => {
    it("adds only the lines that are newer than the last one it has", () => {
        expect(mergeLogLines([A, B], [B, C], 100)).toEqual([A, B, C]);
    });

    it("adds nothing when docker only sent the last line again", () => {
        const previous = [A, B];
        expect(mergeLogLines(previous, [B], 100)).toBe(previous);
    });

    it("keeps only the last lines up to the tail", () => {
        expect(mergeLogLines([A, B], [C, D], 3)).toEqual([B, C, D]);
    });

    it("takes all incoming lines when it has none yet", () => {
        expect(mergeLogLines([], [A, B], 100)).toEqual([A, B]);
    });

    it("takes the incoming lines in place of lines without a time, so a poll without since does not add them twice", () => {
        const noTime = line("", "no time");
        expect(mergeLogLines([noTime], [noTime, A], 100)).toEqual([noTime, A]);
    });
});

describe("filterLogLines", () => {
    it("keeps the lines that hold the text, in any case", () => {
        expect(filterLogLines([A, B, C], "TWO")).toEqual([B]);
    });

    it("keeps every line for an empty filter", () => {
        const lines = [A, B];
        expect(filterLogLines(lines, "  ")).toBe(lines);
    });
});

describe("logLineKeys", () => {
    it("gives every line a key that stays when lines in front of it go", () => {
        const twin = line(A.time, "one again");
        expect(logLineKeys([A, twin, B, C]).slice(2)).toEqual(logLineKeys([B, C]));
        expect(logLineKeys([A, twin, B])).toEqual([`${A.time}|stdout|0`, `${A.time}|stdout|1`, `${B.time}|stderr|0`]);
    });
});
