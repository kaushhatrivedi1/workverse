// The Drift settings page: which AI provider checks the pages, how sure a finding must be to show, and the numbers
// behind "rework avoided". Keys are set by whoever deploys the app, never here.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, ButtonGroup, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack, Text, Textfield, LoadingButton, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius.200', padding: 'space.300' });
const THEMES = [{ label: 'Tempe × Sydney', value: 'fusion' }, { label: 'Tempe, US', value: 'us' }, { label: 'Sydney, AU', value: 'au' }, { label: 'Night', value: 'night' }];
const STYLES = [{ label: 'Realistic', value: 'real' }, { label: 'Blocks', value: 'blocks' }];
const SAVED = [{ label: 'Reuse its saved answers (instant, works without a key)', value: true }, { label: 'Ask the AI model every time', value: false }];
const LEVELS = [{ label: 'Low and above (show everything)', value: 'low' }, { label: 'Medium and above', value: 'medium' }, { label: 'High only (fewest false alarms)', value: 'high' }];

function App() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const load = d => { setData(d); setDraft({ provider: d.config.ai.provider, model: d.config.ai.model, savedAnswers: d.config.demo.savedAnswers, minConfidence: d.config.findings.minConfidence, countFrom: d.config.score.countFrom, theme: d.config.city.theme, style: d.config.city.style, hourlyRate: String(d.config.cost.hourlyRate), lateFactor: String(d.config.cost.lateFactor) }); };
  useEffect(() => { invoke('settings').then(load, e => setNote({ appearance: 'error', text: e.message })); }, []);
  if (!data || !draft) return note ? <SectionMessage appearance="error"><Text>{note.text}</Text></SectionMessage> : <Spinner label="Loading" />;

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const provider = data.providers.find(p => p.id === draft.provider);
  const run = async (name, payload) => {
    setBusy(name); setNote(null);
    try { load(await invoke(name, payload)); setNote({ appearance: 'success', text: name === 'resetSettings' ? 'Back to the defaults.' : 'Saved. Checks use the new settings within a minute.' }); } catch (e) { setNote({ appearance: 'error', text: e.message }); }
    setBusy(null);
  };
  const save = () => run('saveSettings', {
    ai: { provider: draft.provider, model: draft.model.trim() === provider.model ? '' : draft.model.trim() },
    demo: { savedAnswers: draft.savedAnswers },
    findings: { minConfidence: draft.minConfidence }, score: { countFrom: draft.countFrom }, city: { theme: draft.theme, style: draft.style },
    cost: { hourlyRate: Number(draft.hourlyRate), lateFactor: Number(draft.lateFactor) },
  });
  const opt = list => list.map(p => ({ label: p.label, value: p.id }));

  return (
    <Stack space="space.400">
      <Stack space="space.100">
        <Heading size="large">Drift settings</Heading>
        <Text>How Drift checks tickets against specs, meeting notes and API files, for every project on this site.</Text>
      </Stack>
      {note && <SectionMessage appearance={note.appearance}><Text>{note.text}</Text></SectionMessage>}

      <Box xcss={card}>
        <Stack space="space.200">
          <Inline spread="space-between" alignBlock="center">
            <Heading size="medium">AI model</Heading>
            <Lozenge appearance={data.live ? 'success' : 'moved'} isBold>{data.live ? 'Connected' : 'Demo answers only'}</Lozenge>
          </Inline>
          <Text>Pages and tickets are always read from Confluence and Jira. This chooses who answers the questions about them.</Text>
          <Label labelFor="saved">Demo text nobody has edited</Label>
          <Select inputId="saved" options={SAVED} value={SAVED.find(o => o.value === draft.savedAnswers)} onChange={o => set('savedAnswers', o.value)} />
          {data.problem && <SectionMessage appearance="warning"><Text>{data.problem}</Text></SectionMessage>}
          <Label labelFor="provider">Provider</Label>
          <Select inputId="provider" options={opt(data.providers)} value={opt(data.providers).find(o => o.value === draft.provider)} onChange={o => { set('provider', o.value); set('model', data.providers.find(p => p.id === o.value).model); }} />
          {provider.keyVar && <Text>{provider.keySet ? `${provider.keyVar} is set.` : `Set ${provider.keyVar} with: forge variables set --encrypt ${provider.keyVar} <key>`}</Text>}
          {draft.provider === 'forge' && <Text>Atlassian's own models: no key and nothing leaves Atlassian, billed per use. The app needs the llm module in its manifest (see README).</Text>}
          {draft.provider !== 'none' && (
            <>
              <Label labelFor="model">Model</Label>
              <Textfield id="model" value={draft.model} onChange={e => set('model', e.target.value)} />
            </>
          )}
        </Stack>
      </Box>

      <Box xcss={card}>
        <Stack space="space.200">
          <Heading size="medium">Findings</Heading>
          <Label labelFor="min">Show findings the AI is at least this sure of</Label>
          <Select inputId="min" options={LEVELS} value={LEVELS.find(l => l.value === draft.minConfidence)} onChange={o => set('minConfidence', o.value)} />
          <Label labelFor="count">A ticket counts as drifting with an open finding of</Label>
          <Select inputId="count" options={LEVELS} value={LEVELS.find(l => l.value === draft.countFrom)} onChange={o => set('countFrom', o.value)} />
        </Stack>
      </Box>

      <Box xcss={card}>
        <Stack space="space.200">
          <Heading size="medium">Spec City</Heading>
          <Text>The default look of the 3D city for everyone on this site. People can still switch it for themselves on the page.</Text>
          <Label labelFor="theme">Place</Label>
          <Select inputId="theme" options={THEMES} value={THEMES.find(t => t.value === draft.theme)} onChange={o => set('theme', o.value)} />
          <Label labelFor="style">Style</Label>
          <Select inputId="style" options={STYLES} value={STYLES.find(t => t.value === draft.style)} onChange={o => set('style', o.value)} />
        </Stack>
      </Box>

      <Box xcss={card}>
        <Stack space="space.200">
          <Heading size="medium">Rework avoided</Heading>
          <Text>{`Fixing a requirement at acceptance testing costs ${draft.lateFactor || '?'} times as much as fixing it before the sprint. Studies put it at 8 to 20.`}</Text>
          <Inline space="space.200">
            <Stack space="space.050"><Label labelFor="rate">Hourly rate (USD)</Label><Textfield id="rate" type="number" value={draft.hourlyRate} onChange={e => set('hourlyRate', e.target.value)} /></Stack>
            <Stack space="space.050"><Label labelFor="late">Cost of fixing late (times)</Label><Textfield id="late" type="number" value={draft.lateFactor} onChange={e => set('lateFactor', e.target.value)} /></Stack>
          </Inline>
        </Stack>
      </Box>

      <ButtonGroup>
        <LoadingButton appearance="primary" isLoading={busy === 'saveSettings'} isDisabled={Boolean(busy)} onClick={save}>Save</LoadingButton>
        <Button appearance="subtle" isDisabled={Boolean(busy)} onClick={() => run('resetSettings')}>Reset to defaults</Button>
      </ButtonGroup>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
