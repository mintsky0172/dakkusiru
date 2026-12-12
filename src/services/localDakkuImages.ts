import { decode } from "base64-arraybuffer";
import { CryptoDigestAlgorithm, digest, randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Platform } from "react-native";

const directoryName = "dakkusiru-design-images";
const maxImageBytes = 50 * 1024 * 1024;
const imageTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
type ImageExtension = keyof typeof imageTypes;

function localImageFile(name: string) {
  const directory = new Directory(Paths.document, directoryName);
  directory.create({ intermediates: true, idempotent: true });
  return new File(directory, name);
}

export function designImageFile(name: string) {
  if (!/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(name)) {
    throw new Error("백업 이미지 이름이 올바르지 않아요.");
  }
  return localImageFile(name);
}

export function resolveDesignImageUri(uri: string) {
  if (Platform.OS === "web") return uri;
  const name = uri.match(/\/dakkusiru-design-images\/([a-f0-9-]{36,64}\.[a-z0-9]{1,10})$/)?.[1];
  return name ? new File(Paths.document, directoryName, name).uri : uri;
}

export function getLocalDesignImageSize(uri: string): number {
  // Older drafts stored their thumbnails as inline base64 images.
  const prefix = uri.match(/^data:image\/[^;,]+;base64,/);
  if (prefix) {
    const padding = uri.endsWith("==") ? 2 : uri.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((uri.length - prefix[0].length) * 3 / 4) - padding);
  }
  if (Platform.OS === "web" || !uri.startsWith("file://")) return 0;
  return new File(uri).size ?? 0;
}

export function designImageContentType(name: string) {
  return imageTypes[name.split(".").pop() as ImageExtension];
}

export async function designImageHash(bytes: ArrayBuffer) {
  const hash = await digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function persistDesignImage(uri: string): Promise<string> {
  if (Platform.OS === "web") return uri;
  const { bytes, name } = await readDesignImage(uri);
  const file = designImageFile(name);
  if (!file.exists) {
    file.create();
    try {
      file.write(new Uint8Array(bytes));
    } catch (error) {
      if (file.exists) file.delete();
      throw error;
    }
  }
  return file.uri;
}

export function retainPickedDesignPhoto(uri: string): string {
  if (Platform.OS === "web") return uri;
  const source = new File(uri);
  const extension = source.extension.slice(1).toLowerCase();
  const filename = `${randomUUID()}.${/^[a-z0-9]{1,10}$/.test(extension) ? extension : "img"}`;
  const destination = localImageFile(filename);
  source.copy(destination);
  return destination.uri;
}

export async function readDesignImage(uri: string) {
  const resolved = resolveDesignImageUri(uri);
  const inline = resolved.match(/^data:image\/(jpe?g|png|webp);base64,(.+)$/);
  let source = inline ? null : new File(resolved);
  if (source && !source.exists) throw new Error("기기에서 원본 사진을 찾을 수 없어요.");
  let extension = inline ? inline[1] : source?.extension.slice(1).toLowerCase();
  if (extension === "jpeg") extension = "jpg";

  // HEIC and other platform-specific picker formats need a portable representation.
  if (source && extension !== "jpg" && extension !== "png" && extension !== "webp") {
    const converted = await manipulateAsync(source.uri, [], { format: SaveFormat.PNG });
    source = new File(converted.uri);
    extension = "png";
  }
  if (source && source.size > maxImageBytes) throw new Error("사진 한 장은 50MB까지 백업할 수 있어요.");
  const bytes = inline ? decode(inline[2]) : await source!.arrayBuffer();
  if (!bytes.byteLength) throw new Error("기기의 사진 파일이 비어 있어요.");
  if (bytes.byteLength > maxImageBytes) throw new Error("사진 한 장은 50MB까지 백업할 수 있어요.");
  return { bytes, name: `${await designImageHash(bytes)}.${extension}` };
}
