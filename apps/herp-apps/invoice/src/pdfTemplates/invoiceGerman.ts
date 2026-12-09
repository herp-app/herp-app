/**
 * @file The German texts of the invoice template (invoice.json): every text the template prints,
 * mapped to its German text. translateDocument.ts swaps them in to derive the German template, so
 * both share one layout. A key is a piece between bindings, exactly as invoice.json has it, spaces
 * included. The spec of the default templates fails when the template prints a text without an
 * entry here, or when an entry is no longer printed.
 *
 * Terms follow the German names of EN 16931 and § 14 UStG (USt-IdNr., Leistungszeitraum). The
 * country names are German, in capitals, as usual on a letter sent from Germany.
 */

export const INVOICE_GERMAN: Readonly<Record<string, string>> = {
    // Running footer
    "No. ": "Nr. ",
    "Page ": "Seite ",

    // Country of a buyer abroad, in the address window
    "AUSTRIA": "ÖSTERREICH",
    "BELGIUM": "BELGIEN",
    "BULGARIA": "BULGARIEN",
    "SWITZERLAND": "SCHWEIZ",
    "CYPRUS": "ZYPERN",
    "CZECHIA": "TSCHECHIEN",
    "DENMARK": "DÄNEMARK",
    "ESTONIA": "ESTLAND",
    "SPAIN": "SPANIEN",
    "FINLAND": "FINNLAND",
    "FRANCE": "FRANKREICH",
    "UNITED KINGDOM": "VEREINIGTES KÖNIGREICH",
    "GREECE": "GRIECHENLAND",
    "CROATIA": "KROATIEN",
    "HUNGARY": "UNGARN",
    "IRELAND": "IRLAND",
    "ICELAND": "ISLAND",
    "ITALY": "ITALIEN",
    "LIECHTENSTEIN": "LIECHTENSTEIN",
    "LITHUANIA": "LITAUEN",
    "LUXEMBOURG": "LUXEMBURG",
    "LATVIA": "LETTLAND",
    "MALTA": "MALTA",
    "NETHERLANDS": "NIEDERLANDE",
    "NORWAY": "NORWEGEN",
    "POLAND": "POLEN",
    "PORTUGAL": "PORTUGAL",
    "ROMANIA": "RUMÄNIEN",
    "SWEDEN": "SCHWEDEN",
    "SLOVENIA": "SLOWENIEN",
    "SLOVAKIA": "SLOWAKEI",
    "UNITED STATES": "VEREINIGTE STAATEN",

    // Dates and references next to the address window
    "Date: ": "Datum: ",
    "Delivery date: ": "Lieferdatum: ",
    "Service period: ": "Leistungszeitraum: ",
    "Customer no.: ": "Kundennr.: ",
    "Your order no.: ": "Ihre Bestellnr.: ",
    "Delivery notes: ": "Lieferscheine: ",
    "Buyer reference: ": "Käuferreferenz: ",
    "Your VAT ID: ": "Ihre USt-IdNr.: ",
    "Preceding invoice: ": "Bezug auf Rechnung: ",
    "Preceding invoice date: ": "Rechnung vom: ",
    "Delivery address: ": "Lieferanschrift: ",

    // Title by type
    "Invoice": "Rechnung",
    "Credit note": "Gutschrift",
    "Corrected invoice": "Rechnungskorrektur",
    "Prepayment invoice": "Anzahlungsrechnung",
    "Partial invoice": "Teilrechnung",

    // Positions
    "Pos.": "Pos.",
    "Article": "Artikel",
    "Art. no. ": "Art.-Nr. ",
    "Your item no. ": "Ihre Art.-Nr. ",
    "Delivery note ": "Lieferschein ",
    "Delivered on ": "Geliefert am ",
    "Quantity": "Menge",
    "Unit": "Einheit",
    "pc": "Stk.",
    "mm²": "mm²",
    "cm²": "cm²",
    "m²": "m²",
    "m³": "m³",
    "Unit price": "Einzelpreis",
    "per ": "je ",
    "per 1": "je 1",
    "incl. VAT": "inkl. USt.",
    "excl. VAT": "zzgl. USt.",
    "Discount": "Rabatt",
    "VAT": "USt.",
    "Net amount": "Netto",

    // Charges and totals
    "Total of positions": "Summe der Positionen",
    "plus": "zzgl.",
    "less": "abzgl.",
    "Net total": "Nettobetrag",
    "VAT ": "USt. ",
    " on ": " auf ",
    "Total": "Gesamtbetrag",
    "Paid in advance": "Bereits gezahlt",
    "Rounding": "Rundung",
    "Amount due": "Zahlbetrag",

    // Payment
    "cash discount if paid within ": "Skonto bei Zahlung innerhalb von ",
    " days": " Tagen",
    "Due date: ": "Fällig am: ",
    "Paid by SEPA direct debit, mandate reference: ": "Zahlung per SEPA-Lastschrift, Mandatsreferenz: ",
    "Bank details": "Bankverbindung",
    "IBAN: ": "IBAN: ",
    "BIC: ": "BIC: ",
    "Account holder: ": "Kontoinhaber: ",
    "Pay with your banking app": "Mit der Banking-App bezahlen",

    // Seller footer
    "Contact: ": "Ansprechpartner: ",
    "Phone: ": "Telefon: ",
    "Email: ": "E-Mail: ",
    "VAT ID: ": "USt-IdNr.: ",
    "Tax no.: ": "Steuernr.: ",
    "Register: ": "Registereintrag: ",
};
