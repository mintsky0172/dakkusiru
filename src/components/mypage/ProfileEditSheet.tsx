import { useRef, useState } from "react";
import { Image, ImageSourcePropType, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { ImagePickerAsset, launchImageLibraryAsync } from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../constants/colors";
import { layout, radius, spacing } from "../../constants/spacing";
import { fontFamily } from "../../constants/typography";
import { maxNicknameLength, saveProfileDetails } from "../../services/profileEditService";
import { pickImageFromLibrary } from "../../utils/pickImageFromLibrary";
import { AppText } from "../common/AppText";
import AppButton from "../common/AppButton";
import BottomSheetHeader from "../common/BottomSheetHeader";
import SimpleBottomSheet from "../common/SimpleBottomSheet";

interface ProfileEditSheetProps {
  userId: string;
  initialNickname: string;
  avatar: ImageSourcePropType;
  onClose: () => void;
}

export default function ProfileEditSheet({ userId, initialNickname, avatar, onClose }: ProfileEditSheetProps) {
  const { bottom } = useSafeAreaInsets();
  const [nickname, setNickname] = useState(initialNickname);
  const [photo, setPhoto] = useState<ImagePickerAsset>();
  const [action, setAction] = useState<"picking" | "saving" | null>(null);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const name = nickname.trim();
  const nicknameTooLong = Array.from(name).length > maxNicknameLength;
  const canSave = !(initialNickname && !name) && !nicknameTooLong &&
    (name !== initialNickname || Boolean(photo));

  const close = () => {
    if (!busy.current) onClose();
  };

  const choosePhoto = async () => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    setAction("picking");
    try {
      const selected = Platform.OS === "web"
        ? (await launchImageLibraryAsync({ mediaTypes: ["images"] })).assets?.[0]
        : await pickImageFromLibrary({ allowsEditing: true, aspect: [1, 1] });
      if (selected) setPhoto(selected);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "사진을 불러오지 못했어요.");
    } finally {
      busy.current = false;
      setAction(null);
    }
  };

  const save = async () => {
    if (!canSave || busy.current) return;
    busy.current = true;
    setError("");
    setAction("saving");
    try {
      await saveProfileDetails(userId, name === initialNickname ? undefined : name, photo);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "프로필을 저장하지 못했어요.");
    } finally {
      busy.current = false;
      setAction(null);
    }
  };

  return (
    <SimpleBottomSheet visible onClose={close} heightRatio={0.72}>
      <View style={styles.header}><BottomSheetHeader title="프로필 편집" /></View>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.md }]}>
        <View style={styles.photo}>
          <Image source={photo ? { uri: photo.uri } : avatar} style={styles.avatar} />
          <AppButton label="프로필 사진 변경" variant="ghost" disabled={action !== null} onPress={() => void choosePhoto()} />
        </View>
        <View style={styles.field}>
          <AppText variant="title">닉네임</AppText>
          <TextInput
            accessibilityLabel="닉네임"
            placeholder={`닉네임을 입력해 주세요 (최대 ${maxNicknameLength}자)`}
            placeholderTextColor={colors.text.muted}
            value={nickname}
            editable={action === null}
            autoCorrect={false}
            onChangeText={setNickname}
            style={styles.input}
          />
          {nicknameTooLong ? (
            <AppText variant="caption" style={styles.error}>닉네임은 {maxNicknameLength}자까지 입력할 수 있어요.</AppText>
          ) : null}
        </View>
        {error ? <AppText variant="caption" accessibilityLiveRegion="polite" style={styles.error}>{error}</AppText> : null}
        <AppButton label="저장" loading={action === "saving"} disabled={!canSave || action === "picking"} onPress={() => void save()} />
      </ScrollView>
    </SimpleBottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: layout.screenHorizontalPadding },
  content: { paddingHorizontal: layout.screenHorizontalPadding, gap: spacing.md },
  photo: { alignItems: "center", gap: spacing.xs },
  avatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.background.subtle },
  field: { gap: spacing.xs },
  input: {
    fontFamily: fontFamily.regular,
    borderWidth: 1,
    borderColor: colors.border.light,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.text.primary,
    backgroundColor: colors.background.base,
  },
  error: { color: colors.state.danger },
});
