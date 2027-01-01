import test from 'node:test';
import assert from 'node:assert/strict';
import { addresses, addressMessage, inputError, domainStatus, canUseDomain } from '../src/plugins/vault/domains.js';

test('the seller sees why a domain cannot become primary',()=>{
  const active={state:'active',valid_until:'2027-01-02T01:00:00Z'};
  const now=Date.parse(active.valid_until);
  assert.equal(canUseDomain(active,now-1),true);
  assert.equal(canUseDomain(active,now),false);
  assert.equal(canUseDomain({state:'active'}),false);
  assert.equal(canUseDomain({...active,state:'quarantined'},now-1),false);
  assert.match(domainStatus(active,now),/semakan semula/);
  assert.match(domainStatus({state:'verified',target_ok:false}),/DNS/);
  assert.match(domainStatus({state:'verified',target_ok:true}),/SSL/);
  assert.match(domainStatus({state:'quarantined'}),/Dikuarantin/);
  assert.match(domainStatus({state:'pending',expires_at:active.valid_until},now),/luput/);
});

test('address input separates slugs from custom DNS names', () => {
  for (const value of ['-abc','abc-','ab','a'.repeat(41),'xn--label','a.b','kedai saya']) {
    assert.ok(inputError(value,'shop.test',true));
  }
  for (const value of ['shop.test','vault.shop.test','https://a.test','a.test:80','a.test/','127.0.0.1','*.test','xn--abc.test','abc..test']) {
    assert.ok(inputError(value,'shop.test',false));
  }
  assert.equal(inputError('nama-kedai','shop.test',true),'');
  assert.equal(inputError('kedai.my','shop.test',false),'');
});

test('domain commands use session ownership, captured revision and only applicable parameters',async()=>{
  const calls=[];
  const client={rpc:async(name,args)=>{
    assert.equal(name,'vault_addresses_v1');
    calls.push(args);
    return {data:{revision:3,domains:[],challenge:'once',domain_id:'test'}};
  }};
  await addresses(client);
  assert.deepEqual(calls.pop(),{p_action:'list'});
  for(const action of ['reserve','add','primary','renew','detach']){
    const {directory,proof}=await addresses(client,{action,revision:2,id:'test',value:'vault',owner:'ignored'});
    assert.deepEqual(calls.pop(),{p_action:action,p_revision:2,
      ...(['reserve','add'].includes(action)?{p_value:'vault'}:{p_domain:'test'})});
    assert.equal(JSON.stringify(directory).includes('once'),false);
    assert.deepEqual(proof,{id:'test',value:'once'});
  }
  await assert.rejects(addresses(client,{action:'reserve',value:'abc'}));
  await assert.rejects(addresses(client,{action:'activate',revision:2,id:'test'}));
  assert.equal(calls.length,0);
});

test('conflicts require review and technical errors stay private',async()=>{
  const error={message:'Stale address revision'};
  await assert.rejects(addresses({rpc:async()=>({error})}),e=>e===error);
  assert.match(addressMessage(error),/berubah/);
  assert.doesNotMatch(addressMessage({message:'private error'}),/private/);
});
