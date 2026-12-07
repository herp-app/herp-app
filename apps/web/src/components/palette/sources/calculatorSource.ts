import { t } from "../../translation/Translation";
import { registerPaletteSource } from "../registry";
import type { PaletteItem, PaletteSource } from "../types";

const HISTORY_KEY = "palette.calc.history";
const HISTORY_MAX = 10;
/** Only digits, whitespace and arithmetic operators — no letters/identifiers,
 *  so evaluating via Function cannot reach globals or call anything. */
const ALLOWED = /^[0-9\s+\-*/%.,()^]+$/;

interface CalcEntry {
    expr: string;
    result: string;
}

function looksLikeCalc(s: string): boolean {
    return ALLOWED.test(s) && /[0-9]/.test(s) && /[+\-*/%^]/.test(s);
}

function evaluate(input: string): number | undefined {
    const clean = input.trim();
    if (!clean || !ALLOWED.test(clean)) {
        return undefined;
    }
    const expr = clean.replace(/,/g, ".").replace(/\^/g, "**");
    try {
        // eslint-disable-next-line no-new-func
        const value = Function(`"use strict"; return (${expr});`)();
        return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

function formatResult(n: number): string {
    return String(Math.round(n * 1e10) / 1e10);
}

function loadHistory(): CalcEntry[] {
    try {
        const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

function pushHistory(entry: CalcEntry): void {
    const list = loadHistory().filter((e) => !(e.expr === entry.expr && e.result === entry.result));
    list.unshift(entry);
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)));
    } catch {
        // ignore quota / unavailable storage
    }
}

function copy(text: string): void {
    void navigator.clipboard?.writeText(text);
}

/**
 * @file Calculator source (weight 900, above every other hit). Detects an arithmetic expression (digits + an operator, or
 * an explicit leading "="), shows the result (Enter copies it to the clipboard
 * and records it), and lists the last {@link HISTORY_MAX} calculations while a
 * calculation is being typed.
 */
export const calculatorSource: PaletteSource = {
    id: "calculator",
    // Above every other hit: it only answers an expression.
    weight: 900,
    instant: true,
    search(query) {
        const s = query.trim();
        const explicit = s.startsWith("=");
        const expr = (explicit ? s.slice(1) : s).trim();
        if (!explicit && !looksLikeCalc(expr)) {
            return [];
        }

        const items: PaletteItem[] = [];
        const value = expr ? evaluate(expr) : undefined;
        if (value !== undefined) {
            const result = formatResult(value);
            items.push({
                id: "calc:result",
                label: `${expr} = ${result}`,
                sublabel: t("Copy result"),
                group: "Calculator",
                iconName: "calculate",
                execute: () => { copy(result); pushHistory({ expr, result }); },
            });
        }

        loadHistory().forEach((entry, i) => {
            items.push({
                id: `calc:history:${i}`,
                label: `${entry.expr} = ${entry.result}`,
                sublabel: t("Copy result"),
                group: "Calculator",
                iconName: "history",
                execute: () => copy(entry.result),
            });
        });

        return items;
    },
};

registerPaletteSource(calculatorSource);
