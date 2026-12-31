# Repository Guidelines

## Documentation Policy
<!-- chat: exclude -->
**Always update `AGENTS.md` when logic changes.** Any time domain logic, integration rules, architectural decisions, or key constraints are added or modified, the relevant section in this file must be updated in the same session. This file is the single source of truth for how the system works. New sections should follow the style of existing ones.

**AGENTS.md is also the AI chat's textbook.** `scripts/build-chat-textbook.mjs` turns it into `lib/ai-chat/textbook.generated.json` on every build (`pnpm build` runs it first; `pnpm textbook` runs it alone), and the in-app AI chat answers from that. So every change to what the app does must be described here, in the same change, in words a user would understand:
- Every `##` section starts with a marker line: `<!-- chat: include; routes: /page, /other-page -->` (the chat may use it, and it belongs to those pages; `routes: *` = every page) or `<!-- chat: exclude -->` (internal engineering, never shown to users). A `###` subsection inside an included section can carry `<!-- chat: exclude -->` to hide just that part. The build fails on a section without a marker.
- Every page in `app/` (except sign-in and error pages) must have a line in **Pages** describing what it is for. The build fails on a page that is not listed.
- Never put secrets, environment variable values, credentials or deploy procedures in included sections; the generator also masks anything that looks like an environment variable name.

## AppShell Global Component Safety Rules
<!-- chat: exclude -->
**CRITICAL**: AppShell (`app/app-shell.tsx`) is the parent wrapper for ALL pages. Any error in a component rendered here breaks the entire application silently on all pages.

### Prevention Rules
- **NEVER** add untested components directly to AppShell without local verification with `pnpm dev`
- **ALWAYS** test new AppShell changes locally on multiple routes before deploying
- **ALWAYS** wrap AppShell additions in error boundaries: `<ErrorBoundary fallback={null}><Component /></ErrorBoundary>`
- **ALWAYS** use lazy loading for optional features: `const Component = dynamic(() => import(...), {ssr: false})`
- **NEVER** render components using authentication hooks (useSession, useRouter) directly in AppShell without handling hydration timing
- **ALWAYS** verify no console hydration errors: `Warning: useLayoutEffect does nothing on the server`
- **ALWAYS** test session loading with NextAuth (session may be undefined during initial load)

### Historical Issues (Pattern)
- Deployment #347: Feature added to AppShell broke all pages
- Deployment #351: FloatingAIButton (with useSession hook) added to AppShell broke all pages
- Root cause both times: Component errors in AppShell propagate globally, breaking entire app

### Solution
If a component needs to appear on all pages:
1. Create as client-only: `'use client'` directive
2. Wrap in error boundary in AppShell
3. Use dynamic import with {ssr: false}
4. Test locally on ≥3 different routes
5. Verify in browser console for hydration warnings
6. Only then add to AppShell

### Reference
<!-- chat: exclude -->
See `/memories/repo/ui-breaking-pattern.md` for detailed debugging process.

## Project Structure & Module Organization
<!-- chat: exclude -->
The workspace is a single Next.js 14 application (App Router) with co-located API routes. Pages and components live in `app/` with co-located hooks and styles. API routes are in `app/api/` (50+ route files). Shared Prisma schema and migrations sit in `prisma/`, reusable types in `types/`, shared utilities in `lib/` (auth, Prisma client, audit logging, Zod schemas). Python scripts for bank XML processing live at the project root. Vercel cron jobs handle scheduled tasks (BOG import, NBG rates, cash accruals) via `vercel.json`.

- Jobs CRUD now includes `selling_price` support in the Prisma schema, API handlers, and the Jobs table/form UI.

## Pages
<!-- chat: include; routes: * -->
What each page of the app is for, in plain words. Every page in `app/` must have a line here (the chat textbook build fails otherwise); when a page changes what it does, update its line in the same change.

**Start and navigation**
- `/` — Home: the main menu, and the Insider View choice (which companies' data the app shows; none ticked = all).
- `/dictionaries` — Navigation Organizer: arrange the menu folders, rename items and pick their icons.
- `/voice` — Voice Commands: give the app a spoken command and see its response.

**Banking**
- `/dictionaries/bank-transactions` — Bank Transactions: every transaction from all bank accounts (imported bank statements), with counteragent, project, financial code and payment ID; edit a transaction, bind it to a payment, split it into a batch.
- `/dictionaries/cash-transactions` — Cash Transactions: cash paid out and received by employees, counted in payments like bank transactions; add one by hand or many from Excel, bind to a payment, split, and see how much cash each employee holds (see Cash Ledger).
- `/dictionaries/bank-transactions-test` — Bank Transactions (test view): a testing copy of the Bank Transactions table.
- `/bank-transaction-batches` — Bank Transaction Batches: split one bank transaction into several payments (a batch needs at least 2 parts).
- `/bank-transactions/missing-counteragents` — Missing Counteragents: tax IDs (INN) found in bank statements that have no counteragent yet; create the counteragent from here.
- `/dictionaries/bank-accounts` — Bank Accounts: the company's bank accounts.
- `/dictionaries/banks` — Banks: the list of banks.
- `/dictionaries/conversions` — Conversions: currency conversions between the company's own bank accounts.
- `/dictionaries/parsing-scheme-rules` — Parsing Rules: rules that fill counteragent, project and financial code on bank transactions automatically; run a rule over existing transactions.
- `/dictionaries/nbg-rates` — NBG Exchange Rates: official National Bank of Georgia rates by date.

**Payments and reports**
- `/dictionaries/payments` — Payments: payment records (who, which project, financial code, currency); each payment has a payment ID used to match bank transactions. A payment to a natural person or entrepreneur without a phone number asks for the number first and is registered only after it is entered (added 2026-12-25).
- `/dictionaries/payments-ledger` — Payments Ledger: accruals and orders (what is owed) per payment; confirm entries.
- `/dictionaries/payments-report` — Payments Report: per payment, what was accrued, ordered and paid, and the balance; attach documents to a payment or project; the file actions are under Import / Export; + Add creates a project, a counteragent or a job (Job… opens the same form as Add Job on the Jobs page, `components/figma/add-job-dialog.tsx`, added 2026-12-09); the pencil next to a counteragent edits it in place, the pencil next to a project opens its edit form on the Projects page; select payments and use Selected (N) → Send report to email them to the payments mailing list (and yourself) (the same menu has the BOG / TBC bank file, Copy for batch, Create bundle and Deconfirm; Confirm is its own button); after a report is sent to at least one recipient, the payments that were in it are unticked and any other ticked payments stay ticked; a send that reached nobody unticks nothing (added 2026-12-11, AI chat request №10); before a BOG or TBC bank file is made (by hand or emailed after confirming a sent report), every counteragent of it that is a natural person, individual or small entrepreneur (or another natural-person legal form) and has no phone number must get one: a window asks for the missing numbers (at least 6 digits), saves them on the counteragents and then makes the file; closing it makes no file (added 2026-12-11, AI chat request №9; `components/figma/missing-phones-dialog.tsx`); the sender account of a bank file is the paying company's active account on Bank Accounts (asked to choose when it has several of that bank); a company with none there uses the IBAN saved on its own counteragent record (the bank read from the IBAN: GE..BG.. = BOG, GE..TB.. = TBC), and the file asks for an account only when both are empty (fixed 2026-12-11: ინთერნეიშენალ კორპორეიშენ ოფ ენჯინიერს - სერვის had its IBAN only on its counteragent record and was asked every time; `/api/insider-bank-accounts`); the Totals by currency panel can be hidden and the choice is remembered in the browser (the email's link opens exactly those payments here again). The + (Add ledger entry) on a payment row reloads the payment before showing its details, so a project or job just bound with Edit payment shows at once (fixed 2026-12-08: it showed N/A until the page was reloaded; the Projects Report and Counteragent Statement ledger dialogs reload it too). Edit payment (the pencil on a payment row) has an Insider field: the insider of a payment not bound to a project can be set or changed there; for a payment bound to a project it is shown read-only (it is the project's insider; change it on the Projects page). The Insider column shows the project's insider, or the payment's own when there is none (added 2026-12-08: payments without a project showed no insider).
- `/dictionaries/payment-redistribution` — Payment Redistribution: for one counteragent, move paid amounts between accruals.
- `/payment-statement/[paymentId]` — Payment Statement: every transaction and ledger entry of one payment. Add Ledger adds one or more ledger entries at once (added 2026-12-09): the dialog opens with one entry (date, accrual, order, comment); + Add entry adds an empty entry, the copy icon puts a copy of an entry right below it, the bin removes one. Auto description fills each entry's comment with the month and year of its date as MM_YYYY (e.g. 11_2026; an empty date means today). Auto date: with it ticked, a copied entry is dated the last day of the month after the copied entry's date (30.11.2026 → 31.12.2026, 15.01.2026 → 28.02.2026; an empty date counts as today); + Add entry is not affected. Every entry is checked before any is saved; they are saved one by one, and if one fails the saved ones stay and the unsaved ones remain in the dialog. Paid %, Due and Balance add the payments up first and then, for a cost payment, take the total by size (as the Payments Report does), so money returned by the counteragent cancels a payment (fixed 2026-12-09: each cost payment was taken by size on its own, so a refund of 200 counted as another 200 paid and payment f9c8f2_c3_11ddb2 showed Due −400 instead of 0; the Excel export and the statements emailed with Send report had the same error).
- `/counteragent-statement/[counteragentUuid]` — Counteragent Statement: all transactions with one counteragent, optionally for one project or job.
- `/dictionaries/salary-accruals` — Salary Accruals: monthly salary accruals per employee and their payments. The file actions (export, salary template, uploads of salary accruals, TBC insurance and the Self.ge file) are under Import / Export; with rows ticked, Selected (N) holds Bank XLSX, Copy for batch, Assign insider and Deconfirm, and Confirm (N) is its own button; the totals of the rows shown are a grid under the toolbar. The page fits the screen next to the menu and below the top bar; only the table scrolls (redesigned 2026-12-15: the one-row toolbar was wider than the screen and slid under the menu, as on the Payments Report).
- `/salary-report/[counteragentUuid]` — Salary Report: one employee's salary accruals and payments; export to Excel or print.
- `/dictionaries/services-report` — Services Report: service contracts by project and financial code with their state and payments.
- `/calculations` — Calculation Templates: saved calculation templates per financial code.

**Projects and jobs**
- `/dictionaries/projects` — Projects: projects with value, currency, counteragent and insider; changing a value rescales the project's automatic ledger entries (`/dictionaries/projects?edit=<project id>` opens that project's edit form directly). Add Project can be filled from a document (see Add Project: Fill from Document).
- `/dictionaries/projects-report` — Projects Report: each project's value, payments and balance; hovering over an amount (or a column total) shows the names of the counteragents of the payments in it (first 25, then "+N more"; names only, no amounts); the popup floats above the page and never moves the table (fixed 2026-12-01, AI chat request №8: it used to push the page down while shown; `components/figma/shared/hover-tooltip.tsx`). Only the projects ticked in "Select projects…" are shown (a new project has to be ticked there), and only those of the companies ticked in Insider View on the Home page: the picker shows each project's company, marks companies that are not ticked "(not in Insider View)", and a note above the report names ticked projects hidden that way (added 2026-12-01, AI chat request №3; a missing department/region does not hide a project). The Columns menu hides or shows financial-code columns for you only (kept in your browser and in your saved report views); hidden columns are not drawn, but job and project totals still include them, and each project's header says how many are hidden (added 2026-12-01, requests №4/5).
- `/dictionaries/jobs` — Jobs: jobs (for example lifts) bound to projects, with selling price.
- `/dictionaries/brands` — Brands: the lift makers a job's brand is chosen from; add or rename a brand, list the counteragents (suppliers) you buy it from, and see how many jobs use it; deactivating a brand keeps it on its jobs but stops offering it in brand lists (Jobs, Project Jobs, AI document suggestions); turn on Show deactivated to activate one again. A name already used by another brand (ignoring capitals and spaces at the ends) is refused (added 2026-12-08; before, brands could only be added in the database).
- `/dictionaries/projects/[projectUuid]/jobs` — Project Jobs: the lifts (jobs) attached to one project; add a job by hand, detach one, or upload a quotation, offer, invoice or specification and check the lifts the AI suggests before attaching them; the project's documents are kept with it.
- `/forecasts` — Forecasts: every project's planned profit and loss (P&L) with its total price, cost, profit and margin; **+ Add** adds a project or a counteragent (the same dialogs as on the Payments Report); choose a project and a template by name, then New forecast to start one.
- `/forecasts/[projectUuid]` — Forecast: one project's planned P&L. Lift groups are the columns (identical lifts with one factory price, quantity, floors, containers, specification and job names); the rows are the forecast's financial-code matrix; it shows each group's cost, markup, unit price with VAT and profit, and the project totals. Each markup row has its own % and the rows it applies to, set in the P&L table. A **Jobs** tab shows the project's attached jobs and the document suggestion tool (same as /dictionaries/projects/[projectUuid]/jobs). An **Attachments** tab lists the project's saved documents (open each one, or upload with the same dialog as the Projects page).
- `/forecasts/template` — Forecast Templates: named financial-code matrices a forecast can be made from (admins add, rename, edit and delete them); a template starts blank; + Add row picks a financial code or adds a subtotal, the + on a code picks its child codes, and a bundle code brings its child codes as shares (their % is set in each forecast). Forecasts is in the sidebar under Reports (also in saved menu folders, via the Navigation Organizer's master list).
- `/handovers` — Handovers: for one project, its jobs, the income payments and how they are distributed across the jobs; tick several payments in Job Distributions and use Distribute selected to split them all by selling price at once; emit (lock) a handover; export to Excel; More Exports → Printable Form downloads the handover act (მიღება-ჩაბარების აქტი) as DOCX or PDF, and first asks for any blank act field (object address, the customer's or contractor's name, director, address, identification code) and saves it; Copy email template copies a ready email for the customer to paste into Outlook (see Handover Email).
- `/handovers/print` — Handover Print Form: the printable handover document.

**Waybills and inventory**
- `/dictionaries/waybills` — Waybills: incoming waybills synced from RS.ge every hour; bind a waybill to a project or financial code (the corresponding account is not entered by hand: it is the financial code's ORIS account); the PDF button next to the waybill number (and in the waybill's items window) opens the waybill's PDF from RS.ge in a new browser tab.
- `/dictionaries/waybill-items` — Waybill Items: the goods lines of the waybills; pick the inventory for a line in the Inventory column (it offers only inventories with the line's unit, and fills the same goods name + unit on unbound lines), lines whose goods name exactly matches an inventory name, or was bound to an inventory before, are bound automatically (Match Status "auto"); confirm (✓) or decline (✗) the other suggested inventories (≈ marks a closest-size suggestion, ~ a same-kind suggestion that may be another size, brand or model; a declined item gets no other suggestion, pick its inventory yourself; once an item is bound its Suggested Inventory cell is empty); the Match column shows the matching step and its status, e.g. "1 (auto)" or "6 (suggested)" (steps: 1 exact name, 2 bound before, 3 similar name, 4 AI exact product, 5 AI closest size, 6 same kind), and can be filtered; the + button next to them creates a new inventory from the line (its goods name, unit and a group with that unit; internal number = the next on-balance number) and binds the line to it (the CAPEX button next to it does the same and marks the new inventory as CAPEX); after any confirm, decline or binding the selection is cleared and the table and its filter values reload; a line can never be bound to an inventory with another unit. Every column of the Waybills page can be shown from the Columns menu (Waybill Check, Transport Start, Submission and Cancellation Date, Note, Period, RS ID, Transport Cost, and the waybill's own Project, Financial Code and Corresponding Account, next to the item's own); the PDF button next to the waybill number opens that waybill's PDF from RS.ge in a new browser tab, as on Waybills.
- `/dictionaries/oris-export` — ORIS Export: accounting entries for incoming waybills of a period (by waybill activation date) in the file layout the ORIS accounting program imports; preview the entries and the lines that cannot be exported (with the reason) in grids with per-column filters, sorting, search, resizable and drag-to-reorder columns and a Columns menu to show or hide them (layout saved in the browser), then download the .xlsx in the ORIS font. The same lines can be exported again. Suppliers without an ORIS ID can be downloaded to Excel, filled in and uploaded back from the "Supplier has no ORIS ID" button. Projects without an ORIS 1630 account are filled the same way from the "Project has no ORIS 1630 account" button. The same button takes the organisations list exported from ORIS and fills empty ORIS IDs of counteragents by tax ID (only when one ORIS organisation has that tax ID), showing them before saving.
- `/dictionaries/inventories` — Inventories: the company's inventory items (internal number, group, unit, name).
- `/dictionaries/inventory-groups` — Inventory Groups: groups of inventory items, each with a unit.
- `/dictionaries/dimensions` — Dimensions: units of measure (ცალი, მეტრი, კგ…); drag RS unit chips onto a dimension to map them; the amber tray shows unit texts not mapped yet.
- `/dictionaries/rs-unit-dimension-map` — Unit Text → Dimension Mapping: the same RS unit text to dimension mapping as a table.

**Reference lists**
- `/dictionaries/counteragents` — Counteragents: suppliers, customers and employees, with tax ID (INN) and an optional Default Cost Code (a cost financial code without child codes) that incoming waybills from them get as their financial code; `/dictionaries/counteragents/new` adds one, `/dictionaries/counteragents/[id]` edits one.
- `/dictionaries/countries` — Countries (`/dictionaries/countries/new` adds, `/dictionaries/countries/[id]/edit` edits).
- `/dictionaries/currencies` — Currencies.
- `/dictionaries/entity-types` — Entity Types: legal forms of counteragents (`/dictionaries/entity-types/[id]/edit` edits one).

**Administration** (admins only)
- `/admin/users` — Users: who can sign in and their role (who gets which emails is set on Mailing Lists).
- `/admin/permissions` — Permissions: which modules and features each user may use.
- `/admin/modules` — Module Management: the app's modules and features that permissions refer to.
- `/admin/analytics` — Permission Analytics: overview of permission usage and recent changes.
- `/admin/financial-codes` — Financial Codes: the chart of financial codes (income and cost codes); the ORIS column holds each code's corresponding account for waybill items in the ORIS export.
- `/admin/projects` — Projects (admin view).
- `/admin/document-types` — Document Types: kinds of documents that can be attached.
- `/admin/attachments` — Attachments: all uploaded documents and what they are linked to.
- `/admin/templates` — Templates: Excel import templates per operation.
- `/admin/ai-requests` — AI Chat Requests: bug reports and improvement requests users sent from the AI chat; read the request, copy it, set its status (new, in progress, done, rejected) and leave a note. Admins and system admins only.
- `/admin/mailing-lists` — Mailing Lists: create lists of users, choose which list gets each automatic email, and see every payments report sent from the Payments Report (who sent it, to whom, which payments and figures, delivered or not). Admins and system admins only.
- `/admin/glossary` — Glossary: every text of the app in Georgian and English, side by side; admins correct a translation in place (it shows for everyone at once) or reset it to the built-in text; "Terms only" shows the accounting and finance vocabulary to review first. Everyone can read it; only admins and system admins can change it.

## Mailing Lists and Payment Report Emails
<!-- chat: include; routes: /admin/mailing-lists, /dictionaries/payments-report, /admin/users -->
Added 2026-11-28 (migration `20261128120000_mailing_lists`). Logic: `lib/mailing-lists.ts`, `lib/payment-report-send.ts`; page `/admin/mailing-lists` (admin and system_admin).
- Mailing lists have a name, a description, an active switch and members. Members are app users only (decided 2026-11-28); an email reaches only members who are authorized and have an email address. Inactive lists receive nothing and cannot be chosen when sending.
- Each automatic email goes to the list chosen for it on the Automatic emails tab: "Document attached to a payment" (the person who attached the document also gets it), "New AI chat request", "RS unit mapping", "Payments report" (Send report on the Payments Report, see below) and "Bank export after confirmation". "Nobody" means only those fixed extras. The migration created the lists "Payment notifications" (the users who had the old Notifications switch on Users) and "Admins" (all admin and system_admin users) and assigned them, so the same people kept getting these emails. The Notifications switch on Users no longer exists.
- Send report (Payments Report): select payments, open Selected (N) and choose Send report, and add an optional message. The report always goes to one fixed mailing list: the one chosen for the automatic email "Payments report" on `/admin/mailing-lists` (decided 2026-12-01, migration `20261201120000_payments_report_email_type`, which chose the "Payments" list every earlier report went to); the user no longer picks lists, and the dialog shows the list and, by name and email, every member who will get the report. With no active list chosen, sending is refused with a message telling an admin to choose one. The server recomputes the selected payments with the Payments Report itself (`GET /api/payments-report`, with the date limit the user is viewing), so the email shows the same figures as the screen. Every member gets their own email (sender "ICE ERP Payments"), and the person who sent the report always gets a copy too, once, even when not on the chosen lists (decided 2026-12-01; listed among the recipients in the log) in Georgian, with a table of six columns (decided 2026-11-30): ID (payment ID), კონტრაგენტი, პროექტი, ფინ. კოდი, ვალუტა, გადასახდელი (the report's Due), plus the total due per currency (სულ). Attached is one zip, `payment-statements-report-N.zip`, with one payment statement per payment (`payment_statement_<ID>_<date>.xlsx`, the same file as the Payment Statement page's Export XLSX; decided 2026-11-30, it replaced the report table as Excel). The statements are built on the server by `lib/payment-statement-export.ts`, a copy of the page's row logic (ledger, bank and adjustment lines with running Paid %, Due and Balance); keep the two in step. A payment whose statement fails is left out of the zip (`statementsMissing` in the response); about one second per payment, so the send route allows 300 s. The log still keeps every figure of each row (accrual, order, payment, due, balance). Each send has a number (№, the log id, reserved before the emails go out) shown in the subject and text, every row has a № (1, 2, 3…) in the email and the .xlsx, and the email ends with a link `/dictionaries/payments-report?sentReport=N` (built from the app's base address). Opening it shows exactly that report's payments in the Payments Report, selected, with the report's date limit and a "Report №N" chip (✕ shows all payments again); the report is readable through the link only by admins, its sender and its recipients (`GET /api/payments-report/sends?id=N`). At most 500 payments per report. API: `POST /api/payments-report/send` (`{ paymentIds, message?, maxDate? }`; `GET` returns the list reports go to).
- Every send is logged in `payment_report_sends`: who sent it and when, the lists, each recipient with sent or failed (and the error), the payment IDs, the rows exactly as sent, the date limit, subject and message, and an overall status (sent, partly sent, failed). Admins read it on the Sent reports tab (`GET /api/payments-report/sends`; `?paymentId=` lists the sends that contained one payment).
- Bank file after confirmation (decided 2026-11-30, migration `20261130120000_bank_export_sends`): when payments are confirmed in the Payments Report while it shows a sent report (opened from the email link, "Report №N" chip), the confirm API returns the newly confirmed payment IDs (`confirmedPaymentIds`), and the page offers to email the BOG bank file for those with Due > 0. It asks the same questions as Bank XLSX → Export BOG format (a missing IBAN, which IBAN when there are several, which sender account when an insider has several BOG accounts; `buildBogRowsByInsider`), and amounts in another currency are converted to GEL at today's NBG rate as in that export. `POST /api/payments-report/bank-export` (`{ reportId, files: [{ insiderUuid, insiderName, rows }] }`, only payments of that report, only for someone who may open it) sends one email with one `Bank_of_Georgia_<insider>_<date>.xlsx` per insider to the list chosen for the automatic email "Bank export after confirmation" (none chosen = refused with a message), and logs it in `bank_export_sends` (shown under the report on the Sent reports tab). Cancelling a question leaves the payments confirmed and sends nothing; Bank XLSX still works by hand. Ordinary confirmations (not from a sent report) send nothing.
- Links in emails (sent reports, AI chat requests, unit mapping, payment documents) use `getAppBaseUrl()` (`lib/app-url.ts`): `APP_BASE_URL` when set, on Vercel production the project's production domain (`VERCEL_PROJECT_PRODUCTION_URL`, ice-erp.vercel.app), on other Vercel deployments their own address, locally `NEXTAUTH_URL`. Never build email links from `NEXTAUTH_URL` in production: `vercel.json` sets it to https://iceerpgeorgia.com, a domain that does not exist (found 2026-11-30: report links pointed there). Sign-in is unaffected because NextAuth on Vercel uses the address the request came to.
- Row level security is on for the new tables (`mailing_lists`, `mailing_list_members`, `email_type_lists`, `payment_report_sends`), so the public Supabase API cannot read them.
- How emails leave the app (`sendEmail`, `lib/payment-notifications.ts`): the sender is a personal gmail.com address, which a Google service account can never send as (Google answers "Invalid impersonation sub field"). So when the sender is gmail.com and a Gmail app password is configured, the service-account attempt is skipped and the email goes straight through the app password (decided 2026-12-01: before, every email first failed that attempt and wrote six error lines to the production logs, though it was delivered). A service account is still tried first for a Google Workspace sender, or when no app password exists.

## Forecasts (planned project P&L)
<!-- chat: include; routes: /forecasts, /forecasts/[projectUuid], /forecasts/template -->
Built 2026-12-02 (phase 1) from the lift offer workbooks (e.g. "Ranshin 06.11.2026", CALC sheet). Migrations `20261202120000_project_pnl`, `20261202130000_rename_pnl_to_forecasts` and `20261202140000_forecast_containers_precision` (containers per unit kept to 10 decimals: 6 moved the cost by a cent); logic `lib/forecasts/engine.ts` (pure, tested against the Ranshin workbook in `engine.test.ts`: all 22 unit prices, total 8,129,180, profit 587,978.07), data `lib/forecasts/store.ts`, API `/api/forecasts`, `/api/forecasts/[projectUuid]` (GET; POST creates from the template; PUT saves the whole forecast), `/api/forecasts/template` (GET; PUT admins only).
- A forecast always belongs to one project (one per project, `project_forecasts`). It holds VAT % (20) and the rounding of the unit price (up to a multiple of 10). The markup is not a forecast setting: each **markup row** holds its own % and the rows it applies to (decided 2026-12-03, migration `20261203110000_forecast_markup_rows`; the old `project_forecasts.markup_pct` column is no longer read). Existing forecasts were converted to a markup row over every cost row at the old %.
- Rows are a **financial-code matrix** (`project_forecast_lines`), copied from the template (`forecast_template_lines`) when the forecast is created; changing a forecast's matrix affects that project only.
- Templates are **named** (decided 2026-12-03, migration `20261202170000_forecast_named_templates`, table `forecast_templates`): a forecast is made from a chosen template and keeps its name (`project_forecasts.template_name`); the first one is "Default template" (16 rows saved on 2026-12-01). A new template starts blank (migration `20261202160000_forecast_template_blank` blanked the earlier single template) and is built row by row on the Forecast Templates page; a forecast's matrix is edited the same way on its "Financial-code matrix" tab. The template is **structure only** (decided 2026-12-02): codes, subtotals, rules, "of rows" and markup rows (the template stores which rows each markup row marks up, chosen with "Of rows"; the markup % is set in each forecast, where the rows are shown as info only); every value and factor is entered in each forecast (the template always saves them as 0 / 1). Every row can be removed. A matrix (template or forecast) can hold **only one income row**, with its bundle payments under it: once an income code is in, the pickers no longer offer other income codes, and the server refuses a second income row or an income code under a cost row (income flags come from the chart of codes, not from the browser). The rows follow the **chart of financial codes** (migration `20261202150000_forecast_code_tree`, column `parent_key`):
  - **+ Add row** adds any financial code, or a subtotal.
  - A code that has child codes in the chart gets its own **+**, which offers only its child codes (and a subtotal placed under it). A code with child codes under it shows the **sum** of them.
  - Adding a **bundle** code (1.1.1, lift sales income) adds all its child codes automatically: the bundle row is the group's unit price incl. VAT (rule `unit_price`), each child a **% share** of it (rule `share`, e.g. advance 15%, factory ready 35%…). The bundle payments are set in **each forecast**, not in the template (decided 2026-12-02): in a forecast each payment is either a **% of the bundle** (one % for the whole project) or a **manual amount** per unit (overridable per lift group), chosen next to the row in the P&L table or in the matrix tab. The bundle row shows the %s' total (flagged when it is not 100%), and in each lift group column it flags when the payments do not add up to the unit price.
  - **Subtotals** sum any rows chosen in "Of rows"; a "% of rows" line can take subtotals as its base.
  - A lowest-level code row has a rule: per unit (factory price, terminal, bonuses), × floors (installation 810, EI60 → E60 −150), × containers (transport 9,000), or one of the two % rules (decided 2026-12-03): **% of costs subtotal** (a % of the chosen rows: customs 6% of factory + transport + terminal, overhead 10% and contingency 3% of a subtotal, sales bonus 3% × 1.3 × (1 + total markup %)) or **% of net sales** (a % of the unit price without VAT; a sales cost that lowers profit, not the price, so it cannot loop with the price). **Markup** (decided 2026-12-03): a top-level row added with "+ Add row → Markup" (not under a code, so a code's sum is never changed); the rows it marks up are chosen with "Of rows" in the template (saved with it), its % is set in the forecast's P&L table, where each marked row shows "marked up by …" as info; its amount = % × the chosen rows. Markup rows are not costs; their sum is added to the cost to give the price. The matrix shows no factor, "+ markup", Value or "Of rows" columns (removed 2026-12-02). Values are entered per lift group in each group column (the group's value for that row); a subtotal or % row picks the rows it sums with an "Of rows" picker under its name. The stored factor and markup flags still apply where a row has them (the sales bonus carries 1.3 and markup).
  - Deleting a row deletes the rows under it; a row used by another row's "Of rows" cannot be deleted until it is taken out there.
- The P&L table shows the same tree (rows indented under their code); parent codes, the bundle row and subtotals are calculated, the other rows can be overridden per lift group.
- Columns are **lift groups** (`project_forecast_groups`): identical lifts with one factory price, a quantity, floors, containers per unit, per-line value overrides (e.g. 0% customs, 5,000 per floor installation for escalators), a specification and the names of the jobs it will register.
- Per group: cost per unit = every lowest-level cost row (not a parent code, subtotal, bundle unit price, share, % of net sales or income code; the % of net sales rows are added to the cost in profit only); markup = Σ of the group's markup rows (each % × the rows it picks, not a costs rule); unit price = (cost + markup) × (1 + VAT %) rounded up; totals × quantity. Project profit = price without VAT − cost.
- Jobs got lift specification columns (model, speed_ms, stops, doors, shaft, travel, overhead, pit, car and door sizes, door type, manufacturing standard); the group's specification uses the same names. Registering the groups' jobs on the project with their spec and selling price is phase 2; cash-flow stages (income codes 1.1.1.1–1.1.1.5) and plan vs actual are phase 3.
- Goal (recorded 2026-12-03, not built yet): the final output of Forecasts is a monthly **cash flow** across projects, like the workbook "ფულადი_ნაკადების_პროგნოზი" (summary sheet: per-project value, cost, profit, duration, peak funding and peak month; a combined monthly table of income and costs per project, net and cumulative flow and funding need; assumptions per project with a start date and the time between stages; one monthly flow sheet per project). The flow, its link to accruals and orders, and its place in the menu will be designed later. VAT rule for the flow (decided 2026-12-07): net income = income received ÷ (1 + VAT %) (Georgia: ÷ 1.18), VAT = net income × VAT % (× 0.18); the VAT is its own cost row, paid in the month after the month the income is received (cash basis). Armenia (e.g. Renshin Orbeli) differs: VAT is 20%, computed on the whole project sum (total income ÷ 1.2 × 0.2) and paid once, in the month after the project's last income. The forecast's P&L already computes net revenue and VAT this way; only the rate (the forecast's VAT %) and the month shift matter.

## Project Jobs (lifts attached to a project)
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/projects/[projectUuid]/jobs -->
Added 2026-12-03. Logic: `lib/project-jobs/` (`store.ts` database, `parse-document.ts` AI parser, `job-draft.ts` the job fields); API `/api/project-jobs` (GET the project and its jobs; POST creates jobs and attaches them; DELETE detaches one) and `/api/project-jobs/suggest` (POST a document, returns suggested jobs); page `/dictionaries/projects/[projectUuid]/jobs` (opened from the Jobs button on the Projects page).
- A project's jobs are the jobs bound to it in `job_projects`. New jobs get `service_state` 'Active'; in the database that column is plain text, although `prisma/schema.prisma` declares an enum `job_service_state` that was never created, so raw SQL must not cast to that type (fixed 2026-12-03: the cast made every save fail with "type job_service_state does not exist"). A job created here takes the project's insider (the project must have one: otherwise the page refuses to add jobs). Creating a job does not change jobs already in the Jobs list.
- Detaching a job removes only its link to the project; the job stays in the Jobs list. Detaching is refused while the job has payment distributions in that project (remove them on Handovers first).
- Suggest jobs from a document: upload a PDF (text or scanned), an image (PNG, JPG, WEBP), a Word file (.docx; its text is read locally), an Excel file (.xlsx or .xls) or a CSV file, up to 15 MB. Excel and CSV are read as text (blank rows and trailing empty cells left out), capped at 200,000 characters; when a workbook is larger, every sheet gets its share: small sheets are always sent whole and only the large sheets are cut, each with a notice (fixed 2026-12-03, `lib/project-jobs/sheet-text.ts`: the Renshin Orbeli quotation had fifteen large specification sheets before its "Sheet2" with the FOB US$ Price/unit, and the old cut at the first 200,000 characters never reached that sheet, so no factory cost was read). The AI (`claude-sonnet-5-5`) reads it and suggests one job per lift (quantities are expanded to one job each), with name, factory number, model, floors, stops, doors, speed, travel, shaft, car, door, door type, manufacturing standard, the factory cost of one lift (kept in `jobs.factory_cost`, migration `20261203120000_jobs_factory_cost`): a supplier quotation gives it as an FOB, EXW or ex-works price per unit, even in a sheet titled quotation, so that price goes to factory cost and never to selling price; and the selling price of one lift without VAT (only a price charged to the customer). Nothing is saved at that step: each suggestion can be edited and unticked, and only the ticked ones are attached when the person confirms. Under the suggestions the page shows how many lifts are ticked (of all suggested) with the total factory cost and selling price, and a summary per brand and model (lifts, factory cost total, selling price total); a lift without a price is counted as "(N without)" next to the sum (added 2026-12-03).
- Brand (added 2026-12-03): a job's brand comes from the Brands list (`jobs.brand_uuid`). The AI gets the active brand names with the document and picks the maker the document shows (its name, logo text, model series or quotation numbers, e.g. "SMEC-…" for SMEC); the name is matched to the list ignoring case and spaces, and is left empty when the maker is not on the list or not clear (never N/A). Each suggestion has a Brand dropdown, and "Brand for all ticked lifts" sets it on every ticked lift at once. The Add job dialog has Brand and Factory cost, and the project's jobs list shows the brand. Saving refuses a brand that is not in the list. Brands are added and deactivated on the Brands page (`/dictionaries/brands`, API `/api/brands`: `GET ?all=1` lists every brand with its counteragents and job count; `PUT` leaves the counteragents unchanged when they are not sent and can reactivate with `isActive`). Unknown values stay empty; the AI does not invent numbers.
 Routing (decided 2026-12-03): scans, photos and PDFs are read by Google Document AI OCR (Enterprise Document OCR, EU processor, configured by DOCUMENT_AI_PROJECT_ID, DOCUMENT_AI_LOCATION, DOCUMENT_AI_PROCESSOR_ID and the key in GOOGLE_CREDENTIALS_JSON on Vercel or GOOGLE_APPLICATION_CREDENTIALS locally); the OCR text is read by Haiku 5.5. If OCR finds too little text, finds no lifts, or fails, the file is read directly by Sonnet 5.5. Word, Excel and CSV files are read as text by Haiku 5.5 with no OCR. Without OCR configuration, scans and PDFs go straight to Sonnet 5.5. The notes of each suggestion say which route read it.
- The document is saved to the project as a project attachment the moment it is uploaded (document type and date are required; the same signed upload as the Projects page, `components/projects/upload-project-document.ts`). Saving does not depend on the suggestion: a document is kept even when no job is attached. **Upload only (no AI)** saves a file without reading it, for documents that need no job suggestion. Jobs are created only when the person confirms the ticked suggestions.

## Add Project: Fill from Document
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/payments-report, /forecasts -->
Added 2026-12-16. Every Add Project form has it: the Projects page, + Add → Project on the Payments Report and + Add on Forecasts. Logic: `lib/projects/document-suggest.ts` (model call and matching), `lib/projects/document-suggest-match.ts` (tested); API `POST /api/projects/suggest-from-document` (multipart `file`, saves nothing); panel `components/projects/project-from-document.tsx`.
- **Fill from document (AI)** at the top of the form (choose the file with the button, or drag it onto the panel, added 2026-12-16; one file at a time, other file types are refused with a message) takes an invoice, proforma invoice, contract or offer: PDF, image (PNG, JPG, WEBP), Word (.docx), Excel or CSV, up to 15 MB. Claude Haiku 5.5 (`claude-haiku-5-5`) reads it (Word, Excel and CSV as text, PDFs and images directly) in a few seconds and the form is filled; nothing is saved until the person checks the form and saves the project.
- What it fills: project name (English letters and digits only, as the form requires), date (the contract date when the document states one, otherwise the document's date), value (the document's grand total), currency (USD, GEL or EUR), counteragent, insider, financial code (one of the income codes the form offers; whole new lifts are lift sales, maintenance is planned service, repairs, parts, reprogramming and other one-off work for installed lifts are unplanned service) and the object address when written. Fields the document does not give keep what was there.
- Counteragent and insider are found by tax ID (ignoring spaces and leading zeros), never by name: whichever party of the document is one of our companies (an insider) becomes the insider, the other party the counteragent. A party not in Counteragents is shown with its name and tax ID ("Not in Counteragents"), and the counteragent field is left for the person (create the counteragent first). The insider is not changed when Insider View fixes it or when that company is not ticked there; the panel says so.
- A summary under the button shows the document, counteragent, insider, value, financial code and the model's notes. When the counteragent already has a project with the same value and currency, those projects are listed, so the same project is not added twice.
- **The document is always saved with the project** (decided 2026-12-16; before, a "Keep this document" box could be unticked): when a project is created after Fill from document, the file is saved to it as a project attachment, with the document type the model chose from the Document Types list (for example პროფორმა ინვოისი) and the document's date, both changeable before saving ("Saved to the project as …"). The project is not created while the type or date is empty (a message asks for them). Removing the document with ✕ before saving keeps the filled fields and attaches nothing. If the upload fails (it is tried twice) the project stays saved and a message says the document was not; attach it then from the project's attachments.
- Measured 2026-12-16 on three ICE proforma invoices to ორბი ჯგუფი ბათუმი: each was read in 6–9 s, with the right customer, insider, value, currency, date and document type; after the financial-code rule above, all three got unplanned service.

## Languages (Georgian and English)
<!-- chat: include; routes: * -->
Added 2026-12-03 (phase 1). Logic: `lib/i18n/dictionary.ts` (every text with `ka` and `en`), `lib/i18n/client.tsx` (`useT()`, `useI18n()`), `lib/i18n/server.ts`; API `/api/i18n` and `/api/i18n/overrides`; migration `20261203150000_i18n_locale_overrides`.
- The app is bilingual: Georgian is the default, English the other. The ქა / EN switch in the top bar changes the language at once. Each user's choice is saved on their user (`"User".locale`), so it follows them to any device; a cookie keeps it for the first paint.
- Every text lives in one dictionary with both languages; a text without one of them does not build. Admins review and correct translations on the Glossary page (`/admin/glossary`); a correction is stored in `i18n_overrides` and wins over the built-in text; Reset removes it. Accounting and finance words (accrual, order, due, counteragent, financial code…) are marked as terms and listed first.
- What is translated: the whole interface (completed 2026-12-08): the menu, page titles, the top bar, every page's texts, buttons, forms and their fields, dialogs, messages and questions, search boxes, empty-table notes, pagers and the column filter window (sorting, values, conditions). Folders a user named in the Navigation Organizer keep their names as typed. Data stays as stored (names of counteragents, projects, codes, waybill goods), and so do texts that come from the server (API error messages), exported files and emails (the payments report email is Georgian already).
- Grid column names (added 2026-12-08): every grid's column headers, its Columns menu and the title of its filter window follow the language (34 grids, e.g. Payments Report, Payments Ledger, Bank Transactions, Waybills, Projects). The Georgian names are in `lib/i18n/columns.ts`, keyed by the English name the grid defines; grids print them with `<ColumnName label={col.label} />` (or `useColumnLabel()`), and the filter window translates its own title. They are listed on the Glossary page as `col.<English name>`, where admins can correct them. A name not in the file shows in English, so a new column needs its Georgian name added there. The waybill vehicle column is named "Vehicle" (it was "Auto", the same word as the Payments "Auto" column, which means made automatically). Toolbar buttons shared by the grids (Columns, Clear Filters, Export XLSX, Refresh, Add) follow the language on every page (added 2026-12-08, `toolbar.*` keys; JSX prints a dictionary text with `<T k="…" />` from `lib/i18n/client.tsx`), and the Handovers page is fully translated (title, toolbar, Emit Handover, Export All, More Exports and its menu, section titles and search boxes; `handovers.*`).
- Page texts (added 2026-12-08): every English text a page shows is printed through `lt('English text')` (`lib/i18n/client.tsx`), which looks the Georgian up in `lib/i18n/ui-texts.ts` (2,388 texts, English → Georgian) and shows the English when there is none. Texts with values use placeholders: `lt('Failed to save: {v0}', { v0: message })`. Labels kept in data (option lists, menus, tabs, cards) stay English in the data and are translated where they are shown with `ltx(opt.label)` (falls back to the grid column names); server components, which cannot call `lt()`, print `<LT en="…" />`; an English plural "s" is written `plS()` (empty in Georgian, where a noun after a number stays singular). Every text is on the Glossary page as `ui.<English text>`, where admins can correct it. Switching the language reloads the page, so all texts follow it at once.
- `scripts/i18n-wrap-texts.mjs` does this wrapping: `node scripts/i18n-wrap-texts.mjs --missing out.json` lists texts without Georgian (and texts it would wrap), `--write` wraps them in the source. Run it after adding UI, add the listed texts to `lib/i18n/ui-texts.ts` in Georgian, and run it again until it reports 0 without Georgian. It wraps JSX text, text attributes (placeholder, title, aria-label…), strings shown in JSX, alert / confirm / appAlert / appConfirm / toast messages, rendered `.label`/`.title`/`.description` fields, and single words between values ("{a} to {b} of {n} records" reads "ნაჩვენებია 1 – 20 / 100 ჩანაწერი"). Georgian word order differs from English, so a sentence split around values is best written as one `lt()` with placeholders.
- Notices and questions use the shared dialog (`appAlert`, `appConfirm` in `components/app-dialogs.tsx`) instead of the browser's alert / confirm, so their buttons follow the app's language. New code must use them, and every new text must have its Georgian (in the dictionary, `columns.ts` or `ui-texts.ts`).

## Insider Names in Tables
<!-- chat: include; routes: * -->
- Every table shows an insider (one of our companies) by its short name: ICE for შპს აი-სი-ი, ELEVATOR, MEP, ICE-SERVICE, HEAD (decided 2026-12-29). The short name is the Insider Name of that company on the Counteragents page (`counteragents.insider_name`); a company without one is shown by its full name. Queries use `COALESCE(insider_name, name)`. Legal documents (the handover act) keep the full name.
- The Insider column always shows the insider of that row. Until 2026-12-29 Payments, Payments Ledger, Conversions and Waybills showed the user's first Insider View company on every row, so with several companies ticked the column was wrong. A payment shows its project's insider, or its own when it has no project.

## Column Filter Window
<!-- chat: include; routes: * -->
- The filter window that opens from a column's filter icon (every table that has column filters, e.g. Payments Report, Bank Transactions, Waybills) can be resized: drag the grip in its bottom-right corner to make it wider (long values are no longer cut off) and taller (more values in the list). It never grows past the screen and never shrinks below its normal size. The size is the same for every column filter, is remembered in this browser, and a double-click on the grip returns it to normal (added 2026-12-01, AI chat requests №6/7; `components/figma/shared/column-filter-popover.tsx`, browser key `column-filter-popover-size`).

## Ticking Several Rows (Shift)
<!-- chat: include; routes: * -->
- Tick a row's checkbox, hold **Shift** and click another row's checkbox: every row between them is ticked too, as in Excel (added 2026-12-31). Shift+click on a ticked row unticks the range instead. It works in the direction up or down, on the rows shown on the page (filters and sorting apply), and skips rows that cannot be ticked, e.g. already emitted lifts.
- It works in every table with row checkboxes (Payments Report, Handovers and its distribution window, Bank and Cash Transactions, statements, Salary Accruals, Jobs, Waybills, Waybill Items, Services Report, Payment Redistribution, Parsing Rules, suggested lifts) and in the value list of the column filters. Logic: `useShiftSelect`, `lib/use-shift-select.ts`; new row checkboxes must use it.

## AI Chat Requests
<!-- chat: include; routes: /admin/ai-requests -->
- The AI chat button is the round button in the bottom-right corner of every page (moved 2026-12-11 from the top bar, where it covered the ქა / EN switch); its window opens just above it and can still be moved and resized.
- The AI chat button turns a user's rough bug report or idea into a clear request, written in plain language and in the language the user writes in (Georgian or English). It asks short clarifying questions until the request is unambiguous.
- Before anything is saved, the chat shows the final wording and asks the user whether it is ready. Only after the user confirms is it saved; the save API (`POST /api/ai-chat/requests`) refuses requests without `confirmed: true`.
- Saved requests go to the `ai_change_requests` table (migrations `20261125220000_ai_change_requests`, `20261125230000_ai_change_requests_rls`: row level security on, so the public Supabase API cannot read it): requester, page, type (bug, improvement, upgrade), language, title, the final request, the whole conversation, status and an admin note.
- Every new request is emailed to the members of the mailing list chosen for "New AI chat request" on `/admin/mailing-lists` (sender "ICE ERP Requests", link to the request). If the email fails, the request is still saved.
- Admins manage requests on `/admin/ai-requests`: filter by status, read the request and the conversation, copy the request, move it through new → in progress → done or rejected, and leave a note. List and status changes (`GET /api/ai-chat/requests`, `PATCH /api/ai-chat/requests/[id]`) are allowed for admin and system_admin only. Logic: `lib/ai-chat/requests.ts`.

## Project Balance Calculation
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/projects-report -->

### Overview
Project balance is calculated as: `balance = project.value - total_payments`

Where `total_payments` aggregates all financial activity:
1. **Bank Transactions**: Amounts from raw bank account tables (GE65TB..., GE78BG...)
2. **Batch Partitions**: Partitioned amounts from bank_transaction_batches when applicable
3. **Payment Adjustments**: Manual adjustments from payment_adjustments table (NEW: Deployment #351)

### Implementation
Calculated in two API routes using identical UNION ALL patterns:
- **GET /api/projects-v2**: Main endpoint for projects list (preferred)
- **GET /api/projects**: Legacy endpoint, supports single project by uuid param and main list

### Query Structure
<!-- chat: exclude -->
Both routes aggregate in a LEFT JOIN with a complex subquery:
```sql
LEFT JOIN (
  SELECT payment_id, SUM(nominal_amount) as total_payment
  FROM (
    -- Bank transactions (not in batches)
    SELECT cba.payment_id, cba.nominal_amount ...
    UNION ALL
    -- Batch partitions
    SELECT btb.payment_id, (COALESCE(...) * sign) ...
    UNION ALL
    -- Payment adjustments (Deployment #351)
    SELECT pa.payment_id, COALESCE(pa.nominal_amount, pa.amount) ...
    WHERE (pa.is_deleted = false OR pa.is_deleted IS NULL)
  ) combined
  WHERE payment_id IS NOT NULL
  GROUP BY payment_id
) bank_agg ON p.payment_id = bank_agg.payment_id
```

### Payment Adjustments Integration
- **nominal_amount**: Used for face currency conversions (primary amount in payment currency)
- **amount**: Fallback for legacy direct-mode adjustments
- **is_deleted filter**: Non-deleted adjustments only (consistent with payment statements)
- **Deployment #351**: Added UNION ALL clause to include payment_adjustments table

### Design Decisions
- Adjustments use `nominal_amount` column which is always in payment's currency (already converted)
- Falls back to `amount` field for legacy adjustments created before currency conversion mode
- Filter ensures deleted adjustments don't artificially inflate project balances
- Uses ABS() wrapper to normalize sign (both negative and positive flows supported)

## BOG GEL Bank Statement Processing - Three-Stage Approach
<!-- chat: include; routes: /dictionaries/bank-transactions, /bank-transactions/missing-counteragents, /dictionaries/parsing-scheme-rules, /bank-transaction-batches -->

### Consolidated Processing Architecture
All BOG GEL XML import and processing logic is consolidated into `import_bank_xml_data.py`, which implements a three-phase hierarchy:

**Phase 1: Counteragent Identification** (HIGHEST PRIORITY - Cannot be overridden)
- Extract INN from raw data fields based on transaction direction
  - Incoming payment (debit=NULL): Use DocSenderInn
  - Outgoing payment (debit>0): Use DocBenefInn
- Normalize INN (prepend '0' if 10 digits)
- Query counteragents table by INN
- Extract counteragent account from DocCorAcct (primary) or DocSenderAcctNo/DocBenefAcctNo (fallback)

**Phase 2: Parsing Rules Application** (SECOND PRIORITY)
- Query parsing_scheme_rules table for active rules
- Match rules based on parameters (e.g., DocProdGroup='COM')
- If rule counteragent conflicts with Phase 1 counteragent → KEEP Phase 1, flag conflict
- Apply rule parameters: project_uuid, financial_code_uuid, nominal_currency_uuid

**Phase 3: Payment ID Matching** (LOWEST PRIORITY)
- Extract payment_id from DocInformation field (regex patterns)
- Query payments table by payment_id
- If payment counteragent conflicts with Phase 1 counteragent → KEEP Phase 1, flag conflict
- Apply payment parameters only if not already set by Phase 2

### Case Definitions

### Case Definitions

**CASE 1: INN Found + Counteragent Exists**
- INN extracted from DocSenderInn/DocBenefInn based on transaction direction
- Counteragent found in database by normalized INN
- Status: `counteragent_processed=TRUE`, `counteragent_inn` stored
- Action: Ready for Phase 2 (rules) and Phase 3 (payment) processing

**CASE 2: INN Found + Counteragent Missing**
- INN found in raw data but no matching counteragent in database
- Status: `counteragent_processed=FALSE`, `counteragent_inn` stored
- Action: Requires manual counteragent creation before full processing
- Rationale: We have the INN but need to add the counteragent entity to the system

**CASE 3: No INN in Raw Data**
- No INN data available in DocSenderInn or DocBenefInn fields
- Status: `counteragent_processed=FALSE`, `counteragent_inn=NULL`
- Action: Proceed directly to Phase 2 (parsing rules) and Phase 3 (payment_id matching)
- Rationale: Counteragent must be identified through business rules or payment associations

### Hierarchy and Conflict Resolution

The three-phase hierarchy ensures data integrity:

1. **Counteragent is KING**: Once identified in Phase 1, it CANNOT be overridden by Phase 2 (rules) or Phase 3 (payment)
2. **Conflict Detection**: If rule or payment suggests different counteragent → flag conflict, keep Phase 1 counteragent
3. **Complementary Data**: Rules and payments can ADD project_uuid, financial_code_uuid if not conflicting
4. **Fully Processed**: Record is fully processed when all three flags are TRUE: `counteragent_processed`, `parsing_rule_processed`, `payment_id_processed`

### Processing Stages

**Stage 1: XML Parsing and Raw Data Insertion**
- Parse BOG XML bank statements
- Extract all fields from <DETAIL> elements
- Generate UUID from DocKey + EntriesId
- Check for duplicates (DocKey + EntriesId combination)
- Insert into `bog_gel_raw_*` table (Supabase)
- Initialize all processing flags to FALSE

**Stage 2: Dictionary Loading**
- Load counteragents map (INN → counteragent_uuid, name)
- Load parsing_scheme_rules (active rules with parameters)
- Load payments map (payment_id → counteragent, project, financial_code, currency)

**Stage 3: Three-Phase Processing Loop**
- For each raw record:
  * Phase 1: Identify counteragent by INN
  * Phase 2: Match parsing rules (check conflicts)
  * Phase 3: Match payment_id (check conflicts)
  * Generate consolidated record with all gathered data
  * Update raw table processing flags

**Stage 4: Raw Table Flag Updates** (formerly: Consolidated Table Insertion - removed)
- Update `bog_gel_raw_*` table (Supabase) with processing flags
- Mark counteragent_processed, parsing_rule_processed, payment_id_processed
- Set is_processed=TRUE when all three phases complete
- **Note**: consolidated_bank_accounts table has been **removed** (2026-06-06)
  - Raw bank account tables are now the **only** data source
  - No consolidation step needed - raw tables are queried directly

**Stage 5: (Deprecated)** - No longer applicable

### Priority Hierarchy
1. **Counteragent** (FIRST): Identified from INN in raw data - cannot be overridden by rules or payments
2. **Parsing Rules** (SECOND): Must not conflict with counteragent, then apply other parameters
3. **Payment ID** (THIRD): Must not conflict with counteragent, then apply payment parameters

### Statement & Payment ID Constraints
- **Never surface BTC_ batch IDs as `payment_id`** in any statement view (counteragent, payment ID, salary payment ID).
- When a transaction has a BTC_ batch ID, resolve and display the **partition payment IDs** instead, and propagate those IDs into all payment-id-related fields.
- All statement rendering, filtering, and aggregate calculations (including payments report paid sums) must **exclude BTC_ batch IDs** and operate on resolved partition payment IDs.

### Batch Payment ID Resolution (BTC_)
If a deconsolidated row has `payment_id` starting with `BTC_`, it represents a batch and **must be expanded** using `bank_transaction_batches`:
1. Lookup partitions by `raw_record_uuid` (or `raw_record_id_1`/`raw_record_id_2`).
2. Replace the single BTC_ row with **one row per partition** using the partition `payment_id` (or the payment linked by `payment_uuid`).
3. Any UI column or calculation that uses payment IDs must use these resolved partition payment IDs and **never** the BTC_ value.
4. **Single-batch rule:** one raw transaction (`raw_record_uuid`) can belong to **only one** batch ID. Creating a second batch for the same raw transaction is invalid and must be blocked in UI and at the database level.
5. **Minimum partitions rule:** a batch must contain **at least 2 partitions**. Single-partition batches are invalid and must be blocked in UI and at the database level.
6. **Raw BTC guard (DB trigger):** raw tables cannot set `payment_id` to `BTC_%` unless the batch has **≥2 partitions** for the same `raw_record_uuid` (deferrable constraint trigger).
7. **Batch delete cleanup (DB trigger):** when the last partition for a `batch_id` is deleted, the raw tables clear `payment_id` and `parsing_lock` for the linked `raw_record_uuid`.
8. **API/UI validation:** batch creation requires at least 2 partitions; UI blocks save and API returns 400 when `partitions.length < 2`.
9. **Editing a batch** (fixed 2026-12-29): the split window saves the parts in place, so each part keeps its uuid, its job distributions and the batch ID. A part distributed to jobs can be moved to another active income payment of the same project, and its distributions move with it. Its amount or currency cannot be changed, and it cannot be removed, until its job distributions are removed on Handovers; a part of an emitted handover cannot change its payment or amount. Parts sent without their uuid (a page opened before the update, or a list rebuilt from payment IDs) are recognised by payment and amount, then by amount. Before, saving deleted and re-created all parts, so a batch with any distributed part could not be edited ("violates foreign key constraint payments_jobs_batch_partition_uuid_fkey"; found on Nutsubidze). Logic: `lib/bank-transactions/batch-edit.ts` (tested).
10. **Opening one part of a split** (fixed 2026-12-29): on the Counteragent Statement and the Payment Statement the edit window opens the part that was clicked (matched by the part's own number, `batchPartitionId`; the two APIs number rows differently). Before, it always opened the first part of the split, with another amount and payment. The payment, project or financial code of one part is changed with Split into batches in that window; Save refuses it with a message saying so.
11. **Same payment in several parts** (fixed 2026-12-29): in the split window every part can take any active payment of the counteragent, also one another part already has; such a payment is marked "also in another part". Before, it was left out of the other parts' lists, so it could not be selected (found with 8d5349_5e_95ffe2). Deactivated payments are no longer offered; a part that already has one keeps it.
12. **Removing a split** (Deassign batch in the transaction's edit window; message added 2026-12-30): refused while any of its parts is distributed to jobs; the message names those parts and their project. Remove the distributions on Handovers (tick the rows, Remove distributions), then remove the split. A split with a part in an emitted handover cannot be removed. Before, the database refused it and the window said only "Failed to delete batch".
13. **Splitting a distributed transaction** is refused (added 2026-12-30, on every page): its job distributions belong to the whole transaction and would belong to none of the parts. Remove them on Handovers first (Remove distributions), split, then distribute the parts; when the handover is emitted they cannot be removed, so neither can it be split.

### Fully Processed Definition
A record is considered fully processed when ALL three flags are TRUE:
- `counteragent_processed=TRUE`
- `parsing_rule_processed=TRUE`
- `payment_id_processed=TRUE`

Or equivalently: `is_processed=TRUE` (derived from all three flags)

### Correction Date Rules
- `correction_date` must never equal `transaction_date`. UI clears same-day values and the database enforces this via triggers.

### Raw Table Columns
- `counteragent_processed`: Counteragent identified from INN
- `counteragent_inn`: INN value found in raw data (may not exist in counteragents table)
- `parsing_rule_processed`: Matched against parsing scheme rules
- `payment_id_processed`: Matched against payment_id
- `is_processed`: TRUE when all three stages complete

### Nightly BOG Import (cron)
<!-- chat: exclude -->
- `/api/cron/bog-import-last-3-days` runs at `0 0 * * *` UTC (04:00 Tbilisi). It asks BOG for each day's statement of every BOG account from `BOG_CRON_LOOKBACK_DAYS` days back (production: 7, so a day missed one night is caught up the next) to yesterday (Tbilisi). Transactions BOG has not booked yet (no `EntryPDate`) are left out and taken by a later run. An account whose company has no BOG API credentials (no entry for its insider in `BOG_CREDENTIALS_MAP`, and no general BOG client or access token) is skipped without asking BOG (decided 2026-12-09): one `[CRON] ⏭️ … skipped` line per account, listed in the summary as `skippedNoCredentials`, and not counted as a failure. Before, ELEVATOR's GE21BG… failed every night with "BOG credentials are missing". Production has credentials for ICE only (checked 2026-12-09), so ELEVATOR's and MEP's accounts are skipped until their entries are added; once they are, the 7-day lookback catches up and older days need a manual statement upload.
- Logging (changed 2026-12-08): Vercel keeps only the first 256 log lines of a run, and the import library printed about 40 lines per day, so the end of each run and any failure never reached the logs (found when 7 December 2026's 42 transactions were not imported and the log stopped after 5 December). The job now runs `processBOGGELDeconsolidated` with `{ quiet: true }` (its warnings and errors still print) and logs: `[CRON] BOG import start`, one line per account and day (in statement, new, already imported, not booked yet, missing NBG rates; `console.warn` when something was left out), `console.error` for every failure (BOG API status with correlationId, import errors with the first lines of the stack), a warning when yesterday's statement is empty, and one `[CRON] SUMMARY {json}` line at the end (`console.error` when anything failed). It stops starting statements 40 s before `maxDuration` and logs which account-days were left for the next run. `processBOGGELDeconsolidated` returns these counts (`BogImportResult`); other callers are unchanged. Tests: `route.test.ts` next to the route.
- Reading the logs: `npx vercel@latest logs -e production --since <ISO> --until <ISO> -q 'requestPath:"/api/cron/bog-import-last-3-days"'` (the installed CLI only streams live logs).

### Scripts
<!-- chat: exclude -->
- `import_bank_xml_data.py`: ✅ **PRODUCTION READY** - Comprehensive script that consolidates ALL processing logic:
  * Account identification from XML (aligned with working JS implementation)
  * XML parsing and raw data insertion
  * Three-phase processing with hierarchy (Counteragent → Rules → Payment)
  * Consolidated table insertion (LOCAL database)
  * Conflict detection and reporting
  * Batch operations with performance optimization
  * Detailed logging with step timing and ETA
  * **CLI Modes**:
    - `python import_bank_xml_data.py import <xml_file>` - Parse XML and process
    - `python import_bank_xml_data.py backparse [--account-uuid UUID] [--batch-id ID] [--clear]` - Reprocess existing raw data (LOCAL only)
  
**Supporting Scripts**:
- `test_account_extraction.py`: Test suite validating account extraction logic (7/7 tests passing)
- `COMPARISON_JS_VS_PYTHON.md`: Detailed comparison showing alignment with JavaScript implementation

**Re Scripts** (proven working logic, used as reference):
- `scripts/process-bog-gel-counteragents-first.js`: Original three-stage processor (Python implementation now matches this)
- `scripts/parse-bog-gel-comprehensive.js`: Original comprehensive parser (Python implementation now matches this)

## Bank Transactions API Filters
<!-- chat: include; routes: /dictionaries/bank-transactions -->
- `GET /api/bank-transactions` supports `project_uuid` or `projectUuid` for server-side filtering. Conversion entries are filtered by `project_uuid`, and balance records are omitted when a project filter is set.
- Bank transaction edit dialogs request real salary accrual payment IDs with `includeSalary=true&projectionMonths=0`; generated future salary projections remain non-bindable.

## Payments Report Attachment Targeting
<!-- chat: include; routes: /dictionaries/payments-report -->
- In the payments report attachment dialog (`PaymentAttachments`), **Attach to Project** must call project attachment APIs (`/api/projects/attachments/upload` + `/api/projects/attachments/confirm`) so links are created under `owner_table='projects'` only.
- The number next to a payment's paperclip (Payments, Payments Report, Handovers) counts the payment's own files, and a green +N after it the files of its project, e.g. "0 +5" (decided 2026-12-29: first both were added up, so every payment of Nutsubidze showed 8 while having none; then the project's files were left out, and its contract looked missing). Payments of a project without files show the first number only. The window still lists the project's files in a separate section, where they can be viewed, downloaded and edited but not deleted: a project's file is shared by all its payments, so it is deleted in the project's attachments window. On the Services Report the paperclip adds the payment's own files and the project's files, each counted once.
- **Attach to Payment** must keep using payment attachment APIs and may add an optional secondary project link via `linkedProjectUuid`.
- Ledger auto-create prompt applies to payment-target uploads only; project-target uploads must not create ledger entries automatically.
- Payment options are scoped to the transaction counteragent and bank-account insider. Project insider is authoritative for normal payments (`projects.insider_uuid`, falling back to `payments.insider_uuid`); inactive payments are included only when they are the transaction's currently bound payment ID.
- `/api/bank-transactions/[id]` resolves normal `payments` IDs first, then existing `salary_accruals.payment_id` IDs with salary counteragent/financial-code/currency metadata.
- Auto-attach certificates (project attachment dialog): each uploaded lift inspection certificate is read (OCR), its lift number is matched to the Factory No of the project's jobs, and the file is attached to that job with the certificate number and issue date. The lift number is what follows the word ლიფტი after №, N, No or #, may contain spaces ("N K6NC 0409" = factory number K6NC0409), and must contain a digit; spaces, dashes and slashes do not matter when matching, and Cyrillic letters that look like Latin ones (С, К, Е…) count as the Latin ones. A file is skipped, with the reason, when no number is found, or when no job or several jobs match, so fill Factory No on the jobs first. Logic: `lib/handovers/certificate-fields.ts` (tested). Fixed 2026-12-28: "N" alone was not accepted and reading stopped at a space, so the maker's name was taken as the number (OTIS on four Nutsubidze certificates) and nothing matched.
- Auto-attach does not save a certificate twice (added 2026-12-29; `POST /api/jobs/attachments/reuse`, `lib/handovers/existing-certificate.ts`, tested). When the lift already has the same file, or a document of the same type with the same number, the file is skipped ("already attached"). When the project holds the same file (name and size) but no lift does, that copy is linked to the lift instead of uploading a new one. Removing a certificate from a lift leaves its copy in the project's attachments; delete it there too if it is not needed. Found on Nutsubidze: auto-attach was run twice, the first copies were removed from the lifts only, and the project showed all four certificates twice.
- Viewing an attachment (payment, project and job attachment dialogs) opens `/api/attachments/{attachment uuid}/open`, which signs a fresh storage link on every load (valid 6 hours) and shows PDFs, images and text in a full-window frame; other files go straight to a fresh download link. The file comes directly from storage, so large files work. Before 2026-11-27 the tab held a signed link valid for 1 hour, so reloading or restoring the tab later showed `"exp" claim timestamp check failed`.

## Bank Transactions Data Architecture
<!-- chat: include; routes: /dictionaries/bank-transactions, /bank-transaction-batches, /dictionaries/salary-accruals, /handovers -->

**PRIMARY DATA SOURCE**: Raw bank account tables (e.g., `GE65TB7856036050100002_TBC_GEL`, `GE78BG0000000893486000_BOG_GEL`, etc.) are the **active** source of truth for all bank transactions.

**REMOVED TABLE**: `consolidated_bank_accounts` was **permanently removed** from Supabase on 2026-06-06. This table is obsolete and no longer exists in the database schema or codebase.

### API Data Flow
- `/api/bank-transactions` queries raw tables via UNION across all bank accounts (see `SOURCE_TABLES` in route.ts)
- Each raw table has a unique offset to generate synthetic IDs
- Returns `raw_record_uuid` from the source raw table
- Batch transactions are resolved from `bank_transaction_batches` table
- Keep `SOURCE_TABLES` in sync with `app/api/bank-transactions/[id]/route.ts` (allowed tables + synthetic offsets) and mirror new tables in `app/api/bank-transactions/raw-record/[uuid]/route.ts` and `app/api/bank-transactions/parsing-lock/{route.ts,[id]/route.ts}`; mismatches break edit/payment binding for newly added accounts.
- Adding a BOG account (decided 2026-12-08, first used for MEP's GE02BG0000000611652025 GEL, migration `20261208160000_bog_raw_table_ge02_mep`): the account row is made on the Bank Accounts page; its raw table `{IBAN}_BOG_{CURRENCY}` is created by a migration as a copy of `GE78BG0000000893486000_BOG_GEL` (LIKE … INCLUDING DEFAULTS INCLUDING CONSTRAINTS) with **its own** id sequence (earlier copies such as GE21BG… share another table's sequence), a primary key on id, the GE78 indexes, the three triggers (`sync_transaction_project_from_payment`, `trg_recompute_bank_account_balance_periods_from_raw`, `enforce_correction_date_not_equal_transaction`) and row level security; the migration sets `bank_accounts.raw_table_name`. Then add the table to the five routes below with the next free synthetic offset (GE02BG… = 1,060,000,000,000; offsets must stay below the batch offset 2,000,000,000,000). The nightly BOG import picks the account up by itself (it lists every account of the BOG bank and writes to `raw_table_name`); it imports the last 7 days, so older history needs a backfill. The API credential is looked up by the account's insider in `BOG_CREDENTIALS_MAP`, falling back to the general BOG client; production has no general client, so a new company's account is skipped by the nightly import until its entry is added to the map.
- `GE43BG0000000609494201_BOG_USD` (offset 1,070,000,000,000) and `_BOG_GEL` (1,080,000,000,000) had tables and accounts since May 2026 but were missing from the routes, so Bank Transactions did not show their 17 transactions; added 2026-12-08.
- `GE91BG0000000611354670_BOG_GEL` (ELEVATOR's second BOG GEL account; offset 1,090,000,000,000, migration `20261229120000_bog_raw_table_ge91_elevator`) was added 2026-12-29. The account had been saved on the Bank Accounts page with this table name before the table existed, and until it was created (about 12:46 to the same afternoon) the Payments Report showed 0 paid from the bank on every payment of every company, because the report reads the tables of all active accounts in one query. Since then `getSourceTables` (`lib/source-tables.ts`, tested) leaves out an account whose table does not exist and logs it, so only that account is missing.
- Some newly created BOG raw tables may not have a physical `bank_account_uuid` column; statement/bank-transaction unions must derive it from `bank_accounts.raw_table_name` instead of selecting `table.bank_account_uuid` directly.
- Do not run per-bank-account Prisma/DB queries in `Promise.all`; local PgBouncer-compatible pools may provide only one connection. Process account metadata/balance checks sequentially and load base account rows before optional balance enrichment.

### Edit Window Loading
- The transaction edit window (Bank Transactions, Cash Transactions, the statements, Handovers) opened in 11-17 seconds; made faster 2026-12-30 by loading only what it shows.
- `GET /api/bank-transactions?recordUuid=` / `?rawRecordUuid=` returns only that transaction (the parts of its split, or its conversion entries), without balance records and currency summaries. Before, it read every other transaction for the account balances and returned all conversions.
- `GET /api/projects?dropdown=true` returns only `project_uuid`, `project_index` and `project_name`, without balances. Projects, financial codes and currencies are asked for once per page, not again when the window opens.
- "Only due" needs the Payments Report, the slowest part: it is loaded after the form is shown and only for the transaction's counteragent (`GET /api/payments-report?counteragentUuid=`, `lib/payments/due-payment-ids.ts`). Until it arrives, all payments are listed. The project's jobs are loaded in the background too.

### Salary Accrual Month Filtering
- Normalize every loaded salary accrual `salary_month` to `YYYY-MM-01` before table filtering.
- Rationale: API/projected rows can mix date-only and ISO timestamp formats, which otherwise makes facet equality drop valid records for the selected month.

### Job Distribution Linkage
- `payments_jobs` table links distributions to bank transactions via `raw_record_uuid` or `batch_partition_uuid`
- `raw_record_uuid` references the UUID from raw bank account tables (NOT consolidated_bank_accounts)
- When verifying distribution integrity, always check raw tables (e.g., `GE65TB7856036050100002_TBC_GEL`) not consolidated table
- The `/api/payments-jobs/auto-distribute` endpoint receives `raw_record_uuid` from bank transaction UI and stores it in `payments_jobs` records

### Investigation Guidelines
<!-- chat: exclude -->
- **NEVER** search `consolidated_bank_accounts` to verify `raw_record_uuid` references
- **ALWAYS** search the specific raw table (e.g., `GE65TB7856036050100002_TBC_GEL`) or use `/api/bank-transactions`
- Check `app/api/bank-transactions/route.ts` for the list of active source tables
- Each bank account has its own table with naming pattern: `{IBAN}_{BANK}_{CURRENCY}`

### Transaction-Payment Sync (PATCH and Bulk-Bind)
When a payment is assigned to a bank transaction via `PATCH /api/bank-transactions/[id]` or `PATCH /api/bank-transactions/bulk-bind`:
- **Automatic sync from payment:**
  - `nominal_currency_uuid` is set to the payment's `currency_uuid`
  - `exchange_rate` and `nominal_amount` are recalculated based on the new currency
  - **NEW (2026-06-10)**: `project_uuid` is synced from the payment's `project_uuid` (unless explicitly overridden in request)
  - **NEW (2026-06-10)**: `financial_code_uuid` is synced from the payment's `financial_code_uuid` (unless explicitly overridden in request)
  - `counteragent_uuid` is auto-assigned from payment if transaction has no counteragent yet
  - `parsing_lock` is set to `true` to prevent re-processing
- **Salary payment IDs** (e.g. `NP_…_PRL122026`) are found in Salary Accruals when they are not ordinary payments, both when editing one transaction and in bulk edit on the Counteragent Statement (`findBindablePayment`, `lib/bank-transactions/bindable-payment.ts`). Fixed 2026-12-28: bulk edit looked only in payments and refused them with "Payment not found". A salary has no project, so binding to it clears the transaction's project. Bulk edit no longer offers projected future salary months: a month can be bound once its salary accrual exists.
- **Salary financial code** (fixed 2026-12-28, migration `20261228120000_salary_transaction_financial_code`): a transaction bound to a salary payment ID takes the financial code of its salary accrual. Before, the database trigger `sync_transaction_project_from_payment` looked only in payments and emptied the code of every salary transaction; 396 of them (386 BOG GEL, 10 TBC GEL) were filled from their accruals the same day (AuditLog 12308 and 12309).
- **When payment is cleared:**
  - All above fields are reset: `project_uuid`, `financial_code_uuid`, `nominal_currency_uuid` revert to defaults
  - `parsing_lock` is set to `false`
- **Rationale**: Handovers job distribution grid filters by `project_uuid` and income `financial_code_uuid`. Without this sync, manually editing a transaction with an existing payment would orphan it from the handovers view.

- **Distributed transactions** (added 2026-12-30): the payment of a transaction that is distributed to jobs cannot be changed or cleared (edit window, Deassign counteragent, bulk Assign Payment ID); the message asks to remove its job distributions on Handovers first. Before, the distributions stayed on the old payment. In a bulk change one such transaction refuses the whole change. A part of a split is changed in Split into batches, where its distributions can follow it (see Editing a batch). Logic: `lib/bank-transactions/distributed.ts`.

### Nominal Amount Conversion
- The nominal amount is the account amount converted to the nominal (payment) currency at the NBG rate of the rate date: the correction date if set, otherwise the transaction date; the rate row of that date, else the latest earlier one. GEL account → X: amount ÷ rate(X); X account → GEL: amount × rate(X); X → Y: amount × rate(X) ÷ rate(Y). Same currency: nominal = amount.
- Foreign → foreign (e.g. a EUR account paying a USD payment) multiplies by rate(X) ÷ rate(Y) in every path (edit, bulk bind, payment redistribution FIFO / optimize, import). Before 2026-12-01 the first four divided by it, so such amounts came out inverted.
- Bulk bind uses the rate in force on the date (the latest row on or before it) and refuses the binding when there is none; it never saves the account amount as an unconverted nominal.
- The import loads all rates in date order (paging without an order skipped dates) and falls back up to 31 days to the latest earlier rate; if there is still none it logs an error, because the amount is then left unconverted.
- Audit 2026-12-01 (all 67,530 transactions with a nominal currency): 132 mismatches, corrected the same day with one AuditLog entry each (user `audit-fix-2026-12-01`); none were in job distributions or batches. 20 GEL → USD transactions of 18–25 Nov 2026 were unconverted (about 23,445 USD too much), 2 EUR → USD were inverted, 37 used a neighbouring day's rate (small differences), and 73 USD-payment transactions were labelled GEL while their nominal amount was already in USD (only the currency changed). A re-run found 0 mismatches.

## Cash Ledger
<!-- chat: include; routes: /dictionaries/cash-transactions, /dictionaries/bank-transactions, /dictionaries/payments-report -->
Added 2026-12-29 (migration `20261230120000_cash_transactions`, table `cash_transactions`). Logic: `lib/cash/`; API `/api/cash-transactions`; page `/dictionaries/cash-transactions`, components `components/cash/`.
- A cash transaction works like a bank transaction, but belongs to an **employee** (a counteragent marked as an employee, current or former) instead of a bank account, and to one of our companies. Minus = the employee paid cash out, plus = the employee received cash. Everyone who can use Bank Transactions can use it. The list and balances follow Insider View.
- **Counted everywhere bank transactions are**: Payments Report, Payment and Counteragent Statements (the account column shows "Cash: employee"), Projects and Services Reports, project balances, Salary Accruals and Salary Report, Handovers job distributions, payment redistribution. Binding to a payment, bulk Assign Payment ID, splitting into a batch, correction date and the NBG conversion to the payment's currency work the same way (in the row: Edit transaction).
- **Adding**: Add cash (date, company, employee, amount, currency, optional counteragent, payment ID, texts), or Upload Excel: download the template (its Lists sheet has the accepted names), fill it and upload it. Every row is checked first; rows with errors are listed with the reason and are not saved, and rows already in the ledger are left out unless "Save these again too" is ticked. At most 2,000 rows per file. A date in the future, a payment of another company or counteragent, and a missing NBG rate are refused.
- **Edit cash details** (the hand icon in a row) changes the date, company, employee, amount, currency, counteragent and texts. The amount, currency, date, company or counteragent of a transaction that is split or distributed to jobs cannot be changed, and it cannot be deleted, until the batch or the job distributions are removed (also refused by the database for amount, currency and deleting).
- **Cash from the bank** (decided 2026-12-29: a person links it, nothing is guessed): on Bank Transactions, the hand icon of a row marks that transaction as cash given to an employee (money out of the bank) or returned by one (money in); the opposite amount is added to the employee's cash. The entry is never bound to a payment, so the money counts once, on the bank side. A filled icon means it is linked; click it to see to whom or to remove the link. Split transactions and currency conversions cannot be linked.
- **Cash held by employees**: received, paid out and balance per employee, company and currency, over all dates whatever the date filter is. Red = more paid out than received.
- For developers: `getSourceTables()` returns `cash_transactions` last, when the table exists; a query limited to insiders must read it through `transactionSource()` (`lib/cash/constants.ts`), because cash of all companies is in one table. Its synthetic id offset is 1,900,000,000,000 in both numbering schemes. Its columns have the raw bank tables' names and types. Routes with their own table lists (projects, projects-v2, payment redistribution, the bank transaction edit routes) name it directly, so the migration must be applied before that code is deployed.

## Bundle Payments Without a Value
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/payments, /dictionaries/payments-report, /handovers -->
- A project with a bundle financial code (e.g. 1.1.1, lift sales income) has one payment per stage (1.1.1.1, 1.1.1.2…). A stage without a value (no accrual or order in the ledger) is **inactive**, so it is not shown in the Payments Report, on Handovers or in payment lists. As soon as the project's bundle distribution gives the stage a value above 0, its payment becomes active, with the same payment ID, and shows there (decided 2026-12-31).
- A stage without a value that already has money (a bank or cash transaction, a part of a split or an adjustment) stays active, so the money is never hidden. To bind a received payment to a stage without a value, give the stage a value on the project first.
- The rule is applied each time a project is saved, and after the nightly BOG import when it added transactions. Logic: `syncBundlePaymentActivity`, `lib/projects/bundle-activity.ts` (tested); every change is in the audit log (table payments).

## Project Financial Code Change: Bundle Cleanup
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/bank-transactions -->
- When a project's financial code changes from a bundle code to a non-bundle code (`PATCH /api/projects`), the app first asks for confirmation, listing the bundle payments, the number of ledger entries and the number of bank transactions bound to them.
- After confirmation it deletes those payments' ledger entries, deactivates the bundle payments and unbinds every bank transaction bound to them (`unbindTransactionsFromPaymentIds`, `lib/bank-transactions/unbind-payment-ids.ts`), the same way as clearing the payment by hand: payment ID, project and financial code cleared, nominal amount back to the account currency, parsing lock released. Each bank table gets one audit entry listing the unbound transactions and their old payment IDs.
- No bank transaction may stay bound to a deactivated bundle payment. Before 2026-11-27 the unbinding step was missing (it had been removed together with the old consolidated table), so transactions kept their old payment IDs.

## Project Value Scaling
<!-- chat: include; routes: /dictionaries/projects, /dictionaries/payments-ledger -->
- When a project's `value` changes via the Projects API update routes, the system proportionally scales the related **auto-managed** `payments_ledger` rows (accrual + order) by `scaleFactor = newValue / oldValue`.
- Selection rules for payments to scale:
  - Always include `payments.is_project_derived = true` (main project payment) and `payments.is_bundle_payment = true` (bundle child payments).
  - Legacy fallback: also include payments for the project's financial code and its active bundle-child financial codes when they look auto-managed (`job_uuid IS NULL`, `income_tax = false`, `waybill_derived = false`).
- Only non-deleted, unconfirmed ledger rows are scaled by default; UI/API can optionally deconfirm first when explicitly requested.

## RS.ge Waybill Sync
<!-- chat: include; routes: /dictionaries/waybills, /dictionaries/waybill-items, /dictionaries/inventories, /dictionaries/dimensions, /dictionaries/rs-unit-dimension-map -->

### Architecture Overview
Buyer waybills are fetched from the RS.ge SOAP API (`WaybillService.asmx`) and written to a single table:
- **`rs_waybills_in_api`** — single source of truth; user-editable fields (project, financial code, corresponding account) start NULL and are set exclusively via UI, never overwritten by sync.

The legacy `rs_waybills_in` table is no longer written to by any code path.

### Multi-Insider Credential Map
<!-- chat: exclude -->
All RS.ge credentials are stored in `RS_CREDENTIALS_MAP` (JSON array in `.env.local` and Vercel env):
```json
[{"INSIDER_UUID":"...","RS_API_SU":"iceapi:XXXXXXXXX","RS_API_SP":"..."}]
```
Add one object per insider/company. Parsed by `getRsCredentialsMap()` in `lib/integrations/rsge/client.ts`. Both cron routes and the manual sync endpoint read exclusively from this map — there are no separate `RS_API_SU`/`RS_API_SP` fallback vars.

### VAT Lock Rule
`vat` (counteragent VAT payer status) is a **point-in-time snapshot** captured at first import via `is_vat_payer_tin` SOAP call:
- **CREATE**: `vat` is stored from the live API response.
- **UPDATE**: `vat` is explicitly excluded from all update payloads — the original value is preserved forever.
- This applies to `rs_waybills_in_api`.

### Date Filter
The API filter used is `create_date_s / create_date_e` (matches the portal's **Activation Period** filter). `begin_date_s/e` (transport start date) is NOT used — it returns `-1064` when no waybills have a BEGIN_DATE in range.

### Scheduled Cron Jobs (vercel.json)
| Route | Schedule (UTC) | Tbilisi equivalent | Purpose |
|---|---|---|---|
| `/api/cron/waybills-today` | `0 4-16 * * *` | Hourly 08:00–20:00 | Sync today's waybills + items for all insiders (maxDuration 120 s) |
| `/api/cron/waybills-quarterly` | `0 0 * * *` | 04:00 daily | Re-sync last 3 months waybills + items, catch corrections (maxDuration 600 s) |

Both routes loop over every entry in `RS_CREDENTIALS_MAP`, call `runWaybillSync` then `runWaybillItemsSync` per insider, and return aggregated totals + per-insider breakdown. Individual insider errors are caught and surfaced without aborting the loop.

### Shared Sync Library
<!-- chat: exclude -->
`lib/waybills/run-waybill-sync.ts` — exported `runWaybillSync(credentials, dateFrom, dateTo, options?)`:
- `options.insiderUuid` — if provided, used directly; otherwise falls back to `getRequiredInsider()` (used by the manual sync route for backward compat).
- `options.statuses`, `options.itypes` — passed through to the SOAP call.
- Returns `{ imported, updated, sync_batch_id, message? }`.

`lib/waybills/run-waybill-items-sync.ts` — exported `runWaybillItemsSync(credentials, dateFrom, dateTo, options)`:
- `options.insiderUuid` — required; items are scoped to this insider.
- Calls `getBuyerWaybillGoodsList` (same date range as waybill sync); batches by month when range spans multiple months.
- Skips waybills that already have items in `rs_waybills_in_items` to preserve user-assigned fields (`project_uuid`, `financial_code_uuid`, `corresponding_account`).
- Must be called **after** `runWaybillSync` so waybill records already exist in `rs_waybills_in_api`.
- Returns `{ items_inserted, items_skipped, items_errors }`.

### Manual Sync Endpoint
<!-- chat: exclude -->
`POST /api/waybills/sync` — accepts `{ begin_date?, end_date?, statuses?, itypes?, raw? }`:
- Uses the **first** entry in `RS_CREDENTIALS_MAP` (no `insiderUuid` passed → falls back to `getRequiredInsider()`).
- `raw: true` mode fetches and parses XML without writing to DB (field inspection).
- Default date range: last 30 days.

### Data Gaps & Known Constraints
- Waybills with `create_date = null` in RS.ge are **invisible** to the `create_date_s/e` filter. Such records must be inserted manually via the CSV import route (`/api/waybills/import`), which only accepts records with a non-null `rs_id`.
- `rs_waybills_in_api` is unique on `rs_id` (non-nullable). The legacy `rs_waybills_in` table still exists in the DB but is no longer used.

### Unit Handling (Official RS.ge unit IDs)
The official unit list is fetched via `get_waybill_units` SOAP method. Verified IDs (only 14 exist):
```
1=ც(ცალი)  2=კგ  3=გ(გრამი)  4=ლ(ლიტრი)  5=ტ(ტონა)
7=სმ(სანტიმეტრი)  8=მ(მეტრი)  9=კმ(კილომეტრი)
10=კვ.სმ  11=კვ.მ  12=მ³  13=მლ(მილილიტრი)  14=შეკვ(შეკვრა)  99=სხვ(custom)
```
- **ID=99 = სხვა (custom)**: `UNIT_TXT` in `get_waybill` response is the actual unit name. The bulk method `get_buyer_waybilll_goods_list` does **NOT** return `UNIT_TXT` — only `UNIT_ID`.
- **Backfill endpoint**: `POST /api/waybills/backfill-unit-txt` calls `get_waybill(rs_id)` for waybills with unit_id=99 items and updates the `unit` column with the real UNIT_TXT. Supports `?limit=N&offset=N&dry_run=true`.
- **SOAP functions in `lib/integrations/rsge/client.ts`**:
  - `getBuyerWaybillsXml` → `get_buyer_waybills` (documented, returns waybill list incl. IS_CONFIRMED)
  - `getBuyerWaybillGoodsList` → `get_buyer_waybilll_goods_list` (undocumented bulk, no UNIT_TXT)
  - `getWaybill(su, sp, waybillId)` → `get_waybill` (per-waybill with full goods + UNIT_TXT)
  - `batchIsVatPayerTin` → `is_vat_payer_tin`
- **IDs that do NOT exist** in the official list: 6, 15, 16, 17, 18, 19. Any items or dimension-map entries with these phantom IDs are data errors from a previously incorrect hardcoded map.

## Waybill-Derived Payments
<!-- chat: include; routes: /dictionaries/waybills, /dictionaries/waybill-items, /dictionaries/payments, /dictionaries/payments-ledger -->

### Waybill Check Column
- `rs_waybills_in_api` check state is computed as `project_uuid OR financial_code_uuid OR corresponding_account`; expose it as boolean `check` from `/api/waybills` for correct Yes/No facet values and filtering.
- In `/api/waybill-items`, `waybill_no` is an item-level column; only `waybill_*` header columns such as `waybill_activation_time` sort through the `waybill` relation. Rewriting `waybill_no` as `waybill.no` causes Prisma validation failure and HTTP 500.
- Waybill Items renders `inventory_name` as `Internal # | Group | Dimension | Name`; facet and advanced filters must resolve this composite label back to inventory UUIDs.
- `suggested_inventory_name` uses the same label and is filterable too: `INVENTORY_LABEL_COLUMNS` in `/api/waybill-items` maps each label column to its UUID column (`inventory_uuid`, `suggested_inventory_uuid`) for facet values, facet filters (including blank / non-blank) and advanced text filters.
- Waybill Items inventory suggestions (migration `20261124120000_waybill_items_inventory_suggestions`): the `trg_waybill_items_inventory_match` BEFORE INSERT trigger fills `suggested_inventory_uuid`, `inventory_match_method`, `inventory_match_score` and `inventory_match_status` for every new item from any insert path (RS.ge sync, backfills, manual POST). Steps 1 (exact) and 2 (history) are auto-confirmed (decided 2026-11-25, migration `20261125240000_waybill_items_auto_confirm`): the trigger also sets `inventory_uuid` to the suggestion with status `auto`, on insert and when a unit remap redoes the suggestion; the pending exact/history suggestions at that time (2,328) were bound the same way. Steps 3-5 (fuzzy, LLM, expanded) stay suggest only; a person confirms them via the Suggested Inventory column or `POST /api/waybill-items/confirm-suggestion` (`{ ids }`, only rows still `suggested`).
  - Matching order per insider, on names normalised by `waybill_norm_name()` (trim, collapse spaces, lowercase): 1) exact inventory name, preferring the single active match (duplicates fall through); 2) the same goods name bound before, taking the most recent binding by `inventory_matched_at`; 3) trigram similarity on active inventories with the same numeric tokens (`waybill_name_numbers()`, so "1/2" never matches "1 1/2"), at least 0.6 and 0.1 ahead of the runner-up. Every step (and the LLM step) only considers inventories whose dimension equals the item's; an item without a dimension gets no suggestion.
  - Measured before rollout on recent data: exact agreed with people's bindings 91% of the time, fuzzy 81% with the numeric guard (62% without it).
  - Statuses: `suggested`, `auto` (bound automatically from an exact or history match; clearing it returns the row to `suggested`), `confirmed` (bound to the suggestion by a person), `manual` (bound to anything else), `none`, `legacy` (rows that existed before the migration; they get no suggestion until a backfill is explicitly requested), `declined` (added 2026-11-27, migration `20261127120000_waybill_items_declined_suggestions`: a person declined the suggestion via the ✗ button or `POST /api/waybill-items/decline-suggestion` (`{ ids }`, only unbound rows still `suggested`, identical pending suggestions declined together like confirming). The suggestion is cleared (the audit log keeps which inventory was declined) and the item gets no automatic suggestion again: unit remaps and the LLM steps only look at `suggested` / `none` items; binding it from the Inventory picker makes it `manual`).
  - Suggested Inventory shows a suggestion only while the item is unbound (decided 2026-11-27): `/api/waybill-items` returns an empty `suggested_inventory_name` and null `suggested_inventory_uuid` for bound items (`confirmed`, `auto`, `manual`), and its filter and value list treat them as blank. The stored `suggested_inventory_uuid` is kept, because clearing an `auto` binding returns the row to `suggested`.
  - Identical suggestions: pending rows with the same insider, `waybill_norm_name(goods_name)` and `suggested_inventory_uuid` form a group. `/api/waybill-items` returns `suggestion_group_count` for suggested rows (shown as ×N), and confirming any row of a group confirms the whole group in one statement; the UI asks first when more items than selected will be confirmed. Index: `idx_waybill_items_suggestion_groups` (migration `20261124200000_waybill_items_suggestion_groups_index`).
  - Step 4 (LLM, `lib/waybills/llm-inventory-match.ts`, migration `20261124180000_waybill_items_llm_suggestions`): the `/api/cron/waybill-items-llm-match` cron (`30 4-16 * * *`, after the waybill sync) takes items still at `none`, unbound and with `inventory_llm_checked_at IS NULL`, offers Claude Haiku 5.5 up to 15 candidates (top trigram inventory names plus earlier bound goods lines as evidence), and stores the pick as a `suggested` row with method `llm` and the model's confidence as score when confidence >= 0.7. The model returns a candidate number, never a UUID. Policy (decided 2026-11-24): exact product only. Candidates come from three sources: the top trigram inventory names, earlier bound goods lines, and (since 2026-11-25) the most similar inventories carrying every size number of the goods line, so a differently worded inventory with the right size is not crowded out by other sizes of a similar name. Size numbers (`sizeNumbers`) leave out article codes (tokens starting with 2+ Latin letters and a digit, or holding a 5+ digit number), percentages and, since 2026-11-26, standard numbers (DIN / ISO / GOST / EN, "DIN 934"), a leading catalogue code ("2.11-"), short codes and grades in brackets ("(1C)", "(A/1)") and package weights ("25კგ"); the prompt tells the model the same. Before this, "ქანჩი M 10 მმ DIN 934" marked the right "ქანჩი M10" as another size (measured 2026-11-26 on 300 legacy bindings: the person's inventory reached the candidates 71% of the time, but the model picked it in only 36% of those cases). Read-only measurements: `scripts/eval-shortlist-recall.ts` (people's bindings, the goods name treated as new via `loadLlmCandidates(..., excludeSameGoodsName)`) and `scripts/eval-unsuggested-rerun.ts` (dry run on items still without a suggestion). A candidate is dropped before the model sees it (`numbersConflict`) when it has numbers but lacks a size the goods line states; it may add numbers the goods line omits ("16MM" fits "16*150მმ"), and a candidate without numbers is left to the model. The prompt rejects other sizes, types and materials. People often bind hard lines to the same kind of item in another size; step 4 deliberately does not copy that. Measured on a fixed 120-item sample at effort `low`: 29 suggestions at confidence >= 0.7, 62% agreeing with people's bindings (most disagreements are those other-size bindings); `medium` effort gave no gain. Every item is sent once (`inventory_llm_checked_at`); auth failures stop the run, rate limits and server errors leave the item queued. Needs `ANTHROPIC_API_KEY`. Accuracy test: `scripts/eval-llm-inventory-match.ts`.
  - Step 5 (expanded, added 2026-11-25; migration `20261125180000_waybill_items_expanded_suggestions`): the same model call also answers a closest pick, used only when there is no exact pick: the same kind of item (type and material) in the nearest size or variant, stored as `suggested` with method `expanded` and shown with a ≈ marker in Suggested Inventory. Candidates lacking a size of the goods line are kept for step 5 but labelled "other size" to the model; the code downgrades an "exact" pick that lacks a size to step 5, so step 4 stays exact. Both steps need confidence >= 0.7 (`LLM_MIN_CONFIDENCE`, `EXPANDED_MIN_CONFIDENCE`). Measured on the fixed 120-item sample at effort `low`: step 4 29 suggestions (69% agree with people's bindings), step 5 15 (47%), 44 in total (was 29). Step 5 exists because about 58% of people's bindings that steps 1-3 miss go to another size of the same item.
  - Step 6 (same kind, added 2026-12-11 on request; migration `20261211120000_waybill_items_kind_suggestions`, `lib/waybills/llm-kind-match.ts`): people often book a line to the inventory of the same kind of item in another size, brand or model (one inventory per kind), which steps 4-5 refuse on purpose. Every active inventory has a kind (`inventories.kind`, a short English noun phrase such as "drill bit" or "elbow fitting", labelled by Claude Haiku 5.5; new inventories are labelled at the start of each step 6 run). A goods line steps 4-5 left at `none` gets 1-3 kinds chosen from its company's kinds, the candidates are up to 40 inventories of those kinds **with the line's own unit** (units are never mixed, confirmed by the user 2026-12-11: a line in კგ or მეტრი never goes to a ცალი inventory), most similar names first, and Claude picks where a storekeeper would book it (same size first, then nearest size, then the closest kind). Confidence >= 0.6 (`KIND_MIN_CONFIDENCE`) stores a `suggested` row with method `kind`, shown with a ~ marker; suggest only, a person confirms. `inventory_kind_checked_at` keeps each item to one look; an item re-queued for steps 4-5 is looked at again after them. It runs in the :30 `/api/cron/waybill-items-llm-match` job after steps 4-5 (60 items per run, stops starting work 260 s into the run). Measured 2026-12-11 (`scripts/eval-kind-match.ts`, read-only): on 43 lines a user matched by hand, step 6 suggested 26 and only 2 were exactly the user's inventory, but most picks were a sensible place for the line, often closer in size than the user's; duplicate inventories (e.g. "DN 25 მუხლი" twice) explain much of the gap. On 189 manual bindings, 56 of 146 suggestions were the person's inventory. The same day the user's 43 same-unit lines were bound to the inventories they chose (status `manual`, AuditLog source "Inventory chosen by the user on 2026-12-11"; 8 lines whose chosen inventory had another unit were left unbound), and step 6 alone was run on request over every unbound line without a suggestion (`none` or `legacy`) whose waybill was activated from 1 May 2025 (5,968 lines; `scripts/run-kind-match-backfill.ts`).
  - Backfill run 2026-11-24 on request: unbound `legacy` items whose waybill `activation_time` is on or after 2025-05-30 00:00 (Tbilisi) received suggestions via `waybill_item_suggest_inventory()` (13,554 items: 3,795 history, 793 exact, 602 fuzzy, 8,364 none). Older items remain `legacy`.
  - The same trigger records `inventory_matched_at` whenever `inventory_uuid` changes on UPDATE, so step 2's "latest binding" holds for every code path. Do not bypass it with raw writes that disable triggers.
- Unit ↔ dimension rule (strict, decided 2026-11-25; migration `20261125120000_waybill_items_unit_dimension_rules`): a waybill item's inventory must have the item's dimension.
  - The item's `dimension_uuid` comes from `rs_unit_dimension_map` (RS unit text → our dimension, page "Unit Text → Dimension Mapping"). The items trigger sets it on insert and whenever `unit` changes; an unmapped unit leaves it NULL, and a unit text the map has never seen is inserted into the map unmapped. Mapping or remapping a unit (`trg_rs_unit_dimension_map_sync_items`) moves every item with that text to the new dimension, and unbound `suggested`/`none` items get their suggestion redone within it (items left without one are re-queued for the LLM step).
  - Binding an inventory with another dimension, or binding an item without a dimension, raises SQLSTATE 23514 (`waybill_item_unit_mismatch`) from `trg_waybill_items_inventory_match`; APIs return HTTP 409 with `UNIT_MISMATCH_MESSAGE` (`lib/waybills/unit-mismatch.ts`). No mismatch can remain (decided 2026-11-25, migration `20261125250000_waybill_items_no_unit_mismatch`): when a bound item's dimension and its inventory's dimension stop agreeing (a unit remapped, an inventory's dimension changed via `trg_inventories_dimension_recheck_items`, or any no-op `SET dimension_uuid = dimension_uuid`), the trigger matches the item again: exact / history bind it (`auto`), otherwise the binding is cleared and the item gets a fuzzy suggestion or goes to `none` and is re-queued for the LLM steps. Pending suggestions whose inventory no longer has the item's dimension are redone the same way. The 979 bindings made before the rule (855 legacy, 124 confirmed) were matched again on 2026-11-25: 189 bound automatically, 10 fuzzy suggestions, 780 cleared and queued for steps 4-5. The Unit Check column was removed.
  - New unit texts are classified by Claude (`lib/waybills/llm-unit-mapping.ts`, migration `20261125200000_rs_unit_map_ai_check`, decided 2026-11-25): at the start of the :30 `/api/cron/waybill-items-llm-match` run, active map rows with items but no dimension and `ai_checked_at IS NULL` get one model call (unit text, up to 8 goods names, each dimension with its mapped unit texts). Confidence >= 0.85 (`UNIT_MAP_MIN_CONFIDENCE`) sets `dimension_uuid` and `ai_mapped = true` (the map trigger moves the items, so they reach steps 4-5 in the same run); anything else stays unmapped with Claude's guess in `ai_dimension_uuid`/`ai_confidence`/`ai_reason`. One email per run (sender name "ICE ERP Waybills", `sendEmail` from `lib/payment-notifications.ts`) goes to the members of the mailing list chosen for "RS unit mapping" on `/admin/mailing-lists`, listing units that need a dimension and units Claude mapped; `admin_notified_at` keeps each unit to one report, and unreported units are retried when an email fails. A person's mapping via the Dimensions page or `PATCH /api/rs-unit-dimension-map` resets `ai_mapped`. Measured by hiding each of the 38 mapped unit texts: 30 mapped automatically, all correct; 8 left for admins.
  - Dimensions page (`/dictionaries/dimensions`): a Matched RS Units column shows each dimension's unit texts as draggable chips (with item counts), and an Unmapped RS units tray lists active unit texts without a dimension. Dropping a chip on a dimension row calls `PATCH /api/rs-unit-dimension-map?id=` (asks first when moving an already mapped unit); the map trigger then moves the items. Unmapping is not offered (the trigger only applies non-NULL dimensions).
  - RS custom unit "სხვ" (`unit_id` 99): the bulk goods sync has no `UNIT_TXT`, so `resolveCustomUnits` (`lib/waybills/resolve-custom-units.ts`) asks RS per waybill and writes the real text into `unit`. The hourly `/api/cron/waybills-today` does this for items created in the last 2 days; `POST /api/waybills/backfill-unit-txt` (auth or cron secret, paginated) covers older ones. RS credentials are only on Vercel, so run it against production.
- New inventory from a waybill item (added 2026-11-27): the + button in Suggested Inventory (every unbound item with a dimension) opens a dialog filled by `GET /api/waybill-items/create-inventory?id=` (goods name, the item's dimension, active groups with that dimension, default the `დაუხარისხებელი` one, and the next internal number). `POST` (`{ id, name, inventory_group_uuid, is_capex? }`) creates the inventory with the item's dimension, `is_nonbalance = false`, `is_capex` true only from the CAPEX button (same dialog, same internal number rule), and internal number = the highest numeric internal number of the insider's inventories with `is_nonbalance = false` plus one, written with 5 digits (off-balance inventories use their own 100000+ range and are ignored); an advisory lock keeps two people from taking the same number. The group must be active and have the item's dimension. It refuses (409, offering the existing one) when an active inventory with the same normalised name and dimension exists, since duplicate names stop exact matching. The page then binds the item through `bind-inventory` (asking about identical unbound items as the picker does).
- Match column on Waybill Items (decided 2026-12-17, replaces the separate Match Status and Match Method columns): one value per item, the step number and the status, e.g. "1 (auto)", "4 (confirmed)", "6 (suggested)"; items with no step show the status alone ("legacy", "manual", "none"). Steps: 1 exact name (exact), 2 bound before (history), 3 similar name (fuzzy), 4 AI exact product (llm), 5 AI closest size (expanded), 6 same kind (kind); hovering a cell shows the step's name. The filter offers these labels, so "6 (suggested)" lists the step-6 suggestions still waiting. `/api/waybill-items` filters and facets the derived key `inventory_match` (`lib/waybills/match-label.ts`, tested, turns a label back into method and status); saved filters on the old two columns are dropped when the page loads.
- After confirm, decline, binding or a bulk edit, Waybill Items clears the selection, drops its cached filter values and reloads the page rows and total quietly (`refreshAfterChange`), so rows that no longer match the filters leave the table.
- Inline Inventory picker on Waybill Items: the page loads `GET /api/waybill-items/inventory-options` (all active inventories of the insider as `[uuid, label, dimension_uuid]`) once in the background; each row's picker offers only inventories with that row's dimension, searched by words in the browser. Picking calls `POST /api/waybill-items/bind-inventory` (`{ id, inventory_uuid, dryRun }`): it binds the row and every **unbound** item with the same insider, `waybill_norm_name(goods_name)` and exact `unit`; already bound items are never changed. The UI asks first (dryRun count) when other items will change. Clearing (`inventory_uuid: null`) affects only that row. Index: `idx_waybill_items_unbound_name_unit`.
- The Prisma CLI reads `.env`, not `.env.local`; with env consolidated into `.env.local`, run Prisma as `node --env-file=.env.local node_modules/prisma/build/index.js <command>`.
- Waybill Items `dimension_name` is not a column on `rs_waybills_in_items`; filters, advanced filters and facets must map it to the `dimension` relation (`dimension: { dimension: ... }`, blank = `dimension_uuid IS NULL`). Passing it as a plain column makes Prisma throw and the route return HTTP 500.
- Activation columns: **Activation Time** is the full `activation_time` timestamp; **Activation Date** (`date` on `/api/waybills`, `waybill_activation_date` on `/api/waybill-items`) is derived, not stored: the Asia/Tbilisi calendar day of `activation_time` as `dd.mm.yyyy` (`lib/waybills/activation-date.ts`). Its filter values become Tbilisi day ranges on `activation_time`, it sorts by `activation_time`, and advanced text filters ignore it. Never take the day in UTC: activations after midnight Tbilisi time fall on the previous UTC day.
- Waybill header columns on Waybill Items are `waybill_<field>` = `rs_waybills_in_api.<field>` (list `WAYBILL_COLUMNS` in `/api/waybill-items`); all of them filter, facet and sort (blanks last in both directions). `waybill_check` is derived like Waybills' Check (project, financial code or a non-empty corresponding account) and is filter only. Dates, numbers, VAT and UUIDs (`NON_TEXT_WAYBILL_FIELDS`) use "not blank" = not null and ignore advanced text filters. `waybill_project_uuid` / `waybill_financial_code_uuid` are the waybill's own binding; the item's `project_uuid` / `financial_code_uuid` are separate.
- Waybill PDFs (both pages) open in a new tab via `openWaybillPdf()` (`lib/waybills/open-waybill-pdf.ts`) at `/api/waybills/pdf?rs_id=`, which fetches the PDF from RS.ge (`get_print_pdf`) and returns it inline; they are no longer downloaded (changed 2026-11-27). The tab keeps the app address, so reloading it fetches the PDF again.
- Waybill and Waybill Items use server-side pagination for row data and on-demand one-field facet endpoints; never preload the full 14k/40k datasets just to populate filter menus.
- When opened, facet popups fetch the complete distinct option set, show loading state, and use row virtualization; server-side search avoids client-side DOM work for targeted matches.
- Page rows load first with `skipCount=true`; exact global totals load separately with `countOnly=true` so the table becomes interactive before expensive counts finish.
- Retry long list/count queries when Prisma reports pool acquisition timeout or PgBouncer/driver "Server has closed the connection".

### Default Cost Code and ORIS Account (decided 2026-11-27)
Migration `20261127140000_counteragent_default_cost_code`, trigger `trg_rs_waybills_in_api_financial_code` (BEFORE INSERT OR UPDATE on `rs_waybills_in_api`):
- `counteragents.default_cost_fc_uuid` (FK to `financial_codes.uuid`, ON DELETE SET NULL): chosen on the Counteragents page (column and form field Default Cost Code). Only cost codes (`is_income = false`) without child codes are offered and accepted (`/api/counteragents` returns 400 otherwise).
- When a waybill is inserted (RS.ge sync, CSV import) or its counteragent changes (for example a new counteragent is created and waybills are rebound by INN) and it has no financial code, it gets the counteragent's default cost code. A financial code already on the waybill is never replaced; a person can still change or clear it.
- `corresponding_account` is derived, never entered by hand: whenever the waybill's financial code is set or changed (by the default above, the edit form or a bulk edit) it becomes that code's ORIS account (`financial_codes.oris_account`), or NULL when the code has none or is cleared. Writing the account directly is ignored by the trigger; `PATCH /api/waybills` and `/api/waybills/bulk` no longer accept it, and the Waybills edit form shows it read-only. Changing a code's ORIS account later does not rewrite waybills that already have that code (they change when their code is saved again). Existing waybill accounts were left as they were.
- Waybills can be split at item level (decided 2026-11-27, migrations `20261127150000_waybill_items_inherit_waybill` then `20261127160000_waybill_items_split`; existing item values were kept):
  - The waybill's project and financial code are the default for its items. Setting either on the Waybills page applies it to every item of the waybill (`trg_sync_waybill_items_project`, AFTER UPDATE on `rs_waybills_in_api`, per field), which ends a split of that field. New items start with the waybill's values (`trg_waybill_items_inherit_waybill`, BEFORE INSERT OR UPDATE on `rs_waybills_in_items`).
  - On Waybill Items a person can give one or more items their own project or financial code (Edit on a row, or Edit selected) through `PATCH /api/waybill-items/bindings` (`{ ids, project_uuid?, financial_code_uuid? }`; a field left out is not changed). The old full-row item PATCH is not used for this.
  - An item's corresponding account is never entered by hand: the item trigger sets it on every write to the waybill's account when the item has the waybill's financial code, otherwise to its own code's ORIS account (NULL without a code).
  - Waybills shows a split waybill as "Split: A + B" in Project, Financial Code and Corresponding Account (`/api/waybills` returns `split_projects`, `split_financial_codes`, `split_accounts`: the distinct item values, null = items without one, only when they differ from the waybill's own value). Filtering Waybills by a project, financial code or account also finds waybills where only some items carry it, and the filter value lists include item values. The edit form warns that saving a project or code on a split waybill ends the split.
  - `rs_waybills_in_projects` (filled from item projects by `trg_refresh_waybill_project_bindings`) lists every project a waybill is split across. Waybill-derived payments (`syncWaybillPayment`) still use only the waybill's own project.
  - Precedents (analysed 2026-11-27): 19 waybills (8,717 GEL of items, 2021 to August 2024) were split across 2-3 projects and 1 across two financial codes; 128 items carried their own project or code.

When a waybill is bound (or re-bound) to a project, the system automatically creates and maintains a corresponding `payments` record and a `payments_ledger` entry.

### Key Rules
- **Trigger**: Any `PATCH /api/waybills?id=...` or `PATCH /api/waybills/bulk` that changes `project_uuid` or `counteragent_uuid` calls `syncWaybillPayment` in `lib/waybills/sync-waybill-payment.ts`.
- **Payment grouping**: One `payments` record per unique `(counteragent_uuid, project_uuid, financial_code_uuid, currency_uuid)` combination. The first waybill in a group creates a payment with ID `WB-{rs_id}`; subsequent waybills reuse the existing group payment. This avoids N duplicate payments for the same supplier/project.
- **Ledger entries**: One `payments_ledger` entry per waybill (matched by `comment = 'Waybill: {waybill_no}'`). When a waybill's project changes, the old ledger entry is deleted and a fresh one is inserted under the new group payment.
- **Currency**: always GEL (looked up by `code = 'GEL'`).
- **Financial code**: cost FC derived via `project.financial_code_uuid → financial_codes.default_code_fc`; falls back to FC `3.9.4` when project is unset or the FC has no `default_code_fc`.
- **Return waybills**: when `type = 'უკან დაბრუნება'`, the amount is negated.
- **`waybill_derived = true`** on the `payments` row marks it as auto-managed.
- **Read-only guard**: `POST` and `DELETE` on `/api/payments-ledger` return HTTP 403 for `waybill_derived` payments. The UI replaces the delete button with a "WB" badge for these entries.

### DB Constraint Changes
<!-- chat: exclude -->
- **Composite unique → partial index**: The original `@@unique([project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax, currency_uuid])` constraint on `payments` was replaced with a partial unique index `payments_composite_unique_non_waybill` (`WHERE waybill_derived = FALSE`) via `_apply_waybill_payments_constraint.js`. This allows multiple waybill-derived payments to share the same composite key while still enforcing uniqueness for manual payments.
- **payment_id format constraint expanded**: `payments_payment_id_format_check` originally only allowed `^[0-9a-f]{6}_[0-9a-f]{2}_[0-9a-f]{6}$` (hex format). Updated via `_fix_payment_id_constraint.js` to also allow `^WB-[0-9]+$` for waybill-derived payments.
- **Zero-sum waybills**: When a waybill has `sum = NULL` or `sum = 0`, the payment record is still created but no ledger entry is inserted (the `check_accrual_or_order` constraint on `payments_ledger` requires non-null, non-zero accrual/order).

### Item-Level Values
Items may carry their own project or financial code (a split, see Default Cost Code and ORIS Account). Payment derivation still works at the waybill level only: a split waybill's payment goes to the waybill's own project.

## ORIS Accounting Export
<!-- chat: include; routes: /dictionaries/oris-export, /dictionaries/waybill-items, /dictionaries/waybills -->
Replaces the Google Sheets "RS_Export_WB" (tabs კორ. ანგ საქონელი / კორ. ანგ ხარჯი / პროექტის დანახარჯი → TRANSACTIONS + VAT TRANSACTIONS → Sylfaen → CSV). Built 2026-11-26. Logic: `lib/oris-export/entries.ts` (pure, tested in `entries.test.ts`), data: `lib/oris-export/load-lines.ts`, API: `GET /api/oris-export?from=&to=[&format=xlsx]`, page: `/dictionaries/oris-export`.
- Lines: incoming waybill items whose waybill was activated in the period (Tbilisi days). A line's own project, financial code and corresponding account are used (they equal the waybill's unless the waybill is split).
- Financial codes have an ORIS account (`financial_codes.oris_account`, added 2026-11-27, migration `20261127130000_financial_codes_oris_account`; free text, edited on the Financial Codes page, column ORIS): the corresponding account to use for waybill items of that financial code. Waybills take it as their corresponding account whenever their financial code is set (see Default Cost Code and ORIS Account); the export reads the waybill's account as before.
- Left out: cancelled waybills, the company's own waybills (internal transfers), return waybills, and zero or negative amounts.
- Scheme per line: account starting with 7 → expense; account starting with 2 → fixed asset, not exported (as in the sheet); any other account → goods; no account but a project → project cost; neither → not exported.
- Goods: debit `{account} {inventory internal number}` (e.g. `1 6 20 10754`), credit `3 1 10 {supplier ORIS ID}`, amount = line total minus VAT, where VAT = round(total ÷ 1.18 × 0.18, 2) when the waybill has VAT; unit (the dimension's full name) and quantity.
- Expense: one entry per waybill, debit = the first line's account, credit the supplier; amount = sum of round(total ÷ 1.18, 2) (or the total without VAT). Unlike the sheet, an expense waybill without VAT gets no VAT entry (the sheet put its whole amount into VAT).
- Project cost: two entries per line: `1 6 20 {inventory}` ← supplier, then the project's ORIS 1630 account (`projects.oris_1630`, e.g. `1 6 30 2492`, with spaces like every account) ← `1 6 20 {inventory}`.
- VAT: one entry per waybill and type: debit `3 3 40 01` (`3 3 40 001` when the debit account starts with 2), credit the supplier, amount = the VAT parts of that waybill's entries.
- Accounts are written with spaces instead of underscores (decided 2026-11-26): `1 6 20 10754`, `3 1 10 2676`, `3 3 40 01`, `7 4 41`. Accounts stored with underscores (corresponding_account `1_6_20`) are converted by `orisAccount()`. The sheet used underscores (and spaces only for project 1630 accounts).
- A line is held back (listed with the reason) when the supplier has no ORIS ID, a goods or project line has no inventory (or the inventory has no internal number), or the project has no ORIS 1630 account. The sheet exported such lines with `#N/A` accounts (125 rows in January 2025).
- File: the sheet's CSV tab as .xlsx: three empty columns, then doc no. (waybill number without leading zeros), 0, date dd.mm.yyyy, debit, credit, empty memorial, amount as " 0.00", GEL, comment ("საქონელი: name" + transport start and end), stock flags (1 when the account is `1 6 20`, `1 6 10`, `1 6 70` or starts with 2), unit, quantity twice, IMPORT, "სისტემის ადმინისტრატ", 0, 9, 0 and four empty columns. All Georgian letters are converted to the ORIS (AcadNusx) font exactly like the sheet (ა→À … ჰ→ä, ²→2, ³→3). No header row.
- Exporting is not recorded: the same lines can be exported any number of times.
- Filling missing data from Excel (added 2026-11-26): on the Not exported tab, the "Supplier has no ORIS ID" chip is a button. It opens a panel to download the suppliers of the period without an ORIS ID (`GET /api/oris-export/supplier-oris?from=&to=`: Supplier = the counteragent label, e.g. "name (ს.კ. 123) - შპს", Counteragent UUID, Lines, Amount, an empty ORIS ID column) and to upload the filled file (`POST`, multipart `file`). The upload finds the columns by their headers, skips empty ORIS IDs and saves the others on `counteragents.oris_id` (with an audit entry), only for counteragents that have no ORIS ID yet. It refuses, row by row with the reason: a missing or invalid UUID, an ORIS ID that is not a number, an ORIS ID already belonging to another counteragent or given to two suppliers in the file, a supplier that already has a different ORIS ID (change that on the Counteragents page). Lines whose waybill has no counteragent are not in the file; the counteragent has to be created first.
- Filling project ORIS 1630 accounts from Excel (added 2026-12-17): the "Project has no ORIS 1630 account" chip on the Not exported tab is a button too. Its panel downloads the period's projects whose lines are held back for it (`GET /api/oris-export/project-oris?from=&to=`: Project = name | index | counteragent, Project UUID, Lines, Amount, an empty ORIS 1630 column) and takes the filled file back (`POST`, multipart `file`). The account is saved on `projects.oris_1630` written like the existing ones, groups separated by spaces: "1 6 30 2492" as typed, and "1_6_30_2492", "1630 2492" or a number alone ("2492" → "1 6 30 2492") are converted (`lib/oris-export/project-1630.ts`, tested; 1 6 31 … is accepted too). Only projects without an account are filled (checked again in the same UPDATE), and each change is in the audit log (source "ORIS export: projects file"). Refused row by row with the reason: a missing or invalid project UUID, text that is not a 1630 account, two accounts for one project, a project not found, a project that already has another account (change it on the Projects page). Unlike ORIS IDs, one account may belong to several projects (10 projects share 1 6 30 1148). Measured 2026-12-17: 48 projects held back 2,849 lines of 2025 for this. Other problems will get the same kind of button later.
- ORIS organisations file (added 2026-11-26): the same panel takes the organisations list exported from ORIS (ORGANISATIONS.XLSX: A the code as text, B the tax ID, often empty, C the name in the ORIS font, usually ending with the tax ID, D the address; row 1 a header). `POST /api/oris-export/organisations` (multipart `file`, `dryRun`) first shows what will be set, then saves on request. The code is stored as a number written out ("0042" → "42"), like the existing ORIS IDs. Matching works like REGEXMATCH (changed 2026-11-26): a row belongs to the counteragent whose tax ID appears in it as a whole word of letters and digits (at least 7 characters, at least one digit), the name in column C first (its last word first), then column B; compared ignoring leading zeros and letter case, so foreign IDs like LV1234567 match too. Column C wins because where B and C hold different tax IDs, the name in C fits C's number. Whole words only: 61000000001 must not match 01000000001 inside it. Rule (decided 2026-11-26): the file only fills empty ORIS IDs, and only when exactly one organisation in the file has the counteragent's tax ID and no other counteragent holds that code; existing ORIS IDs are never changed (the save also re-checks that the ORIS ID is still empty). Listed, not set: counteragents whose ORIS ID differs from the file, several ORIS organisations with the tax ID (set it on the Counteragents page), a code held by another counteragent. Rows without a tax ID and tax IDs without a counteragent are listed only; names are shown converted back to Georgian letters. The save is one UPDATE for all rows plus one audit insert (row by row took ~0.7 s each and the first real upload hit the time limit after 169 of 266 on 2026-11-27); every change is in the audit log (`AuditLog`, source "ORIS organisations file"). Logic: `lib/oris-export/organisations.ts` (tested).
- Grids: `components/oris-export-grid.tsx` (client-side, uses the shared `useTableFilters` and `ColumnFilterPopover`); layout per grid in localStorage (`oris-export-entries-grid`, `oris-export-problems-grid`), filters in `…-filters`. Dates are kept as yyyy-mm-dd in the rows so they sort correctly and shown as dd.mm.yyyy.
- Checked against the sheet for January 2025: every waybill ICE ERP exports is in the sheet's export, 107 of 147 with identical entries; the rest differ only by lines ICE ERP holds back (missing inventory, ORIS ID or project 1630) and the sheet's `#N/A` rows. 44 sheet waybills are missing because their lines have a corresponding account only in the sheet; since 2025 only about 2% of waybill lines in ICE ERP have an account, so goods and expense entries need accounts to be set on the waybills or lines first.

## Handover Act (printable form)
<!-- chat: include; routes: /handovers -->
Changed 2026-12-08. Logic: `app/api/export/handover-print-form/route.ts`, `lib/handovers/act-fields.ts`, `lib/handovers/act-table-widths.ts` (tested in `act-table-widths.test.ts`); save API `PUT /api/handovers/act-fields`.
- Handovers → More Exports → Printable Form makes the handover act for the chosen certificate dates as DOCX or PDF (several dates = a zip).
- Before making it, the app checks the fields the act prints: the project's object address (`projects.address`), and for the customer (the project's counteragent) and the contractor (the project's insider) their name, director, address (either address line) and identification code. When any is blank (or "-"), the download stops and the dialog asks for exactly those fields; **Save and download** writes them where the act reads them (object address on the project, the others on that counteragent, each change in the audit log with source "Handover act") and then makes the document with them. A counteragent that is a natural person (ფიზ. პირი, ინდ. მეწარმე, მცირე მეწარმე, არარეზიდენტი ფიზ. პირი) is not asked for a director, and the act names the person without "represented by director …" and without a director line under the signature. A project without a counteragent or insider is refused with a message to set it on the Projects page. An identification code already used by another counteragent is refused. The check applies to every download, emitted or not.
- The table's columns are sized to their contents (decided 2026-12-08: the old fixed widths broke headers such as "მწარმოებელი" in the middle of the word): no column is narrower than its longest word, the rest of the page width goes to the columns whose text is longest. When the words do not fit across the page, the header row gets smaller first (body 11 pt with headers down to 9 pt), then the whole table; e.g. a six-lift act comes out with 10 pt rows and 9 pt headers. The header row repeats on every page and a row is never split across pages. The PDF is the DOCX converted (CloudConvert); the fallback PDF renderer (pdfkit, used when conversion is not available) sizes its columns the same way.

## Handover Email (Copy email template)
<!-- chat: include; routes: /handovers -->
Added 2026-12-30. Logic: `lib/handovers/email-template.ts` (tested in `email-template.test.ts`); button on the Handovers toolbar.
- **Copy email template** copies a ready Georgian email about the chosen project; paste it into a new Outlook message (Ctrl+V). It keeps the text and the tables with their borders and grey headers. Nothing is sent or saved.
- It follows the "Email Template" sheet of the user's export: a greeting with the contract date (the project's date); a table of the lifts that have a certificate number (factory number, maker, floors, selling price, paid, paid %, debt, value in GEL, certificate date and number) with totals; the payments (ID1, date, GEL, project currency); and the payments split by lift, once in the project's currency and once in GEL.
- One payment is one ID1, so the parts of a split transaction are added together. All cash transactions share one ID1, so each is shown on its own, named ნაღდი. Zero amounts are shown as "-".
- The figures are those of the tables on the page (Debit Nominal, Paid GEL and Total GEL follow the handover rules below), but filters and search are ignored: the email always has all certified lifts and all payments, lifts by name and payments newest first. Copy is refused when no lift has a certificate number or when the payments or the exchange rate of a certificate date did not load.
- As in the sheet, the payments table counts everything distributed to any lift, while the split tables have only certified lifts, so their totals differ when some lifts have no certificate yet. A payment not distributed to lifts is listed with "-".

## Handovers Job Distribution UI & Emission
<!-- chat: include; routes: /handovers, /handovers/print, /dictionaries/inventories -->
- Inventories follows the Waybill Items table pattern: full-width shell, global search, per-column facets, sorting, column visibility, export, and pagination; CRUD behavior remains on `/api/inventories`.
- The Job Distributions grid on Handovers renders bank-transaction-style rows (date, account, CA account, amount, nominal amount, financial code, nom ISO, payment ID, batch ID, description, ID1, ID2) from `/api/bank-transactions`, filtered by `project_uuid` and limited to payment IDs from income payments (`financialCodeIsIncome`).
- The Handovers jobs table shows calculated columns for Paid Nominal, Paid GEL, Debit Nominal, Debit GEL, and Total GEL, and its footer totals the numeric business columns that are actually displayed as totals (for example Floors and the money columns, but not Weight). Paid GEL is summed from `payments_jobs.amount_account_curr`, while Debit GEL/Total GEL are computed from nominal amounts using the job's `liftCertDate` and the project currency's NBG rate lookup by date.
- A handed-over lift (one with a certificate date) is valued in GEL as at its handover (decided 2026-12-17): Paid GEL counts only payments whose bank transaction date (the correction date when set) is **before** the certificate date; a payment made on the handover day or later is part of the debt at the handover and goes into Debit GEL = (selling price − nominal paid before the handover) × the NBG rate of the certificate date; Total GEL = Paid GEL + Debit GEL. Paid Nominal, Paid % and Debit Nominal still count every payment (what is paid and owed today), so for such a lift Debit GEL can be above Debit Nominal × rate. A lift without a certificate counts every payment. The same rule is used by the Handovers table, its Excel export, the print page and the handover act (`computeHandoverGel`, `lib/handovers/job-gel.ts`, tested; payment dates from `loadDistributionPaymentDates`, `lib/handovers/payment-dates.ts`, returned by `GET /api/payments-jobs` as `payment_date`). Before the fix every payment counted at its own GEL amount: 56 distributions on 11 projects (e.g. New Group University L0001/L0002, paid 17.07.2026 after the 09.06.2026 handover; Chkondideli Repair 21 UNITS; Maza Development) were paid after the handover, and their totals moved by tens to a few hundred GEL per lift.
- **All three tables follow every change** (changed 2026-12-29): after anything is saved on the Handovers page (a job, a payment, a ledger entry, confirm or deconfirm, a distribution, an attachment or certificate, an emission), the jobs, income payments and job distributions tables, and the PENDING EMIT marks in the project list, read their data again in the background (`refreshAllTables`). The rows stay on screen and only the figures change: no spinner, and search, filters, page, ticks and an open window are kept. If such a refresh fails, the old figures stay. Before, the tables went blank one after another, and adding a certificate or emitting did not update the other tables. Changes made in another tab (a statement, Bank Transactions) show after the refresh button of the tables or a page reload.
- Payments received after the handover but not distributed yet (added 2026-12-29): Debit Nominal of the Handovers jobs table and its Excel exports is reduced by the project's income received on or after the lifts' certificate date and not distributed to lifts (bank and cash, `GET /api/handovers/undistributed`), shared in proportion to what the lifts still owe and never more than they owe. Such a figure is underlined with dots, and hovering shows the amount taken off. A payment is used only when every lift that still owes money was handed over by the payment's date; otherwise it may be for a lift without a certificate, and it has to be distributed by hand. Nothing is saved, and Paid Nominal, Paid %, Paid GEL, Debit GEL, Total GEL and the handover act do not change. Logic: `lib/handovers/late-payments.ts` (tested). Found on Arsenal, Askaneli Kvareli, Calligraphy Hilton, Urbanique and Grishashvili: the last payment came after the handover, was not distributed, and the lifts still showed it as debt.
- The grid supports advanced table features: column resizing (drag resize handle), column reordering (drag column headers), column visibility toggle (Columns dropdown), filtering (filterable columns have filter icon), sorting (sortable columns have sort icon), and global search (search bar filters all visible columns).
- Column configuration is persisted to localStorage (`handovers-job-distributions-columns`) including width, visibility, and user-dragged order; the restore path normalizes saved layouts without resetting the order on reload.
- The Job Distribution action appears only in the bank-transactions-style grid as a briefcase icon; the income payments grid does not show a distribution action.
- **Edit transaction** (added 2026-12-30): the pencil in the Actions column of the Job Distributions grid opens the edit window of that bank or cash transaction, the same one as on Bank Transactions; for a split transaction it opens the part of that row. When the window is closed all three tables refresh if something was saved in it (changed 2026-12-31: before, they refreshed also after only looking, and the next window waited behind that). Component: `components/transaction-edit-button.tsx`.
- **Edit batch** (added 2026-12-30): in the Job Distributions grid, a pencil next to the Batch ID opens the Split into batches window with all parts of that transaction, the same window as in the edit window of a bank transaction and with the same rules (see Editing a batch); after Save all three tables refresh. A row that is not split has **Split into batches** there instead: the same window, starting with the whole amount on its current payment. Component: `components/batch-button.tsx`.
- Batch distribution (added 2026-12-17): each row of the Job Distributions grid has a checkbox (the header one ticks every row shown that resolves to an income payment); **Distribute selected (N)** asks first, then splits each ticked payment across the project's jobs by selling price exactly like All (Weighted) in the distribution window (one `POST /api/payments-jobs/auto-distribute` per row, one after another, with the same amount, currency and rate the window uses), replacing what was distributed for that transaction before. Only ticked rows still shown (filters, search) are distributed. Rows of an emitted handover are refused by the server and listed in the summary with the reason; the others are still distributed. Afterwards the grid and the jobs table reload.
- **Remove distributions (N)** next to Distribute selected (added 2026-12-17) asks first, then deletes the job distributions of each ticked payment that has any, one bank transaction at a time (`DELETE /api/payments-jobs?payment_uuid=…&batch_partition_uuid=…` or `&raw_record_uuid=…`); the payments themselves stay. Distributions of an emitted handover are refused and listed in the summary. The DELETE now limits itself to that one transaction when `raw_record_uuid` is given (fixed 2026-12-17: it ignored it, so Clear All in the distribution window of a transaction outside a batch deleted the distributions of every transaction of that payment, e.g. 84 instead of 12 on Shartava).
- The distribution dialog supports only two modes: All (default) and Manual. All uses weighted distribution by job selling price and applies both nominal and account-currency amounts; Manual allows user edits. **Nothing is saved until Save Distribution** (fixed 2026-12-17): opening the window for a transaction with no distribution, switching to All (Weighted) and Recalculate only fill the amounts in the window (selling-price split among the ticked jobs, the last job taking the rounding remainder); before, each of them called the auto-distribute API, which saved at once, so just opening the window stored a distribution. Cancel or ✕ leaves the transaction as it was. Distribute selected on the grid still saves through auto-distribute (it asks first).
- Ticking jobs in the distribution window (added 2026-12-17): every job row has a checkbox; only the ticked jobs share the payment, for payments that concern some lifts only. The ticks start on the jobs the transaction is already distributed to (all jobs when it has none). All (Weighted) → Recalculate splits the payment among the ticked jobs by selling price in the window (unticked jobs get nothing; Save Distribution stores it); in Manual, **Split ticked by selling price** fills the ticked jobs' amounts in the window (rounded so the sum is exactly the payment, nominal and GEL), which can then be changed and saved with Save Distribution. The window also shows per job **Distributed before** (what the project's other bank transactions distributed to it) and **Balance** = selling price − distributed before − this payment's amount (red when negative, i.e. overpaid), with totals. The jobs grid's Debit Nominal is the same balance after all distributions. Saved rows now take the job's selling price and factory number from the jobs list (they showed — for jobs the payment was already distributed to).
- Paid % on the Handovers jobs grid, its total and its Excel exports has 6 decimals (decided 2026-12-17), so Paid % × Selling Price gives Paid Nominal to the cent (with 2 decimals the product differed by up to about 0.50); `exportRowsToXlsx` columns take `decimals` for percent columns.
- Every column of the Handovers jobs grid can be filtered (added 2026-12-17; the money columns, Paid %, Cert. Date and Doc. No had no filter). Saved column layouts keep their widths, order and visibility and take the filter settings from the code.
- The jobs a payment is distributed across are the project's active jobs with a selling price bound to it in `job_projects` (the same jobs the dialog and the Handovers jobs table list; `loadDistributableJobs`, `lib/payments-jobs/distributable-jobs.ts`, used by auto-distribute and recalculate). Fixed 2026-12-17: both read only the old `jobs.project_uuid` column, which is empty on jobs attached on the Project Jobs page, so All (Weighted) failed with "No active jobs with selling prices found for this project" on 12 projects (found on Maza Development, lifts L0001–L0003). Save with no job amount now says so (use All (Weighted), enter amounts in Manual, or Clear All) instead of sending an empty list, which the server refused with "distributions array is required".
- Manual mode includes a per-row Fill button. For a bundle payment (a lift-sale stage) it applies the bundle distribution percent for the payment's financial code to the job selling price, subtracts allocations already saved for the same `payment_uuid` (excluding the current raw/batch), and clamps to the remaining payment amount. For any other payment (e.g. 1.1.3 unplanned service, added 2026-12-17; before, Fill was disabled for them) it fills the job's balance: selling price minus what the project's other bank transactions distributed to it, clamped to what is left of the payment. Fill can be pressed in either mode (changed 2026-12-17: it was disabled in All (Weighted), the mode the window opens in); from All it switches the window to Manual and starts from empty amounts, as choosing Manual does. It waits for the window's Distributed before figures to load. The Percent and Amount fields are plain decimal fields at least 110 px wide (fixed 2026-12-17: the narrow number fields showed 1000.55 cut off and their up/down arrows changed the value by 0.01 when clicked); a comma is read as a decimal point.
- Server-side distribution saves and auto-distribute/recalculate paths recompute account-currency amounts using bank transaction rates when stored values are missing or equal to nominal despite a non-1 rate.
- **Uniqueness**: `payments_jobs` uses partial unique indexes so distributions are unique per `batch_partition_uuid` (or `raw_record_uuid` when no batch); legacy rows with both NULL are limited to one per payment/job/project.
- Backfill script `scripts/backfill-payments-jobs-account-curr.js` recalculates historical `payments_jobs.amount_account_curr` using consolidated/raw bank amounts (prefers consolidated when present).
- The grid now provides an XLSX export action that flattens each payment into one row per job allocation so the exported amount and nominal amount reflect the distribution split.
- Export rows resolve distributions using the same composite key logic as the grid (batch partition or raw record UUID) so per-transaction allocations populate in Excel.
- The dialog resolves `payment_uuid` via `/api/payments-report` and preloads existing allocations from `/api/payments-jobs`.
- **Debugging**: Console logs track payment_uuid resolution (`[Job Dist]` prefix) including payment mapping, distribution loading, row payment lookup, and save operations. This helps diagnose cases where distributions might incorrectly appear across multiple payments.

### Handover Emission Feature
When a user emits a handover, all current (non-emitted) job distributions are locked and marked with an `emission_uuid`, creating an immutable audit trail. Multiple emissions are supported, with the latest emission taking priority for display:
- **Payments are not required** (decided 2026-12-14, migration `20261214120000_handover_emission_jobs`): any job with a certificate date can be ticked and emitted, also when nothing was paid or distributed. Before, only jobs with payment distributions could be ticked, although the project list already marked certified jobs without payments PENDING EMIT (found on Accor Avlabari). A job emitted without payments cannot be emitted a second time until a distribution is added to it. A job without a certificate still cannot be emitted.
- **Paid % over 100 blocks emission** (decided 2026-12-17): a lift whose distributed payments are more than its selling price (by more than half a cent) cannot be emitted. Its checkbox is disabled with a tooltip and its Paid % shows in red; `POST /api/handovers/emit` refuses the whole emission (HTTP 409) and names each such lift with what was paid of its price. Correct its distributions first. Already emitted overpaid lifts (Fikris Gora L0001, Deka Lisi L0002, Barnovi L0001, a few cents each) stay as they are.
- **Emission Process**: User clicks "Emit Handover" button → API creates `handover_emissions` record and one `handover_emission_jobs` row per emitted job (with its certificate date; earlier emissions were filled in without it) → Updates all non-emitted `payments_jobs` with `emission_uuid` and `emission_date` → Returns emission details.
- **Multiple Emissions**: Same project can emit multiple times; each emission gets a unique UUID. After an emission, new distributions can be added and emitted again. All emissions are permanently recorded.
- **Display Priority**: UI shows emission status based on the most recent `emission_date` for the project. Historical emissions remain in the audit trail for reference.
- **Immutability** (database locks, migration `20261214160000_handover_emission_locks`, 2026-12-14): an emitted distribution cannot be changed or deleted, the emission records (`handover_emissions`, `handover_emission_jobs`) are permanent, an emitted job cannot be detached from its project or deleted from the Jobs list, and its project cannot be deleted. Other edits of an emitted job (name, selling price, specification) are still allowed. The app refuses first with a clear message (HTTP 409): Auto distribution and deleting distributions of an emitted payment, the Jobs page (delete, removing the project), binding jobs on the Services Report, and deleting the project; recalculation skips emitted payments and returns them in `skipped_emitted`. The locks on distributions were declared in June 2026 but were missing from the production database until this migration, and those three distribution routes had no check. There is no undo in the app: correcting an emission by mistake needs a database administrator to disable the triggers for that one correction.
- Reversed emissions: Shartava (1.1.3, 50,000 USD), emission of 17.12.2026 (12 lifts, 96 distributions), reversed the same day on the user's request with the locks off for that one transaction; the removed rows are kept in the AuditLog entry (table handover_emissions, action delete); then, also on request, all 96 of the project's job distributions were deleted (the lifts stay attached to the project; AuditLog table payments_jobs, action delete, keeps the rows). Later that day the project was emitted again twice (13:57: 1 lift, 6 distributions; 14:07: 11 lifts, 72 distributions); both emissions were reversed on request the same way, keeping the 78 distributions (now not emitted); AuditLog entry 12145 keeps the removed emission rows.
- **Schema**: New table `handover_emissions` (uuid, created_at, created_by, description). New columns on `payments_jobs`: `emission_uuid` (FK), `emission_date`.
- **API**: `POST /api/handovers/emit` accepts `{ projectUuid }`, returns emission UUID, timestamp, count, and list of emitted records. Locks only non-emitted distributions, all in one transaction; `emitted_jobs` is the number of jobs emitted. `GET /api/handovers/emit?projectUuid=` lists the project's emitted jobs. Detaching an emitted job from its project (Project Jobs page) is refused.
- **Audit Trail**: `emission_uuid` groups all records in a single emission; `created_by` records user email; `handover_emissions.created_at` records timestamp.
- **Future**: Emission history view, reversal capability (superuser only), bulk emission, notifications.

## Recurring Payments (monthly ledger entries)
<!-- chat: include; routes: /dictionaries/payments, /dictionaries/payments-ledger, /dictionaries/payments-report -->
- A payment marked recurring (and active) gets one ledger entry per month automatically: the same accrual and order as the most recent month that has entries, dated the last day of the month, made by `system@recurring-monthly` with the comment "Auto-recurring carry-over MM_YYYY".
- Every month after that month up to the current one that has no entry gets one, so a month the app missed is filled in. A month that already has any entry (made by hand or automatically) is never changed.
- A recurring payment with no entry in the last 4 months is treated as stopped and gets nothing; add an entry by hand to restart it (the next run continues from it).
- An automatic entry that someone deleted is not made again for that month.
- Logic: `lib/recurring-payments/plan.ts` (tested in `plan.test.ts`); job `/api/cron/recurring-payments-monthly`, every day at 01:00 UTC; `?dryRun=1` lists the planned entries without writing.

### History
<!-- chat: exclude -->
- Fixed 2026-12-08. Until then the job ran only on the 1st and copied only the previous month: if that month was empty at that moment, the payment was skipped and stayed skipped every month after. That happened after the runs of 1 September and 1 October 2026 made no entries at all (2dbeaa, 573400, 6c3ba5, c19294, then 9b3f91), when entries were added after the 1st (256097, 808021, d86f19), and when an older version dated ba7c2f's May entry in April. Decided with the user: payments restart only when their last entry is at most 4 months old (the April/May ones stay stopped), and missed months are filled (the first run after the fix creates Sep–Dec 2026 for those five, 19 entries; 31e589's hand-made December entry, dated 31 October by mistake, was moved to 31 December the same day with an AuditLog entry). The job logs each entry it creates, every error, and a `[CRON] recurring payments SUMMARY` line.

## Payments API - job_projects Auto-Binding
<!-- chat: include; routes: /dictionaries/payments, /dictionaries/jobs, /handovers -->

When a payment is created or updated with both `jobUuid` and `projectUuid`, the system automatically creates the corresponding `job_projects` binding if it doesn't already exist. This ensures jobs are properly associated with projects in the Handovers table without requiring separate API calls.

### Implementation
- **POST `/api/payments`**: After payment insertion, if both `jobUuid` and `projectUuid` are provided, automatically inserts `job_projects` binding with `ON CONFLICT DO NOTHING` (idempotent).
- **PATCH `/api/payments`**: After payment update, if both `nextJobUuid` and `nextProjectUuid` are set, automatically inserts `job_projects` binding with `ON CONFLICT DO NOTHING` (idempotent).
- **Failure Handling**: Binding errors are logged as warnings but do not block payment creation/update (binding is secondary to payment operation).
- **Side Effect**: Once created, jobs immediately appear in Handovers jobs table for that project (via `GET /api/jobs?projectUuid=X` which uses `INNER JOIN job_projects`).

### Phone Number Before Registering a Payment
- A cost payment to a natural person, individual or small entrepreneur (any legal form marked as a natural person) cannot be registered while the counteragent has no phone number (decided 2026-12-25; before, the number was asked for only when the bank file was made). Every form that adds a payment (Payments, Payments Report, Projects Report, Services Report, Counteragent Statement) opens a window asking for the number, saves it on the counteragent and then registers the payment; closing the window registers nothing.
- The same applies when an existing payment is moved to another counteragent or financial code. Other edits of older payments, and new ledger entries on them, do not ask; for those the bank file still asks (see Payments Report).
- Not asked for: income payments, and payments the app makes itself (from a project or a waybill).
- Logic: `POST` / `PATCH /api/payments` answer 409 with code `COUNTERAGENT_PHONE_REQUIRED` (`lib/payments/phone-required.ts`, tested); the forms send through `savePaymentRequest()` (`components/payment-phone-prompt.tsx`, its window is in AppShell), which asks and sends again. New payment forms must use it instead of `fetch`.

### Payment Insider (PATCH)
- `PATCH /api/payments` changes `payments.insider_uuid` only when `insiderUuid` is sent (fixed 2026-12-08: an edit that left it out reset it to the editor's primary Insider View company). When the payment's (new) project has an insider, the payment takes that insider whatever was sent. `/api/payments-report` returns `COALESCE(projects.insider_uuid, payments.insider_uuid)` as the row's insider (it used the project's only).

### Rationale
Previously, payments could reference a `jobUuid` and `projectUuid` combination without the job being bound to that project in `job_projects`. This caused jobs to not render in Handovers even though they were allocated there. Now, the binding is automatically maintained whenever a payment references both.

## Jobs Insider Derivation Rule
<!-- chat: include; routes: /dictionaries/jobs, /dictionaries/projects -->
- `jobs.insider_uuid` is strictly derived from bound project insider(s) (`projects.insider_uuid` via `job_projects`). Direct caller-provided insider values must not control job insider.
- Jobs can only be bound to projects that resolve to a single insider. Binding/update flows must reject mixed-insider project sets with HTTP 409.
- When a project's insider changes, bound jobs inherit the new insider only if the job is not simultaneously bound to projects of a different insider; otherwise the project update is rejected with conflict details.
- This rule is enforced in both project update endpoints (`/api/projects` and `/api/projects/[id]`) and in payment auto-bind flows (`POST/PATCH /api/payments`) so job-project linkage cannot bypass insider consistency.
- Jobs listing responses expose insider from the bound project context (not caller-selected insider), and `/api/jobs` runs a safe self-heal update to align `jobs.insider_uuid` when all bound projects for a job share one insider.
- Jobs table normalization and rendering must preserve each row's `insiderUuid`/`insiderName` from `/api/jobs`; never replace the column with the global primary insider label.

## NBG Exchange Rates (`nbg_exchange_rates`)
<!-- chat: include; routes: /dictionaries/nbg-rates -->
- `date` is a `DATE` column (no time zone). Calendar dates are Tbilisi dates (`Asia/Tbilisi`); never derive a date from `new Date()` + `toISOString()` or server-local `getDay()`, because Vercel runs in UTC.
- A rate row is stored under the date it was asked for, never under the run date, and only with NBG's answer for that date (see below).
- One sync for everything (`syncNbgRates`, `lib/nbg-rates.ts`, rewritten 2026-12-01): every date from two weeks ago to tomorrow (Tbilisi) that is missing or incomplete is asked for from NBG **by its own date** (`?date=YYYY-MM-DD`), and today and tomorrow are always asked again; each date is retried 3 times, and one date failing never stops the others. Used by the daily job `/api/cron/update-nbg-rates` (`0 4,18 * * *` UTC = 08:00 and 22:00 Tbilisi: NBG publishes the next day's rate around 21:00 Tbilisi, so the evening run stores it before the working day), by `/api/cron/sync-nbg-rates`, and by "Update from NBG" on the NBG Rates page (`POST /api/exchange-rates/update`, which reports the dates stored, not published and failed).
- Never call NBG's address without a date: it is unreliable. On 2026-11-30 it answered with 7 November's rates (the old job rewrote 7 November and stored nothing new), and later with an empty answer; no rates were stored from 27 November to 1 December. NBG also drops connections after a quick burst of requests, so the sync waits briefly between dates.
- Every calendar day up to today has a row (as the table always had, and the exact-date joins of bank transactions and parsing rules need): the rate NBG gives for that date, which for a Sunday, a Monday or a holiday is the rate in force, i.e. the last published one (asking NBG for Monday 30 November 2026 gives the rate dated Saturday 28 November). A future date (tomorrow) is stored only when NBG has published that exact date. Nothing is copied by the app from another row; a date NBG cannot answer stays absent (decided 2026-12-01, replacing the earlier "only NBG's own effective dates" rule, which would have left every Sunday and Monday without a rate). Lookups that allow it use the latest row on or before the date (`/api/exchange-rates?date=&currency=` returns that row's `date`).
- Bank files on the Payments Report (BOG and TBC exports, and the BOG file emailed after confirming a sent report) convert other currencies at today's rate. If today's rate is not stored, the page first asks for a sync; if it is still missing, it says which currency would use which earlier date and rate, and the user can stop.
- The GitHub Actions workflow "Import NBG Exchange Rates" (on `main` only) is an older duplicate; it failed every day at package install and stored no rates, so it was disabled in GitHub on 2026-12-01 (Actions → Import NBG Exchange Rates; re-enable there if ever needed). The rates come only from the Vercel job above.
- Lookups by bank transaction date need an exact `date` match in this table.

## Build, Test, and Development Commands
<!-- chat: exclude -->
Install depeferencendencies once with `pnpm i`. Use `pnpm dev` to launch web, API, and workers concurrently while developing. Whenever `prisma/schema.prisma` changes, run `pnpm prisma migrate dev --name <feature>` followed by `pnpm prisma generate` to refresh the client. After adding new models to the schema, run `python scripts/auto-generate-templates.py` to automatically create Excel import templates in the `templates/` folder. Execute `pnpm test` for Jest coverage and `pnpm test:e2e` when end-to-end verification is required; append `--watch` for quick feedback loops.

## Coding Style & Naming Conventions
<!-- chat: exclude -->
All code is TypeScript and must satisfy the shared ESLint + Prettier rules via `pnpm lint` or `pnpm lint --fix`. Name files in kebab-case (`user-profile.ts`), React components in PascalCase (`UserProfile.tsx`), and variables or functions in camelCase. Keep comments purposeful: explain non-obvious invariants, integration quirks, or domain rules.

## Handovers Export & Loading Optimization (2026-06-11)
<!-- chat: include; routes: /handovers -->
The Handovers page implements a multi-stage loading pipeline with export caching to optimize performance and prevent premature export attempts.

### Loading States & Coordination
Three independent loading flags coordinate when export is ready:
- **`loadingProjects`**: Initial fetch of projects, brands, insiders (runs once on mount)
- **`loadingJobs`**: Per-project fetch of jobs, lift cert dates, bank transactions, income payments, distributions
- **`ratesLoading`**: NBG rate lookups for each unique lift cert date (runs after jobs load)

**Computed Flag**: `isTableFullyLoaded = !loadingProjects && !loadingJobs && !ratesLoading && selectedProjectUuid !== ''`

**Export Button Disabled When**: `!isTableFullyLoaded || sortedJobs.length === 0`
- Prevents export before Debit GEL and Total GEL columns are populated (which require NBG rates)
- Dynamic tooltip shows "Loading all tables including rates..." when disabled
- Button enables only after all async operations complete

### Export Data Cache Structure
When jobs fully load and rates are fetched, `exportCache` state is populated:
```typescript
{
  projectUuid: string | null,           // Selected project UUID
  projectData: {                         // Project metadata
    projectName: string,
    currencyCode: string,
    liftCertMap: Record<string, { date, docNo }>
  },
  jobsData: any[],                      // Raw job records from /api/jobs
  paymentsData: any[],                  // Income payments from /api/payments-report
  distributionsData: any[],             // Job distributions from /api/payments-jobs
  rateCache: Map<string, number | null>, // NBG rates keyed by date|currency
  timestamp: number                      // Cache creation timestamp
}
```

**Cache Population**: Occurs in `fetchJobs` after:
1. Lift cert info fetched and mapped
2. Payments and distributions processed
3. NBG rates batch-fetched and stored in `rateByDate`
4. Before `setJobs()` updates jobs state with calculated Debit GEL/Total GEL

**Cache Usage**: Prepared for export API to use cached data instead of re-querying database when `useCache=true` flag passed (future optimization).

### Rate Fetching Sequence
1. Extract unique cert dates from jobs: `Set<string>`
2. Call `Promise.all()` on `uniqueCertDates.map(date => lookupNbgRate(date, projectCurrencyCode))`
3. `lookupNbgRate` caches per `date|currency` key in `rateCacheRef`
4. Return rates in `rateByDate` Map
5. Used in job rendering: `debitGel = (sellingPrice - paidNominal) * rate`, `totalGel = paidGel + debitGel`

**Caching Strategy**:
- `rateCacheRef` persists across renders (useRef)
- Failed rate lookups cached as `null` to prevent retries
- GEL→GEL conversions return `1` immediately
- Deduplicates identical date+currency requests within same fetch cycle

### Debit GEL and Total GEL Column Dependency
These computed columns **depend on NBG rates** and return `null` until rates are available:
- **Debit GEL**: `(sellingPrice - paidNominalBeforeCertDate) * rate`
- **Total GEL**: `paidGelBeforeCertDate + debitGel` (see the handed-over lift rule above)

If `rate` is `undefined` (still loading) or `null` (fetch failed), columns show `—` placeholder. Export button stays disabled until all rows have valid calculations.

## Testing Guidelines
<!-- chat: exclude -->
Favor tests on public contracts: API handlers, Prisma services, and UI state reducers. Co-locate Jest specs as `*.test.ts(x)` near their source or under `tests/`, and refresh fixtures in `tests/fixtures/` when behavior shifts. Capture cross-surface flows, including auth, with Playwright specs; start `pnpm dev` before launching them to ensure all services are available.

## Commit & Pull Request Guidelines
<!-- chat: exclude -->
Use Conventional Commits (for example `feat(auth): add oauth screen` or `fix(orders): correct pagination`) and mention migration identifiers in commit bodies when schema changes occur. Pull requests need a concise summary, linked Jira issue, updated tests, and UI screenshots whenever the webapp shifts. Call out manual steps (migrations, env vars, or backfills) so reviewers can reproduce outcomes.

## Deploying Instructions
<!-- chat: exclude -->
Only run deployment when explicitly asked with the command `deploy`.

Build locally before any deployment. A successful local production build is mandatory before you push or deploy.

Use this exact procedure for every production release:
1. Verify the change set locally with the project checks that apply (`pnpm exec tsc --noEmit --pretty false`, `pnpm lint`, and `pnpm build`).
2. Commit the implementation changes with a Conventional Commit message.
3. Push the commit with `"[skip ci]"` in the commit message so Vercel Git auto-deploy does not run.
4. Run exactly one manual production deploy with `npx vercel --prod --yes`.
5. Record the production URL and commit reference in [docs/DEPLOYMENT_LOG.md](docs/DEPLOYMENT_LOG.md).
6. Commit and push the deployment-log update with `"[skip ci]"` in the commit message.

This keeps production deploys single-shot, traceable, and free of duplicate Vercel builds.

## Deployment Logging Policy
<!-- chat: exclude -->
Only commit, push, and deploy when explicitly instructed with the command "deploy".

For every deployment, use this **single-production-deploy** procedure to avoid extra Vercel builds:
1. Run local production build.
2. Commit code changes.
3. Push code commit with `"[skip ci]"` in the commit message (or equivalent) so Vercel Git auto-deploy does not run.
4. Run exactly one manual production deploy (`npx vercel --prod --yes`).
5. Add deployment entry to [docs/DEPLOYMENT_LOG.md](docs/DEPLOYMENT_LOG.md) with commit and production URL.
6. Commit and push the log update with `"[skip ci]"` in the commit message.

This guarantees one production deployment per requested release while still preserving deployment history in git.

## Security & Configuration Tips
<!-- chat: exclude -->
Never commit secrets; `.env.local` should hold placeholders only. Regenerate the Prisma client after each migration, and cast BigInt identifiers as `BigInt(Number(id))` in server responses to avoid JSON serialization issues. Surface any new configuration or operational follow-ups in PR descriptions to keep deploys predictable.
