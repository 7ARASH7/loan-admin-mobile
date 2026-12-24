import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, I18nManager, RefreshControl, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as SecureStore from 'expo-secure-store';

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

type Sheet = { name: string; rows: number; cols: number; hasPhoneColumn: boolean };
type Status = {
  hasFile: boolean; name: string | null; uploadedAt: string | null; size: number;
  sheets: Sheet[]; people: number; verifiedUsers: number;
};

const BASE = 'http://127.0.0.1:3000';
const DEFAULT_USER = 'admin';
const DEFAULT_PASS = 'rfd2027bat';

const C = {
  primary: '#0D766E', dark: '#0A5A54', light: '#E6F4F2', bg: '#F2F6F6',
  card: '#FFFFFF', text: '#14302E', muted: '#7A908D', border: '#E1ECEB',
  danger: '#C13D3D', dangerBg: '#FDF1F1', ok: '#16804A', okBg: '#E6F6ED', warn: '#B7791F', warnBg: '#FFF6E0',
};

function fmtDate(iso: string | null) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('fa-IR') + ' - ' + new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); }
  catch { return iso.slice(0, 10); }
}
function fmtSize(b: number) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1024).toFixed(1) + ' KB'; }

export default function App() {
  const [user, setUser] = useState(DEFAULT_USER);
  const [token, setToken] = useState(DEFAULT_PASS);
  const [phase, setPhase] = useState<'loading' | 'login' | 'panel'>('loading');
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function api(path: string, opts: any = {}, u = user, t = token) {
    let r: Response;
    try {
      r = await fetch(BASE + path, {
        ...opts,
        headers: {
          Authorization: `Bearer ${t.trim()}`,
          'X-Admin-User': encodeURIComponent(u.trim()),
          ...(opts.headers || {}),
        },
      });
    } catch {
      throw new Error('به سرور وصل نشد. برنامه Termux را باز کنید و مطمئن شوید سرور روشن است.');
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || `خطا ${r.status}`);
    return j;
  }

  const tryLogin = useCallback(async (u: string, t: string, save: boolean) => {
    setErr('');
    try {
      const st = await api('/api/status', {}, u, t);
      if (save) {
        await SecureStore.setItemAsync('user', u.trim());
        await SecureStore.setItemAsync('token', t.trim());
      }
      setStatus(st); setPhase('panel');
    } catch (e: any) {
      setErr(e.message || 'ورود ناموفق بود'); setPhase('login');
    }
  }, []);

  useEffect(() => {
    (async () => {
      let u = DEFAULT_USER, t = DEFAULT_PASS;
      try {
        u = (await SecureStore.getItemAsync('user')) || DEFAULT_USER;
        t = (await SecureStore.getItemAsync('token')) || DEFAULT_PASS;
      } catch {}
      setUser(u); setToken(t);
      tryLogin(u, t, false);
    })();
  }, []);

  async function refresh() {
    setRefreshing(true);
    try { setStatus(await api('/api/status')); } catch (e: any) { Alert.alert('خطا', e.message); }
    setRefreshing(false);
  }

  async function logout() {
    try { await SecureStore.deleteItemAsync('token'); } catch {}
    setToken(''); setStatus(null); setErr(''); setPhase('login');
  }

  async function pick() {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
               'application/vnd.ms-excel', 'application/octet-stream'],
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets?.length) return;
      const a = r.assets[0];
      if (!/\.xlsx?$/i.test(a.name)) return Alert.alert('فرمت نامعتبر', 'فایل xls یا xlsx انتخاب کنید');
      setBusy(true);
      const fd = new FormData();
      fd.append('name', a.name);
      fd.append('file', { uri: a.uri, name: a.name, type: a.mimeType || 'application/octet-stream' } as any);
      await api('/api/upload', { method: 'POST', body: fd });
      setStatus(await api('/api/status'));
      Alert.alert('انجام شد ✅', 'فایل روی سرور ذخیره و فعال شد');
    } catch (e: any) {
      Alert.alert('خطا', e.message || 'بارگذاری انجام نشد');
    } finally { setBusy(false); }
  }

  function remove() {
    Alert.alert('حذف فایل', 'فایل فعال حذف شود؟ یک نسخه پشتیبان روی سرور می‌ماند.', [
      { text: 'انصراف', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: async () => {
          try { setBusy(true); await api('/api/file', { method: 'DELETE' }); setStatus(await api('/api/status')); }
          catch (e: any) { Alert.alert('خطا', e.message); }
          finally { setBusy(false); }
        },
      },
    ]);
  }

  if (phase === 'loading') {
    return (
      <View style={[s.center, { backgroundColor: C.primary }]}>
        <StatusBar backgroundColor={C.primary} barStyle="light-content" />
        <Text style={s.logo}>🏦</Text>
        <Text style={[s.h1, { textAlign: 'center' }]}>پنل مدیریت وام</Text>
        <ActivityIndicator color="#fff" style={{ marginTop: 24 }} />
      </View>
    );
  }

  if (phase === 'login') {
    return (
      <SafeAreaView style={[s.safe, { backgroundColor: C.primary }]}>
        <StatusBar backgroundColor={C.primary} barStyle="light-content" />
        <ScrollView contentContainerStyle={s.loginWrap} keyboardShouldPersistTaps="handled">
          <Text style={s.logo}>🏦</Text>
          <Text style={[s.h1, { textAlign: 'center' }]}>پنل مدیریت وام</Text>
          <Text style={[s.sub, { textAlign: 'center', marginBottom: 26 }]}>ورود مدیر</Text>
          <View style={s.loginCard}>
            {err ? <View style={s.errBox}><Text style={s.errText}>{err}</Text></View> : null}
            <Text style={s.label}>نام کاربری</Text>
            <TextInput style={s.input} value={user} onChangeText={setUser}
              autoCapitalize="none" autoCorrect={false} />
            <Text style={s.label}>رمز عبور</Text>
            <TextInput style={s.input} value={token} onChangeText={setToken} secureTextEntry
              autoCapitalize="none" autoCorrect={false} />
            <TouchableOpacity style={s.primary} activeOpacity={0.85}
              onPress={() => { setPhase('loading'); tryLogin(user, token, true); }}>
              <Text style={s.primaryText}>ورود</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const st = status!;
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar backgroundColor={C.primary} barStyle="light-content" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 30 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[C.primary]} />}>
        <View style={s.header}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.h1}>پنل مدیریت وام</Text>
              <Text style={s.sub}>مدیریت فایل اطلاعات وام</Text>
            </View>
            <TouchableOpacity onPress={logout} style={s.logoutBtn}><Text style={s.logoutText}>خروج</Text></TouchableOpacity>
          </View>
          <View style={s.chip}><View style={s.dot} /><Text style={s.chipText}>سرور متصل است</Text></View>
        </View>

        <View style={s.body}>
          <View style={s.stats}>
            <Stat n={st.people} label="شماره ثبت‌شده" />
            <Stat n={st.verifiedUsers} label="کاربر تاییدشده" />
            <Stat n={st.sheets.length} label="برگه" />
          </View>

          <View style={s.card}>
            <Text style={s.heading}>فایل اکسل فعال</Text>
            {st.hasFile ? (
              <>
                <View style={s.fileRow}>
                  <View style={s.fileIcon}><Text style={s.fileIconText}>XLS</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.filename} numberOfLines={1}>{st.name}</Text>
                    <Text style={s.muted}>{fmtSize(st.size)}{st.uploadedAt ? '  ·  ' + fmtDate(st.uploadedAt) : ''}</Text>
                  </View>
                  <View style={s.activeTag}><Text style={s.activeTagText}>فعال</Text></View>
                </View>
                <View style={s.line} />
                <Text style={s.subheading}>برگه‌های فایل</Text>
                {st.sheets.map((x, i) => (
                  <View style={s.sheetRow} key={i}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.filename}>{x.name}</Text>
                      <Text style={s.muted}>{x.rows} ردیف · {x.cols} ستون</Text>
                    </View>
                    <View style={[s.badge, { backgroundColor: x.hasPhoneColumn ? C.okBg : C.warnBg }]}>
                      <Text style={{ fontSize: 11, color: x.hasPhoneColumn ? C.ok : C.warn, fontWeight: '700' }}>
                        {x.hasPhoneColumn ? 'ستون شماره دارد' : 'بدون ستون شماره'}
                      </Text>
                    </View>
                  </View>
                ))}
              </>
            ) : (
              <View style={s.empty}>
                <Text style={{ fontSize: 46 }}>📂</Text>
                <Text style={[s.filename, { marginTop: 10, textAlign: 'center' }]}>هنوز فایلی بارگذاری نشده</Text>
                <Text style={[s.muted, { textAlign: 'center' }]}>تا فایل نباشد، ربات اطلاعاتی نشان نمی‌دهد.</Text>
              </View>
            )}

            <TouchableOpacity style={s.primary} onPress={pick} disabled={busy} activeOpacity={0.85}>
              {busy ? <ActivityIndicator color="#fff" /> :
                <Text style={s.primaryText}>{st.hasFile ? '⬆  جایگزینی فایل اکسل' : '⬆  بارگذاری فایل اکسل'}</Text>}
            </TouchableOpacity>
            {st.hasFile ? (
              <TouchableOpacity style={s.deleteBtn} onPress={remove} disabled={busy} activeOpacity={0.85}>
                <Text style={s.deleteText}>🗑  حذف فایل فعال</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={s.footer}>برای بروزرسانی، صفحه را به پایین بکشید</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statN}>{n}</Text>
      <Text style={s.statL}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { fontSize: 54, textAlign: 'center', marginBottom: 8 },
  loginWrap: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  loginCard: { backgroundColor: C.card, borderRadius: 22, padding: 20 },
  errBox: { backgroundColor: C.dangerBg, borderRadius: 12, padding: 12, marginBottom: 6 },
  errText: { color: C.danger, fontSize: 13, textAlign: 'right', lineHeight: 21 },
  label: { fontSize: 13, color: C.text, fontWeight: '700', textAlign: 'right', marginBottom: 7, marginTop: 14 },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 13, fontSize: 15, textAlign: 'left', color: C.text },

  header: { backgroundColor: C.primary, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 54, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  h1: { fontSize: 24, fontWeight: '800', color: '#fff', textAlign: 'right' },
  sub: { fontSize: 13, color: '#CDEDE9', textAlign: 'right', marginTop: 5 },
  logoutBtn: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 16, backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#5BF0A0', marginHorizontal: 6 },
  chipText: { color: '#fff', fontSize: 12 },

  body: { paddingHorizontal: 16, marginTop: -34 },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: 16, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: C.border },
  statN: { fontSize: 22, fontWeight: '800', color: C.primary },
  statL: { fontSize: 11, color: C.muted, marginTop: 4 },

  card: { backgroundColor: C.card, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: C.border },
  heading: { fontSize: 17, fontWeight: '800', color: C.text, textAlign: 'right', marginBottom: 16 },
  subheading: { fontSize: 14, fontWeight: '800', color: C.text, textAlign: 'right', marginBottom: 8 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fileIcon: { width: 50, height: 50, borderRadius: 14, backgroundColor: C.okBg, alignItems: 'center', justifyContent: 'center' },
  fileIconText: { color: C.ok, fontWeight: '900', fontSize: 13 },
  filename: { fontSize: 14, fontWeight: '700', color: C.text, textAlign: 'right' },
  muted: { fontSize: 12, color: C.muted, textAlign: 'right', marginTop: 4 },
  activeTag: { backgroundColor: C.okBg, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 14 },
  activeTagText: { color: C.ok, fontSize: 11, fontWeight: '800' },
  line: { height: 1, backgroundColor: C.border, marginVertical: 16 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F5' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  empty: { alignItems: 'center', paddingVertical: 22 },

  primary: { height: 52, backgroundColor: C.primary, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  deleteBtn: { height: 48, borderRadius: 14, backgroundColor: C.dangerBg, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  deleteText: { color: C.danger, fontWeight: '800', fontSize: 14 },
  footer: { fontSize: 11, color: C.muted, textAlign: 'center', marginTop: 16 },
});

