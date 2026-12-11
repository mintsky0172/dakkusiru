import { CanvasObject } from "../types/editor";
import { DakkuCanvasSize, SavedDakku } from "../types/savedDakku";

export function fitDakkuCanvas(draft: SavedDakku, available: DakkuCanvasSize) {
  const { canvasSize, objects } = draft;
  if (!canvasSize || !Number.isFinite(canvasSize.width) || canvasSize.width <= 0 ||
      !Number.isFinite(canvasSize.height) || canvasSize.height <= 0) {
    return { objects, canvasSize: undefined };
  }

  const scale = Math.min(available.width / canvasSize.width, available.height / canvasSize.height);
  if (scale === 1) return { objects, canvasSize };

  const fitted = objects.map((object): CanvasObject => {
    const frame = { x: object.x * scale, y: object.y * scale, width: object.width * scale, height: object.height * scale };
    if (object.type === "text") return { ...object, ...frame, fontSize: object.fontSize * scale };
    if (object.type !== "photo") return { ...object, ...frame };
    return {
      ...object,
      ...frame,
      originalWidth: object.originalWidth ?? object.width,
      originalHeight: object.originalHeight ?? object.height,
      photoScale: object.photoScale === undefined ? undefined : object.photoScale * scale,
      cropOffsetX: (object.cropOffsetX ?? 0) * scale,
      cropOffsetY: (object.cropOffsetY ?? 0) * scale,
    };
  });
  return { objects: fitted, canvasSize: { width: canvasSize.width * scale, height: canvasSize.height * scale } };
}
