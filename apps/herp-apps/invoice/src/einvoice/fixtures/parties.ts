import type { IBuyer, IPaymentInstructions, ISeller } from "../model.js";

/**
 * @file Invented sellers, buyers and bank data shared by the e-invoice fixtures. All names, addresses and
 * numbers are made up; the IBAN and the VAT ids are the usual sample values of documentation.
 */

/** A German print shop, the seller of most fixtures. */
export const printShopSeller: ISeller = {
    name: "Druckwerk Hollerbach GmbH",
    legalRegistrationId: { id: "HRB 12345" },
    vatId: "DE123456789",
    taxNumber: "151/815/08156",
    additionalLegalInfo: "Geschäftsführerin: Erika Beispiel, Amtsgericht Memmingen HRB 12345",
    electronicAddress: { address: "rechnung@druckwerk-hollerbach.example", schemeId: "EM" },
    address: {
        line1: "Kanalstraße 7",
        postCode: "89312",
        city: "Günzburg",
        countryCode: "DE",
    },
    contact: {
        name: "Buchhaltung",
        phone: "+49 8221 123450",
        email: "buchhaltung@druckwerk-hollerbach.example",
    },
};

/** A German solar installer, the seller of the zero rate fixture. */
export const solarSeller: ISeller = {
    name: "Sonnendach Solartechnik GmbH",
    legalRegistrationId: { id: "HRB 67890" },
    vatId: "DE111111125",
    electronicAddress: { address: "rechnung@sonnendach-solar.example", schemeId: "EM" },
    address: {
        line1: "Am Sonnenhang 5",
        postCode: "87700",
        city: "Memmingen",
        countryCode: "DE",
    },
    contact: {
        name: "Jonas Sonnleitner",
        phone: "+49 8331 765430",
        email: "jonas.sonnleitner@sonnendach-solar.example",
    },
};

/** A German bakery, a domestic business buyer. */
export const bakeryBuyer: IBuyer = {
    name: "Bäckerei Sonnenkorn KG",
    identifier: { id: "K-10023" },
    electronicAddress: { address: "einkauf@sonnenkorn.example", schemeId: "EM" },
    address: {
        line1: "Mühlweg 3",
        postCode: "86150",
        city: "Augsburg",
        countryCode: "DE",
    },
    contact: { name: "Anna Korn" },
};

/** A German joinery whose name needs XML escaping. */
export const joineryBuyer: IBuyer = {
    name: "Schreinerei Holzwurm GmbH & Co. KG",
    identifier: { id: "K-10077" },
    electronicAddress: { address: "buero@holzwurm-schreinerei.example", schemeId: "EM" },
    address: {
        line1: "Werkstraße 9",
        line2: "Halle <B>",
        postCode: "89231",
        city: "Neu-Ulm",
        countryCode: "DE",
    },
};

/** A French print shop, the buyer of the intra-community supply. */
export const frenchBuyer: IBuyer = {
    name: "Imprimerie Lumière SARL",
    vatId: "FR32123456789",
    electronicAddress: { address: "factures@imprimerie-lumiere.example", schemeId: "EM" },
    address: {
        line1: "14 Rue des Tisserands",
        postCode: "69002",
        city: "Lyon",
        countryCode: "FR",
    },
};

/** A Swiss publisher, the buyer of the export. */
export const swissBuyer: IBuyer = {
    name: "Bergtal Verlag AG",
    electronicAddress: { address: "kreditoren@bergtal-verlag.example", schemeId: "EM" },
    address: {
        line1: "Seestrasse 41",
        postCode: "8002",
        city: "Zürich",
        countryCode: "CH",
    },
};

/** A private person who buys a photovoltaic system. */
export const privateBuyer: IBuyer = {
    name: "Hans Beispiel",
    address: {
        line1: "Birkenweg 12",
        postCode: "87719",
        city: "Mindelheim",
        countryCode: "DE",
    },
};

/** A German public authority, addressed by its Leitweg-ID. */
export const LEITWEG_ID = "04011000-12345-03";
export const publicBuyer: IBuyer = {
    name: "Landratsamt Musterkreis",
    electronicAddress: { address: LEITWEG_ID, schemeId: "0204" },
    address: {
        line1: "Verwaltungsplatz 1",
        postCode: "86152",
        city: "Augsburg",
        countryCode: "DE",
    },
    contact: { name: "Zentrale Beschaffung", email: "beschaffung@landratsamt-musterkreis.example" },
};

/** SEPA credit transfer to the print shop. */
export function printShopTransfer(remittanceInformation: string): IPaymentInstructions {
    return {
        meansCode: "58",
        remittanceInformation,
        creditTransfers: [{ iban: "DE89370400440532013000", accountName: "Druckwerk Hollerbach GmbH", bic: "COBADEFFXXX" }],
    };
}
