import { Alert, Image, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import React, { useEffect, useState } from "react";
import * as AppleAuthentication from "expo-apple-authentication";
import { useAuthStore } from "../store/authStore";
import { Link, router } from "expo-router";
import Screen from "../components/common/Screen";
import { AppText } from "../components/common/AppText";
import { colors } from "../constants/colors";
import AppButton from "../components/common/AppButton";
import { radius, spacing } from "../constants/spacing";
import { legalDocuments } from "../constants/legalDocuments";

const LoginScreen = () => {
  const login = useAuthStore((state) => state.login);
  const loginWithApple = useAuthStore((state) => state.loginWithApple);
  const isLoading = useAuthStore((state) => state.isLoading);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [appleSignInAvailable, setAppleSignInAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let active = true;
    void AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (active) setAppleSignInAvailable(available);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const handleAppleLogin = async () => {
    try {
      if (await loginWithApple()) router.back();
    } catch (error) {
      Alert.alert(
        "Apple 로그인 실패",
        error instanceof Error ? error.message : "로그인 중 오류가 발생했어요.",
      );
    }
  };

  const handleLogin = async () => {
    try {
      await login(email.trim(), password);
      router.back();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "email_not_confirmed") {
        router.push({ pathname: "/signup", params: { verifyEmail: email.trim() } });
        return;
      }
      Alert.alert(
        "로그인 실패",
        error instanceof Error ? error.message : "로그인 중 오류가 발생했어요.",
      );
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <AppText variant="h1" style={styles.title}>로그인</AppText>

        <TextInput
          value={email}
          onChangeText={setEmail}
          autoComplete="email"
          placeholder="이메일"
          autoCapitalize="none"
          keyboardType="email-address"
          placeholderTextColor={colors.text.muted}
          style={styles.input}
        />

        <TextInput
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          placeholder="비밀번호"
          secureTextEntry
          placeholderTextColor={colors.text.muted}
          style={styles.input}
        />

        <View style={styles.buttonGroup}>
          {appleSignInAvailable ? (
            <Pressable
              accessibilityLabel="Apple로 로그인"
              accessibilityRole="button"
              accessibilityState={{ disabled: isLoading }}
              disabled={isLoading}
              onPress={handleAppleLogin}
              style={({ pressed }) => [
                styles.appleButton,
                (pressed || isLoading) && styles.appleButtonDimmed,
              ]}
            >
              <Image
                source={require("../../assets/icons/apple-sign-in.png")}
                style={styles.appleButtonImage}
                accessible={false}
              />
            </Pressable>
          ) : null}
          <AppButton
            label={isLoading ? "로그인 중..." : "로그인"}
            onPress={handleLogin}
            disabled={isLoading}
          />
          <AppButton
            label="회원가입"
            variant="secondary"
            onPress={() => router.push({ pathname: "/signup", params: { email: email.trim() } })}
            disabled={isLoading}
          />
        </View>
        <View style={styles.legalLinks}>
          {(["terms", "privacy"] as const).map((document) => (
            <Link
              key={document}
              href={{ pathname: "/legal/[document]", params: { document } }}
              asChild
            >
              <Pressable accessibilityRole="link" style={styles.legalLink}>
                <AppText variant="small" style={styles.legalLinkText}>
                  {legalDocuments[document].title}
                </AppText>
              </Pressable>
            </Link>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
};

export default LoginScreen;

const styles = StyleSheet.create({
  container: {
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  title: {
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
    marginBottom: spacing.sm,
  },
  buttonGroup: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  appleButton: {
    alignSelf: "center",
    height: 44,
    width: 44,
    borderRadius: radius.round,
  },
  appleButtonImage: {
    height: "100%",
    width: "100%",
  },
  appleButtonDimmed: {
    opacity: 0.5,
  },
  legalLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: spacing.md,
    marginTop: spacing.sm,
  },
  legalLink: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  legalLinkText: {
    color: colors.text.secondary,
    textDecorationLine: "underline",
  },
});
