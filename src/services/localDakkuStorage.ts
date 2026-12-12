import AsyncStorage from "@react-native-async-storage/async-storage";
import { SavedDakku } from "../types/savedDakku";
import { randomUUID } from "expo-crypto";
import { getLocalDesignImageSize, resolveDesignImageUri } from "./localDakkuImages";

const STORAGE_KEY = "dakku_siru_saved_dakkus";
let pendingWrite: Promise<unknown> = Promise.resolve();

function nextUpdatedAt(previous?: string) {
  const previousTime = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(Date.now(), (previousTime || 0) + 1)).toISOString();
}

function changeSavedDakkus<T>(change: (items: SavedDakku[]) => T) {
  const task = pendingWrite.then(async () => {
    const items = await getAllSavedDakkus();
    const result = change(items);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    return result;
  });
  pendingWrite = task.catch(() => undefined);
  return task;
}

async function getAllSavedDakkus(): Promise<SavedDakku[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);

  if (!raw) return [];

  const items: SavedDakku[] = JSON.parse(raw);
  if (!Array.isArray(items) || items.some((item) => !Array.isArray(item?.objects))) {
    throw new Error("기기에 저장된 작업 목록을 읽지 못했어요.");
  }
  return items.map((item) => ({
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
  options?: { expectedUpdatedAt: string | null; allowEmptyReplacement?: boolean },
): Promise<SavedDakku> {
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
    const next: SavedDakku = {
      ...dakku,
      thumbnailUri: dakku.thumbnailUri ?? existing?.thumbnailUri,
      backup: existing?.backup ?? dakku.backup,
      createdAt: existing?.createdAt ?? dakku.createdAt ?? now,
      updatedAt: now,
    };
    if (index === -1) items.unshift(next);
    else items[index] = next;
    return next;
  });
}

export async function loadSavedDakkusFromLocal(): Promise<SavedDakku[]> {
  const savedDakkus = await getAllSavedDakkus();

  return savedDakkus.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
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
): Promise<SavedDakku | null> {
  const savedDakkus = await getAllSavedDakkus();
  return savedDakkus.find((item) => item.id === id) ?? null;
}

export async function deleteDakkuFromLocal(id: string) {
  await changeSavedDakkus((items) => {
    const index = items.findIndex((item) => item.id === id);
    if (index !== -1) items.splice(index, 1);
  });
}

export async function clearAllLocalDakkus() {
  await changeSavedDakkus((items) => { items.length = 0; });
}

export async function renameDakkuFromLocal(id: string, title: string) {
  await changeSavedDakkus((items) => {
    const item = items.find((draft) => draft.id === id);
    if (item) {
      item.title = title;
      item.updatedAt = nextUpdatedAt(item.updatedAt);
    }
  });
}

export async function recordDakkuBackup(draft: SavedDakku, backup: NonNullable<SavedDakku["backup"]>) {
  await changeSavedDakkus((items) => {
    const current = items.find((item) => item.id === draft.id);
    if (current && current.createdAt === draft.createdAt && current.backup?.revision === draft.backup?.revision) {
      current.backup = backup;
    }
  });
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
  });
}
