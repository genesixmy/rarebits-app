// Local fixtures only. No network, provider credentials or privileged browser RPC.
import { createHash } from 'node:crypto';

export function simulatedCheck(host, evidence = {}) {
  if (!host.endsWith('.test')) throw Error('Test hosts only');
  const expected = 'hosting.shop.test';
  const { txt, target = expected, certificate = { host, trusted:true, days:30 } } = evidence;
  const hash = txt === undefined ? null : txt === null ? new Uint8Array()
    : createHash('sha256').update(txt).digest();
  const tlsDays = certificate?.host === host && certificate.trusted === true ? certificate.days : null;
  return [hash,target === expected,tlsDays];
}

export async function observe(db, id, host, revision, evidence = {}) {
  const [hash, target, days] = simulatedCheck(host,evidence);
  // PGlite can observe multiple reads in the same millisecond.
  await new Promise(resolve => setTimeout(resolve,2));
  const { rows } = await db.query(`SELECT rarebits_internal.apply_vault_domain_check(
    $1,$2,$3,clock_timestamp(),$4,$5,clock_timestamp()+$6::double precision*interval '1 day') AS state`,
    [id,host,revision,hash,target,days]);
  return rows[0].state;
}
