// Run from the repo root on an operator-owned staging snapshot only.
// pg_restore executes SQL. Checksums detect changes, not the origin of an archive.
import {spawnSync} from 'node:child_process';
import {lstatSync,copyFileSync,mkdirSync,readFileSync, mkdtempSync,writeFileSync,unlinkSync,realpathSync,rmSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PDFDocument} from 'pdf-lib';

assert.ok(process.argv.length===5 && process.argv[2]==='--trusted-staging','Provide an approved offline snapshot folder and the local Playwright lab directory');
const root=realpathSync(process.cwd()),dir=realpathSync(process.argv[3]);
assert.ok(!dir.toLowerCase().startsWith(root.toLowerCase()),'Keep all private data outside the checkout');
const digest=buf=>createHash('sha256').update(buf).digest('hex');
function checked(file, expected) {
  assert.ok(lstatSync(file).isFile(),'Expected a regular file');
  const bytes=readFileSync(file);
  assert.ok(digest(bytes)===expected.toLowerCase(),'Snapshot checksum mismatch');
  return bytes;
}
function snapshotFile(name){
  const file=join(dir,name);
  return checked(file,readFileSync(file+'.sha256','ascii').trim().split(/\s+/)[0]);
}
const archive=join(dir,'app.dump');
snapshotFile('app.dump');
const meta=JSON.parse(snapshotFile('inventory.json'));
assert.ok(meta.holds===0 && meta.users.length && meta.objects.length && meta.sellers && meta.buyers);
assert.ok(lstatSync(join(dir,'objects')).isDirectory());
const work=mkdtempSync(join(dir,'rehearsal-')),data=join(work,'db'),pass=join(work,'password');
const listener=createServer().listen(0,'127.0.0.1');
await once(listener,'listening');
const port=String(listener.address().port);
await new Promise(resolve=>listener.close(resolve));
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
env.PGCLIENTENCODING='UTF8';env.PGPASSWORD=randomBytes(32).toString('hex');
const connect=['-h','127.0.0.1','-p',port,'-w','-U','postgres','-d','postgres'];
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{input,env,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:10*1024*1024,stdio:cmd==='pg_ctl'?'ignore':'pipe'});
 if (r.status!==0) {
   // Never include database errors, queries, paths or row values in test output.
   throw Error(cmd+' failed during '+step);
 }
 return r.stdout?.trim()||'';
}
const sql=s=>run('psql',[...connect,'-qAt','-X','-v','ON_ERROR_STOP=1'],s);
const read=f=>readFileSync(resolve(root,f),'utf8');
const report=name=>JSON.parse(sql('SELECT row_to_json(q) FROM (\n'+read('tools/vault-'+name+'.sql').trim().replace(/;$/,'')+'\n) q;'));
let step='initialization';
const fixture=`CREATE ROLE supabase_admin NOLOGIN; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE anon;
CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz, raw_user_meta_data jsonb,email_confirmed_at timestamptz,banned_until timestamptz, is_anonymous boolean DEFAULT false,deleted_at timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz,not_after timestamptz);
CREATE TABLE auth.identities(user_id uuid,provider text,identity_data jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role,anon;
DROP SCHEMA public;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,public boolean);
CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text REFERENCES storage.buckets,name text,owner_id text,version text,metadata jsonb,UNIQUE(bucket_id,name));`;
const restore=phase=>run('pg_restore',[...connect,'--no-owner','--exit-on-error','--single-transaction','--section='+phase,archive]);

// Keep untrusted metadata out of SQL syntax. Only synthetic email addresses and sessions.
function records(name,columns){
 const data=Buffer.from(JSON.stringify(meta[name])).toString('base64');
 return "jsonb_to_recordset(convert_from(decode('"+data+"','base64'),'UTF8')::jsonb) AS x("+columns+")";
}
function loadMetadata() {
 sql(`INSERT INTO auth.users(id,email,email_confirmed_at,banned_until,is_anonymous,deleted_at,raw_user_meta_data)
   SELECT id,id::text||'@example.invalid',email_confirmed_at,banned_until,is_anonymous,deleted_at,
     jsonb_build_object('rarebit_plugin_vault',plugin)
   FROM ${records('users','id uuid,email_confirmed_at timestamptz,banned_until timestamptz,is_anonymous boolean,deleted_at timestamptz,plugin boolean')};
   INSERT INTO auth.identities(user_id,provider,identity_data)
   SELECT user_id,provider,jsonb_build_object('email',user_id::text||'@example.invalid','email_verified',verified)
   FROM ${records('identities','user_id uuid,provider text,verified boolean')};
   INSERT INTO storage.buckets SELECT * FROM ${records('buckets','id text,public boolean')};
   INSERT INTO storage.objects SELECT * FROM ${records('objects','id uuid,bucket_id text,name text,owner_id text,version text,metadata jsonb')};`);
}
function recoverFiles(){
 const destination=join(work,'media');
 mkdirSync(destination);
 let size=0;
 for(const entry of meta.objects){
   assert.match(entry.id,/^[a-f0-9-]{36}$/);
   const file=join(dir,'objects',entry.id);
   const target=join(destination,entry.id);
   const bytes=checked(file,entry.sha256);
   assert.equal(bytes.length,entry.metadata.size);
   copyFileSync(file,target);
   checked(target,entry.sha256);
   size+=bytes.length;
 }
 const damaged=join(destination,meta.objects[0].id);
 writeFileSync(damaged,'broken');
 assert.throws(()=>checked(damaged,meta.objects[0].sha256),/checksum mismatch/);
 copyFileSync(join(dir,'objects',meta.objects[0].id),damaged);
 checked(damaged,meta.objects[0].sha256);
 console.log('PASS restored and verified',meta.objects.length,'objects,',size,'bytes, corrupted copy detected and repaired');
}

// Inspect restored copies only. Never navigate to a stored URL or render receipt content.
async function inspectFiles() {
 const {chromium}=createRequire(join(realpathSync(process.argv[4]),'package.json'))('playwright-core');
 const browser=await chromium.launch({channel:'msedge',headless:true});
 let images=0,pdfs=0;
 const unreadable=[];
 try {
   const page=await browser.newPage({offline:true,serviceWorkers:'block'});
   for(const entry of meta.objects){
     const body=checked(join(work,'media',entry.id),entry.sha256);
     const type=entry.metadata.mimetype;
     if(type==='application/pdf'){
       assert.equal(entry.bucket_id,'wallet_receipts');
       let readable=false;
       try {
         const doc=await PDFDocument.load(body,{throwOnInvalidObject:true,updateMetadata:false});
         readable=doc.getPageCount()>0 && doc.getPages().length===doc.getPageCount();
       } catch { /* Report only totals. Never log PDF content or parser errors. */ }
       if(readable) pdfs++;
       else unreadable.push(entry);
     } else {
       assert.ok(['image/webp','image/png','image/jpeg'].includes(type),'Review unexpected media type');
       const ok=await page.evaluate(async ({base64,type})=>{
         const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
         const image=await createImageBitmap(new Blob([bytes],{type}));
         const valid=image.width>0 && image.height>0;
         image.close();
         return valid;
       },{base64:body.toString('base64'),type});
       assert.ok(ok,'Image decoding failed');
       images++;
     }
   }
 } finally {await browser.close();}
 console.log('Decoded images',images,'PDFs with pages',pdfs);
 if(!unreadable.length)return;
 // IDs already validated by recoverFiles. Count affected records without exposing them.
 const ids=unreadable.map(entry=>"'"+entry.id+"'").join(',');
 const [links,active]=sql(`SELECT count(*),count(s.user_id) FROM storage.objects o
   JOIN public.transactions t ON o.name=t.receipt_path
   LEFT JOIN rarebits_internal.sellers s ON s.user_id=t.user_id AND s.disabled_at IS NULL
   WHERE o.bucket_id='wallet_receipts' AND o.id IN (${ids});`).split('|').map(Number);
 console.warn('WARNING unreadable source PDFs',unreadable.length,'transaction links',links,'active seller links',active);
 assert.equal(active,0,'Unreadable active seller receipts');
 assert.ok(unreadable.length<=5 && unreadable.every(entry=>entry.metadata.size===33) &&
   new Set(unreadable.map(entry=>entry.sha256)).size===1,'Review change in staging PDF exceptions');
}

let started=false;
try{
 writeFileSync(pass,env.PGPASSWORD,{mode:0o600});
 run('initdb',['-D',data,'-U','postgres','--no-locale','--encoding=UTF8','--auth=scram-sha-256','--pwfile='+pass]);
 unlinkSync(pass);
 run('pg_ctl',['-D',data,'-l',join(work,'postgres.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']); started=true;
 assert.ok(sql('SHOW data_directory').replaceAll('\\','/').toLowerCase()===data.replaceAll('\\','/').toLowerCase());
 step='local metadata';
 recoverFiles();
 sql(fixture);
 loadMetadata();
 step='schema';
 const preSQL=run('pg_restore',['--no-owner','--section=pre-data','-f','-',archive]);
 const cleaned=preSQL.replace(/^ALTER TABLE ONLY (?:public|rarebits_internal)\.\w+ ALTER COLUMN (?:\w+|"position") SET \(pg_attver=\d+\);\r?$/gm,'');
 console.log('Removed local-only unsupported column options',preSQL.match(/pg_attver=/g)?.length);
 assert.ok(!cleaned.includes('pg_attver='));
 sql(cleaned); step='data'; restore('data');
 step='constraints and grants';
 restore('post-data');
 assert.equal(sql("SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','rarebits_internal')"),'82');
 console.log('PASS 82 application tables including constraints and grants');
 step='reconciliation';
 const ledger=report('reconciliation'),access=report('staging-postflight'),audit=report('recovery-audit');
 console.log('Recovery audit',audit);
 assert.ok(Object.entries(ledger).every(([key,value])=>key==='posted_orders'||value===0));
 assert.ok(access.historical_shop_disabled && access.api_roles_present && access.invoice_lock &&
   access.moved_functions===7 && access.vault_tables===20 && !access.public_rpc_mismatches &&
   !access.exposed_private_grants && !access.table_mismatches);
 for(const name of ['buyer_mismatch','order_mismatch','seller_mismatch','missing_links','foreign_links','stale_listings','stale_galleries','active_ownerless_links']){
   assert.equal(audit[name],0,name);
 }
 assert.equal(audit.private_receipt_bucket,1);
 const totals=sql(`SELECT (SELECT count(*) FROM rarebits_internal.vault_orders),
   (SELECT count(*) FROM rarebits_internal.vault_events),(SELECT count(*) FROM rarebits_internal.vault_stores),
   (SELECT count(*) FROM rarebits_internal.vault_buyers),(SELECT count(*) FROM rarebits_internal.sellers WHERE disabled_at IS NULL);`);
 assert.equal(totals,[meta.orders,meta.events,meta.stores,meta.buyers,meta.sellers].join('|'));
 console.log('PASS seller, buyer, order, event and ledger checks');
 step='media inspection';
 await inspectFiles();
 step='identity links';
 sql("SET rarebits.recovery_fixture='local-4L4';\n"+read('tests/database/vault-recovered-accounts.sql'));
 console.log('PASS synthetic sessions, seller isolation, buyer identity and order history');
 step='gallery';
 sql("SET rarebits.recovery_fixture='local-4L4';\n"+read('tests/database/vault-recovered-gallery.sql'));
 console.log('PASS gallery lookup, changed version and missing owner detection');
}finally{
 if(started)run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
 assert.equal(dirname(realpathSync(work)),dir);assert.match(basename(work),/^rehearsal-[A-Za-z0-9]{6}$/);
 rmSync(work,{recursive:true,force:true,maxRetries:4});
}
