import EditorScreen from "../screens/EditorScreen";
import { useLocalSearchParams } from "expo-router";

export default function NewDakkuScreen() {
  const { packId, packKind } = useLocalSearchParams<{
    packId?: string | string[];
    packKind?: string | string[];
  }>();
  const id = Array.isArray(packId) ? packId[0] : packId;
  const kind = Array.isArray(packKind) ? packKind[0] : packKind;

  return (
    <EditorScreen
      mode="new"
      initialPackId={id}
      initialPackKind={kind === "sticker" || kind === "background" ? kind : undefined}
    />
  );
}
