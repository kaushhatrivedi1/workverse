// The client's Billing API as an OpenAPI file. "Load demo data" attaches it to the demo spec page.
const string = { type: 'string' };
const integer = { type: 'integer' };
const tenant = { name: 'X-Tenant-Id', in: 'header', required: true, schema: string, description: 'Identifies the customer account. Every call needs it.' };
const id = { name: 'id', in: 'path', required: true, schema: string };
const body = properties => ({ content: { 'application/json': { schema: { type: 'object', properties } } } });

export const CONTRACT_FILE = 'billing-api.json';

export const contract = {
  openapi: '3.0.3',
  info: { title: 'Harbourline Billing API', version: '2.4.0' },
  paths: {
    '/customers/{id}/invoices': {
      get: {
        summary: 'List invoices for a customer',
        parameters: [id, tenant, { name: 'page', in: 'query', schema: integer }, { name: 'pageSize', in: 'query', schema: integer }],
        responses: {
          200: {
            description: 'Invoices, newest first',
            ...body({ items: { type: 'array', items: { type: 'object', properties: { id: string, number: string, issueDate: string, dueDate: string, totalCents: integer, gstCents: integer, status: { type: 'string', enum: ['PAID', 'DUE', 'OVERDUE'] } } } }, nextPage: integer }),
          },
        },
      },
    },
    '/invoices/{id}/document': {
      get: {
        summary: 'Download an invoice as a PDF',
        parameters: [id, tenant],
        responses: { 200: { description: 'The invoice', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } } },
      },
    },
    '/payments': {
      post: {
        summary: 'Pay an invoice',
        parameters: [tenant, { name: 'Idempotency-Key', in: 'header', required: true, schema: string }],
        requestBody: { required: true, ...body({ invoiceId: string, amountCents: integer, method: { type: 'string', enum: ['CARD', 'PAYTO'] } }) },
        responses: { 201: { description: 'Payment accepted', ...body({ id: string, status: string }) }, 409: { description: 'Invoice already paid' } },
      },
    },
    '/customers/{id}': {
      patch: {
        summary: 'Update customer details',
        parameters: [id, tenant],
        requestBody: { required: true, ...body({ billingEmail: string, abn: string }) },
        responses: { 200: { description: 'The updated customer', ...body({ id: string, name: string, billingEmail: string, abn: string }) } },
      },
    },
  },
};
