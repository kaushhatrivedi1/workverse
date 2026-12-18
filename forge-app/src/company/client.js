// The Workverse demo: one client, Harbourline, and the four projects we run for them. Each project has its own Jira
// project, its own Confluence space with its own team page, specs, API file and meeting notes, and its own people.
// The projects lean on each other the way real ones do: the portal and the mobile app call the Transactions API,
// sign-in and the audit log come from the platform team, and a decision in one project's meeting can leave another
// project's ticket out of date. Drift checks the tickets of the current releases; the City shows a year of history.
// "Load the demo" writes all of this into Jira and Confluence once; Workverse then reads it from there (read.js).
import { contract as billingApi, CONTRACT_FILE as BILLING_FILE } from '../demo-data/contract.js';
import { expected as payExpected, meetingPage as payMeeting, specPage as paySpec, tickets as payTickets } from '../demo-data/scenario.js';

export const CLIENT = 'Harbourline';
export const NOW = '2026-12-09';

const h = text => ({ h: text });
const p = text => ({ p: text });
const ul = (...items) => ({ ul: items });
const tasks = (...items) => ({ tasks: items });

export const PROJECTS = [
  { key: 'PAY', name: 'Payments', space: 'Harbourline Payments', repo: 'harbourline/customer-portal', color: '#4be3ac',
    about: "The customer portal where Harbourline's business customers see, export and pay their invoices." },
  { key: 'TXN', name: 'Transactions', space: 'Harbourline Transactions', repo: 'harbourline/transactions-service', color: '#8fd3ff',
    about: 'The service behind every payment: the Transactions API, refunds, settlement, the ledger and reconciliation.' },
  { key: 'MOB', name: 'Mobile', space: 'Harbourline Mobile', repo: 'harbourline/mobile-app', color: '#e28bff',
    about: "Harbourline's mobile app: bills, payments and reminders on the phone." },
  { key: 'PLAT', name: 'Platform', space: 'Harbourline Platform', repo: 'harbourline/platform', color: '#ffb547',
    about: 'Sign-in, sessions, the audit log and email, shared by every Harbourline product.' },
];

// name, role, project, skills (1-5), story points per two-week sprint, time zone, joined. Nobody is on two projects.
export const PEOPLE = [
  ['Priya Raman', 'Engineering manager', 'PAY', { planning: 5, payments: 4, api: 3 }, 6, 'Australia/Sydney', '2021-03-01'],
  ['Ana Souza', 'Senior backend engineer', 'PAY', { api: 5, node: 5, postgres: 4, payments: 3 }, 18, 'America/Sao_Paulo', '2022-01-10'],
  ['Tom Becker', 'Frontend engineer', 'PAY', { react: 4, css: 4, design: 3, accessibility: 3 }, 16, 'Europe/Berlin', '2023-04-03'],
  ['Isla Moreno', 'Product designer', 'PAY', { design: 5, research: 4, accessibility: 4, css: 3 }, 14, 'Australia/Melbourne', '2023-01-09'],
  ['Raj Mehta', 'Staff engineer', 'TXN', { payments: 5, api: 5, postgres: 4, security: 4 }, 16, 'Australia/Sydney', '2020-06-15'],
  ['Kofi Mensah', 'Data engineer', 'TXN', { data: 5, postgres: 4, ledger: 4, kafka: 3 }, 16, 'Europe/London', '2021-11-08'],
  ['Jae Kim', 'Backend engineer', 'TXN', { node: 4, api: 4, kafka: 4, payments: 3 }, 18, 'Asia/Seoul', '2023-02-13'],
  ['Lena Novak', 'Mobile tech lead', 'MOB', { ios: 5, android: 4, react: 3, design: 3 }, 12, 'Europe/Prague', '2021-05-24'],
  ['Diego Alvarez', 'iOS engineer', 'MOB', { ios: 4, swift: 5, accessibility: 3 }, 18, 'America/Mexico_City', '2022-10-03'],
  ['Fatima Zahra', 'Android engineer', 'MOB', { android: 5, kotlin: 5, qa: 3 }, 18, 'Africa/Casablanca', '2023-08-21'],
  ['Sam Okafor', 'QA engineer', 'MOB', { qa: 5, automation: 4, accessibility: 3 }, 16, 'Africa/Lagos', '2022-03-07'],
  ['Mei Chen', 'Platform lead', 'PLAT', { devops: 5, kubernetes: 5, security: 4, observability: 4 }, 12, 'America/Los_Angeles', '2020-09-01'],
  ['Omar Haddad', 'Site reliability engineer', 'PLAT', { devops: 4, observability: 5, kubernetes: 3, postgres: 3 }, 16, 'Europe/London', '2022-07-18'],
  ['Hannah Weiss', 'Security engineer', 'PLAT', { security: 5, auth: 5, node: 3, audit: 4 }, 16, 'Europe/Berlin', '2022-05-16'],
];

// leave in the coming weeks, so the planner has real clashes to work around
export const LEAVE = {
  'Ana Souza': [['2026-12-14', '2026-12-18', 'Vacation']],
  'Raj Mehta': [['2026-12-24', '2027-01-01', 'Holidays']],
  'Diego Alvarez': [['2026-12-21', '2027-01-04', 'Parental leave']],
  'Tom Becker': [['2026-12-28', '2027-01-01', 'Holidays']],
  'Kofi Mensah': [['2027-01-05', '2027-01-09', 'Conference']],
};

// A year of finished work: [project, title, components, keywords, spec headings]
export const HISTORY = [
  ['PAY', 'Checkout redesign', ['portal', 'checkout'], 'checkout cart payment form card wallet redesign conversion address validation', ['Overview', 'Goals and non-goals', 'User flows', 'API changes', 'Rollout and feature flags', 'Risks', 'Open questions']],
  ['PAY', 'Invoice PDF redesign', ['billing'], 'invoice pdf billing template design tax gst download', ['Overview', 'Design', 'Generation', 'Rollout']],
  ['PAY', 'Direct debit setup', ['billing', 'portal'], 'direct debit subscription billing bank account mandate invoices renewal dunning', ['Overview', 'Flows', 'Billing engine', 'Emails and dunning', 'Risks']],
  ['PAY', 'Multi-currency invoices', ['billing', 'portal'], 'currency fx pricing localization tax invoices', ['Overview', 'Currency handling', 'Tax', 'UI changes', 'Rollout']],
  ['PAY', 'Self-serve signup', ['portal', 'onboarding'], 'signup self serve onboarding activation form email verification abn', ['Overview', 'Flows', 'Abuse prevention', 'Metrics', 'Rollout']],
  ['PAY', 'Onboarding emails', ['email', 'portal'], 'onboarding email lifecycle activation templates reminders', ['Overview', 'Journey', 'Templates', 'Metrics']],
  ['PAY', 'Invoice search', ['portal', 'search'], 'search invoices filter query autocomplete index', ['Overview', 'Ranking', 'Evaluation', 'Rollout']],
  ['TXN', 'Payments v2 API', ['transactions-api'], 'payments api idempotency refunds webhooks rest versioning ledger', ['Overview', 'API design', 'Data model', 'Migration plan', 'Security review', 'Rollout', 'Risks']],
  ['TXN', 'Refund automation', ['transactions-api', 'support'], 'refund automation support rules webhook ledger approval', ['Overview', 'Rules', 'API changes', 'Support tooling', 'Rollout']],
  ['TXN', 'Fraud scoring', ['transactions-api', 'risk'], 'fraud risk scoring chargeback rules model 3ds security', ['Overview', 'Signals', 'Model', 'Thresholds and review queue', 'Security review']],
  ['TXN', 'PCI compliance hardening', ['transactions-api', 'infra'], 'pci compliance audit encryption tokenization vault security logging', ['Overview', 'Controls', 'Evidence', 'Remediation plan']],
  ['TXN', 'Payout scheduling', ['ledger'], 'payouts schedule ledger bank transfers reconciliation settlement', ['Overview', 'Scheduling rules', 'Ledger', 'Reconciliation', 'Rollout']],
  ['TXN', 'Event bus on Kafka', ['events'], 'kafka events streaming queue consumers producers schema registry', ['Overview', 'Topics and schemas', 'Consumers', 'Failure handling', 'Rollout']],
  ['TXN', 'Settlement reporting', ['ledger', 'data'], 'settlement reports warehouse etl dashboards data pipeline finance', ['Overview', 'Sources', 'Models', 'Dashboards', 'Data quality']],
  ['MOB', 'Offline mode', ['mobile'], 'offline sync cache mobile ios android conflict storage', ['Overview', 'Sync model', 'Conflict resolution', 'iOS', 'Android', 'QA plan']],
  ['MOB', 'Push notifications v2', ['mobile', 'notifications'], 'push notifications ios android apns fcm preferences deep links reminders', ['Overview', 'Notification types', 'Preferences', 'iOS', 'Android', 'QA plan']],
  ['MOB', 'Mobile checkout', ['mobile', 'checkout'], 'mobile checkout apple pay google pay wallet payment ios android', ['Overview', 'User flows', 'Wallet integration', 'iOS', 'Android', 'QA plan', 'Rollout']],
  ['MOB', 'Accessibility audit fixes', ['mobile'], 'accessibility voiceover talkback contrast screen reader wcag', ['Overview', 'Findings', 'Fixes by screen', 'QA plan']],
  ['MOB', 'Biometric login', ['mobile', 'auth'], 'biometric face id touch id login authentication security ios android', ['Overview', 'Flows', 'Security review', 'iOS', 'Android', 'QA plan']],
  ['MOB', 'App onboarding flow', ['mobile', 'onboarding'], 'onboarding signup tutorial mobile activation permissions', ['Overview', 'Screens', 'Analytics', 'iOS', 'Android', 'QA plan']],
  ['MOB', 'Dark mode', ['mobile'], 'dark mode theme design ios android colors', ['Overview', 'Design tokens', 'iOS', 'Android', 'QA plan']],
  ['PLAT', 'Kubernetes migration', ['infra'], 'kubernetes migration containers helm cluster deploy ci autoscaling', ['Overview', 'Architecture', 'Migration waves', 'Runbooks', 'Rollback plan', 'Risks']],
  ['PLAT', 'Observability stack', ['infra', 'monitoring'], 'observability tracing metrics logging dashboards alerts opentelemetry grafana', ['Overview', 'Signals', 'Dashboards', 'Alerting policy', 'Rollout']],
  ['PLAT', 'Single sign-on', ['auth'], 'sso saml oidc login authentication sessions security', ['Overview', 'Identity providers', 'Login flows', 'Security review', 'Rollout']],
  ['PLAT', 'Rate limiting gateway', ['gateway'], 'rate limiting api gateway throttling quotas abuse security', ['Overview', 'Limits', 'Gateway changes', 'Monitoring', 'Rollout']],
  ['PLAT', 'Database upgrade to Postgres 17', ['database'], 'postgres database upgrade migration replication downtime backup', ['Overview', 'Upgrade path', 'Testing', 'Cutover plan', 'Rollback']],
  ['PLAT', 'Email delivery service', ['email', 'notifications'], 'email delivery templates bounces unsubscribe dkim notifications', ['Overview', 'Design', 'Templates', 'Monitoring', 'Rollout']],
  ['PLAT', 'Secrets management', ['infra', 'security'], 'secrets vault rotation credentials security kubernetes', ['Overview', 'Design', 'Migration', 'Runbooks']],
];

// Past features that waited for another, often in another project: [waited, for]
export const HISTORY_DEPS = [
  ['Refund automation', 'Payments v2 API'],
  ['Direct debit setup', 'Payments v2 API'],
  ['Mobile checkout', 'Payments v2 API'],
  ['Mobile checkout', 'Checkout redesign'],
  ['Biometric login', 'Single sign-on'],
  ['Observability stack', 'Kubernetes migration'],
  ['Event bus on Kafka', 'Kubernetes migration'],
  ['Settlement reporting', 'Event bus on Kafka'],
  ['Onboarding emails', 'Email delivery service'],
  ['Push notifications v2', 'Email delivery service'],
];

// ---- the current release of each project: what Drift checks ----

// Payments is the original Drift demo, word for word, so its saved answers and the evaluation still apply to it.
const PAY_WORK = {
  // ref: [owner, points, status]
  export: ['Tom Becker', 3, 'doing'], 'export-admin': ['Ana Souza', 2, 'todo'], 'invoice-api': ['Ana Souza', 5, 'doing'],
  'card-payment': ['Ana Souza', 5, 'doing'], paging: ['Tom Becker', 2, 'todo'], reminders: ['Ana Souza', 3, 'doing'],
  'reminder-opt-out': ['Tom Becker', 2, 'todo'], mfa: ['Ana Souza', 3, 'todo'], session: ['Tom Becker', 2, 'todo'],
  'billing-email': ['Tom Becker', 2, 'todo'], abn: ['Tom Becker', 1, 'todo'], audit: ['Ana Souza', 3, 'todo'],
  payto: ['Ana Souza', 5, 'todo'], statement: ['Isla Moreno', 3, 'todo'], overdue: ['Isla Moreno', 2, 'todo'],
};

const txnApi = (() => {
  const string = { type: 'string' };
  const integer = { type: 'integer' };
  const tenant = { name: 'X-Tenant-Id', in: 'header', required: true, schema: string, description: 'Identifies the customer account. Every call needs it.' };
  const idem = { name: 'Idempotency-Key', in: 'header', required: true, schema: string, description: 'The same key on a retry returns the first result instead of charging again.' };
  const id = { name: 'id', in: 'path', required: true, schema: string };
  const body = properties => ({ content: { 'application/json': { schema: { type: 'object', properties } } } });
  return {
    openapi: '3.0.3',
    info: { title: 'Harbourline Transactions API', version: '3.1.0' },
    paths: {
      '/payments': {
        post: {
          summary: 'Take a payment for an invoice',
          parameters: [tenant, idem],
          requestBody: { required: true, ...body({ invoiceId: string, amountCents: integer, method: { type: 'string', enum: ['CARD', 'APPLE_PAY', 'PAYTO'] } }) },
          responses: { 201: { description: 'Payment accepted', ...body({ id: string, status: { type: 'string', enum: ['PENDING', 'SETTLED', 'FAILED'] } }) }, 409: { description: 'Invoice already paid' } },
        },
      },
      '/payments/{id}/refunds': {
        post: {
          summary: 'Refund all or part of a payment',
          parameters: [id, tenant, idem],
          requestBody: { required: true, ...body({ amountCents: integer, reason: string }) },
          responses: { 201: { description: 'Refund created', ...body({ id: string, status: string }) }, 422: { description: 'More than was paid' } },
        },
      },
      '/settlements/{date}': {
        get: {
          summary: 'The settlement report for one day',
          parameters: [{ name: 'date', in: 'path', required: true, schema: string }, tenant],
          responses: { 200: { description: 'The report', ...body({ date: string, totalCents: integer, payments: { type: 'array', items: { type: 'object', properties: { paymentId: string, amountCents: integer } } } }) } },
        },
      },
      '/ledger/entries': {
        get: {
          summary: 'Ledger entries between two dates',
          parameters: [tenant, { name: 'from', in: 'query', schema: string }, { name: 'to', in: 'query', schema: string }],
          responses: { 200: { description: 'Entries, oldest first', ...body({ items: { type: 'array', items: { type: 'object', properties: { id: string, paymentId: string, debitCents: integer, creditCents: integer, createdAt: string } } } }) } },
        },
      },
    },
  };
})();

const auditApi = (() => {
  const string = { type: 'string' };
  const body = properties => ({ content: { 'application/json': { schema: { type: 'object', properties } } } });
  return {
    openapi: '3.0.3',
    info: { title: 'Harbourline Audit API', version: '1.2.0' },
    paths: {
      '/audit/events': {
        post: {
          summary: 'Record something a person did',
          parameters: [{ name: 'X-Tenant-Id', in: 'header', required: true, schema: string, description: 'Identifies the customer account. Every call needs it.' }],
          requestBody: { required: true, ...body({ actorId: string, action: { type: 'string', enum: ['EXPORT', 'PAYMENT', 'REFUND', 'ADMIN_CHANGE'] }, at: string, ip: string }) },
          responses: { 202: { description: 'Recorded' } },
        },
      },
    },
  };
})();

export const RELEASES = {
  PAY: {
    title: 'Customer portal: invoices and payments', lead: 'Ana Souza', start: '2026-11-24', due: '2027-01-29',
    components: ['portal', 'billing'], keywords: 'portal invoices payments export reminders card payto gst audit'.split(' '),
    spec: paySpec, file: { name: BILLING_FILE, json: billingApi }, meeting: payMeeting,
    setup: [['Portal repository, CI and staging', 'Ana Souza', 3], ['Clickable prototype reviewed with Harbourline', 'Isla Moreno', 5], ['Invoice list design', 'Isla Moreno', 3]],
    tickets: payTickets.map(t => {
      const [owner, points, status] = PAY_WORK[t.ref];
      return { ...t, owner, points, status };
    }),
    expected: payExpected,
  },

  TXN: {
    title: 'Transactions API: payments, refunds and settlement', lead: 'Raj Mehta', start: '2026-11-26', due: '2027-01-22',
    components: ['transactions-api', 'ledger'], keywords: 'payments refunds settlement ledger reconciliation idempotency payto api'.split(' '),
    spec: {
      title: 'Transactions API: payments, refunds and settlement spec',
      blocks: [
        p('Agreed with Harbourline finance on 26 November 2026. The portal and the mobile app both take payments through this API.'),
        h('Payments'),
        ul(
          'Every payment request carries an Idempotency-Key header, so a retried request never charges twice.',
          'Amounts are whole cents. The API never accepts dollars with decimals.',
          'A payment is PENDING, SETTLED or FAILED.',
        ),
        h('Refunds'),
        ul(
          'Refunds go back to the original payment method.',
          'A refund can be partial, up to the amount paid.',
          'Refunds over $5,000 need a second person to approve them.',
        ),
        h('Settlement'),
        ul(
          'Card payments settle the next business day.',
          'The settlement report for the previous day is ready by 6 am Sydney time.',
        ),
        h('Ledger'),
        ul(
          'Every payment and refund writes two ledger entries that add up to zero.',
          'Ledger entries are never edited or deleted. A correction is a new entry.',
        ),
        h('Reconciliation'),
        ul(
          'Bank statement lines are matched to payments by reference number every morning.',
          "Lines still unmatched after 3 days go to the finance team's queue.",
        ),
      ],
    },
    file: { name: 'transactions-api.json', json: txnApi },
    meeting: {
      title: 'Harbourline transactions call, 10 December 2026',
      blocks: [
        h('Overview'),
        p('Harbourline finance and the transactions team went through refunds, reconciliation and the settlement report.'),
        h('Key topics'),
        ul(
          'Refunds: finance wants more refunds checked by a second person after two mistakes last month.',
          'Reconciliation: three days is too long for unmatched bank lines before finance hears about them.',
        ),
        h('Decisions'),
        ul(
          'Refunds over $2,000 need a second approver, down from $5,000.',
          'Unmatched bank lines go to the finance queue after 2 days instead of 3.',
        ),
        h('Action items'),
        tasks(
          'Transactions team to update the refund approval rule.',
          'Harbourline finance to name the owner of the reconciliation queue.',
        ),
        h('Open questions'),
        ul('Harbourline to confirm whether a refund to an expired card goes to the bank account on file.'),
      ],
    },
    setup: [['Transactions service skeleton and CI', 'Jae Kim', 3], ['Ledger schema reviewed with finance', 'Kofi Mensah', 3]],
    tickets: [
      { ref: 'payments-endpoint', section: 'Payments', summary: 'Accept payments on POST /payments', owner: 'Raj Mehta', points: 5, status: 'doing',
        story: 'Implement `POST /payments` for the portal and the mobile app.',
        ac: ['Require the `X-Tenant-Id` and `Idempotency-Key` headers.', 'Read `invoiceId`, `amountCents` and `method` from the request.', 'Return 201 with the payment `id` and `status`.'] },
      { ref: 'payment-status', section: 'Payments', summary: 'Track the status of each payment', owner: 'Jae Kim', points: 3, status: 'todo',
        story: 'Keep the status of every payment up to date.',
        ac: ['A payment is PENDING, PAID or FAILED.', 'The status changes when the bank confirms or rejects the payment.'] },
      { ref: 'refunds', section: 'Refunds', summary: 'Refund a payment from the support tool', owner: 'Raj Mehta', points: 3, status: 'todo',
        story: 'Call `POST /payments/{id}/refunds` when support refunds a customer.',
        ac: ['Send `amount` and `reason` in the request.', 'Show the refund in the support tool once it is created.'] },
      { ref: 'refund-approval', section: 'Refunds', summary: 'Second approval for large refunds', owner: 'Jae Kim', points: 3, status: 'todo',
        story: 'Large refunds need a second person.',
        ac: ['Refunds over $5,000 wait until a second person approves them.', 'The person who asked for the refund cannot approve it.'] },
      { ref: 'partial-refund', section: 'Refunds', summary: 'Refund part of a payment', owner: 'Jae Kim', points: 2, status: 'todo',
        story: 'Support sometimes refunds only part of a payment.',
        ac: ['Support can refund part of a payment, up to the amount paid.'] },
      { ref: 'settlement-report', section: 'Settlement', summary: 'Daily settlement report', owner: 'Kofi Mensah', points: 5, status: 'doing',
        story: 'Finance needs one report per day of everything that settled.',
        ac: ['Build the report for the previous day by 9 am Sydney time.', 'List each payment with its amount.'] },
      { ref: 'ledger', section: 'Ledger', summary: 'Write ledger entries for payments and refunds', owner: 'Kofi Mensah', points: 5, status: 'todo',
        story: 'Every movement of money needs a ledger entry.',
        ac: ['Each payment and refund writes one ledger entry.', 'Fix a wrong entry by editing it.'] },
      { ref: 'reconcile', section: 'Reconciliation', summary: 'Match bank lines to payments', owner: 'Kofi Mensah', points: 3, status: 'todo',
        story: 'Find the payment behind each line on the bank statement.',
        ac: ['Match statement lines to payments by reference number every morning.', "Send lines unmatched after 3 days to the finance team's queue."] },
      { ref: 'payto-agreements', section: 'Payments', also: [{ project: 'PAY', section: 'Online payment' }], summary: 'Create PayTo agreements with the bank', owner: 'Raj Mehta', points: 5, status: 'todo',
        story: 'The portal needs PayTo agreements in place so customers can pay with PayTo.',
        ac: ['Create a PayTo agreement when a customer chooses PayTo.', 'Ship in the first release, together with card payments.'] },
      { ref: 'expired-card', summary: 'Refunds to expired cards', owner: 'Jae Kim', points: 2, status: 'todo',
        story: 'Some refunds are for cards that have since expired.',
        ac: ['Send refunds for expired cards to the bank account on file.'] },
    ],
    expected: [
      { ref: 'payment-status', type: 'spec_mismatch', from: 'spec', quote: 'A payment is PENDING, SETTLED or FAILED.', gap: 'Ticket says PAID' },
      { ref: 'refunds', type: 'contract_mismatch', from: 'contract', quote: 'amountCents', gap: 'Ticket sends amount' },
      { ref: 'refunds', type: 'contract_mismatch', from: 'contract', quote: 'Idempotency-Key', gap: 'Required headers missing' },
      { ref: 'refund-approval', type: 'meeting_change', from: 'meeting', quote: 'Refunds over $2,000 need a second approver, down from $5,000.', gap: 'Ticket still says $5,000' },
      { ref: 'settlement-report', type: 'spec_mismatch', from: 'spec', quote: 'The settlement report for the previous day is ready by 6 am Sydney time.', gap: 'Ticket says 9 am' },
      { ref: 'ledger', type: 'spec_mismatch', from: 'spec', quote: 'Every payment and refund writes two ledger entries that add up to zero.', gap: 'Ticket writes one entry' },
      { ref: 'ledger', type: 'spec_mismatch', from: 'spec', quote: 'Ledger entries are never edited or deleted. A correction is a new entry.', gap: 'Ticket edits entries' },
      { ref: 'reconcile', type: 'meeting_change', from: 'meeting', quote: 'Unmatched bank lines go to the finance queue after 2 days instead of 3.', gap: 'Ticket still says 3 days' },
      { ref: 'payto-agreements', type: 'meeting_change', from: 'meeting', quote: 'PayTo moves to the second release. The first release takes cards only.', gap: 'Decided in the Payments call: PayTo is not in the first release', project: 'PAY' },
      { ref: 'expired-card', type: 'unknown', from: 'meeting', quote: 'Harbourline to confirm whether a refund to an expired card goes to the bank account on file.', gap: 'Not agreed yet' },
    ],
  },

  MOB: {
    title: 'Mobile app: bills and payments', lead: 'Lena Novak', start: '2026-11-28', due: '2027-02-12',
    components: ['mobile', 'checkout'], keywords: 'mobile bills payments apple pay google pay push reminders face id offline'.split(' '),
    spec: {
      title: 'Mobile app: bills and payments spec',
      blocks: [
        p('Agreed with Harbourline digital on 28 November 2026. The app takes payments through the Transactions API and signs people in through the platform team.'),
        h('Bills'),
        ul(
          'The app shows the same bills as the portal: the last 24 months, newest first.',
          'Customers can open a bill as a PDF.',
        ),
        h('Paying in the app'),
        ul(
          'Customers pay by card, Apple Pay or Google Pay.',
          'The app asks for Face ID, Touch ID or the device passcode before it sends a payment.',
        ),
        h('Reminders'),
        ul(
          "Push reminders follow the same schedule as the portal's reminder emails.",
          'Customers can turn push reminders off in the app settings.',
        ),
        h('Signing in'),
        ul(
          'Customers sign in with the same account as the portal.',
          'The app keeps customers signed in for 30 days, then asks for the password again.',
        ),
        h('Offline'),
        ul('Bills already loaded can be read offline. Paying needs a connection.'),
      ],
    },
    file: null, // the app uses the Transactions API's file, on that project's spec
    meeting: {
      title: 'Harbourline mobile call, 11 December 2026',
      blocks: [
        h('Overview'),
        p("Harbourline's digital team tried the beta of the app on their own phones."),
        h('Key topics'),
        ul(
          'Google Pay: the bank cannot support it before launch.',
          "Signing in: Harbourline's security team wants the app to ask for the password more often.",
        ),
        h('Decisions'),
        ul(
          'Google Pay moves to a later release. The app launches with card and Apple Pay.',
          'The app asks for the password again after 7 days, not 30.',
        ),
        h('Action items'),
        tasks(
          'Mobile team to change how long the app keeps people signed in.',
          'Harbourline to send the App Store screenshots.',
        ),
        h('Open questions'),
        ul('Harbourline to confirm whether customers with several business accounts can switch between them in the app.'),
      ],
    },
    setup: [['App shell, navigation and CI builds', 'Lena Novak', 5], ['Beta build for Harbourline', 'Sam Okafor', 2]],
    tickets: [
      { ref: 'bills', section: 'Bills', summary: 'Show bills in the app', owner: 'Fatima Zahra', points: 3, status: 'doing',
        story: 'Customers see their bills on the home screen.',
        ac: ['Show bills from the last 12 months, newest first.', 'Tapping a bill shows its total, due date and status.'] },
      { ref: 'bill-pdf', section: 'Bills', summary: 'Open a bill as a PDF', owner: 'Diego Alvarez', points: 2, status: 'todo',
        story: 'Customers want the same document they get by email.',
        ac: ['Tapping Download opens the bill as a PDF.'] },
      { ref: 'pay-in-app', section: 'Paying in the app', also: [{ project: 'TXN', section: 'Payments' }], summary: 'Pay a bill in the app', owner: 'Lena Novak', points: 5, status: 'doing',
        story: 'Call `POST /payments` when the customer confirms a payment.',
        ac: ['Send `invoiceId`, `amount` and `method` in the request.', 'Customers can pay by card, Apple Pay or Google Pay.'] },
      { ref: 'confirm-payment', section: 'Paying in the app', summary: 'Confirm payments with Face ID', owner: 'Diego Alvarez', points: 3, status: 'todo',
        story: 'Stop someone else paying from an unlocked phone.',
        ac: ['Ask for Face ID or Touch ID before sending a payment.'] },
      { ref: 'push-reminders', section: 'Reminders', also: [{ project: 'PAY', section: 'Payment reminders' }], summary: 'Push payment reminders', owner: 'Fatima Zahra', points: 3, status: 'todo',
        story: 'Remind customers about unpaid bills with a push notification.',
        ac: ['Send a push reminder 7 days before the due date.', 'Send another 1 day after the due date.'] },
      { ref: 'push-off', section: 'Reminders', summary: 'Turn push reminders off', owner: 'Fatima Zahra', points: 1, status: 'todo',
        story: 'Some customers do not want push reminders.',
        ac: ['Customers can turn push reminders off in the app settings.'] },
      { ref: 'stay-signed-in', section: 'Signing in', summary: 'Keep customers signed in', owner: 'Diego Alvarez', points: 2, status: 'todo',
        story: 'Customers should not have to type their password every time.',
        ac: ['Keep customers signed in for 30 days.'] },
      { ref: 'offline', section: 'Offline', summary: 'Read bills offline', owner: 'Lena Novak', points: 5, status: 'todo',
        story: 'The app should still be useful without a connection.',
        ac: ['Bills already loaded open without a connection.', 'Payments made offline are queued and sent when the phone reconnects.'] },
      { ref: 'switch-accounts', summary: 'Switch between business accounts', owner: 'Sam Okafor', points: 3, status: 'todo',
        story: 'Some customers look after several businesses.',
        ac: ['Customers with several accounts can switch between them from the menu.'] },
    ],
    expected: [
      { ref: 'bills', type: 'spec_mismatch', from: 'spec', quote: 'The app shows the same bills as the portal: the last 24 months, newest first.', gap: 'Ticket says 12 months' },
      { ref: 'pay-in-app', type: 'contract_mismatch', from: 'contract', quote: 'amountCents', gap: 'Ticket sends amount (Transactions API)', project: 'TXN' },
      { ref: 'pay-in-app', type: 'contract_mismatch', from: 'contract', quote: 'Idempotency-Key', gap: 'Required headers missing (Transactions API)', project: 'TXN' },
      { ref: 'pay-in-app', type: 'meeting_change', from: 'meeting', quote: 'Google Pay moves to a later release. The app launches with card and Apple Pay.', gap: 'Ticket still has Google Pay' },
      { ref: 'confirm-payment', type: 'spec_mismatch', from: 'spec', quote: 'The app asks for Face ID, Touch ID or the device passcode before it sends a payment.', gap: 'No passcode fallback' },
      { ref: 'push-reminders', type: 'meeting_change', from: 'meeting', quote: 'Send the first reminder 3 days before the due date instead of 7.', gap: 'Decided in the Payments call: 3 days, not 7', project: 'PAY' },
      { ref: 'stay-signed-in', type: 'meeting_change', from: 'meeting', quote: 'The app asks for the password again after 7 days, not 30.', gap: 'Ticket still says 30 days' },
      { ref: 'offline', type: 'spec_mismatch', from: 'spec', quote: 'Bills already loaded can be read offline. Paying needs a connection.', gap: 'Ticket queues offline payments' },
      { ref: 'switch-accounts', type: 'unknown', from: 'meeting', quote: 'Harbourline to confirm whether customers with several business accounts can switch between them in the app.', gap: 'Not agreed yet' },
    ],
  },

  PLAT: {
    title: 'Identity and audit for launch', lead: 'Mei Chen', start: '2026-11-20', due: '2027-01-15',
    components: ['auth', 'audit'], keywords: 'sign-in mfa sessions audit log retention email security'.split(' '),
    spec: {
      title: 'Identity and audit: platform spec',
      blocks: [
        p('Agreed with Harbourline security on 20 November 2026. The portal and the mobile app use these services for sign-in, sessions, the audit log and email.'),
        h('Sign-in'),
        ul(
          'Account admins must use multi-factor authentication.',
          'Customers sign in with their email address and a password, or with a passkey.',
        ),
        h('Sessions'),
        ul(
          'Web sessions end after 30 minutes without activity.',
          'The mobile app keeps customers signed in for 30 days.',
        ),
        h('Audit log'),
        ul(
          'Every export, payment and refund is logged with the user, the time and the IP address.',
          'Log entries are kept for 7 years.',
          'Nobody can edit or delete a log entry.',
        ),
        h('Email'),
        ul(
          'Every email comes from billing@harbourline.com.au.',
          'Every email has an unsubscribe link, except receipts.',
        ),
      ],
    },
    file: { name: 'audit-api.json', json: auditApi },
    meeting: {
      title: 'Harbourline security meeting, 8 December 2026',
      blocks: [
        h('Overview'),
        p("Harbourline's security team reviewed sign-in, sessions and the audit log before launch."),
        h('Key topics'),
        ul(
          'Audit: the auditors also want changes to account admins on the record.',
          'Sessions: 30 minutes is fine for customers, but admins should be signed out sooner.',
        ),
        h('Decisions'),
        ul(
          'Admin sessions end after 15 minutes without activity. Everyone else stays at 30 minutes.',
          'The audit log also records every change to who is an account admin.',
        ),
        h('Action items'),
        tasks(
          'Platform team to add admin changes to the audit log.',
          'Harbourline to book the penetration test.',
        ),
        h('Open questions'),
        ul('Harbourline to confirm whether the audit log must be stored in Australia.'),
      ],
    },
    setup: [['Identity service on the new cluster', 'Omar Haddad', 3], ['Threat model with Harbourline security', 'Hannah Weiss', 3]],
    tickets: [
      { ref: 'mfa-enrol', section: 'Sign-in', summary: 'Multi-factor enrolment for account admins', owner: 'Hannah Weiss', points: 3, status: 'doing',
        story: 'Admins set up a second factor before they can sign in again.',
        ac: ['Account admins set up an authenticator app or a passkey at their next sign-in.'] },
      { ref: 'web-session', section: 'Sessions', also: [{ project: 'PAY', section: 'Sign-in' }], summary: 'Session timeout service', owner: 'Hannah Weiss', points: 3, status: 'todo',
        story: 'One place that decides when a web session ends, for every Harbourline product.',
        ac: ['End every web session after 30 minutes without activity.'] },
      { ref: 'mobile-tokens', section: 'Sessions', also: [{ project: 'MOB', section: 'Signing in' }], summary: 'Refresh tokens for the mobile app', owner: 'Mei Chen', points: 3, status: 'todo',
        story: 'The mobile app swaps a refresh token for a new session.',
        ac: ['Mobile refresh tokens last 30 days.'] },
      { ref: 'audit-events', section: 'Audit log', summary: 'Audit event API', owner: 'Omar Haddad', points: 5, status: 'doing',
        story: 'Other services call `POST /audit/events` to record what a person did.',
        ac: ['Send `userId`, `action` and `timestamp` in the request.'] },
      { ref: 'audit-retention', section: 'Audit log', summary: 'Keep audit entries', owner: 'Omar Haddad', points: 2, status: 'todo',
        story: 'Audit entries pile up quickly.',
        ac: ['Delete audit entries after 2 years.'] },
      { ref: 'audit-scope', section: 'Audit log', summary: 'Log exports, payments and refunds', owner: 'Hannah Weiss', points: 3, status: 'todo',
        story: 'Decide what goes in the audit log.',
        ac: ['Log every export, payment and refund with the user, the time and the IP address.'] },
      { ref: 'emails', section: 'Email', summary: 'Send every email from one address', owner: 'Mei Chen', points: 2, status: 'todo',
        story: 'Customers should recognise Harbourline emails.',
        ac: ['Every email comes from billing@harbourline.com.au.', 'Every email has an unsubscribe link.'] },
      { ref: 'data-residency', summary: 'Choose where the audit log is stored', owner: 'Omar Haddad', points: 2, status: 'todo',
        story: 'The audit log needs a home before launch.',
        ac: ['Store audit entries in the Sydney region.'] },
    ],
    expected: [
      { ref: 'web-session', type: 'meeting_change', from: 'meeting', quote: 'Admin sessions end after 15 minutes without activity. Everyone else stays at 30 minutes.', gap: 'Admins need 15 minutes' },
      { ref: 'mobile-tokens', type: 'meeting_change', from: 'meeting', quote: 'The app asks for the password again after 7 days, not 30.', gap: 'Decided in the Mobile call: 7 days, not 30', project: 'MOB' },
      { ref: 'audit-events', type: 'contract_mismatch', from: 'contract', quote: 'actorId', gap: 'Ticket sends userId' },
      { ref: 'audit-events', type: 'contract_mismatch', from: 'contract', quote: 'X-Tenant-Id', gap: 'Required header missing' },
      { ref: 'audit-events', type: 'spec_mismatch', from: 'spec', quote: 'Every export, payment and refund is logged with the user, the time and the IP address.', gap: 'IP address missing' },
      { ref: 'audit-retention', type: 'spec_mismatch', from: 'spec', quote: 'Log entries are kept for 7 years.', gap: 'Ticket deletes after 2 years' },
      { ref: 'audit-scope', type: 'meeting_change', from: 'meeting', quote: 'The audit log also records every change to who is an account admin.', gap: 'Admin changes missing' },
      { ref: 'emails', type: 'spec_mismatch', from: 'spec', quote: 'Every email has an unsubscribe link, except receipts.', gap: 'Receipts must not have one' },
      { ref: 'data-residency', type: 'unknown', from: 'meeting', quote: 'Harbourline to confirm whether the audit log must be stored in Australia.', gap: 'Not agreed yet' },
    ],
  },
};

// The current releases wait on each other too: [waits, for]
export const RELEASE_DEPS = [['PAY', 'TXN'], ['MOB', 'TXN'], ['PAY', 'PLAT'], ['MOB', 'PLAT']];

// Agreed, but nobody has planned them yet: each is a spec page without an epic, which is what Plan offers to plan.
export const UPCOMING = {
  PAY: { title: 'Apple Pay at checkout: spec', blocks: [
    p('Harbourline wants business customers to pay an invoice with Apple Pay in the portal, without typing a card number.'),
    h('Checkout page'),
    ul('Show the Apple Pay button above the card form when the browser supports it.', 'Show the 1.1% card surcharge before the customer confirms.', 'Show a clear message when the customer cancels or the payment fails.'),
    h('Payments API'),
    ul('Send Apple Pay payments to the Transactions API with the method APPLE_PAY.', 'Store the payment method on the invoice so finance can report on it.'),
  ] },
  TXN: { title: 'Instant refunds: spec', blocks: [
    p("Harbourline's customers want small refunds straight away instead of after the next settlement."),
    h('Refund rules'),
    ul('Refund up to $200 instantly from the support tool.', 'Block an instant refund when the payment has not settled yet.', 'Limit each customer to three instant refunds a month.'),
    h('Ledger'),
    ul('Write two ledger entries for every instant refund.', 'Add instant refunds to the daily settlement report.'),
  ] },
  MOB: { title: 'Invoice reminders widget: spec', blocks: [
    p("Harbourline's digital team wants the next bill on the phone's home screen."),
    h('iOS widget'),
    ul('Show the next bill, its due date and its total on an iOS home screen widget.', 'Open the bill in the app when the customer taps the widget.'),
    h('Android widget'),
    ul('Show the next bill, its due date and its total on an Android home screen widget.', 'Hide amounts on the widget when the phone is locked.'),
  ] },
  PLAT: { title: 'Single sign-on for Harbourline staff: spec', blocks: [
    p('Harbourline staff want to use the company login they already have for our tools.'),
    h('Login'),
    ul('Support SAML login for Harbourline staff.', 'Block password login for staff once single sign-on is on.', 'Sign staff out when their company session ends.'),
    h('Audit'),
    ul('Record every staff sign-in in the audit log with the user, the time and the IP address.', 'Alert the security team after five failed staff sign-ins in ten minutes.'),
  ] },
};
