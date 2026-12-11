import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { PGlite } = await import(process.env.PGLITE_MODULE ?? '@electric-sql/pglite');

test('design backups and their private files are isolated from guests and other accounts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema storage;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('test.uid', true), '')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as
        $$select jsonb_build_object('is_anonymous', current_setting('test.guest', true)::boolean)$$;
      create table storage.buckets (id text primary key, name text, public boolean,
        file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text, name text);
      create function storage.foldername(text) returns text[] language sql immutable as
        $$select string_to_array($1,'/')$$;
      grant usage on schema auth, storage to authenticated, anon;
      grant select, insert, update, delete on storage.objects to authenticated, anon;
      alter table storage.objects enable row level security;
      create policy old_broad_policy on storage.objects for all to authenticated using (true) with check (true);
    `);
    const migration = await readFile(new URL('../migrations/202612110001_design_backups.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const owner = '00000000-0000-4000-8000-000000000001';
    const other = '00000000-0000-4000-8000-000000000002';
    await db.query('insert into auth.users values ($1), ($2)', [owner, other]);
    assert.equal((await db.query('select public from storage.buckets')).rows[0].public, false);
    async function useAccount(id, guest) {
      await db.exec('reset role');
      await db.query("select set_config('test.uid',$1,false), set_config('test.guest',$2,false)", [id, String(guest)]);
      await db.exec('set role authenticated');
    }
    const insert = "insert into public.design_backups values ($1,'local-work',repeat('a',64),'{}'::jsonb)";
    const asset = "insert into storage.objects values ('dakkusiru-design-backups', $1)";
    await useAccount(owner, false);
    await db.query(insert, [owner]);
    await db.query(asset, [owner + '/photo.jpg']);
    assert.equal((await db.query('select id from public.design_backups')).rows.length, 1);
    assert.equal((await db.query('select name from storage.objects')).rows.length, 1);

    await useAccount(other, false);
    assert.equal((await db.query('select id from public.design_backups')).rows.length, 0);
    assert.equal((await db.query('select name from storage.objects')).rows.length, 0);
    await assert.rejects(db.query(asset, [owner + '/another.jpg']), /row-level security/);
    await assert.rejects(db.query(insert, [owner]), /row-level security/);
    assert.equal((await db.query("update public.design_backups set revision = repeat('b',64)")).affectedRows, 0);

    await useAccount(other, true);
    await assert.rejects(db.query(insert, [other]), /row-level security/);
    await assert.rejects(db.query(asset, [other + '/photo.jpg']), /row-level security/);
    await db.query("insert into storage.objects values ('existing-bucket','existing-file')");
    assert.deepEqual((await db.query('select name from storage.objects')).rows, [{ name: 'existing-file' }]);
  } finally {
    await db.close();
  }
});
