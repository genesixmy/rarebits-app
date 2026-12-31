import test from 'node:test';
import assert from 'node:assert/strict';
import { findClients, invitation, invitationContacts, inviteUrl } from '../src/plugins/vault/invitations.js';

test('invitation search filters by owner and escapes LIKE characters', async () => {
  const calls = [];
  const query = {};
  for (const op of ['from','select','eq','ilike','order','limit']) {
    query[op] = (...args) => { calls.push([op,...args]); return query; };
  }
  assert.deepEqual(await findClients(query,'seller','  '), []);
  assert.equal(calls.length,0);
  await findClients(query,'seller','  a_b%  ');
  assert.deepEqual(calls, [
    ['from','clients'],['select','id,name,email,client_phones(phone_number)'],['eq','user_id','seller'],
    ['ilike','name','%a\\_b\\%%'],['order','name'],['limit',20],
  ]);
});

test('one letter starts an owner-scoped suggestion request that can be cancelled', async () => {
  const { signal } = new AbortController();
  const data = [{ id: '1', name: 'Aina', email: null }];
  const query = {
    data,
    from() { return this; },
    select() { return this; },
    eq(field, owner) { assert.deepEqual([field, owner], ['user_id', 'seller']); return this; },
    ilike(field, pattern) { assert.deepEqual([field, pattern], ['name', '%a%']); return this; },
    order() { return this; },
    limit(n) { assert.equal(n, 20); return this; },
    abortSignal(value) { this.signal = value; return this; },
  };
  assert.deepEqual(await findClients(query, 'seller', ' a ', signal), data);
  assert.equal(query.signal, signal);
});

test('only issue submits a contact and status/revoke do not send buyer details', async () => {
  const client = { rpc: async (name, args) => {
    assert.equal(name, 'vault_invite_v1');
    return { data: args };
  }};
  for (const action of ['status','revoke','issue']) {
    const email = 'test@example.invalid';
    const args = await invitation(client, 'client-id', action, email);
    assert.deepEqual(args, { p_client: 'client-id', p_action: action,
      ...(action === 'issue' && { p_channel:'email', p_contact:email }) });
  }
  await assert.rejects(invitation(client,'client-id','accept'), /Invalid action/);
  await assert.rejects(invitation({ rpc: async () => ({ error: true }) },'client-id','issue'), /unavailable/);
});

test('phone invitations support multiple saved numbers without requiring email', async () => {
  const client_phones = ['012-345 6789', '+60 (12) 3456789', '60123456789', '+6598765432', null, '123']
    .map(phone_number => ({ phone_number }));
  const contacts = invitationContacts({ email: null, client_phones });
  assert.deepEqual(contacts, [
    { channel: 'phone', value: '+60123456789' },
    { channel: 'phone', value: '+6598765432' },
  ]);
  assert.deepEqual(invitationContacts({ email: ' a@example.invalid ', client_phones }),
    [{ channel: 'email', value: 'a@example.invalid' }, ...contacts]);
  assert.deepEqual(invitationContacts({ email: ' ' }), []);
  const client = { rpc: async (name, args) => {
    assert.equal(name, 'vault_invite_v1');
    return { data: args };
  }};
  const { value, channel } = contacts[1];
  assert.deepEqual(await invitation(client, 'id', 'issue', value, channel),
    { p_client: 'id', p_action: 'issue', p_channel: 'phone', p_contact: value });
  for (const action of ['status','revoke']) {
    assert.deepEqual(await invitation(client, 'id', action, value, channel), { p_client: 'id', p_action: action });
  }
  await assert.rejects(invitation(client, 'id', 'issue', value, 'other'), /unavailable/);
});

test('link is local, single-store and keeps the invitation in a fragment', () => {
  const token = 'a'.repeat(64);
  const data = { state: 'pending', store: 'demo', token };
  assert.equal(inviteUrl('demo',data), 'http://127.0.0.1:3101/invite#invite=' + token);
  for (const invalid of [{store:'another'}, {state:'linked'}, {state:'expired'}, {token:'wrong'}]) {
    assert.throws(() => inviteUrl('demo', { ...data, ...invalid }));
  }
});
