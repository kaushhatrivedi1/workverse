// The demo story: a customer portal built for a client called Harbourline. One spec, one client call, one API
// contract and fifteen tickets, with gaps planted between them. `expected` lists every planted gap.

// Page bodies are written as blocks, so the same text can become Confluence markup or plain text for checking quotes.
const h = text => ({ h: text });
const p = text => ({ p: text });
const ul = (...items) => ({ ul: items });
const tasks = (...items) => ({ tasks: items });

export const specPage = {
  title: 'Customer portal: invoices and payments spec',
  blocks: [
    p('Agreed with Harbourline on 24 November 2026. This page is the source of truth for the first release of the customer portal.'),
    h('Invoice list'),
    ul(
      'Customers see invoices from the last 24 months, newest first.',
      'Each row shows the invoice number, issue date, due date, total and status.',
      'The list shows 25 invoices per page.',
    ),
    h('Invoice export'),
    ul(
      'Customers can export an invoice as a PDF.',
      'GST appears on its own line, separate from the total.',
      'Only account admins can export invoices.',
    ),
    h('Payment reminders'),
    ul(
      'The portal emails a reminder 7 days before the due date and again 1 day after it.',
      'An admin can turn reminders off for the whole account.',
    ),
    h('Online payment'),
    ul(
      'Customers can pay by card or PayTo.',
      'Card payments show the 1.1% surcharge before the customer confirms.',
      'Customers must pay an invoice in full. Part payments are not accepted.',
    ),
    h('Sign-in'),
    ul(
      'Account admins must use multi-factor authentication.',
      'The portal signs people out after 30 minutes without activity.',
    ),
    h('Customer profile'),
    ul(
      'Account admins can change the billing email.',
      'The ABN must be 11 digits.',
    ),
    h('Audit log'),
    ul(
      'Every export and payment is logged with the user, the time and the IP address.',
      'Log entries are kept for 7 years.',
    ),
  ],
};

// Follows what Atlassian says Loom's meeting notes contain: a recap, decisions, action items and follow-ups.
export const meetingPage = {
  title: 'Harbourline weekly call, 9 December 2026',
  blocks: [
    h('Overview'),
    p('Harbourline and the portal team reviewed progress on reminders and payments ahead of the first release.'),
    h('Key topics'),
    ul(
      'Reminders: Harbourline finds that customers ignore an email sent a week early.',
      'Payments: the PayTo agreement with the bank will not be signed before launch.',
      'Sign-in: the team walked through multi-factor authentication and Harbourline was happy with it.',
    ),
    h('Decisions'),
    ul(
      'Send the first reminder 3 days before the due date instead of 7.',
      'PayTo moves to the second release. The first release takes cards only.',
    ),
    h('Action items'),
    tasks(
      'Portal team to update the reminder schedule.',
      'Harbourline to send the new logo.',
    ),
    h('Open questions'),
    ul('Harbourline to confirm what goes in the yearly statement and whether it is a PDF.'),
  ],
};

/** Added to the meeting notes' Decisions by hand during the demo, to show the watcher reacting. */
export const liveDecision = 'Customers want CSV export as well as PDF, and any portal user can export, not just admins.';

// `section` links the ticket to that heading of the spec. Tickets without one show off suggested links.
export const tickets = [
  { ref: 'export', section: 'Invoice export', summary: 'Add export button to the invoices page',
    story: 'As a customer I want to export an invoice so that I can send it to my accountant.',
    ac: ['Each invoice row has an Export button.', 'Clicking Export downloads the invoice.'] },
  { ref: 'export-admin', section: 'Invoice export', summary: 'Restrict invoice export to account admins',
    story: 'Only account admins may export invoices.',
    ac: ['People who are not admins do not see the Export button.', 'A direct request from someone who is not an admin returns 403.'] },
  { ref: 'invoice-api', section: 'Invoice list', summary: 'Load invoices from the Billing API',
    story: 'Call `GET /customers/{id}/invoices` and show the result in the invoice list.',
    ac: ['Read `invoiceId`, `issueDate`, `dueDate`, `total` and `status` from each invoice.', 'Show an error message if the call fails.'] },
  { ref: 'card-payment', section: 'Online payment', summary: 'Pay an invoice by card',
    story: 'Call `POST /payments` when the customer confirms a card payment.',
    ac: ['Send `invoiceId`, `amount` and `method` in the request.', 'Show a receipt when the payment is accepted.'] },
  { ref: 'paging', section: 'Invoice list', summary: 'Add paging to the invoice list',
    story: 'Customers with many invoices need pages.',
    ac: ['Show 50 invoices per page, newest first.', 'Show invoices from the last 24 months.'] },
  { ref: 'reminders', section: 'Payment reminders', summary: 'Send payment reminder emails',
    story: 'Remind customers by email about unpaid invoices.',
    ac: ['Send one email 7 days before the due date.', 'Send one email 1 day after the due date.'] },
  { ref: 'reminder-opt-out', section: 'Payment reminders', summary: 'Let customers turn off reminders',
    story: 'Customers who do not want reminders can switch them off.',
    ac: ['Each user can turn reminders off for themselves on their profile page.'] },
  { ref: 'mfa', section: 'Sign-in', summary: 'Require multi-factor authentication for admins',
    story: 'Admin accounts need a second factor.',
    ac: ['Account admins must set up multi-factor authentication at their next sign-in.', 'Other users are not asked for a second factor.'] },
  { ref: 'session', section: 'Sign-in', summary: 'Sign out inactive users',
    story: 'End a session when nobody is using it.',
    ac: ['Sign the user out after 60 minutes without activity.'] },
  { ref: 'billing-email', section: 'Customer profile', summary: 'Edit the billing email',
    story: 'Call `PATCH /customers/{id}` with the `X-Tenant-Id` header to save the change.',
    ac: ['Account admins can change the billing email.', 'Send `billingEmail` in the request.'] },
  { ref: 'abn', section: 'Customer profile', summary: 'Check the ABN on the profile page',
    story: 'Stop people saving a wrong ABN.',
    ac: ['The ABN must be 11 digits.', 'Show a message next to the field when it is not.'] },
  { ref: 'audit', section: 'Audit log', summary: 'Log exports and payments',
    story: 'Keep a record of who exported or paid what.',
    ac: ['Log every export and payment with the user and the time.'] },
  { ref: 'payto', section: 'Online payment', summary: 'Pay an invoice with PayTo',
    story: 'Add PayTo as a payment method for the first release.',
    ac: ['Customers can choose PayTo at checkout.', 'Customers can pay part of an invoice.'] },
  { ref: 'statement', summary: 'Download a yearly statement',
    story: 'As a customer I want a statement for the financial year.',
    ac: ['Customers can download a yearly statement from the portal.'] },
  { ref: 'overdue', summary: 'Highlight overdue invoices',
    story: 'Make overdue invoices easy to spot.',
    ac: ['Overdue invoices appear in red at the top of the list.'] },
];

// Every gap planted above. `quote` is the evidence and `from` says which source it is in. `live` gaps only exist
// once liveDecision has been added to the meeting notes. Tickets not listed here are correct and must stay quiet.
export const expected = [
  { ref: 'export', type: 'spec_mismatch', from: 'spec', quote: 'Customers can export an invoice as a PDF.', gap: 'Ticket does not say PDF' },
  { ref: 'export', type: 'spec_mismatch', from: 'spec', quote: 'GST appears on its own line, separate from the total.', gap: 'GST line missing' },
  { ref: 'export', type: 'unknown', from: 'ticket', quote: 'Clicking Export downloads the invoice.', gap: 'What happens when the download fails' },
  { ref: 'invoice-api', type: 'contract_mismatch', from: 'contract', quote: 'X-Tenant-Id', gap: 'Required header missing' },
  { ref: 'invoice-api', type: 'contract_mismatch', from: 'ticket', quote: 'invoiceId', gap: 'Contract returns id' },
  { ref: 'invoice-api', type: 'contract_mismatch', from: 'contract', quote: 'totalCents', gap: 'Ticket reads total' },
  { ref: 'card-payment', type: 'contract_mismatch', from: 'contract', quote: 'amountCents', gap: 'Ticket sends amount' },
  { ref: 'card-payment', type: 'contract_mismatch', from: 'contract', quote: 'Idempotency-Key', gap: 'Required headers missing' },
  { ref: 'card-payment', type: 'spec_mismatch', from: 'spec', quote: 'Card payments show the 1.1% surcharge before the customer confirms.', gap: 'Surcharge missing' },
  { ref: 'paging', type: 'spec_mismatch', from: 'spec', quote: 'The list shows 25 invoices per page.', gap: 'Ticket says 50' },
  { ref: 'reminders', type: 'meeting_change', from: 'meeting', quote: 'Send the first reminder 3 days before the due date instead of 7.', gap: 'Ticket still says 7 days' },
  { ref: 'reminder-opt-out', type: 'spec_mismatch', from: 'spec', quote: 'An admin can turn reminders off for the whole account.', gap: 'Ticket makes it per user' },
  { ref: 'session', type: 'spec_mismatch', from: 'spec', quote: 'The portal signs people out after 30 minutes without activity.', gap: 'Ticket says 60 minutes' },
  { ref: 'audit', type: 'spec_mismatch', from: 'spec', quote: 'Every export and payment is logged with the user, the time and the IP address.', gap: 'IP address missing' },
  { ref: 'audit', type: 'spec_mismatch', from: 'spec', quote: 'Log entries are kept for 7 years.', gap: 'Retention missing' },
  { ref: 'payto', type: 'meeting_change', from: 'meeting', quote: 'PayTo moves to the second release. The first release takes cards only.', gap: 'Ticket still in first release' },
  { ref: 'payto', type: 'spec_mismatch', from: 'spec', quote: 'Part payments are not accepted.', gap: 'Ticket allows part payment' },
  { ref: 'statement', type: 'unknown', from: 'meeting', quote: 'Harbourline to confirm what goes in the yearly statement and whether it is a PDF.', gap: 'Contents and format not agreed' },
  { ref: 'overdue', type: 'spec_mismatch', from: 'spec', quote: 'Customers see invoices from the last 24 months, newest first.', gap: 'Ticket puts overdue first' },
  { ref: 'export', type: 'meeting_change', from: 'live', quote: 'Customers want CSV export as well as PDF', gap: 'CSV missing', live: true },
  { ref: 'export-admin', type: 'meeting_change', from: 'live', quote: 'any portal user can export, not just admins', gap: 'Ticket still admin only', live: true },
];
