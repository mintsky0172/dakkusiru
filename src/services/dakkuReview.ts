import { AppState, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type * as StoreReview from "expo-store-review";

const reviewProbability = __DEV__ ? 1 : 0.1;
type ReviewModule = Pick<typeof StoreReview, "isAvailableAsync" | "requestReview">;

async function requestAppleReview(canPresent: () => boolean) {
  if (Platform.OS !== "ios") return "요청 불가";
  const review = requireOptionalNativeModule<ReviewModule>("ExpoStoreReview");
  if (!review) return "모듈 없음";
  if (!(await review.isAvailableAsync())) return "요청 불가";
  if (AppState.currentState !== "active" || !canPresent()) return "다시 시도";
  await review.requestReview();
  return "요청 전달됨";
}

export async function testAppleReview() {
  if (__DEV__) return requestAppleReview(() => true);
}

let pending: { owner: string } | null = null;

export function considerDakkuReview(owner: string) {
  if (Platform.OS !== "ios") return;
  pending = Math.random() < reviewProbability ? { owner } : null;
}

export function scheduleDakkuReview(owner: string) {
  const request = pending;
  if (!request || request.owner !== owner) return;

  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const present = async () => {
    if (!active || pending !== request || AppState.currentState !== "active") return;
    try {
      const result = await requestAppleReview(() => {
        if (!active || pending !== request) return false;
        pending = null;
        return true;
      });
      if (__DEV__) console.log("Apple 리뷰", result);
    } catch (error) {
      if (__DEV__) console.warn("Apple 리뷰 요청 실패", error);
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    if (AppState.currentState === "active") timer = setTimeout(present, 1500);
  };
  const subscription = AppState.addEventListener("change", schedule);
  schedule();

  return () => {
    active = false;
    clearTimeout(timer);
    subscription.remove();
  };
}
