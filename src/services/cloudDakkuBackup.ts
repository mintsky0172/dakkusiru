import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { supabase } from "../lib/supabase";
import { useShopPackStore } from "../store/shopPackStore";
import { CanvasBackground, CanvasObject, CanvasPhoto, CanvasSticker } from "../types/editor";
import { DakkuCanvasSize, SavedDakku } from "../types/savedDakku";
import { designImageContentType, designImageFile, designImageHash, readDesignImage } from "./localDakkuImages";
import { loadSavedDakkusFromLocal, mergeRestoredDakku, recordDakkuBackup } from "./localDakkuStorage";

const table = "design_backups";
const bucket = supabase.storage.from("dakkusiru-design-backups");
const rowFields = "id, revision, document";

type BackupObject = Exclude<CanvasObject, CanvasPhoto> | (Omit<CanvasPhoto, "uri"> & { image: string });
interface BackupDocument {
  version: 1;
  title: string;
  background: CanvasBackground | null;
  objects: BackupObject[];
  canvasSize?: DakkuCanvasSize;
  thumbnail?: string;
  createdAt: string;
  updatedAt: string;
}
interface BackupRow {
  id: string;
  revision: string;
  document: BackupDocument;
}
interface BackupResult {
  completed: number;
  skipped: number;
  failures: { title: string; reason?: string }[];
}

async function requireAccount(expected?: string) {
  if (Platform.OS === "web") throw new Error("클라우드 백업과 복원은 모바일 앱에서 사용할 수 있어요.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  if (!user || user.is_anonymous || (expected && user.id !== expected)) {
    throw new Error("같은 계정으로 로그인한 상태에서 다시 시도해 주세요.");
  }
  return user.id;
}

function publicImage(source: unknown) {
  if (!source || typeof source !== "object" || !("uri" in source) || typeof source.uri !== "string") return;
  const uri = source.uri;
  if (uri.startsWith("https://")) return { uri };
}

function stickerForBackup(object: CanvasSticker): CanvasSticker {
  let imageSource = publicImage(object.imageSource);
  if (!imageSource) {
    const sticker = useShopPackStore.getState().packs
      .flatMap((pack) => pack.kind === "sticker" ? pack.previewStickers : [])
      .find((item) => item.id === object.stickerId);
    imageSource = publicImage(sticker?.originalImageSource ?? sticker?.imageSource);
  }
  if (!imageSource) throw new Error("스티커 이미지를 찾을 수 없어요.");
  return { ...object, imageSource };
}

function backgroundForBackup(background: CanvasBackground | null): CanvasBackground | null {
  if (!background) return null;
  let imageSource = publicImage(background.imageSource);
  if (background.imageSource && !imageSource) {
    const item = useShopPackStore.getState().packs
      .flatMap((pack) => pack.kind === "background" ? pack.previewBackgrounds ?? [] : [])
      .find((item) => item.id === background.id);
    imageSource = publicImage(item?.originalImageSource ?? item?.imageSource);
    if (!imageSource) throw new Error("배경 이미지를 찾을 수 없어요.");
  }
  return { id: background.id, backgroundColor: background.backgroundColor, imageSource };
}

async function uploadImage(accountId: string, uri: string) {
  const { bytes, name } = await readDesignImage(uri);
  const path = `${accountId}/${name}`;
  const existing = await bucket.exists(path);
  if (existing.data) return name;
  const { error } = await bucket.upload(path, bytes, {
    contentType: designImageContentType(name),
    cacheControl: "0",
    upsert: false,
  });
  if (error) {
    // A lost response or a second upload of the same bytes can leave a valid object.
    const { data: exists } = await bucket.exists(path);
    if (!exists) throw error;
  }
  return name;
}

async function downloadImage(accountId: string, name: string) {
  const file = designImageFile(name);
  if (file.exists) return file.uri;
  const { data, error } = await bucket.createSignedUrl(`${accountId}/${name}`, 120);
  if (error) throw error;
  const temporary = new File(Paths.cache, `dakku-download-${randomUUID()}`);
  try {
    await File.downloadFileAsync(data.signedUrl, temporary);
    const hash = await designImageHash(await temporary.arrayBuffer());
    if (!name.startsWith(`${hash}.`)) throw new Error("다운로드한 사진을 확인하지 못했어요.");
    if (!file.exists) temporary.move(file);
    return file.uri;
  } finally {
    // Expo File mutates its URI on move, so only remove an uncommitted download.
    if (temporary.uri !== file.uri && temporary.exists) temporary.delete();
  }
}

async function prepareBackup(accountId: string, draft: SavedDakku): Promise<BackupDocument> {
  const objects: BackupObject[] = [];
  for (const object of draft.objects) {
    if (object.type === "photo") {
      const { uri, ...photo } = object;
      objects.push({ ...photo, image: await uploadImage(accountId, uri) });
    } else {
      objects.push(object.type === "sticker" ? stickerForBackup(object) : object);
    }
  }
  let thumbnail: string | undefined;
  if (draft.thumbnailUri) {
    thumbnail = await uploadImage(accountId, draft.thumbnailUri).catch(() => undefined);
  }
  return { version: 1, title: draft.title, background: backgroundForBackup(draft.background),
    objects, canvasSize: draft.canvasSize, thumbnail, createdAt: draft.createdAt, updatedAt: draft.updatedAt };
}

async function readBackup(accountId: string, id: string) {
  const { data, error } = await supabase.from(table).select("revision").eq("user_id", accountId).eq("id", id).maybeSingle();
  if (error) throw error;
  return data?.revision as string | undefined;
}

async function writeBackup(accountId: string, row: BackupRow, expectedRevision?: string) {
  const data = { ...row, user_id: accountId };
  const query = supabase.from(table);
  const { data: saved, error } = await (expectedRevision
    ? query.update(data).eq("user_id", accountId).eq("id", row.id).eq("revision", expectedRevision)
    : query.upsert(data, { onConflict: "user_id,id", ignoreDuplicates: true }))
    .select("revision").maybeSingle();
  if (error) throw error;
  return saved?.revision === row.revision || (await readBackup(accountId, row.id)) === row.revision;
}

export async function backupLocalDakkus(): Promise<BackupResult> {
  const accountId = await requireAccount();
  const result: BackupResult = { completed: 0, skipped: 0, failures: [] };
  for (const draft of await loadSavedDakkusFromLocal(accountId)) {
    await requireAccount(accountId);
    const previous = draft.backup;
    // Never attach work already backed up to a different account to this account.
    if (previous && previous.accountId !== accountId) {
      result.skipped++;
      continue;
    }
    try {
      const id = previous?.id ?? draft.id;
      const remoteRevision = await readBackup(accountId, id);
      if (previous?.localUpdatedAt === draft.updatedAt && remoteRevision) {
        result.skipped++;
        continue;
      }

      const document = await prepareBackup(accountId, draft);
      const { title, background, objects, canvasSize } = document;
      const revision = await digestStringAsync(CryptoDigestAlgorithm.SHA256,
        JSON.stringify({ title, background, objects, canvasSize }));
      const row = { id, revision, document };
      await requireAccount(accountId);
      if (remoteRevision !== revision) {
        const canReplace = remoteRevision === undefined || remoteRevision === previous?.revision;
        const saved = canReplace && await writeBackup(accountId, row, remoteRevision);
        if (!saved) {
          // A concurrent edit gets its own cloud copy instead of replacing existing work.
          row.id = `copy-${await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${id}:${revision}`)}`;
          if (!await writeBackup(accountId, row)) throw new Error("백업 사본을 저장하지 못했어요.");
        }
      }
      await requireAccount(accountId);
      await recordDakkuBackup(draft, { accountId, id: row.id, revision, localUpdatedAt: draft.updatedAt });
      if (remoteRevision === revision) result.skipped++;
      else result.completed++;
    } catch (error) {
      result.failures.push({ title: draft.title, reason: error instanceof Error ? error.message : undefined });
    }
  }
  return result;
}

export async function restoreCloudDakkus(): Promise<BackupResult> {
  const accountId = await requireAccount();
  const result: BackupResult = { completed: 0, skipped: 0, failures: [] };
  const local = await loadSavedDakkusFromLocal(accountId);
  const pageSize = 100;
  let offset = 0;
  while (true) {
    await requireAccount(accountId);
    const { data, error } = await supabase.from(table).select(rowFields).eq("user_id", accountId)
      .order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    const rows = data as BackupRow[];

    for (const row of rows) {
      await requireAccount(accountId);
      const saved = row.document;
      if (local.some((draft) => draft.backup?.accountId === accountId &&
        draft.backup.id === row.id && draft.backup.revision === row.revision)) {
        result.skipped++;
        continue;
      }
      try {
        if (saved.version !== 1) throw new Error("이 백업을 열려면 앱을 업데이트해 주세요.");
        const objects: CanvasObject[] = [];
        for (const object of saved.objects) {
          if (object.type === "photo") {
            const { image, ...photo } = object;
            objects.push({ ...photo, uri: await downloadImage(accountId, image) });
          } else {
            objects.push(object.type === "sticker" ? stickerForBackup(object) : object);
          }
        }
        const thumbnailUri = saved.thumbnail
          ? await downloadImage(accountId, saved.thumbnail).catch(() => undefined)
          : undefined;
        await requireAccount(accountId);
        const inserted = await mergeRestoredDakku({
          id: row.id, title: saved.title, background: backgroundForBackup(saved.background),
          createdAt: saved.createdAt, updatedAt: saved.updatedAt, objects, canvasSize: saved.canvasSize, thumbnailUri,
        }, { accountId, id: row.id, revision: row.revision, localUpdatedAt: saved.updatedAt });
        if (inserted) result.completed++;
        else result.skipped++;
      } catch (error) {
        result.failures.push({ title: saved?.title ?? "저장된 작업", reason: error instanceof Error ? error.message : undefined });
      }
    }
    if (rows.length < pageSize) return result;
    offset += pageSize;
  }
}
