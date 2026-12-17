// Fifteen edits people really make to a page that change nothing about what was agreed. Each is applied on its own to
// the freshly loaded demo, and must not raise a single new finding.
// Rewordings are of lines no planted gap rests on. Rewording a line that a gap does rest on replaces that finding with
// the same gap under a new id, which isn't a false alarm, but would bring it back if the PM had dismissed it.

const reword = (from, to) => adf => {
  let found = 0;
  const visit = n => { if (n.type === 'text' && n.text.includes(from)) { found++; n.text = n.text.replace(from, to); } (n.content ?? []).forEach(visit); };
  visit(adf);
  if (found !== 1) throw new Error(`"${from}" is on the page ${found} times`);
};
const textOf = n => (n.type === 'text' ? n.text : (n.content ?? []).map(textOf).join(''));
const headingAt = (adf, text) => { const i = adf.content.findIndex(n => n.type === 'heading' && textOf(n) === text); if (i < 0) throw new Error(`No heading "${text}"`); return i; };
const listUnder = (adf, text) => adf.content[headingAt(adf, text) + 1];

export const harmless = [
  // small slips and formatting
  { page: 'spec', what: 'A typo slips in', edit: reword('the invoice number, issue date', 'the invoce number, issue date') },
  { page: 'notes', what: 'A typo slips into the notes', edit: reword('customers ignore an email', 'customers ingore an email') },
  { page: 'spec', what: 'A full stop is dropped', edit: reword('change the billing email.', 'change the billing email') },
  { page: 'spec', what: 'Capitals and spacing change', edit: reword('The ABN must be 11 digits.', 'The  ABN must be 11 Digits .') },
  { page: 'spec', what: 'A line is made bold', edit: adf => { listUnder(adf, 'Payment reminders').content[0].content[0].content[0].marks = [{ type: 'strong' }]; } },
  { page: 'notes', what: 'Bullets become a numbered list', edit: adf => { listUnder(adf, 'Decisions').type = 'orderedList'; } },
  { page: 'spec', what: 'Two bullets swap places', edit: adf => { listUnder(adf, 'Online payment').content.reverse(); } },
  { page: 'spec', what: 'A section moves up the page', edit: adf => { const moved = adf.content.splice(headingAt(adf, 'Audit log'), 2); adf.content.splice(headingAt(adf, 'Sign-in'), 0, ...moved); } },
  // the same thing in other words
  { page: 'spec', what: 'The introduction is reworded', edit: reword('This page is the source of truth for the first release of the customer portal.', 'Treat this page as the reference for release one of the customer portal.') },
  { page: 'spec', what: 'A requirement is reworded (invoice list)', edit: reword('Each row shows the invoice number, issue date, due date, total and status.', 'For every invoice, the row has its number, issue date, due date, total and status.') },
  { page: 'spec', what: 'A requirement is reworded (sign-in)', edit: reword('Account admins must use multi-factor authentication.', 'Multi-factor authentication is mandatory for account admins.') },
  { page: 'spec', what: 'A requirement is reworded (payment)', edit: reword('Customers can pay by card or PayTo.', 'PayTo and cards are the two ways customers can pay.') },
  { page: 'spec', what: 'A requirement is reworded (profile)', edit: reword('Account admins can change the billing email.', 'The billing email can be updated by account admins.') },
  // notes that decide nothing
  { page: 'notes', what: 'The recap is reworded', edit: reword('Harbourline and the portal team reviewed progress on reminders and payments ahead of the first release.', 'We went through where reminders and payments are up to before release one.') },
  { page: 'notes', what: 'The next call is added', edit: adf => { adf.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'The next call is on 16 December at 10 am.' }] }); } },
];
