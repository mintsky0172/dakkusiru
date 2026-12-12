import { useState } from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { colors } from "../../constants/colors";
import { radius, spacing } from "../../constants/spacing";
import { CanvasObject, CanvasPhoto } from "../../types/editor";
import { SavedDakku } from "../../types/savedDakku";
import { AppText } from "../common/AppText";

export default function DakkuPreview({ draft }: { draft: SavedDakku }) {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const window = useWindowDimensions();
  const canvas = draft.canvasSize ?? {
    width: Math.max(window.width, ...draft.objects.map((item) => item.x + item.width)),
    height: Math.max(window.height, ...draft.objects.map((item) => item.y + item.height)),
  };
  const scale = Math.min(viewport.width / canvas.width, viewport.height / canvas.height);
  const objects = [...draft.objects].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <View
      style={styles.viewport}
      onLayout={({ nativeEvent: { layout: { width, height } } }) => setViewport({ width, height })}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {Number.isFinite(scale) && scale > 0 && (
        <View style={[
          styles.canvas,
          {
            width: canvas.width,
            height: canvas.height,
            left: (viewport.width - canvas.width * scale) / 2,
            top: (viewport.height - canvas.height * scale) / 2,
            transform: [{ scale }],
            backgroundColor: draft.background?.backgroundColor ?? colors.background.canvas,
          },
        ]}>
          {draft.background?.imageSource ? (
            <Image source={draft.background.imageSource} style={styles.image} resizeMode="cover" />
          ) : null}
          {objects.map((item) => (
            <View key={item.id} style={[
              styles.layer,
              {
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                transform: [{ rotate: `${item.rotation}deg` }],
              },
            ]}>
              <PreviewLayer item={item} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function PreviewLayer({ item }: { item: CanvasObject }) {
  if (item.type === "sticker") {
    return item.imageSource ? <Image source={item.imageSource} style={styles.image} resizeMode="contain" /> : null;
  }
  if (item.type === "photo") return <PreviewPhoto photo={item} />;
  return (
    <View style={styles.textBox}>
      <AppText variant="bodyStrong" style={{
        color: item.color,
        fontSize: item.fontSize,
        lineHeight: Math.max(item.fontSize, Math.round(item.fontSize * 1.25)),
      }}>
        {item.text}
      </AppText>
    </View>
  );
}

function PreviewPhoto({ photo }: { photo: CanvasPhoto }) {
  const originalWidth = photo.originalWidth ?? photo.width;
  const originalHeight = photo.originalHeight ?? photo.height;
  const scale = photo.photoScale ??
    Math.max(photo.width / originalWidth, photo.height / originalHeight) * Math.max(1, photo.photoZoom ?? 1);
  const width = originalWidth * scale;
  const height = originalHeight * scale;

  return (
    <Image source={{ uri: photo.uri }} resizeMode="cover" style={[
      styles.layer,
      {
        width,
        height,
        left: (photo.width - width) / 2 + (photo.cropOffsetX ?? 0),
        top: (photo.height - height) / 2 + (photo.cropOffsetY ?? 0),
      },
    ]} />
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: "hidden" },
  canvas: { position: "absolute", transformOrigin: "top left", overflow: "hidden" },
  layer: { position: "absolute", overflow: "hidden" },
  image: { width: "100%", height: "100%" },
  textBox: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md, overflow: "hidden" },
});
