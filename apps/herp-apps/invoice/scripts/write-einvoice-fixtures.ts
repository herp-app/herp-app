import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildCii, checkInvoice } from "../src/einvoice/index.js";
import { domestic19, EINVOICE_FIXTURES, xrechnungPublicBuyer } from "../src/einvoice/fixtures/index.js";
import type { EInvoiceProfile, IEInvoice } from "../src/einvoice/model.js";

/**
 * @file Dev tool for scripts/validate-einvoice.sh: writes the CII XML of every e-invoice fixture for each
 * profile it targets (<name>.<profile>.xml) into the given folder, plus two broken documents
 * (negative-*.xml) the validators must refuse, so a run proves the validation scenarios really ran.
 * Usage: pnpm exec tsx scripts/write-einvoice-fixtures.ts <out-dir>
 */

const outDir = resolve(process.argv[2] ?? ".einvoice-out/xml");
mkdirSync(outDir, { recursive: true });
for (const file of readdirSync(outDir)) {
    if (file.endsWith(".xml")) {
        rmSync(join(outDir, file));
    }
}

function write(fileName: string, invoice: IEInvoice, profile: EInvoiceProfile): void {
    writeFileSync(join(outDir, fileName), buildCii(invoice, { profile }), "utf8");
    const findings = checkInvoice(invoice, profile);
    const summary = findings.length === 0 ? "no findings" : findings.map((finding) => `${finding.severity} ${finding.rule}`).join(", ");
    console.info(`${fileName}: checkInvoice ${summary}`);
}

for (const fixture of EINVOICE_FIXTURES) {
    for (const profile of fixture.profiles) {
        write(`${fixture.name}.${profile}.xml`, fixture.invoice, profile);
    }
}

// Negative controls: one EN 16931 calculation error, one missing XRechnung element.
write("negative-line-total.en16931.xml", { ...domestic19, totals: { ...domestic19.totals, lineTotal: 733.51 } }, "en16931");
write("negative-no-buyer-reference.xrechnung.xml", { ...xrechnungPublicBuyer, buyerReference: undefined }, "xrechnung");
