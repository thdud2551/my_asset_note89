// =========================================================
// [3. 정기 지출] 전용 모듈 (사전이체 미니팝업 · 이체완료 X/Y건 배지 · 올림이체 · 통합검색 · 비고 · 할부 월분할 · 해지 자산 관리)
// =========================================================
let atYear = todayObj.getFullYear();
let atMonth = todayObj.getMonth() + 1;
let atMasterFilter = 'active'; // 'all' | 'active' | 'paused' | 'ended'
let atFormOpen = false;
let atPendingExpandedUsers = {};
let atAppliedExpandedUsers = {};
let atMasterExpandedUsers = {};
let atSelectedPendingIds = new Set();
let atExecDrafts = {}; // key: `${ym}_${atId}` -> { date, preTransferDate, amountStr, instMonths }
let atSelectedMonths = [];

function getAtTypeRank(typeName) {
    const idx = (db.txTypes || []).findIndex(t => t.name === typeName);
    return idx >= 0 ? idx : 999;
}

// 정렬 통일: 사용자 -> 구분 -> 분류(대분류 -> 소분류) -> 항목 이름순
function compareAutoTransferItems(a, b) {
    return (
        (getOwnerRank(a.user) - getOwnerRank(b.user)) ||
        (getAtTypeRank(a.type) - getAtTypeRank(b.type)) ||
        compareKorean(a.catMain || '', b.catMain || '') ||
        compareKorean(a.catSub || '', b.catSub || '') ||
        compareKorean(a.name || '', b.name || '')
    );
}

// 할부 회차별 월 금액 계산 (가계부·지출분석과 동일한 1회차 잔여원금 합산 방식)
function getAtInstallmentSliceAmount(totalAmount, months, instIndex = 1) {
    const total = Number(totalAmount) || 0;
    const m = Number(months) || 1;
    if (m <= 1) return total;
    const base = Math.floor(total / m);
    const rem = total - (base * m);
    return instIndex === 1 ? (base + rem) : base;
}

// 사전 계좌이동 입금 대상 계좌 ID 판별 (체크카드 연결계좌 자동 매칭, 신용카드·수입·현금 제외)
function resolvePreTransferTargetId(typeName, methodId) {
    const b = getTypeBehavior(typeName);
    if (b === 'income') return '';
    const mId = resolveToAssetId(methodId);
    const asset = findAsset(mId);
    if (!asset) return '';

    if (b === 'transfer' || b === 'voucher') {
        if ((asset.group === 'bank' && asset.type !== '현금' && asset.type !== '실물자산') ||
            (asset.group === 'debt' && asset.type === '마이너스통장')) {
            return asset.id;
        }
        return '';
    }

    if (b === 'expense') {
        if (asset.group === 'card') {
            if (asset.type === '체크카드') {
                const linkedId = resolveToAssetId(asset.linkedAccount);
                const linked = findAsset(linkedId);
                if (linked && ((linked.group === 'bank' && linked.type !== '현금' && linked.type !== '실물자산') ||
                    (linked.group === 'debt' && linked.type === '마이너스통장'))) {
                    return linked.id;
                }
            }
            return '';
        }
        if ((asset.group === 'bank' && asset.type !== '현금' && asset.type !== '실물자산') ||
            (asset.group === 'debt' && asset.type === '마이너스통장')) {
            return asset.id;
        }
    }
    return '';
}

function getPreTransferInfoForAt(at) {
    if (!at || !at.usePreTransfer) return null;
    const fromId = resolveToAssetId(at.preTransferFrom);
    const targetId = resolvePreTransferTargetId(at.type, at.method);
    if (!fromId || !targetId || fromId === targetId) return null;
    return {
        fromId,
        targetId,
        day: Number(at.preTransferDay) || Number(at.dayOfMonth) || 1
    };
}

function getScheduledPreTransferDate(at, year, month) {
    const day = Number(at.preTransferDay) || Number(at.dayOfMonth) || 1;
    // 사전 계좌이동은 영업일 이동 없이 지정한 날짜 그대로 고정
    return makeClampedDate(year, month, 0, day);
}

// 해당 월에 이미 반영된 사전 계좌이동 거래 조회 (선반영 포함)
function findPreTransferTxForAutoItem(atId, ym) {
    return (db.transactions || []).find(t =>
        t.isPreTransfer && (
            (t.preTransferAutoId === atId && t.preTransferYM === ym) ||
            (t.linkedAutoMainTxId && db.transactions.some(m => m.id === t.linkedAutoMainTxId && m.autoTransferId === atId && m.autoTransferYM === ym))
        )
    ) || null;
}

function findLinkedPreTransferTx(mainTx) {
    if (!mainTx) return null;
    if (mainTx.linkedPreTransferTxId) {
        const byId = (db.transactions || []).find(t => t.id === mainTx.linkedPreTransferTxId);
        if (byId) return byId;
    }
    const byBackRef = (db.transactions || []).find(t => t.linkedAutoMainTxId === mainTx.id);
    if (byBackRef) return byBackRef;
    if (mainTx.autoTransferId && mainTx.autoTransferYM) {
        return (db.transactions || []).find(t =>
            t.isPreTransfer && t.preTransferAutoId === mainTx.autoTransferId && t.preTransferYM === mainTx.autoTransferYM
        ) || null;
    }
    return null;
}

function getAtDraftKey(ym, atId) {
    return `${ym}_${atId}`;
}

function getAtDraftValues(at, sched, exp, ym, preTx = null) {
    const saved = atExecDrafts[getAtDraftKey(ym, at.id)] || {};
    const [y, m] = ym.split('-').map(Number);
    const defaultAmtStr = exp.amount !== null ? formatNumberToInput(exp.amount) : '';
    return {
        date: saved.date !== undefined ? saved.date : sched.date,
        preTransferDate: saved.preTransferDate !== undefined ? saved.preTransferDate : (preTx ? preTx.date : getScheduledPreTransferDate(at, y, m)),
        amountStr: saved.amountStr !== undefined ? saved.amountStr : defaultAmtStr,
        instMonths: saved.instMonths !== undefined ? Number(saved.instMonths) : (Number(at.installmentMonths) || 1)
    };
}

function updateAtExecDraft(ym, atId, field, value) {
    const key = getAtDraftKey(ym, atId);
    if (!atExecDrafts[key]) atExecDrafts[key] = {};
    atExecDrafts[key][field] = value;
}

function clearAtDraftsForItem(atId) {
    Object.keys(atExecDrafts).forEach(k => {
        if (k.endsWith('_' + atId)) delete atExecDrafts[k];
    });
}

function fillAtAmountFromRef(ym, atId, amt) {
    const formatted = formatNumberToInput(amt);
    updateAtExecDraft(ym, atId, 'amountStr', formatted);
    const inp = document.getElementById('atExecAmt_' + atId);
    if (inp) {
        inp.value = formatted;
        inp.focus();
    }
}

function groupEntriesByOwner(entries, getOwnerFn) {
    const map = {};
    const order = [];
    (db.users || []).forEach(u => { map[u] = []; order.push(u); });
    entries.forEach(entry => {
        const own = getOwnerFn(entry) || '미지정';
        if (!map[own]) { map[own] = []; order.push(own); }
        map[own].push(entry);
    });
    return order.filter(o => map[o].length > 0).map(o => ({ owner: o, items: map[o] }));
}

function adjustToNextBusinessDay(dateStr) {
    let cand = dateStr;
    for (let i = 0; i < 15; i++) {
        const y = Number(cand.slice(0, 4));
        const dow = getDowFromStr(cand);
        const hols = getKoreanHolidaysForYear(y);
        if (dow !== 0 && dow !== 6 && !hols[cand]) {
            return { date: cand, shifted: cand !== dateStr };
        }
        cand = shiftDateStr(cand, 1);
    }
    return { date: dateStr, shifted: false };
}

function getScheduledDateForAutoItem(at, year, month) {
    const baseDate = makeClampedDate(year, month, 0, at.dayOfMonth || 1);
    if (at.shiftBusinessDay) {
        return adjustToNextBusinessDay(baseDate);
    }
    return { date: baseDate, shifted: false };
}

function isAutoItemDueInMonth(at, year, month) {
    if (at.active === false) return false;
    const ym = formatYM(year, month);
    if (at.startYM && ym < at.startYM) return false;
    if (at.endYM && ym > at.endYM) return false;
    if (at.cycleType === 'specific') {
        return Array.isArray(at.months) && at.months.includes(month);
    }
    return true;
}

function findAppliedTxForAutoItem(atId, ym) {
    return db.transactions.find(t => t.autoTransferId === atId && t.autoTransferYM === ym && !t.isPreTransfer) || null;
}

function findPrevYearAmountForAutoItem(atId, year, month) {
    const prevYM = formatYM(year - 1, month);
    const prevTx = findAppliedTxForAutoItem(atId, prevYM);
    return prevTx ? Number(prevTx.amount) : null;
}

function findPrevMonthAmountForAutoItem(atId, year, month) {
    const prev = addMonthToYM(year, month, -1);
    const prevYM = formatYM(prev.y, prev.m);
    const prevTx = findAppliedTxForAutoItem(atId, prevYM);
    return prevTx ? Number(prevTx.amount) : null;
}

function getExpectedAmountForAutoItem(at, year, month) {
    const ym = formatYM(year, month);
    const applied = findAppliedTxForAutoItem(at.id, ym);
    if (applied) return { amount: Number(applied.amount), source: 'applied', prevMonthAmount: null };

    const preTx = findPreTransferTxForAutoItem(at.id, ym);
    if (at.amountType === 'variable') {
        const prevMonthAmt = findPrevMonthAmountForAutoItem(at.id, year, month);
        const prevYearAmt = findPrevYearAmountForAutoItem(at.id, year, month);
        if (prevYearAmt !== null) return { amount: prevYearAmt, source: 'prevYear', prevMonthAmount: prevMonthAmt };
        if (preTx && Number(preTx.amount) > 0) {
            return { amount: Number(preTx.amount), source: 'preTransfer', prevMonthAmount: prevMonthAmt };
        }
        return { amount: null, source: 'blank', prevMonthAmount: prevMonthAmt };
    }
    // 고정 금액형은 천원·만원 올림 사전이체를 하더라도 본 출금 금액(원래 고정 금액) 유지
    return { amount: Number(at.amount) || 0, source: 'fixed', prevMonthAmount: null };
}

// 정기 지출에서 할부로 반영된 항목의 2회차~N회차 자동 표시 목록 (결제일 기준)
function getAutoInstallmentFollowupsForMonth(year, month, excludeTxIds) {
    const list = [];
    (db.transactions || []).forEach(t => {
        if (t.isPreTransfer) return;
        if (!t.fromAutoTransfer && !t.autoTransferId) return;
        if (!matchesGlobalUser(t.user)) return;
        if (getTypeBehavior(t.type) !== 'expense') return;
        if (!t.date || t.date.length < 10) return;

        const months = Number(t.installmentMonths) || 1;
        if (months <= 1) return;
        if (excludeTxIds && excludeTxIds.has(t.id)) return;

        const [txY, txM, txD] = t.date.split('-').map(Number);
        const diff = (year - txY) * 12 + (month - txM);
        if (diff >= 1 && diff < months) {
            const idx = diff + 1;
            const totalAmount = Number(t.amount) || 0;
            list.push({
                tx: t,
                instIndex: idx,
                instMonths: months,
                totalAmount,
                displayAmount: getAtInstallmentSliceAmount(totalAmount, months, idx),
                displayDate: makeClampedDate(txY, txM, diff, txD),
                originalDate: t.date,
                sortKey: {
                    user: t.user,
                    type: t.type,
                    catMain: t.catMain || '',
                    catSub: t.catSub || '',
                    name: t.memo || ''
                }
            });
        }
    });
    return list.sort((a, b) => compareAutoTransferItems(a.sortKey, b.sortKey));
}

function getSpecificPendingAutoItemsForMonth(year, month) {
    const ym = formatYM(year, month);
    const list = [];
    (db.autoTransfers || []).forEach(at => {
        if (at.cycleType !== 'specific') return;
        if (!isAutoItemDueInMonth(at, year, month)) return;
        if (!matchesGlobalUser(at.user)) return;
        if (findAppliedTxForAutoItem(at.id, ym)) return;
        const sched = getScheduledDateForAutoItem(at, year, month);
        const exp = getExpectedAmountForAutoItem(at, year, month);
        list.push({
            id: at.id,
            name: at.name,
            date: sched.date,
            shifted: sched.shifted,
            expectedAmount: exp.amount,
            source: exp.source,
            type: at.type
        });
    });
    return list.sort((a, b) => a.date.localeCompare(b.date) || compareKorean(a.name, b.name));
}

function getMonthlyFixedExpenseHint() {
    const nowY = todayObj.getFullYear();
    const nowM = todayObj.getMonth() + 1;
    const nowYM = formatYM(nowY, nowM);
    return (db.autoTransfers || [])
        .filter(at => at.active !== false && at.cycleType !== 'specific' && (getTypeBehavior(at.type) === 'expense' || !!at.includeInExpense))
        .filter(at => (!at.startYM || nowYM >= at.startYM) && (!at.endYM || nowYM <= at.endYM))
        .reduce((s, at) => {
            const exp = getExpectedAmountForAutoItem(at, nowY, nowM);
            const rawAmt = exp.amount || 0;
            const asset = findAsset(at.method);
            const isCredit = getTypeBehavior(at.type) === 'expense' && asset && asset.type === '신용카드';
            const instM = isCredit ? (Number(at.installmentMonths) || 1) : 1;
            return s + getAtInstallmentSliceAmount(rawAmt, instM, 1);
        }, 0);
}

// =========================================================
// [3. 정기 지출] 월별 데이터 계산 · 화면 렌더링
// =========================================================
function getDueItemsForAtMonth(year, month) {
    const ym = formatYM(year, month);
    return (db.autoTransfers || []).filter(at => {
        if (!matchesGlobalUser(at.user)) return false;
        return isAutoItemDueInMonth(at, year, month);
    }).map(at => {
        const sched = getScheduledDateForAutoItem(at, year, month);
        const applied = findAppliedTxForAutoItem(at.id, ym);
        const preTx = applied ? findLinkedPreTransferTx(applied) : findPreTransferTxForAutoItem(at.id, ym);
        const exp = getExpectedAmountForAutoItem(at, year, month);
        const b = getTypeBehavior(at.type);
        const asset = findAsset(at.method);
        const isCredit = (b === 'expense' && asset && asset.type === '신용카드');

        let displayAmount = 0;
        let totalAmount = 0;
        let instMonths = 1;

        if (applied) {
            totalAmount = Number(applied.amount) || 0;
            instMonths = (b === 'expense') ? (Number(applied.installmentMonths) || 1) : 1;
            displayAmount = getAtInstallmentSliceAmount(totalAmount, instMonths, 1);
        } else {
            const draft = getAtDraftValues(at, sched, exp, ym, preTx);
            totalAmount = draft.amountStr ? parseCommaNumber(draft.amountStr) : 0;
            instMonths = isCredit ? (Number(draft.instMonths) || 1) : 1;
            displayAmount = totalAmount > 0 ? getAtInstallmentSliceAmount(totalAmount, instMonths, 1) : 0;
        }

        return { at, sched, applied, preTx, exp, isCredit, displayAmount, totalAmount, instMonths };
    }).sort((a, b) => compareAutoTransferItems(a.at, b.at));
}

function changeAtMonth(delta) {
    const next = addMonthToYM(atYear, atMonth, delta);
    atYear = next.y; atMonth = next.m;
    atSelectedPendingIds.clear();
    renderTab4();
}

function goAtToday() {
    const now = new Date();
    atYear = now.getFullYear(); atMonth = now.getMonth() + 1;
    atSelectedPendingIds.clear();
    renderTab4();
}

function jumpToAutoTransferMonth(year, month) {
    atYear = year; atMonth = month;
    atSelectedPendingIds.clear();
    switchMainTab('tab4');
}

function setAtMasterFilter(filter) {
    atMasterFilter = filter;
    ['all', 'active', 'paused', 'ended'].forEach(f => {
        const el = document.getElementById('atFilter-' + f);
        if (!el) return;
        el.className = (f === filter)
            ? "px-2.5 py-1 rounded-lg text-xs font-bold bg-white text-gray-800 shadow-sm"
            : "px-2.5 py-1 rounded-lg text-xs font-bold text-gray-500";
    });
    renderAtMasterList();
}

function clearAtExecSearch() {
    const inp = document.getElementById('atExecSearchInput');
    if (inp) inp.value = '';
    renderAtMonthlyExecutionListFromState();
}

function renderAtMonthlyExecutionListFromState() {
    const ym = formatYM(atYear, atMonth);
    const dueItems = getDueItemsForAtMonth(atYear, atMonth);
    const appliedTxIds = new Set(dueItems.filter(x => x.applied).map(x => x.applied.id));
    const instFollowups = getAutoInstallmentFollowupsForMonth(atYear, atMonth, appliedTxIds);
    renderAtMonthlyExecutionList(dueItems, instFollowups, ym);
}

function toggleAtPendingUserGroup(owner) {
    atPendingExpandedUsers[owner] = !atPendingExpandedUsers[owner];
    renderAtMonthlyExecutionListFromState();
}

function toggleAllAtPendingUserGroups() {
    const dueItems = getDueItemsForAtMonth(atYear, atMonth);
    const groups = groupEntriesByOwner(dueItems.filter(x => !x.applied), x => x.at.user);
    if (groups.length === 0) return;
    const allOpen = groups.every(g => !!atPendingExpandedUsers[g.owner]);
    groups.forEach(g => { atPendingExpandedUsers[g.owner] = !allOpen; });
    renderAtMonthlyExecutionListFromState();
}

function toggleAtAppliedUserGroup(owner) {
    atAppliedExpandedUsers[owner] = !atAppliedExpandedUsers[owner];
    renderAtMonthlyExecutionListFromState();
}

function toggleAllAtAppliedUserGroups() {
    const dueItems = getDueItemsForAtMonth(atYear, atMonth);
    const appliedDue = dueItems.filter(x => !!x.applied);
    const appliedTxIds = new Set(appliedDue.map(x => x.applied.id));
    const instFollowups = getAutoInstallmentFollowupsForMonth(atYear, atMonth, appliedTxIds);
    const owners = new Set([
        ...appliedDue.map(x => x.at.user || '미지정'),
        ...instFollowups.map(f => f.tx.user || '미지정')
    ]);
    if (owners.size === 0) return;
    const ownerArr = Array.from(owners);
    const allOpen = ownerArr.every(o => !!atAppliedExpandedUsers[o]);
    ownerArr.forEach(o => { atAppliedExpandedUsers[o] = !allOpen; });
    renderAtMonthlyExecutionListFromState();
}

function togglePendingUserSelect(owner, checked) {
    const pendingItems = getDueItemsForAtMonth(atYear, atMonth).filter(x => !x.applied);
    pendingItems.forEach(x => {
        if ((x.at.user || '미지정') === owner) {
            if (checked) atSelectedPendingIds.add(x.at.id);
            else atSelectedPendingIds.delete(x.at.id);
        }
    });
    renderAtMonthlyExecutionListFromState();
}

function togglePendingItemSelect(atId, checked) {
    if (checked) atSelectedPendingIds.add(atId);
    else atSelectedPendingIds.delete(atId);
    renderAtMonthlyExecutionListFromState();
}

function getAtAssetLabelHtml(idOrName, withOwner = true) {
    return (typeof getAssetLabelHtml === 'function')
        ? getAssetLabelHtml(idOrName, withOwner)
        : escHtml(getAssetLabel(idOrName, withOwner));
}

function isAtUsingClosedAsset(at) {
    if (!at || typeof isAssetClosed !== 'function') return false;
    if (isAssetClosed(at.method)) return true;
    const b = getTypeBehavior(at.type);
    if ((b === 'transfer' || b === 'voucher') && isAssetClosed(at.targetAsset)) return true;
    if (at.usePreTransfer && isAssetClosed(at.preTransferFrom)) return true;
    return false;
}

function matchesAtExecKeyword(at, keyword) {
    if (!keyword) return true;
    return [
        at.name,
        at.note,
        at.user,
        at.type,
        at.catMain,
        at.catSub,
        getAssetLabel(at.method),
        getAssetLabel(at.targetAsset),
        at.usePreTransfer ? getAssetLabel(at.preTransferFrom) : '',
        isAtUsingClosedAsset(at) ? '해지' : ''
    ].some(v => String(v || '').toLowerCase().includes(keyword));
}

function matchesFollowupExecKeyword(f, keyword) {
    if (!keyword) return true;
    const t = f.tx;
    const origAt = (db.autoTransfers || []).find(a => a.id === t.autoTransferId);
    return [
        t.memo,
        origAt ? origAt.note : '',
        t.user,
        t.type,
        t.catMain,
        t.catSub,
        getAssetLabel(t.method)
    ].some(v => String(v || '').toLowerCase().includes(keyword));
}

function renderTab4() {
    if (!document.getElementById('atMonthTitle')) return;
    const ym = formatYM(atYear, atMonth);
    const nextYMObj = addMonthToYM(atYear, atMonth, 1);
    const nextYM = formatYM(nextYMObj.y, nextYMObj.m);

    document.getElementById('atMonthTitle').textContent = `${atYear}년 ${atMonth}월 정기 지출`;

    const dueItems = getDueItemsForAtMonth(atYear, atMonth);
    const appliedTxIds = new Set(dueItems.filter(x => x.applied).map(x => x.applied.id));
    const instFollowups = getAutoInstallmentFollowupsForMonth(atYear, atMonth, appliedTxIds);

    let sumFixedExp = 0, sumTransfer = 0, sumIncludedTransfer = 0, sumSpecificExp = 0, doneCount = 0;
    dueItems.forEach(({ at, applied, displayAmount }) => {
        const b = getTypeBehavior(at.type);
        if (b === 'expense') {
            sumFixedExp += displayAmount;
            if (at.cycleType === 'specific') sumSpecificExp += displayAmount;
        } else if (b === 'transfer' || b === 'voucher') {
            sumTransfer += displayAmount;
            if (at.includeInExpense) {
                sumFixedExp += displayAmount;
                sumIncludedTransfer += displayAmount;
                if (at.cycleType === 'specific') sumSpecificExp += displayAmount;
            }
        }
        if (applied) doneCount++;
    });

    // 2회차~N회차 정기 할부 자동 표시 항목도 월 고정비 및 완료 건수에 포함
    instFollowups.forEach(it => {
        sumFixedExp += it.displayAmount;
        doneCount++;
        const origAt = (db.autoTransfers || []).find(a => a.id === it.tx.autoTransferId);
        if (origAt && origAt.cycleType === 'specific') {
            sumSpecificExp += it.displayAmount;
        }
    });

    const totalItemCount = dueItems.length + instFollowups.length;
    document.getElementById('atSumExpense').textContent = `${sumFixedExp.toLocaleString()}원`;

    // 해당 월에 실제 포함된 항목만 보조 문구로 표시 (없는 달에는 숨김)
    const hintParts = [];
    if (sumIncludedTransfer > 0) hintParts.push(`고정비 포함 이체 ${sumIncludedTransfer.toLocaleString()}원 포함`);
    if (sumSpecificExp > 0) hintParts.push(`특정월(세금·보험) ${sumSpecificExp.toLocaleString()}원 포함`);
    const annualHintEl = document.getElementById('atSumAnnualHint');
    if (annualHintEl) {
        if (hintParts.length > 0) {
            annualHintEl.textContent = hintParts.join(' · ');
            annualHintEl.classList.remove('hidden');
        } else {
            annualHintEl.textContent = '';
            annualHintEl.classList.add('hidden');
        }
    }

    document.getElementById('atSumTransfer').textContent = `${sumTransfer.toLocaleString()}원`;
    document.getElementById('atSumStatus').textContent = `${doneCount} / ${totalItemCount}건 완료`;
    document.getElementById('atSumStatusSub').textContent = totalItemCount > doneCount
        ? `반영 대기 ${totalItemCount - doneCount}건`
        : (totalItemCount > 0 ? '이번 달 모든 항목 반영 완료' : '이번 달 예정 항목 없음');

    const endingItems = (db.autoTransfers || []).filter(at => {
        if (at.active === false || !at.endYM) return false;
        if (!matchesGlobalUser(at.user)) return false;
        return at.endYM === ym || at.endYM === nextYM;
    });
    const alertBox = document.getElementById('atEndingAlertBanner');
    if (endingItems.length > 0) {
        alertBox.classList.remove('hidden');
        document.getElementById('atEndingAlertText').innerHTML = endingItems.map(at => {
            const label = at.endYM === ym ? '이번 달 종료' : '다음 달 종료 예정';
            const badgeCls = at.endYM === ym ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800';
            return `<span class="inline-flex items-center gap-1 mr-2"><b>${escHtml(at.name)}</b><span class="text-[10px] px-1.5 py-0.5 rounded font-bold ${badgeCls}">${label}</span></span>`;
        }).join('');
    } else {
        alertBox.classList.add('hidden');
    }

    renderAtMonthlyExecutionList(dueItems, instFollowups, ym);
    syncAtFormOptions();
    renderAtMasterList();
}

function buildAtItemBadgesHtml(at, sched, applied, exp, ym, preTx = null) {
    const isEndingThisMonth = (at.endYM === ym);
    const isSpecific = (at.cycleType === 'specific');
    const appliedInst = applied ? (Number(applied.installmentMonths) || 1) : 1;
    const b = getTypeBehavior(at.type);
    const isIncTransfer = (b === 'transfer' || b === 'voucher') && !!at.includeInExpense;
    const preInfo = getPreTransferInfoForAt(at);

    const preBadge = (!applied && preTx)
        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">이체완료 ${preTx.date.slice(5).replace('-', '/')} · ${Number(preTx.amount).toLocaleString()}원</span>`
        : (preInfo ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">사전이체</span>` : '');
    const closedWarnBadge = (!applied && isAtUsingClosedAsset(at))
        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold whitespace-nowrap">해지 자산 확인</span>`
        : '';

    return [
        closedWarnBadge,
        isSpecific
            ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold">특정월</span>`
            : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold">매월</span>`,
        preBadge,
        isIncTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold">고정비 포함</span>` : '',
        sched.shifted ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold">영업일 보정</span>` : '',
        (!applied && exp.source === 'prevYear') ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-bold">전년 동월 기준</span>` : '',
        (!applied && exp.source === 'blank') ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">변동 · 직접 입력</span>` : '',
        (!applied && at.amountType === 'variable' && exp.prevMonthAmount > 0)
            ? `<button type="button" onclick="fillAtAmountFromRef('${ym}', '${at.id}', ${exp.prevMonthAmount})" title="클릭하면 전월 금액을 입력칸에 채웁니다" class="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold transition">전월 ${exp.prevMonthAmount.toLocaleString()}원</button>`
            : '',
        (applied && appliedInst > 1) ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold">1/${appliedInst}회차</span>` : '',
        isEndingThisMonth ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">이번 달 종료</span>` : ''
    ].filter(Boolean).join(' ');
}

function buildAtExecInstSelectHtml(at, selectedInstMonths, ym) {
    const b = getTypeBehavior(at.type);
    const asset = findAsset(at.method);
    if (b !== 'expense' || !asset || asset.type !== '신용카드') {
        return `<span class="hidden sm:inline-flex w-[78px] justify-center items-center text-gray-300 text-xs select-none" aria-hidden="true">-</span>`;
    }
    const curM = Number(selectedInstMonths) || 1;
    let opts = `<option value="1" ${curM === 1 ? 'selected' : ''}>일시불</option>`;
    for (let m = 2; m <= 36; m++) {
        opts += `<option value="${m}" ${curM === m ? 'selected' : ''}>${m}개월</option>`;
    }
    return `<select id="atExecInst_${at.id}" onchange="updateAtExecDraft('${ym}', '${at.id}', 'instMonths', Number(this.value))" title="신용카드 할부 개월 수" class="w-[78px] p-1.5 bg-pink-50/50 border border-pink-200 rounded-xl text-xs font-bold text-pink-900">${opts}</select>`;
}
