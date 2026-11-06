# E-Mail app

Mailboxes, mails and conversations in herp. Workflows send **mail templates** — the shared block
model (herp-blocks) with a subject and a preheader — from a **mailbox**, and every mail is kept as a
`mail` record of its own, grouped into a **conversation** (`mailThread`) whose timeline shows its mails.
Receiving (the IMAP watcher) comes later.

## How a mail is sent

```
menu trigger → fetch (the record) → [ask user: mailPreview + edit texts] → [createPdf → addAsset] → sendMail
```

1. The workflow's **fetch** node loads the record, with the permissions of the user who triggered it.
2. **sendMail** (this app) renders the template with that data, stores the mail as a `mail` record
   (`mailStatus: sending`), submits it over the mailbox's SMTP and marks it `sent` — or `failed` with
   the server's reason, failing the node.
3. Attachments are asset hids — a PDF the workflow created goes through **addAsset** first.

This app reads no business data and knows nothing about offers or customers: the record arrives as a
node input. A domain link on a mail (the inquiry it belongs to) is instance configuration — a field on
`mail` and an update node after sendMail.

**Sent once per node run, never lost.** The Message-ID comes from the node run's idempotency key, and
the mail is stored before it goes out. A node that runs again after a runner reclaim finds its mail:
already `sent` → nothing is sent (with other recipients the node fails instead — a While loop can
bring another mail under a used key); a run still in flight in this process is awaited; still
`sending` (a crash, or a lost status update, after the server took it) → it goes out again under the
same Message-ID, which some receivers merge and others show twice.

**Tenant.** The core hands the app the job's tenant, and the SDK runs the node in it: the mailbox, the
template and the stored mail are that tenant's. A template falls back to the default tenant's (one
shared template; its images, uploaded there, are read there too), a mailbox never does — it would
send as another tenant's sender.

**Replies.** `parent` names the mail being answered: In-Reply-To and References come from it, the reply
joins its conversation, and the template reads it as scope `parent`
(`"subject": "Re: {{context(parent:/mailSubject;)}}"`). The preview widget gets it the same way through
its `scopes` (`parent: '{{context(nodes:/<fetchParent>/content;)}}'`), and `currentUser` like sendMail.

## The template document

```json
{
  "subject": [{ "text": "Ihr Angebot " }, { "text": "{{context(record:/inquiryNumber;)}}" }],
  "preheader": "Gültig bis {{context(record:/offerValidUntil;)}}",
  "width": 600,
  "styles": { "cta": { "background": "#0a5", "color": "#fff", "align": "center" } },
  "blocks": [
    { "type": "text", "slot": "intro", "value": "Guten Tag {{context(record:/customer/name;)}}," },
    { "type": "button", "style": "cta", "label": "Angebot ansehen", "href": "https://…" }
  ]
}
```

- Blocks for mail: text, address, table, totals, image, spacer, columns and button
  (`blockTypes` in herp-blocks lists them with their targets).
- The html is Outlook-safe: layout tables and inline styles, sizes in px (mm and pt converted), the
  font on every text cell.
- Images travel as CID attachments (png, jpeg, gif; other pictures such as herp's WebP previews are
  converted to PNG); the preview inlines them.
- `slot` texts are editable in the preview; the edits reach sendMail as `overrides`.

## Mailboxes

`mailbox` records: name, key, sender address and name, SMTP host, port, security
(`starttls` | `tls` | `none` — `none` only for local test servers; a login without TLS is refused
except on localhost), user and password.

- **The password is a plain text field until herp has a secret field.** Every user can read it.
  This app is therefore only tested locally and is not deployed before the secret field exists.
- **No workflow may trigger on or fetch `mailbox` records** — the password would land in a job context.

## Operating it

- The menus dock in the core's Setup persona, which only administrators see. Mails and conversations
  are everyday content: an installation that wants other users to browse them adds menu entries for
  the Mails and Conversations views to its own menu, or adds Mail as a timeline source on its domain
  records. A single mail opens for everyone who may read it.
- Every mail keeps its `updatedBy` as the app after its status write: the core treats an `updatedBy`
  equal to the stored one as an echo. `createdBy` names the user whose job sent it.

- `smtpCaFile` in the app's configuration: a PEM file of the CA the mail server's certificate comes
  from (a company server behind its own CA). Certificate checks are never turned off.
- Before a deploy, check that the app's node route is not reachable by other processes (see the plan).

## Develop

```sh
pnpm install --filter herp-app-email     # never a full install in a worktree
pnpm --filter herp-app-email dev         # the app
pnpm --filter herp-app-email dev:widgets # the widget bundle
```

A local SMTP sink that shows what was sent and delivers nothing:

```sh
docker run --rm -p 1025:1025 -p 8025:8025 axllent/mailpit
```

Mailbox: host `localhost`, port `1025`, security `none`, no user; the mails appear at
http://localhost:8025.

## Endpoints

| Route | What it does |
|---|---|
| `POST /api/preview` | Subject and html of a mail, images inline and slots marked, for the preview widget |
| `POST /nodes/sendMail` | The workflow node (called by the engine) |

The preview takes `{ templateKey | template, tenant?, data?, scopes?, overrides?, currentUser? }`. The
record travels in the body: the workflow loaded it with the job's permissions.
