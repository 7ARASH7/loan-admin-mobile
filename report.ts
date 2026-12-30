// محاسبه گزارش ماهانه: عضویت از شیت اول، اقساط از شیت دوم
export type Member = { no: string; name: string; mobile: string };
export type Loan = { no: string; member: string; amount: number; dates: string[]; paid: number };
export type Data = { members: Member[]; loans: Loan[] };

const en = (v: any) => String(v ?? '').trim()
  .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

const phone = (v: any) => { const p = en(v).replace(/\D/g, ''); return p.length === 10 && p[0] === '9' ? '0' + p : p; };
const monthIndex = (d: string) => { const [y, m] = d.split('/').map(Number); return y * 12 + m; };

// rows = ردیف‌های هر شیت، ردیف اول عنوان ستون‌ها
export function parseSheets(a: any[][], b: any[][]): Data {
  const col = (rows: any[][], title: string) => {
    const i = (rows[0] || []).findIndex(h => String(h ?? '').includes(title));
    if (i < 0) throw new Error(`ستون «${title}» در فایل پیدا نشد`);
    return i;
  };
  const [aNo, aName, aTel] = [col(a, 'شماره اعضا'), a[0].findIndex(h => String(h).trim() === 'اعضا'), col(a, 'موبایل')];
  if (aName < 0) throw new Error('ستون «اعضا» در فایل پیدا نشد');
  const [bNo, bMem, bDate, bAmt] = [col(b, 'شماره وام'), col(b, 'شماره عضویت'), col(b, 'تاریخ پرداخت'), col(b, 'مبلغ وام')];
  const inst = b[0].map((h, i) => (String(h ?? '').trim().startsWith('قسط') ? i : -1)).filter(i => i >= 0);
  const members = a.slice(1).filter(r => en(r[aNo])).map(r => ({ no: en(r[aNo]), name: String(r[aName] ?? '').trim(), mobile: phone(r[aTel]) }));
  const loans = b.slice(1).filter(r => en(r[bMem]) && en(r[bDate])).map(r => {
    const paid = inst.map(i => en(r[i])).filter(Boolean);
    return { no: en(r[bNo]), member: en(r[bMem]), amount: Number(en(r[bAmt]).replace(/,/g, '')) || 0, paid: paid.length, dates: [en(r[bDate]), ...paid] };
  });
  return { members, loans };
}

export function buildReport(data: Data, year: number, month: number, fee: number) {
  const groups = new Map<string, any>();
  const keyOf = new Map<string, string>();
  for (const m of data.members) {
    const key = m.mobile || 'm' + m.no;
    keyOf.set(m.no, key);
    if (!groups.has(key)) groups.set(key, { leader: m.no, name: m.name, mobile: m.mobile, members: [], share: 0, installments: 0, total: 0, loans: [] });
    const g = groups.get(key);
    g.members.push(m.no);
    g.share += fee;
  }
  const unknown: string[] = [];
  for (const l of data.loans) {
    const g = groups.get(keyOf.get(l.member) ?? '');
    if (!g) { unknown.push(l.member); continue; }
    const last = l.dates[l.dates.length - 1];
    const owed = Math.min(12 - l.paid, Math.max(0, year * 12 + month - monthIndex(last)));
    if (owed <= 0) continue;
    const due = (owed * l.amount) / 12;
    g.installments += due;
    g.loans.push({ no: l.no, member: l.member, paid: l.paid, total: 12, owed, installment: l.amount / 12, due });
  }
  const list = [...groups.values()];
  list.forEach(g => (g.total = g.share + g.installments));
  const sum = (k: string) => list.reduce((t, g) => t + g[k], 0);
  return {
    year, month, fee, groups: list,
    totals: { share: sum('share'), installments: sum('installments'), total: sum('total') },
    warnings: { noMobileMembers: data.members.filter(m => !m.mobile).length, unknown },
  };
}

// تاریخ امروز به شمسی
export function jalaliNow(d = new Date()) {
  const gy = d.getFullYear(), gm = d.getMonth() + 1, gd = d.getDate();
  const before = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const y2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((y2 + 3) / 4) - Math.floor((y2 + 99) / 100) + Math.floor((y2 + 399) / 400) + gd + before[gm - 1];
  let year = -1595 + 33 * Math.floor(days / 12053); days %= 12053;
  year += 4 * Math.floor(days / 1461); days %= 1461;
  if (days > 365) { year += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  return days < 186
    ? { year, month: 1 + Math.floor(days / 31), day: 1 + (days % 31) }
    : { year, month: 7 + Math.floor((days - 186) / 30), day: 1 + ((days - 186) % 30) };
}

// ثبت پرداخت: قسط‌های سررسیدشده هر وام با تاریخ امروز در ستون‌های خالی بعدی ثبت می‌شود
export function payAll(data: Data, d = new Date()) {
  const t = jalaliNow(d);
  const today = `${t.year}/${String(t.month).padStart(2, '0')}/${String(t.day).padStart(2, '0')}`;
  let count = 0;
  const loans = data.loans.map(l => {
    const last = l.dates[l.dates.length - 1];
    // هر وام تسویه‌نشده حداقل یک قسط؛ اگر امروز ثبت شده باشد دوباره ثبت نمی‌شود
    const owed = last === today ? 0 : Math.min(12 - l.paid, Math.max(1, t.year * 12 + t.month - monthIndex(last)));
    if (owed <= 0) return l;
    count++;
    return { ...l, paid: l.paid + owed, dates: [...l.dates, ...Array(owed).fill(today)] };
  });
  return { data: { ...data, loans }, count, today };
}
