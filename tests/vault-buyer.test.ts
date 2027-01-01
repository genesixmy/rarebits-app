import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../supabase/functions/vault-buyer/handler.ts";

const store = "30000000-0000-4000-8000-000000000001";
const subject = "40000000-0000-4000-8000-000000000001";
const config = {
  sellerUrl: "https://wjmuqyzwccaaydpkipnb.supabase.co",
  serviceKey: "synthetic-private",
  publicKey: "synthetic-public",
  gateway: "a".repeat(64),
  storeId: store,
};
const identity = { subject, email:"buyer@example.invalid" };
const registration = { action:"register", name:"New", store };
const invite = { action:"accept", token:"b".repeat(64), store };

async function simulate(body: unknown, options: {
  header?: string; origin?: string; profile?: unknown; authStatus?: number;
  settings?: typeof config; rpcStatus?: number; rpcCode?: string; pending?: boolean;
} = {}) {
  const headers = new Headers({
    "content-type":"application/json", "x-vault-gateway":options.header ?? config.gateway,
    authorization:"Bearer session",
  });
  if (options.origin) headers.set("origin",options.origin);
  const req = new Request("https://example.invalid/vault-buyer", {
    method:"POST", headers, body:JSON.stringify(body),
  });
  const calls: { url:string; headers:Headers; data:Record<string,unknown> }[] = [];
  const send: typeof fetch = async (url, init) => {
    const data = JSON.parse(String(init?.body));
    calls.push({ url:String(url), headers:new Headers(init?.headers), data });
    assert.equal(init?.redirect,"error");
    if (calls.length === 1) return Response.json(
      "profile" in options ? options.profile : identity, { status:options.authStatus ?? 200 },
    );
    if (options.rpcCode) return Response.json({code:options.rpcCode, message:"private"}, {status:500});
    return Response.json(String(url).endsWith("orders_v2")
      ? { orders:[{order_id:"test",state:"paid",method:"delivery",fulfillment:"shipped",courier:"Pos Test",tracking_no:"MY-2026",client_id:"private",invoice_id:"private"},
          {order_id:"second",method:"pickup",fulfillment:"ready",tracking_no:"private",recipient:"private"}] }
      : { state:options.pending ? "pending_approval" : "linked",seller_id:"private" }, { status:options.rpcStatus ?? 200 });
  };
  const res = await handle(req, options.settings ?? config, send);
  assert.equal(res.headers.get("cache-control"),"no-store");
  return { status:res.status, text:await res.text(), calls };
}

test("staging requires an active buyer session and the configured server",async () => {
  for (const options of [
    {header:""}, {header:"invalid"}, {origin:"http://127.0.0.1:3101"},
    {settings:{...config,sellerUrl:"https://other.invalid"}}, {settings:{...config,gateway:""}},
  ]) assert.equal((await simulate(invite,options)).calls.length,0);
  for (const body of [
    {...registration,phone:"123"}, {...invite,user_id:subject}, {...invite,token:"bad"},
    {...registration,store:subject}, {store,action:"orders",p_request:store},
  ]) assert.equal((await simulate(body)).calls.length,0);
  for (const profile of [null,{}, {...identity,email:null},{...identity,subject:"invalid"}]) {
    const {status,calls} = await simulate(invite,{profile});
    assert.equal(status,401);
    assert.equal(calls.length,1);
  }
  assert.equal((await simulate(invite,{authStatus:401})).status,401);
  assert.equal((await simulate(invite,{authStatus:503})).status,503);
});

test("only a server-selected domain and revision accompany the verified shop identity",async()=>{
  const domain={hostname:"vault.shop.test",revision:7};
  const settings={...config,domain};
  for (const body of [invite,registration,{action:"orders",store}]) {
    const {calls,status}=await simulate(body,{settings});
    assert.equal(status,200);
    assert.deepEqual(calls[0].data,{p_store:store});
    assert.equal(calls[1].data.p_subject,subject);
    assert.equal(calls[1].data.p_hostname,domain.hostname);
    assert.equal(calls[1].data.p_revision,domain.revision);
    assert.equal(calls[1].data.p_store,store);
  }
  for(const extra of [{hostname:domain.hostname},{revision:7},{domain}]) {
    assert.equal((await simulate({...invite,...extra},{settings})).calls.length,0);
  }
  for(const patch of [{revision:0},{hostname:"vault.shop.test:80"},{hostname:"vault.example.com"}]) {
    const invalid={...settings,domain:{...domain,...patch}};
    assert.equal((await simulate(invite,{settings:invalid})).calls.length,0);
  }
});

test("pending phone approval returns no order or seller details",async () => {
  const {status,text,calls} = await simulate(invite,{pending:true});
  assert.equal(status,202);
  assert.equal(calls.length,2);
  assert.deepEqual(JSON.parse(text),{state:"pending_approval"});
});

test("identity lookup uses the buyer session and only verified email is linked",async () => {
  const {status,text,calls} = await simulate(invite);
  assert.equal(status,200);
  assert.deepEqual(JSON.parse(text),{state:"linked"});
  assert.equal(calls[0].url,config.sellerUrl+"/rest/v1/rpc/vault_buyer_identity_v1");
  assert.deepEqual(calls[0].data,{p_store:store});
  assert.equal(calls[0].headers.get("authorization"),"Bearer session");
  assert.equal(calls[0].headers.get("apikey"),config.publicKey);
  assert.equal(calls[1].headers.get("authorization"),"Bearer "+config.serviceKey);
  assert.equal(calls[1].url,config.sellerUrl+"/rest/v1/rpc/vault_buyer_v2");
  assert.deepEqual(calls[1].data,{
    p_store:store,p_issuer:config.sellerUrl+"/auth/v1",p_subject:subject,p_verified_email:identity.email,
    p_verified_phone:null,p_token:invite.token,p_name:null,
  });
  for (const call of calls) assert.equal(call.headers.has("x-vault-gateway"),false);
  assert.equal((await simulate(registration)).calls[1].data.p_name,"New");
  assert.equal((await simulate(invite,{rpcStatus:400})).text,"");
});

test("missing links and spent tokens are conflicts without disclosing database details",async () => {
  for (const body of [invite,{action:"orders",store}]) {
    const missing = await simulate(body,{rpcCode:"P0002"});
    assert.equal(missing.status,409);
    assert.equal(missing.text,"");
    assert.equal((await simulate(body,{rpcCode:"XX000"})).status,503);
    assert.equal((await simulate(body,{rpcStatus:500})).status,503);
    assert.equal((await simulate(body,{authStatus:500})).status,503);
  }
  assert.equal((await simulate(registration,{rpcCode:"P0002"})).status,503);
});

test("history omits seller data and cannot attach checkout",async () => {
  const { calls,text } = await simulate({action:"orders",store});
  assert.equal(calls[1].url,config.sellerUrl+"/rest/v1/rpc/vault_buyer_orders_v2");
  assert.deepEqual(Object.keys(calls[1].data).sort(),["p_issuer","p_store","p_subject"]);
  assert.deepEqual(JSON.parse(text),{orders:[
    {order_id:"test",state:"paid",method:"delivery",fulfillment:"shipped",courier:"Pos Test",tracking_no:"MY-2026"},
    {order_id:"second",method:"pickup",fulfillment:"ready"},
  ]});
});
