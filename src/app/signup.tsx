import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import AppButton from "../components/common/AppButton";
import { AppText } from "../components/common/AppText";
import Screen from "../components/common/Screen";
import { colors } from "../constants/colors";
import { radius, spacing } from "../constants/spacing";
import { resendSignupEmail } from "../services/authService";
import { useAuthStore } from "../store/authStore";

function signupErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;

  const code = "code" in error ? error.code : undefined;
  switch (code) {
    case "email_exists":
    case "user_already_exists":
      return "이미 가입된 이메일이에요. 로그인 화면에서 로그인해 주세요.";
    case "weak_password":
      return "비밀번호가 보안 기준을 충족하지 않아요. 다른 비밀번호를 입력해 주세요.";
    case "otp_expired":
      return "인증 코드가 만료됐거나 일치하지 않아요. 다시 입력하거나 새 코드를 요청해 주세요.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.";
  }
  if (code === "email_address_not_authorized" || /email address not authorized/i.test(error.message)) {
    return "이 주소로 인증 메일을 보낼 수 없어요. 잠시 후 다시 시도해 주세요.";
  }
  return fallback;
}

const MIN_PASSWORD_LENGTH = 6;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codePattern = /^\d{6,10}$/;

export default function SignupScreen() {
  const params = useLocalSearchParams<{ email?: string; verifyEmail?: string }>();
  const signup = useAuthStore((state) => state.signup);
  const confirmSignup = useAuthStore((state) => state.confirmSignup);
  const isLoading = useAuthStore((state) => state.isLoading);
  const [email, setEmail] = useState(params.verifyEmail ?? params.email ?? "");
  const [verificationEmail, setVerificationEmail] = useState(params.verifyEmail?.trim().toLowerCase() ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const busy = isLoading || isResending;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/login");
  };

  const handleSignup = async () => {
    const address = email.trim().toLowerCase();
    if (!emailPattern.test(address)) {
      setErrorMessage("올바른 이메일 주소를 입력해 주세요.");
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage("비밀번호를 6자 이상 입력해 주세요.");
      return;
    }
    if (password !== confirmation) {
      setErrorMessage("비밀번호가 서로 일치하지 않아요.");
      return;
    }

    setErrorMessage("");
    try {
      const result = await signup(address, password);
      if (!result.needsEmailConfirmation) {
        router.dismissTo("/mypage");
        return;
      }
      setPassword("");
      setConfirmation("");
      setVerificationEmail(address);
    } catch (error) {
      setErrorMessage(signupErrorMessage(error, "회원가입 요청을 완료하지 못했어요. 다시 시도해 주세요."));
    }
  };

  const handleVerify = async () => {
    if (!codePattern.test(code)) {
      setErrorMessage("메일에 있는 숫자 코드를 입력해 주세요.");
      return;
    }
    setErrorMessage("");
    setNotice("");
    try {
      await confirmSignup(verificationEmail, code);
      router.dismissTo("/mypage");
    } catch (error) {
      setErrorMessage(signupErrorMessage(error, "인증을 완료하지 못했어요. 코드를 확인한 뒤 다시 시도해 주세요."));
    }
  };

  const handleResend = async () => {
    setIsResending(true);
    setErrorMessage("");
    setNotice("");
    try {
      await resendSignupEmail(verificationEmail);
      setNotice("인증 메일을 다시 요청했어요. 받은편지함이나 스팸함을 확인해 주세요.");
    } catch (error) {
      setErrorMessage(signupErrorMessage(error, "메일을 다시 요청하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityLabel="뒤로" accessibilityRole="button" onPress={goBack} style={styles.back}>
          <ChevronLeft color={colors.text.primary} size={24} />
        </Pressable>
        <AppText variant="h1" accessibilityRole="header">
          {verificationEmail ? "이메일 인증" : "회원가입"}
        </AppText>

        {verificationEmail ? (
          <View style={styles.form}>
            <AppText variant="body">
              {verificationEmail}로 받은 인증 코드를 입력해 주세요.
            </AppText>
            <AppText variant="caption">
              메일에 인증 링크가 있다면 링크를 연 뒤 로그인 화면으로 돌아가 주세요.
            </AppText>
            <TextInput
              accessibilityLabel="이메일 인증 코드"
              autoComplete="one-time-code"
              editable={!busy}
              keyboardType="number-pad"
              maxLength={10}
              onChangeText={(value) => setCode(value.replace(/\D/g, ""))}
              placeholder="인증 코드"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
              value={code}
            />
            <AppButton label="인증하고 로그인" onPress={handleVerify} loading={isLoading} disabled={isResending} />
            <AppButton label="인증 메일 재발송" onPress={handleResend} variant="ghost" loading={isResending} disabled={isLoading} />
          </View>
        ) : (
          <View style={styles.form}>
            <TextInput
              accessibilityLabel="이메일"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!busy}
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="이메일"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
              value={email}
            />
            <TextInput
              accessibilityLabel="비밀번호"
              autoComplete="new-password"
              editable={!busy}
              onChangeText={setPassword}
              placeholder="비밀번호 (6자 이상)"
              placeholderTextColor={colors.text.muted}
              secureTextEntry
              style={styles.input}
              value={password}
            />
            <TextInput
              accessibilityLabel="비밀번호 확인"
              autoComplete="new-password"
              editable={!busy}
              onChangeText={setConfirmation}
              placeholder="비밀번호 확인"
              placeholderTextColor={colors.text.muted}
              secureTextEntry
              style={styles.input}
              value={confirmation}
            />
            <AppButton label="회원가입" onPress={handleSignup} loading={isLoading} />
          </View>
        )}
        {errorMessage ? (
          <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {errorMessage}
          </AppText>
        ) : null}
        {notice ? <AppText accessibilityLiveRegion="polite">{notice}</AppText> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  back: {
    height: 44,
    width: 44,
    justifyContent: "center",
  },
  form: {
    gap: spacing.sm,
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
  error: {
    color: colors.state.danger,
  },
});
