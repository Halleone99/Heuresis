// Puts the rows of a backup into a database, in one transaction.
import { BackupError } from "./backup.mjs";
const q = (name) => `"${name.replaceAll('"', '""')}"`;
const fail = (message) => { throw new BackupError(message); };

async function describe(client, tables) {
  const { rows } = await client.query(`
    select c.relname as name,
      (select json_agg(json_build_object('name', a.attname, 'generated', a.attgenerated <> '', 'identity', a.attidentity <> '') order by a.attnum)
         from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
      (select json_agg(a.attname order by a.attnum) from pg_index i join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
         where i.indrelid = c.oid and i.indisprimary) as key,
      coalesce((select json_agg(t.tgname) from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal and t.tgenabled = 'O'), '[]') as triggers,
      coalesce((select json_agg(json_build_object('schema', rn.nspname, 'table', r.relname, 'set_null', f.confdeltype = 'n',
           'columns', (select json_agg(a.attname order by k.n) from unnest(f.conkey) with ordinality k(num, n) join pg_attribute a on a.attrelid = f.conrelid and a.attnum = k.num),
           'targets', (select json_agg(a.attname order by k.n) from unnest(f.confkey) with ordinality k(num, n) join pg_attribute a on a.attrelid = f.confrelid and a.attnum = k.num)))
         from pg_constraint f join pg_class r on r.oid = f.confrelid join pg_namespace rn on rn.oid = r.relnamespace
         where f.conrelid = c.oid and f.contype = 'f'), '[]') as links
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname = any($1)`, [tables]);
  return new Map(rows.map((row) => [row.name, row]));
}

/** Parents before children. A table that refers to itself is written in one statement. */
function inOrder(known) {
  const order = [], state = new Map();
  const visit = (name, trail) => {
    if (state.get(name) === "done") return;
    if (state.get(name) === "open") fail(`The tables ${[...trail, name].join(" → ")} refer to each other in a circle.`);
    state.set(name, "open");
    for (const link of known.get(name).links) if (link.schema === "public" && link.table !== name && known.has(link.table)) visit(link.table, [...trail, name]);
    state.set(name, "done"); order.push(name);
  };
  for (const name of known.keys()) visit(name, []);
  return order;
}

/**
 * Adds what is missing and never changes or deletes what is there: a row that already exists
 * with other contents is kept and reported. Triggers are paused so that statistics, history
 * and dates come back exactly as saved instead of being counted a second time; foreign keys,
 * checks and unique rules stay on. Any problem undoes everything.
 */
export async function restoreRows(client, backup, { commit }) {
  const report = [];
  const notes = [];
  await client.query("begin");
  try {
    await client.query("set local lock_timeout = '15s'");
    await client.query("set local statement_timeout = 0");
    const account = await client.query("select 1 from auth.users where id = $1", [backup.userId]);
    if (!account.rowCount) fail(`The account ${backup.userId} does not exist in this database. Create it first (Authentication → Add user), then pass its id with --user.`);
    const names = Object.keys(backup.tables);
    const known = await describe(client, names);
    for (const name of names) if (!known.has(name) && backup.tables[name].length) fail(`This database has no table ${name}. Apply all migrations before restoring.`);
    const order = inOrder(known);
    for (const name of order) {
      if (!known.get(name).key) fail(`${name} has no primary key, so its rows cannot be matched safely.`);
      for (const trigger of known.get(name).triggers) await client.query(`alter table public.${q(name)} disable trigger ${q(trigger)}`);
    }

    for (const [index, name] of order.entries()) {
      const rows = backup.tables[name], { columns, key, links } = known.get(name);
      if (!rows.length) { report.push({ table: name, rows: 0, added: 0, same: 0, kept: 0 }); continue; }
      const saved = new Set(rows.flatMap((row) => Object.keys(row)));
      for (const column of saved) if (!columns.some((item) => item.name === column) && rows.some((row) => row[column] !== null)) fail(`${name}.${column} exists in the backup but not in this database. Apply all migrations before restoring.`);
      const used = columns.filter((item) => saved.has(item.name) && !item.generated).map((item) => item.name);
      const list = used.map(q).join(", "), staging = `restore_${index}`, matches = key.map((column) => `t.${q(column)} = s.${q(column)}`).join(" and ");
      await client.query(`create temp table ${staging} on commit drop as select ${list} from public.${q(name)} with no data`);
      await client.query(`insert into ${staging} select ${list} from json_populate_recordset(null::public.${q(name)}, $1::json)`, [JSON.stringify(rows)]);
      // Links to things Heuresis does not back up (a Personal OS lesson, a capture set) cannot point nowhere.
      for (const link of links) {
        if (known.has(link.table) || (link.schema === "auth" && link.table === "users")) continue;
        const present = link.columns.map((column) => `s.${q(column)} is not null`).join(" and ");
        const found = link.targets.map((column, n) => `r.${q(column)} = s.${q(link.columns[n])}`).join(" and ");
        const where = `${present} and not exists (select 1 from ${q(link.schema)}.${q(link.table)} r where ${found})`;
        const { rows: [{ lost }] } = await client.query(`select count(*)::int as lost from ${staging} s where ${where}`);
        if (!lost) continue;
        if (!link.set_null) fail(`${lost} rows of ${name} need ${link.table}, which this backup does not contain.`);
        await client.query(`update ${staging} s set ${link.columns.map((column) => `${q(column)} = null`).join(", ")} where ${where}`);
        notes.push(`${name}: ${lost} links to ${link.table} were cleared, because that table belongs to another application and is not in the backup.`);
      }
      const { rowCount: added } = await client.query(`insert into public.${q(name)} (${list}) ${columns.some((item) => item.identity) ? "overriding system value" : ""}
        select ${list} from ${staging} on conflict do nothing`);
      const { rows: [state] } = await client.query(`
        select count(*)::int as total, count(t.*)::int as present,
          count(*) filter (where t.* is not null and (select to_jsonb(a) from (select ${used.map((column) => `t.${q(column)}`).join(", ")}) a) is distinct from to_jsonb(s))::int as different
        from ${staging} s left join public.${q(name)} t on ${matches}`);
      if (state.total !== rows.length) fail(`${name}: only ${state.total} of ${rows.length} rows could be read.`);
      if (state.present !== state.total) fail(`${name}: ${state.total - state.present} rows cannot be added, because a different row already uses the same unique name or value. Nothing was changed.`);
      report.push({ table: name, rows: rows.length, added, same: rows.length - added - state.different, kept: state.different });
    }
    for (const name of order) for (const trigger of known.get(name).triggers) await client.query(`alter table public.${q(name)} enable trigger ${q(trigger)}`);
    await client.query(commit ? "commit" : "rollback");
    return { report, notes };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
}
