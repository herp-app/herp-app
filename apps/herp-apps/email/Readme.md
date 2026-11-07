# E-Mail app

Mailboxes, mails and conversations in herp. Workflows send **mail templates** — the shared block
model (herp-blocks) with a subject and a preheader — from a **mailbox** over its **send account**, and
the app **receives** what arrives in a mailbox's inbox and Sent folder over IMAP. Every mail is kept as
a `mail` record of its own, grouped into a **conversation** (`mailThread`) whose timeline shows its
mails; **Reply** answers a mail or a conversation from herp. Tags from the mail server (IMAP keywords)
come later.

## Send accounts and mailboxes

- **Send account** (`sendAccount`): an SMTP server with its login — usually one for everybody. It
  belongs to no tenant: the one account serves the mailboxes of every tenant. A deleted account sends
  nothing more.
  Security `starttls` | `tls` | `none` (`none` only for local test servers; a login without TLS is
  refused except on localhost).
- **Mailbox** (`mailbox`): an address and sender name, the send account it sends with, and the IMAP
  login it receives with (host, port, security, user, password). "Receive" switches the watcher on,
  "Save sent mails" puts the mails herp sends into the Sent folder (off for Gmail and Microsoft 365,
  which do that themselves). A mailbox without a send account only receives, one without an IMAP host
  only sends.
- **The passwords are secret fields.** The core keeps them encrypted in its secret store, never in the
  record, a yml or a workflow. A read shows only whether one is set. Only this app reads the value,
  when it logs in. The IMAP password is read once and kept until a login fails, then it is read again,
  so a changed password is picked up. The SMTP password is read for every mail.

## How a mail is sent

```
menu trigger → fetch (the record) → [ask user: mailPreview + edit texts] → [createPdf → addAsset] → sendMail
```

1. The workflow's **fetch** node loads the record, with the permissions of the user who triggered it.
2. **sendMail** (this app) renders the template with that data, stores the mail as a `mail` record
   (`mailStatus: sending`), submits it over the SMTP of the mailbox's send account and marks it `sent`
   — or `failed` with the server's reason, failing the node.
3. The message is built once; the copy in the mailbox's Sent folder is the same bytes that went out.
   A copy that does not land is a warning on the node's result, never a failed send.
4. Attachments are asset hids — a PDF the workflow created goes through **addAsset** first.

This app reads no business data and knows nothing about offers or customers: the record arrives as a
node input. What a mail is about goes into its **Linked records** (`mailLinks`): a list of links to
records of any entity — the app names none. An installation may narrow the entities in the field editor
(the app never ships that choice, so an update keeps it) and fills the list with a workflow (Find
references + the list nodes for incoming mail, an update node after sendMail) or by hand. A
conversation's action **Link records** (workflow `workflowConversationLinks`) shows the links of all its
mails, selected, and gives every mail exactly the list confirmed there; open received mails become
`assigned`.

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
The widget's `formFields` feeds other fields of the same form into its scopes while they are typed
(`{ "reply.subject": "subject", "reply.text": "text" }`), so the preview follows the form.

## Reply

**Reply** answers a mail from herp, with the workflow `workflowReplyMail` the app ships:

```
Reply (conversation) → its latest mail ─┐
Reply (mail) ───────────────────────────┴→ fetch the mail → Prepare reply → ask user → sendMail → link the reply
```

- **Where.** On a conversation, in its header before "Link records": it answers the conversation's
  latest mail that came in or went out (a mail still sending, or failed, is skipped). On a mail: in the
  mail's display, as a row action of the Mails table and on every mail of a timeline — the
  conversation's, and the timelines of the records a mail links.
- **Recipients** (node **Prepare reply**). A received mail is answered to its Reply-To addresses, or
  to its sender when it has none; everyone else in its To and Cc goes into Cc. A sent mail is answered
  to its To again, its Cc stays Cc. Our own addresses (the active mailboxes of the tenant) are left
  out, every address once. The form shows them and they can be changed.
- **Mailbox.** The reply goes out from the mailbox the answered mail was received in or sent from,
  under its sender name. Prepare reply fails before the form opens when the mail has no mailbox, or
  that mailbox is inactive, has no address or no send account, or belongs to another tenant.
- **Subject** "Re: " and the answered subject without the "Re:", "AW:", "Fwd:" … it already carries.
- **The form** has To, Cc, Subject, Text and the preview of the mail as it will go out, which follows
  Subject and Text once typing pauses (with a template that marks editable slots, texts edited in the
  preview stay; the built-in reply has none). "Send" sends the reply into the conversation and links
  it to the records the answered mail links; "Cancel" sends nothing.
- **Linking** is an update of the sent reply, as the user who replied: it needs update on mails. A
  mail that links nothing writes nothing, so replying itself needs no more than sending.
- **Stored own text.** The sent reply keeps only what was written: its text without the quoted mail,
  like a received one — the conversation holds the mail it answers.

**Built-in templates.** The app brings two templates, so this works on a fresh installation:

- `reply` — the text (`{{context(reply:/text;)}}`, line breaks kept), then "On <date>, <sender>
  wrote:" and the answered mail's own text as a grey quote; subject `{{context(reply:/subject;)}}`.
  Needs the scopes `reply` (`subject`, `text`) and `parent` (the answered mail).
- `message` — a subject and a text and nothing else, for a workflow that sends a plain message:
  scope `message` with `subject` and `text`.

A built-in is the last resort of a lookup by key: an active template of the same key in the tenant, or
in the default tenant, wins. To word the reply in your own way, create a template with the key `reply`
(the built-in shows how it reads the scopes); a template pinned by hid never falls back.

## How mail comes in

- The app watches every active mailbox with "Receive" on, in every tenant: one lasting IMAP
  connection on the inbox hears new mail (IDLE) and reads it at once; the Sent folder is read every few
  minutes over a short connection. A dropped connection comes back after a growing pause.
- Mailbox changes reach the app as content events — a mailbox switched on, edited or removed takes
  effect without a restart; nothing is polled. The task **Fetch new mail** reads all mailboxes again and
  shows each one's state.
- A folder seen for the first time (or renumbered by the server) is read back `initialDays` days, not
  to its beginning. Where reading stopped is the mailbox's **sync state** (shown on the mailbox page,
  with the last error); a failure also goes into herp's system log, once per cause.
- **Only what the mail says.** A received mail keeps its own text — the answer and its signature —
  without the history it quotes below (`>` lines, "Am … schrieb …:", "On … wrote:", Outlook's "Von: …
  Gesendet: …" block; recognised by `email-reply-parser`). The conversation holds those mails anyway,
  and herp stores less, also for what a workflow or an AI prompt reads on. The html part is not kept;
  the whole message stays on the mail server. A reply written between quotes stays as it is; pictures
  a mail program wrote into the text as data URIs (a signature logo) are left out too.
- **Html mails get a text too.** A mail that came as html alone has its text read from the html
  (paragraphs kept, lines unwrapped, pictures left out) — also one with an attachment or an inline
  picture, where the mail parser writes none. Mails stored before 0.3.0 without a text: run the task
  **Read missing mail texts** once; it reads them again from their server and writes their own text.
- **Stored once.** A place on the server (mailbox, folder, UIDVALIDITY, UID) is unique on `mail`, so a
  sync that runs twice — a restart, or the second container of an app update — stores nothing twice.
  Within a mailbox the Message-ID is the mail: a mail herp sent and finds in the Sent folder only gets
  its place. The same mail in two of our mailboxes is a record in each, in one conversation.
- **Conversations.** A received mail's parent is the mail of In-Reply-To, else of References from the
  newest; its conversation is the parent's, else a new one. A reply that arrived before its parent is
  linked when the parent comes in, and its conversation is folded into the parent's.
- **Reply-To.** A mail received from 0.3.0 on keeps the addresses of its Reply-To header ("Reply to",
  `mailReplyTo`, lower-cased) — a shop that sends in a customer's name, a mailing list. Reply answers
  them instead of the sender. Mails received before the update have none, and Reply answers their
  sender.
- Received mail is `open` for assignment; which customer or order it is about is a workflow's business.
- **Conversations** lists the conversations newest first, each as a card like a mail program's (who
  wrote last and when, the subject with the number of mails, the first words of the last mail, whether
  it came in or went out, the mailboxes it is in), and opens the picked one beside the list with its
  timeline (a list + detail view, herp 0.10). "Table View" in the list's header switches to the table
  of all conversations and back, as a kanban board switches to its table.

## The conversation summary

The card reads fields the app keeps on the conversation (`mailThread`), worked out from its mails:
`threadLastFrom` and `threadLastFromName` (the sender of the latest mail), `threadLastDirection`,
`threadSnippet` (the latest mail's own text on one line, at most 200 characters), `threadMailCount`,
`threadMailboxes` and `threadMailboxNames`. Only mails that went out or came in count — one still
sending or failed does not — and the same mail in two of our mailboxes (one Message-ID) counts once;
the latest is the one with the newest date. Subject, first and last date stay as ingest and sending
write them.

- **Shown as plain text.** Sender and text come from whoever wrote the mail, so the card shows them as
  fields, never as markdown — no picture loads from a sender's server, no link or herp button appears.
  A mail's timeline entry shows its sender the same way: the name in bold, the address after it in
  small text, the address alone when the mail names no sender.
- **The mailboxes show by name, as text.** The summary writes `threadMailboxNames` — each mailbox's
  name, else its address, in the order of `threadMailboxes`; a mailbox that is gone is left out — and
  the card shows those. Not the references (`threadMailboxes`, kept to filter by), neither on the card
  nor on the conversation: a reference would load the mailbox record with its IMAP login into the
  viewer's browser, and a viewer who may not read mailboxes would see a hid. Of a mailbox record only its name, else
  its address, is kept and written (the app reads the record itself, as it does for IMAP), each mailbox
  once per burst of mail events (anew after 10 seconds at the latest) or run of the task; a renamed
  mailbox shows its new name with the conversation's next mail, or after "Recompute conversations".
- **Mail permissions do not reach the summary.** It is worked out with the app's rights over every mail
  of the conversation, from every mailbox, so a conversation carries the latest mail's sender and first
  words. A role that may read only some mails (a read filter on `mailMailbox`, a private mailbox in
  copy) must be restricted on `mailThread` the same way, or denied `threadSnippet`, `threadLastFrom`,
  `threadLastFromName`, `threadMailboxes` and `threadMailboxNames`; the timeline keeps to the mail
  permissions.
- The app follows the mail records through herp's content events and recomputes a conversation shortly
  after its mails change, a removed mail included — no workflow needed; events missed during a restart
  are caught up.
- The summary is bookkeeping, not an edit: it is saved without a version (permission "Update without a
  version"), or every mail would add one to the conversation's history.
- **After updating to 0.3.0, run the task "Recompute conversations" once:** it fills the summary of every
  conversation in every tenant (existing ones have none) and repairs anything else that drifted.

## Attachments

Received attachments **stay on the mail server** — logos and signatures would otherwise flood the
assets. A mail keeps their file names (`mailAttachmentNames`); the `mailAttachmentList` widget shows
them as chips and loads one from the server when clicked into herp's file viewer, the modal assets open
in: pictures, PDF, video, audio and text are shown (text as plain text — an html attachment shows its
source and never runs), anything else is downloaded. The node **Mail attachments** loads a
mail's attachments and hands them on as files (inline pictures left out unless asked for, optionally
only names matching patterns such as `*.pdf, druckdaten*` — `*` any text, `?` one character) — a
workflow keeps what matters with **Add asset**, in a field and under an asset type of its choosing:

```
mail created (content event) → [AI prompt: is this a print data delivery?] → Mail attachments → Add asset (field XY)
```

A mail whose folder the server renumbered is found again by its Message-ID (when that is unique in
the folder); one that is gone from the server has no attachments to load. A mailbox gives attachment
reads at most two IMAP sessions at once — servers allow few logins per user.

## The mail as sent

A conversation and **Mails → Show** show a mail as its sender wrote it — its html, with the logo of
the signature — through the `mailHtmlBody` widget. The html is **not stored in herp**: the app reads
it from the mail server when the mail is shown (`GET /api/mails/:mail/body`, inline pictures written
in as data URIs, at most 2 MB each and 8 MB per mail) and keeps it in memory for a while (64 MB at
most); the browser keeps it for the session. So timelines and the full-text index carry only the
text, and mails received before have their html too. A mail without a copy on a server (sent by
herp, not yet found in the Sent folder) shows the html herp sent. While the html loads — and for a
text mail, or one the server no longer has — the text shows.

- **Sandboxed.** The html is shown in a frame without scripts, forms or navigation of herp; links
  open a new tab. What runs, loads by itself or navigates is also stripped before (scripts, frames,
  `<meta>`, `<base>`, `<link>`, event handlers, `ping`, links other than web, mail and phone).
- **No tracking.** Pictures from the internet are blocked (a CSP in the frame) until **Load images**
  — per mail, not remembered.
- **The quoted history is folded** behind **…**: Thunderbird, Gmail, Outlook, Outlook on the web and
  Apple Mail mark where it begins. A quote with an answer after it, a forward and a mail that is
  nothing but a quote stay open.
- The timelines of linked records (a customer, an order) keep the compact text ("Mail in a
  timeline"); only the conversation uses "Mail in its conversation".
- As for attachments, the app reads the mail with its own rights: a logged-in user who knows a mail's
  hid gets its html (see the plan's open point before a deploy).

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

## Operating it

- The menus dock in the core's Setup persona, which only administrators see. Mails and conversations
  are everyday content: an installation that wants other users to browse them adds menu entries for
  the Mails and Conversations views to its own menu, or adds Mail as a timeline source on its domain
  records. A single mail opens for everyone who may read it.
- Every mail keeps its `updatedBy` as the app after its status write: the core treats an `updatedBy`
  equal to the stored one as an echo. `createdBy` names the user whose job sent it.
- The app's permissions are in `manifest.yml`. Since 0.3.0 it also asks for "Update without a version"
  (`Special__content__skipVersion`, update) for the conversation summary; without it the summary is not
  written, which the system log says once.
- Configuration (`configuration/config.json`, under `app`):
  - `caFile`: a PEM file of the CA the mail servers' certificates come from (a company server behind
    its own CA). Certificate checks are never turned off.
  - `receive.enabled` (default on), `receive.initialDays` (default 30; 0 starts with the next mail),
    `receive.sentIntervalMinutes` (default 5).
- Before a deploy, check that the app's routes are not reachable by other processes, and that the
  attachment routes check the user's right to the mail (see the plan).

## Develop

```sh
pnpm install --filter herp-app-email     # never a full install in a worktree
pnpm --filter herp-app-email dev         # the app
pnpm --filter herp-app-email dev:widgets # the widget bundle
```

Local mail servers: Mailpit catches what is sent (SMTP only, no IMAP), Dovecot is the mailbox (IMAP
with IDLE and CONDSTORE). Dovecot refuses a login without TLS from outside its container, which a
local test needs — one setting allows it:

```sh
docker run -d --name mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit
echo 'auth_allow_cleartext = yes' > /tmp/dovecot-cleartext.conf
docker run -d --name dovecot -p 127.0.0.1:31143:31143 -e USER_PASSWORD=test \
  -v /tmp/dovecot-cleartext.conf:/etc/dovecot/conf.d/zz-cleartext.conf:ro dovecot/dovecot:2.4.5-dev
```

The core needs a secret keyring to save the passwords: set `secrets.keyPath` in its server config
(for example `secrets/keyring.json`), else saving a password fails.

Send account: host `localhost`, port `1025`, security `none`, no user. Mailbox IMAP: host `localhost`,
port `31143`, security `none`, any user name with the password `test`. Mail comes into the inbox by
IMAP APPEND (a mail client such as Thunderbird, or a script); the mails herp sends land in Mailpit and,
as copies, in the Dovecot Sent folder.

## Endpoints

| Route | What it does |
|---|---|
| `POST /api/preview` | Subject and html of a mail, images inline and slots marked, for the preview widget |
| `GET /api/mails/:mail/attachments` | A mail's attachments as listed on the mail server |
| `GET /api/mails/:mail/attachments/:index` | One attachment as a download |
| `GET /api/mails/:mail/body` | A mail's html from the mail server, inline pictures written in, for the `mailHtmlBody` widget |
| `POST /nodes/sendMail` | The workflow node "Send e-mail" (called by the engine) |
| `POST /nodes/mailAttachments` | The workflow node "Mail attachments" |
| `POST /nodes/prepareReply` | The workflow node "Prepare reply" |
| `/tasks/fetch-mail` | The task "Fetch new mail" |
| `/tasks/recompute-threads` | The task "Recompute conversations" |
| `/tasks/read-missing-texts` | The task "Read missing mail texts" |

The preview takes `{ templateKey | template, tenant?, data?, scopes?, overrides?, currentUser? }`. The
record travels in the body: the workflow loaded it with the job's permissions. The attachment routes
take `?tenant=` for a mail outside the default tenant, and answer only a request the core's
authenticated proxy (`/apps/<app>/api`) sends — it names the user in `x-herp-caller`.
