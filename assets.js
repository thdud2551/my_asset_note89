// =========================================================
// [5. 자산 현황] 전용 모듈 (5개 자산 그룹 · 예·적금 가입/만기/해지/원복 · 마통 자동전환 · 카드 일시불/할부 · 리볼빙 · 분기/반기/연간 결산 & 엑셀)
// =========================================================
let asset5TrendMode = '6m'; // '6m' | 'year' | 'snapshot'
let asset5TrendSubMode = 'quarter'; // 'quarter' | 'half' | 'year'
let asset5SnapshotFilter = 'quarter'; // 'quarter' | 'half' | 'year'
let asset5SnapshotShowAll = false;
let asset5ExpandedBank = {}; // key: 'cash' | 'voucher' | 'saving' | 'invest' | 'real'
let asset5ExpandedDebt = {}; // key: 'loan' | 'card' | 'installment'

const ASSET_GROUP_META = {
    cash:    { label: '입출금·현금', short: '입출금·현금', color: '#74C0FC', types: ['입출금통장', '현금', '마이너스통장'] },
    voucher: { label: '선불·상품권', short: '선불·상품권', color: '#FFA94D', types: ['선불·상품권'] },
    saving:  { label: '예·적금', short: '예·적금', color: '#63E6BE', types: ['예·적금'] },
    invest:  { label: '투자 (주식·펀드·연금)', short: '투자', color: '#B197FC', types: ['투자'] },
    real:    { label: '실물자산 (부동산·보증금)', short: '실물자산', color: '#FFD43B', types: ['실물자산'] }
};
const ASSET_GROUP_ORDER = ['cash', 'voucher', 'saving', 'invest', 'real'];

function formatManWonRounded(amt) {
    const man = Math.round((Number(amt) || 0) / 10000);
    if (man === 0) return '0';
    return `${man.toLocaleString()}만`;
}

function getAssetFirstRecordYM(curYM) {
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
    if (!minYM || minYM > curYM) return curYM;
    return minYM;
}

// 특정 시점 기준 진행 중인 신용카드 할부 내역 및 회차별 상태 계산
function computeActiveInstallmentsAsOf(asOfDate, isLiveSnapshot) {
    const events = (db.cardEvents || []).filter(ev => {
        if (!ev.date) return false;
        if (ev.date > asOfDate && !isLiveSnapshot) return false;
        return true;
    });

    const items = [];
    const cardRemainMap = {};

    (db.transactions || []).forEach(t => {
        if (!t.date || t.date > asOfDate) return;
        if (getTypeBehavior(t.type) !== 'expense') return;
        const months = Number(t.installmentMonths) || 1;
        if (months <= 1) return;

        const card = findAsset(t.method);
        if (!card || card.group !== 'card' || card.type !== '신용카드') return;

        const totalAmt = Number(t.amount) || 0;
        if (totalAmt <= 0) return;

        const firstBill = (typeof getEffectiveFirstBillingYMForTx === 'function') ? getEffectiveFirstBillingYMForTx(card, t).firstBill : findFirstBillingYMForTx(card, t.date);
        const base = Math.floor(totalAmt / months);
        const rem = totalAmt - (base * months);

        const schedule = [];
        let paidCount = 0;
        let remainCount = 0;
        let remainAmount = 0;
        let nextBillYM = '';
        let lastBillYM = '';

        for (let idx = 1; idx <= months; idx++) {
            const bm = addMonthToYM(firstBill.y, firstBill.m, idx - 1);
            const ym = formatYM(bm.y, bm.m);
            const instAmt = (idx === 1) ? (base + rem) : base;

            const prepaidEv = events.find(e =>
                e.type === 'prepay_item' &&
                e.txId === t.id &&
                (e.installmentIndex === idx || (Array.isArray(e.prepaidIndices) && e.prepaidIndices.includes(idx)))
            );
            const settledEv = events.find(e =>
                e.type === 'settlement' &&
                isCardEventMatch(e, card) &&
                e.billingYM === ym
            );

            let status = 'pending';
            if (prepaidEv) status = 'prepaid';
            else if (settledEv) status = 'settled';

            if (status === 'pending') {
                remainCount++;
                remainAmount += instAmt;
                if (!nextBillYM) nextBillYM = ym;
            } else {
                paidCount++;
            }
            lastBillYM = ym;
            schedule.push({ idx, ym, amount: instAmt, status });
        }

        if (remainCount > 0 && remainAmount > 0) {
            cardRemainMap[card.id] = (cardRemainMap[card.id] || 0) + remainAmount;
            const nextPending = schedule.find(s => s.status === 'pending');
            items.push({
                tx: t,
                card,
                months,
                totalAmount: totalAmt,
                monthlyAmount: nextPending ? nextPending.amount : base,
                paidCount,
                remainCount,
                remainAmount,
                nextBillYM,
                lastBillYM,
                schedule
            });
        }
    });

    items.sort((a, b) =>
        (getOwnerRank(a.card.owner) - getOwnerRank(b.card.owner)) ||
        a.lastBillYM.localeCompare(b.lastBillYM) ||
        compareKorean(a.card.name, b.card.name) ||
        compareKorean(a.tx.memo, b.tx.memo)
    );

    return { items, cardRemainMap };
}

function computeAssetSnapshotAsOf(asOfDate, ignoreUserFilter = false) {
    const todayStr = formatYMD(new Date());
    const isLiveSnapshot = (asOfDate >= todayStr);

    const bankCostMap = {};
    const debtBalMap = {};
    const cardUnpaidMap = {};

    (db.assets || []).forEach(a => {
        if (a.group === 'bank') {
            bankCostMap[a.id] = Number(a.initBalance) || 0;
        } else if (a.group === 'debt') {
            debtBalMap[a.id] = Number(a.initBalance) || 0;
        } else if (a.group === 'card' && a.type === '신용카드') {
            cardUnpaidMap[a.id] = Number(a.revolving) || 0;
        }
    });

    const getChkLinkedId = (id) => {
        const a = findAsset(id);
        return (a && a.type === '체크카드') ? (resolveToAssetId(a.linkedAccount) || a.id) : null;
    };

    const applyAccountDelta = (accId, delta) => {
        if (!accId || !delta) return;
        const a = findAsset(accId);
        if (!a) return;
        if (a.group === 'bank') {
            bankCostMap[a.id] = (bankCostMap[a.id] || 0) + delta;
        } else if (a.group === 'debt') {
            if (a.type === '마이너스통장') {
                debtBalMap[a.id] = (debtBalMap[a.id] || 0) - delta;
            } else {
                debtBalMap[a.id] = Math.max(0, (debtBalMap[a.id] || 0) - delta);
            }
        }
    };

    (db.transactions || []).forEach(t => {
        if (!t.date || t.date > asOfDate) return;
        const b = getTypeBehavior(t.type);
        const amt = Number(t.amount) || 0;
        if (amt <= 0) return;

        const mId = resolveToAssetId(t.method);
        const toId = resolveToAssetId(t.targetAsset);
        const mAsset = findAsset(mId);

        if (b === 'income') {
            applyAccountDelta(mId, amt);
        } else if (b === 'expense') {
            if (mAsset && mAsset.group === 'card' && mAsset.type === '신용카드') {
                cardUnpaidMap[mAsset.id] = (cardUnpaidMap[mAsset.id] || 0) + amt;
            } else {
                const chkLinked = getChkLinkedId(mId);
                applyAccountDelta(chkLinked || mId, -amt);
            }
        } else if (b === 'transfer' || b === 'voucher') {
            applyAccountDelta(mId, -amt);
            applyAccountDelta(toId, amt);
        }
    });

    (db.cardEvents || []).forEach(ev => {
        if (!ev.date) return;
        const isFutureEvent = ev.date > asOfDate;
        if (isFutureEvent && !isLiveSnapshot) return;

        const fromId = resolveToAssetId(ev.fromAccount);
        const card = findAsset(ev.cardId || ev.cardName);

        if (ev.type === 'settlement') {
            const actualAmt = Number(ev.actualAmount) || 0;
            const expectedAmt = Number(ev.expectedAmount) || 0;
            if (!isFutureEvent) {
                applyAccountDelta(fromId, -actualAmt);
            }
            if (card && card.type === '신용카드') {
                const revAmt = Number(ev.revolvingAmount) || 0;
                const cleared = Math.max(0, expectedAmt - revAmt);
                cardUnpaidMap[card.id] = Math.max(0, (cardUnpaidMap[card.id] || 0) - cleared);
            }
        } else if (ev.type === 'prepay_item' || ev.type === 'prepay_amount') {
            const amt = Number(ev.amount) || 0;
            if (!isFutureEvent) {
                applyAccountDelta(fromId, -amt);
            }
            if (card && card.type === '신용카드') {
                cardUnpaidMap[card.id] = Math.max(0, (cardUnpaidMap[card.id] || 0) - amt);
            }
        } else if (ev.type === 'revolving_repay') {
            // 리볼빙 수시 상환 원금은 card.revolving에 이미 차감되어 있으므로 출금 통장 잔액만 차감
            const principalAmt = Number(ev.principalAmount !== undefined ? ev.principalAmount : ev.amount) || 0;
            if (!isFutureEvent && principalAmt > 0) {
                applyAccountDelta(fromId, -principalAmt);
            }
        }
    });

    const instSummary = computeActiveInstallmentsAsOf(asOfDate, isLiveSnapshot);

    const sortByOwnerTypeName = (x, y) =>
        (getOwnerRank(x.asset.owner) - getOwnerRank(y.asset.owner)) ||
        (getAssetTypeRank(x.asset.type) - getAssetTypeRank(y.asset.type)) ||
        compareKorean(x.asset.name, y.asset.name);

    const bankItems = [];
    const debtItems = [];
    const cardDebtItems = [];

    let totalAssets = 0;
    let totalDebts = 0;
    const groupTotals = { cash: 0, voucher: 0, saving: 0, invest: 0, real: 0 };

    (db.assets || []).forEach(a => {
        if (!ignoreUserFilter && !matchesGlobalUser(a.owner)) return;
        if (a.group === 'bank') {
            const costBasis = bankCostMap[a.id] || 0;
            const isValuable = (a.type === '투자' || a.type === '실물자산');
            const valOffset = isValuable ? (Number(a.valuationOffset) || 0) : 0;
            const currentVal = costBasis + valOffset;
            totalAssets += currentVal;

            let gKey = 'cash';
            if (a.type === '선불·상품권') gKey = 'voucher';
            else if (a.type === '예·적금') gKey = 'saving';
            else if (a.type === '투자') gKey = 'invest';
            else if (a.type === '실물자산') gKey = 'real';
            groupTotals[gKey] += Math.max(0, currentVal);

            bankItems.push({ asset: a, groupKey: gKey, costBasis, valOffset, currentVal, isMinusSurplus: false });
        } else if (a.group === 'debt') {
            const bal = debtBalMap[a.id] || 0;
            if (a.type === '마이너스통장' && bal < 0) {
                const surplusVal = -bal;
                totalAssets += surplusVal;
                groupTotals.cash += surplusVal;
                bankItems.push({
                    asset: a,
                    groupKey: 'cash',
                    costBasis: surplusVal,
                    valOffset: 0,
                    currentVal: surplusVal,
                    isMinusSurplus: true
                });
            } else {
                const debtVal = Math.max(0, bal);
                totalDebts += debtVal;
                debtItems.push({ asset: a, balance: debtVal });
            }
        } else if (a.group === 'card' && a.type === '신용카드') {
            const totalUnpaid = Math.max(0, cardUnpaidMap[a.id] || 0);
            const instRemain = instSummary.cardRemainMap[a.id] || 0;
            const lumpSumUnpaid = Math.max(0, totalUnpaid - instRemain);
            totalDebts += totalUnpaid;
            cardDebtItems.push({ asset: a, unpaid: totalUnpaid, lumpSumUnpaid, instRemain });
        }
    });

    const installmentItems = ignoreUserFilter ? instSummary.items : instSummary.items.filter(it => matchesGlobalUser(it.card.owner));

    bankItems.sort(sortByOwnerTypeName);
    debtItems.sort(sortByOwnerTypeName);
    cardDebtItems.sort(sortByOwnerTypeName);

    return {
        totalAssets,
        totalDebts,
        netWorth: totalAssets - totalDebts,
        groupTotals,
        bankItems,
        debtItems,
        cardDebtItems,
        installmentItems
    };
}

// =========================================================
// [5. 자산 현황] 화면 렌더링 & 아코디언 토글
// =========================================================
function getAsset5ClosedBadge(asset) {
    return (typeof getClosedBadgeHtml === 'function') ? getClosedBadgeHtml(asset) : '';
}

function getAsset5LabelHtml(idOrName, withOwner = true) {
    return (typeof getAssetLabelHtml === 'function') ? getAssetLabelHtml(idOrName, withOwner) : escHtml(getAssetLabel(idOrName, withOwner));
}

function getVisibleAsset5Lists(snap) {
    return {
        bankItems: (snap.bankItems || []).filter(it => !it.asset.closed || it.currentVal !== 0),
        debtItems: (snap.debtItems || []).filter(it => !it.asset.closed || it.balance !== 0),
        cardDebtItems: (snap.cardDebtItems || []).filter(it => !it.asset.closed || it.unpaid > 0 || it.lumpSumUnpaid > 0 || it.instRemain > 0),
        installmentItems: snap.installmentItems || []
    };
}

function toggleAsset5BankGroup(gKey) {
    asset5ExpandedBank[gKey] = !asset5ExpandedBank[gKey];
    renderTab5();
}

function toggleAllAsset5BankGroups() {
    const snap = computeAssetSnapshotAsOf(formatYMD(new Date()));
    const vis = getVisibleAsset5Lists(snap);
    const presentKeys = ASSET_GROUP_ORDER.filter(k => vis.bankItems.some(it => it.groupKey === k));
    const allOpen = presentKeys.length > 0 && presentKeys.every(k => !!asset5ExpandedBank[k]);
    presentKeys.forEach(k => { asset5ExpandedBank[k] = !allOpen; });
    renderTab5();
}

function toggleAsset5DebtGroup(dKey) {
    asset5ExpandedDebt[dKey] = !asset5ExpandedDebt[dKey];
    renderTab5();
}

function toggleAllAsset5DebtGroups() {
    const snap = computeAssetSnapshotAsOf(formatYMD(new Date()));
    const vis = getVisibleAsset5Lists(snap);
    const presentKeys = [];
    if (vis.debtItems.length > 0) presentKeys.push('loan');
    if (vis.cardDebtItems.length > 0) presentKeys.push('card');
    if (vis.installmentItems.length > 0) presentKeys.push('installment');
    const allOpen = presentKeys.length > 0 && presentKeys.every(k => !!asset5ExpandedDebt[k]);
    presentKeys.forEach(k => { asset5ExpandedDebt[k] = !allOpen; });
    renderTab5();
}

function setAsset5TrendMode(mode) {
    asset5TrendMode = (mode === 'half') ? 'snapshot' : mode;
    const activeCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-blue-300 bg-blue-100 text-blue-900 shadow-sm whitespace-nowrap transition sum3-pill-active-blue";
    const inactiveCls = "px-2.5 sm:px-3 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    const b6 = document.getElementById('asset5Trend6m');
    const by = document.getElementById('asset5TrendYear');
    const bs = document.getElementById('asset5TrendSnapshot');
    if (b6) b6.className = asset5TrendMode === '6m' ? activeCls : inactiveCls;
    if (by) by.className = asset5TrendMode === 'year' ? activeCls : inactiveCls;
    if (bs) bs.className = asset5TrendMode === 'snapshot' ? activeCls : inactiveCls;

    const subWrap = document.getElementById('asset5TrendSubWrap');
    if (subWrap) subWrap.classList.toggle('hidden', asset5TrendMode !== 'snapshot');
    updateAsset5TrendSubButtons();
    renderAsset5TrendChart();
}

function updateAsset5TrendSubButtons() {
    const activeCls = "px-2.5 py-0.5 text-[11px] font-bold rounded-full border border-amber-300 bg-amber-100 text-amber-900 shadow-sm whitespace-nowrap transition sum3-pill-active-amber";
    const inactiveCls = "px-2.5 py-0.5 text-[11px] font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    ['quarter', 'half', 'year'].forEach(k => {
        const el = document.getElementById('asset5TrendSub_' + k);
        if (el) el.className = (k === asset5TrendSubMode) ? activeCls : inactiveCls;
    });
}

function setAsset5TrendSubMode(subMode) {
    asset5TrendSubMode = subMode;
    updateAsset5TrendSubButtons();
    renderAsset5TrendChart();
}

function updateAsset5SnapshotFilterButtons() {
    const activeCls = "px-2.5 py-1 text-xs font-bold rounded-full border border-amber-300 bg-amber-100 text-amber-900 shadow-sm whitespace-nowrap transition sum3-pill-active-amber";
    const inactiveCls = "px-2.5 py-1 text-xs font-bold rounded-full border border-transparent text-gray-500 hover:text-gray-700 whitespace-nowrap transition sum3-pill-inactive";
    ['quarter', 'half', 'year'].forEach(k => {
        const el = document.getElementById('asset5SnapFilter_' + k);
        if (el) el.className = (k === asset5SnapshotFilter) ? activeCls : inactiveCls;
    });
}

function setAsset5SnapshotFilter(cadence) {
    asset5SnapshotFilter = cadence;
    asset5SnapshotShowAll = false;
    updateAsset5SnapshotFilterButtons();
    renderAsset5SnapshotList();
}

function toggleAsset5SnapshotShowAll() {
    asset5SnapshotShowAll = !asset5SnapshotShowAll;
    renderAsset5SnapshotList();
}

function renderTab5() {
    if (!document.getElementById('asset5TotalAssets')) return;
    const todayStr = formatYMD(new Date());
    const snap = computeAssetSnapshotAsOf(todayStr);

    const prevYM = addMonthToYM(todayObj.getFullYear(), todayObj.getMonth() + 1, -1);
    const prevEndDay = new Date(prevYM.y, prevYM.m, 0).getDate();
    const prevEndStr = `${prevYM.y}-${String(prevYM.m).padStart(2, '0')}-${String(prevEndDay).padStart(2, '0')}`;
    const prevSnap = computeAssetSnapshotAsOf(prevEndStr);
    const netDiff = snap.netWorth - prevSnap.netWorth;

    document.getElementById('asset5TotalAssets').textContent = `${snap.totalAssets.toLocaleString()}원`;
    document.getElementById('asset5TotalDebts').textContent = `${snap.totalDebts.toLocaleString()}원`;
    const netEl = document.getElementById('asset5NetWorth');
    netEl.textContent = `${snap.netWorth.toLocaleString()}원`;
    netEl.className = `text-xl sm:text-2xl font-bold mt-1 ${snap.netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'}`;

    const diffEl = document.getElementById('asset5NetDiff');
    if (netDiff > 0) diffEl.innerHTML = `<span class="text-blue-600 font-bold">전월 말 대비 +${netDiff.toLocaleString()}원 증가</span>`;
    else if (netDiff < 0) diffEl.innerHTML = `<span class="text-rose-500 font-bold">전월 말 대비 ${netDiff.toLocaleString()}원 감소</span>`;
    else diffEl.innerHTML = `<span class="text-gray-400">전월 말과 변동 없음</span>`;

    const ownerBadge = document.getElementById('asset5OwnerBadge');
    if (ownerBadge) {
        ownerBadge.textContent = isAllGlobalUsersSelected() ? '전체 자산 기준' : `${getGlobalUserShortLabel()} 소유 기준`;
    }

    const vis = getVisibleAsset5Lists(snap);
    renderAsset5HalfYearBanner();
    renderAsset5MaturityBanner(snap);
    renderAsset5BankList(vis.bankItems);
    renderAsset5DebtList(vis.debtItems, vis.cardDebtItems, vis.installmentItems);
    renderAsset5DonutChart(snap.groupTotals, snap.totalAssets);
    renderAsset5TrendChart();
    renderAsset5SnapshotList();
}

function renderAsset5BankList(bankItems) {
    const container = document.getElementById('asset5BankSections');
    const toggleBtn = document.getElementById('asset5BankToggleAllBtn');
    const closedBar = document.getElementById('asset5ClosedSavingsBar');
    if (!container) return;

    // 만기·해지된 예·적금 이력 바 렌더링 (원복 접근성 보장)
    if (closedBar) {
        const closedSavings = (db.assets || []).filter(a =>
            a.group === 'bank' && a.type === '예·적금' && a.closed && a.closureRecord && matchesGlobalUser(a.owner)
        );
        if (closedSavings.length > 0) {
            closedBar.classList.remove('hidden');
            closedBar.innerHTML = `
                <button type="button" onclick="openClosedSavingsHistoryModal()" class="w-full py-2 px-3 bg-white/80 hover:bg-white border border-blue-200 rounded-xl text-[11px] font-bold text-blue-800 flex justify-between items-center transition">
                    <span>만기 · 해지된 예·적금 보관함 (${closedSavings.length}건)</span>
                    <span class="text-blue-600">조회 · 원복 &gt;</span>
                </button>`;
        } else {
            closedBar.classList.add('hidden');
            closedBar.innerHTML = '';
        }
    }

    if (bankItems.length === 0) {
        if (toggleBtn) toggleBtn.classList.add('hidden');
        container.innerHTML = `<div class="bg-white p-8 rounded-2xl border border-blue-100 text-center text-xs text-gray-400">표시할 자산이 없습니다. [설정]이나 상단 [+ 예·적금 가입]에서 자산을 등록해 보세요.</div>`;
        return;
    }

    const presentKeys = ASSET_GROUP_ORDER.filter(k => bankItems.some(it => it.groupKey === k));
    if (toggleBtn) {
        toggleBtn.classList.remove('hidden');
        const allOpen = presentKeys.every(k => !!asset5ExpandedBank[k]);
        toggleBtn.textContent = allOpen ? '모두 접기' : '모두 펼치기';
    }

    container.innerHTML = presentKeys.map(gKey => {
        const list = bankItems.filter(it => it.groupKey === gKey);
        const meta = ASSET_GROUP_META[gKey];
        const subTotal = list.reduce((s, x) => s + x.currentVal, 0);
        const isOpen = !!asset5ExpandedBank[gKey];

        const urgentSavingCount = gKey === 'saving'
            ? list.filter(it => {
                const info = getSavingMaturityBadgeInfo(it.asset);
                return info && info.isUrgent;
            }).length
            : 0;

        const rows = isOpen ? `<div class="pt-2.5 mt-2.5 border-t border-blue-100 space-y-2">${list.map(({ asset, costBasis, valOffset, currentVal, isMinusSurplus }) => {
            const isValuable = (asset.type === '투자' || asset.type === '실물자산');
            const isSaving = (asset.type === '예·적금' && !isMinusSurplus);
            let subInfoHtml = '';
            let dDayBadgeHtml = '';

            if (asset.type === '투자' && valOffset !== 0) {
                const pct = costBasis > 0 ? ((valOffset / costBasis) * 100).toFixed(1) : '0.0';
                const pCls = valOffset > 0 ? 'text-rose-500' : 'text-blue-600';
                subInfoHtml = `<div class="text-[11px] ${pCls} font-bold">원금 ${costBasis.toLocaleString()}원 · 손익 ${valOffset > 0 ? '+' : ''}${valOffset.toLocaleString()}원 (${valOffset > 0 ? '+' : ''}${pct}%)</div>`;
            } else if (asset.type === '실물자산' && valOffset !== 0) {
                subInfoHtml = `<div class="text-[11px] text-gray-400">취득가 ${costBasis.toLocaleString()}원 · 변동 ${valOffset > 0 ? '+' : ''}${valOffset.toLocaleString()}원</div>`;
            } else if (isSaving) {
                const matInfo = getSavingMaturityBadgeInfo(asset);
                if (matInfo && matInfo.isUrgent) {
                    dDayBadgeHtml = `<span class="px-1.5 py-0.5 rounded font-bold text-[10px] whitespace-nowrap ${matInfo.cls}">${escHtml(matInfo.text)}</span>`;
                }
                const parts = [];
                if (asset.maturityDate) parts.push(`만기 ${asset.maturityDate}`);
                if (asset.interestRate) parts.push(`연 ${asset.interestRate}%`);
                const linkedAts = getSavingLinkedAutoTransfers(asset.id, true);
                if (linkedAts.length > 0) {
                    const mAmt = Number(linkedAts[0].amount) || 0;
                    parts.push(mAmt > 0 ? `매월 ${mAmt.toLocaleString()}원` : '정기납입 연동');
                }
                if (parts.length > 0) {
                    subInfoHtml = `<div class="text-[11px] text-gray-500">${escHtml(parts.join(' · '))}</div>`;
                }
            }

            const typeBadgeText = isSaving && asset.savingType ? asset.savingType : asset.type;
            const savingBadgeCls = (asset.savingType === '주택청약')
                ? 'bg-blue-50 text-blue-800 border border-blue-200'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200';
            const typeBadge = isMinusSurplus
                ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">마이너스통장 (예치)</span>`
                : (isSaving
                    ? `<span class="px-1.5 py-0.5 rounded ${savingBadgeCls} font-bold text-[10px]">${escHtml(typeBadgeText)}</span>`
                    : `<span class="px-1.5 py-0.5 rounded bg-white text-blue-700 border border-blue-100 font-bold text-[10px]">${escHtml(asset.type)}</span>`);

            const actionBtn = isValuable
                ? `<button onclick="event.stopPropagation(); openValuationModal('${asset.id}', ${costBasis}, ${currentVal})" class="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg text-[11px] font-bold whitespace-nowrap">평가액 갱신</button>`
                : (isSaving
                    ? `<button onclick="event.stopPropagation(); openSavingManageModal('${asset.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-lg text-[11px] font-bold whitespace-nowrap">관리</button>`
                    : `<button onclick="event.stopPropagation(); openBalanceAdjustModal('${asset.id}', ${currentVal})" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold whitespace-nowrap">잔액 보정</button>`);

            return `
                <div class="bg-blue-50/30 p-3 rounded-xl border border-blue-100 flex flex-wrap justify-between items-center gap-2 text-xs ${asset.closed ? 'opacity-75' : ''}">
                    <div class="space-y-0.5 min-w-[140px]">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${getOwnerBadgeHtml(asset.owner)}
                            ${typeBadge}
                            <span class="font-bold text-gray-800 text-sm">${escHtml(asset.name)}${getAsset5ClosedBadge(asset)}</span>
                            ${dDayBadgeHtml}
                        </div>
                        ${subInfoHtml}
                    </div>
                    <div class="flex items-center gap-2 ml-auto">
                        <span class="font-bold text-sm text-gray-800 whitespace-nowrap">${currentVal.toLocaleString()}원</span>
                        ${actionBtn}
                    </div>
                </div>`;
        }).join('')}</div>` : '';

        return `
            <div class="bg-white p-3.5 rounded-2xl border border-blue-100 shadow-sm">
                <div onclick="toggleAsset5BankGroup('${gKey}')" class="flex justify-between items-center gap-2 cursor-pointer select-none">
                    <div class="flex items-center gap-2 min-w-0 flex-wrap">
                        <span class="w-3 h-3 rounded-full shrink-0" style="background-color:${meta.color}"></span>
                        <span class="font-bold text-sm text-blue-900 truncate">${meta.label}</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold shrink-0">${list.length}건</span>
                        ${urgentSavingCount > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold shrink-0">만기 알림 ${urgentSavingCount}</span>` : ''}
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="font-bold text-sm text-gray-800 whitespace-nowrap">${subTotal.toLocaleString()}원</span>
                        <span class="text-[11px] text-blue-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${rows}
            </div>`;
    }).join('');
}

function renderAsset5DebtList(debtItems, cardDebtItems, installmentItems = []) {
    const container = document.getElementById('asset5DebtSections');
    const toggleBtn = document.getElementById('asset5DebtToggleAllBtn');
    if (!container) return;

    const loanTotal = debtItems.reduce((s, x) => s + x.balance, 0);
    const lumpSumTotal = cardDebtItems.reduce((s, x) => s + x.lumpSumUnpaid, 0);
    const instTotal = installmentItems.reduce((s, x) => s + x.remainAmount, 0);

    if (debtItems.length === 0 && cardDebtItems.length === 0 && installmentItems.length === 0) {
        if (toggleBtn) toggleBtn.classList.add('hidden');
        container.innerHTML = `<div class="bg-white p-8 rounded-2xl border border-pink-100 text-center text-xs text-gray-400">등록된 부채나 신용카드가 없습니다.</div>`;
        return;
    }

    const presentKeys = [];
    if (debtItems.length > 0) presentKeys.push('loan');
    if (cardDebtItems.length > 0) presentKeys.push('card');
    if (installmentItems.length > 0) presentKeys.push('installment');

    if (toggleBtn) {
        toggleBtn.classList.remove('hidden');
        const allOpen = presentKeys.every(k => !!asset5ExpandedDebt[k]);
        toggleBtn.textContent = allOpen ? '모두 접기' : '모두 펼치기';
    }

    let html = '';

    // 1. 대출 · 마이너스통장
    if (debtItems.length > 0) {
        const isOpen = !!asset5ExpandedDebt.loan;
        const rows = isOpen ? `<div class="pt-2.5 mt-2.5 border-t border-pink-100 space-y-2">${debtItems.map(({ asset, balance }) => {
            const adjustArg = (asset.type === '마이너스통장') ? -balance : balance;
            return `
            <div class="bg-pink-50/30 p-3 rounded-xl border border-pink-100 flex flex-wrap justify-between items-center gap-2 text-xs ${asset.closed ? 'opacity-75' : ''}">
                <div class="flex items-center gap-1.5 flex-wrap">
                    ${getOwnerBadgeHtml(asset.owner)}
                    <span class="px-1.5 py-0.5 rounded bg-orange-50 text-orange-800 font-bold text-[10px]">${escHtml(asset.type)}</span>
                    <span class="font-bold text-gray-800 text-sm">${escHtml(asset.name)}${getAsset5ClosedBadge(asset)}</span>
                </div>
                <div class="flex items-center gap-2 ml-auto">
                    <span class="font-bold text-sm whitespace-nowrap ${balance > 0 ? 'text-rose-600' : 'text-gray-400'}">${balance.toLocaleString()}원</span>
                    <button onclick="event.stopPropagation(); openBalanceAdjustModal('${asset.id}', ${adjustArg})" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold whitespace-nowrap">잔액 보정</button>
                </div>
            </div>`;
        }).join('')}</div>` : '';

        html += `
            <div class="bg-white p-3.5 rounded-2xl border border-pink-100 shadow-sm">
                <div onclick="toggleAsset5DebtGroup('loan')" class="flex justify-between items-center gap-2 cursor-pointer select-none">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="w-3 h-3 rounded-full shrink-0 bg-orange-400"></span>
                        <span class="font-bold text-sm text-pink-900 truncate">대출 · 마이너스통장</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-pink-50 text-pink-700 font-bold shrink-0">${debtItems.length}건</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="font-bold text-sm text-rose-600 whitespace-nowrap">${loanTotal.toLocaleString()}원</span>
                        <span class="text-[11px] text-pink-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${rows}
            </div>`;
    }

    // 2. 신용카드 일시불 미결제
    if (cardDebtItems.length > 0) {
        const isOpen = !!asset5ExpandedDebt.card;
        const rows = isOpen ? `<div class="pt-2.5 mt-2.5 border-t border-pink-100 space-y-2">${cardDebtItems.map(({ asset, lumpSumUnpaid, instRemain }) => `
            <div onclick="openCardUnpaidDetailModal('${asset.id}')" class="bg-pink-50/30 hover:border-pink-300 p-3 rounded-xl border border-pink-100 flex flex-wrap justify-between items-center gap-2 text-xs cursor-pointer transition ${asset.closed ? 'opacity-75' : ''}">
                <div class="space-y-0.5 min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        ${getOwnerBadgeHtml(asset.owner)}
                        <span class="px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold text-[10px]">신용카드</span>
                        <span class="font-bold text-gray-800 text-sm">${escHtml(asset.name)}${getAsset5ClosedBadge(asset)}</span>
                    </div>
                    ${instRemain > 0 ? `<div class="text-[10px] text-purple-600 font-bold">별도 진행 할부 잔액 ${instRemain.toLocaleString()}원</div>` : ''}
                </div>
                <div class="flex items-center gap-1.5 ml-auto">
                    <span class="font-bold text-sm whitespace-nowrap ${lumpSumUnpaid > 0 ? 'text-rose-600' : 'text-gray-400'}">${lumpSumUnpaid.toLocaleString()}원</span>
                    <button onclick="event.stopPropagation(); openCardUnpaidDetailModal('${asset.id}')" class="px-2 py-1 bg-pink-100 hover:bg-pink-200 text-pink-900 rounded-lg text-[10px] font-bold whitespace-nowrap">상세</button>
                    <button onclick="event.stopPropagation(); switchMainTab('tab2')" class="px-2 py-1 bg-white border border-pink-200 hover:bg-pink-50 text-pink-700 rounded-lg text-[10px] font-bold whitespace-nowrap">결제·출금</button>
                </div>
            </div>`).join('')}</div>` : '';

        html += `
            <div class="bg-white p-3.5 rounded-2xl border border-pink-100 shadow-sm">
                <div onclick="toggleAsset5DebtGroup('card')" class="flex justify-between items-center gap-2 cursor-pointer select-none">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="w-3 h-3 rounded-full shrink-0 bg-pink-400"></span>
                        <span class="font-bold text-sm text-pink-900 truncate">신용카드 일시불 미결제</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-pink-50 text-pink-700 font-bold shrink-0">${cardDebtItems.length}건</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="font-bold text-sm text-rose-600 whitespace-nowrap">${lumpSumTotal.toLocaleString()}원</span>
                        <span class="text-[11px] text-pink-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${rows}
            </div>`;
    }

    // 3. 신용카드 할부 잔액 (건별 상세 관리)
    if (installmentItems.length > 0) {
        const isOpen = !!asset5ExpandedDebt.installment;
        const rows = isOpen ? `<div class="pt-2.5 mt-2.5 border-t border-purple-100 space-y-2">${installmentItems.map(it => {
            const pct = Math.round((it.paidCount / it.months) * 100);
            const [ly, lm] = it.lastBillYM.split('-');
            return `
            <div onclick="openInstallmentDetailModal('${it.tx.id}')" class="bg-purple-50/40 hover:border-purple-300 p-3 rounded-xl border border-purple-200 space-y-2 text-xs cursor-pointer transition">
                <div class="flex justify-between items-start gap-2">
                    <div class="min-w-0 space-y-0.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${getOwnerBadgeHtml(it.card.owner)}
                            <span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold text-[10px] whitespace-nowrap">${escHtml(it.card.name)}${getAsset5ClosedBadge(it.card)}</span>
                            <span class="font-bold text-sm text-gray-800 truncate">${escHtml(it.tx.memo)}</span>
                        </div>
                        <div class="text-[11px] text-gray-500">
                            총 ${it.totalAmount.toLocaleString()}원 (${it.months}개월) · 월 ${it.monthlyAmount.toLocaleString()}원
                        </div>
                    </div>
                    <div class="text-right shrink-0">
                        <div class="font-bold text-sm text-rose-600 whitespace-nowrap">${it.remainAmount.toLocaleString()}원</div>
                        <div class="text-[10px] font-bold text-purple-700 whitespace-nowrap">잔여 ${it.remainCount}회 / ${it.months}회</div>
                    </div>
                </div>
                <div class="space-y-1">
                    <div class="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
                        <div class="h-full bg-purple-500 rounded-full transition-all" style="width:${pct}%"></div>
                    </div>
                    <div class="flex justify-between items-center text-[10px] text-gray-500">
                        <span>결제일 ${it.tx.date} · ${it.paidCount}회 납부 완료 (${pct}%)</span>
                        <span class="font-bold text-gray-600">완납 예정 ${ly}.${lm}</span>
                    </div>
                </div>
            </div>`;
        }).join('')}</div>` : '';

        html += `
            <div class="bg-white p-3.5 rounded-2xl border border-purple-200 shadow-sm">
                <div onclick="toggleAsset5DebtGroup('installment')" class="flex justify-between items-center gap-2 cursor-pointer select-none">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="w-3 h-3 rounded-full shrink-0 bg-purple-400"></span>
                        <span class="font-bold text-sm text-purple-900 truncate">신용카드 할부 잔액</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-700 font-bold shrink-0">${installmentItems.length}건</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="font-bold text-sm text-rose-600 whitespace-nowrap">${instTotal.toLocaleString()}원</span>
                        <span class="text-[11px] text-purple-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${rows}
            </div>`;
    }

    container.innerHTML = html;
}

// =========================================================
// 할부 건별 회차 상세 스케줄 팝업
// =========================================================
function openInstallmentDetailModal(txId) {
    const todayStr = formatYMD(new Date());
    const snap = computeActiveInstallmentsAsOf(todayStr, true);
    const it = snap.items.find(x => x.tx.id === txId);
    if (!it) return;

    const [ly, lm] = it.lastBillYM.split('-');
    const rowsHtml = it.schedule.map(s => {
        const [sy, sm] = s.ym.split('-').map(Number);
        const badge = s.status === 'settled'
            ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-800 font-bold">정산완료</span>`
            : (s.status === 'prepaid'
                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold">선결제됨</span>`
                : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold">청구예정</span>`);
        const isDone = s.status !== 'pending';
        return `
            <div class="flex justify-between items-center p-2.5 rounded-xl border ${isDone ? 'bg-gray-50 border-gray-200 opacity-70' : 'bg-white border-purple-100'} text-xs">
                <div class="flex items-center gap-2">
                    <span class="font-bold text-purple-900 w-12">${s.idx}/${it.months}회차</span>
                    <span class="text-gray-600">${sy}년 ${sm}월 청구</span>
                    ${badge}
                </div>
                <span class="font-bold ${isDone ? 'line-through text-gray-400' : 'text-gray-800'}">${s.amount.toLocaleString()}원</span>
            </div>`;
    }).join('');

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-purple-100 pb-3">
            <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                    ${getOwnerBadgeHtml(it.card.owner)}
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold">${escHtml(it.card.name)}${getAsset5ClosedBadge(it.card)}</span>
                    <h3 class="title-font text-xl text-purple-900">${escHtml(it.tx.memo)}</h3>
                </div>
                <div class="text-[11px] text-gray-500 mt-0.5">결제일 ${it.tx.date} · ${formatCatPathHtml(it.tx.catMain, it.tx.catSub, 'font-bold text-gray-700', 'font-normal text-gray-500', 'text-gray-400 font-normal mx-1')} · 완납 예정 ${ly}년 ${Number(lm)}월</div>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="bg-purple-50 p-3.5 rounded-2xl border border-purple-200 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
                <div class="text-[10px] text-gray-500">총 결제금액</div>
                <div class="font-bold text-gray-800 mt-0.5">${it.totalAmount.toLocaleString()}원</div>
            </div>
            <div>
                <div class="text-[10px] text-gray-500">잔여 회차</div>
                <div class="font-bold text-purple-700 mt-0.5">${it.remainCount}회 / ${it.months}회</div>
            </div>
            <div>
                <div class="text-[10px] text-gray-500">잔여 금액</div>
                <div class="font-bold text-rose-600 mt-0.5">${it.remainAmount.toLocaleString()}원</div>
            </div>
        </div>

        <div class="space-y-1.5">
            <div class="flex justify-between items-center text-xs">
                <span class="font-bold text-gray-700">회차별 청구 · 납부 현황</span>
                <span class="text-[10px] text-gray-400">결제 대금 정산·선결제 시 자동 반영</span>
            </div>
            <div class="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">${rowsHtml}</div>
        </div>

        <div class="flex gap-2 pt-2 border-t border-gray-100">
            <button onclick="closeCustomModal(); switchMainTab('tab2');" class="flex-1 py-2.5 btn-pink rounded-xl text-xs shadow-sm">결제·출금에서 선결제/정산</button>
            <button type="button" onclick="closeCustomModal()" class="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold shrink-0 whitespace-nowrap">닫기</button>
        </div>`);
}

// =========================================================
// 신용카드 미결제 상세내역 진단 팝업
// =========================================================
function openCardUnpaidDetailModal(cardId) {
    const card = findAsset(cardId);
    if (!card) return;

    const todayStr = formatYMD(new Date());
    const curY = todayObj.getFullYear();
    const curM = todayObj.getMonth() + 1;
    const curYM = formatYM(curY, curM);

    const cardTxs = (db.transactions || []).filter(t => {
        if (getTypeBehavior(t.type) !== 'expense') return false;
        const mAsset = findAsset(t.method);
        return mAsset && mAsset.id === card.id;
    });
    const pastAndTodayTxs = cardTxs.filter(t => t.date && t.date <= todayStr);
    const futureTxs = cardTxs.filter(t => t.date && t.date > todayStr).sort((a, b) => a.date.localeCompare(b.date));

    const cardEvents = (db.cardEvents || []).filter(ev => isCardEventMatch(ev, card));
    const settlements = cardEvents.filter(ev => ev.type === 'settlement');
    const prepays = cardEvents.filter(ev => ev.type === 'prepay_item' || ev.type === 'prepay_amount');

    const revolvingInit = Number(card.revolving) || 0;
    const totalUsedToToday = pastAndTodayTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalSettledCleared = settlements.reduce((s, ev) => s + Math.max(0, (Number(ev.expectedAmount) || 0) - (Number(ev.revolvingAmount) || 0)), 0);
    const totalPrepaid = prepays.reduce((s, ev) => s + (Number(ev.amount) || 0), 0);
    const finalUnpaid = Math.max(0, revolvingInit + totalUsedToToday - totalSettledCleared - totalPrepaid);

    const instSummary = computeActiveInstallmentsAsOf(todayStr, true);
    const instRemain = instSummary.cardRemainMap[card.id] || 0;
    const lumpSumUnpaid = Math.max(0, finalUnpaid - instRemain);

    const earlySettlements = settlements.filter(ev => ev.date && ev.date > todayStr);

    const ymSet = new Set([curYM, formatYM(addMonthToYM(curY, curM, 1).y, addMonthToYM(curY, curM, 1).m)]);
    cardTxs.forEach(t => {
        if (!t.date) return;
        const firstBill = (typeof getEffectiveFirstBillingYMForTx === 'function') ? getEffectiveFirstBillingYMForTx(card, t).firstBill : findFirstBillingYMForTx(card, t.date);
        const months = Number(t.installmentMonths) || 1;
        for (let i = 0; i < months; i++) {
            const bm = addMonthToYM(firstBill.y, firstBill.m, i);
            ymSet.add(formatYM(bm.y, bm.m));
        }
    });
    cardEvents.forEach(ev => {
        if (ev.billingYM) ymSet.add(ev.billingYM);
    });

    const sortedYMs = Array.from(ymSet).sort();
    const unsettledBills = [];
    const postSettleDiffs = [];
    const unsettledItemsToToday = [];

    sortedYMs.forEach(ym => {
        const [y, m] = ym.split('-').map(Number);
        const bill = computeCardBillForMonth(card, y, m, false);

        if (bill.settlement) {
            const curNetExpected = Math.max(0, bill.grossAmount - bill.itemPrepaidSum - bill.amountPrepaidSum);
            const settledExpected = Number(bill.settlement.expectedAmount) || 0;
            const diff = curNetExpected - settledExpected;
            if (diff !== 0) {
                postSettleDiffs.push({ ym, y, m, diff, curNetExpected, settledExpected });
            }
        } else {
            const todayItems = bill.items.filter(it => !it.isPrepaid && it.date <= todayStr);
            const todayItemsSum = todayItems.reduce((s, x) => s + x.billAmount, 0);
            const todayRemain = Math.max(0, todayItemsSum - bill.amountPrepaidSum);
            const futureItemsSum = bill.items.filter(it => !it.isPrepaid && it.date > todayStr).reduce((s, x) => s + x.billAmount, 0);

            if (todayRemain > 0 || bill.remainingAmount > 0) {
                unsettledBills.push({
                    ym, y, m, bill,
                    todayRemain,
                    futureItemsSum,
                    todayCount: todayItems.length,
                    instCount: todayItems.filter(it => it.installmentMonths > 1).length,
                    isPastMonth: ym < curYM
                });
                todayItems.forEach(it => {
                    unsettledItemsToToday.push({ ...it, billingYM: ym });
                });
            }
        }
    });

    let noticesHtml = '';
    if (earlySettlements.length > 0) {
        const txt = earlySettlements.map(ev => `${ev.billingYM}분(${ev.date} 결제 예정, ${Number(ev.expectedAmount).toLocaleString()}원)`).join(', ');
        noticesHtml += `
            <div class="bg-blue-50 border border-blue-200 rounded-xl p-2.5 text-[11px] text-blue-900">
                <b>미리 정산 즉시 차감 적용:</b> ${escHtml(txt)}이 미결제 금액에서 바로 차감되었습니다. <span class="text-blue-700">(통장 잔액 출금은 결제일에 반영)</span>
            </div>`;
    }
    if (postSettleDiffs.length > 0) {
        noticesHtml += postSettleDiffs.map(d => `
            <div class="bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-[11px] text-amber-900">
                <b>정산 후 내역 변경 감지 (${d.y}년 ${d.m}월 청구분):</b> 정산 당시 원금(${d.settledExpected.toLocaleString()}원)과 현재 청구 원금(${d.curNetExpected.toLocaleString()}원)에 <b>${d.diff > 0 ? '+' : ''}${d.diff.toLocaleString()}원</b> 차이가 있습니다. [결제·출금]에서 대금 정산 취소 후 다시 정산해 주세요.
            </div>`).join('');
    }
    if (futureTxs.length > 0) {
        const fSum = futureTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
        noticesHtml += `
            <div class="bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-[11px] text-gray-600">
                <b>오늘(${todayStr}) 이후 미래 날짜 지출 ${futureTxs.length}건 (${fSum.toLocaleString()}원):</b> 아직 결제일이 도래하지 않은 미래 입력 내역이므로 현재 미결제 금액에는 포함되지 않았습니다.
            </div>`;
    }

    const monthsHtml = unsettledBills.length === 0
        ? `<div class="text-xs text-gray-400 py-4 text-center bg-gray-50 rounded-xl">미정산 청구 예정 내역이 없습니다.</div>`
        : `<div class="space-y-1.5">${unsettledBills.map(u => {
            const tag = u.isPastMonth
                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">미정산 과거월</span>`
                : (u.instCount > 0
                    ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold">할부 ${u.instCount}건 포함</span>`
                    : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold">청구 예정</span>`);
            return `
                <div class="p-2.5 rounded-xl border ${u.isPastMonth ? 'border-rose-200 bg-rose-50' : 'border-pink-100 bg-white'} flex justify-between items-center gap-2 text-xs">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="font-bold text-gray-800">${u.y}년 ${u.m}월 청구</span>
                            ${tag}
                        </div>
                        <div class="text-[10px] text-gray-400 mt-0.5">이용기간 ${u.bill.period.start} ~ ${u.bill.period.end} · 오늘까지 ${u.todayCount}건${u.futureItemsSum > 0 ? ` (미래 +${u.futureItemsSum.toLocaleString()}원 별도)` : ''}</div>
                    </div>
                    <span class="font-bold text-sm ${u.isPastMonth ? 'text-rose-600' : 'text-pink-700'} shrink-0 whitespace-nowrap">${u.todayRemain.toLocaleString()}원</span>
                </div>`;
        }).join('')}</div>`;

    unsettledItemsToToday.sort((a, b) => a.billingYM.localeCompare(b.billingYM) || b.date.localeCompare(a.date));
    const itemsHtml = unsettledItemsToToday.length === 0
        ? `<div class="text-xs text-gray-400 py-4 text-center bg-gray-50 rounded-xl">표시할 미결제 지출 내역이 없습니다.</div>`
        : `<div class="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">${unsettledItemsToToday.map(it => `
            <div class="p-2.5 rounded-xl border border-gray-200 bg-white flex justify-between items-center gap-2 text-xs">
                <div class="min-w-0 pr-2">
                    <div class="flex items-center gap-1 flex-wrap font-bold text-gray-800">
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-50 text-pink-800 whitespace-nowrap">${it.billingYM.slice(5)}월 청구</span>
                        <span class="text-[10px] px-1 py-0.5 rounded bg-gray-100 text-gray-600">${escHtml(it.user)}</span>
                        <span class="truncate">${escHtml(it.memo)}</span>
                        ${it.installmentMonths > 1 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 whitespace-nowrap">${it.installmentIndex}/${it.installmentMonths}회차</span>` : ''}
                    </div>
                    <div class="text-[10px] text-gray-400 mt-0.5">${it.date} · ${formatCatPathHtml(it.catMain, it.catSub, 'font-bold text-gray-600', 'font-normal text-gray-400', 'text-gray-300 font-normal mx-0.5')}</div>
                </div>
                <span class="font-bold text-gray-800 shrink-0 whitespace-nowrap">${it.billAmount.toLocaleString()}원</span>
            </div>`).join('')}</div>`;

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-pink-100 pb-3">
            <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                    ${getOwnerBadgeHtml(card.owner)}
                    <h3 class="title-font text-xl text-pink-900">${escHtml(card.name)}${getAsset5ClosedBadge(card)} 미결제 상세</h3>
                </div>
                <div class="text-[11px] text-gray-500 mt-0.5">${todayStr} 기준 · 매월 ${card.payDay}일 결제 · 출금: ${getAsset5LabelHtml(card.linkedAccount)}</div>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="bg-pink-50 p-3.5 rounded-2xl border border-pink-200 space-y-2 text-xs">
            <div class="flex justify-between items-baseline">
                <span class="font-bold text-pink-900">카드 전체 미결제 총액</span>
                <span class="text-2xl font-bold text-rose-600">${finalUnpaid.toLocaleString()}원</span>
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div class="bg-white p-2 rounded-xl border border-pink-100 flex justify-between"><span class="text-gray-500">일시불 미결제</span><span class="font-bold text-gray-800">${lumpSumUnpaid.toLocaleString()}원</span></div>
                <div class="bg-white p-2 rounded-xl border border-purple-100 flex justify-between"><span class="text-purple-700">할부 잔액</span><span class="font-bold text-purple-800">${instRemain.toLocaleString()}원</span></div>
            </div>
            <div class="border-t border-pink-200 pt-2 space-y-1 text-[11px] text-gray-600">
                <div class="flex justify-between"><span>오늘까지 누적 사용액 (${pastAndTodayTxs.length}건)</span><span class="font-bold text-gray-800">+${totalUsedToToday.toLocaleString()}원</span></div>
                ${revolvingInit > 0 ? `<div class="flex justify-between"><span>초기·리볼빙 이월잔액</span><span class="font-bold text-rose-600">+${revolvingInit.toLocaleString()}원</span></div>` : ''}
                ${totalSettledCleared > 0 ? `<div class="flex justify-between"><span>결제 대금 정산 차감 (${settlements.length}건)</span><span class="font-bold text-blue-600">-${totalSettledCleared.toLocaleString()}원</span></div>` : ''}
                ${totalPrepaid > 0 ? `<div class="flex justify-between"><span>선결제 차감 (${prepays.length}건)</span><span class="font-bold text-orange-600">-${totalPrepaid.toLocaleString()}원</span></div>` : ''}
            </div>
        </div>

        ${noticesHtml ? `<div class="space-y-1.5">${noticesHtml}</div>` : ''}

        <div class="space-y-1.5">
            <div class="text-xs font-bold text-gray-700">청구월별 미결제 구성</div>
            ${monthsHtml}
        </div>

        <div class="space-y-1.5">
            <div class="flex justify-between items-center text-xs">
                <span class="font-bold text-gray-700">미결제 포함 지출 내역 (${unsettledItemsToToday.length}건)</span>
                <span class="text-[10px] text-gray-400">할부 잔여 회차 포함</span>
            </div>
            ${itemsHtml}
        </div>

        <div class="flex gap-2 pt-2 border-t border-gray-100">
            <button onclick="closeCustomModal(); switchMainTab('tab2');" class="flex-1 py-2.5 btn-pink rounded-xl text-xs shadow-sm">결제·출금 탭에서 대금 정산</button>
            <button type="button" onclick="closeCustomModal()" class="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold shrink-0 whitespace-nowrap">닫기</button>
        </div>`);
}

function renderAsset5DonutChart(groupTotals, totalAssets) {
    const donutEl = document.getElementById('asset5DonutChart');
    const centerEl = document.getElementById('asset5DonutCenter');
    const legendEl = document.getElementById('asset5DonutLegend');
    if (!donutEl) return;

    const sumPos = Object.values(groupTotals).reduce((s, v) => s + v, 0);
    centerEl.textContent = `${totalAssets.toLocaleString()}원`;

    if (sumPos <= 0) {
        donutEl.style.background = '#E5E7EB';
        legendEl.innerHTML = `<div class="text-xs text-gray-400 py-4 text-center">자산 내역이 없습니다.</div>`;
        return;
    }

    const entries = ASSET_GROUP_ORDER
        .map(k => ({ key: k, ...ASSET_GROUP_META[k], val: groupTotals[k] || 0 }))
        .filter(x => x.val > 0);

    let accDeg = 0;
    const stops = entries.map(e => {
        const deg = (e.val / sumPos) * 360;
        const seg = `${e.color} ${accDeg.toFixed(1)}deg ${(accDeg + deg).toFixed(1)}deg`;
        accDeg += deg;
        return seg;
    });
    donutEl.style.background = `conic-gradient(${stops.join(', ')})`;

    legendEl.innerHTML = entries.map(e => {
        const pct = ((e.val / sumPos) * 100).toFixed(1);
        return `
            <div class="flex justify-between items-center text-xs bg-white p-2 rounded-xl border border-amber-100">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="w-3 h-3 rounded-full shrink-0" style="background-color:${e.color}"></span>
                    <span class="font-bold text-gray-700 truncate">${e.short}</span>
                    <span class="text-[11px] text-gray-400">${pct}%</span>
                </div>
                <span class="font-bold text-gray-800 shrink-0">${e.val.toLocaleString()}원</span>
            </div>`;
    }).join('');
}

function renderAsset5TrendChart() {
    const chartEl = document.getElementById('asset5TrendChart');
    const titleEl = document.getElementById('asset5TrendTitle');
    if (!chartEl) return;

    const isSnapshot = (asset5TrendMode === 'snapshot');
    const isYear = (asset5TrendMode === 'year');
    const curY = todayObj.getFullYear(), curM = todayObj.getMonth() + 1;
    const curYM = formatYM(curY, curM);
    const firstYM = getAssetFirstRecordYM(curYM);

    if (isSnapshot) {
        const subTitleMap = {
            quarter: '분기별 순자산 추이 (3·6·9·12월 말)',
            half: '반기별 순자산 추이 (6·12월 말)',
            year: '연간 순자산 추이 (매년 12월 말)'
        };
        titleEl.textContent = subTitleMap[asset5TrendSubMode] || subTitleMap.quarter;

        const { visibleRows, hiddenManualAllCount } = getVisibleSnapshotsForCurrentUser(asset5TrendSubMode);
        if (visibleRows.length === 0) {
            chartEl.style.gridTemplateColumns = '1fr';
            chartEl.style.minWidth = '';
            const emptyCadenceMsg = asset5TrendSubMode === 'half'
                ? '저장된 반기(6월·12월 말) 결산 기록이 없습니다.'
                : (asset5TrendSubMode === 'year'
                    ? '저장된 연간(12월 말) 결산 기록이 없습니다.'
                    : '저장된 분기 자산 결산 기록이 없습니다.');
            const extraNote = hiddenManualAllCount > 0
                ? `<div class="text-[11px] text-amber-700">※ 수동 입력(전체 기준) 결산 ${hiddenManualAllCount}건은 상단 [전체 합산] 보기에서 표시됩니다.</div>`
                : '';
            chartEl.innerHTML = `
                <div class="flex flex-col items-center justify-center h-full text-center gap-2.5 py-6 px-3 bg-gray-50 rounded-2xl border border-gray-100">
                    <div class="text-xs text-gray-500 font-bold">${emptyCadenceMsg}</div>
                    ${extraNote}
                    <div class="flex flex-wrap justify-center gap-2">
                        <button type="button" onclick="openSaveAssetSnapshotModal()" class="px-3 py-1.5 btn-yellow rounded-xl text-xs shadow-sm whitespace-nowrap">+ 결산 저장</button>
                        <button type="button" onclick="openManualAssetSnapshotModal()" class="px-3 py-1.5 bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 font-bold rounded-xl text-xs whitespace-nowrap">+ 과거 결산 입력</button>
                    </div>
                </div>`;
            return;
        }

        const points = visibleRows.map((row, idx) => ({
            label: formatSnapshotShortLabel(row.snap.periodKey, asset5TrendSubMode),
            fullLabel: formatSnapshotPeriodLabel(row.snap.periodKey),
            amt: row.view.netWorth,
            active: idx === visibleRows.length - 1,
            periodKey: row.snap.periodKey
        }));
        const maxAbs = Math.max(...points.map(p => Math.abs(p.amt)), 1);
        chartEl.style.gridTemplateColumns = `repeat(${points.length}, minmax(0, 1fr))`;
        chartEl.style.minWidth = points.length > 6 ? `${points.length * 64}px` : '';

        chartEl.innerHTML = points.map(p => {
            const isPos = p.amt > 0;
            const isNeg = p.amt < 0;
            const hPct = p.amt !== 0 ? Math.max(10, Math.round((Math.abs(p.amt) / maxAbs) * 76)) : 0;
            const txt = formatManWonRounded(p.amt);
            const barW = points.length > 8 ? 'max-w-[26px]' : 'max-w-[36px]';
            const posColor = p.active ? 'bg-blue-500' : 'bg-blue-300';
            const negColor = p.active ? 'bg-rose-500' : 'bg-rose-300';

            return `
                <div onclick="openAssetSnapshotDetailModal('${p.periodKey}', '${asset5TrendSubMode}')" class="flex flex-col items-center h-full px-0.5 cursor-pointer hover:opacity-80 transition" title="${p.fullLabel}: 순자산 ${p.amt.toLocaleString()}원 (클릭하여 상세 보기)">
                    <div class="w-full h-20 flex flex-col justify-end items-center gap-0.5 pb-0.5">
                        ${isPos ? `<span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-blue-700' : 'text-blue-500'}">${txt}</span>
                                   <div class="w-full ${barW} rounded-t-md transition-all ${posColor}" style="height:${hPct}%"></div>` : ''}
                        ${!isPos && !isNeg ? `<span class="text-[10px] font-bold text-gray-400">0</span>` : ''}
                    </div>
                    <div class="w-full border-t border-gray-300"></div>
                    <div class="w-full h-20 flex flex-col justify-start items-center gap-0.5 pt-0.5">
                        ${isNeg ? `<div class="w-full ${barW} rounded-b-md transition-all ${negColor}" style="height:${hPct}%"></div>
                                   <span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-rose-600' : 'text-rose-400'}">${txt}</span>` : ''}
                    </div>
                    <span class="text-[11px] font-bold whitespace-nowrap mt-1 ${p.active ? 'text-gray-900' : 'text-gray-500'}">${p.label}</span>
                </div>`;
        }).join('');
        return;
    }

    titleEl.textContent = isYear ? `${curY}년 월별 순자산 추이` : '최근 6개월 순자산 추이';

    const points = [];
    if (isYear) {
        for (let m = 1; m <= 12; m++) {
            const ymStr = formatYM(curY, m);
            const isEmpty = (ymStr < firstYM || ymStr > curYM);
            let amt = 0;
            if (!isEmpty) {
                const lastD = new Date(curY, m, 0).getDate();
                const dStr = (m === curM) ? formatYMD(new Date()) : `${curY}-${String(m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
                amt = computeAssetSnapshotAsOf(dStr).netWorth;
            }
            points.push({ label: `${m}월`, amt, active: m === curM, isEmpty });
        }
    } else {
        for (let off = -5; off <= 0; off++) {
            const ym = addMonthToYM(curY, curM, off);
            const ymStr = formatYM(ym.y, ym.m);
            const isEmpty = (ymStr < firstYM || ymStr > curYM);
            let amt = 0;
            if (!isEmpty) {
                const lastD = new Date(ym.y, ym.m, 0).getDate();
                const dStr = off === 0 ? formatYMD(new Date()) : `${ym.y}-${String(ym.m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
                amt = computeAssetSnapshotAsOf(dStr).netWorth;
            }
            points.push({ label: `${ym.m}월`, amt, active: off === 0, isEmpty });
        }
    }

    const activePts = points.filter(p => !p.isEmpty);
    const maxAbs = Math.max(...activePts.map(p => Math.abs(p.amt)), 1);
    chartEl.style.gridTemplateColumns = `repeat(${points.length}, minmax(0, 1fr))`;
    chartEl.style.minWidth = isYear ? '640px' : '';

    chartEl.innerHTML = points.map(p => {
        if (p.isEmpty) {
            return `
                <div class="flex flex-col items-center h-full px-0.5" title="${p.label}: 입력 내역 없음">
                    <div class="w-full h-20"></div>
                    <div class="w-full border-t border-gray-300"></div>
                    <div class="w-full h-20"></div>
                    <span class="text-[11px] font-bold whitespace-nowrap mt-1 text-gray-300">${p.label}</span>
                </div>`;
        }

        const isPos = p.amt > 0;
        const isNeg = p.amt < 0;
        const hPct = p.amt !== 0 ? Math.max(10, Math.round((Math.abs(p.amt) / maxAbs) * 76)) : 0;
        const txt = formatManWonRounded(p.amt);
        const barW = isYear ? 'max-w-[24px]' : 'max-w-[32px]';
        const posColor = p.active ? 'bg-blue-500' : 'bg-blue-300';
        const negColor = p.active ? 'bg-rose-500' : 'bg-rose-300';

        return `
            <div class="flex flex-col items-center h-full px-0.5" title="${p.label}: ${p.amt.toLocaleString()}원">
                <div class="w-full h-20 flex flex-col justify-end items-center gap-0.5 pb-0.5">
                    ${isPos ? `<span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-blue-700' : 'text-blue-500'}">${txt}</span>
                               <div class="w-full ${barW} rounded-t-md transition-all ${posColor}" style="height:${hPct}%"></div>` : ''}
                    ${!isPos && !isNeg ? `<span class="text-[10px] font-bold text-gray-400">0</span>` : ''}
                </div>
                <div class="w-full border-t border-gray-300"></div>
                <div class="w-full h-20 flex flex-col justify-start items-center gap-0.5 pt-0.5">
                    ${isNeg ? `<div class="w-full ${barW} rounded-b-md transition-all ${negColor}" style="height:${hPct}%"></div>
                               <span class="text-[10px] font-bold whitespace-nowrap ${p.active ? 'text-rose-600' : 'text-rose-400'}">${txt}</span>` : ''}
                </div>
                <span class="text-[11px] font-bold whitespace-nowrap mt-1 ${p.active ? 'text-gray-900' : 'text-gray-500'}">${p.label}</span>
            </div>`;
    }).join('');
}

// =========================================================
// 잔액 보정 & 투자·실물 평가액 갱신 모달
// =========================================================
function openBalanceAdjustModal(assetId, currentVal) {
    const a = findAsset(assetId);
    if (!a) return;

    if (a.group === 'debt' && a.type === '마이너스통장') {
        const absVal = Math.abs(currentVal);
        const isNeg = currentVal < 0;
        const curText = currentVal > 0
            ? `<span class="font-bold text-sm text-blue-600">+${currentVal.toLocaleString()}원 (예치 · 자산)</span>`
            : (currentVal < 0
                ? `<span class="font-bold text-sm text-rose-600">-${absVal.toLocaleString()}원 (마이너스 · 부채)</span>`
                : `<span class="font-bold text-sm text-gray-800">0원</span>`);

        openCustomModal(`
            <h3 class="title-font text-lg text-blue-900">${getAsset5LabelHtml(a.id)} 잔액 보정</h3>
            <p class="text-xs text-gray-500">플러스(+) 잔액은 보유 자산으로, 마이너스(-) 사용액은 부채로 자동 반영됩니다.</p>
            <div class="bg-blue-50 p-3 rounded-xl text-xs flex justify-between items-center">
                <span class="text-gray-600">현재 계산된 잔액</span>
                ${curText}
            </div>
            <div class="space-y-2.5 text-xs">
                <label class="block font-bold text-gray-600">실제 통장 잔액 상태</label>
                <div class="grid grid-cols-2 gap-2">
                    <label class="flex items-center justify-center gap-1.5 p-2.5 rounded-xl border border-blue-200 bg-blue-50 cursor-pointer font-bold text-blue-800">
                        <input type="radio" name="modalMinusSign" value="plus" ${!isNeg ? 'checked' : ''} class="accent-blue-500">
                        <span>+ 플러스 (예치)</span>
                    </label>
                    <label class="flex items-center justify-center gap-1.5 p-2.5 rounded-xl border border-rose-200 bg-rose-50 cursor-pointer font-bold text-rose-700">
                        <input type="radio" name="modalMinusSign" value="minus" ${isNeg ? 'checked' : ''} class="accent-rose-500">
                        <span>- 마이너스 (부채)</span>
                    </label>
                </div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">실제 확인된 금액 (원)</label>
                    <div class="relative">
                        <input type="text" inputmode="numeric" id="modalAdjustBalanceVal" oninput="formatCommaInput(this)" value="${formatNumberToInput(absVal, true)}" placeholder="금액 입력" class="w-full p-2.5 pr-8 border border-blue-300 rounded-xl text-sm font-bold text-right">
                        <button type="button" onclick="clearNumericInput('modalAdjustBalanceVal')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                    </div>
                </div>
            </div>
            <div class="flex justify-end gap-2 pt-2">
                <button onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">취소</button>
                <button onclick="saveMinusBalanceAdjust('${a.id}', ${currentVal})" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">잔액 맞추기</button>
            </div>`);
        return;
    }

    openCustomModal(`
        <h3 class="title-font text-lg text-blue-900">${getAsset5LabelHtml(a.id)} 잔액 보정</h3>
        <p class="text-xs text-gray-500">실제 은행 앱 잔액과 차이가 날 때 지출·수입 통계에 영향을 주지 않고 현재 잔액을 바로 맞춥니다.</p>
        <div class="bg-blue-50 p-3 rounded-xl text-xs flex justify-between items-center">
            <span class="text-gray-600">현재 계산된 잔액</span>
            <span class="font-bold text-sm text-gray-800">${currentVal.toLocaleString()}원</span>
        </div>
        <div class="space-y-2 text-xs">
            <label class="block font-bold text-gray-600">실제 확인된 현재 잔액 (원)</label>
            <div class="relative">
                <input type="text" inputmode="numeric" id="modalAdjustBalanceVal" oninput="formatCommaInput(this)" value="${formatNumberToInput(currentVal, true)}" placeholder="금액 입력" class="w-full p-2.5 pr-8 border border-blue-300 rounded-xl text-sm font-bold text-right">
                <button type="button" onclick="clearNumericInput('modalAdjustBalanceVal')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
            </div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
            <button onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button onclick="saveBalanceAdjust('${a.id}', ${currentVal})" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">잔액 맞추기</button>
        </div>`);
}

function saveMinusBalanceAdjust(assetId, currentSignedCash) {
    const a = findAsset(assetId);
    if (!a) return;
    const sign = document.querySelector('input[name="modalMinusSign"]:checked')?.value || 'minus';
    const absAmt = parseCommaNumber(document.getElementById('modalAdjustBalanceVal').value);
    const targetSignedCash = (sign === 'minus') ? -absAmt : absAmt;
    const targetDebtBal = -targetSignedCash;
    const currentDebtBal = -currentSignedCash;
    const diffDebt = targetDebtBal - currentDebtBal;
    a.initBalance = (Number(a.initBalance) || 0) + diffDebt;
    closeCustomModal();
    saveDb();
}

function saveBalanceAdjust(assetId, currentVal) {
    const a = findAsset(assetId);
    if (!a) return;
    const targetVal = parseCommaNumber(document.getElementById('modalAdjustBalanceVal').value);
    const diff = targetVal - currentVal;
    a.initBalance = (Number(a.initBalance) || 0) + diff;
    closeCustomModal();
    saveDb();
}

function openValuationModal(assetId, costBasis, currentVal) {
    const a = findAsset(assetId);
    if (!a) return;
    openCustomModal(`
        <h3 class="title-font text-lg text-purple-900">${getAsset5LabelHtml(a.id)} 평가액 갱신</h3>
        <p class="text-xs text-gray-500">증권사 앱이나 시세에서 확인한 현재 평가금액을 입력해 주세요. 이후 새로 매수(이체)하는 금액은 이 평가액에 자동으로 더해집니다.</p>
        <div class="bg-purple-50 p-3 rounded-xl text-xs space-y-1">
            <div class="flex justify-between"><span class="text-gray-600">누적 투자 원금 (이체 합계)</span><span class="font-bold text-gray-800">${costBasis.toLocaleString()}원</span></div>
            <div class="flex justify-between"><span class="text-gray-600">직전 반영된 평가액</span><span class="font-bold text-purple-800">${currentVal.toLocaleString()}원</span></div>
        </div>
        <div class="space-y-2 text-xs">
            <label class="block font-bold text-gray-600">현재 평가금액 (원)</label>
            <div class="relative">
                <input type="text" inputmode="numeric" id="modalValuationVal" oninput="formatCommaInput(this)" value="${formatNumberToInput(currentVal, true)}" placeholder="금액 입력" class="w-full p-2.5 pr-8 border border-purple-300 rounded-xl text-sm font-bold text-right">
                <button type="button" onclick="clearNumericInput('modalValuationVal')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
            </div>
        </div>
        <div class="flex justify-between items-center pt-2">
            <button onclick="resetValuationOffset('${a.id}')" class="text-xs text-gray-500 underline font-bold">원금 기준으로 초기화</button>
            <div class="flex gap-2">
                <button onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">취소</button>
                <button onclick="saveValuationUpdate('${a.id}', ${costBasis})" class="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs shadow-sm">평가액 저장</button>
            </div>
        </div>`);
}

function saveValuationUpdate(assetId, costBasis) {
    const a = findAsset(assetId);
    if (!a) return;
    const targetVal = parseCommaNumber(document.getElementById('modalValuationVal').value);
    a.valuationOffset = targetVal - costBasis;
    closeCustomModal();
    saveDb();
}

function resetValuationOffset(assetId) {
    const a = findAsset(assetId);
    if (!a) return;
    a.valuationOffset = 0;
    closeCustomModal();
    saveDb();
}

// =========================================================
// 분기 자산 결산 (3·6·9·12월 말 저장 · 분기/반기/연간 추이 · 과거 수동 입력 · 엑셀 다운로드)
// =========================================================
function getQuarterFromPeriodKey(periodKey, fallbackQuarter = 4) {
    if (!periodKey || !String(periodKey).includes('-')) return Number(fallbackQuarter) || 4;
    const m = Number(String(periodKey).split('-')[1]) || 0;
    if (m === 3) return 1;
    if (m === 6) return 2;
    if (m === 9) return 3;
    if (m === 12) return 4;
    return Number(fallbackQuarter) || 4;
}

function getQuarterPeriodKey(year, quarter) {
    const mMap = { 1: '03', 2: '06', 3: '09', 4: '12' };
    return `${year}-${mMap[Number(quarter)] || '12'}`;
}

function getQuarterAsOfDate(year, quarter) {
    const dMap = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' };
    return `${year}-${dMap[Number(quarter)] || '12-31'}`;
}

function formatSnapshotPeriodLabel(periodKey) {
    if (!periodKey || !String(periodKey).includes('-')) return periodKey || '-';
    const [y, m] = String(periodKey).split('-').map(Number);
    const q = getQuarterFromPeriodKey(periodKey);
    return `${y}년 ${q}분기 (${m}월 말)`;
}

function formatSnapshotShortLabel(periodKey, cadence = 'quarter') {
    if (!periodKey || !String(periodKey).includes('-')) return periodKey || '-';
    const [yStr, mStr] = String(periodKey).split('-');
    const y2 = String(yStr).slice(2);
    const m = Number(mStr);
    const q = getQuarterFromPeriodKey(periodKey);
    if (cadence === 'year') return `${yStr}년`;
    if (cadence === 'half') return `${y2}.${m === 6 ? '상' : '하'}`;
    return `${y2}.${q}Q`;
}

function matchesSnapshotCadence(snap, cadence = 'quarter') {
    if (!snap) return false;
    const q = Number(snap.quarter) || getQuarterFromPeriodKey(snap.periodKey);
    if (cadence === 'half') return q === 2 || q === 4;
    if (cadence === 'year') return q === 4;
    return true;
}

// 매 분기 말 전후 (25일 ~ 익월 5일) 결산 안내 대상 반환
function getRecommendedQuarterTarget(now = new Date()) {
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();

    if ((m === 3 && d >= 25) || (m === 4 && d <= 5)) {
        return { year: y, quarter: 1, periodKey: `${y}-03`, asOfDate: `${y}-03-31` };
    }
    if ((m === 6 && d >= 25) || (m === 7 && d <= 5)) {
        return { year: y, quarter: 2, periodKey: `${y}-06`, asOfDate: `${y}-06-30` };
    }
    if ((m === 9 && d >= 25) || (m === 10 && d <= 5)) {
        return { year: y, quarter: 3, periodKey: `${y}-09`, asOfDate: `${y}-09-30` };
    }
    if (m === 12 && d >= 25) {
        return { year: y, quarter: 4, periodKey: `${y}-12`, asOfDate: `${y}-12-31` };
    }
    if (m === 1 && d <= 5) {
        return { year: y - 1, quarter: 4, periodKey: `${y - 1}-12`, asOfDate: `${y - 1}-12-31` };
    }
    return null;
}

function getDefaultQuarterForModal(now = new Date()) {
    const rec = getRecommendedQuarterTarget(now);
    if (rec) return { year: rec.year, quarter: rec.quarter };
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    return { year: y, quarter: Math.ceil(m / 3) };
}

function getSortedAssetSnapshots() {
    return [...(db.assetSnapshots || [])].sort((a, b) =>
        String(a.periodKey || '').localeCompare(String(b.periodKey || ''))
    );
}

// 저장된 스냅샷 1건을 현재 상단 사용자 필터 기준으로 집계 (ignoreUserFilter=true 시 전체 합산)
function getEffectiveSnapshotView(snap, ignoreUserFilter = false) {
    if (!snap) return null;
    if (!snap.isManual && Array.isArray(snap.bankItems)) {
        const bankItems = ignoreUserFilter ? [...snap.bankItems] : (snap.bankItems || []).filter(b => matchesGlobalUser(b.owner));
        const debtItems = ignoreUserFilter ? [...(snap.debtItems || [])] : (snap.debtItems || []).filter(d => matchesGlobalUser(d.owner));
        const cardDebtItems = ignoreUserFilter ? [...(snap.cardDebtItems || [])] : (snap.cardDebtItems || []).filter(c => matchesGlobalUser(c.owner));

        const groupTotals = { cash: 0, voucher: 0, saving: 0, invest: 0, real: 0 };
        let totalAssets = 0;
        let totalDebts = 0;

        bankItems.forEach(b => {
            const val = Number(b.currentVal) || 0;
            totalAssets += val;
            const gKey = b.groupKey || 'cash';
            if (groupTotals[gKey] !== undefined) groupTotals[gKey] += Math.max(0, val);
        });
        debtItems.forEach(d => { totalDebts += Math.max(0, Number(d.balance) || 0); });
        cardDebtItems.forEach(c => { totalDebts += Math.max(0, Number(c.unpaid) || 0); });

        return {
            totalAssets,
            totalDebts,
            netWorth: totalAssets - totalDebts,
            groupTotals,
            bankItems,
            debtItems,
            cardDebtItems,
            isManual: false,
            ownerScope: (ignoreUserFilter || isAllGlobalUsersSelected()) ? '전체' : getGlobalUserShortLabel()
        };
    }

    const t = snap.totals || {};
    const gt = t.groupTotals || {};
    const groupTotals = {
        cash: Number(gt.cash) || 0,
        voucher: Number(gt.voucher) || 0,
        saving: Number(gt.saving) || 0,
        invest: Number(gt.invest) || 0,
        real: Number(gt.real) || 0
    };
    const totalAssets = Number(t.totalAssets) || Object.values(groupTotals).reduce((s, v) => s + v, 0);
    const totalDebts = Number(t.totalDebts) || 0;
    return {
        totalAssets,
        totalDebts,
        netWorth: totalAssets - totalDebts,
        groupTotals,
        bankItems: [],
        debtItems: [],
        cardDebtItems: [],
        isManual: true,
        ownerScope: snap.ownerScope || '전체'
    };
}

function getVisibleSnapshotsForCurrentUser(cadence = 'quarter') {
    const allSorted = getSortedAssetSnapshots();
    const isAll = isAllGlobalUsersSelected();
    let hiddenManualAllCount = 0;
    const visibleRows = [];

    allSorted.forEach(snap => {
        if (!matchesSnapshotCadence(snap, cadence)) return;
        if (snap.isManual) {
            const scope = snap.ownerScope || '전체';
            if (!isAll) {
                if (scope === '전체') {
                    hiddenManualAllCount++;
                    return;
                }
                if (!matchesGlobalUser(scope)) return;
            }
        }
        visibleRows.push({ snap, view: getEffectiveSnapshotView(snap) });
    });

    // 선택된 주기 내에서 직전 결산 대비 순자산 증감액 및 증감률(절댓값 기준) 계산
    visibleRows.forEach((row, idx) => {
        if (idx === 0) {
            row.prevNet = null;
            row.diffNet = null;
            row.diffPct = null;
            row.prevKey = '';
        } else {
            const prevNet = visibleRows[idx - 1].view.netWorth;
            row.prevNet = prevNet;
            row.diffNet = row.view.netWorth - prevNet;
            row.diffPct = calcSnapshotDiffPct(row.diffNet, prevNet);
            row.prevKey = visibleRows[idx - 1].snap.periodKey;
        }
    });

    return { allSorted, visibleRows, hiddenManualAllCount };
}

// 순자산 증감률 계산 (방식 1: 증감액 / |직전 순자산| * 100, 직전 0원일 때 null)
function calcSnapshotDiffPct(diffNet, prevNet) {
    if (diffNet === null || prevNet === null || prevNet === undefined) return null;
    const denom = Math.abs(Number(prevNet) || 0);
    if (denom === 0) return null;
    return (diffNet / denom) * 100;
}

function formatSnapshotDiffPctText(diffPct) {
    if (diffPct === null || diffPct === undefined || !isFinite(diffPct)) return '';
    const rounded = Math.round(diffPct * 10) / 10;
    if (rounded === 0) return '0.0%';
    return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`;
}

function renderAsset5HalfYearBanner() {
    const bannerEl = document.getElementById('asset5HalfYearBanner');
    if (!bannerEl) return;

    const target = getRecommendedQuarterTarget(new Date());
    if (!target) {
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
        return;
    }

    const alreadySaved = (db.assetSnapshots || []).some(s => s.periodKey === target.periodKey);
    if (alreadySaved) {
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
        return;
    }

    bannerEl.classList.remove('hidden');
    bannerEl.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap min-w-0">
            <span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 font-bold text-[10px] shrink-0">분기 자산 결산 시기</span>
            <span class="text-gray-700 leading-snug"><b>${formatSnapshotPeriodLabel(target.periodKey)}</b> 결산 기록이 아직 없습니다. 평가액 갱신과 잔액 보정을 마친 뒤 저장해 보세요.</span>
        </div>
        <button type="button" onclick="openSaveAssetSnapshotModal(${target.year}, ${target.quarter})" class="px-3 py-1.5 btn-yellow rounded-xl text-xs shadow-sm whitespace-nowrap shrink-0 ml-auto">${target.year}년 ${target.quarter}분기 결산 저장</button>`;
}

function renderAsset5SnapshotList() {
    const listEl = document.getElementById('asset5SnapshotList');
    const badgeEl = document.getElementById('asset5SnapshotCountBadge');
    updateAsset5SnapshotFilterButtons();

    const { allSorted, visibleRows, hiddenManualAllCount } = getVisibleSnapshotsForCurrentUser(asset5SnapshotFilter);

    if (badgeEl) badgeEl.textContent = `${allSorted.length}건`;
    if (!listEl) return;

    const diffHeaderLabel = asset5SnapshotFilter === 'year'
        ? '전년 말 대비'
        : (asset5SnapshotFilter === 'half' ? '전반기 대비' : '전분기 대비');

    if (visibleRows.length === 0) {
        const emptyMsg = asset5SnapshotFilter === 'half'
            ? '반기(6월·12월 말)에 해당하는 결산 기록이 없습니다.'
            : (asset5SnapshotFilter === 'year'
                ? '연간(12월 말)에 해당하는 결산 기록이 없습니다.'
                : '저장된 자산 결산 기록이 없습니다. 상단의 <b>[+ 결산 저장]</b> 또는 <b>[+ 과거 결산 입력]</b>으로 분기 말 자산을 보관해 보세요.');
        const extraNote = hiddenManualAllCount > 0
            ? `<div class="text-[11px] text-amber-700 mt-1">※ 수동 입력(전체 기준) ${hiddenManualAllCount}건은 상단 [전체 합산] 보기에서 확인할 수 있습니다.</div>`
            : '';
        listEl.innerHTML = `
            <div class="bg-gray-50 p-6 rounded-2xl border border-gray-200 text-center text-xs text-gray-400">
                ${emptyMsg}
                ${extraNote}
            </div>`;
        return;
    }

    // 최신 결산이 위로 오도록 역순 표시 (증감은 시간순 직전 기록 기준 · 기본 최근 4건)
    const SNAPSHOT_DEFAULT_LIMIT = 4;
    const allDisplayRows = [...visibleRows].reverse();
    const hiddenOldCount = Math.max(0, allDisplayRows.length - SNAPSHOT_DEFAULT_LIMIT);
    const displayRows = (asset5SnapshotShowAll || hiddenOldCount === 0)
        ? allDisplayRows
        : allDisplayRows.slice(0, SNAPSHOT_DEFAULT_LIMIT);

    const formatDiffTableHtml = (diffNet, diffPct) => {
        if (diffNet === null) return `<span class="text-gray-400">최초 기록</span>`;
        if (diffNet === 0) return `<span class="text-gray-500">변동 없음</span>`;
        const pctTxt = formatSnapshotDiffPctText(diffPct);
        const amtCls = diffNet > 0 ? 'text-blue-600' : 'text-rose-500';
        const pctCls = diffNet > 0 ? 'text-blue-500' : 'text-rose-400';
        const amtTxt = `${diffNet > 0 ? '+' : ''}${diffNet.toLocaleString()}원`;
        return `<div class="relative font-bold ${amtCls}">${amtTxt}${pctTxt ? `<span class="absolute top-full right-0 mt-0.5 text-[10px] ${pctCls} font-bold leading-none whitespace-nowrap">(${pctTxt})</span>` : ''}</div>`;
    };

    const formatDiffInlineHtml = (diffNet, diffPct) => {
        if (diffNet === null) return `<span class="text-gray-400">최초 기록</span>`;
        if (diffNet === 0) return `<span class="text-gray-500">변동 없음</span>`;
        const pctTxt = formatSnapshotDiffPctText(diffPct);
        const pctSuffix = pctTxt ? ` (${pctTxt})` : '';
        if (diffNet > 0) return `<span class="text-blue-600 font-bold">+${diffNet.toLocaleString()}원${pctSuffix}</span>`;
        return `<span class="text-rose-500 font-bold">${diffNet.toLocaleString()}원${pctSuffix}</span>`;
    };

    const noticeHtml = hiddenManualAllCount > 0
        ? `<div class="text-[11px] text-amber-800 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2 mb-2.5">※ 수동 입력(전체 기준) ${hiddenManualAllCount}건은 현재 사용자 필터와 기준이 달라 숨겨졌습니다. [전체 합산]에서 모두 확인할 수 있습니다.</div>`
        : '';

    const pcTableHtml = `
        <div class="hidden md:block rounded-2xl border border-gray-200 overflow-x-auto">
            <table class="w-full min-w-[900px] table-fixed text-left border-collapse text-xs">
                <colgroup>
                    <col class="w-[15.5%]">
                    <col class="w-[12%]">
                    <col class="w-[12%]">
                    <col class="w-[12%]">
                    <col class="w-[13%]">
                    <col class="w-[26%]">
                    <col class="w-[9.5%]">
                </colgroup>
                <thead class="bg-gray-50 text-gray-500 border-b border-gray-200">
                    <tr>
                        <th class="py-2.5 px-3 text-center whitespace-nowrap">결산 시점</th>
                        <th class="py-2.5 px-2.5 text-center whitespace-nowrap">총 자산</th>
                        <th class="py-2.5 px-2.5 text-center whitespace-nowrap">총 부채</th>
                        <th class="py-2.5 px-2.5 text-center whitespace-nowrap">순자산</th>
                        <th class="py-2.5 px-2.5 text-center whitespace-nowrap">${diffHeaderLabel}</th>
                        <th class="py-2.5 px-3 border-l border-gray-100 text-center whitespace-nowrap">메모</th>
                        <th class="py-2.5 px-2 text-center whitespace-nowrap">관리</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 bg-white">
                    ${displayRows.map(({ snap, view, diffNet, diffPct }) => {
                        return `
                            <tr onclick="openAssetSnapshotDetailModal('${snap.periodKey}', '${asset5SnapshotFilter}')" class="hover:bg-amber-50/40 cursor-pointer transition">
                                <td class="py-3 px-3 font-bold text-gray-800 whitespace-nowrap">
                                    <div>${formatSnapshotPeriodLabel(snap.periodKey)}</div>
                                    <div class="text-[10px] text-gray-400 font-normal">저장일 ${escHtml(snap.savedAt || '-')}</div>
                                </td>
                                <td class="py-3 px-2.5 text-right font-bold text-blue-600 whitespace-nowrap">${view.totalAssets.toLocaleString()}원</td>
                                <td class="py-3 px-2.5 text-right font-bold text-rose-500 whitespace-nowrap">${view.totalDebts.toLocaleString()}원</td>
                                <td class="py-3 px-2.5 text-right font-bold whitespace-nowrap ${view.netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'}">${view.netWorth.toLocaleString()}원</td>
                                <td class="py-3 pl-2 pr-4 text-right whitespace-nowrap">${formatDiffTableHtml(diffNet, diffPct)}</td>
                                <td class="py-3 pl-4 pr-3 border-l border-gray-100 align-middle">
                                    ${snap.memo ? `<div class="text-[11px] text-gray-600 line-clamp-2 break-words leading-snug" title="${escHtml(snap.memo)}">${escHtml(snap.memo)}</div>` : `<span class="text-[11px] text-gray-300">-</span>`}
                                </td>
                                <td class="py-3 px-2 text-center whitespace-nowrap space-x-1" onclick="event.stopPropagation()">
                                    <button type="button" onclick="openAssetSnapshotDetailModal('${snap.periodKey}', '${asset5SnapshotFilter}')" class="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-bold">상세</button>
                                    <button type="button" onclick="deleteAssetSnapshot('${snap.periodKey}')" class="px-2 py-0.5 bg-red-50 hover:bg-red-100 rounded text-red-600 font-bold">삭제</button>
                                </td>
                            </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;

    const mobileCardsHtml = `
        <div class="md:hidden space-y-2.5">
            ${displayRows.map(({ snap, view, diffNet, diffPct }) => {
                return `
                    <div onclick="openAssetSnapshotDetailModal('${snap.periodKey}', '${asset5SnapshotFilter}')" class="bg-gray-50 p-3.5 rounded-2xl border border-gray-200 space-y-2 text-xs cursor-pointer transition">
                        <div class="flex justify-between items-start gap-2">
                            <div class="space-y-0.5 min-w-0">
                                <div class="font-bold text-sm text-gray-800">${formatSnapshotPeriodLabel(snap.periodKey)}</div>
                                <div class="text-[10px] text-gray-400">저장일 ${escHtml(snap.savedAt || '-')}</div>
                            </div>
                            <div class="text-right shrink-0">
                                <div class="font-bold text-sm ${view.netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'}">${view.netWorth.toLocaleString()}원</div>
                                <div class="text-[10px] mt-0.5">${diffHeaderLabel} ${formatDiffInlineHtml(diffNet, diffPct)}</div>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-2 text-[11px] bg-white p-2 rounded-xl border border-gray-100">
                            <div class="flex justify-between"><span class="text-gray-500">총 자산</span><span class="font-bold text-blue-600">${view.totalAssets.toLocaleString()}원</span></div>
                            <div class="flex justify-between"><span class="text-gray-500">총 부채</span><span class="font-bold text-rose-500">${view.totalDebts.toLocaleString()}원</span></div>
                        </div>
                        ${snap.memo ? `<div class="text-[11px] text-gray-600 line-clamp-2 break-words leading-snug">메모: ${escHtml(snap.memo)}</div>` : ''}
                        <div class="flex justify-end gap-1.5 pt-1 border-t border-gray-200" onclick="event.stopPropagation()">
                            <button type="button" onclick="openAssetSnapshotDetailModal('${snap.periodKey}', '${asset5SnapshotFilter}')" class="px-2.5 py-1 bg-white border border-gray-200 hover:bg-gray-100 rounded-lg font-bold text-[11px] text-gray-700">상세 보기</button>
                            <button type="button" onclick="deleteAssetSnapshot('${snap.periodKey}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg font-bold text-[11px] text-red-600">삭제</button>
                        </div>
                    </div>`;
            }).join('')}
        </div>`;

    const moreBtnHtml = hiddenOldCount > 0
        ? `<button type="button" onclick="toggleAsset5SnapshotShowAll()" class="w-full py-2 mt-2.5 bg-gray-50 hover:bg-amber-50 border border-gray-200 hover:border-amber-200 text-gray-600 hover:text-amber-900 rounded-xl text-xs font-bold transition">
               ${asset5SnapshotShowAll ? `최근 ${SNAPSHOT_DEFAULT_LIMIT}건만 보기 ▲` : `이전 결산 기록 ${hiddenOldCount}건 더 보기 ▼`}
           </button>`
        : '';

    listEl.innerHTML = noticeHtml + pcTableHtml + mobileCardsHtml + moreBtnHtml;
}

// =========================================================
// 현재 자산 기준 분기 결산 저장 모달
// =========================================================
function openSaveAssetSnapshotModal(defaultYear, defaultQuarter) {
    const def = (defaultYear && defaultQuarter)
        ? { year: Number(defaultYear), quarter: Number(defaultQuarter) }
        : getDefaultQuarterForModal(new Date());
    const curY = todayObj.getFullYear();
    const minY = Math.min(curY - 3, def.year);
    const maxY = Math.max(curY + 1, def.year);

    let yearOpts = '';
    for (let y = maxY; y >= minY; y--) {
        yearOpts += `<option value="${y}" ${y === def.year ? 'selected' : ''}>${y}년</option>`;
    }

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-amber-100 pb-3">
            <div class="min-w-0 flex-1">
                <h3 class="title-font text-lg text-amber-900">분기 자산 결산 저장</h3>
                <p class="text-xs text-gray-500 mt-0.5">현재 계좌·부채·평가액을 분기 말 결산으로 저장합니다.</p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div>
                <label class="block font-bold text-gray-600 mb-1">결산 연도</label>
                <select id="snapSaveYear" onchange="updateSaveAssetSnapshotPreview()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">${yearOpts}</select>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">분기 구분</label>
                <select id="snapSaveQuarter" onchange="updateSaveAssetSnapshotPreview()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                    <option value="1" ${def.quarter === 1 ? 'selected' : ''}>1분기 (3월 말)</option>
                    <option value="2" ${def.quarter === 2 ? 'selected' : ''}>2분기 (6월 말 · 상반기)</option>
                    <option value="3" ${def.quarter === 3 ? 'selected' : ''}>3분기 (9월 말)</option>
                    <option value="4" ${def.quarter === 4 ? 'selected' : ''}>4분기 (12월 말 · 연간)</option>
                </select>
            </div>
        </div>

        <div id="snapSaveOverwriteNotice" class="hidden bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-[11px] text-amber-900 font-bold"></div>
        <div id="snapSavePreviewBox" class="bg-blue-50/50 border border-blue-200 rounded-2xl p-3.5 space-y-2 text-xs"></div>

        <div class="text-xs space-y-1">
            <label class="block font-bold text-gray-600">결산 메모 (선택)</label>
            <input type="text" id="snapSaveMemo" value="" autocomplete="off" placeholder="예: 분기 말 평가액 갱신 및 잔액 보정 완료" class="w-full p-2.5 border border-gray-300 rounded-xl text-xs">
            <p class="text-[11px] text-gray-400">저장 전 [보유 자산 상세]에서 투자·실물 평가액 갱신과 잔액 보정을 마치면 가장 정확합니다.</p>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs whitespace-nowrap">취소</button>
            <button type="button" onclick="confirmSaveAssetSnapshot()" class="px-4 py-2 btn-yellow rounded-xl text-xs shadow-sm whitespace-nowrap">결산 저장 확정</button>
        </div>`);

    updateSaveAssetSnapshotPreview();
}

function updateSaveAssetSnapshotPreview() {
    const year = Number(document.getElementById('snapSaveYear')?.value) || todayObj.getFullYear();
    const quarter = Number(document.getElementById('snapSaveQuarter')?.value) || 4;
    const periodKey = getQuarterPeriodKey(year, quarter);
    const asOfDate = getQuarterAsOfDate(year, quarter);
    const fullSnap = computeAssetSnapshotAsOf(asOfDate, true);
    const vis = getVisibleAsset5Lists(fullSnap);

    const existing = (db.assetSnapshots || []).find(s => s.periodKey === periodKey);
    const noticeEl = document.getElementById('snapSaveOverwriteNotice');
    if (noticeEl) {
        if (existing) {
            noticeEl.classList.remove('hidden');
            noticeEl.textContent = `이미 저장된 ${formatSnapshotPeriodLabel(periodKey)} 결산 기록(저장일 ${existing.savedAt || '-'})이 있습니다. 저장하면 새 데이터로 덮어씁니다.`;
        } else {
            noticeEl.classList.add('hidden');
        }
    }

    const previewEl = document.getElementById('snapSavePreviewBox');
    if (!previewEl) return;

    const groupLines = ASSET_GROUP_ORDER
        .map(k => ({ meta: ASSET_GROUP_META[k], val: fullSnap.groupTotals[k] || 0 }))
        .filter(x => x.val > 0)
        .map(x => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-blue-100 text-[10px] font-bold text-gray-700"><span class="w-2 h-2 rounded-full" style="background-color:${x.meta.color}"></span>${x.meta.short} ${x.val.toLocaleString()}원</span>`)
        .join('');

    const totalAccountsCnt = vis.bankItems.length + vis.debtItems.length + vis.cardDebtItems.length;
    previewEl.innerHTML = `
        <div class="flex justify-between items-center text-[11px] text-blue-900 font-bold gap-2 flex-wrap">
            <span>${formatSnapshotPeriodLabel(periodKey)} 전체 합산 미리보기</span>
            <span class="text-gray-500 font-normal">기준일 ${asOfDate} · 계좌 ${totalAccountsCnt}건</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white p-2 rounded-xl border border-blue-100">
                <div class="text-[10px] text-gray-400">총 자산</div>
                <div class="font-bold text-blue-600 mt-0.5">${fullSnap.totalAssets.toLocaleString()}원</div>
            </div>
            <div class="bg-white p-2 rounded-xl border border-pink-100">
                <div class="text-[10px] text-gray-400">총 부채</div>
                <div class="font-bold text-rose-500 mt-0.5">${fullSnap.totalDebts.toLocaleString()}원</div>
            </div>
            <div class="bg-white p-2 rounded-xl border border-amber-200">
                <div class="text-[10px] text-gray-400">순자산</div>
                <div class="font-bold ${fullSnap.netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'} mt-0.5">${fullSnap.netWorth.toLocaleString()}원</div>
            </div>
        </div>
        ${groupLines ? `<div class="flex flex-wrap gap-1 pt-1">${groupLines}</div>` : ''}`;
}

function confirmSaveAssetSnapshot() {
    const year = Number(document.getElementById('snapSaveYear')?.value) || todayObj.getFullYear();
    const quarter = Number(document.getElementById('snapSaveQuarter')?.value) || 4;
    const periodKey = getQuarterPeriodKey(year, quarter);
    const asOfDate = getQuarterAsOfDate(year, quarter);
    const memo = (document.getElementById('snapSaveMemo')?.value || '').trim();

    const fullSnap = computeAssetSnapshotAsOf(asOfDate, true);
    const vis = getVisibleAsset5Lists(fullSnap);

    const record = {
        id: 'SNAP_' + periodKey,
        periodKey,
        year,
        quarter,
        half: quarter <= 2 ? 1 : 2,
        asOfDate,
        savedAt: formatYMD(new Date()),
        isManual: false,
        ownerScope: '전체',
        memo,
        totals: {
            totalAssets: fullSnap.totalAssets,
            totalDebts: fullSnap.totalDebts,
            netWorth: fullSnap.netWorth,
            groupTotals: { ...fullSnap.groupTotals }
        },
        bankItems: vis.bankItems.map(it => ({
            assetId: it.asset.id,
            name: it.asset.name,
            owner: it.asset.owner || '',
            type: it.asset.type,
            groupKey: it.groupKey,
            costBasis: it.costBasis,
            valOffset: it.valOffset,
            currentVal: it.currentVal,
            isMinusSurplus: !!it.isMinusSurplus
        })),
        debtItems: vis.debtItems.map(it => ({
            assetId: it.asset.id,
            name: it.asset.name,
            owner: it.asset.owner || '',
            type: it.asset.type,
            balance: it.balance
        })),
        cardDebtItems: vis.cardDebtItems.map(it => ({
            assetId: it.asset.id,
            name: it.asset.name,
            owner: it.asset.owner || '',
            unpaid: it.unpaid,
            lumpSumUnpaid: it.lumpSumUnpaid,
            instRemain: it.instRemain
        }))
    };

    if (!Array.isArray(db.assetSnapshots)) db.assetSnapshots = [];
    db.assetSnapshots = db.assetSnapshots.filter(s => s.periodKey !== periodKey);
    db.assetSnapshots.push(record);
    db.assetSnapshots.sort((a, b) => String(a.periodKey || '').localeCompare(String(b.periodKey || '')));

    closeCustomModal();
    saveDb();
}

// =========================================================
// 과거 분기 결산 수동 입력 / 수정 모달
// =========================================================
function openManualAssetSnapshotModal(editPeriodKey = '') {
    const existing = editPeriodKey ? (db.assetSnapshots || []).find(s => s.periodKey === editPeriodKey) : null;
    const curY = todayObj.getFullYear();
    const defYear = existing ? Number(existing.year) : (curY - 1);
    const defQuarter = existing ? (Number(existing.quarter) || getQuarterFromPeriodKey(existing.periodKey)) : 4;
    const defOwner = existing ? (existing.ownerScope || '전체') : '전체';
    const gt = (existing && existing.totals && existing.totals.groupTotals) || {};
    const defDebts = existing && existing.totals ? (Number(existing.totals.totalDebts) || 0) : 0;

    let yearOpts = '';
    for (let y = curY + 1; y >= Math.min(2015, defYear); y--) {
        yearOpts += `<option value="${y}" ${y === defYear ? 'selected' : ''}>${y}년</option>`;
    }

    const ownerOpts = `<option value="전체" ${defOwner === '전체' ? 'selected' : ''}>전체 합산</option>` +
        (db.users || []).map(u => `<option value="${escHtml(u)}" ${defOwner === u ? 'selected' : ''}>${escHtml(u)}</option>`).join('');

    const escEditKey = String(editPeriodKey || '').replace(/'/g, "\\'");

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-purple-100 pb-3">
            <div class="min-w-0 flex-1">
                <h3 class="title-font text-lg text-purple-900">${existing ? '과거 결산 기록 수정' : '과거 결산 수동 입력'}</h3>
                <p class="text-xs text-gray-500 mt-0.5">가계부 사용 이전 분기 말 자산을 직접 기록합니다.</p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="grid grid-cols-3 gap-2 text-xs">
            <div>
                <label class="block font-bold text-gray-600 mb-1">연도</label>
                <select id="manSnapYear" onchange="updateManualSnapshotPreview('${escEditKey}')" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">${yearOpts}</select>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">분기</label>
                <select id="manSnapQuarter" onchange="updateManualSnapshotPreview('${escEditKey}')" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                    <option value="1" ${defQuarter === 1 ? 'selected' : ''}>1분기 (3월 말)</option>
                    <option value="2" ${defQuarter === 2 ? 'selected' : ''}>2분기 (6월 말)</option>
                    <option value="3" ${defQuarter === 3 ? 'selected' : ''}>3분기 (9월 말)</option>
                    <option value="4" ${defQuarter === 4 ? 'selected' : ''}>4분기 (12월 말)</option>
                </select>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">소유 범위</label>
                <select id="manSnapOwner" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">${ownerOpts}</select>
            </div>
        </div>

        <div id="manSnapOverwriteNotice" class="hidden bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-[11px] text-amber-900 font-bold"></div>

        <div class="bg-blue-50/40 p-3 rounded-2xl border border-blue-100 space-y-2 text-xs">
            <div class="font-bold text-blue-900">보유 자산 (5개 그룹)</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${ASSET_GROUP_ORDER.map(k => {
                    const meta = ASSET_GROUP_META[k];
                    const initV = formatNumberToInput(gt[k] || 0, false);
                    return `
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-0.5">${meta.short} (원)</label>
                            <div class="relative">
                                <input type="text" inputmode="numeric" id="manSnap_${k}" oninput="formatCommaInput(this); updateManualSnapshotPreview('${escEditKey}')" value="${initV}" placeholder="0" class="w-full p-2 pr-7 bg-white border border-gray-300 rounded-xl text-xs font-bold text-right">
                                <button type="button" onclick="clearNumericInput('manSnap_${k}', () => updateManualSnapshotPreview('${escEditKey}'))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                            </div>
                        </div>`;
                }).join('')}
            </div>
        </div>

        <div class="bg-pink-50/40 p-3 rounded-2xl border border-pink-100 space-y-1.5 text-xs">
            <label class="block font-bold text-pink-900">총 부채 (대출 · 마이너스통장 · 카드 미결제 합계)</label>
            <div class="relative">
                <input type="text" inputmode="numeric" id="manSnapDebts" oninput="formatCommaInput(this); updateManualSnapshotPreview('${escEditKey}')" value="${formatNumberToInput(defDebts, false)}" placeholder="0" class="w-full p-2 pr-7 bg-white border border-pink-200 rounded-xl text-xs font-bold text-right">
                <button type="button" onclick="clearNumericInput('manSnapDebts', () => updateManualSnapshotPreview('${escEditKey}'))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
            </div>
        </div>

        <div id="manSnapSummaryBox" class="bg-gray-50 p-3 rounded-2xl border border-gray-200 grid grid-cols-3 gap-2 text-center text-xs"></div>

        <div class="text-xs">
            <label class="block font-bold text-gray-600 mb-1">메모 (선택)</label>
            <input type="text" id="manSnapMemo" value="${escHtml(existing ? (existing.memo || '') : '')}" placeholder="예: 2025년 말 엑셀 가계부 기준 이관" class="w-full p-2 border border-gray-300 rounded-xl text-xs">
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs whitespace-nowrap">취소</button>
            <button type="button" onclick="confirmManualAssetSnapshot('${escEditKey}')" class="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs shadow-sm whitespace-nowrap">${existing ? '수정 저장' : '과거 결산 저장'}</button>
        </div>`);

    updateManualSnapshotPreview(editPeriodKey);
}

function updateManualSnapshotPreview(originalEditKey = '') {
    const year = Number(document.getElementById('manSnapYear')?.value) || (todayObj.getFullYear() - 1);
    const quarter = Number(document.getElementById('manSnapQuarter')?.value) || 4;
    const periodKey = getQuarterPeriodKey(year, quarter);

    const existing = (db.assetSnapshots || []).find(s => s.periodKey === periodKey);
    const noticeEl = document.getElementById('manSnapOverwriteNotice');
    if (noticeEl) {
        if (existing && periodKey !== originalEditKey) {
            noticeEl.classList.remove('hidden');
            noticeEl.textContent = `이미 ${formatSnapshotPeriodLabel(periodKey)} 결산이 존재합니다. 저장 시 기존 기록을 덮어씁니다.`;
        } else {
            noticeEl.classList.add('hidden');
        }
    }

    let totalAssets = 0;
    ASSET_GROUP_ORDER.forEach(k => {
        totalAssets += parseCommaNumber(document.getElementById('manSnap_' + k)?.value);
    });
    const totalDebts = parseCommaNumber(document.getElementById('manSnapDebts')?.value);
    const netWorth = totalAssets - totalDebts;

    const box = document.getElementById('manSnapSummaryBox');
    if (box) {
        box.innerHTML = `
            <div><div class="text-[10px] text-gray-500">총 자산</div><div class="font-bold text-blue-600 mt-0.5">${totalAssets.toLocaleString()}원</div></div>
            <div><div class="text-[10px] text-gray-500">총 부채</div><div class="font-bold text-rose-500 mt-0.5">${totalDebts.toLocaleString()}원</div></div>
            <div><div class="text-[10px] text-gray-500">순자산</div><div class="font-bold ${netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'} mt-0.5">${netWorth.toLocaleString()}원</div></div>`;
    }
}

function confirmManualAssetSnapshot(originalEditKey = '') {
    const year = Number(document.getElementById('manSnapYear')?.value);
    const quarter = Number(document.getElementById('manSnapQuarter')?.value) || 4;
    const ownerScope = document.getElementById('manSnapOwner')?.value || '전체';
    const memo = (document.getElementById('manSnapMemo')?.value || '').trim();
    if (!year) return alert('결산 연도를 선택해 주세요.');

    const groupTotals = {};
    let totalAssets = 0;
    ASSET_GROUP_ORDER.forEach(k => {
        const v = parseCommaNumber(document.getElementById('manSnap_' + k)?.value);
        groupTotals[k] = v;
        totalAssets += v;
    });
    const totalDebts = parseCommaNumber(document.getElementById('manSnapDebts')?.value);
    if (totalAssets === 0 && totalDebts === 0) {
        if (!confirm('총 자산과 총 부채가 모두 0원입니다. 이대로 저장하시겠습니까?')) return;
    }

    const periodKey = getQuarterPeriodKey(year, quarter);
    const record = {
        id: 'SNAP_' + periodKey,
        periodKey,
        year,
        quarter,
        half: quarter <= 2 ? 1 : 2,
        asOfDate: getQuarterAsOfDate(year, quarter),
        savedAt: formatYMD(new Date()),
        isManual: true,
        ownerScope,
        memo,
        totals: {
            totalAssets,
            totalDebts,
            netWorth: totalAssets - totalDebts,
            groupTotals
        },
        bankItems: [],
        debtItems: [],
        cardDebtItems: []
    };

    if (!Array.isArray(db.assetSnapshots)) db.assetSnapshots = [];
    db.assetSnapshots = db.assetSnapshots.filter(s => s.periodKey !== periodKey && (!originalEditKey || s.periodKey !== originalEditKey));
    db.assetSnapshots.push(record);
    db.assetSnapshots.sort((a, b) => String(a.periodKey || '').localeCompare(String(b.periodKey || '')));

    closeCustomModal();
    saveDb();
}

// 이전 함수명 호환 별칭
function openSaveHalfYearSnapshotModal(y, h) {
    openSaveAssetSnapshotModal(y, h === 1 ? 2 : (h === 2 ? 4 : undefined));
}
function openManualHalfYearSnapshotModal(key) {
    openManualAssetSnapshotModal(key);
}

// =========================================================
// 결산 상세 팝업 & 삭제
// =========================================================
function openAssetSnapshotDetailModal(periodKey, cadence = 'quarter') {
    const { visibleRows } = getVisibleSnapshotsForCurrentUser(cadence);
    const row = visibleRows.find(r => r.snap.periodKey === periodKey);
    const rawSnap = row ? row.snap : (db.assetSnapshots || []).find(s => s.periodKey === periodKey);
    if (!rawSnap) return;

    const view = row ? row.view : getEffectiveSnapshotView(rawSnap);
    const diffNet = row ? row.diffNet : null;
    const diffPct = row ? row.diffPct : null;
    const prevKey = row ? row.prevKey : '';
    const prevShort = prevKey ? formatSnapshotShortLabel(prevKey, cadence) : '';
    const pctTxt = formatSnapshotDiffPctText(diffPct);
    const pctSuffix = pctTxt ? ` (${pctTxt})` : '';

    const diffLabelTxt = cadence === 'year' ? '전년 말 대비' : (cadence === 'half' ? '전반기 대비' : '전분기 대비');
    const diffLine = diffNet === null
        ? '최초 결산 기록'
        : (diffNet > 0
            ? `<span class="text-blue-600 font-bold">${prevShort} 대비 +${diffNet.toLocaleString()}원${pctSuffix} 증가</span>`
            : (diffNet < 0
                ? `<span class="text-rose-500 font-bold">${prevShort} 대비 ${diffNet.toLocaleString()}원${pctSuffix} 감소</span>`
                : `<span class="text-gray-500">${prevShort} 대비 변동 없음</span>`));

    const sumPos = Object.values(view.groupTotals).reduce((s, v) => s + v, 0);
    const groupBarsHtml = ASSET_GROUP_ORDER
        .map(k => ({ key: k, meta: ASSET_GROUP_META[k], val: view.groupTotals[k] || 0 }))
        .filter(x => x.val > 0)
        .map(x => {
            const pct = sumPos > 0 ? ((x.val / sumPos) * 100).toFixed(1) : '0.0';
            return `
                <div class="space-y-1 text-xs">
                    <div class="flex justify-between items-center">
                        <span class="flex items-center gap-1.5 font-bold text-gray-700"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color:${x.meta.color}"></span>${x.meta.short} <span class="text-[11px] font-normal text-gray-400">(${pct}%)</span></span>
                        <span class="font-bold text-gray-800">${x.val.toLocaleString()}원</span>
                    </div>
                    <div class="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden"><div class="h-full rounded-full" style="width:${Math.max(3, Math.round(Number(pct)))}%; background-color:${x.meta.color}"></div></div>
                </div>`;
        }).join('') || `<div class="text-xs text-gray-400 text-center py-3">기록된 보유 자산이 없습니다.</div>`;

    let detailAccountsHtml = '';
    if (rawSnap.isManual) {
        detailAccountsHtml = `
            <div class="bg-purple-50/60 border border-purple-200 rounded-2xl p-3 text-xs text-purple-900">
                <b>과거 결산 수동 입력 기록</b>입니다. (기준 범위: ${escHtml(rawSnap.ownerScope || '전체')})<br>
                <span class="text-[11px] text-gray-500">아래 [내용 수정] 버튼으로 자산 그룹별 금액이나 부채 합계를 수정할 수 있습니다.</span>
            </div>`;
    } else {
        const bankRows = view.bankItems.length === 0
            ? `<div class="text-[11px] text-gray-400 text-center py-3">해당 시점 보유 자산 계좌가 없습니다.</div>`
            : view.bankItems.map(b => {
                const subVal = (b.valOffset && b.valOffset !== 0)
                    ? `<div class="text-[10px] ${b.valOffset > 0 ? 'text-rose-500' : 'text-blue-600'}">원금 ${Number(b.costBasis).toLocaleString()}원 · 변동 ${b.valOffset > 0 ? '+' : ''}${Number(b.valOffset).toLocaleString()}원</div>`
                    : '';
                return `
                    <div class="flex justify-between items-center p-2 rounded-xl bg-blue-50/30 border border-blue-100 text-xs gap-2">
                        <div class="min-w-0">
                            <div class="flex items-center gap-1 flex-wrap">
                                ${getOwnerBadgeHtml(b.owner)}
                                <span class="text-[10px] px-1.5 py-0.5 rounded bg-white text-blue-700 border border-blue-100 font-bold">${escHtml(b.isMinusSurplus ? '마통(예치)' : b.type)}</span>
                                <span class="font-bold text-gray-800 truncate">${escHtml(b.name)}</span>
                            </div>
                            ${subVal}
                        </div>
                        <span class="font-bold text-gray-800 shrink-0 whitespace-nowrap">${Number(b.currentVal).toLocaleString()}원</span>
                    </div>`;
            }).join('');

        const debtRowsList = [
            ...view.debtItems.map(d => `
                <div class="flex justify-between items-center p-2 rounded-xl bg-pink-50/30 border border-pink-100 text-xs gap-2">
                    <div class="flex items-center gap-1 min-w-0 flex-wrap">
                        ${getOwnerBadgeHtml(d.owner)}
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 text-orange-800 font-bold">${escHtml(d.type)}</span>
                        <span class="font-bold text-gray-800 truncate">${escHtml(d.name)}</span>
                    </div>
                    <span class="font-bold text-rose-600 shrink-0 whitespace-nowrap">${Number(d.balance).toLocaleString()}원</span>
                </div>`),
            ...view.cardDebtItems.filter(c => Number(c.unpaid) > 0).map(c => `
                <div class="flex justify-between items-center p-2 rounded-xl bg-pink-50/30 border border-pink-100 text-xs gap-2">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1 flex-wrap">
                            ${getOwnerBadgeHtml(c.owner)}
                            <span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold">신용카드</span>
                            <span class="font-bold text-gray-800 truncate">${escHtml(c.name)}</span>
                        </div>
                        ${Number(c.instRemain) > 0 ? `<div class="text-[10px] text-purple-600">일시불 ${Number(c.lumpSumUnpaid).toLocaleString()}원 · 할부 ${Number(c.instRemain).toLocaleString()}원</div>` : ''}
                    </div>
                    <span class="font-bold text-rose-600 shrink-0 whitespace-nowrap">${Number(c.unpaid).toLocaleString()}원</span>
                </div>`)
        ];
        const debtRows = debtRowsList.length > 0
            ? debtRowsList.join('')
            : `<div class="text-[11px] text-gray-400 text-center py-2">기록된 부채·카드 미결제가 없습니다.</div>`;

        detailAccountsHtml = `
            <div class="space-y-2">
                <div class="text-xs font-bold text-blue-900">당시 보유 자산 계좌 (${view.bankItems.length}건)</div>
                <div class="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">${bankRows}</div>
            </div>
            <div class="space-y-2">
                <div class="text-xs font-bold text-pink-900">당시 부채 · 카드 미결제 (${debtRowsList.length}건)</div>
                <div class="space-y-1.5 max-h-[150px] overflow-y-auto pr-1">${debtRows}</div>
            </div>`;
    }

    const qNum = Number(rawSnap.quarter) || getQuarterFromPeriodKey(rawSnap.periodKey);
    const editActionBtn = rawSnap.isManual
        ? `<button type="button" onclick="openManualAssetSnapshotModal('${rawSnap.periodKey}')" class="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs shadow-sm whitespace-nowrap">내용 수정</button>`
        : `<button type="button" onclick="openSaveAssetSnapshotModal(${rawSnap.year}, ${qNum})" class="px-3.5 py-2 btn-yellow rounded-xl text-xs shadow-sm whitespace-nowrap">현재 기준으로 재저장</button>`;

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-amber-100 pb-3">
            <div class="min-w-0 flex-1">
                <h3 class="title-font text-xl text-amber-900">${formatSnapshotPeriodLabel(rawSnap.periodKey)}</h3>
                <div class="text-[11px] text-gray-500 mt-0.5">저장일 ${escHtml(rawSnap.savedAt || '-')} · ${escHtml(view.ownerScope)} 기준</div>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="bg-amber-50/60 p-3.5 rounded-2xl border border-amber-200 space-y-2 text-xs">
            <div class="grid grid-cols-3 gap-2 text-center">
                <div class="bg-white p-2 rounded-xl border border-blue-100">
                    <div class="text-[10px] text-gray-400">총 자산</div>
                    <div class="font-bold text-blue-600 mt-0.5">${view.totalAssets.toLocaleString()}원</div>
                </div>
                <div class="bg-white p-2 rounded-xl border border-pink-100">
                    <div class="text-[10px] text-gray-400">총 부채</div>
                    <div class="font-bold text-rose-500 mt-0.5">${view.totalDebts.toLocaleString()}원</div>
                </div>
                <div class="bg-white p-2 rounded-xl border border-amber-200">
                    <div class="text-[10px] text-gray-400">순자산</div>
                    <div class="font-bold ${view.netWorth >= 0 ? 'text-gray-800' : 'text-rose-600'} mt-0.5">${view.netWorth.toLocaleString()}원</div>
                </div>
            </div>
            <div class="flex justify-between items-center text-[11px] pt-1 border-t border-amber-200">
                <span class="text-gray-500">${diffLabelTxt}</span>
                <span>${diffLine}</span>
            </div>
            ${rawSnap.memo ? `<div class="text-[11px] text-amber-900 bg-white/80 px-2.5 py-1.5 rounded-lg border border-amber-100">메모: ${escHtml(rawSnap.memo)}</div>` : ''}
        </div>

        <div class="space-y-2">
            <div class="text-xs font-bold text-gray-700">자산 구성 비중</div>
            <div class="space-y-2">${groupBarsHtml}</div>
        </div>

        ${detailAccountsHtml}

        <div class="flex justify-between items-center gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="deleteAssetSnapshot('${rawSnap.periodKey}', true)" class="px-3.5 py-2 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-xl text-xs whitespace-nowrap">결산 삭제</button>
            <div class="flex gap-2">
                ${editActionBtn}
                <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs shrink-0 whitespace-nowrap">닫기</button>
            </div>
        </div>`);
}

function deleteAssetSnapshot(periodKey, fromModal = false) {
    const snap = (db.assetSnapshots || []).find(s => s.periodKey === periodKey);
    if (!snap) return;
    if (!confirm(`${formatSnapshotPeriodLabel(periodKey)} 결산 기록을 삭제하시겠습니까?\n(현재 자산 잔액이나 거래 내역에는 영향을 주지 않습니다.)`)) return;
    db.assetSnapshots = (db.assetSnapshots || []).filter(s => s.periodKey !== periodKey);
    if (fromModal) closeCustomModal();
    saveDb();
}

// =========================================================
// 자산 결산 전체 원본 엑셀 다운로드 (.xlsx — 결산_요약 + 계좌별_상세)
// =========================================================
function exportAssetSnapshotsExcel() {
    if (typeof XLSX === 'undefined') {
        return alert('엑셀 변환 라이브러리를 불러오지 못했습니다. 인터넷 연결 상태를 확인해 주세요.');
    }
    const allSorted = getSortedAssetSnapshots();
    if (allSorted.length === 0) {
        return alert('내보낼 자산 결산 기록이 없습니다. 먼저 결산을 저장하거나 과거 결산을 입력해 주세요.');
    }

    const summaryRows = [];
    const detailRows = [];
    let prevNet = null;

    allSorted.forEach(snap => {
        const view = getEffectiveSnapshotView(snap, true);
        const q = Number(snap.quarter) || getQuarterFromPeriodKey(snap.periodKey);
        const periodLabel = formatSnapshotPeriodLabel(snap.periodKey);
        const diffNet = (prevNet === null) ? '' : (view.netWorth - prevNet);
        const diffRatio = (prevNet === null || prevNet === 0) ? '' : (diffNet / Math.abs(prevNet));
        prevNet = view.netWorth;

        summaryRows.push({
            '결산시점': periodLabel,
            '기준일': snap.asOfDate || getQuarterAsOfDate(snap.year, q),
            '연도': Number(snap.year) || Number(String(snap.periodKey || '').split('-')[0]) || '',
            '분기': `${q}분기`,
            '입력방식': snap.isManual ? '수동입력' : '계좌상세',
            '기준범위': snap.isManual ? (snap.ownerScope || '전체') : '전체',
            '총자산': view.totalAssets,
            '총부채': view.totalDebts,
            '순자산': view.netWorth,
            '직전결산대비(순자산)': diffNet,
            '직전결산대비(%)': diffRatio,
            '입출금·현금': view.groupTotals.cash || 0,
            '선불·상품권': view.groupTotals.voucher || 0,
            '예·적금': view.groupTotals.saving || 0,
            '투자': view.groupTotals.invest || 0,
            '실물자산': view.groupTotals.real || 0,
            '메모': snap.memo || '',
            '저장일': snap.savedAt || ''
        });

        if (!snap.isManual) {
            (snap.bankItems || []).forEach(b => {
                detailRows.push({
                    '결산시점': periodLabel,
                    '기준일': snap.asOfDate || '',
                    '소유자': b.owner || '',
                    '구분': '보유자산',
                    '종류': b.isMinusSurplus ? '마이너스통장(예치)' : (b.type || ''),
                    '자산명': b.name || '',
                    '원금·취득가': Number(b.costBasis) || 0,
                    '평가손익': Number(b.valOffset) || 0,
                    '결산금액': Number(b.currentVal) || 0,
                    '비고': ''
                });
            });
            (snap.debtItems || []).forEach(d => {
                detailRows.push({
                    '결산시점': periodLabel,
                    '기준일': snap.asOfDate || '',
                    '소유자': d.owner || '',
                    '구분': '부채',
                    '종류': d.type || '',
                    '자산명': d.name || '',
                    '원금·취득가': '',
                    '평가손익': '',
                    '결산금액': Number(d.balance) || 0,
                    '비고': ''
                });
            });
            (snap.cardDebtItems || []).forEach(c => {
                const unpaid = Number(c.unpaid) || 0;
                if (unpaid <= 0) return;
                const inst = Number(c.instRemain) || 0;
                const lump = Number(c.lumpSumUnpaid) || 0;
                detailRows.push({
                    '결산시점': periodLabel,
                    '기준일': snap.asOfDate || '',
                    '소유자': c.owner || '',
                    '구분': '신용카드 미결제',
                    '종류': '신용카드',
                    '자산명': c.name || '',
                    '원금·취득가': '',
                    '평가손익': '',
                    '결산금액': unpaid,
                    '비고': inst > 0 ? `일시불 ${lump.toLocaleString()}원 / 할부 ${inst.toLocaleString()}원` : '일시불'
                });
            });
        }
    });

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(summaryRows);
    for (let rIdx = 0; rIdx < summaryRows.length; rIdx++) {
        const pctAddr = XLSX.utils.encode_cell({ r: rIdx + 1, c: 10 });
        if (ws1[pctAddr] && typeof ws1[pctAddr].v === 'number') {
            ws1[pctAddr].z = '+0.0%;-0.0%;0.0%';
        }
    }
    ws1['!cols'] = [
        { wch: 22 }, { wch: 12 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 10 },
        { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 18 }, { wch: 15 },
        { wch: 14 }, { wch: 13 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
        { wch: 26 }, { wch: 12 }
    ];

    const ws2 = XLSX.utils.json_to_sheet(
        detailRows.length > 0
            ? detailRows
            : [{ '안내': '계좌상세로 저장된 결산 기록이 없습니다. (수동 입력 결산은 결산_요약 시트에 포함됩니다.)' }]
    );
    ws2['!cols'] = detailRows.length > 0
        ? [{ wch: 22 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 20 }, { wch: 15 }, { wch: 14 }, { wch: 15 }, { wch: 28 }]
        : [{ wch: 68 }];

    XLSX.utils.book_append_sheet(wb, ws1, '결산_요약');
    XLSX.utils.book_append_sheet(wb, ws2, '계좌별_상세');

    const todayStr = formatYMD(new Date());
    XLSX.writeFile(wb, `${db.config.appTitle}_자산결산_${todayStr}.xlsx`);
}

// =========================================================
// 예·적금 생애주기 관리 (만기 알림 배너 · 수시 가입 · 통합 관리 4탭 · 만기/해지 원복)
// =========================================================
function getSavingDaysUntilMaturity(maturityDateStr) {
    if (!maturityDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(maturityDateStr)) return null;
    const now = new Date();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const [my, mm, md] = maturityDateStr.split('-').map(Number);
    const matMid = new Date(my, mm - 1, md).getTime();
    return Math.round((matMid - todayMid) / 86400000);
}

function getSavingMaturityBadgeInfo(asset) {
    if (!asset || asset.closed || !asset.maturityDate) return null;
    const dDay = getSavingDaysUntilMaturity(asset.maturityDate);
    if (dDay === null) return null;
    const todayYM = formatYMD(new Date()).slice(0, 7);
    const isSameMonth = asset.maturityDate.slice(0, 7) === todayYM;
    const isUrgent = (dDay <= 30 || isSameMonth);
    if (dDay < 0) {
        return { dDay, isUrgent: true, text: `만기 경과 (${Math.abs(dDay)}일)`, cls: 'bg-rose-100 text-rose-700' };
    }
    if (dDay === 0) {
        return { dDay, isUrgent: true, text: '오늘 만기', cls: 'bg-rose-100 text-rose-700' };
    }
    if (dDay <= 7) {
        return { dDay, isUrgent: true, text: `D-${dDay}`, cls: 'bg-rose-100 text-rose-700' };
    }
    if (isUrgent) {
        return { dDay, isUrgent: true, text: `D-${dDay}`, cls: 'bg-amber-100 text-amber-800' };
    }
    return { dDay, isUrgent: false, text: `D-${dDay}`, cls: 'bg-gray-100 text-gray-600' };
}

function getSavingLinkedAutoTransfers(assetId, onlyActive = true) {
    const nowYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    return (db.autoTransfers || []).filter(at => {
        if (resolveToAssetId(at.targetAsset) !== assetId) return false;
        if (!onlyActive) return true;
        return at.active !== false && (!at.endYM || at.endYM >= nowYM);
    });
}

function getSavingTransferCategoryInfo(savingType = '') {
    const typeName = getTypeNameByBehavior('transfer');
    const tree = db.categories[typeName] || {};
    const catMain = tree['저축·투자'] ? '저축·투자' : (Object.keys(tree)[0] || '저축·투자');
    const subs = tree[catMain] || [];
    let catSub = '';
    if (savingType === '주택청약' && subs.includes('청약')) {
        catSub = '청약';
    } else if (subs.includes('예·적금')) {
        catSub = '예·적금';
    } else {
        catSub = subs[0] || '';
    }
    return { typeName, catMain, catSub };
}

function getSavingInterestCategoryInfo() {
    const typeName = getTypeNameByBehavior('income');
    const tree = db.categories[typeName] || {};
    const catMain = tree['부수입·금융'] ? '부수입·금융' : (Object.keys(tree)[0] || '부수입·금융');
    const subs = tree[catMain] || [];
    const catSub = subs.includes('이자·배당') ? '이자·배당' : (subs[0] || '');
    return { typeName, catMain, catSub };
}

function getSavingCheckingAccountOptionsHtml(selectedId = '', allowEmpty = false, ownerHint = '') {
    const selId = resolveToAssetId(selectedId);
    const raw = (db.assets || []).filter(a =>
        (a.group === 'bank' && a.type !== '예·적금' && a.type !== '선불·상품권' && a.type !== '실물자산' && a.type !== '투자') ||
        (a.group === 'debt' && a.type === '마이너스통장')
    );
    const filtered = filterAssetsForSelect(raw, selId ? [selId] : []);
    const sorted = ownerHint ? sortAssetsForUser(filtered, ownerHint) : sortAssetsByOwnerTypeName(filtered);
    const head = allowEmpty ? '<option value="">(선택 안 함)</option>' : '';
    if (sorted.length === 0) return head + '<option value="">등록된 입출금 통장 없음</option>';
    return head + sorted.map(a => `<option value="${escHtml(a.id)}" ${a.id === selId ? 'selected' : ''}>${escHtml(getAssetOptionText(a))}</option>`).join('');
}

function getSavingLiveBalance(assetId) {
    const snap = computeAssetSnapshotAsOf(formatYMD(new Date()), true);
    const found = (snap.bankItems || []).find(it => it.asset.id === assetId);
    return found ? found.currentVal : 0;
}

// [자산 현황] 상단 예·적금 만기 도래/예정 알림 배너 (안 A)
function renderAsset5MaturityBanner(liveSnap) {
    const bannerEl = document.getElementById('asset5MaturityBanner');
    if (!bannerEl) return;

    const snap = liveSnap || computeAssetSnapshotAsOf(formatYMD(new Date()));
    const urgentItems = (snap.bankItems || [])
        .filter(it => it.asset.type === '예·적금' && !it.asset.closed && !it.isMinusSurplus)
        .map(it => ({ ...it, matInfo: getSavingMaturityBadgeInfo(it.asset) }))
        .filter(it => it.matInfo && it.matInfo.isUrgent)
        .sort((a, b) => a.matInfo.dDay - b.matInfo.dDay || compareKorean(a.asset.name, b.asset.name));

    if (urgentItems.length === 0) {
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
        return;
    }

    bannerEl.classList.remove('hidden');
    bannerEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 font-bold text-[10px] shrink-0">예·적금 만기 안내</span>
                <span class="font-bold text-emerald-900">만기가 도래했거나 이번 달/30일 이내 만기 예정인 상품이 ${urgentItems.length}건 있습니다.</span>
            </div>
        </div>
        <div class="space-y-1.5">
            ${urgentItems.map(({ asset, currentVal, matInfo }) => `
                <div class="bg-white/90 p-2.5 rounded-xl border border-emerald-200 flex flex-wrap justify-between items-center gap-2">
                    <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span class="px-1.5 py-0.5 rounded font-bold text-[10px] whitespace-nowrap ${matInfo.cls}">${escHtml(matInfo.text)}</span>
                        ${getOwnerBadgeHtml(asset.owner)}
                        ${asset.savingType ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[10px]">${escHtml(asset.savingType)}</span>` : ''}
                        <span class="font-bold text-gray-800">${escHtml(asset.name)}</span>
                        <span class="text-[11px] text-gray-500">만기 ${escHtml(asset.maturityDate)} · 원금 <b>${currentVal.toLocaleString()}원</b></span>
                    </div>
                    <button type="button" onclick="openSavingManageModal('${asset.id}', 'close')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold whitespace-nowrap ml-auto shrink-0">만기 처리</button>
                </div>`).join('')}
        </div>`;
}

// =========================================================
// + 예·적금 가입 팝업 (신규 가입 이체 / 기존 보유 상품 등록 · 정기적금 자동 연동)
// =========================================================
function openAddSavingModal() {
    const todayStr = formatYMD(new Date());
    const curYM = todayStr.slice(0, 7);
    const defaultOwner = db.users.includes(db.config.defaultUser) ? db.config.defaultUser : db.users[0];
    const ownerOpts = (db.users || []).map(u => `<option value="${escHtml(u)}" ${u === defaultOwner ? 'selected' : ''}>${escHtml(u)}</option>`).join('');
    const accOpts = getSavingCheckingAccountOptionsHtml('', false, defaultOwner);
    const payoutOpts = getSavingCheckingAccountOptionsHtml('', true, defaultOwner);

    let dayOpts = '';
    const todayD = new Date().getDate();
    for (let d = 1; d <= 31; d++) {
        dayOpts += `<option value="${d}" ${d === todayD ? 'selected' : ''}>${d === 31 ? '31일 (말일)' : d + '일'}</option>`;
    }

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-emerald-100 pb-3">
            <div class="min-w-0 flex-1">
                <h3 class="title-font text-lg text-emerald-900">예·적금 가입 / 등록</h3>
                <p class="text-xs text-gray-500 mt-0.5">신규 가입(통장 즉시 이체) 또는 기존 보유 상품을 간편하게 등록합니다.</p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="space-y-3 text-xs">
            <!-- 가입 방식 선택 -->
            <div class="grid grid-cols-2 gap-2">
                <label class="flex items-center justify-center gap-1.5 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 cursor-pointer font-bold text-emerald-900">
                    <input type="radio" name="addSavRegMode" value="new" checked onchange="onAddSavingFormStateChange()" class="accent-emerald-600">
                    <span>신규 가입 (통장 이체)</span>
                </label>
                <label class="flex items-center justify-center gap-1.5 p-2.5 rounded-xl border border-blue-200 bg-blue-50/50 cursor-pointer font-bold text-blue-900">
                    <input type="radio" name="addSavRegMode" value="existing" onchange="onAddSavingFormStateChange()" class="accent-blue-600">
                    <span>기존 보유 상품 등록</span>
                </label>
            </div>

            <!-- 기본 정보 -->
            <div class="grid grid-cols-3 gap-2">
                <div>
                    <label class="block font-bold text-gray-600 mb-1">소유자</label>
                    <select id="addSavOwner" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">${ownerOpts}</select>
                </div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">상품 유형</label>
                    <select id="addSavType" onchange="onAddSavingFormStateChange()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                        <option value="정기적금">정기적금</option>
                        <option value="예금">예금 (목돈 거치)</option>
                        <option value="자유적금">자유적금</option>
                        <option value="주택청약">주택청약</option>
                    </select>
                </div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">연 이율 (% · 선택)</label>
                    <input type="text" inputmode="decimal" id="addSavRate" placeholder="예: 3.5" class="w-full p-2 border border-gray-300 rounded-xl bg-white text-right">
                </div>
            </div>

            <div>
                <label class="block font-bold text-gray-600 mb-1">상품명 (자산 이름)</label>
                <input type="text" id="addSavName" placeholder="예: 국민 특판 정기적금, 1년 정기예금, 주택청약저축" class="w-full p-2.5 border border-gray-300 rounded-xl font-bold">
            </div>

            <div class="space-y-1">
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">가입일</label>
                        <input type="date" id="addSavStartDate" value="${todayStr}" onchange="syncAddSavingAutoStartYM()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                    </div>
                    <div>
                        <label id="addSavMaturityLabel" class="block font-bold text-gray-600 mb-1">만기일 (선택)</label>
                        <input type="date" id="addSavMaturityDate" onchange="syncAddSavingAutoEndYM()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                    </div>
                </div>
                <div id="addSavMaturityHint" class="hidden text-[11px] text-blue-700 bg-blue-50/70 border border-blue-100 rounded-lg px-2.5 py-1.5">
                    주택청약은 만기가 없으므로 만기일을 비워두시면 만기 알림에서 자동 제외되며, 납입·정기지출 소분류가 <b>[청약]</b>으로 자동 매칭됩니다.
                </div>
            </div>

            <!-- 신규 가입: 출금 통장 + 초기 입금액 -->
            <div id="addSavNewBox" class="bg-emerald-50/50 p-3 rounded-2xl border border-emerald-200 space-y-2.5">
                <div class="font-bold text-emerald-900" id="addSavNewTitle">첫 회차 입금 (선택 · 입력 시 통장에서 바로 이체)</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                        <label class="block text-[11px] font-bold text-gray-600 mb-1">출금 통장</label>
                        <select id="addSavFromAcc" onchange="syncAddSavingPayoutDefault()" class="w-full p-2 border border-emerald-200 rounded-xl bg-white">${accOpts}</select>
                    </div>
                    <div>
                        <label id="addSavInitialAmtLabel" class="block text-[11px] font-bold text-gray-600 mb-1">첫 입금액 (원 · 미입금 시 0)</label>
                        <div class="relative">
                            <input type="text" inputmode="numeric" id="addSavInitialAmt" oninput="formatCommaInput(this); syncAddSavingAutoStartYM()" placeholder="0" class="w-full p-2 pr-7 bg-white border border-emerald-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('addSavInitialAmt', syncAddSavingAutoStartYM)" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 기존 보유 상품: 초기 잔액 입력 -->
            <div id="addSavExistingBox" class="hidden bg-blue-50/50 p-3 rounded-2xl border border-blue-200 space-y-2">
                <div class="font-bold text-blue-900">현재까지 모인 원금 (통장 잔액 변동 없음)</div>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="addSavExistingBal" oninput="formatCommaInput(this)" placeholder="예: 3,000,000" class="w-full p-2.5 pr-8 bg-white border border-blue-300 rounded-xl text-sm font-bold text-right">
                    <button type="button" onclick="clearNumericInput('addSavExistingBal')" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
            </div>

            <!-- 만기 입금 기본 통장 -->
            <div>
                <label class="block font-bold text-gray-600 mb-1">만기·해지 입금 기본 통장 (선택)</label>
                <select id="addSavPayoutAcc" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${payoutOpts}</select>
            </div>

            <!-- 정기적금·주택청약 전용: [정기 지출] 자동 등록 연동 -->
            <div id="addSavAutoWrap" class="bg-purple-50/50 p-3 rounded-2xl border border-purple-200 space-y-2.5">
                <label class="flex items-center space-x-2 cursor-pointer">
                    <input type="checkbox" id="addSavLinkAuto" checked onchange="document.getElementById('addSavAutoFields').classList.toggle('hidden', !this.checked)" class="rounded accent-purple-600">
                    <span id="addSavAutoTitle" class="font-bold text-purple-900">[정기 지출]에 매월 정기 납입 항목 함께 등록</span>
                </label>
                <div id="addSavAutoFields" class="pt-2 border-t border-purple-200 space-y-2.5">
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">월 납입액 (원)</label>
                            <div class="relative">
                                <input type="text" inputmode="numeric" id="addSavMonthlyAmt" oninput="formatCommaInput(this); this.dataset.manual = this.value ? '1' : '';" placeholder="예: 300,000" class="w-full p-2 pr-7 bg-white border border-purple-200 rounded-xl font-bold text-right">
                                <button type="button" onclick="clearAddSavingMonthlyAmt()" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                            </div>
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">매월 납입일</label>
                            <select id="addSavAutoDay" class="w-full p-2 bg-white border border-purple-200 rounded-xl font-bold">${dayOpts}</select>
                        </div>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">정기 출금 계좌</label>
                            <select id="addSavAutoFromAcc" class="w-full p-2 bg-white border border-purple-200 rounded-xl">${accOpts}</select>
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">적용 시작월</label>
                            <input type="month" id="addSavAutoStartYM" value="${curYM}" class="w-full p-2 bg-white border border-purple-200 rounded-xl font-bold">
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">종료·만기월 (선택)</label>
                            <input type="month" id="addSavAutoEndYM" class="w-full p-2 bg-white border border-purple-200 rounded-xl">
                        </div>
                    </div>
                    <label class="flex items-center space-x-2 cursor-pointer">
                        <input type="checkbox" id="addSavAutoIncludeExp" class="rounded accent-purple-600">
                        <span class="text-[11px] font-bold text-gray-700">지출 분석(고정비)에 포함</span>
                    </label>
                </div>
            </div>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs whitespace-nowrap">취소</button>
            <button type="button" onclick="confirmAddSaving()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm whitespace-nowrap">예·적금 등록 확정</button>
        </div>`);

    syncAddSavingPayoutDefault();
    onAddSavingFormStateChange();
}

function clearAddSavingMonthlyAmt() {
    const el = document.getElementById('addSavMonthlyAmt');
    if (el) {
        el.value = '';
        el.dataset.manual = '';
        el.focus();
    }
}

function syncAddSavingPayoutDefault() {
    const fromVal = document.getElementById('addSavFromAcc')?.value || '';
    const payoutSel = document.getElementById('addSavPayoutAcc');
    const autoFromSel = document.getElementById('addSavAutoFromAcc');
    if (payoutSel && !payoutSel.value && fromVal) payoutSel.value = fromVal;
    if (autoFromSel && fromVal) autoFromSel.value = fromVal;
}

function syncAddSavingAutoEndYM() {
    const matDate = document.getElementById('addSavMaturityDate')?.value || '';
    const endYM = document.getElementById('addSavAutoEndYM');
    if (matDate && endYM) endYM.value = matDate.slice(0, 7);
}

function syncAddSavingAutoStartYM() {
    const mode = document.querySelector('input[name="addSavRegMode"]:checked')?.value || 'new';
    const startDate = document.getElementById('addSavStartDate')?.value || formatYMD(new Date());
    const initAmt = parseCommaNumber(document.getElementById('addSavInitialAmt')?.value);
    const startEl = document.getElementById('addSavAutoStartYM');
    const mAmtEl = document.getElementById('addSavMonthlyAmt');
    if (!startEl) return;
    const [sy, sm] = startDate.slice(0, 7).split('-').map(Number);
    if (mode === 'new' && initAmt > 0) {
        const next = addMonthToYM(sy, sm, 1);
        startEl.value = formatYM(next.y, next.m);
        if (mAmtEl && mAmtEl.dataset.manual !== '1') {
            mAmtEl.value = formatNumberToInput(initAmt);
        }
    } else {
        startEl.value = formatYM(sy, sm);
        if (mode === 'new' && mAmtEl && mAmtEl.dataset.manual !== '1') {
            mAmtEl.value = '';
        }
    }
}

function onAddSavingFormStateChange() {
    const mode = document.querySelector('input[name="addSavRegMode"]:checked')?.value || 'new';
    const sType = document.getElementById('addSavType')?.value || '정기적금';
    const isNew = (mode === 'new');
    const isChungyak = (sType === '주택청약');
    const supportsAuto = (sType === '정기적금' || isChungyak);

    document.getElementById('addSavNewBox')?.classList.toggle('hidden', !isNew);
    document.getElementById('addSavExistingBox')?.classList.toggle('hidden', isNew);
    document.getElementById('addSavAutoWrap')?.classList.toggle('hidden', !supportsAuto);
    document.getElementById('addSavMaturityHint')?.classList.toggle('hidden', !isChungyak);

    const matLabelEl = document.getElementById('addSavMaturityLabel');
    if (matLabelEl) matLabelEl.textContent = isChungyak ? '만기일 (선택 · 청약 미입력)' : '만기일 (선택)';

    const autoTitleEl = document.getElementById('addSavAutoTitle');
    if (autoTitleEl) {
        autoTitleEl.textContent = isChungyak
            ? '[정기 지출]에 매월 정기 납입 항목 함께 등록 (소분류: 청약)'
            : '[정기 지출]에 매월 정기 납입 항목 함께 등록';
    }

    const titleEl = document.getElementById('addSavNewTitle');
    const labelEl = document.getElementById('addSavInitialAmtLabel');
    if (sType === '예금') {
        if (titleEl) titleEl.textContent = '예금 가입 이체 (출금 통장에서 즉시 이체)';
        if (labelEl) labelEl.textContent = '예치 금액 (원 · 필수)';
    } else {
        if (titleEl) titleEl.textContent = '첫 회차 입금 (선택 · 입력 시 통장에서 바로 이체)';
        if (labelEl) labelEl.textContent = '첫 입금액 (원 · 미입금 시 0)';
    }
    syncAddSavingAutoStartYM();
}

function confirmAddSaving() {
    const mode = document.querySelector('input[name="addSavRegMode"]:checked')?.value || 'new';
    const owner = document.getElementById('addSavOwner')?.value || db.users[0];
    const savingType = document.getElementById('addSavType')?.value || '정기적금';
    const name = (document.getElementById('addSavName')?.value || '').trim();
    const startDate = document.getElementById('addSavStartDate')?.value || formatYMD(new Date());
    const maturityDate = document.getElementById('addSavMaturityDate')?.value || '';
    const interestRate = (document.getElementById('addSavRate')?.value || '').trim();
    const payoutAccount = document.getElementById('addSavPayoutAcc')?.value || '';

    if (!name) return alert('예·적금 상품명을 입력해 주세요.');
    if (maturityDate && startDate && maturityDate < startDate) {
        return alert('만기일은 가입일보다 같거나 이후 날짜로 입력해 주세요.');
    }

    const fromAcc = document.getElementById('addSavFromAcc')?.value || '';
    const initTransferAmt = parseCommaNumber(document.getElementById('addSavInitialAmt')?.value);
    const existingBal = parseCommaNumber(document.getElementById('addSavExistingBal')?.value);

    if (mode === 'new') {
        if (savingType === '예금' && initTransferAmt <= 0) {
            return alert('예금 신규 가입 시 예치 금액을 1원 이상 입력해 주세요.');
        }
        if (initTransferAmt > 0 && !fromAcc) {
            return alert('출금 통장을 선택해 주세요.');
        }
    }

    const wantAuto = (savingType === '정기적금' || savingType === '주택청약') && !!document.getElementById('addSavLinkAuto')?.checked;
    const autoMonthlyAmt = parseCommaNumber(document.getElementById('addSavMonthlyAmt')?.value);
    const autoFromAcc = document.getElementById('addSavAutoFromAcc')?.value || fromAcc;
    const autoDay = Number(document.getElementById('addSavAutoDay')?.value) || 1;
    const autoStartYM = document.getElementById('addSavAutoStartYM')?.value || startDate.slice(0, 7);
    const autoEndYM = document.getElementById('addSavAutoEndYM')?.value || (maturityDate ? maturityDate.slice(0, 7) : '');
    const autoIncludeExp = !!document.getElementById('addSavAutoIncludeExp')?.checked;

    if (wantAuto) {
        if (autoMonthlyAmt <= 0) return alert(`${savingType} 월 납입액을 1원 이상 입력해 주세요.`);
        if (!autoFromAcc) return alert(`${savingType} 출금 계좌를 선택해 주세요.`);
    }

    const newId = 'B_' + Date.now();
    const newAsset = {
        id: newId,
        group: 'bank',
        owner,
        type: '예·적금',
        name,
        initBalance: mode === 'existing' ? existingBal : 0,
        closed: false,
        closedDate: '',
        savingType,
        startDate,
        maturityDate,
        interestRate,
        payoutAccount: payoutAccount || (mode === 'new' ? fromAcc : '')
    };
    db.assets.push(newAsset);

    const catInfo = getSavingTransferCategoryInfo(savingType);
    if (mode === 'new' && initTransferAmt > 0) {
        db.transactions.push({
            id: 'TX_SAV_NEW_' + Date.now(),
            date: startDate,
            user: owner,
            type: catInfo.typeName,
            catMain: catInfo.catMain,
            catSub: catInfo.catSub,
            method: fromAcc,
            targetAsset: newId,
            memo: savingType === '예금' ? `[예금 가입] ${name}` : `[${savingType} 첫 납입] ${name}`,
            amount: initTransferAmt,
            installmentMonths: 1
        });
    }

    if (wantAuto) {
        if (!Array.isArray(db.autoTransfers)) db.autoTransfers = [];
        db.autoTransfers.push({
            id: 'AT_' + (Date.now() + 1),
            name,
            user: owner,
            type: catInfo.typeName,
            catMain: catInfo.catMain,
            catSub: catInfo.catSub,
            method: autoFromAcc,
            targetAsset: newId,
            includeInExpense: autoIncludeExp,
            usePreTransfer: false,
            preTransferFrom: '',
            preTransferDay: 1,
            cycleType: 'monthly',
            specificMonths: [],
            dayOfMonth: autoDay,
            amountType: 'fixed',
            amount: autoMonthlyAmt,
            note: maturityDate ? `만기일 ${maturityDate}` : (savingType === '주택청약' ? '주택청약 정기 납입' : ''),
            startYM: autoStartYM,
            endYM: autoEndYM,
            shiftBusinessDay: true,
            active: true,
            installmentMonths: 1
        });
    }

    asset5ExpandedBank.saving = true;
    closeCustomModal();
    saveDb();
}

// =========================================================
// 예·적금 통합 관리 팝업 (4탭: 추가 납입 · 일부 인출 · 만기/해지 · 정보/보정)
// =========================================================
function openSavingManageModal(assetId, tab = '') {
    const asset = findAsset(assetId);
    if (!asset || asset.type !== '예·적금') return;

    const currentVal = getSavingLiveBalance(asset.id);
    const matInfo = getSavingMaturityBadgeInfo(asset);
    const activeTab = tab || (
        (matInfo && matInfo.dDay <= 0)
            ? 'close'
            : (asset.savingType === '예금' ? 'info' : 'deposit')
    );

    const todayStr = formatYMD(new Date());
    const linkedAts = getSavingLinkedAutoTransfers(asset.id, true);
    const accOpts = getSavingCheckingAccountOptionsHtml(asset.payoutAccount || '', false, asset.owner);
    const payoutOpts = getSavingCheckingAccountOptionsHtml(asset.payoutAccount || '', true, asset.owner);

    const tabsMeta = [
        { key: 'deposit', label: '추가 납입' },
        { key: 'withdraw', label: '일부 인출' },
        { key: 'close', label: '만기 · 해지' },
        { key: 'info', label: '정보 · 보정' }
    ];
    const tabBarHtml = tabsMeta.map(t => {
        const isAct = (t.key === activeTab);
        const cls = isAct
            ? 'bg-emerald-600 text-white shadow-sm'
            : 'bg-gray-100 text-gray-600 hover:bg-gray-200';
        return `<button type="button" onclick="openSavingManageModal('${asset.id}', '${t.key}')" class="py-1.5 px-2 rounded-xl text-[11px] font-bold transition whitespace-nowrap ${cls}">${t.label}</button>`;
    }).join('');

    let tabBodyHtml = '';

    if (activeTab === 'deposit') {
        tabBodyHtml = `
            <div class="space-y-3 text-xs">
                <p class="text-[11px] text-gray-500">출금 통장에서 <b>${escHtml(asset.name)}</b> 계좌로 추가 납입(이체)합니다. [지출 분석] 저축 달성 현황에도 자동 반영됩니다.</p>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">납입일</label>
                        <input type="date" id="savDepDate" value="${todayStr}" class="w-full p-2 border border-gray-300 rounded-xl font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">출금 통장</label>
                        <select id="savDepFrom" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${accOpts}</select>
                    </div>
                </div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">납입 금액 (원)</label>
                    <div class="relative">
                        <input type="text" inputmode="numeric" id="savDepAmt" oninput="formatCommaInput(this)" placeholder="납입할 금액 입력" class="w-full p-2.5 pr-8 border border-emerald-300 rounded-xl text-sm font-bold text-right">
                        <button type="button" onclick="clearNumericInput('savDepAmt')" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                    </div>
                </div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">메모</label>
                    <input type="text" id="savDepMemo" value="${escHtml(`[${asset.savingType || '예·적금'} 납입] ${asset.name}`)}" class="w-full p-2 border border-gray-300 rounded-xl">
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
                    <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">닫기</button>
                    <button type="button" onclick="confirmSavingDeposit('${asset.id}')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm">납입 반영</button>
                </div>
            </div>`;
    } else if (activeTab === 'withdraw') {
        tabBodyHtml = `
            <div class="space-y-3 text-xs">
                <p class="text-[11px] text-gray-500">상품을 해지하지 않고 원금 중 일부만 출금 통장으로 돌려받습니다. 연결된 정기 지출은 그대로 유지됩니다.</p>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">인출일</label>
                        <input type="date" id="savWdDate" value="${todayStr}" class="w-full p-2 border border-gray-300 rounded-xl font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">입금 받을 통장</label>
                        <select id="savWdTo" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${accOpts}</select>
                    </div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">인출 원금 (원)</label>
                        <div class="relative">
                            <input type="text" inputmode="numeric" id="savWdPrincipal" oninput="formatCommaInput(this); updateSavingWithdrawPreview(${currentVal})" placeholder="인출할 원금" class="w-full p-2 pr-7 border border-blue-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('savWdPrincipal', () => updateSavingWithdrawPreview(${currentVal}))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                    </div>
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">발생 이자 (선택 · 0원)</label>
                        <div class="relative">
                            <input type="text" inputmode="numeric" id="savWdInterest" oninput="formatCommaInput(this); updateSavingWithdrawPreview(${currentVal})" value="0" placeholder="0" class="w-full p-2 pr-7 border border-gray-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('savWdInterest', () => updateSavingWithdrawPreview(${currentVal}))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                    </div>
                </div>
                <div id="savWdPreview" class="bg-blue-50/50 p-2.5 rounded-xl border border-blue-100 text-[11px] text-gray-600">현재 잔액 ${currentVal.toLocaleString()}원 중 일부 원금을 인출합니다.</div>
                <div>
                    <label class="block font-bold text-gray-600 mb-1">메모</label>
                    <input type="text" id="savWdMemo" value="${escHtml(`[일부 인출] ${asset.name}`)}" class="w-full p-2 border border-gray-300 rounded-xl">
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
                    <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">닫기</button>
                    <button type="button" onclick="confirmSavingPartialWithdraw('${asset.id}', ${currentVal})" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">일부 인출 반영</button>
                </div>
            </div>`;
    } else if (activeTab === 'close') {
        const defaultKind = (matInfo && matInfo.dDay <= 30) ? 'maturity' : (asset.maturityDate ? 'maturity' : 'early_cancel');
        const defaultDate = (defaultKind === 'maturity' && asset.maturityDate && asset.maturityDate <= todayStr) ? asset.maturityDate : todayStr;
        const linkedNotice = linkedAts.length > 0
            ? `<div class="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900">
                   연결된 활성 <b>[정기 지출] ${linkedAts.length}건</b>(${escHtml(linkedAts.map(x => x.name).join(', '))})도 함께 자동 종료됩니다.
               </div>`
            : '';

        tabBodyHtml = `
            <div class="space-y-3 text-xs">
                <div class="grid grid-cols-2 gap-2">
                    <label class="flex items-center justify-center gap-1.5 p-2 rounded-xl border border-emerald-200 bg-emerald-50/60 cursor-pointer font-bold text-emerald-900">
                        <input type="radio" name="savCloseKind" value="maturity" ${defaultKind === 'maturity' ? 'checked' : ''} onchange="updateSavingClosePreview(${currentVal})" class="accent-emerald-600">
                        <span>만기 수령</span>
                    </label>
                    <label class="flex items-center justify-center gap-1.5 p-2 rounded-xl border border-amber-200 bg-amber-50/60 cursor-pointer font-bold text-amber-900">
                        <input type="radio" name="savCloseKind" value="early_cancel" ${defaultKind === 'early_cancel' ? 'checked' : ''} onchange="updateSavingClosePreview(${currentVal})" class="accent-amber-600">
                        <span>중도 해지 (해약)</span>
                    </label>
                </div>

                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">수령일 (해지일)</label>
                        <input type="date" id="savCloseDate" value="${defaultDate}" class="w-full p-2 border border-gray-300 rounded-xl font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">입금 받을 통장</label>
                        <select id="savCloseTo" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${accOpts}</select>
                    </div>
                </div>

                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">수령 원금 (원)</label>
                        <div class="relative">
                            <input type="text" inputmode="numeric" id="savClosePrincipal" oninput="formatCommaInput(this); updateSavingClosePreview(${currentVal})" value="${formatNumberToInput(currentVal, true)}" class="w-full p-2 pr-7 border border-emerald-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('savClosePrincipal', () => updateSavingClosePreview(${currentVal}))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                    </div>
                    <div>
                        <label class="block font-bold text-gray-600 mb-1">세후 이자 (원 · 수입 기록)</label>
                        <div class="relative">
                            <input type="text" inputmode="numeric" id="savCloseInterest" oninput="formatCommaInput(this); updateSavingClosePreview(${currentVal})" value="0" placeholder="0" class="w-full p-2 pr-7 border border-blue-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('savCloseInterest', () => updateSavingClosePreview(${currentVal}))" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                    </div>
                </div>

                <div id="savClosePreviewBox" class="bg-emerald-50/60 p-3 rounded-xl border border-emerald-200 text-xs space-y-1"></div>
                ${linkedNotice}
                <p class="text-[11px] text-gray-400">확정 시 원금 회수 이체 + 세후 이자 수입 기록 후 상품은 [해지(보관)] 처리됩니다. 실수 시 [만기·해지 보관함]에서 원복할 수 있습니다.</p>

                <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
                    <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">닫기</button>
                    <button type="button" onclick="confirmSavingClose('${asset.id}', ${currentVal})" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm">처리 확정</button>
                </div>
            </div>`;
    } else {
        // info tab (정보 수정 + 잔액 보정)
        tabBodyHtml = `
            <div class="space-y-4 text-xs">
                <div class="space-y-2.5">
                    <div class="font-bold text-gray-700">예·적금 상세 정보 수정</div>
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">상품 유형</label>
                            <select id="savInfoType" onchange="onSavInfoTypeChange()" class="w-full p-2 border border-gray-300 rounded-xl bg-white font-bold">
                                <option value="" ${!asset.savingType ? 'selected' : ''}>(선택 안 함)</option>
                                <option value="예금" ${asset.savingType === '예금' ? 'selected' : ''}>예금</option>
                                <option value="정기적금" ${asset.savingType === '정기적금' ? 'selected' : ''}>정기적금</option>
                                <option value="자유적금" ${asset.savingType === '자유적금' ? 'selected' : ''}>자유적금</option>
                                <option value="주택청약" ${asset.savingType === '주택청약' ? 'selected' : ''}>주택청약</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-gray-600 mb-1">연 이율 (% · 참고)</label>
                            <input type="text" inputmode="decimal" id="savInfoRate" value="${escHtml(asset.interestRate || '')}" placeholder="예: 3.5" class="w-full p-2 border border-gray-300 rounded-xl text-right">
                        </div>
                    </div>
                    <div class="space-y-1">
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="block text-[11px] font-bold text-gray-600 mb-1">가입일</label>
                                <input type="date" id="savInfoStart" value="${escHtml(asset.startDate || '')}" class="w-full p-2 border border-gray-300 rounded-xl bg-white">
                            </div>
                            <div>
                                <label id="savInfoMaturityLabel" class="block text-[11px] font-bold text-gray-600 mb-1">${asset.savingType === '주택청약' ? '만기일 (선택 · 청약 미입력)' : '만기일 (선택)'}</label>
                                <input type="date" id="savInfoMaturity" value="${escHtml(asset.maturityDate || '')}" class="w-full p-2 border border-gray-300 rounded-xl bg-white">
                            </div>
                        </div>
                        <div id="savInfoMaturityHint" class="${asset.savingType === '주택청약' ? '' : 'hidden'} text-[11px] text-blue-700 bg-blue-50/70 border border-blue-100 rounded-lg px-2.5 py-1.5">
                            주택청약은 만기일을 비워두면 만기 알림에서 자동 제외되며, 추가 납입·인출 시 소분류 <b>[청약]</b>이 자동 적용됩니다.
                        </div>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-gray-600 mb-1">만기 입금 기본 통장</label>
                        <select id="savInfoPayout" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${payoutOpts}</select>
                    </div>
                    <div class="flex justify-end">
                        <button type="button" onclick="saveSavingInfoUpdate('${asset.id}')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm">상품 정보 저장</button>
                    </div>
                </div>

                <div class="pt-3 border-t border-gray-200 space-y-2">
                    <div class="font-bold text-gray-700">잔액 보정 (통계 영향 없이 현재 원금 맞추기)</div>
                    <div class="flex items-center gap-2">
                        <div class="relative flex-1">
                            <input type="text" inputmode="numeric" id="savInfoAdjustBal" oninput="formatCommaInput(this)" value="${formatNumberToInput(currentVal, true)}" placeholder="실제 원금 입력" class="w-full p-2 pr-7 border border-blue-300 rounded-xl font-bold text-right">
                            <button type="button" onclick="clearNumericInput('savInfoAdjustBal')" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                        </div>
                        <button type="button" onclick="saveSavingInlineBalanceAdjust('${asset.id}', ${currentVal})" class="px-3.5 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs whitespace-nowrap shrink-0">잔액 맞추기</button>
                    </div>
                </div>
            </div>`;
    }

    const subMetaParts = [];
    if (asset.startDate) subMetaParts.push(`가입 ${asset.startDate}`);
    if (asset.maturityDate) subMetaParts.push(`만기 ${asset.maturityDate}`);
    if (asset.interestRate) subMetaParts.push(`연 ${asset.interestRate}%`);

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-emerald-100 pb-3">
            <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                    ${getOwnerBadgeHtml(asset.owner)}
                    <span class="px-1.5 py-0.5 rounded ${asset.savingType === '주택청약' ? 'bg-blue-50 text-blue-800 border-blue-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'} border font-bold text-[10px]">${escHtml(asset.savingType || '예·적금')}</span>
                    <h3 class="title-font text-xl text-emerald-900 truncate">${escHtml(asset.name)}</h3>
                    ${matInfo && matInfo.isUrgent ? `<span class="px-1.5 py-0.5 rounded font-bold text-[10px] ${matInfo.cls}">${escHtml(matInfo.text)}</span>` : ''}
                </div>
                <div class="text-[11px] text-gray-500 mt-0.5">
                    현재 누적 원금 <b class="text-gray-800">${currentVal.toLocaleString()}원</b>${subMetaParts.length ? ' · ' + escHtml(subMetaParts.join(' · ')) : ''}
                </div>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>

        <div class="grid grid-cols-4 gap-1.5">${tabBarHtml}</div>
        ${tabBodyHtml}`);

    if (activeTab === 'close') updateSavingClosePreview(currentVal);
}

function onSavInfoTypeChange() {
    const isChungyak = (document.getElementById('savInfoType')?.value === '주택청약');
    const lbl = document.getElementById('savInfoMaturityLabel');
    const hint = document.getElementById('savInfoMaturityHint');
    if (lbl) lbl.textContent = isChungyak ? '만기일 (선택 · 청약 미입력)' : '만기일 (선택)';
    if (hint) hint.classList.toggle('hidden', !isChungyak);
}

function confirmSavingDeposit(assetId) {
    const asset = findAsset(assetId);
    if (!asset) return;
    const date = document.getElementById('savDepDate')?.value || '';
    const fromAcc = document.getElementById('savDepFrom')?.value || '';
    const amount = parseCommaNumber(document.getElementById('savDepAmt')?.value);
    const memo = (document.getElementById('savDepMemo')?.value || '').trim() || `[예·적금 납입] ${asset.name}`;

    if (!date) return alert('납입일을 선택해 주세요.');
    if (!fromAcc) return alert('출금 통장을 선택해 주세요.');
    if (amount <= 0) return alert('납입 금액을 1원 이상 입력해 주세요.');

    const catInfo = getSavingTransferCategoryInfo(asset.savingType);
    db.transactions.push({
        id: 'TX_SAV_DEP_' + Date.now(),
        date,
        user: asset.owner || db.config.defaultUser || db.users[0],
        type: catInfo.typeName,
        catMain: catInfo.catMain,
        catSub: catInfo.catSub,
        method: fromAcc,
        targetAsset: asset.id,
        memo,
        amount,
        installmentMonths: 1
    });

    closeCustomModal();
    saveDb();
}

function updateSavingWithdrawPreview(currentVal) {
    const el = document.getElementById('savWdPreview');
    if (!el) return;
    const principal = parseCommaNumber(document.getElementById('savWdPrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('savWdInterest')?.value);
    const total = principal + interest;
    if (principal > currentVal) {
        el.innerHTML = `<span class="text-rose-600 font-bold">인출 원금이 현재 잔액(${currentVal.toLocaleString()}원)을 초과했습니다.</span>`;
        return;
    }
    if (principal <= 0) {
        el.textContent = `현재 잔액 ${currentVal.toLocaleString()}원 중 일부 원금을 인출합니다.`;
        return;
    }
    const remain = Math.max(0, currentVal - principal);
    el.innerHTML = `총 통장 입금액 <b class="text-blue-700">${total.toLocaleString()}원</b> (원금 ${principal.toLocaleString()}원${interest > 0 ? ` + 이자 ${interest.toLocaleString()}원` : ''}) · 인출 후 잔액 <b>${remain.toLocaleString()}원</b>`;
}

function confirmSavingPartialWithdraw(assetId, currentVal) {
    const asset = findAsset(assetId);
    if (!asset) return;
    const date = document.getElementById('savWdDate')?.value || '';
    const toAcc = document.getElementById('savWdTo')?.value || '';
    const principal = parseCommaNumber(document.getElementById('savWdPrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('savWdInterest')?.value);
    const memo = (document.getElementById('savWdMemo')?.value || '').trim() || `[일부 인출] ${asset.name}`;

    if (!date) return alert('인출일을 선택해 주세요.');
    if (!toAcc) return alert('입금 받을 통장을 선택해 주세요.');
    if (principal <= 0) return alert('인출 원금을 1원 이상 입력해 주세요.');
    if (principal > currentVal) return alert(`인출 원금은 현재 잔액(${currentVal.toLocaleString()}원)을 초과할 수 없습니다.`);

    const trCat = getSavingTransferCategoryInfo(asset.savingType);
    const user = asset.owner || db.config.defaultUser || db.users[0];
    db.transactions.push({
        id: 'TX_SAV_WD_' + Date.now(),
        date,
        user,
        type: trCat.typeName,
        catMain: trCat.catMain,
        catSub: trCat.catSub,
        method: asset.id,
        targetAsset: toAcc,
        memo,
        amount: principal,
        installmentMonths: 1
    });

    if (interest > 0) {
        const incCat = getSavingInterestCategoryInfo();
        db.transactions.push({
            id: 'TX_SAV_WDI_' + (Date.now() + 1),
            date,
            user,
            type: incCat.typeName,
            catMain: incCat.catMain,
            catSub: incCat.catSub,
            method: toAcc,
            targetAsset: '',
            memo: `[일부 인출 이자] ${asset.name}`,
            amount: interest,
            installmentMonths: 1
        });
    }

    closeCustomModal();
    saveDb();
}

function updateSavingClosePreview(currentVal) {
    const box = document.getElementById('savClosePreviewBox');
    if (!box) return;
    const kind = document.querySelector('input[name="savCloseKind"]:checked')?.value || 'maturity';
    const principal = parseCommaNumber(document.getElementById('savClosePrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('savCloseInterest')?.value);
    const total = principal + interest;
    const diff = currentVal - principal;

    const kindLabel = kind === 'early_cancel' ? '중도 해지' : '만기 수령';
    const diffHint = diff === 0
        ? `<div class="text-[11px] text-emerald-700">처리 후 예·적금 잔액이 정확히 0원이 됩니다.</div>`
        : `<div class="text-[11px] text-amber-800 font-bold">※ 현재 계산 원금(${currentVal.toLocaleString()}원)과 ${Math.abs(diff).toLocaleString()}원 차이가 있습니다. 필요 시 [정보·보정]에서 먼저 잔액을 맞춰 주세요.</div>`;

    box.innerHTML = `
        <div class="flex justify-between items-baseline">
            <span class="font-bold text-emerald-900">${kindLabel} 총 통장 입금액</span>
            <span class="text-lg font-bold text-blue-600">+${total.toLocaleString()}원</span>
        </div>
        <div class="text-[11px] text-gray-600">원금 회수 ${principal.toLocaleString()}원 (이체) ${interest > 0 ? `+ 세후 이자 ${interest.toLocaleString()}원 (수입 · 이자·배당)` : '(이자 없음)'}</div>
        ${diffHint}`;
}

function confirmSavingClose(assetId, currentVal) {
    const asset = findAsset(assetId);
    if (!asset) return;
    const kind = document.querySelector('input[name="savCloseKind"]:checked')?.value || 'maturity';
    const date = document.getElementById('savCloseDate')?.value || '';
    const toAcc = document.getElementById('savCloseTo')?.value || '';
    const principal = parseCommaNumber(document.getElementById('savClosePrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('savCloseInterest')?.value);

    if (!date) return alert('수령일(해지일)을 선택해 주세요.');
    if (!toAcc) return alert('입금 받을 통장을 선택해 주세요.');
    if (principal <= 0 && interest <= 0) return alert('수령 원금 또는 세후 이자를 입력해 주세요.');

    const kindLabel = kind === 'early_cancel' ? '중도해지' : '만기';
    const user = asset.owner || db.config.defaultUser || db.users[0];
    const nowTs = Date.now();
    let principalTxId = '';
    let interestTxId = '';

    if (principal > 0) {
        const trCat = getSavingTransferCategoryInfo(asset.savingType);
        principalTxId = 'TX_SAV_CL_P_' + nowTs;
        db.transactions.push({
            id: principalTxId,
            date,
            user,
            type: trCat.typeName,
            catMain: trCat.catMain,
            catSub: trCat.catSub,
            method: asset.id,
            targetAsset: toAcc,
            memo: `[${kindLabel} 원금 수령] ${asset.name}`,
            amount: principal,
            installmentMonths: 1,
            linkedSavingClosureAssetId: asset.id
        });
    }

    if (interest > 0) {
        const incCat = getSavingInterestCategoryInfo();
        interestTxId = 'TX_SAV_CL_I_' + (nowTs + 1);
        db.transactions.push({
            id: interestTxId,
            date,
            user,
            type: incCat.typeName,
            catMain: incCat.catMain,
            catSub: incCat.catSub,
            method: toAcc,
            targetAsset: '',
            memo: `[${kindLabel} 이자] ${asset.name}`,
            amount: interest,
            installmentMonths: 1,
            linkedSavingClosureAssetId: asset.id
        });
    }

    // 연결된 활성 [정기 지출] 자동 종료 및 원복용 이전 상태 저장
    const closeYM = date.slice(0, 7);
    const endedAutoTransfers = [];
    getSavingLinkedAutoTransfers(asset.id, true).forEach(at => {
        endedAutoTransfers.push({
            id: at.id,
            prevEndYM: at.endYM || '',
            prevActive: at.active !== false
        });
        at.active = false;
        if (!at.endYM || at.endYM > closeYM) {
            at.endYM = closeYM;
        }
    });

    asset.payoutAccount = toAcc;
    asset.closed = true;
    asset.closedDate = date;
    asset.closureRecord = {
        kind,
        date,
        principal,
        interest,
        payoutAccount: toAcc,
        principalTxId,
        interestTxId,
        endedAutoTransfers
    };

    closeCustomModal();
    saveDb();
}

function saveSavingInfoUpdate(assetId) {
    const asset = findAsset(assetId);
    if (!asset) return;
    const startDate = document.getElementById('savInfoStart')?.value || '';
    const maturityDate = document.getElementById('savInfoMaturity')?.value || '';
    if (startDate && maturityDate && maturityDate < startDate) {
        return alert('만기일은 가입일보다 같거나 이후 날짜로 입력해 주세요.');
    }
    asset.savingType = document.getElementById('savInfoType')?.value || '';
    asset.interestRate = (document.getElementById('savInfoRate')?.value || '').trim();
    asset.startDate = startDate;
    asset.maturityDate = maturityDate;
    asset.payoutAccount = document.getElementById('savInfoPayout')?.value || '';
    closeCustomModal();
    saveDb();
}

function saveSavingInlineBalanceAdjust(assetId, currentVal) {
    const asset = findAsset(assetId);
    if (!asset) return;
    const targetVal = parseCommaNumber(document.getElementById('savInfoAdjustBal')?.value);
    const diff = targetVal - currentVal;
    asset.initBalance = (Number(asset.initBalance) || 0) + diff;
    closeCustomModal();
    saveDb();
}

// =========================================================
// 만기·해지된 예·적금 보관함 팝업 & 원클릭 원복
// =========================================================
function openClosedSavingsHistoryModal() {
    const list = (db.assets || [])
        .filter(a => a.group === 'bank' && a.type === '예·적금' && a.closed && a.closureRecord && matchesGlobalUser(a.owner))
        .sort((a, b) => String(b.closureRecord.date || b.closedDate || '').localeCompare(String(a.closureRecord.date || a.closedDate || '')));

    const rowsHtml = list.length === 0
        ? `<div class="text-xs text-gray-400 py-6 text-center bg-gray-50 rounded-xl">만기·해지 처리된 예·적금 이력이 없습니다.</div>`
        : `<div class="space-y-2 max-h-[340px] overflow-y-auto pr-1">${list.map(a => {
            const cr = a.closureRecord;
            const kindBadge = cr.kind === 'early_cancel'
                ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">중도 해지</span>`
                : `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">만기 수령</span>`;
            const total = (Number(cr.principal) || 0) + (Number(cr.interest) || 0);
            const atCnt = Array.isArray(cr.endedAutoTransfers) ? cr.endedAutoTransfers.length : 0;
            return `
                <div class="bg-gray-50 p-3 rounded-xl border border-gray-200 space-y-1.5 text-xs">
                    <div class="flex justify-between items-center gap-2">
                        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                            ${kindBadge}
                            ${getOwnerBadgeHtml(a.owner)}
                            <span class="font-bold text-sm text-gray-800 truncate">${escHtml(a.name)}</span>
                        </div>
                        <button type="button" onclick="undoSavingClosure('${a.id}', true)" class="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0">원복하기</button>
                    </div>
                    <div class="text-[11px] text-gray-600 flex flex-wrap justify-between gap-1">
                        <span>처리일 ${escHtml(cr.date || a.closedDate || '-')} · 입금: ${getAsset5LabelHtml(cr.payoutAccount)}</span>
                        <span class="font-bold text-blue-600">총 +${total.toLocaleString()}원</span>
                    </div>
                    <div class="text-[10px] text-gray-400">
                        원금 ${Number(cr.principal || 0).toLocaleString()}원${Number(cr.interest || 0) > 0 ? ` · 세후 이자 ${Number(cr.interest).toLocaleString()}원` : ''}${atCnt > 0 ? ` · 정기 지출 ${atCnt}건 종료됨` : ''}
                    </div>
                </div>`;
        }).join('')}</div>`;

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-blue-100 pb-3">
            <div class="min-w-0 flex-1">
                <h3 class="title-font text-lg text-blue-900">만기 · 해지된 예·적금 보관함</h3>
                <p class="text-xs text-gray-500 mt-0.5">실수로 만기·해지 처리한 상품은 [원복하기]로 한 번에 되돌릴 수 있습니다.</p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600 shrink-0 whitespace-nowrap">닫기</button>
        </div>
        ${rowsHtml}
        <div class="flex justify-end pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">닫기</button>
        </div>`);
}

function undoSavingClosure(assetId, fromHistoryModal = false) {
    const asset = findAsset(assetId);
    if (!asset || !asset.closureRecord) return;
    const cr = asset.closureRecord;
    const kindLabel = cr.kind === 'early_cancel' ? '중도 해지' : '만기 수령';
    const atList = Array.isArray(cr.endedAutoTransfers) ? cr.endedAutoTransfers : [];

    const summaryLines = [
        `[${asset.name}] ${kindLabel}(${cr.date || '-'}) 처리를 원복하시겠습니까?`,
        '',
        `- 원금 회수 이체 삭제 (${Number(cr.principal || 0).toLocaleString()}원)`
    ];
    if (Number(cr.interest || 0) > 0) {
        summaryLines.push(`- 세후 이자 수입 삭제 (${Number(cr.interest).toLocaleString()}원)`);
    }
    summaryLines.push(`- [${asset.name}] 자산을 [사용 중] 상태로 복구`);
    if (atList.length > 0) {
        summaryLines.push(`- 함께 종료된 [정기 지출] ${atList.length}건 재활성화`);
    }

    if (!confirm(summaryLines.join('\n'))) return;

    const removeIds = new Set([cr.principalTxId, cr.interestTxId].filter(Boolean));
    if (removeIds.size > 0) {
        db.transactions = (db.transactions || []).filter(t => !removeIds.has(t.id));
    }

    atList.forEach(item => {
        const at = (db.autoTransfers || []).find(a => a.id === item.id);
        if (at) {
            at.active = (item.prevActive !== false);
            at.endYM = item.prevEndYM || '';
        }
    });

    asset.closed = false;
    asset.closedDate = '';
    delete asset.closureRecord;
    asset5ExpandedBank.saving = true;

    saveDb();
    if (fromHistoryModal) {
        const remain = (db.assets || []).some(a => a.group === 'bank' && a.type === '예·적금' && a.closed && a.closureRecord && matchesGlobalUser(a.owner));
        if (remain) openClosedSavingsHistoryModal();
        else closeCustomModal();
    }
}
