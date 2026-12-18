import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Heading, Inline, Label, Link, LoadingButton, ModalTransition, SectionMessage, Select, Spinner, Stack, Strong, Text } from '@forge/react';
import { call } from './call.js';
import { Details, Review } from './review.jsx';

const placeOf = (pageTitle, heading) => (heading ? `${heading} (${pageTitle})` : pageTitle);

function App() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null); // which action is running
  const [error, setError] = useState(null);
  const [asked, setAsked] = useState(false); // a check was started from here, so say so when it found nothing
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState(null);

  const run = async (name, payload) => {
    setBusy(name); setError(null);
    try {
      const r = await call(name, payload);
      setData(r);
      if (name !== 'panel') setAsked(name === 'analyse');
      setAdding(false);
    } catch (e) { setError(e.message || 'Something went wrong. Try again.'); }
    setBusy(null);
  };
  useEffect(() => { run('panel'); }, []);
  // the check runs in the background, so keep asking while it does
  useEffect(() => {
    if (!data?.checking) return undefined;
    const timer = setTimeout(() => call('panel').then(setData, () => setData(d => ({ ...d }))), 4000);
    return () => clearTimeout(timer);
  }, [data]);

  if (!data) return error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : <Spinner label="Loading" />;
  const { links, hiddenLinks, findings, checking, problems } = data;
  const linked = links.length > 0;

  return (
    <Stack space="space.200">
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {!checking && problems.map(p => <SectionMessage key={p} appearance="warning"><Text>{p}</Text></SectionMessage>)}

      {links.map(l => (
        <Inline key={`${l.pageId}:${l.sectionId ?? ''}`} space="space.100" alignBlock="center">
          <Text>Spec: <Link href={l.pageUrl} openNewTab>{placeOf(l.pageTitle, l.heading)}</Link></Text>
          <Button appearance="subtle" spacing="compact" isDisabled={Boolean(busy)} onClick={() => run('unlink', { pageId: l.pageId, section: l.sectionId })}>Unlink</Button>
        </Inline>
      ))}
      {hiddenLinks > 0 && <Text>{links.length ? 'This ticket is also linked to a spec' : 'This ticket is linked to a spec'} you can't open, so its findings aren't shown.</Text>}
      {(!linked || adding) && <LinkPicker suggest={!linked} busy={busy === 'link'} onLink={p => run('link', p)} onCancel={linked ? () => setAdding(false) : null} />}

      {linked && !adding && (
        <Inline space="space.100">
          <LoadingButton appearance="primary" isLoading={busy === 'analyse' || checking} isDisabled={Boolean(busy) || checking} onClick={() => run('analyse')}>Check this ticket</LoadingButton>
          <Button appearance="subtle" isDisabled={Boolean(busy)} onClick={() => setAdding(true)}>Link another section</Button>
        </Inline>
      )}

      {checking && <Text>Checking against the spec. This can take a few minutes; you can leave and come back.</Text>}
      {findings.map(f => <Finding key={f.id} finding={f} onReview={() => setReviewing(f)} />)}
      {asked && !checking && !findings.length && !problems.length && <Text>No gaps or open questions found.</Text>}
      <ModalTransition>
        {reviewing && <Review key={reviewing.id} row={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); run('panel'); }} />}
      </ModalTransition>
    </Stack>
  );
}

function Finding({ finding, onReview }) {
  return (
    <Stack space="space.100">
      <Details finding={finding} />
      {finding.proposedQuestion && <Text>Question to ask: {finding.proposedQuestion}</Text>}
      {finding.proposedEdit && <Text>Suggested edit: {finding.proposedEdit.replace(/`/g, '')}</Text>}
      <Inline><Button spacing="compact" onClick={onReview}>Review</Button></Inline>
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
