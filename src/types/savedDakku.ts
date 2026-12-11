import { CanvasBackground, CanvasObject } from "./editor";

export interface DakkuCanvasSize {
    width: number;
    height: number;
}

export interface SavedDakku {
    id: string;
    title: string;
    background: CanvasBackground | null;
    objects: CanvasObject[];
    canvasSize?: DakkuCanvasSize;
    thumbnailUri?: string;
    createdAt: string;
    updatedAt: string;
    backup?: {
        accountId: string;
        id: string;
        revision: string;
        localUpdatedAt: string;
    };
}
