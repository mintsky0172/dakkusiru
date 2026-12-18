import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import AppButton from "../components/common/AppButton";
import { AppText } from "../components/common/AppText";
import Chip from "../components/common/Chip";
import Screen from "../components/common/Screen";
import { colors } from "../constants/colors";
import { radius, spacing } from "../constants/spacing";
import { fontFamily } from "../constants/typography";
import { useAuthStore } from "../store/authStore";
import {
  kinds, statuses, loadRequests, processRequest, submitRequest,
  RequestKind, RequestStatus, SupportRequest,
} from "../services/supportRequests";

const statusOptions = Object.keys(statuses) as RequestStatus[];
const kindOptions = Object.keys(kinds) as RequestKind[];

export default function SupportScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const [selected, setSelected] = useState<string | null>(null);
  const admin = mode === "admin";
  const composing = mode === "suggest" || mode === "inquiry";
  const title = admin ? "제안 및 문의 관리" : mode === "suggest" ? "스티커/배경 제안하기"
    : mode === "inquiry" ? "문의하기" : "내 제안 및 문의 내역";

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityLabel="뒤로" accessibilityRole="button" hitSlop={10}
          onPress={() => {
            if (selected) setSelected(null);
            else if (router.canGoBack()) router.back();
            else router.replace("/mypage");
          }}>
          <ChevronLeft size={24} color={colors.text.primary} />
        </Pressable>
        <AppText variant="h2">{title}</AppText>
      </View>
      {!user || user.is_anonymous ? (
        <View style={styles.content}>
          <AppText>로그인하면 제안과 문의를 보내고 답변을 확인할 수 있어요.</AppText>
          <AppButton label="로그인" onPress={() => router.push("/login")} />
        </View>
      ) : admin && (profile?.id !== user.id || profile.role !== "admin") ? (
        <AppText>관리자 권한이 필요해요.</AppText>
      ) : composing ? (
        <Compose key={user.id + mode} userId={user.id} suggestion={mode === "suggest"} />
      ) : (
        <Inbox key={user.id + mode} userId={user.id} admin={admin} selected={selected} setSelected={setSelected} />
      )}
    </Screen>
  );
}

function Compose({ userId, suggestion }: { userId: string; suggestion: boolean }) {
  const [kind, setKind] = useState<RequestKind>(suggestion ? "sticker" : "inquiry");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const [id] = useState(() => randomUUID());

  const submit = async () => {
    if (sending.current || !title.trim() || !body.trim()) return;
    sending.current = true;
    setSaving(true);
    try {
      await submitRequest({ id, user_id: userId, kind, title: title.trim(), body: body.trim() });
      if (useAuthStore.getState().user?.id === userId) {
        router.replace("/support");
        Alert.alert("접수했어요", "내 제안 및 문의 내역에서 처리 상태와 답변을 확인할 수 있어요.");
      }
    } catch {
      Alert.alert("접수하지 못했어요", "연결을 확인한 후 다시 시도해 주세요.");
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {suggestion && (
        <View style={styles.row}>
          <Chip label="스티커" selected={kind === "sticker"} onPress={() => !saving && setKind("sticker")} />
          <Chip label="배경" selected={kind === "background"} onPress={() => !saving && setKind("background")} />
        </View>
      )}
      <View style={styles.field}>
        <AppText variant="title">제목</AppText>
        <TextInput accessibilityLabel="제목" style={styles.input} value={title} onChangeText={setTitle}
          maxLength={80} editable={!saving} placeholder="제목을 입력해 주세요" placeholderTextColor={colors.text.muted} />
      </View>
      <View style={styles.field}>
        <AppText variant="title">내용</AppText>
        <TextInput accessibilityLabel="내용" style={[styles.input, styles.body]} value={body} onChangeText={setBody}
          multiline maxLength={2000} editable={!saving} placeholderTextColor={colors.text.muted}
          placeholder={suggestion ? "원하는 테마나 색상, 구성을 알려주세요." : "궁금한 점이나 불편했던 상황을 알려주세요."} />
        <AppText variant="caption" style={styles.caption}>{body.length} / 2,000자</AppText>
      </View>
      <AppButton label={suggestion ? "제안 보내기" : "문의 보내기"} loading={saving}
        disabled={!title.trim() || !body.trim()} onPress={() => void submit()} />
    </ScrollView>
  );
}

interface InboxProps {
  userId: string;
  admin: boolean;
  selected: string | null;
  setSelected: (id: string | null) => void;
}

function Inbox({ userId, admin, selected, setSelected }: InboxProps) {
  const [kind, setKind] = useState<RequestKind | "all">("all");
  const [status, setStatus] = useState<RequestStatus | "all">("all");
  const [items, setItems] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const reload = () => setRefresh((value) => value + 1);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void loadRequests(userId, admin, kind, status).then((rows) => {
      if (active) setItems(rows);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [userId, admin, kind, status, refresh]));

  const current = items.find((item) => item.id === selected);
  if (current) {
    return <Detail key={current.id} item={current} admin={admin} onClose={() => {
      setSelected(null);
      reload();
    }} />;
  }

  return (
    <>
      {admin && (
        <View style={styles.filters}>
          <View style={styles.row}>
            <Chip label="전체" selected={kind === "all"} onPress={() => setKind("all")} />
            {kindOptions.map((value) => (
              <Chip key={value} label={kinds[value]} selected={kind === value} onPress={() => setKind(value)} />
            ))}
          </View>
          <View style={styles.row}>
            <Chip label="모든 상태" selected={status === "all"} onPress={() => setStatus("all")} />
            {statusOptions.map((value) => (
              <Chip key={value} label={statuses[value]} selected={status === value} onPress={() => setStatus(value)} />
            ))}
          </View>
        </View>
      )}
      {failed ? (
        <View style={styles.content}>
          <AppText>접수 내역을 불러오지 못했어요.</AppText>
          <AppButton label="다시 시도" onPress={reload} />
        </View>
      ) : loading && !items.length ? <ActivityIndicator color={colors.text.primary} /> : (
        <FlatList
          data={items.filter((item) => (kind === "all" || item.kind === kind) && (status === "all" || item.status === status))}
          refreshing={loading}
          onRefresh={reload}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.content}
          ListEmptyComponent={loading ? null : <AppText>{admin ? "조건에 맞는 접수 내역이 없어요." : "아직 보낸 제안이나 문의가 없어요."}</AppText>}
          renderItem={({ item }) => {
            const pending = admin && item.status !== "done";
            return (
              <Pressable
                accessibilityRole="button"
                style={[styles.card, pending && styles.pendingCard]}
                onPress={() => setSelected(item.id)}
              >
                <View style={styles.row}>
                  <AppText variant="caption" style={styles.caption}>{kinds[item.kind]}</AppText>
                  <AppText variant="bodyStrong">{statuses[item.status]}</AppText>
                  {pending && (
                    <View style={styles.newBadge}>
                      <AppText variant="small" style={styles.newBadgeText}>NEW</AppText>
                    </View>
                  )}
                </View>
                <AppText variant="title" numberOfLines={2}>{item.title}</AppText>
                <AppText variant="caption" style={styles.caption}>
                  {new Date(item.created_at).toLocaleString("ko-KR")}{item.reply ? " · 답변 있음" : ""}
                </AppText>
              </Pressable>
            );
          }}
        />
      )}
    </>
  );
}

function Detail({ item, admin, onClose }: { item: SupportRequest; admin: boolean; onClose: () => void }) {
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState(item.reply);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const needsReply = item.kind === "inquiry" && status === "done" && !reply.trim();

  const save = async () => {
    if (busy.current || needsReply) return;
    busy.current = true;
    setSaving(true);
    try {
      const saved = await processRequest(item, status, reply);
      if (saved) {
        onClose();
        Alert.alert("처리 내용을 저장했어요.");
      } else {
        Alert.alert("접수 내역이 변경됐어요", "목록에서 최신 내용을 확인해 주세요.");
      }
    } catch {
      Alert.alert("저장하지 못했어요", "연결을 확인한 후 다시 시도해 주세요.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <AppText variant="caption">{kinds[item.kind]} · {statuses[item.status]} · {new Date(item.created_at).toLocaleString("ko-KR")}</AppText>
        <AppText variant="title" selectable>{item.title}</AppText>
        <AppText selectable>{item.body}</AppText>
        {admin && <AppText selectable variant="small" style={styles.caption}>작성자 ID {item.user_id}</AppText>}
      </View>
      {admin ? (
        <>
          <View style={styles.row}>
            {statusOptions.map((value) => (
              <Chip key={value} label={statuses[value]} selected={status === value} onPress={() => !saving && setStatus(value)} />
            ))}
          </View>
          <View style={styles.field}>
            <AppText variant="title">작성자에게 보이는 답변</AppText>
            <TextInput accessibilityLabel="답변" multiline editable={!saving} maxLength={2000}
              value={reply} onChangeText={setReply} style={[styles.input, styles.body]} />
            {needsReply && <AppText variant="caption">문의를 완료하려면 답변을 입력해 주세요.</AppText>}
          </View>
          <AppButton label="처리 내용 저장" loading={saving} onPress={() => void save()}
            disabled={needsReply || (item.status === status && item.reply === reply.trim())} />
        </>
      ) : item.reply ? (
        <View style={styles.field}>
          <AppText variant="title">관리자 답변</AppText>
          <AppText selectable>{item.reply}</AppText>
        </View>
      ) : null}
      <AppButton label="목록으로" variant="secondary" disabled={saving} onPress={onClose} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  field: { gap: spacing.xs },
  filters: { gap: spacing.xs, paddingBottom: spacing.md },
  content: { gap: spacing.md, paddingBottom: spacing.xxl },
  caption: { color: colors.text.secondary },
  card: {
    gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg,
    backgroundColor: colors.card.background, borderWidth: 1, borderColor: colors.card.border,
  },
  pendingCard: { backgroundColor: "#FFF0F4", borderColor: "#F4C4D2" },
  newBadge: {
    marginLeft: "auto",
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: "#FFD5E1",
    borderRadius: radius.round,
  },
  newBadgeText: { color: "#90274D", fontSize: 12, lineHeight: 16 },
  input: {
    padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border.strong,
    color: colors.text.primary, fontFamily: fontFamily.regular, fontSize: 17,
  },
  body: { minHeight: 160, textAlignVertical: "top" },
});
