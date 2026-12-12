import React, { useEffect, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../constants/colors";
import { layout, radius, spacing } from "../../constants/spacing";
import { getLocalDakkuUsage } from "../../services/localDakkuStorage";
import { AppText } from "../common/AppText";
import AppButton from "../common/AppButton";
import BottomSheetHeader from "../common/BottomSheetHeader";
import SimpleBottomSheet from "../common/SimpleBottomSheet";

interface DataManagementSheetProps {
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

export default function DataManagementSheet({ visible, refreshing, onClose }: DataManagementSheetProps) {
  const { bottom } = useSafeAreaInsets();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [usageFailed, setUsageFailed] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<"clearing" | "done" | "failed" | null>(null);
  const clearing = useRef(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setUsage(null);
    setUsageFailed(false);
    void getLocalDakkuUsage().then(
      (result) => { if (active) setUsage(result); },
      () => { if (active) setUsageFailed(true); },
    );
    return () => { active = false; };
  }, [visible, refreshing]);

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
    <SimpleBottomSheet visible={visible} onClose={close} heightRatio={0.45}>
      <View style={styles.header}>
        <BottomSheetHeader title="데이터 관리" />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.md }]}>
        <View style={styles.usage}>
          <AppText variant="title">이 기기의 다꾸</AppText>
          <AppText variant="caption" style={styles.description}>{summary}</AppText>
        </View>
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
