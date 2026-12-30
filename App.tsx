import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, I18nManager, RefreshControl, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as SecureStore from 'expo-secure-store';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import * as XLSX from 'xlsx';
import { parseSheets, buildReport, jalaliNow, payAll, Data } from './report';

const dataFile = () => new File(Paths.document, 'loan-data.json');
const backupFile = () => new File(Paths.document, 'loan-data.backup.json');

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
  const [tab, setTab] = useState<'files' | 'report'>('files');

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
      // اول روی خود گوشی خوانده و ذخیره می‌شود
      const wb = XLSX.read(await new File(a.uri).bytes(), { type: 'array' });
      const rows = (i: number) => XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[i]], { header: 1, defval: '', raw: false });
      if (wb.SheetNames.length < 2) throw new Error('فایل باید دو شیت داشته باشد');
      const data = parseSheets(rows(0), rows(1));
      dataFile().write(JSON.stringify(data));
      if (backupFile().exists) backupFile().delete();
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
          try { setBusy(true); await api('/api/file', { method: 'DELETE' }); if (dataFile().exists) dataFile().delete(); if (backupFile().exists) backupFile().delete(); setStatus(await api('/api/status')); }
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
      <View style={s.tabbar}>
        <TouchableOpacity style={[s.tabBtn, tab === 'files' && s.tabBtnOn]} onPress={() => setTab('files')} activeOpacity={0.8}>
          <Text style={[s.tabText, tab === 'files' && s.tabActive]}>📁  فایل اکسل</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.tabBtn, tab === 'report' && s.tabBtnOn]} onPress={() => setTab('report')} activeOpacity={0.8}>
          <Text style={[s.tabText, tab === 'report' && s.tabActive]}>🧾  گزارش ماهانه</Text>
        </TouchableOpacity>
      </View>
      <View style={{ flex: 1 }}>
      {tab === 'report' ? <ReportTab /> : (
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
      )}
      </View>
    </SafeAreaView>
  );
}

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const enDigits = (t: string) => t
  .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const toRial = (toman: string) => Number(enDigits(toman).replace(/\D/g, '')) * 10; // ورودی تومان → ریال
const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

type RLoan = { no: string; member: string; paid: number; total: number; owed: number; installment: number; due: number };
type RGroup = { leader: string; name: string; mobile: string; members: string[]; share: number; installments: number; total: number; loans: RLoan[] };
type Report = {
  year: number; month: number; fee: number; groups: RGroup[];
  totals: { share: number; installments: number; total: number };
  warnings: { noMobileMembers: number; unknown: string[] };
};

const fa = (t: string | number) => String(t).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const faNum = (n: number) => (n ? fa(fmt(n)) : '—');
const escHtml = (t: string) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);

// لیست ماهانه به شکل برگه کاغذی: نام | حق عضویت | اقساط | جمع (ریال) | نحوه پرداخت | وام‌ها
function reportHtml(r: Report) {
  const rows = r.groups.map(g => `<tr>
    <td class="name">${escHtml(g.name || 'عضو ' + g.leader)}</td>
    <td>${faNum(g.share)}</td><td>${faNum(g.installments)}</td><td>${faNum(g.total)}</td><td></td><td></td></tr>`).join('');
  return `<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 12mm 8mm; }
  body { margin: 0; padding: 0; color: #111; font-family: sans-serif; }
  h1 { text-align: center; font-size: 20px; font-weight: 700; margin: 0 0 10px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #333; padding: 7px 4px; text-align: center; font-size: 12px; }
  th { background: #f0f0f0; font-weight: 700; }
  td.name { text-align: right; padding-right: 8px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  tr.sum td { font-weight: 800; background: #f0f0f0; }
</style></head><body>
<h1>${MONTHS[r.month - 1]} ماه ${fa(r.year)}</h1>
<table>
  <colgroup><col style="width:25%"/><col style="width:13%"/><col style="width:15%"/><col style="width:16%"/><col style="width:13%"/><col style="width:18%"/></colgroup>
  <thead><tr><th>نام و نام خانوادگی</th><th>حق عضویت</th><th>اقساط</th><th>جمع (ریال)</th><th>نحوه پرداخت</th><th>وام‌ها</th></tr></thead>
  <tbody>${rows}
    <tr class="sum"><td class="name">جمع</td><td>${faNum(r.totals.share)}</td><td>${faNum(r.totals.installments)}</td><td>${faNum(r.totals.total)}</td><td></td><td></td></tr>
  </tbody>
</table></body></html>`;
}

function ReportTab() {
  const [rep, setRep] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [feeText, setFeeText] = useState('');
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  async function exportPdf() {
    if (!rep) return;
    setPdfBusy(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: reportHtml(rep), width: 595, height: 842 });
      if (await Sharing.isAvailableAsync())
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'لیست ماهانه', UTI: 'com.adobe.pdf' });
      else Alert.alert('خطا', 'اشتراک‌گذاری فایل روی این دستگاه پشتیبانی نمی‌شود');
    } catch (e: any) { Alert.alert('خطا', e.message || 'ساخت PDF انجام نشد'); }
    setPdfBusy(false);
  }

  async function saveFee() {
    const rial = toRial(feeText);
    if (!rial) return Alert.alert('خطا', 'مبلغ حق عضویت را به تومان وارد کنید');
    setSaving(true);
    try {
      await SecureStore.setItemAsync('fee', String(rial));
      setEditing(false);
      await load(rep?.year, rep?.month);
    } catch (e: any) { Alert.alert('خطا', e.message || 'ذخیره نشد'); }
    setSaving(false);
  }

  const load = useCallback(async (y?: number, m?: number) => {
    setLoading(true); setError('');
    try {
      if (!dataFile().exists) throw new Error('فایل اکسل را یک بار از تب «فایل اکسل» انتخاب کنید.');
      const data: Data = JSON.parse(await dataFile().text());
      const now = jalaliNow();
      const fee = Number(await SecureStore.getItemAsync('fee')) || 0;
      setRep(buildReport(data, y || now.year, m || now.month, fee));
    }
    catch (e: any) { setError(e.message || 'خطا در دریافت گزارش'); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, []);

  async function writeData(text: string) {
    dataFile().write(text);
    await load(rep?.year, rep?.month);
  }

  function pay() {
    Alert.alert('ثبت پرداخت', 'برای همه وام‌های تسویه‌نشده، پرداخت با تاریخ امروز ثبت شود؟', [
      { text: 'انصراف', style: 'cancel' },
      {
        text: 'ثبت', onPress: async () => {
          try {
            const old = await dataFile().text();
            const r = payAll(JSON.parse(old));
            if (!r.count) return Alert.alert('پرداخت', 'وامی برای ثبت وجود ندارد (یا امروز قبلاً ثبت شده است)');
            backupFile().write(old);
            await writeData(JSON.stringify(r.data));
            Alert.alert('انجام شد ✅', `${r.count} وام با تاریخ ${r.today} ثبت شد`);
          } catch (e: any) { Alert.alert('خطا', e.message || 'ثبت نشد'); }
        },
      },
    ]);
  }

  function undo() {
    Alert.alert('برگرداندن', 'آخرین ثبت پرداخت لغو شود؟', [
      { text: 'انصراف', style: 'cancel' },
      {
        text: 'لغو پرداخت', style: 'destructive', onPress: async () => {
          try {
            await writeData(await backupFile().text());
            backupFile().delete();
          } catch (e: any) { Alert.alert('خطا', e.message || 'انجام نشد'); }
        },
      },
    ]);
  }

  function step(d: number) {
    if (!rep) return;
    let y = rep.year, m = rep.month + d;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    load(y, m);
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 30 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(rep?.year, rep?.month)} colors={[C.primary]} />}>
      <View style={[s.header, { paddingBottom: 54 }]}>
        <Text style={s.h1}>گزارش ماهانه</Text>
        <Text style={s.sub}>مجموع اقساط و حق عضویت هر گروه</Text>
        <View style={s.monthRow}>
          <TouchableOpacity style={s.monthBtn} onPress={() => step(-1)} disabled={!rep || loading}><Text style={s.monthBtnText}>›</Text></TouchableOpacity>
          <Text style={s.monthTitle}>{rep ? `${MONTHS[rep.month - 1]} ${rep.year}` : '...'}</Text>
          <TouchableOpacity style={s.monthBtn} onPress={() => step(1)} disabled={!rep || loading}><Text style={s.monthBtnText}>‹</Text></TouchableOpacity>
        </View>
      </View>

      <View style={s.body}>
        {loading && !rep ? <ActivityIndicator color={C.primary} style={{ marginTop: 40 }} /> : null}
        {error ? <View style={[s.card, { backgroundColor: C.dangerBg }]}><Text style={s.errText}>{error}</Text></View> : null}
        {rep ? (
          <>
            <View style={s.feeCard}>
              {editing ? (
                <>
                  <TextInput style={[s.input, { flex: 1 }]} value={feeText} onChangeText={setFeeText}
                    keyboardType="number-pad" placeholder="مبلغ به تومان" />
                  <TouchableOpacity style={s.feeSave} onPress={saveFee} disabled={saving}>
                    {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.feeSaveText}>ذخیره</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setEditing(false)} style={{ padding: 8 }}><Text style={s.gLab}>انصراف</Text></TouchableOpacity>
                </>
              ) : (
                <>
                  <View style={{ flex: 1 }}>
                    <Text style={s.gLab}>حق عضویت هر عضو</Text>
                    <Text style={[s.gVal, { fontSize: 15, marginTop: 3, textAlign: 'right' }]}>{fmt(rep.fee / 10)} تومان</Text>
                    <Text style={[s.gLab, { textAlign: 'right' }]}>معادل {fmt(rep.fee)} ریال</Text>
                  </View>
                  <TouchableOpacity style={s.feeEdit} onPress={() => { setFeeText(String(Math.round(rep.fee / 10))); setEditing(true); }}>
                    <Text style={s.feeEditText}>✏️ ویرایش</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>

            <View style={s.stats}>
              <View style={s.stat}><Text style={s.statSmall}>{fmt(rep.totals.share)}</Text><Text style={s.statL}>جمع حق عضویت</Text></View>
              <View style={s.stat}><Text style={s.statSmall}>{fmt(rep.totals.installments)}</Text><Text style={s.statL}>اقساط</Text></View>
              <View style={s.stat}><Text style={[s.statSmall, { color: C.dark }]}>{fmt(rep.totals.total)}</Text><Text style={s.statL}>جمع کل (ریال)</Text></View>
            </View>

            <TouchableOpacity style={[s.primary, { marginTop: 0, marginBottom: 12, backgroundColor: C.ok }]} activeOpacity={0.85} onPress={pay} disabled={loading}>
              <Text style={s.primaryText}>✅  پرداخت</Text>
            </TouchableOpacity>
            {backupFile().exists ? (
              <TouchableOpacity style={[s.deleteBtn, { marginTop: 0, marginBottom: 12 }]} onPress={undo} disabled={loading}>
                <Text style={s.deleteText}>↩  لغو آخرین پرداخت</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity style={[s.primary, { marginTop: 0, marginBottom: 12 }]} activeOpacity={0.85} onPress={exportPdf} disabled={pdfBusy}>
              {pdfBusy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>📄  ساخت و ارسال لیست (PDF)</Text>}
            </TouchableOpacity>

            {rep.warnings.noMobileMembers > 0 || rep.warnings.unknown.length > 0 ? (
              <View style={[s.card, { backgroundColor: C.warnBg, marginBottom: 12 }]}>
                {rep.warnings.noMobileMembers > 0 ? <Text style={s.warnText}>⚠️ برای {rep.warnings.noMobileMembers} عضو شماره موبایل ثبت نشده؛ هرکدام جداگانه حساب شده‌اند.</Text> : null}
                {rep.warnings.unknown.length > 0 ? <Text style={s.warnText}>⚠️ وام عضو(های) {rep.warnings.unknown.join('، ')} حساب نشد، چون در شیت اعضا نیستند.</Text> : null}
              </View>
            ) : null}

            {rep.groups.map(g => (
              <View style={s.gCard} key={g.leader}>
                <View style={s.gTop}>
                  <Text style={s.gName} numberOfLines={1}>{g.name || `عضو ${g.leader}`}</Text>
                  <Text style={s.gMeta}>{g.members.length} عضو{g.mobile ? '' : ' · بدون موبایل'}</Text>
                </View>
                <View style={s.gNums}>
                  <View style={s.gCell}><Text style={s.gVal}>{fmt(g.share)}</Text><Text style={s.gLab}>حق عضویت</Text></View>
                  <View style={s.gCell}><Text style={s.gVal}>{fmt(g.installments)}</Text><Text style={s.gLab}>اقساط</Text></View>
                  <View style={s.gCell}><Text style={[s.gVal, { color: C.primary }]}>{fmt(g.total)}</Text><Text style={s.gLab}>جمع</Text></View>
                </View>
                {g.loans.length ? (
                  <Text style={s.gLoans}>
                    {g.loans.map(l => `وام ${l.no} (عضو ${l.member}): ${l.owed} قسط`).join('  ·  ')}
                  </Text>
                ) : null}
              </View>
            ))}

          </>
        ) : null}
      </View>
    </ScrollView>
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
  tabbar: { flexDirection: 'row', gap: 8, backgroundColor: C.primary, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
  tabBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 14 },
  tabBtnOn: { backgroundColor: 'rgba(255,255,255,0.22)' },
  tabText: { fontSize: 13, color: '#CDEDE9', fontWeight: '700' },
  tabActive: { color: '#fff' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 16, padding: 6 },
  monthBtn: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  monthBtnText: { color: '#fff', fontSize: 26, fontWeight: '800' },
  monthTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  statSmall: { fontSize: 13, fontWeight: '800', color: C.primary },
  errText: { color: C.danger, fontSize: 13, textAlign: 'right', lineHeight: 21 },
  warnText: { color: C.warn, fontSize: 12, textAlign: 'right', lineHeight: 20, marginBottom: 4 },
  gCard: { backgroundColor: C.card, borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  gTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gName: { flex: 1, fontSize: 15, fontWeight: '800', color: C.text, textAlign: 'right' },
  gMeta: { fontSize: 11, color: C.muted, marginHorizontal: 8 },
  gNums: { flexDirection: 'row', marginTop: 12, backgroundColor: C.bg, borderRadius: 12, paddingVertical: 10 },
  gCell: { flex: 1, alignItems: 'center' },
  gVal: { fontSize: 13, fontWeight: '800', color: C.text },
  gLab: { fontSize: 10, color: C.muted, marginTop: 3 },
  feeCard: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  feeEdit: { backgroundColor: C.light, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  feeEditText: { color: C.primary, fontWeight: '800', fontSize: 12 },
  feeSave: { backgroundColor: C.primary, paddingHorizontal: 16, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  feeSaveText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  gLoans: { fontSize: 11, color: C.muted, textAlign: 'right', marginTop: 10, lineHeight: 19 },
});
