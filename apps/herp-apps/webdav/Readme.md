# WebDAV Access

**Your herp records as a network drive.** Open Finder or Explorer, go to an order and drop the print
files into its folder. They land on the record in herp, as files of the right field. No upload dialog,
no download folder, no copy that is out of date tomorrow.

```
herp (WebDAV)/
  Customers/
    ACME Ltd/
      Orders/
        A-1002/
          Customer files/      ← drag files in, they are on the order
      Invoices/
        R-2026-0815/
          ZUGFeRD/             ← the invoice PDF, ready to forward
```

## What it can do

- **Records become folders, files stay in herp.** Every folder is a record or a list of records, every
  file is an asset of a field. What you drop into a folder is on the record right away, and what a
  colleague attaches in herp shows up in the folder.
- **Everyone sees their own.** Each user signs in with their own herp key. The drive shows only what
  that user may read, and a write needs the same rights as in herp. The app has no rights of its own.
- **Folders that fit your work.** "My customers" for each salesperson, "To do" and "In production" for
  inquiries, a folder per customer article family, the orders below each customer. Filters on the
  signed-in user and on the record above make this possible without new fields.
- **Built in the settings, not in code.** The admin builds the folder tree on the app's page in herp,
  with pickers for entities, fields and asset types. A JSON view takes a whole tree to paste, and
  copy and paste moves parts of it. Saved changes apply at once.
- **Saving over a file keeps its history.** A changed file becomes a new version of the asset. The old
  version stays in herp.
- **Clear messages when something fails.** File managers hide why a save failed. The app tells the
  user in the herp bell ("This folder holds one file, replace it") and the admin in the system log.
- **Tenants, embedded items, dynamic attributes.** One folder per tenant, a folder per position of an
  order, and the files of attributes that come from a product type all work.

## Use cases

**Print production.** Each order position has a folder with its print files. Prepress drops the
final files in from the design tool, and production opens them from the same place. Nobody mails
files around, and the job ticket in herp always shows the current file.

**Sales.** Every salesperson connects "My customers": their customers with orders, customer files and
invoices, the e-invoice PDF and XRechnung XML included. Forwarding an invoice is one drag into the
mail program.

**Product data.** Preview images and specification files per article variant, grouped by the
customer's article number families. Marketing takes images straight from the drive, and product
management updates a file by saving over it.

**Inquiries.** Open inquiries with their documents and the image of each position, sorted into "Mine",
"To do" and "In production". The team works with the current files right from the file manager.

## Works with

macOS Finder, Windows Explorer (network drive), Linux (davfs2, GNOME, KDE) and every other WebDAV
client.

The documentation is on the app's page in herp, tab **Documentation** ([docs/](docs/index.md)).
