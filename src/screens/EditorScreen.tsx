import {
  Alert,
  AppState,
  BackHandler,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import ViewShot, { captureRef } from "react-native-view-shot";
import { useEditorStore } from "../store/editorStore";
import {
  loadDakkuByIdFromLocal,
  saveDakkuToLocal,
} from "../services/localDakkuStorage";
import { router, useFocusEffect } from "expo-router";
import { saveCanvasToGallery } from "../utils/saveCanvasToGallery";
import Screen from "../components/common/Screen";
import EditorTopBar from "../components/editor/EditorTopBar";
import EditorCanvas from "../components/editor/EditorCanvas";
import FloatingToolButtons from "../components/editor/FloatingToolButtons";
import StickerPanelSheet from "../components/editor/StickerPanelSheet";
import BackgroundPanelSheet from "../components/editor/BackgroundPanelSheet";
import { pickImageFromLibrary } from "../utils/pickImageFromLibrary";
import { CanvasPhoto } from "../types/editor";
import PhotoCropModal from "../components/editor/PhotoCropModal";
import { PackKind } from "../types/shop";

interface EditorScreenProps {
  mode: "new" | "edit";
  dakkuId?: string;
  initialPackId?: string;
  initialPackKind?: PackKind;
}

function createDakkuId() {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const EditorScreen = ({ mode, dakkuId, initialPackId, initialPackKind }: EditorScreenProps) => {
  const [isStickerSheetVisible, setIsStickerSheetVisible] = useState(
    Boolean(initialPackId && initialPackKind === "sticker"),
  );
  const [isBackgroundSheetVisible, setIsBackgroundSheetVisible] =
    useState(Boolean(initialPackId && initialPackKind === "background"));
  const [currentDakkuId, setCurrentDakkuId] = useState<string>(
    dakkuId ?? createDakkuId(),
  );
  const [title, setTitle] = useState("새 다꾸");
  const [hideSelectionUI, setHideSelectionUI] = useState(false);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);

  const canvasRef = useRef<ViewShot>(null);
  const autoSavingRef = useRef(false);

  const background = useEditorStore((state) => state.background);
  const objects = useEditorStore((state) => state.objects);
  const selectedObjectId = useEditorStore((state) => state.selectedObjectId);

  const addSticker = useEditorStore((state) => state.addSticker);
  const addText = useEditorStore((state) => state.addText);
  const addPhoto = useEditorStore((state) => state.addPhoto);
  const setBackground = useEditorStore((state) => state.setBackground);
  const updatePhotoCrop = useEditorStore((state) => state.updatePhotoCrop);

  const bringObjectForward = useEditorStore(
    (state) => state.bringObjectForward,
  );
  const sendObjectBackward = useEditorStore(
    (state) => state.sendObjectBackward,
  );

  const setEditorData = useEditorStore((state) => state.setEditorData);
  const resetEditor = useEditorStore((state) => state.resetEditor);
  const editingPhoto =
    objects.find(
      (item): item is CanvasPhoto =>
        item.id === editingPhotoId && item.type === "photo",
    ) ?? null;

  useEffect(() => {
    async function initializeEditor() {
      if (mode === "new") {
        resetEditor();
        setCurrentDakkuId(createDakkuId());
        setTitle("새 다꾸");
        return;
      }

      if (!dakkuId) return;

      const savedDakku = await loadDakkuByIdFromLocal(dakkuId);

      if (!savedDakku) {
        Alert.alert("불러오기 실패", "저장된 다꾸를 찾을 수 없어요.", [
          {
            text: "확인",
            onPress: () => router.back(),
          },
        ]);
        return;
      }

      setCurrentDakkuId(savedDakku.id);
      setTitle(savedDakku.title);
      setEditorData({
        background: savedDakku.background,
        objects: savedDakku.objects,
      });
    }
    initializeEditor();
  }, [mode, dakkuId, resetEditor, setEditorData]);

  const handleSaveImageToGallery = async () => {
    try {
      const uri = await captureCanvasWithoutSelection();

      if (!uri) {
        throw new Error("캔버스 이미지를 생성하지 못했어요.");
      }

      await saveCanvasToGallery(uri);
      Alert.alert("저장 완료", "사진 앱에 이미지가 저장되었어요.");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "이미지를 저장하는 중 오류가 발생했어요.";

      Alert.alert("저장 실패", message);
    }
  };

  const handleSaveDakkuLocally = async ({
    silent = false,
  }: { silent?: boolean } = {}) => {
    try {
      let thumbnailUri: string | undefined;

      try {
        thumbnailUri = await captureCanvasThumbnailWithoutSelection();
      } catch {
        thumbnailUri = undefined;
      }

      await saveDakkuToLocal({
        id: currentDakkuId,
        title,
        background,
        objects,
        thumbnailUri,
      });

      if (!silent) {
        Alert.alert("저장 완료", "내 다꾸에 저장되었어요.");
      }

      return true;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "다꾸를 저장하는 중 오류가 발생했어요.";

      if (!silent) {
        Alert.alert("저장 실패", message);
      }
      return false;
    }
  };

  const handleBringForward = () => {
    if (!selectedObjectId) return;
    bringObjectForward(selectedObjectId);
  };

  const handleSendBackward = () => {
    if (!selectedObjectId) return;
    sendObjectBackward(selectedObjectId);
  };

  const waitForNextFrame = useCallback(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
    [],
  );

  const captureCanvasWithoutSelection = async () => {
    setHideSelectionUI(true);

    await waitForNextFrame();
    await waitForNextFrame();

    try {
      const uri = await canvasRef.current?.capture?.();

      if (!uri) {
        throw new Error("캔버스 이미지를 생성하지 못했어요.");
      }

      return uri;
    } finally {
      setHideSelectionUI(false);
    }
  };

  const captureCanvasThumbnailWithoutSelection = async () => {
    setHideSelectionUI(true);

    await waitForNextFrame();
    await waitForNextFrame();

    try {
      const uri = await captureRef(canvasRef, {
        format: "jpg",
        quality: 0.72,
        result: "data-uri",
      });

      if (!uri) {
        throw new Error("썸네일 이미지를 생성하지 못했어요.");
      }

      return uri;
    } finally {
      setHideSelectionUI(false);
    }
  };

  const handleGoHomeWithAutoSave = async () => {
    const ok = await saveDakkuSilently();

    if (ok) {
      router.replace("/");
      return;
    }

    Alert.alert(
      "자동 저장 실패",
      "자동 저장에 실패했어요. 그래도 홈으로 이동할까요?",
      [
        {
          text: "취소",
          style: "cancel",
        },
        {
          text: "이동",
          style: "destructive",
          onPress: () => router.replace("/"),
        },
      ],
    );
  };

  const saveDakkuSilently = useCallback(async () => {
    if (autoSavingRef.current) return true;

    autoSavingRef.current = true;

    try {
      const ok = await handleSaveDakkuLocally({ silent: true });
      return ok;
    } finally {
      autoSavingRef.current = false;
    }
  }, [handleSaveDakkuLocally]);

  const latestSilentSaveRef = useRef(saveDakkuSilently);

  useEffect(() => {
    latestSilentSaveRef.current = saveDakkuSilently;
  }, [saveDakkuSilently]);

  useFocusEffect(
    useCallback(() => {
      const appStateSubscription = AppState.addEventListener(
        "change",
        (nextState) => {
          if (nextState === "background" || nextState === "inactive") {
            void latestSilentSaveRef.current();
          }
        },
      );

      let backSubscription: { remove: () => void } | undefined;

      if (Platform.OS === "android") {
        backSubscription = BackHandler.addEventListener(
          "hardwareBackPress",
          () => {
            void (async () => {
              const ok = await latestSilentSaveRef.current();

              if (!ok) {
                Alert.alert(
                  "자동 저장 실패",
                  "자동 저장에 실패했어요. 그래도 홈으로 이동할까요?",
                  [
                    { text: "취소", style: "cancel" },
                    {
                      text: "이동",
                      style: "destructive",
                      onPress: () => {
                        if (router.canGoBack()) {
                          router.back();
                        } else {
                          router.replace("/");
                        }
                      },
                    },
                  ],
                );
                return;
              }

              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/");
              }
            })();

            return true;
          },
        );
      }

      return () => {
        appStateSubscription.remove();
        backSubscription?.remove();
      };
    }, []),
  );

  const handleAddPhoto = async () => {
    try {
      const asset = await pickImageFromLibrary();

      if (!asset) {
        return;
      }

      const originalWidth = asset.width || 180;
      const originalHeight = asset.height || 180;
      const scale = Math.min(180 / originalWidth, 180 / originalHeight, 1);
      const width = Math.max(72, Math.round(originalWidth * scale));
      const height = Math.max(72, Math.round(originalHeight * scale));

      addPhoto({
        uri: asset.uri,
        width,
        height,
        originalWidth,
        originalHeight,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "사진을 불러오는 중 오류가 발생했어요.";

      Alert.alert("사진 추가 실패", message);
    }
  };

  return (
    <Screen padded={false}>
      <View style={styles.container}>
        <EditorTopBar
          onSave={handleSaveImageToGallery}
          onAddText={addText}
          onSaveDakku={handleSaveDakkuLocally}
          onBringForward={handleBringForward}
          onSendBackward={handleSendBackward}
          onGoHome={handleGoHomeWithAutoSave}
          onAddPhoto={handleAddPhoto}
        />

        <View style={styles.canvasArea}>
          <EditorCanvas
            ref={canvasRef}
            hideSelectionUI={hideSelectionUI}
            onEditPhoto={setEditingPhotoId}
          />

          <FloatingToolButtons
            onPressBackground={() => setIsBackgroundSheetVisible(true)}
            onPressSticker={() => setIsStickerSheetVisible(true)}
          />
        </View>

        <StickerPanelSheet
          visible={isStickerSheetVisible}
          initialPackId={initialPackKind === "sticker" ? initialPackId : undefined}
          onClose={() => setIsStickerSheetVisible(false)}
          onSelectSticker={({ stickerId, imageSource }) => {
            addSticker({ stickerId, imageSource });
          }}
        />

        <BackgroundPanelSheet
          visible={isBackgroundSheetVisible}
          initialPackId={initialPackKind === "background" ? initialPackId : undefined}
          onClose={() => setIsBackgroundSheetVisible(false)}
          selectedBackgroundId={background?.id ?? null}
          onSelectBackground={(item) => {
            setBackground({
              id: item.id,
              imageSource: item.imageSource,
              backgroundColor: item.backgroundColor,
            });
          }}
        />

        <PhotoCropModal
          visible={editingPhotoId !== null}
          photo={editingPhoto}
          onClose={() => setEditingPhotoId(null)}
          onConfirm={({ cropOffsetX, cropOffsetY, photoZoom, width, height }) => {
            if (!editingPhotoId) {
              return;
            }

            updatePhotoCrop(
              editingPhotoId,
              cropOffsetX,
              cropOffsetY,
              photoZoom,
              width,
              height,
            );
            setEditingPhotoId(null);
          }}
        />
      </View>
    </Screen>
  );
};

export default EditorScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  canvasArea: {
    flex: 1,
  },
});
