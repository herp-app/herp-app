import type { EInvoiceProfile, IEInvoice } from "../model.js";
import { creditNote, domestic19, mixedRatesWithFreight } from "./domestic.js";
import { grossPrices, skontoInvoice, xrechnungPublicBuyer } from "./special.js";
import { exportOutsideEu, intraCommunitySupply, zeroRatePhotovoltaic } from "./taxCategories.js";

/**
 * @file The list of synthetic e-invoice fixtures, each with the profiles it is valid for and the warnings
 * the checker is expected to report. The specs and the validator script (scripts/validate-einvoice.sh)
 * both read this list.
 */

export interface IEInvoiceFixture {
    /** file name stem of the generated XML */
    name: string;
    /** the profiles the fixture must pass without errors */
    profiles: EInvoiceProfile[];
    invoice: IEInvoice;
    /** rule ids of the warnings checkInvoice() reports, per profile */
    expectedWarnings?: Partial<Record<EInvoiceProfile, string[]>>;
}

export const EINVOICE_FIXTURES: IEInvoiceFixture[] = [
    { name: "domestic-19", profiles: ["en16931"], invoice: domestic19 },
    { name: "mixed-rates-freight", profiles: ["en16931"], invoice: mixedRatesWithFreight },
    { name: "intra-community-k", profiles: ["en16931"], invoice: intraCommunitySupply },
    { name: "credit-note-381", profiles: ["en16931"], invoice: creditNote },
    { name: "gross-prices", profiles: ["en16931"], invoice: grossPrices, expectedWarnings: { en16931: ["BR-CO-17"] } },
    { name: "export-g", profiles: ["en16931"], invoice: exportOutsideEu },
    { name: "zero-rate-pv", profiles: ["en16931"], invoice: zeroRatePhotovoltaic },
    { name: "xrechnung-leitweg", profiles: ["xrechnung"], invoice: xrechnungPublicBuyer },
    { name: "skonto", profiles: ["en16931", "xrechnung"], invoice: skontoInvoice },
];

export { creditNote, domestic19, exportOutsideEu, grossPrices, intraCommunitySupply, mixedRatesWithFreight, skontoInvoice, xrechnungPublicBuyer, zeroRatePhotovoltaic };
