/**
 * @file The page size of a template as css. A template names its paper ("A6"), but Chromium only
 * knows a few paper names in `@page { size }`. Any other name makes the rule invalid, and the
 * document is printed on the default paper of the print service without a word. So the ISO
 * papers Chromium does not know are written as their size in mm.
 */

/** The paper names css knows for `@page { size }`, in small letters. */
const CSS_PAPERS = new Set(["a5", "a4", "a3", "b5", "b4", "jis-b5", "jis-b4", "letter", "legal", "ledger"]);

/** Width and height of the largest paper of an ISO 216 series, in mm. */
const SERIES_BASE: Record<string, [number, number]> = { a: [841, 1189], b: [1000, 1414] };
const SMALLEST = 10;

/** Width and height of an ISO paper in mm ("a6" gives 105 × 148), or undefined for another name. */
function isoPaper(name: string): [number, number] | undefined {
    const match = /^([ab])(\d{1,2})$/.exec(name);
    if (!match) return undefined;
    const steps = Number(match[2]);
    if (steps > SMALLEST) return undefined;
    let [width, height] = SERIES_BASE[match[1]];
    // Each next paper is the one before cut in half across its long side, rounded down.
    for (let step = 0; step < steps; step++) [width, height] = [Math.floor(height / 2), width];
    return [width, height];
}

/** The value of `@page { size }` for the paper a template names. Without a name it is A4. */
export function pageSizeCss(size: string | undefined): string {
    const trimmed = (size ?? "").trim();
    if (!trimmed) return "A4";
    const [name, orientation, ...rest] = trimmed.toLowerCase().split(/\s+/);
    if (rest.length > 0 || CSS_PAPERS.has(name)) return trimmed;
    if (orientation !== undefined && orientation !== "landscape" && orientation !== "portrait") return trimmed;
    const paper = isoPaper(name);
    if (!paper) return trimmed;
    const [width, height] = orientation === "landscape" ? [paper[1], paper[0]] : paper;
    return `${width}mm ${height}mm`;
}
