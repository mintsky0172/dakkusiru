const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(relativePath, imports = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../../src', relativePath), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), js)(exports, name => {
    if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
    return imports[name];
  }, ...Object.values(globals));
  return exports;
}

test('popular sorting breaks ties by creation time, title, ID without mutation', () => {
  const { sortShopPacks } = load('utils/sortShopPacks.ts');
  const packs = [
    { id: 'a', title: '가', acquisitionCount: 1, createdAt: '2026-10-01' },
    { id: 'b', title: '나', acquisitionCount: 2, createdAt: '2026-09-01' },
    { id: 'c', title: '다', acquisitionCount: 2, createdAt: '2026-10-01' },
    { id: 'd', title: '라', createdAt: 'invalid' },
  ];
  assert.deepEqual(sortShopPacks(packs, 'popular').map(p => p.id), ['c', 'b', 'a', 'd']);
  assert.deepEqual(sortShopPacks(packs, 'name').map(p => p.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(sortShopPacks(packs, 'latest').map(p => p.id), ['a', 'c', 'b', 'd']);
  assert.equal(packs[0].id, 'a');
  assert.deepEqual(sortShopPacks([{ id: 'z', title: '가' }, { id: 'a', title: '가' }], 'popular').map(p => p.id), ['a', 'z']);
});

test('catalog survives missing or unreachable popularity RPC without inventing counts', async () => {
  let failure = 'missing';
  const rows = [{ id: 'free', title: '테스트', kind: 'sticker', category: 'deco', status: 'free', is_active: true }];
  const query = {
    select() { return this; },
    eq() { return this; },
    order() { return this; },
    then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); },
  };
  const api = load('services/supabase/queries/packs.ts', {
    '../../../lib/supabase': { supabase: {
      from: () => query,
      rpc: async () => {
        if (failure === 'network') throw new Error('Network request failed');
        if (failure === 'missing') return { data: null, error: { code: 'PGRST202' } };
        return { data: failure === 'empty' ? [] : [{ pack_id: 'free', acquisition_count: 5 }], error: null };
      },
    } },
    '../../../utils/getAssetPublicUrl': { getAssetPublicUrl: p => p },
  });
  for (const mode of ['missing', 'network']) {
    failure = mode;
    const packs = await api.fetchShopPacksFromSupabase();
    assert.equal(packs.length, 1);
    assert.equal(packs[0].acquisitionCount, undefined);
  }
  failure = 'empty';
  assert.equal((await api.fetchShopPacksFromSupabase())[0].acquisitionCount, 0);
  failure = null;
  assert.equal((await api.fetchShopPacksFromSupabase())[0].acquisitionCount, 5);
  for (const aiUsed of [undefined, null, false, true]) {
    rows[0].ai_used = aiUsed;
    assert.equal((await api.fetchShopPacksFromSupabase())[0].aiUsed, aiUsed ?? null);
  }
});

test('billing readiness works with the React Native AbortSignal polyfill and cleans up timers', async () => {
  const nativeAbort = require('abort-controller');
  assert.equal(nativeAbort.AbortSignal.timeout, undefined);
  let fail = false;
  let calls = 0;
  let cleared = 0;
  const api = load('services/iap/billing.ts', {
    '../packAcquisitionService': { ensureShopSession: async () => ({ access_token: 'test-token', user: { id: 'guest' } }) },
  }, {
    AbortController: nativeAbort.AbortController,
    AbortSignal: nativeAbort.AbortSignal,
    setTimeout: (_callback, duration) => { assert.equal(duration, 30000); return 123; },
    clearTimeout: id => { assert.equal(id, 123); cleared++; },
    fetch: async (_url, options) => {
      calls++;
      assert.ok(options.signal instanceof nativeAbort.AbortSignal);
      if (fail) throw new Error('Network request failed');
      return { ok: true, json: async () => ({ enabled: true, amount: 1000, balance: 1000, alreadyCredited: false }) };
    },
  });
  assert.equal(await api.isAppleBillingReady(), true);
  assert.equal((await api.verifyAppleCoinPurchase('100', 'dakkusiru.coin_1000')).balance, 1000);
  fail = true;
  assert.equal(await api.isAppleBillingReady(), false);
  assert.equal(calls, 3);
  assert.equal(cleared, 3);
});

test('guest session coalescing, retryable transfer, legacy exclusion and offline failures', async () => {
  let session = null;
  let guestCalls = 0;
  let claimFailure = false;
  let acquireFailure = false;
  const calls = [];
  const memory = new Map();
  const storage = {
    getItem: async key => memory.get(key) ?? null,
    setItem: async (key, value) => memory.set(key, value),
    removeItem: async key => memory.delete(key),
  };
  const supabase = { auth: {
    getSession: async () => ({ data: { session }, error: null }),
    signInAnonymously: async () => {
      guestCalls++;
      await new Promise(resolve => setImmediate(resolve));
      session = { user: { id: 'guest', is_anonymous: true } };
      return { error: null };
    },
  }, rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'prepare_guest_pack_transfer') return { data: 'one-time-token', error: null };
    if (name === 'claim_guest_packs') return { error: claimFailure ? new Error('offline') : null };
    return { error: acquireFailure ? new Error('offline') : null };
  } };
  const api = load('services/packAcquisitionService.ts', {
    '@react-native-async-storage/async-storage': { default: storage },
    '../lib/supabase': { supabase },
    './localOwnedPackStorage': { loadOwnedPackIdsFromLocal: async () => ['legacy'] },
  });
  await Promise.all([api.ensureShopSession(), api.ensureShopSession()]);
  assert.equal(guestCalls, 1);
  await api.acquirePack('legacy');
  assert.equal(calls.length, 0, 'legacy entitlements never create counts');
  await api.prepareGuestTransfer(' USER@EXAMPLE.COM ');
  session = { user: { id: 'account', email: 'user@example.com', is_anonymous: false } };
  claimFailure = true;
  await assert.rejects(api.claimPendingGuestPacks());
  assert.ok(memory.has('dakku_pending_guest_transfer'), 'failed merge keeps recovery token');
  claimFailure = false;
  await api.claimPendingGuestPacks();
  assert.equal(memory.has('dakku_pending_guest_transfer'), false);
  acquireFailure = true;
  await assert.rejects(api.acquirePack('new'));
  assert.equal(memory.has('dakku_account_packs_account'), false, 'failed acquisition grants nothing locally');
  memory.set('dakku_account_packs_account', 'corrupt');
  assert.deepEqual(await api.readCachedAccountPackIds('account'), []);
  await api.cacheAccountPackIds('account', ['new']);
  assert.deepEqual(await api.readCachedAccountPackIds('other-account'), []);
});

test('Apple login binds the nonce and guest transfer to the selected Apple account', async () => {
  const calls = [];
  let canceled = false;
  const api = load('services/authService.ts', {
    'expo-apple-authentication': {
      AppleAuthenticationScope: { EMAIL: 1 },
      signInAsync: async request => {
        calls.push(['apple', request.nonce]);
        if (canceled) throw Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' });
        return { user: 'apple-subject', identityToken: 'apple-token', email: null };
      },
    },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      randomUUID: () => 'raw-nonce',
      digestStringAsync: async (algorithm, nonce) => {
        assert.equal(algorithm, 'SHA-256');
        assert.equal(nonce, 'raw-nonce');
        return 'hashed-nonce';
      },
    },
    '../lib/supabase': { supabase: { auth: {
      signInWithIdToken: async credentials => {
        calls.push(['supabase', credentials]);
        return { data: { user: { id: 'account' } }, error: null };
      },
    } } },
    './packAcquisitionService': { prepareGuestTransfer: async target => calls.push(['transfer', target]) },
  });
  assert.equal((await api.signInWithApple()).user.id, 'account');
  assert.deepEqual(calls, [
    ['apple', 'hashed-nonce'],
    ['transfer', { appleSubject: 'apple-subject' }],
    ['supabase', { provider: 'apple', token: 'apple-token', nonce: 'raw-nonce' }],
  ]);
  canceled = true;
  calls.length = 0;
  assert.equal(await api.signInWithApple(), null);
  assert.deepEqual(calls, [['apple', 'hashed-nonce']]);
});

test('Apple guest transfer requires a matching Apple identity even with a private email', async () => {
  let pending = null;
  let user = { is_anonymous: true };
  const calls = [];
  const api = load('services/packAcquisitionService.ts', {
    '@react-native-async-storage/async-storage': { default: {
      getItem: async () => pending,
      setItem: async (_key, value) => { pending = value; },
      removeItem: async () => { pending = null; },
    } },
    '../lib/supabase': { supabase: {
      auth: { getSession: async () => ({ data: { session: { user } } }) },
      rpc: async (name, params) => {
        calls.push([name, params]);
        return { data: 'token', error: null };
      },
    } },
    './localOwnedPackStorage': {},
  });
  await api.prepareGuestTransfer({ appleSubject: 'apple-subject' });
  user = { email: 'relay@example.test', identities: [{ provider: 'google', id: 'apple-subject' }] };
  await api.claimPendingGuestPacks();
  user.identities = [{ provider: 'apple', id: 'different-subject' }];
  await api.claimPendingGuestPacks();
  assert.equal(calls.length, 1);
  user.identities = [{ provider: 'apple', id: 'apple-subject' }];
  await api.claimPendingGuestPacks();
  await api.claimPendingGuestPacks();
  assert.deepEqual(calls, [
    ['prepare_guest_pack_transfer', undefined],
    ['claim_guest_packs', { p_token: 'token' }],
  ]);
});

test('email signup verifies the code without losing the guest transfer', async () => {
  const calls = [];
  const session = { user: { id: 'member' } };
  const api = load('services/authService.ts', {
    'expo-apple-authentication': {},
    'expo-crypto': {},
    '../lib/supabase': { supabase: { auth: {
      signUp: async options => {
        calls.push(['signup', options]);
        return { data: { session: null }, error: null };
      },
      verifyOtp: async options => {
        calls.push(['verify', options]);
        return { data: { session }, error: null };
      },
      resend: async options => {
        calls.push(['resend', options]);
        return { error: null };
      },
    } } },
    './packAcquisitionService': { prepareGuestTransfer: async target => calls.push(['transfer', target]) },
  });
  const email = 'member@example.test';
  assert.equal((await api.signUpWithEmail(email, 'password-for-test')).session, null);
  await api.resendSignupEmail(email);
  assert.equal(await api.verifySignupEmail(email, '001234'), session);
  assert.deepEqual(calls, [
    ['transfer', email],
    ['signup', { email, password: 'password-for-test' }],
    ['resend', { email, type: 'signup' }],
    ['transfer', email],
    ['verify', { email, token: '001234', type: 'email' }],
  ]);
});

test('signup waiting for verification keeps the guest session until a verified session arrives', async () => {
  let state;
  const guest = { user: { id: 'guest', is_anonymous: true } };
  const verified = { user: { id: 'member' } };
  let packRefreshes = 0;
  const { useAuthStore } = load('store/authStore.ts', {
    zustand: { create: factory => {
      state = factory(update => Object.assign(state, update), () => state);
      return state;
    } },
    '../lib/supabase': { supabase: {} },
    '../services/packAcquisitionService': { claimPendingGuestPacks: async () => { packRefreshes++; } },
    './purchaseStore': { usePurchaseStore: { getState: () => ({ loadOwnedPackIds: async () => {} }) } },
    './coinStore': { useCoinStore: { getState: () => ({ loadCoins: async () => {} }) } },
    '../services/authService': {
      signUpWithEmail: async () => ({ session: null }),
      verifySignupEmail: async () => verified,
      fetchMyProfile: async () => ({ id: 'member' }),
    },
  });
  Object.assign(state, { session: guest, user: guest.user });
  assert.deepEqual(await useAuthStore.signup('member@example.test', 'password-for-test'), { needsEmailConfirmation: true });
  assert.equal(state.session, guest);
  assert.equal(packRefreshes, 0);
  await useAuthStore.confirmSignup('member@example.test', '001234');
  assert.equal(state.session, verified);
  assert.equal(packRefreshes, 1);
  assert.equal(state.isLoading, false);
});
