import AsyncStorage from "@react-native-async-storage/async-storage";
import { SavedDakku } from "../types/savedDakku";
import { randomUUID } from "expo-crypto";
import { getLocalDesignImageSize, resolveDesignImageUri } from "./localDakkuImages";
import { useAuthStore } from "../store/authStore";

type LocalDraft = SavedDakku & { ownerId?: string };

export function selectDakkuOwner({ user }: ReturnType<typeof useAuthStore.getState>) {
  return user && !user.is_anonymous ? user.id : "guest";
}

function currentOwner() {
  return selectDakkuOwner(useAuthStore.getState());
}

function checkOwner(expected: string) {
  if (expected !== currentOwner()) throw new Error("계정이 변경됐어요. 다시 열어 주세요.");
}

function ownerOf(item: Pick<LocalDraft, "ownerId" | "backup">) {
  return item.ownerId ?? item.backup?.accountId;
}

const STORAGE_KEY = "dakku_siru_saved_dakkus";
let pendingWrite: Promise<unknown> = Promise.resolve();

function nextUpdatedAt(previous?: string) {
  const previousTime = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(Date.now(), (previousTime || 0) + 1)).toISOString();
}

function updateManifest<T>(owner: string, change: (items: LocalDraft[]) => T) {
  const task = pendingWrite.then(async () => {
    const items = await readManifest();
    checkOwner(owner);
    const result = change(items);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    return result;
  });
  pendingWrite = task.catch(() => undefined);
  return task;
}

function changeSavedDakkus<T>(change: (items: SavedDakku[]) => T, owner = currentOwner()) {
  return updateManifest(owner, (items) => {
    const scoped = items.filter((item) => ownerOf(item) === owner);
    const others = items.filter((item) => ownerOf(item) !== owner);
    const result = change(scoped);
    items.length = 0;
    for (const item of scoped) items.push({ ...item, ownerId: owner });
    for (const item of others) items.push(item);
    return result;
  });
}

async function readManifest(): Promise<LocalDraft[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);

  if (!raw) return [];

  const items: LocalDraft[] = JSON.parse(raw);
  if (!Array.isArray(items) || items.some((item) => !Array.isArray(item?.objects))) {
    throw new Error("기기에 저장된 작업 목록을 읽지 못했어요.");
  }
  return items;
}

async function getAllSavedDakkus(owner = currentOwner()): Promise<SavedDakku[]> {
  const items = await readManifest();
  checkOwner(owner);
  return items.filter((item) => ownerOf(item) === owner).map((item) => ({
    ...item,
    thumbnailUri: item.thumbnailUri ? resolveDesignImageUri(item.thumbnailUri) : undefined,
    objects: item.objects.map((object) => object.type === "photo"
      ? { ...object, uri: resolveDesignImageUri(object.uri) }
      : object),
  }));
}

export async function saveDakkuToLocal(
  dakku: Omit<SavedDakku, "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
  options?: { expectedUpdatedAt: string | null; allowEmptyReplacement?: boolean; owner?: string },
): Promise<SavedDakku> {
  const owner = options?.owner ?? currentOwner();
  const source = ownerOf(dakku);
  if (source && source !== owner) throw new Error("다른 계정의 작업은 저장할 수 없어요.");
  return changeSavedDakkus((items) => {
    const index = items.findIndex((item) => item.id === dakku.id);
    const existing = items[index];
    if (options && (existing?.updatedAt ?? null) !== options.expectedUpdatedAt) {
      throw new Error("이 작업이 변경됐어요. 작업을 다시 열고 저장해 주세요.");
    }
    if (options && existing?.objects.length && !dakku.objects.length && !options.allowEmptyReplacement) {
      throw new Error("레이어를 전부 지운 작업은 저장 버튼으로 확인한 뒤 저장할 수 있어요.");
    }
    const now = nextUpdatedAt(existing?.updatedAt);
    const next: LocalDraft = {
      ...dakku,
      ownerId: owner,
      thumbnailUri: dakku.thumbnailUri ?? existing?.thumbnailUri,
      backup: existing?.backup ?? dakku.backup,
      createdAt: existing?.createdAt ?? dakku.createdAt ?? now,
      updatedAt: now,
    };
    if (index === -1) items.unshift(next);
    else items[index] = next;
    return next;
  }, owner);
}

export async function loadSavedDakkusFromLocal(owner = currentOwner()): Promise<SavedDakku[]> {
  const savedDakkus = await getAllSavedDakkus(owner);

  return savedDakkus.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

function canImport(item: LocalDraft) {
  return !item.backup && (!item.ownerId || item.ownerId === "guest");
}

export async function listImportableDakkus(owner: string) {
  if (owner === "guest") return [];
  const items = await readManifest();
  checkOwner(owner);
  return items.filter(canImport).map(({ id, updatedAt, ownerId }) => ({
    id, updatedAt, isGuest: ownerId === "guest",
  }));
}

export async function claimLocalDakku(owner: string, id: string, updatedAt: string) {
  if (owner === "guest") throw new Error("로그인 후 가져올 수 있어요.");
  return updateManifest(owner, (items) => {
    const draft = items.find((item) => canImport(item) && item.id === id && item.updatedAt === updatedAt);
    if (!draft) throw new Error("이미 가져온 작업이거나 작업이 변경됐어요.");
    if (items.some((item) => ownerOf(item) === owner && item.id === id)) {
      draft.id = `local-${randomUUID()}`;
    }
    draft.ownerId = owner;
  });
}

export async function getLocalDakkuUsage() {
  const drafts = await getAllSavedDakkus();
  const imageUris = new Set<string>();
  for (const draft of drafts) {
    if (draft.thumbnailUri) imageUris.add(draft.thumbnailUri);
    for (const object of draft.objects) {
      if (object.type === "photo") imageUris.add(object.uri);
    }
  }

  let mediaBytes = 0;
  for (const uri of imageUris) mediaBytes += getLocalDesignImageSize(uri);
  return { count: drafts.length, mediaBytes };
}

export async function loadDakkuByIdFromLocal(
  id: string,
  owner = currentOwner(),
): Promise<SavedDakku | null> {
  const savedDakkus = await getAllSavedDakkus(owner);
  return savedDakkus.find((item) => item.id === id) ?? null;
}

export async function deleteDakkuFromLocal(id: string, owner = currentOwner()) {
  await changeSavedDakkus((items) => {
    const index = items.findIndex((item) => item.id === id);
    if (index !== -1) items.splice(index, 1);
  }, owner);
}

export async function clearAllLocalDakkus() {
  await changeSavedDakkus((items) => { items.length = 0; });
}

export async function renameDakkuFromLocal(id: string, title: string, owner = currentOwner()) {
  await changeSavedDakkus((items) => {
    const item = items.find((draft) => draft.id === id);
    if (item) {
      item.title = title;
      item.updatedAt = nextUpdatedAt(item.updatedAt);
    }
  }, owner);
}

export async function recordDakkuBackup(draft: SavedDakku, backup: NonNullable<SavedDakku["backup"]>) {
  await changeSavedDakkus((items) => {
    const current = items.find((item) => item.id === draft.id);
    if (current && current.createdAt === draft.createdAt && current.backup?.revision === draft.backup?.revision) {
      current.backup = backup;
    }
  }, backup.accountId);
}

export async function mergeRestoredDakku(draft: SavedDakku, backup: NonNullable<SavedDakku["backup"]>) {
  return changeSavedDakkus((items) => {
    const matches = (item: SavedDakku) =>
      item.backup?.accountId === backup.accountId && item.backup.id === backup.id;
    if (items.some((item) => matches(item) && item.backup?.revision === backup.revision)) return false;

    const cleanIndex = items.findIndex((item) => matches(item) && item.updatedAt === item.backup?.localUpdatedAt);
    if (cleanIndex !== -1) {
      const existing = items[cleanIndex];
      items[cleanIndex] = { ...draft, id: existing.id, backup };
      return true;
    }

    const hasConflict = items.some((item) => item.id === draft.id || matches(item));
    items.unshift({
      ...draft,
      id: hasConflict ? `local-${randomUUID()}` : draft.id,
      title: hasConflict ? `${draft.title} (복원본)` : draft.title,
      backup,
    });
    return true;
  }, backup.accountId);
}
