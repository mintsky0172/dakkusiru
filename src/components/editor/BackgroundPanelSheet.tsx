import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { BackgroundItem } from "../../types/backgroundPanel";
import SimpleBottomSheet from "../common/SimpleBottomSheet";
import BottomSheetHeader from "../common/BottomSheetHeader";
import IconButton from "../common/IconButton";
import Chip from "../common/Chip";
import BackgroundThumb from "./BackgroundThumb";
import { spacing } from "../../constants/spacing";
import { usePurchaseStore } from "../../store/purchaseStore";
import { resolvePacks } from "../../utils/shop";
import { BackgroundPack } from "../../types/shop";
import StickerPackCard from "./StickerPackCard";
import { AppText } from "../common/AppText";
import { useShopPackStore } from "../../store/shopPackStore";
import { prefetchImageSources } from "../../utils/prefetchImageSources";
import {
  backgroundCategoryOptions,
  packCategoryLabelMap,
} from "../../constants/packCategories";

type CategoryFilter = "all" | BackgroundPack["category"];

const categories: { label: string; value: CategoryFilter }[] = [
  { label: "전체", value: "all" },
  ...backgroundCategoryOptions.map((category) => ({
    label: packCategoryLabelMap[category] ?? category,
    value: category,
  })),
];

interface BackgroundPanelSheetProps {
  visible: boolean;
  initialPackId?: string;
  onClose: () => void;
  selectedBackgroundId?: string | null;
  onSelectBackground: (item: BackgroundItem) => void;
}

const BackgroundPanelSheet = ({
  visible,
  initialPackId,
  onClose,
  selectedBackgroundId,
  onSelectBackground,
}: BackgroundPanelSheetProps) => {
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>("all");
  const [selectedPack, setSelectedPack] = useState<BackgroundPack | null>(null);
  const focusedPackId = useRef<string | null>(null);
  const ownedPackIds = usePurchaseStore((state) => state.ownedPackIds);
  const isLoaded = usePurchaseStore((state) => state.isLoaded);
  const loadOwnedPackIds = usePurchaseStore((state) => state.loadOwnedPackIds);
  const packs = useShopPackStore((state) => state.packs);
  const loadPacks = useShopPackStore((state) => state.loadPacks);

  useEffect(() => {
    if (!visible) return;

    if (!isLoaded) {
      void loadOwnedPackIds();
    }
    void loadPacks();
  }, [isLoaded, loadOwnedPackIds, loadPacks, visible]);

  const ownedBackgroundPacks = useMemo(
    () =>
      resolvePacks(packs, ownedPackIds).filter(
        (pack): pack is BackgroundPack =>
          pack.kind === "background" && pack.ownStatus === "owned",
      ),
    [ownedPackIds, packs],
  );

  const filteredPacks = useMemo(() => {
    if (selectedCategory === "all") return ownedBackgroundPacks;

    return ownedBackgroundPacks.filter(
      (pack) => pack.category === selectedCategory,
    );
  }, [ownedBackgroundPacks, selectedCategory]);

  useEffect(() => {
    if (!visible || !initialPackId || focusedPackId.current === initialPackId) return;
    const target = ownedBackgroundPacks.find((pack) => pack.id === initialPackId);
    if (!target) return;
    focusedPackId.current = initialPackId;
    setSelectedCategory("all");
    setSelectedPack(target);
  }, [visible, initialPackId, ownedBackgroundPacks]);

  const selectedPackBackgrounds = useMemo(
    () =>
      (selectedPack?.previewBackgrounds ?? []).map(
        (background): BackgroundItem => ({
          ...background,
          category: selectedPack?.category ?? "simple",
        }),
      ),
    [selectedPack],
  );

  useEffect(() => {
    prefetchImageSources(filteredPacks.map((pack) => pack.thumbnailSource));
  }, [filteredPacks]);

  useEffect(() => {
    prefetchImageSources(
      selectedPackBackgrounds.map(
        (background) =>
          background.originalImageSource ?? background.imageSource,
      ),
    );
  }, [selectedPackBackgrounds]);

  const handleClose = () => {
    focusedPackId.current = initialPackId ?? null;
    setSelectedPack(null);
    onClose();
  };

  const handleBackToPackList = () => {
    setSelectedPack(null);
  };

  return (
    <SimpleBottomSheet visible={visible} onClose={handleClose}>
      <View style={styles.container}>
        <BottomSheetHeader
          title="배경 선택"
          leftSlot={
            selectedPack ? (
              <IconButton
                imageSource={require("../../../assets/icons/back.png")}
                onPress={handleBackToPackList}
                variant="ghost"
                size={32}
                iconSize={16}
                rounded={false}
              />
            ) : undefined
          }
        />

        {!selectedPack ? (
          <>
            <View style={styles.categoryRow}>
              {categories.map((category) => (
                <Chip
                  key={category.value}
                  label={category.label}
                  selected={selectedCategory === category.value}
                  onPress={() => setSelectedCategory(category.value)}
                />
              ))}
            </View>

            <FlashList
              data={filteredPacks}
              keyExtractor={(pack) => pack.id}
              numColumns={2}
              renderItem={({ item: pack }) => (
                <StickerPackCard
                  title={pack.title}
                  thumbnailSource={pack.thumbnailSource}
                  onPress={() => setSelectedPack(pack)}
                />
              )}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            />
          </>
        ) : (
          <>
            <View style={styles.selectedPackHeader}>
              <AppText variant="title">{selectedPack.title}</AppText>
              <AppText variant="caption">
                배경을 탭하면 캔버스에 적용돼요.
              </AppText>
            </View>

            <FlashList
              data={selectedPack.previewBackgrounds}
              keyExtractor={(background) => background.id}
              numColumns={2}
              renderItem={({ item: background, index }) => (
                <View
                  style={[
                    styles.gridItem,
                    index % 2 === 0
                      ? styles.leftGridItem
                      : styles.rightGridItem,
                  ]}
                >
                  <BackgroundThumb
                    name={background.name}
                    imageSource={background.imageSource}
                    backgroundColor={background.backgroundColor}
                    selected={selectedBackgroundId === background.id}
                    onPress={() =>
                      onSelectBackground({
                        id: background.id,
                        name: background.name,
                        category: selectedPack.category,
                        imageSource:
                          background.originalImageSource ??
                          background.imageSource,
                      })
                    }
                  />
                </View>
              )}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
              extraData={selectedBackgroundId}
            />
          </>
        )}
      </View>
    </SimpleBottomSheet>
  );
};

export default BackgroundPanelSheet;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  categoryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  selectedPackHeader: {
    marginBottom: spacing.md,
    gap: 4,
  },
  scrollContent: {
    paddingBottom: spacing.xxl,
  },
  gridItem: {
    width: "100%",
  },
  leftGridItem: {
    paddingRight: spacing.xs,
  },
  rightGridItem: {
    paddingLeft: spacing.xs,
  },
  grid: {
    justifyContent: "space-between",
  },
});
