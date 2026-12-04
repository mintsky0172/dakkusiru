import {
  Alert,
  NativeScrollEvent,
  NativeSyntheticEvent,
  findNodeHandle,
  Keyboard,
	  KeyboardAvoidingView,
	  ScrollView,
  StyleSheet,
  TextInput,
  Image,
  Platform,
  Pressable,
  Switch,
  View,
} from "react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import Screen from "../../components/common/Screen";
import { AppText } from "../../components/common/AppText";
import AppButton from "../../components/common/AppButton";
import IconButton from "../../components/common/IconButton";
import { router, useLocalSearchParams } from "expo-router";
import {
  AdminPackKind,
  AdminPackStatus,
  deleteAdminPackItem,
  findAdminPackConflicts,
  upsertAdminPack,
  upsertAdminPackItem,
} from "../../services/adminShopPackService";
import { pickAdminAssetImage } from "../../utils/pickAdminAssetImage";
import {
	  getPackItemImagePath,
	  getPackItemPreviewImagePath,
	  getPackThumbnailPath,
	  uploadAdminAsset,
	} from "../../services/adminAssetUploadService";
import { colors } from "../../constants/colors";
import {
  backgroundCategoryOptions,
  packCategoryLabelMap,
  stickerCategoryOptions,
} from "../../constants/packCategories";
import { radius, spacing } from "../../constants/spacing";
import AdminFieldGroup from "../../components/admin/AdminFieldGroup";
import { AdminSegmentedButtons } from "../../components/admin/AdminSegmentedButtons";
import {
  getBaseNameFromFileName,
  getDisplayNameFromItemId,
  normalizeItemId,
	} from "../../utils/adminItemName";
	import { useShopPackStore } from "../../store/shopPackStore";
	import { createAdminPreviewImageBase64 } from "../../utils/createAdminPreviewImage";

interface BatchAdminItem {
  localId: string;
  itemId: string;
  name: string;
	  backgroundColor: string;
	  base64: string;
	  previewUri: string;
	  width?: number | null;
	  height?: number | null;
	}

interface SaveProgress {
  current: number;
  total: number;
  label: string;
}

interface ExistingPackItem {
  id: string;
  name: string;
  imagePath?: string | null;
  previewImagePath?: string | null;
  imageSource?: any;
  backgroundColor?: string;
  replacementBase64?: string;
  replacementPreviewUri?: string;
  replacementWidth?: number | null;
  replacementHeight?: number | null;
}

function makeUniqueItemId(baseId: string, usedIds: Set<string>) {
  let nextId = baseId;
  let suffix = 2;

  while (usedIds.has(nextId)) {
    nextId = `${baseId}-${suffix}`;
    suffix += 1;
  }

  usedIds.add(nextId);
  return nextId;
}

function getPackScopedItemId(packId: string, itemId: string) {
  return itemId.startsWith(`${packId}-`) ? itemId : `${packId}-${itemId}`;
}

function getPackLocalItemId(packId: string, itemId: string) {
  const prefix = `${packId}-`;
  return itemId.startsWith(prefix) ? itemId.slice(prefix.length) : itemId;
}

const AdminPackFormScreen = () => {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editPackId = typeof id === "string" ? id : undefined;
  const isEditMode = !!editPackId;

  const tagInputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollYRef = useRef(0);

  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const isLoaded = useAuthStore((state) => state.isLoaded);

  const isAdmin = profile?.role === "admin";

  const packs = useShopPackStore((state) => state.packs);
  const loadPacks = useShopPackStore((state) => state.loadPacks);
  const isLoadingPacks = useShopPackStore((state) => state.isLoading);

  const [packId, setPackId] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<AdminPackKind>("sticker");
  const [status, setStatus] = useState<AdminPackStatus>("priced");
  const [category, setCategory] = useState("food");
  const [coinPrice, setCoinPrice] = useState("1000");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [aiUsage, setAiUsage] = useState<"unknown" | "used" | "unused">("unknown");
  const [thumbnailBase64, setThumbnailBase64] = useState<string | null>(null);
  const [thumbnailPreviewUri, setThumbnailPreviewUri] = useState<string | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<SaveProgress | null>(null);

  const [batchItems, setBatchItems] = useState<BatchAdminItem[]>([]);
  const [expandedBatchItemIds, setExpandedBatchItemIds] = useState<string[]>(
    [],
  );
  const [existingItems, setExistingItems] = useState<ExistingPackItem[]>([]);
  const [expandedExistingItemIds, setExpandedExistingItemIds] = useState<
    string[]
  >([]);

  const [tagInput, setTagInput] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);

  const categoryOptions = useMemo(() => {
    return kind === "sticker"
      ? stickerCategoryOptions
      : backgroundCategoryOptions;
  }, [kind]);

  const editingPack = useMemo(() => {
    if (!editPackId) return null;
    return packs.find((pack) => pack.id === editPackId) ?? null;
  }, [editPackId, packs]);

  const editingPackItems = useMemo<ExistingPackItem[]>(() => {
    if (!editingPack) return [];

    if (editingPack.kind === "sticker") {
      return editingPack.previewStickers.map((item) => ({
	        id: item.id,
	        name: item.name,
	        imagePath: item.imagePath,
	        previewImagePath: item.previewImagePath,
	        imageSource: item.imageSource,
	      }));
    }

    return (editingPack.previewBackgrounds ?? []).map((item) => ({
	      id: item.id,
	      name: item.name,
	      imagePath: item.imagePath,
	      previewImagePath: item.previewImagePath,
	      imageSource: item.imageSource,
	      backgroundColor: item.backgroundColor,
	    }));
  }, [editingPack]);

  useEffect(() => {
    if (isEditMode) {
      void loadPacks({ includeInactive: true });
    }
  }, [isEditMode, loadPacks]);

  useEffect(() => {
    if (!editingPack) return;

    setPackId(editingPack.id);
    setTitle(editingPack.title);
    setKind(editingPack.kind);
    setCategory(editingPack.category);
    setStatus(editingPack.status);
    setCoinPrice(String(editingPack.coinPrice ?? 1000));
    setDescription(editingPack.description ?? "");
    setIsActive(editingPack.isActive ?? true);
    setAiUsage(editingPack.aiUsed == null ? "unknown" : editingPack.aiUsed ? "used" : "unused");
    setTags(editingPack.tags ?? []);
    setExistingItems(editingPackItems);
    setExpandedExistingItemIds([]);
  }, [editingPack, editingPackItems]);

  const handlePickThumbnail = async () => {
    try {
      const assets = await pickAdminAssetImage();
      const asset = assets[0];

      if (!asset) return;

      setThumbnailBase64(asset.base64 ?? null);
      setThumbnailPreviewUri(asset.uri);
    } catch (error) {
      Alert.alert(
        "이미지 선택 실패",
        error instanceof Error ? error.message : "이미지를 선택하지 못했어요.",
      );
    }
  };

  const handlePickBatchImages = async () => {
    try {
      const assets = await pickAdminAssetImage();

      if (!assets.length) return;

      const currentPackId = packId.trim();
      const usedItemIds = new Set([
        ...existingItems.flatMap((item) => [
          item.id,
          currentPackId ? getPackLocalItemId(currentPackId, item.id) : item.id,
        ]),
        ...batchItems.map((item) => item.itemId.trim()).filter(Boolean),
      ]);

      const nextItems: BatchAdminItem[] = assets.map((asset, index) => {
        const baseName = getBaseNameFromFileName(asset.fileName);
        const fallbackId = `item-${batchItems.length + index + 1}`;
        const itemId = makeUniqueItemId(
          normalizeItemId(baseName, fallbackId),
          usedItemIds,
        );

        return {
          localId: `${Date.now()}-${index}`,
          itemId,
          name: getDisplayNameFromItemId(itemId),
	          backgroundColor: "",
	          base64: asset.base64!,
	          previewUri: asset.uri,
	          width: asset.width,
	          height: asset.height,
	        };
	      });

      setBatchItems((prev) => [...prev, ...nextItems]);
    } catch (error) {
      Alert.alert(
        "이미지 선택 실패",
        error instanceof Error ? error.message : "이미지를 선택하지 못했어요.",
      );
    }
  };

  const updateBatchItem = (localId: string, patch: Partial<BatchAdminItem>) => {
    setBatchItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item,
      ),
    );
  };

  const removeBatchItem = (localId: string) => {
    setBatchItems((prev) => prev.filter((item) => item.localId !== localId));
    setExpandedBatchItemIds((prev) => prev.filter((id) => id !== localId));
  };

  const toggleBatchItemDetail = (localId: string) => {
    setExpandedBatchItemIds((prev) =>
      prev.includes(localId)
        ? prev.filter((id) => id !== localId)
        : [...prev, localId],
    );
  };

  const updateExistingItem = (
    itemId: string,
    patch: Partial<ExistingPackItem>,
  ) => {
    setExistingItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    );
  };

  const toggleExistingItemDetail = (itemId: string) => {
    setExpandedExistingItemIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId],
    );
  };

  const handleDeleteExistingItem = (item: ExistingPackItem) => {
    Alert.alert("아이템 삭제", `${item.name} 아이템을 삭제할까요?`, [
      { text: "취소", style: "cancel" },
      {
        text: "삭제",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteAdminPackItem(item.id);
            setExistingItems((prev) =>
              prev.filter((current) => current.id !== item.id),
            );
            setExpandedExistingItemIds((prev) =>
              prev.filter((id) => id !== item.id),
            );
            await loadPacks({ includeInactive: true });
          } catch (error) {
            Alert.alert(
              "삭제 실패",
              error instanceof Error
                ? error.message
                : "아이템 삭제 중 오류가 발생했어요.",
            );
          }
        },
      },
    ]);
  };

  const handleReplaceExistingItemImage = async (itemId: string) => {
    try {
      const assets = await pickAdminAssetImage();
      const asset = assets[0];

      if (!asset?.base64) return;

      updateExistingItem(itemId, {
        replacementBase64: asset.base64,
        replacementPreviewUri: asset.uri,
        replacementWidth: asset.width,
        replacementHeight: asset.height,
        imageSource: { uri: asset.uri },
      });
    } catch (error) {
      Alert.alert(
        "이미지 선택 실패",
        error instanceof Error ? error.message : "이미지를 선택하지 못했어요.",
      );
    }
  };

  const currentThumbnailUri =
    thumbnailPreviewUri ??
    (editingPack?.thumbnailSource &&
    typeof editingPack.thumbnailSource === "object" &&
    "uri" in editingPack.thumbnailSource
      ? editingPack.thumbnailSource.uri
      : null);

  const handleAddTag = () => {
    const nextTags = tagInput
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    if (!nextTags.length) {
      tagInputRef.current?.focus();
      return;
    }

    setTags((prev) => {
      const existingTags = new Set(prev);
      const mergedTags = [...prev];

      nextTags.forEach((tag) => {
        if (!existingTags.has(tag)) {
          existingTags.add(tag);
          mergedTags.push(tag);
        }
      });

      return mergedTags;
    });
    setTagInput("");
  };

  const handleRemoveTag = (targetTag: string) => {
    setTags((prev) => prev.filter((tag) => tag !== targetTag));
  };

  const handleChangeKind = (nextKind: AdminPackKind) => {
    setKind(nextKind);
    setCategory(nextKind === "sticker" ? "food" : "simple");
    setIsCategoryDropdownOpen(false);
  };

  const handleSelectCategory = (nextCategory: string) => {
    setCategory(nextCategory);
    setIsCategoryDropdownOpen(false);
  };

  const scrollFocusedInputAboveKeyboard = () => {
    const scrollResponder = (
      scrollViewRef.current as unknown as {
        getScrollResponder?: () => {
          scrollResponderScrollNativeHandleToKeyboard?: (
            nodeHandle: number,
            extraHeight: number,
            preventNegativeScrollOffset: boolean,
          ) => void;
        };
      }
    )?.getScrollResponder?.();
    const focusedInput = (
      TextInput as unknown as {
        State?: {
          currentlyFocusedInput?: () => unknown;
        };
      }
    ).State;
    const focusedNode = focusedInput?.currentlyFocusedInput?.();
    const nodeHandle =
      typeof focusedNode === "number"
        ? focusedNode
        : findNodeHandle(focusedNode as React.Component | null);

    if (!nodeHandle) return;

    scrollResponder?.scrollResponderScrollNativeHandleToKeyboard?.(
      nodeHandle,
      120,
      true,
    );
  };

  const scrollToItemInputs = () => {
    setTimeout(scrollFocusedInputAboveKeyboard, 80);
    setTimeout(() => {
      scrollFocusedInputAboveKeyboard();
    }, 320);
  };

  const restoreScrollPositionAfterKeyboardDismiss = () => {
    const scrollY = scrollYRef.current;

    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({ y: scrollY, animated: false });
    });
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({ y: scrollY, animated: false });
    }, 120);
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollYRef.current = event.nativeEvent.contentOffset.y;
  };

  const resetPackForm = () => {
    setPackId("");
    setTitle("");
    setKind("sticker");
    setStatus("priced");
    setCategory("food");
    setCoinPrice("1000");
    setDescription("");
    setIsActive(true);
    setThumbnailBase64(null);
    setThumbnailPreviewUri(null);
    setBatchItems([]);
    setExpandedBatchItemIds([]);
    setExistingItems([]);
    setExpandedExistingItemIds([]);
    setTagInput("");
    setTags([]);
    setIsCategoryDropdownOpen(false);
  };

  const saveBatchItemsForPack = async (
    targetPackId: string,
    updateProgress: (label: string) => void,
  ) => {
    const usedItemIds = new Set(existingItems.map((item) => item.id));

    for (const [index, item] of batchItems.entries()) {
      const itemId = item.itemId.trim();
      const dbItemId = getPackScopedItemId(targetPackId, itemId);

      if (!itemId) {
        throw new Error("아이템 ID가 비어 있는 항목이 있어요.");
      }

      if (usedItemIds.has(dbItemId)) {
        throw new Error(
          `아이템 ID가 중복된 항목이 있어요: ${itemId}\n상세 수정에서 ID를 다르게 바꿔 주세요.`,
        );
      }

      usedItemIds.add(dbItemId);

	      const imagePath = getPackItemImagePath({
	        kind,
	        packId: targetPackId,
	        itemId,
	      });
	      const previewImagePath = getPackItemPreviewImagePath({
	        kind,
	        packId: targetPackId,
	        itemId,
	      });

      updateProgress(`${index + 1}번째 아이템 이미지 업로드 중`);
	      await uploadAdminAsset({
	        path: imagePath,
	        base64: item.base64,
	        contentType: "image/png",
	      });

	      updateProgress(`${index + 1}번째 아이템 미리보기 생성 중`);
	      const previewBase64 = await createAdminPreviewImageBase64({
	        uri: item.previewUri,
	        width: item.width,
	        height: item.height,
	      });

	      await uploadAdminAsset({
	        path: previewImagePath,
	        base64: previewBase64,
	        contentType: "image/webp",
	      });

	      updateProgress(`${index + 1}번째 아이템 정보 저장 중`);
	      await upsertAdminPackItem({
        id: dbItemId,
        packId: targetPackId,
	        name: item.name.trim() || itemId,
	        imagePath,
	        previewImagePath,
	        backgroundColor:
	          kind === "background" ? item.backgroundColor.trim() || null : null,
	        sortOrder: index,
      });
    }
  };

  const saveExistingItemsForPack = async (
    targetPackId: string,
    updateProgress: (label: string) => void,
  ) => {
    for (const [index, item] of existingItems.entries()) {
      let imagePath = item.imagePath ?? null;
      let previewImagePath = item.previewImagePath ?? null;

      if (item.replacementBase64 && item.replacementPreviewUri) {
        const localItemId = getPackLocalItemId(targetPackId, item.id);
        const replacementVersion = Date.now();

        imagePath = getPackItemImagePath({
          kind,
          packId: targetPackId,
          itemId: `${localItemId}-${replacementVersion}`,
        });
        previewImagePath = getPackItemPreviewImagePath({
          kind,
          packId: targetPackId,
          itemId: `${localItemId}-${replacementVersion}`,
        });

        updateProgress(`${index + 1}번째 기존 아이템 이미지 교체 중`);
        await uploadAdminAsset({
          path: imagePath,
          base64: item.replacementBase64,
          contentType: "image/png",
        });

        updateProgress(`${index + 1}번째 기존 아이템 미리보기 교체 중`);
        const previewBase64 = await createAdminPreviewImageBase64({
          uri: item.replacementPreviewUri,
          width: item.replacementWidth,
          height: item.replacementHeight,
        });

        await uploadAdminAsset({
          path: previewImagePath,
          base64: previewBase64,
          contentType: "image/webp",
        });
      }

      updateProgress(`${index + 1}번째 기존 아이템 정보 저장 중`);
      await upsertAdminPackItem({
        id: item.id,
        packId: targetPackId,
        name: item.name.trim() || item.id,
        imagePath,
        previewImagePath,
        backgroundColor:
          kind === "background" ? item.backgroundColor?.trim() || null : null,
        sortOrder: index,
      });
    }
  };

  const handleSavePack = async () => {
    Keyboard.dismiss();
    restoreScrollPositionAfterKeyboardDismiss();

    if (!packId.trim() || !title.trim()) {
      Alert.alert("입력 필요", "팩 ID와 제목은 꼭 입력해 주세요.");
      return;
    }

    const targetPackId = packId.trim();
    const targetTitle = title.trim();

    try {
      const conflicts = await findAdminPackConflicts({
        id: targetPackId,
        title: targetTitle,
        excludeId: editPackId,
      });

      if (conflicts.duplicatedId || conflicts.duplicatedTitle) {
        const messages = [
          conflicts.duplicatedId
            ? `이미 등록된 팩 ID예요: ${targetPackId}`
            : null,
          conflicts.duplicatedTitle
            ? `이미 등록된 팩 제목이에요: ${targetTitle}`
            : null,
        ].filter(Boolean);

        Alert.alert("중복 확인 필요", messages.join("\n"));
        return;
      }
    } catch (error) {
      Alert.alert(
        "중복 확인 실패",
        error instanceof Error
          ? error.message
          : "팩 ID와 제목 중복 여부를 확인하지 못했어요.",
      );
      return;
    }

    const totalSteps =
      (thumbnailBase64 ? 1 : 0) +
      1 +
      (isEditMode
        ? existingItems.length +
          existingItems.filter((item) => !!item.replacementBase64).length * 2
        : 0) +
      batchItems.length * 3;
    let currentStep = 0;
    const updateProgress = (label: string) => {
      currentStep += 1;
      setSaveProgress({
        current: currentStep,
        total: totalSteps,
        label,
      });
    };

    setIsSaving(true);
    setSaveProgress({
      current: 0,
      total: totalSteps,
      label: "저장을 준비하는 중",
    });

    try {
      let thumbnailPath: string | null = editingPack?.thumbnailPath ?? null;

      if (thumbnailBase64) {
        thumbnailPath = getPackThumbnailPath({
          kind,
          packId: targetPackId,
          version: Date.now(),
        });

        updateProgress("썸네일 업로드 중");
        await uploadAdminAsset({
          path: thumbnailPath,
          base64: thumbnailBase64,
          contentType: "image/png",
        });
      }

      updateProgress("팩 정보 저장 중");
      await upsertAdminPack({
        id: targetPackId,
        kind,
        title: targetTitle,
        category,
        status,
        coinPrice: Number(coinPrice),
        thumbnailPath,
        description: description.trim() || null,
        isActive,
        aiUsed: aiUsage === "unknown" ? null : aiUsage === "used",
        tags,
      });

      if (isEditMode && existingItems.length > 0) {
        await saveExistingItemsForPack(targetPackId, updateProgress);
      }

      if (batchItems.length > 0) {
        await saveBatchItemsForPack(targetPackId, updateProgress);
        Alert.alert(
          isEditMode ? "수정 완료" : "저장 완료",
          isEditMode
            ? `팩 정보와 새 아이템 ${batchItems.length}개를 저장했어요.`
            : `팩과 아이템 ${batchItems.length}개를 저장했어요.`,
          isEditMode
            ? [
                {
                  text: "확인",
                  onPress: () => router.replace("/admin/packs"),
                },
              ]
            : undefined,
        );
        if (!isEditMode) {
          router.push('/admin/packs')
        }
        return;
      }

      Alert.alert(
        isEditMode ? "수정 완료" : "저장 완료",
        isEditMode ? "팩 정보가 수정되었어요." : "팩이 저장되었어요.",
        isEditMode
          ? [
              {
                text: "확인",
                onPress: () => router.replace("/admin/packs"),
              },
            ]
          : undefined,
      );
      if (!isEditMode) {
        resetPackForm();
      }
    } catch (error) {
      Alert.alert(
        "저장 실패",
        error instanceof Error
          ? error.message
          : "팩 저장 중 오류가 발생했어요.",
      );
    } finally {
      setIsSaving(false);
      setSaveProgress(null);
    }
  };

  if (!isLoaded) {
    return (
      <Screen>
        <AppText variant="body">불러오는 중...</AppText>
      </Screen>
    );
  }

  if (!user || user.is_anonymous) {
    return (
      <Screen>
        <View>
          <AppText variant="h2">로그인이 필요해요</AppText>
          <AppButton label="로그인하기" onPress={() => router.push("/login")} />
        </View>
      </Screen>
    );
  }

  if (!isAdmin) {
    return (
      <Screen>
        <View>
          <AppText variant="h2">관리자 권한이 없어요</AppText>
        </View>
      </Screen>
    );
  }

  if (isEditMode && isLoadingPacks) {
    return (
      <Screen>
        <AppText variant="body">팩 정보를 불러오는 중...</AppText>
      </Screen>
    );
  }

  if (isEditMode && !isLoadingPacks && !editingPack) {
    return (
      <Screen>
        <View style={styles.center}>
          <AppText variant="h2">팩을 찾을 수 없어요</AppText>
          <View style={styles.buttonWrapper}>
            <AppButton
              label="팩 관리로 돌아가기"
              onPress={() => router.replace("/admin/packs")}
            />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
	        <ScrollView
	          ref={scrollViewRef}
	          style={styles.scrollView}
	          showsVerticalScrollIndicator={false}
	          onScroll={handleScroll}
	          scrollEventThrottle={16}
	          contentContainerStyle={styles.content}
	          contentInsetAdjustmentBehavior="automatic"
	          keyboardDismissMode="none"
	          keyboardShouldPersistTaps="handled"
	        >
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => router.back()}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
              hitSlop={8}
            >
              <Ionicons
                name="chevron-back"
                size={24}
                color={colors.text.primary}
              />
            </Pressable>
            <AppText variant="h1">
              {isEditMode ? "팩 수정" : "팩 등록"}{" "}
            </AppText>
          </View>

          <AdminFieldGroup label="기본 정보" style={styles.group}>
          <AppText variant="caption">ID</AppText>
          <TextInput
            value={packId}
            onChangeText={setPackId}
            placeholder="팩 ID(예: breakfast-pack)"
            placeholderTextColor={colors.text.muted}
            autoCapitalize="none"
            blurOnSubmit={false}
            style={[styles.input, isEditMode && styles.disabledInput]}
          />
          <AppText variant="caption">제목</AppText>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="팩 제목(예: 아침식사팩)"
            placeholderTextColor={colors.text.muted}
            blurOnSubmit={false}
            style={styles.input}
          />
          <AppText variant="caption">설명</AppText>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="설명"
            placeholderTextColor={colors.text.muted}
            multiline
            style={[styles.input, styles.textarea]}
          />
        </AdminFieldGroup>

        <AdminFieldGroup
          label="태그"
          description="Enter 또는 추가 버튼으로 칩을 만들 수 있어요."
          style={styles.group}
        >
          <View style={styles.tagInputRow}>
            <TextInput
              ref={tagInputRef}
              value={tagInput}
              onChangeText={setTagInput}
              placeholder="태그 예: 귀염, 봄"
              placeholderTextColor={colors.text.muted}
              returnKeyType="done"
              blurOnSubmit={false}
              onSubmitEditing={handleAddTag}
              style={[styles.input, styles.tagInput]}
            />
            <AppButton
              label="추가"
              variant="secondary"
              onPress={handleAddTag}
              disabled={!tagInput.trim() || isSaving}
            />
          </View>

          {tags.length > 0 ? (
            <View style={styles.tagChipRow}>
              {tags.map((tag) => (
                <View key={tag} style={styles.tagChip}>
                  <AppText variant="caption" style={styles.tagChipText}>
                    {tag}
                  </AppText>
                  <IconButton
                    imageSource={require("../../../assets/icons/x.png")}
                    size={18}
                    iconSize={7}
                    variant="ghost"
                    disabled={isSaving}
                    onPress={() => handleRemoveTag(tag)}
                  />
                </View>
              ))}
            </View>
          ) : (
            <AppText variant="caption" style={styles.emptyTagText}>
              아직 추가된 태그가 없어요.
            </AppText>
          )}
        </AdminFieldGroup>

        <AdminFieldGroup label="팩 종류" style={styles.group}>
          <AdminSegmentedButtons
            value={kind}
            options={[
              { label: "스티커", value: "sticker" },
              { label: "배경", value: "background" },
            ]}
            onChange={handleChangeKind}
          />
        </AdminFieldGroup>

        <AdminFieldGroup label="카테고리" style={styles.group}>
          <Pressable
            onPress={() => setIsCategoryDropdownOpen((prev) => !prev)}
            style={({ pressed }) => [
              styles.dropdownTrigger,
              pressed && styles.dropdownTriggerPressed,
            ]}
          >
            <AppText variant="bodyStrong">
              {packCategoryLabelMap[category] ?? category}
            </AppText>
            <Ionicons
              name={isCategoryDropdownOpen ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.text.secondary}
            />
          </Pressable>

          {isCategoryDropdownOpen ? (
            <View style={styles.dropdownMenu}>
              {categoryOptions.map((item) => {
                const selected = item === category;

                return (
                  <Pressable
                    key={item}
                    onPress={() => handleSelectCategory(item)}
                    style={({ pressed }) => [
                      styles.dropdownItem,
                      selected && styles.dropdownItemSelected,
                      pressed && styles.dropdownItemPressed,
                    ]}
                  >
                    <AppText
                      variant="body"
                      style={[
                        styles.dropdownItemText,
                        selected && styles.dropdownItemTextSelected,
                      ]}
                    >
                      {packCategoryLabelMap[item] ?? item}
                    </AppText>
                    {selected ? (
                      <Ionicons
                        name="checkmark"
                        size={16}
                        color={colors.accent.main}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </AdminFieldGroup>

        <AdminFieldGroup label="판매 상태" style={styles.group}>
          <AdminSegmentedButtons
            value={status}
            options={[
              { label: "무료", value: "free" },
              { label: "유료", value: "priced" },
            ]}
            onChange={setStatus}
          />
        </AdminFieldGroup>

        {status === "priced" ? (
          <AdminFieldGroup label="코인 가격" style={styles.group}>
            <TextInput
              value={coinPrice}
              onChangeText={setCoinPrice}
              placeholder="코인 가격"
              keyboardType="number-pad"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
            />
          </AdminFieldGroup>
        ) : null}

        <AdminFieldGroup
          label="AI 사용 여부"
          description="팩의 에셋을 만드는 데 생성형 AI를 사용했는지 선택하세요."
          style={styles.group}
        >
          <AdminSegmentedButtons
            value={aiUsage}
            options={[
              { label: "미확인", value: "unknown" },
              { label: "사용", value: "used" },
              { label: "미사용", value: "unused" },
            ]}
            onChange={setAiUsage}
          />
        </AdminFieldGroup>

        <AdminFieldGroup
          label="활성화 여부"
          description="비활성화하면 상점과 편집기 팩 목록에 노출되지 않아요."
          style={styles.group}
        >
          <View style={styles.switchRow}>
            <View style={styles.switchTextArea}>
              <AppText variant="bodyStrong">
                {isActive ? "활성화됨" : "비활성화됨"}
              </AppText>
              <AppText variant="caption" style={styles.switchDescription}>
                기간 한정 팩을 내릴 때 비활성화하세요.
              </AppText>
            </View>
            <Switch
              value={isActive}
              onValueChange={setIsActive}
              disabled={isSaving}
              trackColor={{
                false: colors.background.subtle,
                true: colors.accent.soft,
              }}
              thumbColor={isActive ? colors.accent.main : colors.border.light}
            />
          </View>
        </AdminFieldGroup>

        <AdminFieldGroup
          label="썸네일"
          description="상점 카드와 상세 화면에 표시돼요."
          style={styles.group}
        >
          <AppButton
            label={currentThumbnailUri ? "썸네일 다시 선택" : "썸네일 선택"}
            variant="secondary"
            onPress={handlePickThumbnail}
          />

          {currentThumbnailUri ? (
            <View style={styles.thumbnailPreviewCard}>
              <AppText variant="caption" style={styles.previewLabel}>
                선택된 썸네일
              </AppText>
              <Image
                source={{ uri: currentThumbnailUri }}
                style={styles.thumbnailPreviewImage}
              />
            </View>
          ) : null}
        </AdminFieldGroup>

        <AdminFieldGroup
          label="아이템 등록"
          description={
            isEditMode
              ? "기존 아이템을 확인하고, 필요한 이미지를 추가로 등록해 주세요."
              : "현재 등록할 팩을 구성하는 아이템을 추가해 주세요."
          }
          style={styles.group}
        >
          <AppButton
            label="이미지 여러 장 선택"
            variant="secondary"
            onPress={handlePickBatchImages}
          />

          {batchItems.length > 0 ? (
            <AppText variant="caption">
              선택된 아이템 {batchItems.length}개
            </AppText>
          ) : null}
        </AdminFieldGroup>

        {isEditMode ? (
          <AdminFieldGroup
            label="포함된 아이템"
            description="현재 이 팩에 등록된 아이템이에요."
            style={styles.group}
          >
            {existingItems.length > 0 ? (
              <View style={styles.batchGrid}>
                {existingItems.map((item, index) => {
                  const isDetailExpanded = expandedExistingItemIds.includes(
                    item.id,
                  );

                  return (
                    <View key={item.id} style={styles.batchItemCard}>
                      <AppText variant="bodyStrong">#{index + 1}</AppText>

                      <IconButton
                        imageSource={require("../../../assets/icons/pencil.png")}
                        size={20}
                        iconSize={10}
                        variant={isDetailExpanded ? "filledPinkSoft" : "filled"}
                        style={styles.batchEditButton}
                        disabled={isSaving}
                        onPress={() => toggleExistingItemDetail(item.id)}
                      />
                      <IconButton
                        imageSource={require("../../../assets/icons/x.png")}
                        size={20}
                        iconSize={8}
                        variant="filled"
                        style={styles.batchRemoveButton}
                        disabled={isSaving}
                        onPress={() => handleDeleteExistingItem(item)}
                      />

                      <View style={styles.itemPreviewWrapper}>
                        {item.imageSource ? (
                          <Image
                            source={item.imageSource}
                            style={styles.itemPreviewImage}
                          />
                        ) : (
                          <View
                            style={[
                              styles.itemPreviewImage,
                              styles.existingItemFallback,
                              item.backgroundColor
                                ? { backgroundColor: item.backgroundColor }
                                : null,
                            ]}
                          >
                            <AppText
                              variant="small"
                              style={styles.existingItemFallbackText}
                            >
                              이미지 없음
                            </AppText>
                          </View>
                        )}
                      </View>

                      {isDetailExpanded ? (
                        <Pressable
                          onPress={() => handleReplaceExistingItemImage(item.id)}
                          disabled={isSaving}
                          style={({ pressed }) => [
                            styles.replaceImageButton,
                            pressed && styles.replaceImageButtonPressed,
                            isSaving && styles.replaceImageButtonDisabled,
                          ]}
                        >
                          <Ionicons
                            name="image-outline"
                            size={14}
                            color={colors.text.secondary}
                          />
                          <AppText
                            variant="caption"
                            style={styles.replaceImageButtonText}
                          >
                            이미지 교체
                          </AppText>
                        </Pressable>
                      ) : null}

                      <AppText variant="caption">아이템 이름</AppText>
                      {isDetailExpanded ? (
                        <TextInput
                          value={item.name}
                          onChangeText={(value) =>
                            updateExistingItem(item.id, { name: value })
                          }
                          placeholder="아이템 이름"
	                          placeholderTextColor={colors.text.muted}
	                          blurOnSubmit={false}
	                          selectTextOnFocus
	                          onFocus={scrollToItemInputs}
	                          style={styles.input}
	                        />
                      ) : (
                        <AppText
                          variant="bodyStrong"
                          style={styles.existingItemName}
                        >
                          {item.name}
                        </AppText>
                      )}

                      <View style={styles.batchDetailArea}>
                        <AppText variant="caption">아이템 ID</AppText>
                        <AppText variant="caption" style={styles.existingItemId}>
                          {item.id}
                        </AppText>

                        {isDetailExpanded && kind === "background" ? (
                          <>
                            <AppText variant="caption">배경색</AppText>
                            <TextInput
                              value={item.backgroundColor ?? ""}
                              onChangeText={(value) =>
                                updateExistingItem(item.id, {
                                  backgroundColor: value,
                                })
                              }
                              placeholder="#FFF5E3"
                              placeholderTextColor={colors.text.muted}
                              autoCapitalize="none"
                              blurOnSubmit={false}
                              onFocus={scrollToItemInputs}
                              style={styles.input}
                            />
                          </>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <AppText variant="caption" style={styles.emptyTagText}>
                아직 등록된 아이템이 없어요.
              </AppText>
            )}
          </AdminFieldGroup>
        ) : null}

        {batchItems.length > 0 ? (
          <View style={styles.batchGrid}>
            {batchItems.map((item, index) => {
              const isDetailExpanded = expandedBatchItemIds.includes(
                item.localId,
              );

              return (
                <View key={item.localId} style={styles.batchItemCard}>
                  <AppText variant="bodyStrong">#{index + 1}</AppText>

                  <IconButton
                    imageSource={require("../../../assets/icons/pencil.png")}
                    size={20}
                    iconSize={10}
                    variant={isDetailExpanded ? "filledPinkSoft" : "filled"}
                    style={styles.batchEditButton}
                    disabled={isSaving}
                    onPress={() => toggleBatchItemDetail(item.localId)}
                  />
                  <IconButton
                    imageSource={require("../../../assets/icons/x.png")}
                    size={20}
                    iconSize={8}
                    variant="filled"
                    style={styles.batchRemoveButton}
                    disabled={isSaving}
                    onPress={() => removeBatchItem(item.localId)}
                  />

                  {item.previewUri ? (
                    <View style={styles.itemPreviewWrapper}>
                      <Image
                        source={{ uri: item.previewUri }}
                        style={styles.itemPreviewImage}
                      />
                    </View>
                  ) : null}

                  <AppText variant="caption">아이템 이름</AppText>
                  <TextInput
                    value={item.name}
                    onChangeText={(value) =>
                      updateBatchItem(item.localId, { name: value })
                    }
                    placeholder="아이템 이름"
	                    placeholderTextColor={colors.text.muted}
	                    blurOnSubmit={false}
	                    selectTextOnFocus
	                    onFocus={scrollToItemInputs}
	                    style={styles.input}
	                  />

                  {isDetailExpanded ? (
                    <View style={styles.batchDetailArea}>
                      <AppText variant="caption">아이템 ID</AppText>
                      <TextInput
                        value={item.itemId}
                        onChangeText={(value) =>
                          updateBatchItem(item.localId, { itemId: value })
                        }
                        placeholder="아이템 ID"
                        placeholderTextColor={colors.text.muted}
                        autoCapitalize="none"
                        blurOnSubmit={false}
                        onFocus={scrollToItemInputs}
                        style={styles.input}
                      />

                      {kind === "background" ? (
                        <>
                          <AppText variant="caption">배경색</AppText>
                          <TextInput
                            value={item.backgroundColor}
                            onChangeText={(value) =>
                              updateBatchItem(item.localId, {
                                backgroundColor: value,
                              })
                            }
                            placeholder="#FFF5E3"
                            placeholderTextColor={colors.text.muted}
                            autoCapitalize="none"
                            blurOnSubmit={false}
                            onFocus={scrollToItemInputs}
                            style={styles.input}
                          />
                        </>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        <AppButton
          label={
            isSaving
              ? "저장 중..."
              : batchItems.length > 0
                ? `팩과 아이템 ${batchItems.length}개 저장`
                : "팩 저장"
          }
          onPress={handleSavePack}
          disabled={isSaving}
        />
        {saveProgress ? (
          <View style={styles.progressCard}>
            <View style={styles.progressTextRow}>
              <AppText variant="caption" style={styles.progressLabel}>
                {saveProgress.label}
              </AppText>
              <AppText variant="caption" style={styles.progressCount}>
                {saveProgress.current}/{saveProgress.total}
              </AppText>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(
                      100,
                      Math.round(
                        (saveProgress.current / saveProgress.total) * 100,
                      ),
                    )}%`,
                  },
                ]}
              />
            </View>
          </View>
        ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
};

export default AdminPackFormScreen;

const styles = StyleSheet.create({
  keyboardAvoiding: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingBottom: spacing.xxxl + 360,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonPressed: {
    opacity: 0.7,
  },
  description: {
    marginTop: spacing.xs,
  },
  section: {
    marginTop: spacing.xl,
    gap: spacing.sm,
  },
  group: {
    marginBottom: spacing.md,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border.light,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background.surface,
    color: colors.text.primary,
    fontFamily: "Iseoyun",
    fontSize: 16,
  },
  tagInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  tagInput: {
    flex: 1,
  },
  tagChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  tagChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: spacing.sm,
    paddingRight: 2,
    paddingVertical: 4,
    borderRadius: radius.round,
    borderWidth: 1,
    borderColor: colors.border.light,
    backgroundColor: colors.background.subtle,
  },
  tagChipText: {
    color: colors.text.secondary,
  },
  emptyTagText: {
    color: colors.text.muted,
  },
  dropdownTrigger: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border.light,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  dropdownTriggerPressed: {
    opacity: 0.8,
  },
  dropdownMenu: {
    borderWidth: 1,
    borderColor: colors.border.light,
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    overflow: "hidden",
  },
  dropdownItem: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  dropdownItemSelected: {
    backgroundColor: colors.accent.soft,
  },
  dropdownItemPressed: {
    opacity: 0.75,
  },
  dropdownItemText: {
    color: colors.text.primary,
  },
  dropdownItemTextSelected: {
    color: colors.accent.main,
  },
  switchRow: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: colors.border.light,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.background.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  switchTextArea: {
    flex: 1,
    gap: 2,
  },
  switchDescription: {
    color: colors.text.muted,
  },
  textarea: {
    minHeight: 96,
    paddingVertical: spacing.sm,
    textAlignVertical: "top",
  },
  row: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  buttonWrapper: {
    marginTop: spacing.md,
  },
  batchGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  batchItemCard: {
    width: "48%",
    position: "relative",
    padding: spacing.md,
    paddingTop: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
    backgroundColor: colors.background.base,
    gap: spacing.sm,
  },
  batchRemoveButton: {
    position: "absolute",
    top: spacing.xs,
    right: spacing.xs,
    zIndex: 1,
  },
  batchEditButton: {
    position: "absolute",
    top: spacing.xs,
    right: spacing.xxl,
    zIndex: 1,
  },
  batchDetailArea: {
    gap: spacing.sm,
  },
  thumbnailPreviewCard: {
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  thumbnailPreviewImage: {
    width: 140,
    height: 140,
    borderRadius: radius.md,
    resizeMode: "cover",
    backgroundColor: colors.background.subtle,
  },
  itemPreviewWrapper: {
    gap: spacing.xs,
    alignItems: "flex-start",
  },
  itemPreviewImage: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: radius.md,
    resizeMode: "contain",
  },
  replaceImageButton: {
    minHeight: 34,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.light,
    backgroundColor: colors.background.surface,
    paddingHorizontal: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
  },
  replaceImageButtonPressed: {
    opacity: 0.8,
  },
  replaceImageButtonDisabled: {
    opacity: 0.5,
  },
  replaceImageButtonText: {
    color: colors.text.secondary,
  },
  existingItemFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle,
  },
  existingItemFallbackText: {
    color: colors.text.muted,
    textAlign: "center",
  },
  existingItemName: {
    color: colors.text.primary,
  },
  existingItemId: {
    color: colors.text.secondary,
  },
  previewLabel: {
    opacity: 0.8,
  },
  progressCard: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
    backgroundColor: colors.background.surface,
    gap: spacing.sm,
  },
  progressTextRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  progressLabel: {
    flex: 1,
  },
  progressCount: {
    color: colors.text.secondary,
  },
  progressTrack: {
    height: 8,
    borderRadius: radius.round,
    backgroundColor: colors.background.subtle,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: radius.round,
    backgroundColor: colors.accent.main,
  },
  disabledInput: {
    opacity: 0.6,
  },
  center: {
    flex: 1,
    justifyContent: "center",
  },
});
