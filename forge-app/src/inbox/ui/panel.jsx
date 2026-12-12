import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, DynamicTable, Heading, Inline, Label, Link, LoadingButton, Lozenge, SectionMessage, Select, Spinner, Stack, Strong, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { TYPES } from './types.js';

// Resolvers answer with { error } for anything the reader can act on
async function call(name, payload) {
  const r = await invoke(name, payload);
  if (r.error) throw new Error(r.error);
  return r;
}

const SOURCES = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API contract' };
const CONFIDENCE = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

const placeOf = (pageTitle, heading) => (heading ? `${heading} (${pageTitle})` : pageTitle);

function App() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null); // which action is running
  const [error, setError] = useState(null);
  const [checked, setChecked] = useState(null); // { problems } once a check has finished
  const [adding, setAdding] = useState(false);

  const run = async (name, payload) => {
    setBusy(name); setError(null);
    try {
      const r = await call(name, payload);
      setData({ links: r.links, findings: r.findings });
      setChecked(name === 'analyse' ? { problems: r.problems } : null);
      setAdding(false);
    } catch (e) { setError(e.message || 'Something went wrong. Try again.'); }
    setBusy(null);
  };
  useEffect(() => { run('panel'); }, []);

  if (!data) return error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : <Spinner label="Loading" />;
  const { links, findings } = data;
  const linked = links.length > 0;

  return (
    <Stack space="space.200">
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {checked?.problems.map(p => <SectionMessage key={p} appearance="warning"><Text>{p}</Text></SectionMessage>)}

      {links.map(l => (
        <Inline key={`${l.pageId}:${l.sectionId ?? ''}`} space="space.100" alignBlock="center">
          <Text>Spec: <Link href={l.pageUrl} openNewTab>{placeOf(l.pageTitle, l.heading)}</Link></Text>
          <Button appearance="subtle" spacing="compact" isDisabled={Boolean(busy)} onClick={() => run('unlink', { pageId: l.pageId, section: l.sectionId })}>Unlink</Button>
        </Inline>
      ))}
      {(!linked || adding) && <LinkPicker suggest={!linked} busy={busy === 'link'} onLink={p => run('link', p)} onCancel={linked ? () => setAdding(false) : null} />}

      {linked && !adding && (
        <Inline space="space.100">
          <LoadingButton appearance="primary" isLoading={busy === 'analyse'} isDisabled={Boolean(busy)} onClick={() => run('analyse')}>Check this ticket</LoadingButton>
          <Button appearance="subtle" isDisabled={Boolean(busy)} onClick={() => setAdding(true)}>Link another section</Button>
        </Inline>
      )}

      <ContractTable findings={findings.filter(f => f.type === 'contract_mismatch')} />
      {findings.filter(f => f.type !== 'contract_mismatch').map(f => <Finding key={f.id} finding={f} />)}
      {checked && !findings.length && !checked.problems.length && <Text>No gaps or open questions found.</Text>}
    </Stack>
  );
}

function Finding({ finding }) {
  const [label, appearance] = TYPES[finding.type];
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={appearance}>{label}</Lozenge>
        <Text>{CONFIDENCE[finding.confidence]}</Text>
      </Inline>
      <Text><Strong>{finding.summary}</Strong></Text>
      {finding.evidence.map(e => (
        <Text key={e.quote}>{SOURCES[e.from]}: “{e.quote}”{e.from !== 'ticket' && <> <Link href={e.sourceUrl} openNewTab>Open</Link></>}</Text>
      ))}
      {finding.proposedQuestion && <Text>Question to ask: {finding.proposedQuestion}</Text>}
      {finding.proposedEdit && <Text>Suggested edit: {finding.proposedEdit}</Text>}
    </Stack>
  );
}

// API gaps side by side: what the ticket says, what the contract says, and the fix
const CONTRACT_HEAD = { cells: [{ key: 'ticket', content: 'Ticket says' }, { key: 'contract', content: 'Contract says' }, { key: 'fix', content: 'Fix' }] };

function ContractTable({ findings }) {
  if (!findings.length) return null;
  const quote = (f, from) => f.evidence.filter(e => e.from === from).map(e => e.quote).join(', ');
  const contractUrl = findings.flatMap(f => f.evidence).find(e => e.from === 'contract')?.sourceUrl;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={TYPES.contract_mismatch[1]}>{TYPES.contract_mismatch[0]}</Lozenge>
        <Text><Strong>{findings.length === 1 ? '1 gap' : `${findings.length} gaps`} with the API contract</Strong></Text>
        {contractUrl && <Link href={contractUrl} openNewTab>Open contract</Link>}
      </Inline>
      <DynamicTable
        head={CONTRACT_HEAD}
        rows={findings.map(f => ({
          key: f.id,
          cells: [
            { key: 'ticket', content: `“${quote(f, 'ticket')}”` },
            { key: 'contract', content: quote(f, 'contract') || f.summary },
            { key: 'fix', content: f.proposedEdit ?? f.proposedQuestion ?? '' },
          ],
        }))}
      />
    </Stack>
  );
}

function LinkPicker({ suggest, busy, onLink, onCancel }) {
  const [suggestion, setSuggestion] = useState(null);
  const [pages, setPages] = useState(null);
  const [page, setPage] = useState(null);
  const [sections, setSections] = useState(null);
  const [section, setSection] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    // a suggestion is a bonus, so if it fails the picker still works
    if (suggest) call('suggest').then(r => setSuggestion(r.suggestion), () => {});
    call('pages').then(r => setPages(r.pages.map(p => ({ label: p.title, value: p.id }))), e => setError(e.message));
  }, []);

  const choosePage = async p => {
    setPage(p); setSection(null); setSections(null); setError(null);
    try {
      const r = await call('sections', { pageId: p.value });
      setSections([{ label: 'Whole page', value: '' }, ...r.sections.map(s => ({ label: s.heading, value: s.id }))]);
    } catch (e) { setError(e.message); }
  };

  return (
    <Stack space="space.150">
      <Heading size="small">Link this ticket to its spec</Heading>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {suggestion && (
        <Inline space="space.100" alignBlock="center">
          <Text>Suggested: <Strong>{placeOf(suggestion.pageTitle, suggestion.heading)}</Strong></Text>
          <Button spacing="compact" isDisabled={busy} onClick={() => onLink({ pageId: suggestion.pageId, section: suggestion.section })}>Link</Button>
        </Inline>
      )}
      <Stack space="space.050">
        <Label labelFor="page">Confluence page</Label>
        <Select inputId="page" options={pages ?? []} isLoading={!pages && !error} value={page} onChange={choosePage} placeholder="Search recent pages" />
      </Stack>
      {page && (
        <Stack space="space.050">
          <Label labelFor="section">Section</Label>
          <Select inputId="section" options={sections ?? []} isLoading={!sections && !error} value={section} onChange={setSection} placeholder="Choose a section" />
        </Stack>
      )}
      <Inline space="space.100">
        <LoadingButton isLoading={busy} isDisabled={!section} onClick={() => onLink({ pageId: page.value, section: section.value || undefined })}>Link</LoadingButton>
        {onCancel && <Button appearance="subtle" isDisabled={busy} onClick={onCancel}>Cancel</Button>}
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
