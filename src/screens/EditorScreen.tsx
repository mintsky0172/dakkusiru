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
import { useAuthStore } from "../store/authStore";
import { useEditorStore } from "../store/editorStore";
import { considerDakkuReview, scheduleDakkuReview } from "../services/dakkuReview";
import {
  selectDakkuOwner,
  loadDakkuByIdFromLocal,
  saveDakkuToLocal,
} from "../services/localDakkuStorage";
import { persistDesignImage, retainPickedDesignPhoto } from "../services/localDakkuImages";
import { router, useFocusEffect } from "expo-router";
import { saveCanvasToGallery } from "../utils/saveCanvasToGallery";
import Screen from "../components/common/Screen";
import { AppText } from "../components/common/AppText";
import EditorTopBar from "../components/editor/EditorTopBar";
import EditorCanvas from "../components/editor/EditorCanvas";
import FloatingToolButtons from "../components/editor/FloatingToolButtons";
import StickerPanelSheet from "../components/editor/StickerPanelSheet";
import BackgroundPanelSheet from "../components/editor/BackgroundPanelSheet";
import { pickImageFromLibrary } from "../utils/pickImageFromLibrary";
import { CanvasPhoto } from "../types/editor";
import { DakkuCanvasSize } from "../types/savedDakku";
import { fitDakkuCanvas } from "../utils/fitDakkuCanvas";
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

const EditorScreen = (props: EditorScreenProps) => {
  const owner = useAuthStore(selectDakkuOwner);
  return <AccountEditor key={owner} {...props} owner={owner} />;
};

const AccountEditor = ({ mode, dakkuId, initialPackId, initialPackKind, owner }: EditorScreenProps & { owner: string }) => {
  const [isStickerSheetVisible, setIsStickerSheetVisible] = useState(
    Boolean(initialPackId && initialPackKind === "sticker"),
  );
  const [isBackgroundSheetVisible, setIsBackgroundSheetVisible] =
    useState(Boolean(initialPackId && initialPackKind === "background"));
  const [hideSelectionUI, setHideSelectionUI] = useState(false);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [availableCanvasSize, setAvailableCanvasSize] = useState<DakkuCanvasSize | null>(null);
  const [fittedCanvasSize, setFittedCanvasSize] = useState<DakkuCanvasSize>();
  const [editorReady, setEditorReady] = useState(false);

  const canvasRef = useRef<ViewShot>(null);
  const focusedRef = useRef(false);
  const cancelReview = useRef<(() => void) | undefined>(undefined);
  const savingRef = useRef<Promise<boolean> | null>(null);
  const draftRef = useRef<{
    id: string;
    title: string;
    canvasSize: DakkuCanvasSize;
    updatedAt: string | null;
    background: ReturnType<typeof useEditorStore.getState>["background"];
    objects: ReturnType<typeof useEditorStore.getState>["objects"];
  } | null>(null);

  const objects = useEditorStore((state) => state.objects);
  const backgroundId = useEditorStore((state) => state.background?.id);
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

  useFocusEffect(useCallback(() => {
    if (!availableCanvasSize) return;
    const viewport = availableCanvasSize;
    let alive = true;
    draftRef.current = null;
    setEditorReady(false);
    async function initializeEditor() {
      if (mode === "new") {
        resetEditor();
        const id = createDakkuId();
        setFittedCanvasSize(undefined);
        const { background, objects } = useEditorStore.getState();
        draftRef.current = { id, title: "새 다꾸", updatedAt: null, canvasSize: viewport, background, objects };
        setEditorReady(true);
        return;
      }

      if (!dakkuId) return;

      const savedDakku = await loadDakkuByIdFromLocal(dakkuId, owner);
      if (!alive) return;

      if (!savedDakku) {
        Alert.alert("불러오기 실패", "저장된 다꾸를 찾을 수 없어요.", [
          {
            text: "확인",
            onPress: () => router.back(),
          },
        ]);
        return;
      }

      const fitted = fitDakkuCanvas(savedDakku, viewport);
      setFittedCanvasSize(fitted.canvasSize);
      setEditorData({
        background: savedDakku.background,
        objects: fitted.objects,
      });
      draftRef.current = {
        id: savedDakku.id,
        title: savedDakku.title,
        updatedAt: savedDakku.updatedAt,
        canvasSize: fitted.canvasSize ?? viewport,
        background: savedDakku.background,
        objects: fitted.objects,
      };
      setEditorReady(true);
    }
    void initializeEditor().catch(() => {
      if (alive) Alert.alert("불러오기 실패", "기기에 저장된 작업을 읽지 못했어요.");
    });
    return () => { alive = false; draftRef.current = null; };
  }, [mode, dakkuId, resetEditor, setEditorData, availableCanvasSize, owner]));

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

  const saveDakkuSnapshot = async ({
    silent = false,
  }: { silent?: boolean } = {}) => {
    const draft = draftRef.current;
    if (!draft || !focusedRef.current) return silent;
    const { background, objects, historyPast } = useEditorStore.getState();
    if (background === draft.background && objects === draft.objects && (silent || draft.updatedAt !== null)) {
      if (!silent) Alert.alert("저장 완료", "내 다꾸에 저장되었어요.");
      return true;
    }
    try {
      let thumbnailUri: string | undefined;

      try {
        thumbnailUri = await persistDesignImage(await captureCanvasThumbnailWithoutSelection());
      } catch {
        thumbnailUri = undefined;
      }

      if (draftRef.current !== draft || !focusedRef.current) return silent;
      const saved = await saveDakkuToLocal({
        id: draft.id,
        title: draft.title,
        background,
        objects,
        canvasSize: draft.canvasSize,
        thumbnailUri,
      }, {
        owner,
        expectedUpdatedAt: draft.updatedAt,
        allowEmptyReplacement: !silent && historyPast.length > 0,
      });
      const firstSave = mode === "new" && draft.updatedAt === null;
      if (draftRef.current === draft) {
        if (firstSave) considerDakkuReview(owner);
        Object.assign(draft, { updatedAt: saved.updatedAt, background, objects });
      }

      if (!silent && firstSave && __DEV__ && Platform.OS === "ios") {
        Alert.alert("저장 완료", "내 다꾸에 저장되었어요.", [{
          text: "확인",
          onPress: () => {
            if (focusedRef.current && draftRef.current === draft) {
              cancelReview.current = scheduleDakkuReview(owner);
            }
          },
        }]);
      } else if (!silent) {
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

  const handleSaveDakkuLocally = (options?: { silent?: boolean }) => {
    if (savingRef.current) return savingRef.current;
    const task = saveDakkuSnapshot(options).finally(() => { savingRef.current = null; });
    savingRef.current = task;
    return task;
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

  const saveDakkuSilently = () => handleSaveDakkuLocally({ silent: true });

  const latestSilentSaveRef = useRef(saveDakkuSilently);

  useEffect(() => {
    latestSilentSaveRef.current = saveDakkuSilently;
  }, [saveDakkuSilently]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      const appStateSubscription = AppState.addEventListener(
        "change",
        (nextState) => {
          if (nextState === "background") {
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
        focusedRef.current = false;
        cancelReview.current?.();
        appStateSubscription.remove();
        backSubscription?.remove();
      };
    }, []),
  );

  const handleAddPhoto = async () => {
    const draft = draftRef.current;
    try {
      const asset = await pickImageFromLibrary();

      if (!asset || !draft || draftRef.current !== draft || selectDakkuOwner(useAuthStore.getState()) !== owner) {
        return;
      }

      const originalWidth = asset.width || 180;
      const originalHeight = asset.height || 180;
      const scale = Math.min(180 / originalWidth, 180 / originalHeight, 1);
      const width = Math.max(72, Math.round(originalWidth * scale));
      const height = Math.max(72, Math.round(originalHeight * scale));

      addPhoto({
        uri: retainPickedDesignPhoto(asset.uri),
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
          onSave={editorReady ? handleSaveImageToGallery : undefined}
          onAddText={editorReady ? addText : undefined}
          onSaveDakku={editorReady ? handleSaveDakkuLocally : undefined}
          onBringForward={editorReady ? handleBringForward : undefined}
          onSendBackward={editorReady ? handleSendBackward : undefined}
          onGoHome={handleGoHomeWithAutoSave}
          onAddPhoto={editorReady ? handleAddPhoto : undefined}
        />

        <View
          style={styles.canvasArea}
          onLayout={({ nativeEvent: { layout: { width, height } } }) => {
            if (width > 0 && height > 0) setAvailableCanvasSize((previous) => previous ?? { width, height });
          }}
        >
          {editorReady ? (
            <>
              <View style={fittedCanvasSize ? [styles.fittedCanvas, fittedCanvasSize] : styles.canvasArea}>
                <EditorCanvas
                  ref={canvasRef}
                  hideSelectionUI={hideSelectionUI}
                  onEditPhoto={setEditingPhotoId}
                />
              </View>
              <FloatingToolButtons
                onPressBackground={() => setIsBackgroundSheetVisible(true)}
                onPressSticker={() => setIsStickerSheetVisible(true)}
              />
            </>
          ) : (
            <View style={styles.loadingCanvas}>
              <AppText>작업을 불러오는 중…</AppText>
            </View>
          )}
        </View>

        <StickerPanelSheet
          visible={editorReady && isStickerSheetVisible}
          initialPackId={initialPackKind === "sticker" ? initialPackId : undefined}
          onClose={() => setIsStickerSheetVisible(false)}
          onSelectSticker={({ stickerId, imageSource }) => {
            addSticker({ stickerId, imageSource });
          }}
        />

        <BackgroundPanelSheet
          visible={editorReady && isBackgroundSheetVisible}
          initialPackId={initialPackKind === "background" ? initialPackId : undefined}
          onClose={() => setIsBackgroundSheetVisible(false)}
          selectedBackgroundId={backgroundId ?? null}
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
  fittedCanvas: {
    alignSelf: "center",
  },
  loadingCanvas: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
