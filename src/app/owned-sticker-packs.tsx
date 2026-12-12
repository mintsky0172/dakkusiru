import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { router, useFocusEffect } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import AppButton from "../components/common/AppButton";
import { AppText } from "../components/common/AppText";
import Chip from "../components/common/Chip";
import Screen from "../components/common/Screen";
import SearchInput from "../components/common/SearchInput";
import PackCard from "../components/shop/PackCard";
import { colors } from "../constants/colors";
import { spacing } from "../constants/spacing";
import { useAuthStore } from "../store/authStore";
import { usePurchaseStore } from "../store/purchaseStore";
import { useShopPackStore } from "../store/shopPackStore";
import { PackKind } from "../types/shop";
import { filterShopPacks } from "../utils/filterShopPacks";
import { sortShopPacks } from "../utils/sortShopPacks";

const packKindLabels = { sticker: "스티커팩", background: "배경팩" } satisfies Record<PackKind, string>;

export default function OwnedStickerPacksScreen() {
  const user = useAuthStore((state) => state.user);
  const userId = user && !user.is_anonymous ? user.id : null;
  const ownedPackIds = usePurchaseStore((state) => state.ownedPackIds);
  const loadOwnedPackIds = usePurchaseStore((state) => state.loadOwnedPackIds);
  const packs = useShopPackStore((state) => state.packs);
  const catalogError = useShopPackStore((state) => state.errorMessage);
  const loadPacks = useShopPackStore((state) => state.loadPacks);
  const [kind, setKind] = useState<PackKind>("sticker");
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);
  const [loadResult, setLoadResult] = useState<{ userId: string; retry: number; failed: boolean } | null>(null);

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true;

    void Promise.allSettled([loadPacks(), loadOwnedPackIds()]).then((results) => {
      if (active) setLoadResult({ userId, retry, failed: results.some((result) => result.status === "rejected") });
    });

    return () => { active = false; };
  }, [loadOwnedPackIds, loadPacks, retry, userId]));

  const ownedPacks = useMemo(() => {
    const ids = new Set(ownedPackIds);
    return sortShopPacks(packs.filter((pack) =>
      pack.isActive !== false && ids.has(pack.id),
    ), "name");
  }, [ownedPackIds, packs]);

  const visiblePacks = useMemo(() => filterShopPacks(ownedPacks, {
    kind, category: "all", search, freeOnly: false, excludeAi: false,
  }), [ownedPacks, kind, search]);
  const hasPacksOfKind = ownedPacks.some((pack) => pack.kind === kind);

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/mypage");
  };

  let content;
  if (!userId) {
    content = (
      <View style={styles.message}>
        <AppText>로그인하고 보유한 팩을 확인해 보세요.</AppText>
        <AppButton label="로그인" onPress={() => router.push("/login")} />
      </View>
    );
  } else if (loadResult?.userId !== userId || loadResult.retry !== retry) {
    content = <ActivityIndicator color={colors.text.primary} style={styles.message} accessibilityLabel="보유 팩 불러오는 중" />;
  } else if (loadResult.failed || (catalogError && !ownedPacks.length)) {
    content = (
      <View style={styles.message}>
        <AppText>보유한 팩을 불러오지 못했어요.</AppText>
        <AppButton label="다시 시도" onPress={() => setRetry((value) => value + 1)} />
      </View>
    );
  } else if (!ownedPacks.length) {
    content = (
      <View style={styles.message}>
        <AppText variant="title">아직 보유한 팩이 없어요.</AppText>
        <AppButton label="상점 둘러보기" onPress={() => router.navigate("/(tabs)/shop")} />
      </View>
    );
  } else {
    content = (
      <>
        <View style={styles.kindFilters}>
          <Chip label={packKindLabels.sticker} selected={kind === "sticker"} onPress={() => setKind("sticker")} />
          <Chip label={packKindLabels.background} selected={kind === "background"} onPress={() => setKind("background")} />
        </View>
        <SearchInput value={search} onChangeText={setSearch} placeholder="팩 이름 또는 태그 검색" />
        <FlashList
          data={visiblePacks}
          numColumns={2}
          keyExtractor={(pack) => pack.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <AppText style={styles.message}>
              {hasPacksOfKind ? "검색 결과가 없어요." : `아직 보유한 ${packKindLabels[kind]}이 없어요.`}
            </AppText>
          }
          renderItem={({ item, index }) => (
            <View style={[styles.card, index % 2 === 0 ? styles.left : styles.right]}>
              <PackCard
                title={item.title}
                thumbnailSource={item.thumbnailSource}
                ownStatus="owned"
                showPrice={false}
                style={styles.packCard}
                onPress={() => router.push({ pathname: "/shop/[id]", params: { id: item.id } })}
              />
            </View>
          )}
        />
      </>
    );
  }

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={handleBack} style={styles.back}>
          <ChevronLeft size={24} color={colors.text.primary} />
        </Pressable>
        <AppText variant="h1">내 스티커/배경팩</AppText>
      </View>
      {content}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginBottom: spacing.md },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -spacing.xs },
  kindFilters: { flexDirection: "row", gap: spacing.xs, marginBottom: spacing.sm },
  list: { paddingTop: spacing.md, paddingBottom: spacing.lg },
  message: { alignItems: "center", textAlign: "center", gap: spacing.md, paddingVertical: spacing.xxl },
  card: { paddingBottom: spacing.md, flex: 1 },
  left: { paddingRight: spacing.xs },
  right: { paddingLeft: spacing.xs },
  packCard: { flex: 1 },
});
