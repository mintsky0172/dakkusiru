const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Exercise panel state/effects without requiring a native renderer.
function panelHarness(kind) {
  let slots = [], cursor = 0, effects = [], dirty = false;
  const store = { packs: [], ownedPackIds: [], isLoaded: true, loadPacks() {}, loadOwnedPackIds() {} };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useMemo: fn => fn(),
    useEffect: fn => effects.push(fn),
    useRef: initial => {
      const index = cursor++;
      return slots[index] ??= { current: initial };
    },
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => {
        const next = typeof value === 'function' ? value(slots[index]) : value;
        if (next !== slots[index]) { slots[index] = next; dirty = true; }
      }];
    },
  };
  const imports = {
    react: { ...react, default: react },
    'react-native': { View: 'View', StyleSheet: { create: x => x } },
    '@shopify/flash-list': { FlashList: 'FlashList' },
    '../../store/purchaseStore': { usePurchaseStore: selector => selector(store) },
    '../../store/shopPackStore': { useShopPackStore: selector => selector(store) },
    '../../utils/shop': { resolvePacks: (packs, ids) => packs.map(p => ({ ...p, ownStatus: ids.includes(p.id) ? 'owned' : 'not_owned' })) },
    '../../utils/prefetchImageSources': { prefetchImageSources() {} },
    '../../constants/spacing': { spacing: {} },
    '../../constants/packCategories': { stickerCategoryOptions: [], backgroundCategoryOptions: [], packCategoryLabelMap: {} },
    '../common/AppText': { AppText: 'AppText' },
  };
  const file = kind === 'sticker' ? 'StickerPanelSheet.tsx' : 'BackgroundPanelSheet.tsx';
  const source = fs.readFileSync(path.join(__dirname, '../../src/components/editor', file), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
  const exports = {};
  new Function('exports', 'require', js)(exports, name => {
    if (name in imports) return imports[name];
    if (name.startsWith('../common/') || name.startsWith('./') || name.endsWith('.png')) return { default: name };
    throw new Error(`Unexpected import: ${name}`);
  });
  const props = { visible: true, initialPackId: 'target', onClose() {}, onSelectSticker() {}, onSelectBackground() {} };
  return {
    store, props,
    render() {
      let tree;
      for (let iteration = 0; iteration < 10; iteration++) {
        cursor = 0; effects = []; dirty = false;
        tree = exports.default(props);
        effects.forEach(fn => fn());
        if (!dirty) return tree;
      }
      throw new Error('Panel did not settle');
    },
  };
}

function find(tree, type) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.type === type) return tree;
  for (const child of (tree.props?.children ?? []).flat(Infinity)) {
    const match = find(child, type);
    if (match) return match;
  }
  return null;
}

for (const kind of ['sticker', 'background']) {
  test(`${kind} panel focuses owned target after loading, without refocusing after back/close`, () => {
    const harness = panelHarness(kind);
    const preview = [{ id: 'item', name: 'Item' }];
    const pack = { id: 'target', kind, title: 'Target pack', category: 'deco', previewStickers: preview, previewBackgrounds: preview };
    assert.deepEqual(find(harness.render(), 'FlashList').props.data, []);
    harness.store.packs = [pack];
    assert.deepEqual(find(harness.render(), 'FlashList').props.data, [], 'unowned packs must not open');
    harness.store.ownedPackIds = ['target'];
    let tree = harness.render();
    assert.deepEqual(find(tree, 'FlashList').props.data, preview);
    find(tree, '../common/BottomSheetHeader').props.leftSlot.props.onPress();
    tree = harness.render();
    assert.equal(find(tree, 'FlashList').props.data[0].id, 'target', 'back stays on pack list');
    harness.store.packs = [{ ...pack }];
    assert.equal(find(harness.render(), 'FlashList').props.data[0].id, 'target', 'catalog refresh does not steal focus');
    tree.props.onClose();
    harness.props.visible = false;
    harness.render();
    harness.props.visible = true;
    assert.equal(find(harness.render(), 'FlashList').props.data[0].id, 'target', 'manual reopening starts at pack list');
  });

  test(`${kind} panel ignores targets of the other kind and absent initial target`, () => {
    const harness = panelHarness(kind);
    harness.store.packs = [{ id: 'target', kind: kind === 'sticker' ? 'background' : 'sticker' }];
    harness.store.ownedPackIds = ['target'];
    assert.deepEqual(find(harness.render(), 'FlashList').props.data, []);
    harness.props.initialPackId = undefined;
    harness.store.packs = [{ id: 'target', kind, category: 'deco', previewStickers: [], previewBackgrounds: [] }];
    assert.equal(find(harness.render(), 'FlashList').props.data[0].id, 'target');
  });

  test(`${kind} closing before data arrives cancels initial focus`, () => {
    const harness = panelHarness(kind);
    harness.render().props.onClose();
    harness.props.visible = false;
    harness.render();
    harness.store.packs = [{ id: 'target', kind, category: 'deco', previewStickers: [], previewBackgrounds: [] }];
    harness.store.ownedPackIds = ['target'];
    harness.props.visible = true;
    assert.equal(find(harness.render(), 'FlashList').props.data[0].id, 'target');
  });
}
