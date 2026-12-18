import test from 'node:test';
import assert from 'node:assert/strict';
import { fileName, issueKey, refuse, scanPatch } from './guard.js';

const req = headers => ({ headers });

test('only this computer, and only pages served from it, may call the local API', () => {
  assert.equal(refuse(req({ host: 'localhost:8790' })), null);
  assert.equal(refuse(req({ host: '127.0.0.1:8790', origin: 'http://localhost:5190' })), null);
  assert.equal(refuse(req({ host: '[::1]:8790' })), null);
  assert.ok(refuse(req({ host: 'evil.example:8790' })), 'a name pointed at this computer');
  assert.ok(refuse(req({ host: 'localhost.evil.example' })));
  assert.ok(refuse(req({})), 'no host at all');
  for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example', '']) assert.ok(refuse(req({ host: 'localhost:8790', origin })), origin);
  assert.ok(refuse(req({ host: 'localhost:8790', 'sec-fetch-site': 'cross-site' })));
});

test('names and keys can not climb out of their folder or address', () => {
  assert.equal(fileName('../../etc/passwd'), '....etcpasswd');
  for (const bad of ['..', '.', '', '///', null]) assert.throws(() => fileName(bad), /not allowed/);
  assert.equal(issueKey('DESK-12'), 'DESK-12');
  for (const bad of ['DESK-1/../../user', 'DESK-1?x=1', 'desk-1', undefined]) assert.throws(() => issueKey(bad));
});

test('placing a scan can not change which file it points at', () => {
  assert.deepEqual(scanPatch({ rotationY: 1.5, offset: [1, 2], scale: null, file: '../../../x', url: 'http://evil', __proto__: { a: 1 } }), { rotationY: 1.5, scale: null, offset: [1, 2] });
  assert.deepEqual(scanPatch({ rotationY: 'a', offset: ['x'], scale: Infinity }), {});
});
