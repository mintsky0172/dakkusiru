import * as AppleAuthentication from "expo-apple-authentication";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { supabase } from "../lib/supabase";
import { prepareGuestTransfer } from "./packAcquisitionService";

export async function signInWithEmail(email: string, password: string) {
  await prepareGuestTransfer(email);
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw error;

  return data;
}

export async function signInWithApple() {
  const nonce = randomUUID();
  const hashedNonce = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
    nonce: hashedNonce,
  }).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ERR_REQUEST_CANCELED") return null;
    throw error;
  });

  if (!credential) return null;
  if (!credential.identityToken) {
    throw new Error("Apple 인증 정보를 받지 못했어요. 다시 시도해 주세요.");
  }

  await prepareGuestTransfer({ appleSubject: credential.user });
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.identityToken,
    nonce,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string) {
  await prepareGuestTransfer(email);
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
  });

  if (error) throw error;

  return data;
}

export async function verifySignupEmail(email: string, token: string) {
  await prepareGuestTransfer(email);
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) throw error;
  if (!data.session) throw new Error("인증을 완료하지 못했어요. 다시 시도해 주세요.");
  return data.session;
}

export async function resendSignupEmail(email: string) {
  const { error } = await supabase.auth.resend({ type: "signup", email });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function fetchMyProfile() {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user || user.is_anonymous) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, role")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;
  if (data) return data;

  const fallbackProfile = {
    id: user.id,
    email: user.email ?? null,
    role: "user",
  };

  const { data: createdProfile, error: createError } = await supabase
    .from("profiles")
    .upsert(fallbackProfile)
    .select("id, email, role")
    .single();

  if (createError) throw createError;

  return createdProfile;
}
