import assert from 'node:assert/strict';
import { BACKUP, DurableIndex, INDEX, LibraryIndexError, PENDING, parseIndex, type IndexIO } from '../src/lib/native-index.ts';

const project = (id: string) => ({ id, name: id, createdAt: '2026-12-11T12:00:00Z', referenceId: null, color: 0 });
const saved = JSON.stringify({ v: 2, recordings: [], projects: [project('prj-old')] });

function disk(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  let fail = '';
  let orphaned = false;
  const io: IndexIO = {
    read: async (p) => { if (fail === `read:${p}`) throw new Error('permission denied'); return files.get(p) ?? null; },
    write: async (p, text) => { if (fail === `write:${p}`) throw new Error('disk full'); files.set(p, text); },
    rename: async (from, to) => {
      if (fail === `rename:${to}`) throw new Error('rename failed');
      const text = files.get(from); if (text === undefined) throw new Error('missing');
      files.set(to, text); files.delete(from);
    },
    hasAudio: async () => orphaned,
  };
  return { files, io, setFail: (v: string) => fail = v, setOrphans: () => orphaned = true };
}

const fresh = disk();
assert.deepEqual(await new DurableIndex(fresh.io).read(), { v: 2, recordings: [], projects: [] });
assert.equal(fresh.files.size, 0, 'opening a new library does not write anything');

const valid = disk({ [INDEX]: saved });
assert.equal((await new DurableIndex(valid.io).read()).projects[0].id, 'prj-old');
assert.equal(parseIndex(JSON.stringify({ recordings: [], projects: [] })).v, 2, 'legacy index can be read');

const corrupt = disk({ [INDEX]: '{broken', [BACKUP]: saved });
const recovered = new DurableIndex(corrupt.io);
assert.equal((await recovered.read()).projects[0].id, 'prj-old', 'recover valid backup');
assert.equal(corrupt.files.get(INDEX), '{broken', 'recovery is read-only until a successful save');
await recovered.change((d) => d.projects.push(project('prj-new')));
assert.equal(parseIndex(corrupt.files.get(INDEX)!).projects.length, 2);
assert.equal(parseIndex(corrupt.files.get(BACKUP)!).projects.length, 1, 'backup never stores damaged primary');

const interrupted = disk({ [PENDING]: saved });
assert.equal((await new DurableIndex(interrupted.io).read()).projects.length, 1, 'recover verified staged data after interrupted replacement');

for (const data of ['broken', '{"v":2,"recordings":{},"projects":[]}', '{"v":99,"recordings":[],"projects":[]}']) {
  const damaged = disk({ [INDEX]: data });
  const index = new DurableIndex(damaged.io);
  await assert.rejects(() => index.read(), LibraryIndexError);
  await assert.rejects(() => index.change((d) => d.projects.push(project('prj-new'))), LibraryIndexError);
  assert.equal(damaged.files.get(INDEX), data, 'invalid metadata cannot be replaced by an empty library');
}

const noIndex = disk(); noIndex.setOrphans();
await assert.rejects(() => new DurableIndex(noIndex.io).read(), LibraryIndexError, 'audio files without metadata are preserved');

const denied = disk({ [INDEX]: saved }); denied.setFail(`read:${INDEX}`);
await assert.rejects(() => new DurableIndex(denied.io).read(), /permission denied/, 'permission failure is not a fresh install');

for (const operation of [`write:${PENDING}`, `rename:${BACKUP}`, `rename:${INDEX}`]) {
  const failure = disk({ [INDEX]: saved });
  const index = new DurableIndex(failure.io);
  await index.read(); failure.setFail(operation);
  await assert.rejects(() => index.change((d) => d.projects.push(project('prj-new'))));
  assert.equal((await index.read()).projects.length, 1, 'failed persistence does not publish changed in-memory state');
  assert.equal(parseIndex(failure.files.get(INDEX)!).projects.length, 1);
  failure.setFail('');
  await index.change((d) => d.projects.push(project('prj-retry')));
  assert.equal((await index.read()).projects.length, 2, 'retry succeeds without duplicating failed mutation');
}

const concurrent = disk({ [INDEX]: saved });
const index = new DurableIndex(concurrent.io);
await Promise.all([index.change((d) => d.projects.push(project('prj-a'))), index.change((d) => d.projects.push(project('prj-b')))]);
assert.equal((await index.read()).projects.length, 3, 'concurrent edits are serialized');
const detached = await index.read(); detached.projects.length = 0;
assert.equal((await index.read()).projects.length, 3, 'callers cannot mutate persisted state by reference');
console.log('native index: recovery, interrupted writes, corruption, permission failures and serialization passed');
