// The app's texts in both languages (added 2026-12-03). Every entry must have both `ka` and `en`:
// the type makes a missing language a build error. Georgian is the default language.
// `term: true` marks accounting / finance vocabulary that admins review first on the Glossary page.
// Admins can override any text from the Glossary page (/admin/glossary); overrides live in the
// `i18n_overrides` table and win over the text here.

import { COLUMN_LABELS } from './columns';
import { UI_TEXTS } from './ui-texts';

export type Locale = 'ka' | 'en';
export const LOCALES: Locale[] = ['ka', 'en'];
export const DEFAULT_LOCALE: Locale = 'ka';
export const LOCALE_COOKIE = 'locale';
export const isLocale = (v: unknown): v is Locale => v === 'ka' || v === 'en';

export type Entry = { ka: string; en: string; term?: boolean };

export const DICTIONARY = {
  // ── Common ────────────────────────────────────────────────────────────
  'common.ok': { ka: 'კარგი', en: 'OK' },
  'common.cancel': { ka: 'გაუქმება', en: 'Cancel' },
  'common.confirm': { ka: 'დადასტურება', en: 'Confirm' },
  'common.save': { ka: 'შენახვა', en: 'Save' },
  'common.saving': { ka: 'ინახება…', en: 'Saving…' },
  'common.close': { ka: 'დახურვა', en: 'Close' },
  'common.delete': { ka: 'წაშლა', en: 'Delete' },
  'common.edit': { ka: 'რედაქტირება', en: 'Edit' },
  'common.add': { ka: 'დამატება', en: 'Add' },
  'common.search': { ka: 'ძებნა…', en: 'Search…' },
  'common.loading': { ka: 'იტვირთება…', en: 'Loading…' },
  'common.yes': { ka: 'დიახ', en: 'Yes' },
  'common.no': { ka: 'არა', en: 'No' },
  'common.notice': { ka: 'შეტყობინება', en: 'Notice' },
  'common.areYouSure': { ka: 'დარწმუნებული ხართ?', en: 'Are you sure?' },
  'common.error': { ka: 'შეცდომა', en: 'Error' },

  // ── Header ────────────────────────────────────────────────────────────
  'header.signOut': { ka: 'გასვლა', en: 'Sign out' },
  'header.language': { ka: 'ენა', en: 'Language' },
  'header.languageKa': { ka: 'ქართული', en: 'Georgian' },
  'header.languageEn': { ka: 'ინგლისური', en: 'English' },

  // ── Menu groups ───────────────────────────────────────────────────────
  'navGroup.Overview': { ka: 'მიმოხილვა', en: 'Overview' },
  'navGroup.Banking': { ka: 'ბანკი', en: 'Banking' },
  'navGroup.Finance': { ka: 'ფინანსები', en: 'Finance' },
  'navGroup.Reports': { ka: 'რეპორტები', en: 'Reports' },
  'navGroup.Dictionaries': { ka: 'ცნობარები', en: 'Dictionaries' },
  'navGroup.Admin': { ka: 'ადმინისტრირება', en: 'Admin' },

  // ── Menu items and page titles (keyed by route) ──────────────────────
  'nav./': { ka: 'მთავარი', en: 'Home' },
  'nav./dictionaries': { ka: 'მენიუს ორგანიზატორი', en: 'Navigation Organizer' },
  'nav./dictionaries/cash-transactions': { ka: 'ნაღდი ფულის ტრანზაქციები', en: 'Cash Transactions' },
  'nav./dictionaries/bank-transactions': { ka: 'საბანკო ტრანზაქციები', en: 'Bank Transactions' },
  'nav./bank-transaction-batches': { ka: 'ტრანზაქციების ბეჩები', en: 'TX Batches' },
  'nav./dictionaries/waybills': { ka: 'შემოსული ზედნადებები', en: 'Waybills In' },
  'nav./dictionaries/waybill-items': { ka: 'ზედნადების პოზიციები', en: 'Waybill Items' },
  'nav./dictionaries/oris-export': { ka: 'ORIS ექსპორტი', en: 'ORIS Export' },
  'nav./dictionaries/payments': { ka: 'გადახდები', en: 'Payments' },
  'nav./dictionaries/payments-ledger': { ka: 'გადახდების რეესტრი', en: 'Payments Ledger' },
  'nav./dictionaries/payment-redistribution': { ka: 'გადახდების გადანაწილება', en: 'Payment Redistribution' },
  'nav./dictionaries/salary-accruals': { ka: 'ხელფასის დარიცხვები', en: 'Salary Accruals' },
  'nav./dictionaries/nbg-rates': { ka: 'ეროვნული ბანკის კურსები', en: 'NBG Rates' },
  'nav./dictionaries/conversions': { ka: 'კონვერტაციები', en: 'Conversions' },
  'nav./handovers': { ka: 'მიღება-ჩაბარებები', en: 'Handovers' },
  'nav./dictionaries/payments-report': { ka: 'გადახდების რეპორტი', en: 'Payments Report' },
  'nav./dictionaries/projects-report': { ka: 'პროექტების რეპორტი', en: 'Projects Report' },
  'nav./forecasts': { ka: 'პროგნოზები', en: 'Forecasts' },
  'nav./dictionaries/services-report': { ka: 'სერვისების რეპორტი', en: 'Services Report' },
  'nav./dictionaries/counteragents': { ka: 'კონტრაგენტები', en: 'Counteragents' },
  'nav./admin/projects': { ka: 'პროექტები', en: 'Projects' },
  'nav./dictionaries/projects': { ka: 'პროექტები', en: 'Projects' },
  'nav./dictionaries/jobs': { ka: 'ჯობები', en: 'Jobs' },
  'nav./dictionaries/brands': { ka: 'ბრენდები', en: 'Brands' },
  'nav./dictionaries/banks': { ka: 'ბანკები', en: 'Banks' },
  'nav./dictionaries/bank-accounts': { ka: 'საბანკო ანგარიშები', en: 'Bank Accounts' },
  'nav./dictionaries/currencies': { ka: 'ვალუტები', en: 'Currencies' },
  'nav./dictionaries/countries': { ka: 'ქვეყნები', en: 'Countries' },
  'nav./dictionaries/entity-types': { ka: 'სამართლებრივი ფორმები', en: 'Entity Types' },
  'nav./dictionaries/parsing-scheme-rules': { ka: 'პარსინგის წესები', en: 'Parsing Rules' },
  'nav./dictionaries/inventories': { ka: 'ინვენტარი', en: 'Inventories' },
  'nav./dictionaries/inventory-groups': { ka: 'ინვენტარის ჯგუფები', en: 'Inventory Groups' },
  'nav./dictionaries/dimensions': { ka: 'საზომი ერთეულები', en: 'Dimensions' },
  'nav./dictionaries/rs-unit-dimension-map': { ka: 'RS ერთეულების შესაბამისობა', en: 'Unit Text → Dimension Mapping' },
  'nav./admin/ai-requests': { ka: 'მოთხოვნები', en: 'Requests' },
  'nav./admin/mailing-lists': { ka: 'საფოსტო სიები', en: 'Mailing Lists' },
  'nav./admin/users': { ka: 'მომხმარებლები', en: 'Users' },
  'nav./admin/financial-codes': { ka: 'ფინანსური კოდები', en: 'Financial Codes' },
  'nav./admin/templates': { ka: 'შაბლონები', en: 'Templates' },
  'nav./admin/attachments': { ka: 'მიმაგრებული ფაილები', en: 'Attachments' },
  'nav./admin/document-types': { ka: 'დოკუმენტის ტიპები', en: 'Document Types' },
  'nav./admin/permissions': { ka: 'უფლებები', en: 'Permissions' },
  'nav./admin/modules': { ka: 'მოდულები', en: 'Module Management' },
  'nav./admin/analytics': { ka: 'უფლებების ანალიტიკა', en: 'Permission Analytics' },
  'nav./admin/glossary': { ka: 'ლექსიკონი (თარგმანები)', en: 'Glossary (translations)' },
  'nav./voice': { ka: 'ხმოვანი ბრძანებები', en: 'Voice Commands' },
  'nav./calculations': { ka: 'კალკულაციის შაბლონები', en: 'Calculation Templates' },

  // Page titles of routes with parameters
  'title.paymentStatement': { ka: 'გადახდის ამონაწერი', en: 'Payment Statement' },
  'title.counteragentStatement': { ka: 'კონტრაგენტის ამონაწერი', en: 'Counteragent Statement' },
  'title.salaryReport': { ka: 'ხელფასის რეპორტი', en: 'Salary Report' },
  'title.projectJobs': { ka: 'პროექტის ჯობები', en: 'Project Jobs' },
  'title.forecast': { ka: 'პროგნოზი', en: 'Forecast' },
  'title.forecastTemplate': { ka: 'პროგნოზის შაბლონები', en: 'Forecast Templates' },
  'title.handoverPrint': { ka: 'მიღება-ჩაბარების ბეჭდვა', en: 'Handover Print Form' },

  // ── Glossary: accounting and finance terms (admins review these first) ─
  'term.accrual': { ka: 'დარიცხვა', en: 'Accrual', term: true },
  'term.order': { ka: 'დავალება', en: 'Order', term: true },
  'term.payment': { ka: 'გადახდა', en: 'Payment', term: true },
  'term.paid': { ka: 'გადახდილი', en: 'Paid', term: true },
  'term.due': { ka: 'გადასახდელი', en: 'Due', term: true },
  'term.balance': { ka: 'ნაშთი', en: 'Balance', term: true },
  'term.counteragent': { ka: 'კონტრაგენტი', en: 'Counteragent', term: true },
  'term.project': { ka: 'პროექტი', en: 'Project', term: true },
  'term.job': { ka: 'ჯობი', en: 'Job', term: true },
  'term.financialCode': { ka: 'ფინანსური კოდი', en: 'Financial Code', term: true },
  'term.paymentId': { ka: 'გადახდის ID', en: 'Payment ID', term: true },
  'term.currency': { ka: 'ვალუტა', en: 'Currency', term: true },
  'term.nominalAmount': { ka: 'ნომინალური თანხა', en: 'Nominal Amount', term: true },
  'term.accountAmount': { ka: 'ანგარიშის ვალუტის თანხა', en: 'Account Currency Amount', term: true },
  'term.exchangeRate': { ka: 'გაცვლითი კურსი', en: 'Exchange Rate', term: true },
  'term.ledger': { ka: 'რეესტრი', en: 'Ledger', term: true },
  'term.confirmed': { ka: 'დადასტურებული', en: 'Confirmed', term: true },
  'term.insider': { ka: 'ინსაიდერი (კომპანია)', en: 'Insider', term: true },
  'term.waybill': { ka: 'ზედნადები', en: 'Waybill', term: true },
  'term.inventory': { ka: 'ინვენტარი', en: 'Inventory', term: true },
  'term.dimension': { ka: 'საზომი ერთეული', en: 'Dimension', term: true },
  'term.handover': { ka: 'მიღება-ჩაბარება', en: 'Handover', term: true },
  'term.batch': { ka: 'ბეჩი (დაყოფა)', en: 'Batch', term: true },
  'term.correctionDate': { ka: 'კორექტირების თარიღი', en: 'Correction Date', term: true },
  'term.transactionDate': { ka: 'ტრანზაქციის თარიღი', en: 'Transaction Date', term: true },
  'term.incomeTax': { ka: 'საშემოსავლო გადასახადი', en: 'Income Tax', term: true },
  'term.vat': { ka: 'დღგ', en: 'VAT', term: true },
  'term.forecast': { ka: 'პროგნოზი', en: 'Forecast', term: true },
  'term.markup': { ka: 'ნამატი', en: 'Markup', term: true },
  'term.sellingPrice': { ka: 'გასაყიდი ფასი', en: 'Selling Price', term: true },
  'term.factoryCost': { ka: 'ქარხნული ღირებულება', en: 'Factory Cost', term: true },

  // ── Brands page ───────────────────────────────────────────────────────
  'brands.intro': {
    ka: 'ლიფტების (ჯობების) მწარმოებელი ბრენდები. აქტიური ბრენდები ჩანს ჯობების, პროექტის ჯობებისა და AI დოკუმენტის წაკითხვის სიებში.',
    en: 'Lift (job) makers. Active brands are offered on Jobs, Project Jobs and when the AI reads a document.',
  },
  'brands.add': { ka: 'ბრენდის დამატება', en: 'Add brand' },
  'brands.editTitle': { ka: 'ბრენდის რედაქტირება', en: 'Edit brand' },
  'brands.name': { ka: 'დასახელება', en: 'Name' },
  'brands.counteragents': { ka: 'კონტრაგენტები (მომწოდებლები)', en: 'Counteragents (suppliers)' },
  'brands.counteragentsHint': {
    ka: 'სურვილისამებრ: კომპანიები, ვისგანაც ამ ბრენდს ყიდულობთ.',
    en: 'Optional: the companies you buy this brand from.',
  },
  'brands.chooseCounteragents': { ka: 'აირჩიეთ კონტრაგენტები…', en: 'Choose counteragents…' },
  'brands.searchCounteragents': { ka: 'კონტრაგენტის ძებნა…', en: 'Search counteragents…' },
  'brands.noCounteragent': { ka: 'კონტრაგენტი ვერ მოიძებნა.', en: 'No counteragent found.' },
  'brands.jobs': { ka: 'ჯობები', en: 'Jobs' },
  'brands.status': { ka: 'სტატუსი', en: 'Status' },
  'brands.active': { ka: 'აქტიური', en: 'Active' },
  'brands.inactive': { ka: 'გაუქმებული', en: 'Deactivated' },
  'brands.showInactive': { ka: 'გაუქმებულების ჩვენება', en: 'Show deactivated' },
  'brands.deactivate': { ka: 'გაუქმება', en: 'Deactivate' },
  'brands.activate': { ka: 'აქტივაცია', en: 'Activate' },
  'brands.deactivateConfirm': {
    ka: 'გაუქმდეს ბრენდი „{name}“? {jobs} ჯობს ეს ბრენდი დარჩება, მაგრამ ახალი არჩევისას აღარ შემოგთავაზებთ.',
    en: 'Deactivate the brand "{name}"? {jobs} jobs keep it, but it will no longer be offered for new choices.',
  },
  'brands.empty': { ka: 'ბრენდები არ არის.', en: 'No brands.' },
  'brands.nameRequired': { ka: 'შეიყვანეთ დასახელება.', en: 'Enter a name.' },
  'brands.loadFailed': { ka: 'ბრენდები ვერ ჩაიტვირთა.', en: 'Could not load the brands.' },
  'brands.saveFailed': { ka: 'ვერ შეინახა.', en: 'Could not save.' },
  'brands.count': { ka: '{n} ბრენდი', en: '{n} brands' },

  // ── Glossary page ─────────────────────────────────────────────────────
  'glossary.title': { ka: 'ლექსიკონი და თარგმანები', en: 'Glossary and translations' },
  'glossary.intro': {
    ka: 'აპის ყველა ტექსტი ორ ენაზე. შეცვლილი ტექსტი მაშინვე ჩანს ყველასთვის; „საწყისზე დაბრუნება“ აბრუნებს კოდში ჩაწერილ თარგმანს.',
    en: 'Every text of the app in both languages. A change shows for everyone at once; "Reset" returns to the translation written in the code.',
  },
  'glossary.onlyTerms': { ka: 'მხოლოდ ტერმინები', en: 'Terms only' },
  'glossary.key': { ka: 'გასაღები', en: 'Key' },
  'glossary.georgian': { ka: 'ქართული', en: 'Georgian' },
  'glossary.english': { ka: 'ინგლისური', en: 'English' },
  'glossary.changed': { ka: 'შეცვლილია', en: 'Changed' },
  'glossary.reset': { ka: 'საწყისზე დაბრუნება', en: 'Reset' },
  'glossary.adminsOnly': { ka: 'ამ გვერდზე ცვლილება მხოლოდ ადმინისტრატორს შეუძლია.', en: 'Only admins can change texts on this page.' },

  // ── Handover act: missing data ────────────────────────────────────────
  'handoverAct.missingTitle': { ka: 'აქტისთვის მონაცემები აკლია', en: 'The act is missing data' },
  'handoverAct.missingIntro': {
    ka: 'მიღება-ჩაბარების აქტში ეს ველები ცარიელია. შეავსეთ და შეინახეთ: ისინი ჩაიწერება პროექტში / კონტრაგენტში და შემდეგ შეიქმნება დოკუმენტი.',
    en: 'These fields of the handover act are empty. Fill them in and save: they are written to the project / counteragent, then the document is made.',
  },
  'handoverAct.saveAndDownload': { ka: 'შენახვა და ჩამოტვირთვა', en: 'Save and download' },
  'handoverAct.fillAll': { ka: 'შეავსეთ ყველა ველი.', en: 'Fill in every field.' },
  'handoverAct.groupProject': { ka: 'პროექტი', en: 'Project' },
  'handoverAct.groupCustomer': { ka: 'დამკვეთი', en: 'Customer' },
  'handoverAct.groupInsider': { ka: 'შემსრულებელი', en: 'Contractor' },
  'handoverAct.field.address': { ka: 'ობიექტის მისამართი', en: 'Object address' },
  'handoverAct.field.name': { ka: 'დასახელება', en: 'Name' },
  'handoverAct.field.director': { ka: 'დირექტორი', en: 'Director' },
  'handoverAct.field.address_line_1': { ka: 'მისამართი', en: 'Address' },
  'handoverAct.field.identification_number': { ka: 'საიდენტიფიკაციო კოდი', en: 'Identification code' },
  // ── Toolbars (shared by the grids) ────────────────────────────────────
  'toolbar.columns': { ka: 'სვეტები', en: 'Columns' },
  'toolbar.clearFilters': { ka: 'ფილტრების გასუფთავება', en: 'Clear Filters' },
  'toolbar.exportXlsx': { ka: 'XLSX ექსპორტი', en: 'Export XLSX' },
  'toolbar.refresh': { ka: 'განახლება', en: 'Refresh' },
  'toolbar.add': { ka: 'დამატება', en: 'Add' },

  // ── Handovers page ────────────────────────────────────────────────────
  'handovers.intro': { ka: 'აირჩიეთ პროექტი მისი ჯობების სანახავად და მიღება-ჩაბარებისთვის.', en: 'Select a project to view and manage its jobs for handover.' },
  'handovers.project': { ka: 'პროექტი', en: 'Project' },
  'handovers.loadingProjects': { ka: 'პროექტები იტვირთება…', en: 'Loading projects…' },
  'handovers.selectProject': { ka: 'აირჩიეთ პროექტი…', en: 'Select a project…' },
  'handovers.selectProjectFirst': { ka: 'ჯერ აირჩიეთ პროექტი', en: 'Select a project first' },
  'handovers.searchJobs': { ka: 'ჯობების ძებნა…', en: 'Search jobs…' },
  'handovers.emit': { ka: 'მიღება-ჩაბარების ემისია', en: 'Emit Handover' },
  'handovers.emitting': { ka: 'ემისია…', en: 'Emitting…' },
  'handovers.selectedJobs': { ka: 'მონიშნული ჯობები: {n}', en: 'Selected jobs: {n}' },
  'handovers.exportAll': { ka: 'ყველას ექსპორტი', en: 'Export All' },
  'handovers.moreExports': { ka: 'სხვა ექსპორტი', en: 'More Exports' },
  'handovers.fullTemplate': { ka: 'სრული შაბლონის ექსპორტი', en: 'Full Template Export' },
  'handovers.printableForm': { ka: 'საბეჭდი ფორმა (DOCX/PDF)', en: 'Printable Form (DOCX/PDF)' },
  'handovers.printPreview': { ka: 'ბეჭდვის გადახედვა', en: 'Print Preview' },
  'handovers.docZip': { ka: 'დოკ. №-ის დანართები (ZIP)', en: 'Doc. No Attachments ZIP' },
  'handovers.docZipPreparing': { ka: 'ZIP მზადდება…', en: 'Preparing Doc ZIP…' },
  'handovers.jobsTable': { ka: 'ჯობების ცხრილი', en: 'Jobs Table' },
  'handovers.incomePayments': { ka: 'შემოსავლის გადახდები', en: 'Income Payments' },
  'handovers.incomePaymentsIntro': { ka: 'ამ პროექტის შემოსავლის გადახდები რეპორტიდან.', en: 'Income payment report records for this project.' },
  'handovers.searchPayments': { ka: 'გადახდების ძებნა…', en: 'Search payments…' },
  'handovers.jobDistributions': { ka: 'ჯობებზე განაწილება', en: 'Job Distributions' },
  'handovers.searchTransactions': { ka: 'ტრანზაქციების ძებნა…', en: 'Search transactions…' },
  'handovers.selectProjectDistributions': { ka: 'აირჩიეთ პროექტი განაწილების სანახავად', en: 'Select a project to view job distributions' },
} satisfies Record<string, Entry>;

export type MessageKey = keyof typeof DICTIONARY;
export const isMessageKey = (k: string): k is MessageKey => Object.prototype.hasOwnProperty.call(DICTIONARY, k);

/** Grid column names (lib/i18n/columns.ts) as `col.<English name>` entries. */
export const COLUMN_TEXTS: Record<string, Entry> = Object.fromEntries(
  Object.entries(COLUMN_LABELS).map(([en, ka]) => [`col.${en}`, { ka, en }])
);

/** Every text: the dictionary plus the column names. Lookups, the Glossary and overrides use this. */
/** The app's English UI texts with their Georgian (lib/i18n/ui-texts.ts) as `ui.<English>` entries. */
export const UI_TEXT_ENTRIES: Record<string, Entry> = Object.fromEntries(
  Object.entries(UI_TEXTS).map(([en, ka]) => [`ui.${en}`, { ka, en }])
);

export const ALL_TEXTS: Record<string, Entry> = { ...DICTIONARY, ...COLUMN_TEXTS, ...UI_TEXT_ENTRIES };
export const isTextKey = (k: string): boolean => Object.prototype.hasOwnProperty.call(ALL_TEXTS, k);
