// Local query adapter for the two Edge handlers. Identifiers come from the
// handlers' table specs. All business values are bound to in-memory PostgreSQL.
import assert from 'node:assert/strict';
import { db } from './fixture.mjs';

function identifier(value) {
  const name = value.trim();
  assert.match(name, /^[a-z_][a-z_0-9]*$/);
  return '"' + name + '"';
}

export function from(table) {
  const target = 'public.' + identifier(table);
  let fields = '*', ordering = '', range = '', operation = 'select', records, conflict;
  const where = [], params = [];
  function bind(value) {
    params.push(value);
    return '$' + params.length;
  }
  const chain = {
    select(names = '*') {
      fields = names === '*' ? '*' : names.split(',').map(identifier).join(',');
      return chain;
    },
    eq(key, value) { where.push(identifier(key) + '=' + bind(value)); return chain; },
    gte(key, value) { where.push(identifier(key) + '>=' + bind(value)); return chain; },
    not(key, op, value) {
      assert.equal(op, 'is');
      assert.equal(value, null);
      where.push(identifier(key) + ' IS NOT NULL');
      return chain;
    },
    in(key, values) {
      where.push(values.length ? identifier(key) + ' IN (' + values.map(bind).join(',') + ')' : 'false');
      return chain;
    },
    order(key, { ascending }) {
      ordering = ' ORDER BY ' + identifier(key) + (ascending ? ' ASC' : ' DESC');
      return chain;
    },
    limit(n) { range = ' LIMIT ' + bind(n); return chain; },
    range(start, end) { range = ' LIMIT ' + bind(end - start + 1) + ' OFFSET ' + bind(start); return chain; },
    insert(rows) { operation = 'insert'; records = [rows].flat(); return chain; },
    upsert(rows, options) { conflict = options?.onConflict || 'id'; return chain.insert(rows); },
    update(patch) { operation = 'update'; records = [patch]; return chain; },
    delete() { throw Error('An empty restore target should never be wiped'); },
    then(resolve, reject) { return execute().then(resolve, reject); },
  };

  async function execute() {
    const filter = where.length ? ' WHERE ' + where.join(' AND ') : '';
    let sql;
    if (operation === 'select') {
      sql = 'SELECT ' + fields + ' FROM ' + target + filter + ordering + range;
    } else {
      const cols = Object.keys(records[0]).map(identifier);
      const source = 'jsonb_populate_recordset(NULL::' + target + ',' + bind(JSON.stringify(records)) + '::jsonb)';
      if (operation === 'update') {
        assert(where.length);
        sql = 'UPDATE ' + target + ' SET (' + cols + ') = (SELECT ' + cols + ' FROM ' + source + ')' + filter;
      } else {
        sql = 'INSERT INTO ' + target + '(' + cols + ') SELECT ' + cols + ' FROM ' + source;
        if (conflict) {
          const keys = conflict.split(',').map(identifier);
          const updates = cols.filter(c => !keys.includes(c)).map(c => c + '=excluded.' + c);
          sql += ' ON CONFLICT (' + keys + ') DO ' + (updates.length ? 'UPDATE SET ' + updates : 'NOTHING');
        }
      }
      sql += ' RETURNING *';
    }
    try {
      const { rows } = await db.query('WITH result AS (' + sql + ') SELECT to_jsonb(result) AS row FROM result', params);
      return { data: rows.map(r => r.row), count: rows.length, error: null };
    } catch ({ message, code }) {
      return { error: { message, code }, data: null };
    }
  }
  return chain;
}

export async function rpc(name, args) {
  if (name === 'seller_session_v1') return { data: true }; // Approved test principal.
  assert(['try_acquire_restore_lock', 'release_restore_lock'].includes(name));
  const keys = Object.keys(args).map((key, i) => identifier(key) + ' => $' + (i + 1));
  const { rows } = await db.query('SELECT public.' + identifier(name) + '(' + keys + ') AS result', Object.values(args));
  return { data: rows[0].result };
}
