const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function load(file, imports) {
  const source = fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('exports', 'require', js)(exports, (name) => {
    assert.ok(name in imports, 'Unexpected import: ' + name);
    return imports[name];
  });
  return exports;
}

const sha = value => createHash('sha256').update(value).digest('hex');
const crypto = { randomUUID, SHA256: 'SHA-256', CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_algorithm, text) => sha(text) };
const frame = { x: 20, y: 40, width: 80, height: 100, rotation: 12, zIndex: 0 };
const photo = { type: 'photo', id: 'photo', ...frame, uri: 'file:///phone-a/camera.jpg',
  originalWidth: 160, originalHeight: 180, photoZoom: 2, photoScale: 1.2, cropOffsetX: -18, cropOffsetY: 22 };
const layout = { width: 400, height: 600 };

function makeServer() {
  const assets = new Map();
  const rows = new Map();
  const query = () => {
    let filters = [];
    let pending;
    let range;
    let insert = false;
    const execute = async () => {
      let data = [...rows.values()].filter((row) => filters.every(([key, value]) => row[key] === value));
      if (pending && insert) {
        const key = pending.user_id + '/' + pending.id;
        if (rows.has(key)) return [];
        rows.set(key, structuredClone(pending));
        return [pending];
      }
      if (pending) {
        for (const row of data) rows.set(row.user_id + '/' + row.id, structuredClone(pending));
        data = data.map(() => pending);
      }
      return structuredClone(range ? data.slice(range[0], range[1] + 1) : data);
    };
    return {
      select() { return this; },
      eq(key, value) { filters.push([key, value]); return this; },
      order() { return this; },
      range(first, last) { range = [first, last]; return this; },
      upsert(row) { pending = row; insert = true; return this; },
      update(row) { pending = row; return this; },
      async maybeSingle() { return { data: (await execute())[0] ?? null }; },
      then(resolve) { return execute().then(data => resolve({ data })); },
    };
  };
  return {
    assets, rows, query,
    bucket: {
      exists: async key => ({ data: assets.has(key) }),
      upload: async (key, bytes) => { assets.set(key, Buffer.from(bytes)); return { error: null }; },
      createSignedUrl: async key => {
        if (!assets.has(key)) throw new Error('Asset missing');
        return { data: { signedUrl: key }, error: null };
      },
    },
  };
}

function makeDevice(name, server, user = { id: 'owner', is_anonymous: false }) {
  const files = new Map();
  let saved = null;
  const storage = load('services/localDakkuStorage.ts', {
    '@react-native-async-storage/async-storage': { default: {
      getItem: async () => saved,
      setItem: async (_key, value) => { saved = value; },
    } },
    'expo-crypto': crypto,
    './localDakkuImages': { resolveDesignImageUri: uri => uri },
  });
  class File {
    constructor(...parts) { this.uri = parts.join('/'); }
    get exists() { return files.has(this.uri); }
    async arrayBuffer() {
      const bytes = files.get(this.uri);
      return Uint8Array.from(bytes).buffer;
    }
    move(target) {
      files.set(target.uri, files.get(this.uri));
      files.delete(this.uri);
      this.uri = target.uri;
    }
    delete() { files.delete(this.uri); }
    static async downloadFileAsync(key, file) { files.set(file.uri, server.assets.get(key)); }
  }
  const sync = load('services/cloudDakkuBackup.ts', {
    'expo-crypto': crypto,
    'expo-file-system': { File, Paths: { cache: 'file:///' + name + '/cache' } },
    'react-native': { Platform: { OS: 'ios' } },
    '../lib/supabase': { supabase: {
      auth: { getSession: async () => ({ data: { session: { user } } }) },
      storage: { from: () => server.bucket },
      from: server.query,
    } },
    '../store/shopPackStore': { useShopPackStore: { getState: () => ({ packs: [] }) } },
    './localDakkuStorage': storage,
    './localDakkuImages': {
      designImageContentType: () => 'image/jpeg',
      designImageFile: key => new File('file:///' + name + '/documents', key),
      designImageHash: async bytes => sha(Buffer.from(bytes)),
      readDesignImage: async uri => {
        const bytes = files.get(uri);
        if (!bytes) throw new Error('Photo missing');
        return { bytes, name: sha(bytes) + '.jpg' };
      },
    },
  });
  return { ...storage, ...sync, files };
}

test('photo bytes and editable layers restore to a second device, and concurrent drafts are preserved', async () => {
  const server = makeServer();
  const original = makeDevice('phone-a', server);
  const other = makeDevice('phone-b', server);
  const outsider = makeDevice('outsider', server, { id: 'different' });
  const guest = makeDevice('guest', server, { id: 'guest', is_anonymous: true });
  const bytes = Buffer.from('a synthetic camera file');
  original.files.set(photo.uri, bytes);
  const sticker = { ...frame, type: 'sticker', id: 'sticker', stickerId: 'pack-item',
    imageSource: { uri: 'https://assets.example.test/sticker.webp' } };
  const text = { ...frame, type: 'text', id: 'text', text: '다꾸시루', fontSize: 18, color: '#000' };
  const draft = await original.saveDakkuToLocal({
    id: 'local-design', title: '여행', canvasSize: layout, background: null, objects: [photo, text, sticker],
  });
  assert.equal((await original.backupLocalDakkus()).completed, 1);
  assert.equal(server.assets.size, 1);
  assert.doesNotMatch(JSON.stringify([...server.rows.values()]), /file:\/\//);
  assert.equal((await other.restoreCloudDakkus()).completed, 1);
  assert.equal((await other.restoreCloudDakkus()).skipped, 1);
  const restored = await other.loadDakkuByIdFromLocal(draft.id);
  assert.deepEqual(restored.canvasSize, layout);
  assert.deepEqual(restored.objects.slice(1), [text, sticker]);
  assert.match(restored.objects[0].uri, /^file:\/\/\/phone-b\/documents\//);
  assert.deepEqual(other.files.get(restored.objects[0].uri), bytes);
  assert.deepEqual({ ...restored.objects[0], uri: photo.uri }, photo);
  assert.equal((await outsider.restoreCloudDakkus()).completed, 0);
  await assert.rejects(guest.backupLocalDakkus(), /로그인/);

  const originalSaved = await original.loadDakkuByIdFromLocal(draft.id);
  await original.saveDakkuToLocal({ ...originalSaved, title: '기기 A의 수정' });
  await other.saveDakkuToLocal({ ...restored, title: '기기 B의 수정' });
  await original.backupLocalDakkus();
  await other.restoreCloudDakkus();
  assert.deepEqual((await other.loadSavedDakkusFromLocal()).map(d => d.title).sort(),
    ['기기 A의 수정 (복원본)', '기기 B의 수정']);
  await other.backupLocalDakkus();
  assert.deepEqual([...server.rows.values()].map(r => r.document.title).sort(), ['기기 A의 수정', '기기 B의 수정']);
});

test('a missing photo leaves the last complete backup readable', async () => {
  const server = makeServer();
  const device = makeDevice('phone-a', server);
  const draft = { id: 'local-design', title: '작업', canvasSize: layout, background: null, objects: [] };
  await device.saveDakkuToLocal(draft);
  await device.backupLocalDakkus();
  await device.saveDakkuToLocal({ ...draft, objects: [photo] });
  const result = await device.backupLocalDakkus();
  assert.equal(result.failures.length, 1);
  assert.deepEqual([...server.rows.values()][0].document.objects, []);
  assert.equal((await device.loadDakkuByIdFromLocal(draft.id)).objects.length, 1);
});

test('a smaller canvas fits photos and their crop offsets proportionally', () => {
  const { fitDakkuCanvas } = load('utils/fitDakkuCanvas.ts', {});
  const fitted = fitDakkuCanvas({ canvasSize: layout, objects: [photo] }, { width: 200, height: 500 });
  assert.deepEqual(fitted.canvasSize, { width: 200, height: 300 });
  assert.deepEqual(fitted.objects[0], {
    ...photo, x: 10, y: 20, width: 40, height: 50, photoScale: 0.6, cropOffsetX: -9, cropOffsetY: 11,
  });
});

test('an automatic save cannot replace a populated draft with an empty canvas or stale data', async () => {
  const device = makeDevice('phone', makeServer());
  const sticker = { ...frame, type: 'sticker', id: 'sticker', stickerId: 'pack-item' };
  const before = await device.saveDakkuToLocal({
    id: 'old-dakku', title: '이전 작업', background: null, objects: [sticker], thumbnailUri: 'file:///old-preview.jpg',
  });
  const empty = { id: before.id, title: before.title, background: null, objects: [] };
  await assert.rejects(device.saveDakkuToLocal(empty, { expectedUpdatedAt: before.updatedAt }), /레이어/);
  assert.deepEqual((await device.loadDakkuByIdFromLocal(before.id)).objects, before.objects);

  await device.renameDakkuFromLocal(before.id, '바뀐 이름');
  await assert.rejects(device.saveDakkuToLocal(before, { expectedUpdatedAt: before.updatedAt }), /변경됐어요/);
  const renamed = await device.loadDakkuByIdFromLocal(before.id);
  assert.equal(renamed.title, '바뀐 이름');
  const deletedLayers = await device.saveDakkuToLocal({ ...empty, title: renamed.title }, {
    expectedUpdatedAt: renamed.updatedAt, allowEmptyReplacement: true,
  });
  assert.deepEqual(deletedLayers.objects, []);
  assert.equal(deletedLayers.thumbnailUri, before.thumbnailUri);
});

test('an unreadable local manifest is never overwritten during a later save', async () => {
  const corrupted = '{"unfinished":';
  let wrote = false;
  const storage = load('services/localDakkuStorage.ts', {
    '@react-native-async-storage/async-storage': { default: {
      getItem: async () => corrupted,
      setItem: async () => { wrote = true; },
    } },
    'expo-crypto': crypto,
    './localDakkuImages': { resolveDesignImageUri: uri => uri },
  });
  await assert.rejects(storage.saveDakkuToLocal({ id: 'new', title: '새 작업', background: null, objects: [] }));
  assert.equal(wrote, false);
});
