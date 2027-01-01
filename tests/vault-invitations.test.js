import test from 'node:test';
import assert from 'node:assert/strict';
import { findClients, invitation, invitationContacts, inviteUrl, whatsappDraft } from '../src/plugins/vault/invitations.js';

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

test('WhatsApp draft uses the selected phone and contains no local invitation or token', () => {
  const expiry = '2027-01-30T18:00:00Z';
  const now = Date.parse(expiry) - 1000;
  const { href, message } = whatsappDraft('+60123456789', expiry, now);
  const url = new URL(href);
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/60123456789');
  assert.deepEqual([...url.searchParams.entries()], [['text', message]]);
  assert.match(message, /UJIAN/);
  assert.match(message, /31 Januari 2027/);
  assert.match(message, /sekali guna/);
  assert.doesNotMatch(message, /https?:|127\.0\.0\.1|localhost|#invite|[0-9a-f]{64}/);
  for (const phone of ['0123456789', '+0123456789', '+60123456789?text=x', '', null]) {
    assert.equal(whatsappDraft(phone, expiry, now), null);
  }
  assert.equal(whatsappDraft('+60123456789', expiry, Date.parse(expiry)), null);
  assert.equal(whatsappDraft('+60123456789', 'invalid', now), null);
});

test('a scoped invitation is never sent to the staging default or a different host',()=>{
  const data={store:'a',state:'pending',hostname:'koleksi.test',revision:5,token:'a'.repeat(64)};
  assert.equal(inviteUrl('a',data,4141),'http://koleksi.test:4141/invite#invite='+data.token);
  assert.throws(()=>inviteUrl('a',data));
  assert.throws(()=>inviteUrl('b',data,4141));
  for(const hostname of ['a.test@other.test','a.test/path','a.test:443','example.com',null]){
    assert.throws(()=>inviteUrl('a',{...data,hostname},4141));
  }
});

test('link is local, single-store and keeps the invitation in a fragment', () => {
  const token = 'a'.repeat(64);
  const data = { state: 'pending', store: 'demo', token };
  assert.equal(inviteUrl('demo',data), 'http://127.0.0.1:3101/invite#invite=' + token);
  for (const invalid of [{store:'another'}, {state:'linked'}, {state:'expired'}, {token:'wrong'}]) {
    assert.throws(() => inviteUrl('demo', { ...data, ...invalid }));
  }
});
