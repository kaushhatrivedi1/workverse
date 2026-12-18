import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, DynamicTable, EmptyState, Heading, Inline, LineChart, ProgressBar, xcss, Label, Link, LoadingButton, Lozenge, ModalTransition, SectionMessage, Select, Spinner, Stack, Text, User } from '@forge/react';
import { invoke, rovo, router } from '@forge/bridge';
import { call, errorText } from './call.js';
import { Review } from './review.jsx';
import { CONFIDENCE, TYPES } from './types.js';
import { hoursSaved, savings } from '../../drift/cost.js';
import { isChecking } from '../../drift/first-check.js';

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { invoke('overview').then(setData, e => setError(errorText(e))); }, []);

  // Pages are checked in the background, so keep asking: often while one is being checked, otherwise now and then
  const busy = Boolean(data?.pages.some(p => isChecking(p)));
  useEffect(() => {
    if (!data) return undefined;
    const timer = setTimeout(() => invoke('overview').then(setData, () => setData(d => ({ ...d }))), busy ? 4000 : 20000);
    return () => clearTimeout(timer);
  }, [data]);

  if (error && !data) return <SectionMessage appearance="error" title="Couldn't load the inbox"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Spinner label="Loading" />;
  const onLoad = r => setData(d => ({ ...d, ...r }));
  const refresh = () => invoke('overview').then(setData, () => {});
  const loaded = Boolean(data.demo?.complete);
  return (
    <Stack space="space.400">
      {data.pending ? <NotFinal pending={data.pending} pages={data.pages} /> : <Alignment score={data.score} trend={data.trend} />}
      <Problems pages={data.pages} />
      {(loaded || data.pages.length > 0) && <Findings data={data} refresh={refresh} />}
      {(data.client?.page || data.client?.toAsk > 0) && <Client client={data.client} refresh={refresh} />}
      {data.decided.length > 0 && <Decided decided={data.decided} refresh={refresh} />}
      {data.pages.length > 0 && <Pages pages={data.pages} onPages={pages => onLoad({ pages })} />}
      {data.partOf && !data.demo ? <Text color="color.text.subtle">{`This project is one of ${data.partOf}'s. Open Workverse from the Apps menu to see all of them together.`}</Text>
        : loaded ? <DemoLoaded demo={data.demo} onLoad={onLoad} /> : <DemoLoader demo={data.demo} onLoad={onLoad} />}
    </Stack>
  );
}

// Before the demo exists, or when an earlier run stopped partway
function DemoLoader({ demo, onLoad, fresh = false, onCancel }) {
  const [spaces, setSpaces] = useState(null);
  const [space, setSpace] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('spaces').then(r => {
      if (r.error) return setError(r.error);
      setSpaces(r.spaces.map(s => ({ label: `${s.name} (${s.key})`, value: s.id })));
    }, e => setError(errorText(e)));
  }, []);
  const chosen = space ?? spaces?.[0] ?? null;
  const started = Boolean(demo) && !fresh; // the space is already fixed once pages exist

  const load = async () => {
    setBusy(true); setError(null);
    try {
      const r = await invoke('loadDemo', { spaceId: chosen.value, fresh });
      if (r.error) setError(r.error);
      if (r.demo) onLoad({ demo: r.demo, ...(r.pages ? { pages: r.pages } : {}) });
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  return (
    <Stack space="space.300">
      {error && <SectionMessage appearance="error" title="Demo data didn't load"><Text>{error}</Text></SectionMessage>}
      <Heading size="medium">{started ? 'Finish loading demo data' : 'Load demo data'}</Heading>
      <Text>Adds 15 tickets to this project and two pages to a Confluence space: a spec and notes from a client call.</Text>
      {spaces?.length === 0 && <SectionMessage appearance="warning" title="No Confluence space yet"><Text>Create a space in Confluence, then reload this page.</Text></SectionMessage>}
      {spaces?.length > 0 && !started && (
        <Stack space="space.050">
          <Label labelFor="space">Confluence space</Label>
          <Select inputId="space" options={spaces} value={chosen} onChange={setSpace} isDisabled={busy} />
        </Stack>
      )}
      <Inline space="space.100">
        <LoadingButton appearance="primary" isLoading={busy} isDisabled={!chosen} onClick={load}>{started ? 'Continue' : 'Load demo data'}</LoadingButton>
        {onCancel && <Button appearance="subtle" isDisabled={busy} onClick={onCancel}>Cancel</Button>}
      </Inline>
    </Stack>
  );
}

const HEAD = { cells: [{ key: 'key', content: 'Ticket' }, { key: 'summary', content: 'Summary' }, { key: 'section', content: 'Spec section' }] };

// Opens the Drift agent in Rovo chat. Not shown on sites without Rovo.
function AskRovo({ projectKey }) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { rovo.isEnabled().then(setOn, () => {}); }, []);
  if (!on) return null;
  const ask = () => rovo.open({ type: 'forge', agentKey: 'drift-agent', agentName: 'Drift', prompt: `What don't we know yet about project ${projectKey}?` })
    .then(() => setError(null), e => setError(errorText(e)));
  return <>{error && <Text>{error}</Text>}<Button onClick={ask}>Ask Rovo</Button></>;
}

// Opens this project's findings as a 3D city, on the app's Workverse page (one project page per app is all Forge allows)
function OpenIn3D({ projectKey }) {
  const [error, setError] = useState(null);
  const open = () => router.navigate({ target: 'module', moduleKey: 'workverse-page', path: `/spec/${projectKey}` })
    .then(() => setError(null), e => setError(errorText(e)));
  return <>{error && <Text>{error}</Text>}<Button onClick={open}>Open in 3D</Button></>;
}

const panel = xcss({ backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius.200', padding: 'space.300' });

const WHY = {
  running: 'Drift is still reading some pages for the first time.',
  stopped: "A check stopped before it finished. The watched pages below show which one. Press Check now next to it to carry on.",
  new: "Some linked pages haven't been read yet. Press Check now next to each of them below.",
};

// Until every page has been read once there is no score, and no total, hours or cost either
function NotFinal({ pending, pages }) {
  const read = pages.filter(p => p.checked || p.state === 'done').length;
  return (
    <Box xcss={panel}>
      <Stack space="space.200">
        <Stack space="space.050">
          <Text>Sprint alignment</Text>
          <Heading size="xxlarge">Not final yet</Heading>
          <Text>{`${WHY[pending.state]} The score, totals, hours and costs appear when every page has been read.`}</Text>
        </Stack>
        {pages.length > 0 && <ProgressBar value={read / pages.length} ariaLabel={`${read} of ${pages.length} pages read`} />}
        {pages.length > 0 && <Text color="color.text.subtle">{`${read} of ${pages.length} pages read${pending.left ? `, ${pending.left} spec ${pending.left === 1 ? 'section' : 'sections'} to go` : ''}`}</Text>}
      </Stack>
    </Box>
  );
}

// One number for the sprint: how many linked tickets still agree with their spec, meeting notes and API file
function Alignment({ score, trend }) {
  if (!score || score.score === null) return null;
  const tone = score.score >= 80 ? 'success' : 'default';
  const last = trend.length > 1 ? trend.at(-1).score - trend.at(-2).score : 0;
  return (
    <Box xcss={panel}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="start">
          <Stack space="space.050">
            <Text>Sprint alignment</Text>
            <Heading size="xxlarge">{`${score.score}%`}</Heading>
            <Text>{`${score.aligned} of ${score.tickets} linked tickets match their spec, meeting notes and API file.`}</Text>
          </Stack>
          {last !== 0 && <Lozenge appearance={last > 0 ? 'success' : 'removed'} isBold>{`${last > 0 ? '+' : ''}${last} since ${trend.at(-2).day}`}</Lozenge>}
        </Inline>
        <ProgressBar value={score.score / 100} appearance={tone} ariaLabel={`Sprint alignment ${score.score}%`} />
        {score.drifting.length > 0 && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text>Drifting:</Text>
            {score.drifting.map(k => <TicketLink key={k} issueKey={k} />)}
          </Inline>
        )}
        {trend.length > 1 && <LineChart data={trend} xAccessor="day" yAccessor="score" title="Alignment by day" height={220} hideMenu />}
      </Stack>
    </Box>
  );
}

// A check that failed looks just like a check that found nothing, so say it where nobody can miss it
function Problems({ pages }) {
  const bad = pages.filter(p => !isChecking(p) && (p.error || p.warning));
  if (!bad.length) return null;
  return (
    <SectionMessage appearance="warning" title="Some pages couldn't be fully checked">
      {bad.map(p => <Text key={p.pageId}><Link href={p.url} openNewTab>{p.title}</Link>: {p.error ?? p.warning}</Text>)}
    </SectionMessage>
  );
}

const ORDER = ['meeting_change', 'contract_mismatch', 'spec_mismatch', 'demo_gap', 'unknown'];
const ALL = { label: 'All findings', value: '' };

function Findings({ data, refresh }) {
  const { open, hidden, projectKey, pages, pending } = data;
  const [only, setOnly] = useState(ALL);
  const [reviewing, setReviewing] = useState(null);
  const count = type => open.filter(f => f.type === type).length;
  const kinds = ORDER.filter(count);
  const counted = (label, n) => (pending ? label : `${label} (${n})`);
  const choices = [{ ...ALL, label: counted(ALL.label, open.length) }, ...kinds.map(t => ({ value: t, label: counted(TYPES[t][0], count(t)) }))];
  const type = kinds.includes(only.value) ? only.value : ''; // the last one of a kind may just have been decided
  const rows = open.filter(f => !type || f.type === type)
    // finished tickets first: their gaps are about to be shown to the client
    .sort((a, b) => b.done - a.done || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
  return (
    <Stack space="space.100">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="medium">{pending ? 'Found so far' : 'Findings'}</Heading>
        <Inline space="space.100"><OpenIn3D projectKey={projectKey} /><AskRovo projectKey={projectKey} /></Inline>
      </Inline>
      {pending ? open.length > 0 && <Text>You can review these now: each one shows the words it is based on. There may be more to come.</Text>
        : <Savings open={open} decided={data.decided} cost={data.cost} />}
      {hidden > 0 && <Text>{pending ? 'Some findings are' : hidden === 1 ? '1 finding is' : `${hidden} findings are`} hidden because you can't open the page or ticket.</Text>}
      {!open.length && (pending?.state === 'running' || pages.some(p => isChecking(p))
        ? <Text>Checking your pages. Findings will appear here.</Text>
        : pending ? <Text>Nothing found so far, but not every page has been read.</Text>
        : <EmptyState header="Nothing to review" description="Changes to a spec, meeting notes or API file are checked automatically. You can also open a ticket and check it." />)}
      {open.length > 0 && (
        <>
          <Label labelFor="only">Show</Label>
          <Select inputId="only" options={choices} value={choices.find(c => c.value === type)} onChange={setOnly} />
          <DynamicTable
            rowsPerPage={25}
            head={{ cells: [{ key: 'key', content: 'Ticket' }, { key: 'type', content: 'Type' }, { key: 'summary', content: 'Finding' }, { key: 'sure', content: 'Confidence' }, ...(pending ? [] : [{ key: 'saves', content: 'Saves' }]), { key: 'review', content: '' }] }}
            rows={rows.map(f => ({
              key: f.id,
              cells: [
                { key: 'key', content: <Stack><TicketLink issueKey={f.issueKey} />{f.done && <Lozenge appearance="success">Finished</Lozenge>}{f.answered && <Lozenge appearance="new">Client answered</Lozenge>}</Stack> },
                { key: 'type', content: <Lozenge appearance={TYPES[f.type][1]}>{TYPES[f.type][0]}</Lozenge> },
                { key: 'summary', content: f.summary },
                { key: 'sure', content: CONFIDENCE[f.confidence].split(' ')[0] },
                ...(pending ? [] : [{ key: 'saves', content: `${hoursSaved(f, data.cost)} h` }]),
                { key: 'review', content: <Button spacing="compact" onClick={() => setReviewing(f)}>Review</Button> },
              ],
            }))}
          />
        </>
      )}
      <ModalTransition>
        {reviewing && <Review key={reviewing.id} row={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); refresh(); }} />}
      </ModalTransition>
    </Stack>
  );
}

// The cost of fixing a requirement late, in hours the team keeps. Shown with its assumptions so a PM can question it.
function Savings({ open, decided, cost }) {
  const ahead = savings(open, cost);
  const kept = savings(decided.filter(f => f.result === 'approved' && !f.stuck), cost);
  if (!ahead.findings && !kept.findings) return null;
  const money = n => `$${n.toLocaleString('en-US')}`;
  return (
    <SectionMessage appearance="discovery" title={kept.findings ? `${kept.hours} hours of rework avoided so far` : `Settling these now saves about ${ahead.hours} hours`}>
      <Text>
        {kept.findings > 0 && `${kept.findings} approved ${kept.findings === 1 ? 'fix' : 'fixes'}: about ${money(kept.dollars)}. `}
        {ahead.findings > 0 && `${ahead.findings} open: about ${ahead.hours} hours, ${money(ahead.dollars)}, if settled before the sprint instead of at acceptance testing.`}
      </Text>
      <Text>Estimate: a requirement fixed at acceptance costs at least {ahead.lateFactor} times as much as one fixed now. Hours at {money(ahead.rate)} each; unsure findings count for less.</Text>
    </SectionMessage>
  );
}

// Open questions go to a Confluence page the client edits. Their answers come back here, and the PM approves them.
function Client({ client, refresh }) {
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const run = async (name, done) => {
    setBusy(name); setNote(null);
    try {
      const r = await invoke(name);
      if (r.error) setNote({ appearance: 'error', text: r.error }); else { done?.(r); await refresh(); }
    } catch (e) { setNote({ appearance: 'error', text: errorText(e) }); }
    setBusy(null);
  };
  const { page, toAsk } = client;
  return (
    <Stack space="space.100">
      <Heading size="medium">Questions for the client</Heading>
      <Text>Send the open questions to a Confluence page the client can answer. Their answers appear on the findings here, ready for you to approve.</Text>
      {note && <SectionMessage appearance={note.appearance}><Text>{note.text}</Text></SectionMessage>}
      {page && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Link href={page.url} openNewTab>{page.title}</Link>
          <Lozenge appearance={page.answered === page.asked ? 'success' : page.answered ? 'inprogress' : 'default'}>{`${page.answered} of ${page.asked} answered`}</Lozenge>
        </Inline>
      )}
      <Inline space="space.100">
        {toAsk > 0 && <LoadingButton appearance={page ? 'default' : 'primary'} isLoading={busy === 'sendQuestions'} isDisabled={Boolean(busy)} onClick={() => run('sendQuestions')}>{`${page ? 'Send a new page with' : 'Send'} ${toAsk} ${toAsk === 1 ? 'question' : 'questions'}`}</LoadingButton>}
        {page && <LoadingButton isLoading={busy === 'readAnswers'} isDisabled={Boolean(busy)} onClick={() => run('readAnswers', r => setNote({ appearance: 'success', text: r.changed ? `${r.changed} new ${r.changed === 1 ? 'answer' : 'answers'}.` : 'No new answers yet.' }))}>Check for answers</LoadingButton>}
      </Inline>
    </Stack>
  );
}

const resultOf = f => (f.stuck ? 'This may not have reached Jira. Check the ticket.' : f.result === 'dismissed' ? 'Dismissed' : f.how === 'edit' ? 'Ticket updated' : 'Comment posted');

function Decided({ decided, refresh }) {
  const [shown, setShown] = useState(false);
  const [error, setError] = useState(null);
  const reopen = f => call('reopen', { issueKey: f.issueKey, id: f.id }).then(() => { setError(null); refresh(); }, e => setError(errorText(e)));
  return (
    <Stack space="space.100">
      <Inline><Button appearance="subtle" onClick={() => setShown(!shown)}>{shown ? 'Hide decided findings' : `Show decided findings (${decided.length})`}</Button></Inline>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {shown && (
        <DynamicTable
          rowsPerPage={25}
          head={{ cells: [{ key: 'key', content: 'Ticket' }, { key: 'summary', content: 'Finding' }, { key: 'result', content: 'Decision' }, { key: 'by', content: 'By' }, { key: 'reopen', content: '' }] }}
          rows={decided.map(f => ({
            key: f.id,
            cells: [
              { key: 'key', content: <TicketLink issueKey={f.issueKey} /> },
              { key: 'summary', content: f.summary },
              { key: 'result', content: resultOf(f) },
              { key: 'by', content: f.by ? <User accountId={f.by} /> : '' },
              { key: 'reopen', content: f.canReopen ? <Button spacing="compact" onClick={() => reopen(f)}>Reopen</Button> : '' },
            ],
          }))}
        />
      )}
    </Stack>
  );
}

function Pages({ pages, onPages }) {
  const [asked, setAsked] = useState(null);
  const [error, setError] = useState(null);
  const check = async pageId => {
    setAsked(pageId); setError(null);
    try {
      const r = await invoke('checkPage', { pageId });
      if (r.error) setError(r.error); else onPages(r.pages);
    } catch (e) { setError(errorText(e)); }
    setAsked(null);
  };
  return (
    <Stack space="space.100">
      <Heading size="medium">Watched pages</Heading>
      <Text>Edits are picked up within about 3 minutes. Check now if you can't wait.</Text>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      <DynamicTable
        head={{ cells: [{ key: 'page', content: 'Page' }, { key: 'state', content: 'Last checked' }, { key: 'check', content: '' }] }}
        rows={pages.map(p => ({
          key: p.pageId,
          cells: [
            { key: 'page', content: <Link href={p.url} openNewTab>{p.title}</Link> },
            { key: 'state', content: pageState(p) },
            { key: 'check', content: <LoadingButton spacing="compact" isLoading={asked === p.pageId || isChecking(p)} onClick={() => check(p.pageId)}>Check now</LoadingButton> },
          ],
        }))}
      />
    </Stack>
  );
}

function pageState(p) {
  if (isChecking(p)) return p.left ? `Checking, ${p.left} ${p.left === 1 ? 'section' : 'sections'} to go` : 'Checking now';
  if (p.state === 'new') return 'Not yet';
  if (p.state === 'checking') return "The last check didn't finish";
  const when = new Date(p.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  return p.error ? `Failed, ${when}` : when;
}

const TicketLink = ({ issueKey }) => <Link href={`/browse/${issueKey}`} openNewTab>{issueKey}</Link>;

function DemoLoaded({ demo, onLoad }) {
  const [again, setAgain] = useState(false);
  if (again) {
    return (
      <Stack space="space.300">
        <SectionMessage appearance="warning" title="This adds a second copy"><Text>The tickets and pages from the first copy stay where they are.</Text></SectionMessage>
        <DemoLoader fresh onLoad={r => { onLoad(r); if (r.pages) setAgain(false); }} onCancel={() => setAgain(false)} />
      </Stack>
    );
  }
  return (
    <Stack space="space.300">
      <Heading size="medium">Demo data</Heading>
      <Stack space="space.050">
        {demo.pages.map(p => <Link key={p.url} href={p.url} openNewTab>{p.title}</Link>)}
      </Stack>
      <DynamicTable
        head={HEAD}
        rows={demo.tickets.map(t => ({
          key: t.key,
          cells: [
            { key: 'key', content: <TicketLink issueKey={t.key} /> },
            { key: 'summary', content: t.summary },
            { key: 'section', content: t.section ?? 'Not linked' },
          ],
        }))}
      />
      <Inline><Button onClick={() => setAgain(true)}>Load another copy</Button></Inline>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
