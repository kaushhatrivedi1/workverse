// The dialog where a PM approves, edits or dismisses one finding. Nothing changes in Jira until they press a button here.
import React, { useEffect, useState } from 'react';
import { Button, Inline, Label, Link, LoadingButton, Lozenge, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, SectionMessage, Spinner, Stack, Strong, Text, TextArea } from '@forge/react';
import { call, errorText } from './call.js';
import { CONFIDENCE, SOURCES, TYPES } from './types.js';

const plain = text => text.replace(/`/g, '');

/** @param {{ row: { issueKey: string, id: string, summary: string }, onClose: Function, onDone: Function }} props */
export function Review({ row, onClose, onDone }) {
  const { issueKey, id } = row;
  const [data, setData] = useState(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    call('finding', { issueKey, id }).then(r => {
      setData(r);
      setWords(r.edit?.after ?? (r.finding.answer ? `The client answered: ${r.finding.answer.text}` : r.finding.proposedQuestion ?? r.finding.summary));
    }, e => setError(errorText(e)));
  }, []);

  const run = async (button, name, payload = {}) => {
    setBusy(button); setError(null);
    try { await call(name, { issueKey, id, ...payload }); onDone(); } catch (e) { setError(errorText(e)); setBusy(null); }
  };
  const edit = data?.edit;
  const seen = edit && { how: edit.how, before: edit.before };
  const empty = !words.trim();

  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader><ModalTitle>{`Review ${issueKey}`}</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
          {!data && !error && <Spinner label="Loading" />}
          {data && <Details finding={data.finding} />}
          {data && (
            <Stack space="space.100">
              {edit?.before && <Text><Strong>The ticket says now:</Strong> {plain(edit.before)}</Text>}
              <Label labelFor="words">{!edit ? 'Comment to post on the ticket' : edit.before ? 'Change that line to' : 'Add this to the acceptance criteria'}</Label>
              <TextArea id="words" value={words} isDisabled={Boolean(busy)} onChange={e => setWords(e.target.value)} />
            </Stack>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Inline space="space.100">
          <Button appearance="subtle" isDisabled={Boolean(busy)} onClick={onClose}>Cancel</Button>
          {data && <LoadingButton isLoading={busy === 'dismiss'} isDisabled={Boolean(busy)} onClick={() => run('dismiss', 'dismiss')}>Dismiss</LoadingButton>}
          {edit && <LoadingButton isLoading={busy === 'comment'} isDisabled={Boolean(busy) || empty} onClick={() => run('comment', 'approve', { how: 'comment', words })}>Post as a comment</LoadingButton>}
          {data && (edit
            ? <LoadingButton appearance="primary" isLoading={busy === 'edit'} isDisabled={Boolean(busy) || empty} onClick={() => run('edit', 'approve', { how: 'edit', words, seen })}>Update ticket</LoadingButton>
            : <LoadingButton appearance="primary" isLoading={busy === 'comment'} isDisabled={Boolean(busy) || empty} onClick={() => run('comment', 'approve', { how: 'comment', words })}>Post comment</LoadingButton>)}
        </Inline>
      </ModalFooter>
    </Modal>
  );
}

/** What was found and the quotes that prove it. */
export function Details({ finding }) {
  const [label, appearance] = TYPES[finding.type];
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={appearance}>{label}</Lozenge>
        <Text>{CONFIDENCE[finding.confidence]}</Text>
      </Inline>
      <Text><Strong>{finding.summary}</Strong></Text>
      {finding.answer && (
        <SectionMessage appearance="success" title="The client answered">
          <Text>{finding.answer.text}</Text>
        </SectionMessage>
      )}
      {finding.evidence.map(e => (
        <Text key={`${e.from}:${e.quote}`}>{SOURCES[e.from]}: “{e.quote}”{e.from !== 'ticket' && <> <Link href={e.sourceUrl} openNewTab>Open</Link></>}</Text>
      ))}
    </Stack>
  );
}
