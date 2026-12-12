import React, { useEffect, useRef, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../constants/colors";
import { layout, radius, spacing } from "../../constants/spacing";
import { claimLocalDakku, getLocalDakkuUsage, listImportableDakkus } from "../../services/localDakkuStorage";
import { AppText } from "../common/AppText";
import AppButton from "../common/AppButton";
import BottomSheetHeader from "../common/BottomSheetHeader";
import SimpleBottomSheet from "../common/SimpleBottomSheet";

interface DataManagementSheetProps {
  owner: string;
  email?: string;
  visible: boolean;
  refreshing: boolean;
  onClose: () => void;
}

type Usage = Awaited<ReturnType<typeof getLocalDakkuUsage>>;

function formatMediaSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}${units[unit]}`;
}

export default function DataManagementSheet({ owner, email, visible, refreshing, onClose }: DataManagementSheetProps) {
  const { bottom } = useSafeAreaInsets();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [importable, setImportable] = useState<Awaited<ReturnType<typeof listImportableDakkus>>>([]);
  const [revision, setRevision] = useState(0);
  const [usageFailed, setUsageFailed] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<"clearing" | "done" | "failed" | null>(null);
  const clearing = useRef(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setUsage(null);
    setUsageFailed(false);
    setImportable([]);
    void Promise.all([getLocalDakkuUsage(), listImportableDakkus(owner)]).then(
      ([result, remaining]) => {
        if (active) {
          setUsage(result);
          setImportable(remaining);
        }
      },
      () => { if (active) setUsageFailed(true); },
    );
    return () => { active = false; };
  }, [visible, refreshing, owner, revision]);

  const confirmClaim = (draft: typeof importable[number]) => {
    Alert.alert(
      "이 계정으로 가져올까요?",
      `${draft.isGuest ? "가져온 작업은 게스트 목록에서 사라져요.\n" : ""}마지막 수정 · ${new Date(draft.updatedAt).toLocaleString("ko-KR")}\n${email || "현재 로그인한 계정"}에 연결하면 다른 계정으로 옮길 수 없어요. 본인의 작업만 가져와 주세요.`,
      [
        { text: "취소", style: "cancel" },
        {
          text: "가져오기",
          onPress: async () => {
            try {
              await claimLocalDakku(owner, draft.id, draft.updatedAt);
              Alert.alert("내 다꾸에 추가했어요.");
            } catch {
              Alert.alert("가져오지 못했어요", "계정과 작업 목록을 다시 확인해 주세요.");
            } finally {
              setRevision((value) => value + 1);
            }
          },
        },
      ],
    );
  };

  const clearCache = async () => {
    if (clearing.current) return;
    clearing.current = true;
    setCacheStatus("clearing");
    try {
      const results = await Promise.allSettled([Image.clearDiskCache(), Image.clearMemoryCache()]);
      setCacheStatus(results.every((result) => result.status === "fulfilled" && result.value) ? "done" : "failed");
    } catch {
      setCacheStatus("failed");
    } finally {
      clearing.current = false;
    }
  };

  const close = () => {
    if (!clearing.current) setCacheStatus(null);
    onClose();
  };

  const summary = usage
    ? `저장한 다꾸 ${usage.count}개 · 사진 및 썸네일 ${formatMediaSize(usage.mediaBytes)}`
    : usageFailed ? "기기 저장 용량을 읽지 못했어요." : "사용량을 확인하는 중이에요…";

  return (
    <SimpleBottomSheet visible={visible} onClose={close} heightRatio={importable.length ? 0.72 : 0.45}>
      <View style={styles.header}>
        <BottomSheetHeader title="데이터 관리" />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.md }]}>
        <View style={styles.usage}>
          <AppText variant="title">{owner === "guest" ? "게스트 다꾸" : "이 기기에 저장한 내 다꾸"}</AppText>
          <AppText variant="caption" style={styles.description}>{summary}</AppText>
        </View>
        {importable.length > 0 && (
          <View style={styles.cache}>
            <AppText variant="title">이전 다꾸 가져오기</AppText>
            <AppText variant="caption" style={styles.description}>
              이 기기에서 만든 게스트 작업과 계정 정보가 없는 이전 작업을 가져올 수 있어요.
            </AppText>
            {importable.map((draft, index) => (
              <AppButton
                key={draft.id}
                label={`${draft.isGuest ? "게스트" : "이전 작업"} ${index + 1} · ${new Date(draft.updatedAt).toLocaleString("ko-KR")}`}
                variant="secondary"
                onPress={() => confirmClaim(draft)}
              />
            ))}
          </View>
        )}
        {Platform.OS !== "web" && (
          <View style={styles.cache}>
            <AppButton
              label="이미지 캐시 비우기"
              variant="secondary"
              loading={cacheStatus === "clearing"}
              onPress={() => void clearCache()}
            />
            <AppText variant="caption" style={styles.description}>
              저장한 다꾸와 작업에 넣은 사진은 유지돼요.
            </AppText>
            {(cacheStatus === "done" || cacheStatus === "failed") && (
              <AppText variant="caption" accessibilityLiveRegion="polite">
                {cacheStatus === "done" ? "이미지 캐시를 비웠어요." : "캐시를 모두 비우지 못했어요. 다시 시도해 주세요."}
              </AppText>
            )}
          </View>
        )}
      </ScrollView>
    </SimpleBottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: layout.screenHorizontalPadding },
  content: { paddingHorizontal: layout.screenHorizontalPadding, gap: spacing.md },
  usage: { backgroundColor: colors.background.subtle, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  cache: { gap: spacing.xs },
  description: { color: colors.text.secondary },
});
