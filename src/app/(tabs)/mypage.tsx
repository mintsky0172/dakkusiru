import {
  Alert,
  Platform,
  StyleSheet,
  ScrollView,
  View,
  Image,
  Pressable,
} from "react-native";
import React, { useCallback, useMemo, useRef, useState } from "react";
import Screen from "../../components/common/Screen";
import { AppText } from "../../components/common/AppText";
import ProfileCard from "../../components/mypage/ProfileCard";
import ProfileEditSheet from "../../components/mypage/ProfileEditSheet";
import MenuRow from "../../components/mypage/MenuRow";
import DataManagementSheet from "../../components/mypage/DataManagementSheet";
import { spacing } from "../../constants/spacing";
import { router, useFocusEffect } from "expo-router";
import { useAuthStore } from "../../store/authStore";
import CoinBalanceCard from "../../components/shop/CoinBalanceCard";
import { useEffectiveCoinBalance } from "../../hooks/useEffectiveCoinBalance";
import { selectDakkuOwner } from "../../services/localDakkuStorage";
import { testAppleReview } from "../../services/dakkuReview";
import { backupLocalDakkus, restoreCloudDakkus } from "../../services/cloudDakkuBackup";
import { getProfileDetails, getProfilePhotoUrl } from "../../services/profileEditService";

const MyPageScreen = () => {
  const owner = useAuthStore(selectDakkuOwner);
  const authUser = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const logout = useAuthStore((state) => state.logout);

  const balance = useEffectiveCoinBalance();
  const [showCloudActions, setShowCloudActions] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [avatarImage, setAvatarImage] = useState<{ path: string; url: string } | null>(null);
  const [showDataManagement, setShowDataManagement] = useState(false);
  const [cloudAction, setCloudAction] = useState<"backup" | "restore" | null>(null);
  const cloudBusy = useRef(false);
  const [reviewStatus, setReviewStatus] = useState<string>();

  const isGuest = !authUser || authUser.is_anonymous === true;
  const isAdmin = !!authUser && profile?.role === "admin";
  const { nickname, avatarPath } = getProfileDetails(isGuest ? null : authUser);
  const avatar = avatarImage && avatarPath === avatarImage.path
    ? { uri: avatarImage.url }
    : require("../../../assets/images/default_profile.png");

  useFocusEffect(useCallback(() => {
    if (!avatarPath) return;
    let active = true;
    void getProfilePhotoUrl(avatarPath).then((url) => {
      if (active) setAvatarImage({ path: avatarPath, url });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [avatarPath]));

  const handlePressCharge = () => {
    router.push("/coin");
  };

  const handleLogin = () => {
    router.push("/login");
  };

  const handleLogout = async () => {
    try {
      await logout();
      Alert.alert("로그아웃", "로그아웃되었어요.");
    } catch (error) {
      Alert.alert(
        "로그아웃 실패",
        error instanceof Error
          ? error.message
          : "로그아웃 중 오류가 발생했어요.",
      );
    }
  };

  const handleCloudSync = () => {
    if (isGuest) {
      handleLogin();
      return;
    }
    setShowCloudActions((shown) => !shown);
  };

  const runCloudAction = async (action: "backup" | "restore") => {
    if (cloudBusy.current) return;
    cloudBusy.current = true;
    setCloudAction(action);
    const verb = action === "backup" ? "백업" : "복원";
    try {
      const result = await (action === "backup" ? backupLocalDakkus() : restoreCloudDakkus());
      if (owner !== selectDakkuOwner(useAuthStore.getState())) return;
      if (!result.completed && !result.skipped && !result.failures.length) {
        Alert.alert(`${verb}할 작업이 없어요`);
        return;
      }
      const messages = [`${verb} ${result.completed}개`];
      if (result.skipped) messages.push(`건너뜀 ${result.skipped}개`);
      if (result.failures.length) {
        messages.push(`실패 ${result.failures.length}개`);
        messages.push(...result.failures.slice(0, 3)
          .map(({ title, reason }) => reason ? `${title} · ${reason}` : title));
      }
      Alert.alert(result.failures.length ? `${verb} 결과` : `${verb} 확인 완료`, messages.join("\n"));
    } catch (error) {
      Alert.alert(`${verb} 실패`, error instanceof Error ? error.message : "연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      cloudBusy.current = false;
      setCloudAction(null);
    }
  };

  const confirmBackup = () => {
    Alert.alert(
      "이 기기의 작업을 백업할까요?",
      "편집 정보와 작업에 사용한 사진이 로그인한 계정의 비공개 저장소에 저장돼요.",
      [
        { text: "취소", style: "cancel" },
        { text: "지금 백업", onPress: () => void runCloudAction("backup") },
      ],
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert("회원 탈퇴");
  };

  const profileDescription = useMemo(() => {
    if (isGuest) {
      return "로그인하고 데이터를 클라우드에\n안전하게 저장해보세요!";
    }
    return "";
  }, [isGuest]);
  const profileName = isGuest ? "게스트" : nickname || (isAdmin ? "관리자" : "닉네임을 설정해 주세요");

  return (
    <Screen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.contentContainer}
      >
        <View style={styles.header}>
          <AppText variant="h1">마이페이지</AppText>

          {isAdmin ? (
            <Pressable
              style={styles.admin}
              onPress={() => router.push("/admin")}
            >
              <Image
                source={require("../../../assets/icons/tool.png")}
                style={styles.adminIcon}
              />
              <AppText variant="body">관리자 페이지</AppText>
            </Pressable>
          ) : null}
        </View>

        <CoinBalanceCard balance={balance} onPressCharge={handlePressCharge} />

        <View style={{ height: spacing.md }} />

        <ProfileCard
          name={profileName}
          description={profileDescription}
          subDescription={!isGuest ? authUser?.email : undefined}
          imageSource={avatar}
          actionLabel={isGuest ? "로그인" : "프로필 편집"}
          onPressAction={isGuest ? handleLogin : () => setEditingProfile(true)}
          onPressSecondaryAction={!isGuest ? handleLogout : undefined}
        />

        <View style={styles.section}>
          <AppText variant="title" style={styles.sectionTitle}>
            데이터
          </AppText>

          <View style={styles.menuGroup}>
            <MenuRow
              label="클라우드 동기화"
              imageSource={require("../../../assets/icons/cloud.png")}
              onPress={handleCloudSync}
              rightText={isGuest ? "로그인 필요" : ""}
            />
            {showCloudActions && !isGuest ? (
              <View style={styles.cloudActions}>
                <MenuRow
                  label="지금 백업"
                  showDot
                  onPress={confirmBackup}
                  disabled={cloudAction !== null}
                  rightText={cloudAction === "backup" ? "백업 중…" : undefined}
                />
                <MenuRow
                  label="이 기기로 복원"
                  showDot
                  onPress={() => void runCloudAction("restore")}
                  disabled={cloudAction !== null}
                  rightText={cloudAction === "restore" ? "복원 중…" : undefined}
                />
              </View>
            ) : null}
            <MenuRow
              label="데이터 관리"
              imageSource={require("../../../assets/icons/save.png")}
              onPress={() => setShowDataManagement(true)}
            />
            {!isGuest ? (
              <MenuRow
                label="내 스티커/배경팩"
                imageSource={require("../../../assets/icons/heart_pink.png")}
                onPress={() => router.push("/owned-sticker-packs")}
              />
            ) : null}
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="title" style={styles.sectionTitle}>
            제안 / 문의
          </AppText>

          <View style={styles.menuGroup}>
            <MenuRow
              label="새로운 스티커/배경 제안하기"
              imageSource={require("../../../assets/icons/idea.png")}
              onPress={() => router.push("/support?mode=suggest")}
            />
            <MenuRow
              label="문의하기"
              imageSource={require("../../../assets/icons/question.png")}
              onPress={() => router.push("/support?mode=inquiry")}
            />
            <MenuRow
              label="내 제안 및 문의 내역"
              imageSource={require("../../../assets/icons/mail.png")}
              onPress={() => router.push("/support")}
            />
            {__DEV__ && Platform.OS === "ios" && (
              <MenuRow
                label="Apple 리뷰 창 테스트"
                showDot
                rightText={reviewStatus}
                disabled={reviewStatus === "요청 중"}
                onPress={() => {
                  setReviewStatus("요청 중");
                  void testAppleReview().then(setReviewStatus).catch(() => setReviewStatus("요청 실패"));
                }}
              />
            )}
            {__DEV__ && Platform.OS === "ios" && reviewStatus === "요청 전달됨" && (
              <AppText variant="caption">
                창이 뜨지 않으면 설정 → 앱 → App Store에서 ‘앱 내 평가 및 리뷰’가 켜져 있는지 확인해 주세요.
              </AppText>
            )}
          </View>

          <View style={styles.section}>
            <AppText variant="title" style={styles.sectionTitle}>
              계정
            </AppText>

            <View style={styles.menuGroup}>
              {!isGuest ? (
                <MenuRow
                  label="로그아웃"
                  imageSource={require("../../../assets/icons/logout.png")}
                  onPress={handleLogout}
                />
              ) : null}
              <MenuRow
                label="회원 탈퇴"
                imageSource={require("../../../assets/icons/exit.png")}
                onPress={handleDeleteAccount}
                danger
                rightText={isGuest ? "로그인 후 가능" : undefined}
              />
            </View>
          </View>
        </View>
      </ScrollView>
      {editingProfile && authUser && !isGuest ? (
        <ProfileEditSheet
          key={authUser.id}
          userId={authUser.id}
          initialNickname={nickname}
          avatar={avatar}
          onClose={() => setEditingProfile(false)}
        />
      ) : null}
      <DataManagementSheet
        key={owner}
        owner={owner}
        email={authUser?.email}
        visible={showDataManagement}
        refreshing={cloudAction === "restore"}
        onClose={() => setShowDataManagement(false)}
      />
    </Screen>
  );
};

export default MyPageScreen;

const styles = StyleSheet.create({
  contentContainer: {
    paddingBottom: spacing.xxxl,
  },
  header: {
    paddingTop: spacing.md,
    marginBottom: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  admin: {
    flexDirection: "row",
  },
  adminIcon: {
    width: 24,
    height: 24,
  },
  section: {
    marginTop: spacing.xl,
  },
  sectionTitle: {
    marginBottom: spacing.xs,
  },
  menuGroup: {
    gap: spacing.xs,
  },
  cloudActions: {
    paddingLeft: spacing.lg,
    gap: spacing.xs,
  },
});
