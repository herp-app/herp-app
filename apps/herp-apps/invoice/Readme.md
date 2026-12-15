# Invoices

Invoices and credit notes with their positions, the e-invoice and the invoice PDF.

## What it brings

- **Invoices**: an invoice record holds who it is for and what it bills (number, type, date, customer,
  billing address, payment condition) and its course (status, PDF, e-invoice, sent, paid). What
  the invoice states lies in one document of it, `document`: dates, seller, buyer, references, payment
  terms, the lines with article, quantity, price, discounts and VAT, the charges and allowances, the
  VAT breakdown and the totals. An imported invoice keeps the numbers and amounts of the system it
  came from, and a sent invoice keeps its document as it was sent.
- **Seller**: the company that issues the invoices is the tenant itself. The app adds the seller
  data to the tenant (address, VAT id, tax number, register, contact and bank), under Invoices >
  Seller. Tenants are changed by administrators.
- **E-invoice** (node `eInvoice`): the invoice as UN/CEFACT CII XML, profile EN 16931 (ZUGFeRD /
  Factur-X), or XRechnung when the buyer reference is a Leitweg-ID. The node checks the EN 16931
  rules first; an invoice with errors is blocked instead of sent.
- **Payment QR code** (node `paymentQr`): the GiroCode for a SEPA credit transfer, printed next to
  the bank details. Credit notes, direct debits and invoices with nothing to pay get none.
- **Invoice template**: the task "Create default PDF template" creates the template `invoice` in the
  PDF Documents app, "Create German PDF template" creates it with German texts, dates and numbers.
  Both use the key `invoice`, so run the one for your language. Neither changes a template that is
  there: a taken key gets the new version inactive next to it (`invoiceV010`, `invoiceDeV010`).
- **Documents and delivery**: "Create invoice documents" freezes the seller data of the tenant into
  the invoice, checks it, shows it in a preview where the intro and the closing text are typed, renders the PDF/A-3 invoice with the e-invoice
  inside and files PDF and XML on the invoice. "Send invoice" shows the mail with its recipient and
  text, which can be changed, and sends it to the buyer.

## Invoices made in herp

This version brings the invoices of another system (the integrator imports them from AvERP) and
issues and sends them. Making an invoice in herp from orders comes with a later version; until then
the form shows every field of an invoice.

## What it needs

Masterdata (customers, articles), Ordermanagement, PDF Documents and E-Mail. The email app needs a
mailbox with the key `invoices` and a mail template `invoice`.

## Every VAT category

The VAT category of a position says why its rate applies: S standard, Z zero rated (for example
photovoltaic systems), E exempt, AE reverse charge, K intra-community supply, G export, O not subject
to VAT. Each category brings the data and notes the e-invoice needs (for K the VAT ids of both
sides, the delivery date and the country of delivery).
