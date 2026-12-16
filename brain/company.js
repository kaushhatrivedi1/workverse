// The demo company: a mid-size software team with a year of real-looking history. Deterministic, so
// every judge sees the same company. In the Forge app the same shapes are filled from Jira, Confluence,
// GitHub (via Jira development info) and the roster stored in Forge SQL; this file is only the seed.

export const NOW = '2026-12-09';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const day = 864e5;
export const iso = t => new Date(t).toISOString().slice(0, 10);
export const addDays = (d, n) => iso(Date.parse(d) + n * day);

export const TEAMS = [
  { id: 'pay', name: 'Payments', key: 'PAY', repo: 'northwind/payments-service', color: '#4be3ac' },
  { id: 'plat', name: 'Platform', key: 'PLAT', repo: 'northwind/platform', color: '#8fd3ff' },
  { id: 'mob', name: 'Mobile', key: 'MOB', repo: 'northwind/mobile-app', color: '#e28bff' },
  { id: 'grow', name: 'Growth', key: 'GRO', repo: 'northwind/web-app', color: '#ffb547' },
];

// name, role, team, skills (1-5), capacity in story points per two-week sprint, timezone, joined
const ROSTER = [
  ['Priya Raman', 'Engineering manager', 'pay', { planning: 5, payments: 4, api: 3 }, 6, 'America/New_York', '2021-03-01'],
  ['Raj Mehta', 'Staff engineer', 'pay', { payments: 5, api: 5, postgres: 4, security: 4 }, 16, 'America/New_York', '2020-06-15'],
  ['Ana Souza', 'Senior backend engineer', 'pay', { api: 5, node: 5, postgres: 4, payments: 3 }, 18, 'America/Sao_Paulo', '2022-01-10'],
  ['Tom Becker', 'Frontend engineer', 'pay', { react: 4, css: 4, design: 3, accessibility: 3 }, 16, 'Europe/Berlin', '2023-04-03'],
  ['Mei Chen', 'Platform lead', 'plat', { devops: 5, kubernetes: 5, security: 4, observability: 4 }, 12, 'America/Los_Angeles', '2020-09-01'],
  ['Omar Haddad', 'Site reliability engineer', 'plat', { devops: 4, observability: 5, kubernetes: 3, postgres: 3 }, 16, 'Europe/London', '2022-07-18'],
  ['Jae Kim', 'Backend engineer', 'plat', { node: 4, api: 4, data: 3, kafka: 4 }, 18, 'Asia/Seoul', '2023-02-13'],
  ['Lena Novak', 'Mobile tech lead', 'mob', { ios: 5, android: 4, react: 3, design: 3 }, 12, 'Europe/Prague', '2021-05-24'],
  ['Diego Alvarez', 'iOS engineer', 'mob', { ios: 4, swift: 5, accessibility: 3 }, 18, 'America/Mexico_City', '2022-10-03'],
  ['Fatima Zahra', 'Android engineer', 'mob', { android: 5, kotlin: 5, qa: 3 }, 18, 'Africa/Casablanca', '2023-08-21'],
  ['Sam Okafor', 'QA engineer', 'mob', { qa: 5, automation: 4, accessibility: 3 }, 16, 'Africa/Lagos', '2022-03-07'],
  ['Hannah Weiss', 'Growth engineer', 'grow', { react: 5, experiments: 4, data: 3, css: 3 }, 18, 'Europe/Berlin', '2022-05-16'],
  ['Kofi Mensah', 'Data engineer', 'grow', { data: 5, postgres: 4, ml: 3, kafka: 3 }, 16, 'Europe/London', '2021-11-08'],
  ['Isla Moreno', 'Product designer', 'grow', { design: 5, research: 4, accessibility: 4, css: 3 }, 14, 'America/Chicago', '2023-01-09'],
];

// leave in the coming weeks, so the planner has real conflicts to work around
const LEAVE = {
  'Ana Souza': [['2026-12-14', '2026-12-18', 'Vacation']],
  'Raj Mehta': [['2026-12-24', '2027-01-01', 'Holidays']],
  'Diego Alvarez': [['2026-12-21', '2027-01-04', 'Parental leave']],
  'Tom Becker': [['2026-12-28', '2027-01-01', 'Holidays']],
  'Kofi Mensah': [['2026-12-10', '2026-12-11', 'Conference']],
};

// feature history: [team, title, components, keywords, confluence headings]
const FEATURES = [
  ['pay', 'Checkout redesign', ['checkout', 'web'], 'checkout cart payment form card wallet redesign conversion stripe address validation', ['Overview', 'Goals and non-goals', 'User flows', 'API changes', 'Payment provider integration', 'Rollout and feature flags', 'Risks', 'Open questions']],
  ['pay', 'Payments v2 API', ['payments-api'], 'payments api idempotency refunds webhooks rest versioning stripe ledger', ['Overview', 'API design', 'Data model', 'Migration plan', 'Security review', 'Rollout', 'Risks']],
  ['pay', 'Refund automation', ['payments-api', 'support'], 'refund automation support rules webhook ledger approval', ['Overview', 'Rules', 'API changes', 'Support tooling', 'Rollout']],
  ['pay', 'Subscription billing', ['billing'], 'subscription billing plans invoices proration trial renewal dunning stripe', ['Overview', 'Plans and pricing model', 'Billing engine', 'Emails and dunning', 'Migration', 'Risks']],
  ['pay', 'Fraud scoring', ['payments-api', 'risk'], 'fraud risk scoring chargeback rules model 3ds security', ['Overview', 'Signals', 'Model', 'Thresholds and review queue', 'Security review']],
  ['pay', 'Multi-currency pricing', ['checkout', 'billing'], 'currency fx pricing localization tax checkout invoices', ['Overview', 'Currency handling', 'Tax', 'UI changes', 'Rollout']],
  ['pay', 'PCI compliance hardening', ['payments-api', 'infra'], 'pci compliance audit encryption tokenization vault security logging', ['Overview', 'Controls', 'Evidence', 'Remediation plan']],
  ['plat', 'Kubernetes migration', ['infra'], 'kubernetes migration containers helm cluster deploy ci autoscaling', ['Overview', 'Architecture', 'Migration waves', 'Runbooks', 'Rollback plan', 'Risks']],
  ['plat', 'Observability stack', ['infra', 'monitoring'], 'observability tracing metrics logging dashboards alerts opentelemetry grafana', ['Overview', 'Signals', 'Dashboards', 'Alerting policy', 'Rollout']],
  ['plat', 'Event bus on Kafka', ['events'], 'kafka events streaming queue consumers producers schema registry', ['Overview', 'Topics and schemas', 'Consumers', 'Failure handling', 'Rollout']],
  ['plat', 'Single sign-on', ['auth'], 'sso saml oidc login authentication okta security sessions', ['Overview', 'Identity providers', 'Login flows', 'Security review', 'Rollout']],
  ['plat', 'Rate limiting gateway', ['gateway'], 'rate limiting api gateway throttling quotas abuse security', ['Overview', 'Limits', 'Gateway changes', 'Monitoring', 'Rollout']],
  ['plat', 'Database upgrade to Postgres 17', ['database'], 'postgres database upgrade migration replication downtime backup', ['Overview', 'Upgrade path', 'Testing', 'Cutover plan', 'Rollback']],
  ['plat', 'Feature flag service', ['flags'], 'feature flags toggles rollout experiments config sdk', ['Overview', 'SDK design', 'Admin UI', 'Rollout']],
  ['mob', 'Offline mode', ['mobile'], 'offline sync cache mobile ios android conflict storage', ['Overview', 'Sync model', 'Conflict resolution', 'iOS', 'Android', 'QA plan']],
  ['mob', 'Push notifications v2', ['mobile', 'notifications'], 'push notifications ios android apns fcm preferences deep links', ['Overview', 'Notification types', 'Preferences', 'iOS', 'Android', 'QA plan']],
  ['mob', 'Mobile checkout', ['mobile', 'checkout'], 'mobile checkout apple pay google pay wallet cart payment ios android', ['Overview', 'User flows', 'Wallet integration', 'iOS', 'Android', 'QA plan', 'Rollout']],
  ['mob', 'Accessibility audit fixes', ['mobile'], 'accessibility voiceover talkback contrast screen reader wcag', ['Overview', 'Findings', 'Fixes by screen', 'QA plan']],
  ['mob', 'Biometric login', ['mobile', 'auth'], 'biometric face id touch id login authentication security ios android', ['Overview', 'Flows', 'Security review', 'iOS', 'Android', 'QA plan']],
  ['mob', 'App onboarding flow', ['mobile', 'onboarding'], 'onboarding signup tutorial mobile activation permissions', ['Overview', 'Screens', 'Analytics', 'iOS', 'Android', 'QA plan']],
  ['grow', 'Referral program', ['web', 'growth'], 'referral invite rewards credits sharing growth tracking', ['Overview', 'Mechanics', 'Rewards and fraud limits', 'Tracking', 'Rollout']],
  ['grow', 'Pricing page experiment', ['web', 'growth'], 'pricing page experiment ab test conversion plans copy design', ['Hypothesis', 'Variants', 'Metrics', 'Results']],
  ['grow', 'Onboarding emails', ['email', 'growth'], 'onboarding email lifecycle activation drip templates', ['Overview', 'Journey', 'Templates', 'Metrics']],
  ['grow', 'Analytics warehouse', ['data'], 'analytics warehouse etl events dashboards data pipeline dbt', ['Overview', 'Sources', 'Models', 'Dashboards', 'Data quality']],
  ['grow', 'Search relevance', ['web', 'search'], 'search ranking relevance query autocomplete ml index', ['Overview', 'Ranking model', 'Evaluation', 'Rollout']],
  ['grow', 'Recommendations widget', ['web', 'ml'], 'recommendations ml personalization widget model ranking', ['Overview', 'Model', 'UI', 'Experiment plan']],
  ['grow', 'Self-serve signup', ['web', 'onboarding'], 'signup self serve onboarding trial activation form email verification', ['Overview', 'Flows', 'Abuse prevention', 'Metrics', 'Rollout']],
  ['pay', 'Invoice PDF redesign', ['billing'], 'invoice pdf billing template design tax download', ['Overview', 'Design', 'Generation', 'Rollout']],
  ['plat', 'Secrets management', ['infra', 'security'], 'secrets vault rotation credentials security kubernetes', ['Overview', 'Design', 'Migration', 'Runbooks']],
  ['mob', 'Dark mode', ['mobile'], 'dark mode theme design ios android colors', ['Overview', 'Design tokens', 'iOS', 'Android', 'QA plan']],
  ['grow', 'Landing page performance', ['web'], 'performance web vitals landing page images caching cdn', ['Overview', 'Baseline', 'Fixes', 'Results']],
  ['pay', 'Payout scheduling', ['payments-api'], 'payouts schedule ledger bank transfers reconciliation', ['Overview', 'Scheduling rules', 'Ledger', 'Reconciliation', 'Rollout']],
];

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function demoCompany() {
  const r = rng(2026);
  const people = ROSTER.map(([name, role, team, skills, capacity, tz, joined], i) => ({
    id: `p${i + 1}`, name, role, team, skills, capacity, tz, joined, active: true,
    leave: (LEAVE[name] ?? []).map(([from, to, why]) => ({ from, to, why })),
  }));
  const byTeam = t => people.filter(p => p.team === t);
  const end = Date.parse(NOW), start = end - 365 * day;
  const counters = Object.fromEntries(TEAMS.map(t => [t.id, 100 + Math.floor(r() * 40)]));
  let gh = 210;
  const epics = FEATURES.map(([team, title, components, keywords, headings], i) => {
    const T = TEAMS.find(t => t.id === team);
    const crew = byTeam(team);
    // spread features over the year, a little jitter so districts don't grow in lockstep
    const s = start + ((i * 11 + Math.floor(r() * 18)) % 330) * day;
    const weeks = 3 + Math.floor(r() * 9);
    const due = s + weeks * 7 * day;
    const late = r() < 0.27, abandoned = r() < 0.07;
    const finished = due + (late ? (7 + Math.floor(r() * 21)) * day : -Math.floor(r() * 5) * day);
    const inProgress = finished > end && !abandoned;
    const stories = 6 + Math.floor(r() * 16);
    const points = stories * (2 + Math.floor(r() * 3));
    const engineers = crew.filter(p => !/manager|designer/i.test(p.role));
    const poc = engineers[Math.floor(r() * engineers.length)];
    const members = [poc, ...crew.filter(p => p !== poc && r() < 0.65)];
    counters[team] += 7 + Math.floor(r() * 30);
    const key = `${T.key}-${counters[team]}`;
    gh += 3 + Math.floor(r() * 40);
    const done = inProgress ? Math.floor(stories * (0.3 + r() * 0.5)) : abandoned ? Math.floor(stories * 0.4) : stories;
    return {
      id: key, key, title, team, components, keywords: keywords.split(' '),
      poc: poc.id, members: members.map(m => m.id),
      start: iso(s), due: iso(due), end: inProgress ? null : iso(Math.min(finished, end)),
      outcome: abandoned ? 'abandoned' : inProgress ? 'in-progress' : late ? 'late' : 'on-time',
      stories, done, points,
      github: { repo: T.repo, issue: gh, title: `Release branch for ${key} ${title}`, url: null }, // a made-up company: no real repository to link to
      branch: `release/${key.toLowerCase()}-${slug(title)}`,
      prs: 3 + Math.floor(r() * 12),
      confluence: { space: T.name.toUpperCase().slice(0, 4), title: `${title}: technical spec`, headings },
    };
  });
  // a few dependencies between features in the same area
  const link = (a, b) => { const x = epics.find(e => e.title === a), y = epics.find(e => e.title === b); if (x && y) (x.dependsOn ??= []).push(y.id); };
  link('Mobile checkout', 'Checkout redesign');
  link('Mobile checkout', 'Payments v2 API');
  link('Refund automation', 'Payments v2 API');
  link('Subscription billing', 'Payments v2 API');
  link('Biometric login', 'Single sign-on');
  link('Recommendations widget', 'Analytics warehouse');
  link('Observability stack', 'Kubernetes migration');
  link('Event bus on Kafka', 'Kubernetes migration');
  // open work per person, so workload is real and offboarding has something to hand over
  const open = [];
  for (const e of epics.filter(e => e.outcome === 'in-progress')) {
    for (let k = 0; k < e.stories - e.done; k++) {
      const who = e.members[k % e.members.length];
      open.push({ id: `${e.key.split('-')[0]}-${Number(e.key.split('-')[1]) + k + 1}`, epic: e.id, title: `${e.title}: ${['API work', 'UI work', 'tests', 'migration step', 'review fixes', 'docs'][k % 6]}`, assignee: who, points: [1, 2, 3, 5][k % 4] });
    }
  }
  // everyday backlog: a few open tickets each, so load differs person to person
  const chores = ['Fix flaky test', 'Bump dependencies', 'Investigate slow query', 'Review alert noise', 'Update runbook', 'Small UI bug', 'Customer escalation follow-up', 'Tech debt cleanup'];
  let n = 900;
  for (const p of people) {
    if (/manager/i.test(p.role)) continue;
    const team = TEAMS.find(t => t.id === p.team);
    const home = epics.filter(e => e.team === p.team && e.members.includes(p.id)).at(-1) ?? epics.find(e => e.team === p.team);
    const count = 1 + Math.floor(r() * 4);
    for (let k = 0; k < count; k++) open.push({ id: `${team.key}-${n++}`, epic: home.id, title: chores[Math.floor(r() * chores.length)], assignee: p.id, points: [1, 2, 3, 5][Math.floor(r() * 4)] });
  }
  return { name: 'Northwind Labs', now: NOW, teams: TEAMS, people, epics, open, plans: [] };
}

export const personName = (c, id) => c.people.find(p => p.id === id)?.name ?? 'Unknown';
export const initials = name => name.split(' ').map(s => s[0]).join('').slice(0, 2);
