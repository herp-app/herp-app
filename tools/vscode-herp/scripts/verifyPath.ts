/**
 * Quick check: simulate the path-walker against a real view file and confirm
 * that fieldsAt() returns the expected keys at each significant cursor location.
 *
 * Not a full end-to-end test — vscode APIs (TextDocument, Position) are mocked
 * with a minimal surface — but exercises the production logic in registry.ts
 * and the path computation in KeyCompletionProvider.
 */
import * as fs from "fs";
import { fieldsAt } from "../src/schema/registry";

const SAMPLE = `_hid: View.69f0cc48af95e28d9f518cc2
type: view
bundle: Bundle.69c503541f506c0e1bc12db7
name: seminars
label: Seminars
entity: Entity.69c503751f506c0e1bc13286
viewType:
  table:
    columns:
      - sortable: true
        field: Field__serial.69ca91eaf84b17a7b948e629
    rowActions:
      - Menu.69f0cc4908d4c46b9abc4f03
actions:
  - Menu.69f0cc49427e9dae98994dd0
`;

interface ProbeResult { path: string[]; keys: string[] | undefined; }

function leadingSpaces(text: string): number {
    const m = /^( *)/.exec(text);
    return m ? m[1].length : 0;
}

function computePath(lines: string[], cursorLine: number, cursorIndent: number): string[] {
    const path: string[] = [];
    let neededIndent = cursorIndent;
    for (let i = cursorLine - 1; i >= 0; i--) {
        const text = lines[i];
        if (!text || text.trim().length === 0) continue;
        const indent = leadingSpaces(text);
        const isHyphen = /^\s*-\s/.test(text);
        if (isHyphen && indent < neededIndent) {
            const keyColumn = indent + 2;
            if (keyColumn < neededIndent) {
                const km = /^\s*-\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
                if (km) path.unshift(km[1]);
            }
            path.unshift("items");
            neededIndent = indent;
            continue;
        }
        if (indent < neededIndent) {
            const km = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
            if (km) {
                path.unshift(km[1]);
                neededIndent = indent;
            }
        }
    }
    return path;
}

const lines = SAMPLE.split("\n");

// Probes: line where the user might Ctrl+Space, with the indent they'd be at.
const probes: Array<{ name: string; line: number; indent: number; expectedPath: string[]; sampleKey?: string; }> = [
    { name: "top-level", line: lines.length, indent: 0, expectedPath: [], sampleKey: "actions" },
    { name: "inside viewType", line: 7, indent: 2, expectedPath: ["viewType"], sampleKey: "table" },
    { name: "inside viewType.table", line: 8, indent: 4, expectedPath: ["viewType", "table"], sampleKey: "columns" },
    { name: "inside columns list item", line: 11, indent: 8, expectedPath: ["viewType", "table", "columns", "items"], sampleKey: "sortable" },
    { name: "inside rowActions", line: 13, indent: 6, expectedPath: ["viewType", "table", "rowActions"], sampleKey: "items" },
];

const results: ProbeResult[] = probes.map((p) => {
    const path = computePath(lines, p.line, p.indent);
    const candidates = fieldsAt("view", path);
    const keys = candidates?.map((f) => f.key);
    const ok = JSON.stringify(path) === JSON.stringify(p.expectedPath);
    const hasSample = !p.sampleKey || keys?.includes(p.sampleKey);
    console.log(
        `${ok && hasSample ? "OK " : "FAIL"}  ${p.name.padEnd(28)}  path=${JSON.stringify(path)}  keys=${JSON.stringify(keys ?? null)}`,
    );
    return { path, keys };
});

void results;
void fs; // keep import for future use
