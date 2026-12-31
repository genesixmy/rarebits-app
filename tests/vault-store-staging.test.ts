import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../supabase/functions/vault-store-staging/handler.ts";

const store = "30000000-0000-4000-8000-000000000001";
const request = "40000000-0000-4000-8000-000000000002";
const subject = "50000000-0000-4000-8000-000000000003";
const config = { base:"https://wjmuqyzwccaaydpkipnb.supabase.co", store, gate:"a".repeat(64), service:"server", anon:"public" };
const website = {store, action:"website"};
const item = { variant_id:request, price_sen:900, qty:1 };
const reserve = {store, action:"reserve", request, cart:[item]};
const confirm = {store, action:"confirm", request, linked:true, zone:"pickup", total:900,
  recipient:{email:"sample@example.invalid",name:"Demo",phone:"0123456789",method:"pickup"}};
const auth = {"x-vault-identity":"Bearer buyer"};
const held = { state:"held", expires_at:"2027-01-01T00:00:00Z", server_now:"2026-12-31T23:59:00Z", private:"secret" };

async function run(body: unknown, headers: Record<string,string> = {}, data: unknown = held, status=200) {
  const calls: string[] = [];
  const req = new Request("https://example.invalid/", { method:"POST",body:JSON.stringify(body),
    headers:{"content-type":"application/json","x-vault-gateway":config.gate,...headers} });
  const res = await handle(req,config,async (url,opts)=>{
    const name=String(url).split("/").at(-1)!;
    calls.push(name);
    assert.equal(String(url),config.base+"/rest/v1/rpc/"+name);
    assert.equal(opts?.redirect,"error");
    const h=new Headers(opts?.headers);
    assert.equal(h.has("x-vault-gateway"),false);
    const input=JSON.parse(String(opts?.body));
    assert.equal(input.p_store,store);
    if(name==="vault_buyer_identity_v1"){
      assert.equal(h.get("authorization"),"Bearer buyer");
      assert.equal(h.get("apikey"),"public");
      return Response.json({subject,email:confirm.recipient.email});
    }
    assert.equal(h.get("authorization"),"Bearer server");
    if(name==="vault_checkout_order_v2") assert.equal(input.p_subject,headers["x-vault-identity"]?subject:null);
    return Response.json(data,{status});
  });
  assert.match(res.headers.get("cache-control")!,/no-store/);
  return { status:res.status, text:await res.text(), calls };
}

test("staging gateway checks shop, server credential, request shape and size before RPC",async()=>{
  for(const body of [{...website,store:request},{...website,rpc:"other"},{...confirm,subject},
    {...reserve,cart:[]},{...reserve,cart:Array(21).fill(item)},{...reserve,request:"bad"},
    {store,action:"pay",request},{...website,extra:"x".repeat(13000)}]){
    const result=await run(body);
    assert.ok([400,413].includes(result.status));
    assert.deepEqual(result.calls,[]);
  }
  for(const headers of [{"x-vault-gateway":"wrong"},{origin:"https://example.invalid"}] as Record<string,string>[]) {
    assert.equal((await run(website,headers)).status,403);
  }
});

test("website, hold and order actions each use their fixed staging RPC",async()=>{
  const profile=await run(website,{},null);
  assert.deepEqual(profile.calls,["vault_storefront_v1"]);
  assert.equal(profile.text,"null");
  for(const body of [reserve,{store,request,action:"status"},{store,request,action:"cancel"}]) {
    const hold=await run(body);
    assert.equal(hold.status,200);
    assert.deepEqual(hold.calls,["vault_checkout_quote_v1"]);
    assert.doesNotMatch(hold.text,/secret/);
  }
  for(const body of [confirm,{store,request,action:"status",linked:true},{store,request,action:"cancel",linked:true}]) {
    const buyer=await run(body,auth);
    assert.equal(buyer.status,200);
    assert.deepEqual(buyer.calls,["vault_buyer_identity_v1","vault_checkout_order_v2"]);
    const guest=await run({...body,linked:false});
    assert.equal(guest.status,200);
    assert.deepEqual(guest.calls,["vault_checkout_order_v2"]);
  }
});

test("verified buyer required for linked checkout and failures reveal no database details",async()=>{
  assert.equal((await run(confirm)).status,401);
  assert.equal((await run({...confirm,recipient:{...confirm.recipient,email:"changed@example.invalid"}},auth)).status,401);
  assert.equal((await run({...confirm,linked:false},auth)).status,400);
  const conflict=await run(reserve,{}, {code:"P0001",message:"offer changed"},400);
  assert.deepEqual(JSON.parse(conflict.text),{state:"changed"});
  const missing=await run({store,request,action:"status"},{},{code:"P0002"},500);
  assert.deepEqual(JSON.parse(missing.text),{state:"missing"});
  const unavailable=await run(website,{}, {message:"secret"},500);
  assert.equal(unavailable.status,503);
  assert.equal(unavailable.text,"");
});
