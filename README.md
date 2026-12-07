# Noolagam (நூலகம்) — a library manager for small schools and NGOs

Noolagam is an offline-first, installable library management app built for
small schools and NGOs running on low-end Android phones/tablets or a basic
laptop — not a computer lab, not a paid ILS, not a data-collection product.
It works fully offline, speaks Tamil and English throughout (including
Tamil-aware search, sort and transliteration help), and has no ads, no
tracking, and no sale or sharing of any library data with anyone. The one
optional network feature — syncing between devices — talks only to a server
you choose to run yourself.

The whole product name lives in one place: `app/src/config.ts`'s
`APP_NAME`. Change it there to rebrand the whole app.

This README is the project-level reference: what's here, how to run it, how
it was evaluated, and — just as importantly — what has **not** been
verified and still needs a human and a real device before you trust it in a
real library. For day-to-day staff/volunteer use, the app's own in-app
**Help** page (English and Tamil) is the short, task-based guide; this
document is the fuller picture for whoever sets it up or maintains it.

## Contents

- [Quick start](#quick-start)
- [10-minute setup for a non-technical volunteer](#10-minute-setup-for-a-non-technical-volunteer)
- [What's included](#whats-included)
- [Privacy design](#privacy-design)
- [External data sources — what's used and how](#external-data-sources--whats-used-and-how)
- [Backup and restore](#backup-and-restore)
- [Optional sync server](#optional-sync-server)
- [Testing and evaluation](#testing-and-evaluation)
- [Known limitations](#known-limitations)
- [Project layout](#project-layout)

## Quick start

Requires Node.js 22 or later (the sync server specifically needs Node 22.5+
for `node:sqlite`).

```bash
cd app
npm install
npm run dev        # starts the app at http://localhost:5173
```

Open it in a browser, and the first-run **setup wizard** will offer to load
demo data (~400 books in Tamil and English, 150 members across 8 classes, a
month of realistic lending history with overdue examples, and one completed
stocktake) so there's something to look at and test with immediately,
instead of an empty shell.

Other useful commands, run from `app/`:

```bash
npm run build       # type-check + production build (dist/)
npm run test        # fast unit test suite (~110 tests, a few seconds)
npm run typecheck   # tsc -b only
npm run test:eval   # slower end-to-end evaluation harness — see "Testing and evaluation"
```

Building (`npm run build`) produces a static site in `app/dist/` with a web
app manifest and a service worker (via `vite-plugin-pwa`) — serve that
folder over HTTPS (or `localhost`) from any static host, and it becomes an
installable, offline-capable app. Nothing server-side is required to run
Noolagam day to day; the sync server (below) is opt-in.

## 10-minute setup for a non-technical volunteer

This is the short version; the in-app **Help** page has the same steps with
screenshots-style walkthroughs in whichever language the device is set to.

1. Open the installed app (or the link a staff member gives you) on the
   phone, tablet, or laptop that will run the library desk.
2. The setup wizard asks for the library's name and contact email, and lets
   you pick English, Tamil, or both. Answer and continue.
3. Create the first staff PIN (4+ digits) when asked — write down the
   recovery code shown once; it is the only way back in if the PIN is
   forgotten.
4. Choose to load demo data (to try everything immediately) or start empty
   (for a real library going live right away).
5. From the home screen: **Catalogue → Add Book** to add a title, **Members
   → Add Member** to add a borrower, and **Lending** to check a book out or
   in using the barcode scanner (camera, USB, or Bluetooth) or by typing the
   barcode.
6. That's it — fines are off by default, there's no printer or scanner
   required to get started, and everything already works offline.

Everything past this point (bulk import, labels, reports, the sync server,
backups) is optional and can be set up later, by anyone, whenever it's
actually needed.

## What's included

- **Catalogue**: one bibliographic record (title/author/subject/etc.) per
  work, with one or more physical copies ("items") each carrying their own
  barcode, accession number, and condition — so "three copies of the same
  book" isn't three duplicate catalogue entries.
- **Barcode scanning**: camera (via `@zxing`), USB/Bluetooth HID scanners
  (they just type into focused fields), and manual entry — all three work
  the same everywhere a barcode is expected.
- **ISBN metadata lookup**: Open Library first, Google Books as a fallback,
  both rate-limited and cached forever per ISBN so the same book is never
  looked up twice.
- **Tamil transliteration help** when cataloguing or adding members, using
  `@indic-transliteration/sanscript`.
- **Bulk import**: CSV, Excel, MARC21, and MARCXML, with fuzzy dedup against
  the existing catalogue before anything is written.
- **Label and card printing**: spine labels and barcode cards, generated
  in-browser (via `jsbarcode`/`qrcode`), no special printer required.
- **Members**: privacy-minimizing by design (see below), with class
  promotion/graduation and a PII-scrub workflow for the DPDP "right to
  erasure."
- **Lending**: a full rules engine (per member-type × item-type loan
  periods, renewal limits, loan limits), reservations, class sets (a
  teacher checking out a bundle for a whole class), lost/damaged handling,
  and fines that are off by default and opt-in per library.
- **Reminders**: WhatsApp (`wa.me`), SMS, and email, all as device-native
  deep links the staff member sends themselves — Noolagam never sends a
  message on anyone's behalf or talks to any messaging provider's API.
- **Stocktake**: scan-based, flags missing/misplaced items against the
  catalogue.
- **Reports and dashboards**: aggregate counts only (books out, overdue
  counts, popular subjects) — no per-member reading-history report exists
  anywhere in the app.
- **Public OPAC and kiosk mode**: a read-only catalogue search for
  students/visitors that exposes title/availability and nothing about who
  has borrowed what.
- **Backup/restore**: one-file export of the whole library, with optional
  passphrase encryption (AES-GCM via the Web Crypto API).
- **Soft delete everywhere**: catalogue records, items, and members are
  never hard-deleted by normal use — there's a Trash page with restore,
  except for the deliberate PII-scrub step for long-graduated members.
- **Staff accounts**: PIN-based, with roles (librarian/volunteer/teacher/
  read-only) and a one-time recovery code per account; every change is
  audit-logged.

## Privacy design

Noolagam is built around collecting the least data that still makes a
library function, and keeping what it does collect under the library's own
control:

- **No ads, no analytics, no tracking, no third-party scripts** anywhere in
  the app. The only outbound network calls the app ever makes on its own
  are the ISBN metadata lookups (below) and, if configured, syncing with a
  server the library runs itself.
- **Loan-history retention**: once a loan is returned, the link between
  that loan and the specific member who borrowed it is automatically
  dropped after a configurable number of days (`retentionDays`, default 30)
  — see `unlinkBorrower`/`borrowerUnlinkAt` in `app/src/domain/lending.ts`.
  Aggregate stats (how many books went out, which subjects are popular)
  don't need that link to keep working.
- **DPDP-aligned erasure**: `scrubExpiredArchivedMembers` removes a
  graduated member's name, Tamil name, and guardian contact details once
  they've been archived past a configurable window, replacing the name with
  an anonymous label while keeping barcode/class/type so aggregate reports
  ("how many graduated students borrowed books last year") still work.
- **Soft delete with an undo window** everywhere except the deliberate
  PII-scrub step above, which is permanent by design.
- **Role-based staff access with PIN auth**, a one-time recovery code per
  account, and a full audit log of who did what.
- **Public OPAC/kiosk mode never exposes borrower data** — it only ever
  returns title/author/availability from `server/src/opac.ts`'s
  `searchOpac`, which is covered by a dedicated unit test asserting it never
  returns member fields.

## External data sources — what's used and how

The only third-party services Noolagam ever talks to, and only when you
look up a book by ISBN:

1. **Open Library** (`openlibrary.org/api/books`) — tried first, rate
   limited client-side to the limits Open Library publishes for an
   identified client (3 req/s with a `User-Agent`, 1 req/s anonymous), with
   a cover-image credit shown wherever a cover is displayed.
2. **Google Books** (`googleapis.com/books/v1/volumes`) — tried only if
   Open Library has no match, respecting the ~1000 requests/day free quota
   unless a library-supplied API key is configured in Settings.
3. Every lookup result (found or not) is **cached forever** per ISBN in
   IndexedDB, so the same ISBN is never looked up twice, by anyone, ever.

Reminders are sent as `wa.me`/`sms:`/`mailto:` deep links that open the
staff member's own WhatsApp/SMS/email app with the message pre-filled —
Noolagam never contacts a messaging provider's API directly, and no message
content ever leaves the device except through the channel the staff member
explicitly chose to open.

## Backup and restore

**Settings → Backup** exports the entire library (catalogue, members, loan
history, settings) as one JSON file. Optionally set a passphrase, and the
export is encrypted with AES-256-GCM (key derived via PBKDF2) using the
browser's built-in Web Crypto API — no third-party crypto library.

To restore: open the Backup page on the target device and choose the
exported file (and passphrase, if one was set). Restoring replaces the
current library, so it asks for confirmation first.

Note the scope of the encryption: it protects the **exported backup file**
only. The live, day-to-day IndexedDB database on the device itself is not
encrypted at rest by Noolagam — that depends on the device's own disk/OS
encryption, same as it would for any other app's local data.

## Optional sync server

Everything above works with zero server. If a library has more than one
device (e.g. a front desk tablet and a librarian's laptop) and wants them to
share one catalogue and lending history, run the included sync server:

```bash
cd server
npm start        # reads .env if present; needs no npm install — see below
```

The server has **zero npm dependencies** — it's built entirely on Node's
built-in `node:http` and `node:sqlite` (Node 22.5+), run directly from
TypeScript source via Node's native type-stripping. There's nothing to
`npm install` or compile; `npm start` just works. A `Dockerfile` is included
for container deployment.

Environment variables (or a `.env` file in `server/`):

- `PORT` — defaults to `8787`.
- `NOOLAGAM_DATA_PATH` — where the SQLite data file lives; defaults to
  `./data/noolagam-sync.sqlite`.
- `NOOLAGAM_SYNC_KEY` — optional shared secret; when set, every sync request
  must carry it in an `X-Noolagam-Key` header. **The server has no built-in
  TLS** — put it behind a reverse proxy with HTTPS, or only expose it on a
  trusted LAN/VPN, before relying on the sync key for anything beyond
  casual protection.

Then, on each device, go to **Settings → Sync server** and enter the
server's URL (and sync key, if set), and press **Sync now**. There's no
automatic background sync — see [Known limitations](#known-limitations) for
why — so sync happens whenever someone opens that page and asks for it.

How conflicts are resolved:

- **Catalogue/member record edits** merge **field by field**: if device A
  edits a book's shelf location while device B (offline, independently)
  edits its subject tags, both edits survive the next sync. Only when both
  devices edit the *same field* does one value need to win, and that's
  decided by whichever edit has the later timestamp.
- **Loan events are append-only** and never merged away — if the same
  physical copy is checked out to two different members on two offline
  devices, both checkout events are kept, and the conflict is surfaced to
  library staff to resolve by hand (mark one as lost/returned, whatever's
  actually true) rather than silently picking a "winner."

## Testing and evaluation

Noolagam has three layers of testing, by design:

- **111 unit tests** across 17 files (`npm run test` in `app/`, a few
  seconds) covering the loan rules engine, the event-log state machine and
  its projection rebuild, the field-level sync merge and conflict detection,
  ISBN metadata lookup (with mocked rate limiting/caching), MARC21/MARCXML
  and CSV/Excel import-export, soft-delete/restore, retention/unlinking, and
  the label generator.
- **5 server tests** (`npm test` in `server/`) covering record sync,
  field-level merge, conflict detection, the `since` cursor, and that the
  public OPAC never leaks member data.
- **A separate evaluation harness** (`npm run test:eval` in `app/`, ~25–75
  seconds) that is deliberately *not* part of the fast suite above, because
  it does real, slow things: seeds 10,000 catalogue records to check
  performance at scale, and starts an actual sync server plus two real
  client "devices" to drive a genuine multi-device offline sync scenario
  end to end, rather than asserting against hand-built fixtures. This
  harness is what actually found two real, non-obvious sync bugs during
  development — a soft delete that never bumped `updatedAt` (so deletes
  silently never synced), and a field-merge fallback that could let a
  stale value from one device clobber a genuine edit from another — both
  fixed, with the harness's scenarios now passing as regression coverage.

The evaluation harness's own output, from a real run on a development
machine, reproduced here honestly rather than summarized:

```
=== Performance at scale (10,000 titles, 2,000 members) ===
Seeding 10000 titles / 2000 members / lending history: 20246.8 ms
Full-catalogue search (matched 616): 5.1 ms
Full-catalogue sort (Tamil + English collation): 11.8 ms
Single checkout (independent of catalogue size): 1.1 ms
Single return: 0.5 ms
Dashboard aggregate counts (books out: 26): 0.2 ms
Ran on a development workstation, not a low-end Android phone — read as scaling evidence
(search/checkout stay fast as the catalogue grows), not as absolute target-hardware numbers.

=== Offline / multi-device sync consistency ===
Field-level merge (edits to different fields on two offline devices both survive): PASS
Soft delete made offline on one device reaches another device after sync: PASS
Concurrent-checkout conflict (same copy lent on two offline devices is flagged): PASS
First full pull (empty device joining an existing library): 3.2 ms
Sync round-trip after a conflicting change: 2.6 ms

=== Projection rebuild ===
Loan correctly reconstructed from events alone: PASS
```

Read this as: routine operations (search, checkout, return, dashboard
counts) stay fast even as the catalogue grows to 10,000 titles, and the
sync/conflict logic behaves correctly under a real (not mocked) multi-device
scenario. It is **not** a substitute for testing on the actual low-end
hardware this app targets — see below.

## Known limitations

Stated plainly, because an evaluation that only reports successes isn't
one:

- **Performance numbers above are from a development workstation**, not a
  low-end Android phone or tablet. They're evidence that the app scales
  reasonably as data grows, not a guarantee of specific frame rates or
  load times on target hardware — that needs a real device test.
- **Barcode scan reliability (camera, USB, Bluetooth) has not been
  measured** against real hardware — it depends on camera quality,
  lighting, barcode print quality, and scanner driver quirks that no
  automated test can honestly simulate.
- **The 10-minute non-technical-volunteer setup target is asserted by the
  guide's design, not measured with an actual first-time volunteer under a
  timer.** It should be piloted with a real, non-technical person before
  being trusted as a hard commitment.
- **Crash/power-loss data safety has not been tested against real abrupt
  termination.** Browsers generally commit IndexedDB transactions
  durably, but this project hasn't independently verified behavior under a
  forced kill or sudden power loss on real hardware.
- **No reliable background execution.** Most mobile browsers suspend or
  kill a PWA's scheduled work once it's closed or backgrounded for a
  while — so sync, scheduled backups, and retention/PII-scrub jobs only run
  while the app is actually open in the foreground (see the comment in
  `app/src/hooks/useScheduler.ts`). There is no silent background sync.
- **Backup encryption covers the exported file only**, not the live
  on-device database — see [Backup and restore](#backup-and-restore).
- **The sync server has no built-in TLS.** The optional shared sync key
  protects against casual snooping on an open network, not a determined
  interception, unless the server sits behind HTTPS (reverse proxy) or a
  trusted LAN/VPN.
- **Field-level sync merge correctness depends on every direct database
  write going through the domain helper functions** (`createBiblio`,
  `updateMember`, etc.), which are what maintain the per-field timestamps
  the merge relies on. A future direct `db.table.update()` call that
  bypasses those helpers would silently lose this protection — this is a
  code-review discipline, not a runtime safeguard.
- **MARC21/MARCXML export has not been validated against a live Koha
  import** — it follows Koha's commonly documented import conventions, but
  "round-trips cleanly through a real Koha instance" hasn't actually been
  tested end to end.
- **This is not a security boundary against someone with physical/device
  access.** Staff PIN auth is enforced in the app's own UI logic; since the
  entire app and its data live in the browser with no separate backend, a
  technically sophisticated person with direct access to the device could
  bypass it. That's an acceptable model for a small school or NGO's front
  desk, but it should not be mistaken for protection against a
  determined attacker who already has the device in hand.
- **Fuzzy dedup during bulk import reduces, but cannot fully eliminate,**
  duplicate catalogue entries from messy real-world CSV/MARC exports —
  some will still need a human to catch.

## Project layout

```
app/              The PWA itself — React + TypeScript + Vite, Dexie/IndexedDB.
  src/domain/     All business logic, framework-free and unit-tested.
  src/db/         Dexie schema and shared types.
  src/pages/      One file per route.
  src/demo/       Deterministic demo-data generator.
  src/eval/       The slow, real-server evaluation harness (see above).
  src/i18n/       English/Tamil translation strings.
server/           Optional self-hosted sync server. Zero npm dependencies.
scripts/          Build-time tooling (e.g. PWA icon generation, no image library used).
```
