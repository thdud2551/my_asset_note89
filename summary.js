// =========================================================
// [4. 지출 분석] 전용 모듈 (소비기준 할부 월분할 · 고정비 포함 이체 · 저축 달성 · 소비 페이스 · 고액 TOP5 · 카드실적 월간 전용)
// =========================================================
const DONUT_PALETTE = [
    '#FF8787', '#FFD43B', '#74C0FC', '#63E6BE', '#B197FC',
    '#FFA94D', '#F783AC', '#A9E34B', '#66D9E8', '#CED4DA'
];

let sum3Year = todayObj.getFullYear();
let sum3Month = todayObj.getMonth() + 1;
let sum3Mode = 'month';      // 'month' | 'year'
let sum3Basis = 'consume';   // 'consume' | 'cashflow'
let sum3Nature = 'all';      // 'all' | 'fixed' | 'variable'
let sum3ExpandedCats = {};
let sum3TrendMain = '';
let sum3TrendSub = '전체';
let sum3InsightTab = 'pace'; // 'pace' | 'top5'

function formatGraphManWon(amt) {
    if (!amt || amt <= 0) return '0';
    const val = Math.round(amt / 1000) / 10;
    return `${val.toFixed(1)}만`;
}

// 지출형 거래 또는 '지출 분석(고정비)에 포함' 체크된 정기 이체·저축 거래인지 판별
function isTxIncludedInSummaryExpense(t) {
    if (!t) return false;
    if (getTypeBehavior(t.type) === 'expense') return true;
    if (typeof t.includeInExpense === 'boolean') return t.includeInExpense;
    if (t.autoTransferId && Array.isArray(db.autoTransfers)) {
        const at = db.autoTransfers.find(a => a.id === t.autoTransferId);
        if (at && at.includeInExpense) return true;
    }
    return false;
}

function getSum3FirstRecordYM(nowYM) {
    let minYM = null;
    (db.transactions || []).forEach(t => {
        if (t.date && t.date.length >= 7) {
            const ym = t.date.slice(0, 7);
            if (!minYM || ym < minYM) minYM = ym;
        }
    });
    (db.cardEvents || []).forEach(ev => {
        if (ev.date && ev.date.length >= 7) {
            const ym = ev.date.slice(0, 7);
            if (!minYM || ym < minYM) minYM = ym;
        }
    });
    if (!minYM || minYM > nowYM) return nowYM;
    return minYM;
}

function changeSum3Period(delta) {
    if (sum3Mode === 'year') sum3Year += delta;
    else {
        const next = addMonthToYM(sum3Year, sum3Month, delta);
        sum3Year = next.y; sum3Month = next.m;
    }
    renderTab3();
}

function goSum3Today() {
    const now = new Date();
    sum3Year = now.getFullYear(); sum3Month = now.getMonth() + 1;
    renderTab3();
}

function setSum3Mode(mode) {
    sum3Mode = mode;
    const activeCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-amber-300 bg-amber-100 text-amber-900 shadow-sm whitespace-nowrap transition sum3-pill-active-amber";
    const inactiveCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    document.getElementById('sum3ModeMonth').className = mode === 'month' ? activeCls : inactiveCls;
    document.getElementById('sum3ModeYear').className = mode === 'year' ? activeCls : inactiveCls;
    document.getElementById('sum3TodayBtn').textContent = mode === 'year' ? '올해' : '이번 달';
    renderTab3();
}

function setSum3Basis(basis) {
    sum3Basis = basis;
    const activeCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-pink-300 bg-pink-100 text-pink-900 shadow-sm whitespace-nowrap transition sum3-pill-active-pink";
    const inactiveCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    document.getElementById('sum3BasisConsume').className = basis === 'consume' ? activeCls : inactiveCls;
    document.getElementById('sum3BasisCashflow').className = basis === 'cashflow' ? activeCls : inactiveCls;
    renderTab3();
}

function setSum3Nature(nature) {
    sum3Nature = nature;
    const activeCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-blue-300 bg-blue-100 text-blue-900 shadow-sm whitespace-nowrap transition sum3-pill-active-blue";
    const inactiveCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    ['all', 'fixed', 'variable'].forEach(n => {
        const el = document.getElementById('sum3Nature_' + n);
        if (!el) return;
        el.className = (n === nature) ? activeCls : inactiveCls;
    });
    renderTab3();
}

function updateSum3InsightTabUI() {
    const activeCls = "px-3 py-1 text-xs font-bold rounded-full border border-pink-300 bg-pink-100 text-pink-900 shadow-sm whitespace-nowrap transition sum3-pill-active-pink";
    const inactiveCls = "px-3 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    const paceBtn = document.getElementById('sum3InsightTab_pace');
    const top5Btn = document.getElementById('sum3InsightTab_top5');
    const pacePanel = document.getElementById('sum3PacePanel');
    const top5Panel = document.getElementById('sum3Top5Panel');
    const metaEl = document.getElementById('sum3InsightMeta');

    if (paceBtn) paceBtn.className = (sum3InsightTab === 'pace') ? activeCls : inactiveCls;
    if (top5Btn) top5Btn.className = (sum3InsightTab === 'top5') ? activeCls : inactiveCls;
    if (pacePanel) pacePanel.classList.toggle('hidden', sum3InsightTab !== 'pace');
    if (top5Panel) top5Panel.classList.toggle('hidden', sum3InsightTab !== 'top5');

    if (metaEl) {
        const natureLabelMap = { all: '전체', fixed: '고정비', variable: '변동비' };
        const natureLabel = natureLabelMap[sum3Nature] || '전체';
        metaEl.textContent = (sum3InsightTab === 'pace')
            ? `소비 기준 고정 · ${natureLabel}`
            : `${sum3Basis === 'consume' ? '소비' : '결제·출금'} · ${natureLabel} · 상위 5건`;
    }
}

function setSum3InsightTab(tab) {
    sum3InsightTab = (tab === 'top5') ? 'top5' : 'pace';
    updateSum3InsightTabUI();
}

function filterItemsByNature(items, nature) {
    if (nature === 'fixed') return items.filter(x => x.isFixed);
    if (nature === 'variable') return items.filter(x => !x.isFixed);
    return items;
}

function getSpendItemsForMonth(year, month, basis) {
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
    const creditCardIds = new Set(db.assets.filter(a => a.group === 'card' && a.type === '신용카드').map(a => a.id));
    const items = [];

    if (basis === 'consume') {
        db.transactions.forEach(t => {
            if (!matchesGlobalUser(t.user)) return;
            if (!isTxIncludedInSummaryExpense(t)) return;
            if (!t.date || t.date.length < 7) return;

            const totalAmt = Number(t.amount) || 0;
            if (totalAmt <= 0) return;

            const months = Number(t.installmentMonths) || 1;
            const mId = resolveToAssetId(t.method);
            const isFixed = !!t.fromAutoTransfer || (getTypeBehavior(t.type) !== 'expense');

            if (months > 1) {
                // 소비 기준에서도 할부는 결제 월부터 N개월간 월 분할 금액으로 집계
                const [txY, txM, txD] = t.date.split('-').map(Number);
                const diff = (year - txY) * 12 + (month - txM);
                if (diff >= 0 && diff < months) {
                    const idx = diff + 1;
                    const base = Math.floor(totalAmt / months);
                    const rem = totalAmt - (base * months);
                    const monthlyAmt = (idx === 1) ? (base + rem) : base;
                    const dispDate = (diff === 0) ? t.date : makeClampedDate(txY, txM, diff, txD);
                    items.push({
                        date: dispDate,
                        memo: t.memo || '',
                        user: t.user || '',
                        txId: t.id,
                        instIndex: idx,
                        instMonths: months,
                        totalAmount: totalAmt,
                        amount: monthlyAmt,
                        catMain: t.catMain || '미분류',
                        catSub: t.catSub || '',
                        methodId: mId,
                        method: getAssetLabel(mId),
                        isFixed
                    });
                }
            } else {
                if (t.date < monthStart || t.date > monthEnd) return;
                items.push({
                    date: t.date,
                    memo: t.memo || '',
                    user: t.user || '',
                    txId: t.id,
                    instIndex: 1,
                    instMonths: 1,
                    totalAmount: totalAmt,
                    amount: totalAmt,
                    catMain: t.catMain || '미분류',
                    catSub: t.catSub || '',
                    methodId: mId,
                    method: getAssetLabel(mId),
                    isFixed
                });
            }
        });
    } else {
        db.transactions.forEach(t => {
            if (!matchesGlobalUser(t.user)) return;
            if (!isTxIncludedInSummaryExpense(t)) return;
            const mId = resolveToAssetId(t.method);
            if (creditCardIds.has(mId)) return;
            if (t.date < monthStart || t.date > monthEnd) return;
            const amt = Number(t.amount) || 0;
            items.push({
                date: t.date,
                memo: t.memo || '',
                user: t.user || '',
                txId: t.id,
                instIndex: 1,
                instMonths: 1,
                totalAmount: amt,
                amount: amt,
                catMain: t.catMain || '미분류',
                catSub: t.catSub || '',
                methodId: mId,
                method: getAssetLabel(mId),
                isFixed: !!t.fromAutoTransfer || (getTypeBehavior(t.type) !== 'expense')
            });
        });

        db.assets.filter(a => a.group === 'card' && a.type === '신용카드').forEach(card => {
            const bill = computeCardBillForMonth(card, year, month, true);
            bill.items.forEach(bi => {
                const orig = db.transactions.find(t => t.id === bi.txId);
                items.push({
                    date: bi.date || bill.payDate,
                    memo: bi.memo || '',
                    user: bi.user || '',
                    txId: bi.txId,
                    instIndex: Number(bi.installmentIndex) || 1,
                    instMonths: Number(bi.installmentMonths) || 1,
                    totalAmount: Number(bi.totalAmount) || Number(bi.billAmount) || 0,
                    amount: Number(bi.billAmount) || 0,
                    catMain: bi.catMain || '미분류',
                    catSub: bi.catSub || '',
                    methodId: card.id,
                    method: getAssetLabel(card.id),
                    isFixed: !!(orig && orig.fromAutoTransfer)
                });
            });
        });
    }
    return items;
}

function getSpendItemsForPeriod(year, month, mode, basis) {
    if (mode === 'month') return getSpendItemsForMonth(year, month, basis);
    let all = [];
    for (let m = 1; m <= 12; m++) all = all.concat(getSpendItemsForMonth(year, m, basis));
    return all;
}

function getEffectiveBudgetForMonth(year, month) {
    const ym = formatYM(year, month);
    const override = db.monthlyBudgets && db.monthlyBudgets[ym];
    if (override && typeof override.amount === 'number') {
        return { amount: override.amount, memo: override.memo || '', isCustom: true };
    }
    return { amount: Number(db.config.monthlyBudget) || 0, memo: '', isCustom: false };
}

function getEffectiveSavingsGoalForMonth(year, month) {
    const ym = formatYM(year, month);
    const override = db.monthlySavingsGoals && db.monthlySavingsGoals[ym];
    if (override && typeof override.amount === 'number') {
        return { amount: override.amount, memo: override.memo || '', isCustom: true };
    }
    return { amount: Number(db.config.savingsGoal) || 0, memo: '', isCustom: false };
}

function renderTab3() {
    const isYear = (sum3Mode === 'year');
    const natureLabelMap = { all: '전체', fixed: '고정비(정기)', variable: '변동비' };
    const natureLabel = natureLabelMap[sum3Nature] || '전체';

    document.getElementById('sum3PeriodTitle').textContent = isYear
        ? `${sum3Year}년 연간 지출 분석`
        : `${sum3Year}년 ${sum3Month}월 지출 분석`;
    document.getElementById('sum3TotalLabel').textContent = isYear
        ? `${sum3Year}년 ${natureLabel} 지출`
        : `이번 달 ${natureLabel} 지출`;
    document.getElementById('sum3BasisBadge').textContent = `${sum3Basis === 'consume' ? '소비(할부분할)' : '결제·출금'} · ${natureLabel}`;
    document.getElementById('sum3EditBudgetBtn').classList.toggle('hidden', isYear);

    const allItems = getSpendItemsForPeriod(sum3Year, sum3Month, sum3Mode, sum3Basis);
    const allTotal = allItems.reduce((s, x) => s + x.amount, 0);
    const items = filterItemsByNature(allItems, sum3Nature);
    const totalSpend = items.reduce((s, x) => s + x.amount, 0);

    let prevTotal = 0;
    if (isYear) {
        prevTotal = filterItemsByNature(getSpendItemsForPeriod(sum3Year - 1, 1, 'year', sum3Basis), sum3Nature).reduce((s, x) => s + x.amount, 0);
    } else {
        const prevYM = addMonthToYM(sum3Year, sum3Month, -1);
        prevTotal = filterItemsByNature(getSpendItemsForMonth(prevYM.y, prevYM.m, sum3Basis), sum3Nature).reduce((s, x) => s + x.amount, 0);
    }

    document.getElementById('sum3TotalSpend').textContent = `${totalSpend.toLocaleString()}원`;
    const diff = totalSpend - prevTotal;
    const prevLabel = isYear ? '전년 대비' : '전월 대비';
    const diffEl = document.getElementById('sum3DiffBadge');
    if (prevTotal === 0 && totalSpend === 0) diffEl.innerHTML = `<span class="text-gray-400">${prevLabel} 지출 내역 없음</span>`;
    else if (diff > 0) diffEl.innerHTML = `<span class="text-rose-500 font-bold">${prevLabel} +${diff.toLocaleString()}원 증가</span>`;
    else if (diff < 0) diffEl.innerHTML = `<span class="text-blue-600 font-bold">${prevLabel} ${diff.toLocaleString()}원 절약</span>`;
    else diffEl.innerHTML = `<span class="text-gray-500">${prevLabel} 동일</span>`;

    let budgetAmt = 0, budgetMemo = '';
    if (isYear) {
        for (let m = 1; m <= 12; m++) budgetAmt += getEffectiveBudgetForMonth(sum3Year, m).amount;
    } else {
        const bInfo = getEffectiveBudgetForMonth(sum3Year, sum3Month);
        budgetAmt = bInfo.amount;
        budgetMemo = bInfo.isCustom ? (bInfo.memo || '월별 개별 목표 적용') : '';
    }

    const pct = budgetAmt > 0 ? Math.round((totalSpend / budgetAmt) * 100) : 0;
    const remain = budgetAmt - totalSpend;
    document.getElementById('sum3BudgetPct').textContent = `${pct}%`;
    document.getElementById('sum3BudgetText').textContent = `목표 ${budgetAmt.toLocaleString()}원`;
    const barEl = document.getElementById('sum3BudgetBar');
    barEl.style.width = `${Math.min(100, pct)}%`;
    barEl.className = `h-full rounded-full transition-all ${pct > 100 ? 'bg-rose-500' : (pct >= 80 ? 'bg-orange-400' : 'bg-amber-400')}`;
    const remEl = document.getElementById('sum3BudgetRemain');
    remEl.textContent = remain >= 0 ? `남은 예산 ${remain.toLocaleString()}원` : `예산 초과 +${Math.abs(remain).toLocaleString()}원`;
    remEl.className = `font-bold ${remain >= 0 ? 'text-gray-600' : 'text-rose-600'}`;
    document.getElementById('sum3BudgetMemo').textContent = budgetMemo;

    const fixedAmt = allItems.filter(x => x.isFixed).reduce((s, x) => s + x.amount, 0);
    const varAmt = allTotal - fixedAmt;
    const fixedPct = allTotal > 0 ? Math.round((fixedAmt / allTotal) * 100) : 0;
    const varPct = allTotal > 0 ? (100 - fixedPct) : 0;
    document.getElementById('sum3FixedAmt').textContent = `${fixedAmt.toLocaleString()}원`;
    document.getElementById('sum3FixedPct').textContent = `${fixedPct}%`;
    document.getElementById('sum3VarAmt').textContent = `${varAmt.toLocaleString()}원`;
    document.getElementById('sum3VarPct').textContent = `${varPct}%`;
    document.getElementById('sum3FixedBar').style.width = `${fixedPct}%`;

    renderSum3CategoryChart(items, totalSpend);
    syncSum3CatTrendDropdowns(items);
    renderSum3CatTrendChart();
    renderSum3SavingsStatus();
    renderSum3CardPerf();
    renderSum3PaceSummary(budgetAmt);
    renderSum3Top5(items, totalSpend);
    updateSum3InsightTabUI();
    renderSum3TrendChart();
}

function renderSum3CategoryChart(items, totalSpend) {
    document.getElementById('sum3DonutCenter').textContent = `${totalSpend.toLocaleString()}원`;
    const catMap = {};
    items.forEach(it => {
        if (!catMap[it.catMain]) catMap[it.catMain] = { total: 0, subs: {} };
        catMap[it.catMain].total += it.amount;
        const subKey = it.catSub || '__NONE__';
        catMap[it.catMain].subs[subKey] = (catMap[it.catMain].subs[subKey] || 0) + it.amount;
    });

    const sorted = Object.entries(catMap).sort((a, b) => b[1].total - a[1].total);
    const donutEl = document.getElementById('sum3DonutChart');
    const listEl = document.getElementById('sum3CategoryList');

    if (sorted.length === 0 || totalSpend === 0) {
        donutEl.style.background = '#E5E7EB';
        listEl.innerHTML = `<div class="text-xs text-gray-400 py-8 text-center bg-white rounded-2xl border border-amber-100">표시할 지출 내역이 없습니다.</div>`;
        return;
    }

    let accDeg = 0;
    const stops = sorted.map(([name, obj], idx) => {
        const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
        const deg = (obj.total / totalSpend) * 360;
        const seg = `${color} ${accDeg.toFixed(1)}deg ${(accDeg + deg).toFixed(1)}deg`;
        accDeg += deg;
        return seg;
    });
    donutEl.style.background = `conic-gradient(${stops.join(', ')})`;

    listEl.innerHTML = sorted.map(([catName, obj], idx) => {
        const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
        const pct = ((obj.total / totalSpend) * 100).toFixed(1);
        const isExp = !!sum3ExpandedCats[catName];
        const escCat = catName.replace(/'/g, "\\'");

        const subHtml = isExp ? `
            <div class="mt-2 pt-2 border-t border-gray-100 space-y-1 pl-3">
                ${Object.entries(obj.subs).sort((a, b) => b[1] - a[1]).map(([subKey, subAmt]) => {
                    const subLabel = subKey === '__NONE__' ? '(소분류 없음)' : subKey;
                    const subPct = ((subAmt / obj.total) * 100).toFixed(0);
                    const escSub = subKey.replace(/'/g, "\\'");
                    const isSel = (sum3TrendMain === catName && sum3TrendSub === subKey);
                    return `<div onclick="event.stopPropagation(); selectSum3TrendCategory('${escCat}', '${escSub}')"
                        class="flex justify-between items-center text-[11px] px-1.5 py-1 rounded-lg cursor-pointer transition ${isSel ? 'bg-amber-100 text-amber-900 font-bold' : 'text-gray-600 hover:bg-amber-50'}">
                        <span>└ ${escHtml(subLabel)} <span class="text-gray-400 font-normal">(${subPct}%)</span></span>
                        <span class="font-bold text-gray-700">${subAmt.toLocaleString()}원</span>
                    </div>`;
                }).join('')}
            </div>` : '';

        return `
            <div onclick="toggleSum3Cat('${escCat}')" class="bg-white p-2.5 rounded-xl border border-amber-100 cursor-pointer hover:border-amber-300 transition">
                <div class="flex justify-between items-center text-xs">
                    <div class="flex items-center space-x-2 min-w-0">
                        <span class="w-3 h-3 rounded-full shrink-0" style="background-color:${color}"></span>
                        <span class="font-bold text-gray-800 truncate">${escHtml(catName)}</span>
                        <span class="text-[11px] text-gray-400">${pct}%</span>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="font-bold text-gray-800">${obj.total.toLocaleString()}원</span>
                        <span class="text-[10px] text-gray-400">${isExp ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${subHtml}
            </div>`;
    }).join('');
}

function toggleSum3Cat(catName) {
    sum3ExpandedCats[catName] = !sum3ExpandedCats[catName];
    sum3TrendMain = catName; sum3TrendSub = '전체';
    renderTab3();
}
function selectSum3TrendCategory(mainCat, subKey) {
    sum3TrendMain = mainCat; sum3TrendSub = subKey;
    renderTab3();
}

function getAllExpenseCategoryTree() {
    const tree = {};
    db.txTypes.filter(t => t.behavior === 'expense').forEach(t => {
        const cats = db.categories[t.name] || {};
        Object.keys(cats).forEach(m => {
            if (!tree[m]) tree[m] = new Set();
            (cats[m] || []).forEach(s => tree[m].add(s));
        });
    });
    (db.autoTransfers || []).forEach(at => {
        if (!at.includeInExpense) return;
        const m = at.catMain || '미분류';
        if (!tree[m]) tree[m] = new Set();
        if (at.catSub) tree[m].add(at.catSub);
    });
    db.transactions.forEach(t => {
        if (!isTxIncludedInSummaryExpense(t)) return;
        const m = t.catMain || '미분류';
        if (!tree[m]) tree[m] = new Set();
        if (t.catSub) tree[m].add(t.catSub);
    });
    return tree;
}

function syncSum3CatTrendDropdowns(currentItems) {
    const mainSel = document.getElementById('sum3TrendMainCat');
    const subSel = document.getElementById('sum3TrendSubCat');
    if (!mainSel || !subSel) return;

    const tree = getAllExpenseCategoryTree();
    const mains = Object.keys(tree);
    if (mains.length === 0) {
        mainSel.innerHTML = '<option value="">대분류 없음</option>';
        subSel.innerHTML = '<option value="전체">소분류 전체</option>';
        sum3TrendMain = ''; sum3TrendSub = '전체'; return;
    }

    if (!sum3TrendMain || !mains.includes(sum3TrendMain)) {
        const counts = {};
        (currentItems || []).forEach(it => { counts[it.catMain] = (counts[it.catMain] || 0) + it.amount; });
        const topMain = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
        sum3TrendMain = (topMain && mains.includes(topMain)) ? topMain : mains[0];
        sum3TrendSub = '전체';
    }

    mainSel.innerHTML = mains.map(m => `<option value="${escHtml(m)}">대분류: ${escHtml(m)}</option>`).join('');
    mainSel.value = sum3TrendMain;

    const subs = Array.from(tree[sum3TrendMain] || []);
    const hasNoneSub = db.transactions.some(t => isTxIncludedInSummaryExpense(t) && (t.catMain || '미분류') === sum3TrendMain && !t.catSub);
    let subHtml = `<option value="전체">소분류 전체 (합계)</option>` + subs.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    if (hasNoneSub) subHtml += `<option value="__NONE__">(소분류 없음)</option>`;
    subSel.innerHTML = subHtml;

    const validSubs = new Set(['전체', ...subs, ...(hasNoneSub ? ['__NONE__'] : [])]);
    if (!validSubs.has(sum3TrendSub)) sum3TrendSub = '전체';
    subSel.value = sum3TrendSub;
}

function onSum3TrendMainChange() { sum3TrendMain = document.getElementById('sum3TrendMainCat').value; sum3TrendSub = '전체'; renderTab3(); }
function onSum3TrendSubChange() { sum3TrendSub = document.getElementById('sum3TrendSubCat').value; renderTab3(); }

function renderSum3CatTrendChart() {
    const chartEl = document.getElementById('sum3CatTrendChart');
    const titleEl = document.getElementById('sum3CatTrendTitle');
    const statsEl = document.getElementById('sum3CatTrendStats');
    if (!chartEl) return;

    const isYear = (sum3Mode === 'year');
    const nowYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    const firstYM = getSum3FirstRecordYM(nowYM);
    const subLabel = sum3TrendSub === '전체' ? '전체' : (sum3TrendSub === '__NONE__' ? '소분류 없음' : sum3TrendSub);
    const targetName = sum3TrendMain ? `${sum3TrendMain}${sum3TrendSub !== '전체' ? ' > ' + subLabel : ''}` : '분류 미선택';
    titleEl.textContent = isYear ? `${sum3Year}년 [${targetName}] 추이` : `최근 6개월 [${targetName}] 추이`;

    if (!sum3TrendMain) {
        statsEl.textContent = '합계 0원 · 월평균 0원';
        chartEl.style.minWidth = '';
        chartEl.innerHTML = `<div class="col-span-6 text-xs text-gray-400 text-center py-10">선택 가능한 카테고리가 없습니다.</div>`; return;
    }

    const filterFn = (it) => {
        if (it.catMain !== sum3TrendMain) return false;
        if (sum3TrendSub === '전체') return true;
        if (sum3TrendSub === '__NONE__') return !it.catSub;
        return it.catSub === sum3TrendSub;
    };

    const points = [];
    if (isYear) {
        for (let m = 1; m <= 12; m++) {
            const ymStr = formatYM(sum3Year, m);
            const amt = filterItemsByNature(getSpendItemsForMonth(sum3Year, m, sum3Basis), sum3Nature).filter(filterFn).reduce((s, x) => s + x.amount, 0);
            const isEmpty = (ymStr < firstYM || ymStr > nowYM) && amt === 0;
            points.push({ label: `${m}월`, amt, active: (m === sum3Month && sum3Year === todayObj.getFullYear()), isEmpty });
        }
    } else {
        for (let off = -5; off <= 0; off++) {
            const ym = addMonthToYM(sum3Year, sum3Month, off);
            const ymStr = formatYM(ym.y, ym.m);
            const amt = filterItemsByNature(getSpendItemsForMonth(ym.y, ym.m, sum3Basis), sum3Nature).filter(filterFn).reduce((s, x) => s + x.amount, 0);
            const isEmpty = (ymStr < firstYM || ymStr > nowYM) && amt === 0;
            points.push({ label: `${ym.m}월`, amt, active: off === 0, isEmpty });
        }
    }

    const activePts = points.filter(p => !p.isEmpty);
    const total = points.reduce((s, p) => s + p.amt, 0);
    const avgAmt = activePts.length > 0 ? Math.round(total / activePts.length) : 0;
    statsEl.textContent = `합계 ${total.toLocaleString()}원 · 월평균 ${avgAmt.toLocaleString()}원`;
    const maxAmt = Math.max(...activePts.map(p => p.amt), 1);
    chartEl.style.gridTemplateColumns = `repeat(${points.length}, minmax(0, 1fr))`;
    chartEl.style.minWidth = isYear ? '580px' : '';

    chartEl.innerHTML = points.map(p => {
        if (p.isEmpty) {
            return `
                <div class="flex flex-col items-center justify-end h-full gap-1" title="${p.label}: 입력 내역 없음">
                    <span class="text-[10px] font-bold whitespace-nowrap text-transparent select-none">0</span>
                    <div class="w-full ${isYear ? 'max-w-[26px]' : 'max-w-[32px]'} h-32"></div>
                    <span class="text-[11px] font-bold whitespace-nowrap text-gray-300">${p.label}</span>
                </div>`;
        }
        const hPct = p.amt > 0 ? Math.max(8, Math.round((p.amt / maxAmt) * 100)) : 0;
        return `
            <div class="flex flex-col items-center justify-end h-full gap-1" title="${p.label}: ${p.amt.toLocaleString()}원">
                <span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-rose-500' : 'text-gray-500'}">${formatGraphManWon(p.amt)}</span>
                <div class="w-full ${isYear ? 'max-w-[26px]' : 'max-w-[32px]'} h-32 bg-gray-50 rounded-t-lg flex items-end overflow-hidden border border-gray-100">
                    ${hPct > 0 ? `<div class="w-full rounded-t-md transition-all ${p.active ? 'bg-pink-400' : 'bg-blue-300'}" style="height:${hPct}%"></div>` : ''}
                </div>
                <span class="text-[11px] font-bold whitespace-nowrap ${p.active ? 'text-gray-900' : 'text-gray-500'}">${p.label}</span>
            </div>`;
    }).join('');
}

// =========================================================
// 저축 달성 현황 (예·적금 & 투자 납입액 기준 · 월별 목표 수정 지원)
// =========================================================
function renderSum3SavingsStatus() {
    const bodyEl = document.getElementById('sum3SavingsBody');
    const cardEl = document.getElementById('sum3SavingsCard');
    const editBtn = document.getElementById('sum3EditSavingsBtn');
    if (!bodyEl) return;

    const isYear = (sum3Mode === 'year');
    if (editBtn) editBtn.classList.toggle('hidden', isYear);
    if (cardEl) cardEl.classList.toggle('lg:col-span-2', isYear);

    const startStr = isYear
        ? `${sum3Year}-01-01`
        : `${sum3Year}-${String(sum3Month).padStart(2, '0')}-01`;
    const endStr = isYear
        ? `${sum3Year}-12-31`
        : `${sum3Year}-${String(sum3Month).padStart(2, '0')}-${String(new Date(sum3Year, sum3Month, 0).getDate()).padStart(2, '0')}`;

    let totalIncome = 0;
    let savingAmt = 0, savingCnt = 0;
    let investAmt = 0, investCnt = 0;

    (db.transactions || []).forEach(t => {
        if (!matchesGlobalUser(t.user)) return;
        if (!t.date || t.date < startStr || t.date > endStr) return;
        const amt = Number(t.amount) || 0;
        if (amt <= 0) return;
        const b = getTypeBehavior(t.type);

        if (b === 'income') {
            totalIncome += amt;
        } else if (b === 'transfer' && !t.isPreTransfer) {
            const toAsset = findAsset(t.targetAsset);
            if (!toAsset || toAsset.group !== 'bank') return;
            if (toAsset.type === '예·적금') {
                savingAmt += amt;
                savingCnt++;
            } else if (toAsset.type === '투자') {
                investAmt += amt;
                investCnt++;
            }
        }
    });

    const totalSaved = savingAmt + investAmt;
    const consumeTotalExpense = getSpendItemsForPeriod(sum3Year, sum3Month, sum3Mode, 'consume')
        .reduce((s, x) => s + x.amount, 0);

    let goalAmt = 0, goalMemo = '';
    if (isYear) {
        for (let m = 1; m <= 12; m++) {
            goalAmt += getEffectiveSavingsGoalForMonth(sum3Year, m).amount;
        }
    } else {
        const gInfo = getEffectiveSavingsGoalForMonth(sum3Year, sum3Month);
        goalAmt = gInfo.amount;
        goalMemo = gInfo.isCustom ? (gInfo.memo || '월별 개별 목표 적용') : '';
    }

    const pct = goalAmt > 0 ? Math.round((totalSaved / goalAmt) * 100) : 0;
    const barW = Math.min(100, pct);
    const achieved = goalAmt > 0 && totalSaved >= goalAmt;
    const diffGoal = totalSaved - goalAmt;

    const statusTextHtml = goalAmt <= 0
        ? `<span class="text-gray-400">목표 저축액 미설정</span>`
        : (achieved
            ? `<span class="text-emerald-700 font-bold">${diffGoal > 0 ? `목표 달성 (+${diffGoal.toLocaleString()}원)` : '목표 달성 완료'}</span>`
            : `<span class="text-blue-700 font-bold">목표까지 ${Math.abs(diffGoal).toLocaleString()}원 남음</span>`);

    const savingRateTxt = totalIncome > 0 ? `${((totalSaved / totalIncome) * 100).toFixed(1)}%` : '-';
    const spendRateTxt = totalIncome > 0 ? `${((consumeTotalExpense / totalIncome) * 100).toFixed(1)}%` : '-';

    bodyEl.innerHTML = `
        <div class="bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-100 space-y-2">
            <div class="flex justify-between items-baseline gap-2">
                <div class="min-w-0">
                    <div class="text-[11px] font-bold text-gray-500">${isYear ? `${sum3Year}년 누적 저축·투자 납입액` : '이번 달 저축·투자 납입액'}</div>
                    <div class="text-xl font-bold text-emerald-700 mt-0.5">${totalSaved.toLocaleString()}원</div>
                </div>
                <div class="text-right shrink-0">
                    <span class="inline-block px-2 py-0.5 rounded-full text-xs font-bold ${achieved ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-50 text-blue-700'}">${goalAmt > 0 ? `${pct}%` : '-'}</span>
                    <div class="text-[11px] text-gray-500 mt-0.5">목표 ${goalAmt.toLocaleString()}원</div>
                </div>
            </div>
            <div class="w-full h-2.5 bg-white rounded-full overflow-hidden border border-emerald-100">
                <div class="h-full rounded-full transition-all ${achieved ? 'bg-emerald-500' : 'bg-blue-400'}" style="width:${barW}%"></div>
            </div>
            <div class="flex justify-between items-center gap-2 text-[11px]">
                ${statusTextHtml}
                ${goalMemo ? `<span class="text-emerald-700 truncate max-w-[160px]" title="${escHtml(goalMemo)}">${escHtml(goalMemo)}</span>` : `<span class="text-gray-400">예·적금 + 투자 납입 합계</span>`}
            </div>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                <div class="text-[10px] text-gray-500">${isYear ? '연간 총 수입' : '이번 달 수입'}</div>
                <div class="font-bold text-xs sm:text-sm text-blue-600 mt-0.5 truncate">${totalIncome.toLocaleString()}원</div>
            </div>
            <div class="bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                <div class="text-[10px] text-gray-500">수입 대비 저축률</div>
                <div class="font-bold text-xs sm:text-sm text-emerald-600 mt-0.5">${savingRateTxt}</div>
            </div>
            <div class="bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                <div class="text-[10px] text-gray-500">수입 대비 지출률</div>
                <div class="font-bold text-xs sm:text-sm text-rose-500 mt-0.5">${spendRateTxt}</div>
            </div>
        </div>

        <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="bg-blue-50/40 p-2.5 rounded-xl border border-blue-100 flex justify-between items-center gap-1.5">
                <div class="min-w-0">
                    <div class="text-[11px] font-bold text-blue-900">예·적금 납입</div>
                    <div class="text-[10px] text-gray-400">${savingCnt}건</div>
                </div>
                <span class="font-bold text-gray-800 whitespace-nowrap">${savingAmt.toLocaleString()}원</span>
            </div>
            <div class="bg-purple-50/50 p-2.5 rounded-xl border border-purple-100 flex justify-between items-center gap-1.5">
                <div class="min-w-0">
                    <div class="text-[11px] font-bold text-purple-900">투자 납입</div>
                    <div class="text-[10px] text-gray-400">${investCnt}건</div>
                </div>
                <span class="font-bold text-gray-800 whitespace-nowrap">${investAmt.toLocaleString()}원</span>
            </div>
        </div>`;
}

// =========================================================
// 소비 페이스 요약 (항상 소비 기준 고정 · 지출 성격 필터 연동)
// =========================================================
function renderSum3PaceSummary(budgetAmt) {
    const bodyEl = document.getElementById('sum3PaceBody');
    if (!bodyEl) return;

    const isYear = (sum3Mode === 'year');
    const paceItems = filterItemsByNature(
        getSpendItemsForPeriod(sum3Year, sum3Month, sum3Mode, 'consume'),
        sum3Nature
    );

    let weekdayAmt = 0, weekendAmt = 0;
    paceItems.forEach(it => {
        if (!it.date) return;
        const dow = getDowFromStr(it.date);
        if (dow === 0 || dow === 6) weekendAmt += it.amount;
        else weekdayAmt += it.amount;
    });
    const wkTotal = weekdayAmt + weekendAmt;
    const weekdayPct = wkTotal > 0 ? Math.round((weekdayAmt / wkTotal) * 100) : 0;
    const weekendPct = wkTotal > 0 ? (100 - weekdayPct) : 0;

    const tileCls = "bg-pink-50/40 p-2.5 sm:p-3 rounded-xl border border-pink-100 flex flex-col justify-between space-y-1";
    const weekdayTileHtml = `
        <div class="${tileCls}">
            <div class="text-[11px] font-bold text-gray-500">평일 vs 주말 비중</div>
            ${wkTotal > 0 ? `
                <div class="flex justify-between items-baseline text-xs font-bold">
                    <span class="text-blue-600">평일 ${weekdayPct}%</span>
                    <span class="text-rose-500">주말 ${weekendPct}%</span>
                </div>
                <div class="w-full h-1.5 bg-rose-100 rounded-full overflow-hidden flex">
                    <div class="h-full bg-blue-400 transition-all" style="width:${weekdayPct}%"></div>
                </div>
                <div class="flex justify-between text-[10px] text-gray-400">
                    <span>${formatGraphManWon(weekdayAmt)}</span>
                    <span>${formatGraphManWon(weekendAmt)}</span>
                </div>
            ` : `
                <div class="text-sm font-bold text-gray-400 py-0.5">-</div>
                <div class="text-[10px] text-gray-400">지출 내역 없음</div>
            `}
        </div>`;

    const now = new Date();
    const curY = now.getFullYear(), curM = now.getMonth() + 1, curD = now.getDate();
    const todayStr = formatYMD(now);

    if (isYear) {
        const nowYM = formatYM(curY, curM);
        const firstYM = getSum3FirstRecordYM(nowYM);
        const monthStats = [];
        for (let m = 1; m <= 12; m++) {
            const ymStr = formatYM(sum3Year, m);
            const amt = filterItemsByNature(getSpendItemsForMonth(sum3Year, m, 'consume'), sum3Nature)
                .reduce((s, x) => s + x.amount, 0);
            const isEmpty = (ymStr < firstYM || ymStr > nowYM) && amt === 0;
            monthStats.push({ m, amt, isEmpty });
        }
        const activeMonths = monthStats.filter(x => !x.isEmpty);
        const yearTotal = monthStats.reduce((s, x) => s + x.amt, 0);
        const avgMonth = activeMonths.length > 0 ? Math.round(yearTotal / activeMonths.length) : 0;
        const nonZeroMonths = monthStats.filter(x => x.amt > 0);
        const maxMonth = nonZeroMonths.length > 0
            ? nonZeroMonths.reduce((a, b) => (b.amt > a.amt ? b : a))
            : null;
        const minMonth = nonZeroMonths.length > 0
            ? nonZeroMonths.reduce((a, b) => (b.amt < a.amt ? b : a))
            : null;

        bodyEl.innerHTML = `
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">월평균 지출</div>
                <div class="text-base font-bold text-gray-800">${activeMonths.length > 0 ? `${avgMonth.toLocaleString()}원` : '-'}</div>
                <div class="text-[10px] text-gray-400 truncate">${activeMonths.length > 0 ? `집계 ${activeMonths.length}개월 평균` : '집계 내역 없음'}</div>
            </div>
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">최대 지출월</div>
                <div class="text-base font-bold text-rose-500">${maxMonth ? `${maxMonth.amt.toLocaleString()}원` : '-'}</div>
                <div class="text-[10px] text-gray-400 truncate">${maxMonth ? `${sum3Year}년 ${maxMonth.m}월` : '지출 내역 없음'}</div>
            </div>
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">최소 지출월</div>
                <div class="text-base font-bold text-blue-600">${minMonth ? `${minMonth.amt.toLocaleString()}원` : '-'}</div>
                <div class="text-[10px] text-gray-400 truncate">${minMonth ? `${sum3Year}년 ${minMonth.m}월 (지출 발생월)` : '지출 내역 없음'}</div>
            </div>
            ${weekdayTileHtml}`;
        return;
    }

    // 월간 모드
    const daysInMonth = new Date(sum3Year, sum3Month, 0).getDate();
    const isCurrentMonth = (sum3Year === curY && sum3Month === curM);
    const isFutureMonth = (sum3Year > curY || (sum3Year === curY && sum3Month > curM));
    const elapsedDays = isCurrentMonth ? curD : (isFutureMonth ? 0 : daysInMonth);

    const elapsedItems = isCurrentMonth
        ? paceItems.filter(it => it.date && it.date <= todayStr)
        : (isFutureMonth ? [] : paceItems);
    const elapsedTotal = elapsedItems.reduce((s, x) => s + x.amount, 0);
    const monthTotal = paceItems.reduce((s, x) => s + x.amount, 0);
    const dailyAvg = elapsedDays > 0 ? Math.round(elapsedTotal / elapsedDays) : 0;

    // 무지출 데이 (1일 ~ elapsedDays일 기준)
    const elapsedDaySet = new Set(elapsedItems.map(it => it.date));
    let spendDays = 0;
    const ymPrefix = `${sum3Year}-${String(sum3Month).padStart(2, '0')}-`;
    for (let d = 1; d <= elapsedDays; d++) {
        if (elapsedDaySet.has(`${ymPrefix}${String(d).padStart(2, '0')}`)) spendDays++;
    }
    const zeroSpendDays = Math.max(0, elapsedDays - spendDays);

    // 2번 타일: 이번 달은 월말 예상 지출, 지난 달은 최대 지출일
    let tile2Html = '';
    if (isCurrentMonth) {
        const projected = elapsedDays > 0 ? Math.round((elapsedTotal / elapsedDays) * daysInMonth) : 0;
        let projSub = `현재 누적 ${elapsedTotal.toLocaleString()}원`;
        let projColor = 'text-gray-800';
        if (sum3Nature === 'all' && budgetAmt > 0) {
            const diffB = budgetAmt - projected;
            if (diffB >= 0) {
                projSub = `<span class="text-blue-600 font-bold">예산 대비 ${diffB.toLocaleString()}원 여유</span>`;
            } else {
                projSub = `<span class="text-rose-500 font-bold">예산 +${Math.abs(diffB).toLocaleString()}원 초과 예상</span>`;
                projColor = 'text-rose-500';
            }
        }
        tile2Html = `
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">월말 예상 지출</div>
                <div class="text-base font-bold ${projColor}">${projected.toLocaleString()}원</div>
                <div class="text-[10px] text-gray-400 truncate">${projSub}</div>
            </div>`;
    } else if (!isFutureMonth) {
        const daySumMap = {};
        paceItems.forEach(it => {
            if (!it.date) return;
            if (!daySumMap[it.date]) daySumMap[it.date] = { date: it.date, amt: 0, cnt: 0 };
            daySumMap[it.date].amt += it.amount;
            daySumMap[it.date].cnt++;
        });
        const maxDay = Object.values(daySumMap).sort((a, b) => b.amt - a.amt)[0] || null;
        const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
        const maxDaySub = maxDay
            ? `${Number(maxDay.date.slice(5, 7))}/${Number(maxDay.date.slice(8, 10))} (${dowNames[getDowFromStr(maxDay.date)]}) · ${maxDay.cnt}건`
            : '지출 내역 없음';
        tile2Html = `
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">최대 지출일</div>
                <div class="text-base font-bold text-rose-500">${maxDay ? `${maxDay.amt.toLocaleString()}원` : '-'}</div>
                <div class="text-[10px] text-gray-400 truncate">${maxDaySub}</div>
            </div>`;
    } else {
        tile2Html = `
            <div class="${tileCls}">
                <div class="text-[11px] font-bold text-gray-500">예정 지출 합계</div>
                <div class="text-base font-bold text-gray-700">${monthTotal.toLocaleString()}원</div>
                <div class="text-[10px] text-gray-400 truncate">${paceItems.length}건 등록됨</div>
            </div>`;
    }

    bodyEl.innerHTML = `
        <div class="${tileCls}">
            <div class="text-[11px] font-bold text-gray-500">일평균 지출</div>
            <div class="text-base font-bold text-gray-800">${elapsedDays > 0 ? `${dailyAvg.toLocaleString()}원` : '-'}</div>
            <div class="text-[10px] text-gray-400 truncate">${isCurrentMonth ? `오늘까지 ${elapsedDays}일 기준` : (isFutureMonth ? '아직 시작 전' : `${daysInMonth}일 전체 평균`)}</div>
        </div>
        ${tile2Html}
        <div class="${tileCls}">
            <div class="text-[11px] font-bold text-gray-500">무지출 데이</div>
            <div class="text-base font-bold text-emerald-600">${elapsedDays > 0 ? `${zeroSpendDays}일` : '-'}</div>
            <div class="text-[10px] text-gray-400 truncate">${elapsedDays > 0 ? `${elapsedDays}일 중 ${Math.round((zeroSpendDays / elapsedDays) * 100)}% (지출 ${spendDays}일)` : '집계 대기 중'}</div>
        </div>
        ${weekdayTileHtml}`;
}

// =========================================================
// 고액 지출 TOP 5 (가로 5칸 슬림 카드 · 상단 필터 전체 연동)
// =========================================================
function renderSum3Top5(items, totalSpend) {
    const listEl = document.getElementById('sum3Top5List');
    if (!listEl) return;

    const top5 = [...(items || [])]
        .filter(it => (Number(it.amount) || 0) > 0)
        .sort((a, b) => (b.amount - a.amount) || String(b.date || '').localeCompare(String(a.date || '')))
        .slice(0, 5);

    if (top5.length === 0) {
        listEl.innerHTML = `<div class="col-span-full text-xs text-gray-400 py-5 text-center bg-gray-50 rounded-xl border border-gray-100">표시할 지출 내역이 없습니다.</div>`;
        return;
    }

    const showUser = isAllGlobalUsersSelected();
    const rankCls = [
        'bg-rose-100 text-rose-700',
        'bg-amber-100 text-amber-800',
        'bg-blue-100 text-blue-700',
        'bg-gray-200 text-gray-700',
        'bg-gray-200 text-gray-700'
    ];

    listEl.innerHTML = top5.map((it, idx) => {
        const shortDate = it.date ? `${it.date.slice(5, 7)}.${it.date.slice(8, 10)}` : '-';
        const pct = totalSpend > 0 ? ((it.amount / totalSpend) * 100).toFixed(1) : '0.0';
        const instBadge = (it.instMonths && it.instMonths > 1)
            ? `<span class="text-[9px] px-1 py-0.5 rounded bg-pink-100 text-pink-800 font-bold whitespace-nowrap shrink-0">${it.instIndex}/${it.instMonths}</span>`
            : '';
        const instTitle = (it.instMonths && it.instMonths > 1 && it.totalAmount)
            ? ` (할부 ${it.instIndex}/${it.instMonths}회차 · 총 ${it.totalAmount.toLocaleString()}원)`
            : '';
        const memoTxt = it.memo || it.catMain || '-';
        const subMetaTitle = `${it.catMain}${it.catSub ? ' > ' + it.catSub : ''}${showUser && it.user ? ' · ' + it.user : ''}`;
        const catMetaHtml = formatCatPathHtml(it.catMain, it.catSub, 'font-bold text-gray-600', 'font-normal text-gray-400', 'text-gray-300 font-normal mx-0.5');
        const userMetaHtml = (showUser && it.user) ? `<span class="text-gray-300 mx-1">·</span><span class="text-gray-400">${escHtml(it.user)}</span>` : '';

        return `
            <div class="bg-gray-50 p-2.5 rounded-xl border border-gray-100 flex flex-col justify-between space-y-1.5 text-xs min-w-0" title="${escHtml(memoTxt)}${instTitle}">
                <div class="flex items-center justify-between gap-1.5">
                    <div class="flex items-center gap-1.5 min-w-0">
                        <span class="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${rankCls[idx]}">${idx + 1}</span>
                        <span class="text-[10px] text-gray-400 font-bold whitespace-nowrap">${shortDate}</span>
                        ${instBadge}
                    </div>
                    <span class="text-[10px] text-gray-400 font-bold whitespace-nowrap shrink-0">${pct}%</span>
                </div>
                <div class="font-bold text-gray-800 truncate leading-snug">${escHtml(memoTxt)}</div>
                <div class="flex items-baseline justify-between gap-1.5 pt-0.5">
                    <span class="text-[10px] text-gray-400 truncate" title="${escHtml(subMetaTitle)}">${catMetaHtml}${userMetaHtml}</span>
                    <span class="font-bold text-sm text-rose-500 whitespace-nowrap shrink-0">${it.amount.toLocaleString()}원</span>
                </div>
            </div>`;
    }).join('');
}

function renderSum3CardPerf() {
    const el = document.getElementById('sum3CardPerfList');
    if (!el) return;
    const cardBox = el.closest('.box-aqua');
    const isYear = (sum3Mode === 'year');

    // 카드 실적 달성률은 월간 보기에서만 표시 (연간 보기에서는 숨김)
    if (cardBox) cardBox.classList.toggle('hidden', isYear);
    if (isYear) return;

    const cards = db.assets
        .filter(a => a.group === 'card' && !a.closed && a.trackPerf !== false && matchesGlobalUser(a.owner))
        .sort((a, b) => (getOwnerRank(a.owner) - getOwnerRank(b.owner)) || compareKorean(a.name, b.name));

    const periodEl = document.getElementById('sum3CardPerfPeriod');
    if (periodEl) periodEl.textContent = `${sum3Year}년 ${sum3Month}월 실적 기준`;

    if (cards.length === 0) {
        el.innerHTML = `<div class="text-xs text-gray-400 py-4 text-center bg-white rounded-xl">실적 달성률을 표시할 카드가 없습니다.<br><span class="text-[11px]">[설정 → 4. 자산·카드·부채]에서 카드별 표시 여부를 설정할 수 있습니다.</span></div>`;
        return;
    }

    el.innerHTML = cards.map(c => {
        let periodStart, periodEnd, periodLabel;
        if (c.type === '신용카드' && c.perfBasis === 'billing') {
            const p = getCardBillingPeriod(c, sum3Year, sum3Month);
            periodStart = p.start;
            periodEnd = p.end;
            periodLabel = `${Number(p.start.slice(5, 7))}/${Number(p.start.slice(8, 10))}~${Number(p.end.slice(5, 7))}/${Number(p.end.slice(8, 10))}`;
        } else {
            periodStart = `${sum3Year}-${String(sum3Month).padStart(2, '0')}-01`;
            periodEnd = `${sum3Year}-${String(sum3Month).padStart(2, '0')}-${String(new Date(sum3Year, sum3Month, 0).getDate()).padStart(2, '0')}`;
            periodLabel = `${sum3Month}/1~말일`;
        }

        const spent = db.transactions
            .filter(t => getTypeBehavior(t.type) === 'expense' && resolveToAssetId(t.method) === c.id && t.date >= periodStart && t.date <= periodEnd)
            .reduce((s, t) => s + (Number(t.amount) || 0), 0);
        const target = Number(c.targetSpend) || 0;
        const pct = target > 0 ? Math.min(100, Math.round((spent / target) * 100)) : 0;
        const remain = Math.max(0, target - spent), achieved = target > 0 && spent >= target;

        return `
            <div class="bg-white p-3 rounded-xl border border-blue-100 space-y-1.5 text-xs">
                <div class="flex justify-between items-center gap-2">
                    <span class="font-bold text-gray-800 flex items-center gap-1 flex-wrap">
                        ${getOwnerBadgeHtml(c.owner)}
                        <span>${escHtml(c.name)}</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 whitespace-nowrap">${periodLabel}</span>
                    </span>
                    <span class="font-bold shrink-0 whitespace-nowrap ${achieved ? 'text-green-600' : 'text-blue-700'}">${target > 0 ? (achieved ? '실적 달성 완료' : `${remain.toLocaleString()}원 남음`) : '목표 실적 미설정'}</span>
                </div>
                <div class="w-full h-2 bg-gray-100 rounded-full overflow-hidden"><div class="h-full ${achieved ? 'bg-green-400' : 'bg-blue-400'} rounded-full transition-all" style="width:${pct}%"></div></div>
                <div class="flex justify-between text-[11px] text-gray-500"><span>누적 사용 ${spent.toLocaleString()}원</span><span>목표 ${target.toLocaleString()}원 (${pct}%)</span></div>
            </div>`;
    }).join('');
}

function renderSum3TrendChart() {
    const isYear = (sum3Mode === 'year');
    const nowYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    const firstYM = getSum3FirstRecordYM(nowYM);
    const nLabel = { all: '전체', fixed: '고정비', variable: '변동비' }[sum3Nature] || '전체';
    document.getElementById('sum3TrendTitle').textContent = isYear ? `${sum3Year}년 월별 ${nLabel} 지출 추이` : `최근 6개월 ${nLabel} 지출 추이`;

    const points = [];
    if (isYear) {
        for (let m = 1; m <= 12; m++) {
            const ymStr = formatYM(sum3Year, m);
            const amt = filterItemsByNature(getSpendItemsForMonth(sum3Year, m, sum3Basis), sum3Nature).reduce((s, x) => s + x.amount, 0);
            const isEmpty = (ymStr < firstYM || ymStr > nowYM) && amt === 0;
            points.push({ label: `${m}월`, amt, active: (m === sum3Month && sum3Year === todayObj.getFullYear()), isEmpty });
        }
    } else {
        for (let off = -5; off <= 0; off++) {
            const ym = addMonthToYM(sum3Year, sum3Month, off);
            const ymStr = formatYM(ym.y, ym.m);
            const amt = filterItemsByNature(getSpendItemsForMonth(ym.y, ym.m, sum3Basis), sum3Nature).reduce((s, x) => s + x.amount, 0);
            const isEmpty = (ymStr < firstYM || ymStr > nowYM) && amt === 0;
            points.push({ label: `${ym.m}월`, amt, active: off === 0, isEmpty });
        }
    }

    const activePts = points.filter(p => !p.isEmpty);
    const maxAmt = Math.max(...activePts.map(p => p.amt), 1);
    const chartEl = document.getElementById('sum3TrendChart');
    chartEl.style.gridTemplateColumns = `repeat(${points.length}, minmax(0, 1fr))`;
    chartEl.style.minWidth = isYear ? '600px' : '';

    chartEl.innerHTML = points.map(p => {
        if (p.isEmpty) {
            return `
                <div class="flex flex-col items-center justify-end h-full gap-1" title="${p.label}: 입력 내역 없음">
                    <span class="text-[10px] font-bold whitespace-nowrap text-transparent select-none">0</span>
                    <div class="w-full max-w-[36px] h-32"></div>
                    <span class="text-[11px] font-bold whitespace-nowrap text-gray-300">${p.label}</span>
                </div>`;
        }
        const hPct = p.amt > 0 ? Math.max(8, Math.round((p.amt / maxAmt) * 100)) : 0;
        return `
            <div class="flex flex-col items-center justify-end h-full gap-1" title="${p.label}: ${p.amt.toLocaleString()}원">
                <span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-rose-500' : 'text-gray-500'}">${formatGraphManWon(p.amt)}</span>
                <div class="w-full max-w-[36px] h-32 bg-gray-50 rounded-t-xl flex items-end overflow-hidden border border-gray-100">
                    ${hPct > 0 ? `<div class="w-full rounded-t-lg transition-all ${p.active ? 'bg-rose-400' : 'bg-amber-300'}" style="height:${hPct}%"></div>` : ''}
                </div>
                <span class="text-[11px] font-bold whitespace-nowrap ${p.active ? 'text-gray-900' : 'text-gray-500'}">${p.label}</span>
            </div>`;
    }).join('');
}

function openMonthlyBudgetModal() {
    const ym = formatYM(sum3Year, sum3Month), cur = getEffectiveBudgetForMonth(sum3Year, sum3Month);
    const defaultAmt = Number(db.config.monthlyBudget) || 0;
    openCustomModal(`
        <h3 class="title-font text-lg text-amber-900">${sum3Year}년 ${sum3Month}월 목표 예산 수정</h3>
        <p class="text-xs text-gray-500">이 달에만 예산을 다르게 잡고 싶을 때 사용합니다. (기본 월 예산: ${defaultAmt.toLocaleString()}원)</p>
        <div class="space-y-3 text-xs pt-1">
            <div><label class="block font-bold text-gray-600 mb-1">${sum3Month}월 목표 지출 예산 (원)</label>
                <input type="text" inputmode="numeric" id="modalMonthBudgetAmt" onfocus="if(this.value==='0') this.value='';" oninput="formatCommaInput(this)" value="${formatNumberToInput(cur.amount, true)}" class="w-full p-2.5 border border-amber-300 rounded-xl text-sm font-bold text-right"></div>
            <div><label class="block font-bold text-gray-600 mb-1">메모 (선택)</label>
                <input type="text" id="modalMonthBudgetMemo" lang="ko" autocapitalize="off" autocorrect="off" spellcheck="false" style="ime-mode:active;" value="${escHtml(cur.memo)}" placeholder="예: 부모님 용돈 50만 원 포함" class="w-full p-2.5 border border-gray-300 rounded-xl text-xs"></div>
        </div>
        <div class="flex justify-between items-center pt-2">
            ${cur.isCustom ? `<button onclick="resetMonthlyBudgetOverride('${ym}')" class="text-xs text-gray-500 underline font-bold">기본 예산으로 되돌리기</button>` : `<span></span>`}
            <div class="flex gap-2">
                <button onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">취소</button>
                <button onclick="saveMonthlyBudgetOverride('${ym}')" class="px-4 py-2 btn-yellow rounded-xl text-xs shadow-sm">이 달에 적용</button>
            </div>
        </div>`);
}

function saveMonthlyBudgetOverride(ym) {
    if (!db.monthlyBudgets) db.monthlyBudgets = {};
    db.monthlyBudgets[ym] = {
        amount: parseCommaNumber(document.getElementById('modalMonthBudgetAmt').value),
        memo: document.getElementById('modalMonthBudgetMemo').value.trim()
    };
    closeCustomModal(); saveDb();
}
function resetMonthlyBudgetOverride(ym) {
    if (db.monthlyBudgets && db.monthlyBudgets[ym]) delete db.monthlyBudgets[ym];
    closeCustomModal(); saveDb();
}

function openMonthlySavingsGoalModal() {
    const ym = formatYM(sum3Year, sum3Month);
    const cur = getEffectiveSavingsGoalForMonth(sum3Year, sum3Month);
    const defaultAmt = Number(db.config.savingsGoal) || 0;
    openCustomModal(`
        <h3 class="title-font text-lg text-emerald-900">${sum3Year}년 ${sum3Month}월 목표 저축액 수정</h3>
        <p class="text-xs text-gray-500">상여금 달 등 이 달에만 목표 저축액을 다르게 잡고 싶을 때 사용합니다. (기본 월 목표: ${defaultAmt.toLocaleString()}원)</p>
        <div class="space-y-3 text-xs pt-1">
            <div>
                <label class="block font-bold text-gray-600 mb-1">${sum3Month}월 목표 저축액 (원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="modalMonthSavingsAmt" onfocus="if(this.value==='0') this.value='';" oninput="formatCommaInput(this)" value="${formatNumberToInput(cur.amount, true)}" placeholder="금액 입력" class="w-full p-2.5 pr-8 border border-emerald-300 rounded-xl text-sm font-bold text-right">
                    <button type="button" onclick="clearNumericInput('modalMonthSavingsAmt')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">메모 (선택)</label>
                <input type="text" id="modalMonthSavingsMemo" lang="ko" autocapitalize="off" autocorrect="off" spellcheck="false" style="ime-mode:active;" value="${escHtml(cur.memo)}" placeholder="예: 상여금 50% 추가 저축" class="w-full p-2.5 border border-gray-300 rounded-xl text-xs">
            </div>
        </div>
        <div class="flex justify-between items-center pt-2">
            ${cur.isCustom ? `<button type="button" onclick="resetMonthlySavingsGoalOverride('${ym}')" class="text-xs text-gray-500 underline font-bold">기본 목표로 되돌리기</button>` : `<span></span>`}
            <div class="flex gap-2">
                <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">취소</button>
                <button type="button" onclick="saveMonthlySavingsGoalOverride('${ym}')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm">이 달에 적용</button>
            </div>
        </div>`);
}

function saveMonthlySavingsGoalOverride(ym) {
    if (!db.monthlySavingsGoals) db.monthlySavingsGoals = {};
    db.monthlySavingsGoals[ym] = {
        amount: parseCommaNumber(document.getElementById('modalMonthSavingsAmt').value),
        memo: document.getElementById('modalMonthSavingsMemo').value.trim()
    };
    closeCustomModal();
    saveDb();
}

function resetMonthlySavingsGoalOverride(ym) {
    if (db.monthlySavingsGoals && db.monthlySavingsGoals[ym]) delete db.monthlySavingsGoals[ym];
    closeCustomModal();
    saveDb();
}
