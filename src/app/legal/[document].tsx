import React from "react";
import { Link, router, useLocalSearchParams } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { AppText } from "../../components/common/AppText";
import Screen from "../../components/common/Screen";
import { colors } from "../../constants/colors";
import { legalContact, legalDocuments } from "../../constants/legalDocuments";
import { spacing } from "../../constants/spacing";

export default function LegalDocumentScreen() {
  const { document } = useLocalSearchParams<{ document: string }>();
  const content = document === "terms" || document === "privacy"
    ? legalDocuments[document]
    : null;

  return (
    <Screen>
      <Pressable
        accessibilityLabel="뒤로"
        accessibilityRole="button"
        onPress={() => router.canGoBack() ? router.back() : router.replace("/login")}
        style={styles.back}
      >
        <ChevronLeft color={colors.text.primary} size={24} />
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText variant="h1" accessibilityRole="header">
          {content?.title ?? "문서를 찾을 수 없어요."}
        </AppText>
        {content ? (
          <>
            <AppText variant="caption">검토본 · 시행일은 정식 공개 시 안내합니다.</AppText>
            {content.sections.map((section) => (
              <View key={section.title} style={styles.section}>
                <AppText variant="h3" accessibilityRole="header">{section.title}</AppText>
                {section.paragraphs.map((paragraph) => (
                  <AppText key={paragraph} style={styles.paragraph} selectable>{paragraph}</AppText>
                ))}
                {section.links?.map((link) => (
                  <Link key={link.url} href={link.url} asChild>
                    <Pressable accessibilityRole="link" style={styles.link}>
                      <AppText style={styles.linkText}>{link.label}</AppText>
                    </Pressable>
                  </Link>
                ))}
              </View>
            ))}
            <View style={styles.section}>
              <AppText variant="h3" accessibilityRole="header">운영 및 개인정보 문의</AppText>
              <AppText style={styles.paragraph}>{legalContact.name}</AppText>
              <Link href={`mailto:${legalContact.email}`} asChild>
                <Pressable accessibilityRole="link" style={styles.link}>
                  <AppText style={styles.linkText}>{legalContact.email}</AppText>
                </Pressable>
              </Link>
            </View>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    width: 44,
    height: 44,
    justifyContent: "center",
  },
  content: {
    gap: spacing.xs,
    paddingBottom: spacing.xxxl,
  },
  section: {
    gap: spacing.xs,
    marginTop: spacing.lg,
  },
  paragraph: {
    lineHeight: 22,
  },
  link: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: 44,
  },
  linkText: {
    color: colors.text.secondary,
    textDecorationLine: "underline",
  },
});
