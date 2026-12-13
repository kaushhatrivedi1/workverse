import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, ButtonGroup, DynamicTable, EmptyState, Heading, Inline, Label, Link, LoadingButton, Lozenge, SectionMessage, Select, Spinner, Stack, Strong, Text, TextArea, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { TYPES } from './types.js';

const errorText = e => e?.message || 'Something went wrong. Reload the page and try again.';

// a page check that has said nothing for this long isn't coming back
const STUCK = 15 * 60 * 1000;
const isChecking = p => p.state === 'checking' && Date.now() - new Date(p.at) < STUCK;

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { invoke('overview').then(setData, e => setError(errorText(e))); }, []);

  // Pages are checked in the background, so keep asking: often while one is being checked, otherwise now and then
  const busy = Boolean(data?.pages.some(isChecking));
  useEffect(() => {
    if (!data) return undefined;
    const timer = setTimeout(() => invoke('overview').then(setData, () => setData(d => ({ ...d }))), busy ? 4000 : 20000);
    return () => clearTimeout(timer);
  }, [data]);

  if (error && !data) return <SectionMessage appearance="error" title="Couldn't load the inbox"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Spinner label="Loading" />;
  const onLoad = r => setData(d => ({ ...d, ...r }));
  const loaded = Boolean(data.demo?.complete);
  return (
    <Stack space="space.400">
      {(loaded || data.findings.length > 0) && <Findings findings={data.findings} onChange={r => onLoad({ findings: r.findings, decided: r.decided })} />}
      {data.decided?.length > 0 && <Decided decided={data.decided} />}
      {data.pages.length > 0 && <Pages pages={data.pages} onPages={pages => onLoad({ pages })} />}
      {loaded ? <DemoLoaded demo={data.demo} onLoad={onLoad} /> : <DemoLoader demo={data.demo} onLoad={onLoad} />}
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

const SOURCES = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API contract', live: 'Meeting notes' };
const CONFIDENCE = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };
const card = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200' });

// Every open finding, with its evidence and what approving it would write. Nothing reaches Jira until Approve.
function Findings({ findings, onChange }) {
  const [error, setError] = useState(null);
  if (!findings.length) return <EmptyState header="Nothing to review" description="Changes to a spec or meeting notes are checked automatically. You can also open a ticket and check it." />;
  const act = async payload => {
    setError(null);
    try {
      const r = await invoke('decide', payload);
      if (r.error) setError(r.error);
      if (r.findings) onChange(r);
    } catch (e) { setError(errorText(e)); }
  };
  return (
    <Stack space="space.200">
      <Heading size="medium">To review ({findings.length})</Heading>
      <Text>Approve writes to Jira: an edit is added to the ticket's description under "Agreed changes", a question is posted as a comment. Dismiss writes nothing.</Text>
      {error && <SectionMessage appearance="error" title="Jira wasn't changed"><Text>{error}</Text></SectionMessage>}
      {findings.map(f => <FindingCard key={`${f.issueKey}:${f.id}`} finding={f} onAct={act} />)}
    </Stack>
  );
}

function FindingCard({ finding: f, onAct }) {
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(false);
  const proposed = f.proposedEdit ?? f.proposedQuestion ?? '';
  const [text, setText] = useState(proposed);
  const isEdit = Boolean(f.proposedEdit);
  const go = async (action, payload = {}) => { setBusy(action); await onAct({ issueKey: f.issueKey, id: f.id, action, ...payload }); setBusy(null); };
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={TYPES[f.type][1]}>{TYPES[f.type][0]}</Lozenge>
          <TicketLink issueKey={f.issueKey} />
          <Text>{CONFIDENCE[f.confidence]}</Text>
        </Inline>
        <Text><Strong>{f.summary}</Strong></Text>
        {f.evidence.map(e => (
          <Text key={e.quote}>{SOURCES[e.from] ?? 'Source'}: “{e.quote}”{e.from !== 'ticket' && e.sourceUrl && <> <Link href={e.sourceUrl} openNewTab>Open</Link></>}</Text>
        ))}
        {editing ? (
          <Stack space="space.050">
            <Label labelFor={`t-${f.id}`}>{isEdit ? 'Add to the description' : 'Question to post'}</Label>
            <TextArea id={`t-${f.id}`} value={text} onChange={e => setText(e.target.value)} />
          </Stack>
        ) : (
          proposed && <Text>{isEdit ? 'Add to the description' : 'Ask'}: {proposed}</Text>
        )}
        <ButtonGroup>
          {editing ? (
            <>
              <LoadingButton appearance="primary" isLoading={busy === 'approve'} isDisabled={Boolean(busy) || !text.trim()} onClick={() => go('approve', { text })}>Approve as edited</LoadingButton>
              <Button appearance="subtle" isDisabled={Boolean(busy)} onClick={() => { setEditing(false); setText(proposed); }}>Cancel</Button>
            </>
          ) : (
            <>
              <LoadingButton appearance="primary" isLoading={busy === 'approve'} isDisabled={Boolean(busy) || !proposed} onClick={() => go('approve')}>Approve</LoadingButton>
              <Button isDisabled={Boolean(busy)} onClick={() => setEditing(true)}>Edit</Button>
              <LoadingButton appearance="subtle" isLoading={busy === 'dismiss'} isDisabled={Boolean(busy)} onClick={() => go('dismiss')}>Dismiss</LoadingButton>
            </>
          )}
        </ButtonGroup>
      </Stack>
    </Box>
  );
}

const WROTE = { description: 'description', comment: 'comment' };
function Decided({ decided }) {
  return (
    <Stack space="space.100">
      <Heading size="small">Recently decided</Heading>
      <DynamicTable
        head={{ cells: [{ key: 'key', content: 'Ticket' }, { key: 'summary', content: 'Finding' }, { key: 'decision', content: 'Decision' }, { key: 'when', content: 'When' }] }}
        rows={decided.map(f => ({
          key: `${f.issueKey}:${f.id}`,
          cells: [
            { key: 'key', content: <TicketLink issueKey={f.issueKey} /> },
            { key: 'summary', content: f.summary },
            { key: 'decision', content: f.status === 'approved'
              ? <Lozenge appearance="success">{`Approved${f.decision.edited ? ' as edited' : ''}: ${f.decision.wrote.map(w => WROTE[w]).join(' and ')}`}</Lozenge>
              : <Lozenge>Dismissed</Lozenge> },
            { key: 'when', content: new Date(f.decision.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) },
          ],
        }))}
      />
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
  if (isChecking(p)) return 'Checking now';
  if (p.state === 'new') return 'Not yet';
  if (p.state === 'checking') return "The last check didn't finish";
  return p.error ?? new Date(p.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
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
