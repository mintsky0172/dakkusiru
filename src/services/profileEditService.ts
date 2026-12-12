import { decode } from "base64-arraybuffer";
import { randomUUID } from "expo-crypto";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import type { ImagePickerAsset } from "expo-image-picker";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

const avatars = supabase.storage.from("dakkusiru-profile-avatars");
export const maxNicknameLength = 24;

export function getProfileDetails(user: User | null) {
  const nickname = user?.user_metadata?.dakkusiru_nickname;
  const avatarPath = user?.user_metadata?.dakkusiru_avatar_path;
  return {
    nickname: typeof nickname === "string" ? nickname : "",
    avatarPath: typeof avatarPath === "string" && avatarPath.startsWith(`${user?.id}/`) ? avatarPath : null,
  };
}

export async function getProfilePhotoUrl(path: string) {
  const { data, error } = await avatars.createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

async function requireAccount(userId: string) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || session?.user.id !== userId || session.user.is_anonymous) {
    throw new Error("다시 로그인한 뒤 프로필을 저장해 주세요.");
  }
  return session.user;
}

export async function saveProfileDetails(userId: string, nickname?: string, photo?: ImagePickerAsset) {
  const name = nickname?.trim();
  const user = await requireAccount(userId);
  const previous = getProfileDetails(user);
  if (name !== undefined && (!name || Array.from(name).length > maxNicknameLength)) {
    throw new Error(`닉네임을 1~${maxNicknameLength}자로 입력해 주세요.`);
  }

  const changes: Record<string, string> = {};
  if (name !== undefined) changes.dakkusiru_nickname = name;
  if (photo) {
    const longSide = Math.max(photo.width, photo.height);
    const resize = photo.width >= photo.height ? { width: 512 } : { height: 512 };
    const image = await manipulateAsync(photo.uri, longSide > 512 ? [{ resize }] : [], {
      format: SaveFormat.JPEG,
      compress: 0.8,
      base64: true,
    });
    if (!image.base64) throw new Error("프로필 사진을 준비하지 못했어요.");

    const path = `${userId}/${randomUUID()}.jpg`;
    await requireAccount(userId);
    const { error } = await avatars.upload(path, decode(image.base64), { contentType: "image/jpeg" });
    if (error) throw new Error("프로필 사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.");
    changes.dakkusiru_avatar_path = path;
  }

  await requireAccount(userId);
  const { data, error } = await supabase.auth.updateUser({ data: changes });
  if (error || data.user?.id !== userId) throw new Error("프로필을 저장하지 못했어요. 다시 시도해 주세요.");

  if (photo && previous.avatarPath) void avatars.remove([previous.avatarPath]).catch(() => undefined);
}
