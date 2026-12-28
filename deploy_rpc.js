// Historical SQL viewer. No connection or deployment is performed.
import { readFileSync } from 'node:fs';

const source = new URL('./docs/archive/sql/fix_rpc.sql', import.meta.url);
console.error('Archived SQL for reference only. Use reviewed migrations for deployments.');
process.stdout.write(readFileSync(source, 'utf8'));
