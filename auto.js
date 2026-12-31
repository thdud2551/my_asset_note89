// =========================================================
// [3. 정기 지출] 전용 모듈 (사전이체 미니팝업 · 이체완료 X/Y건 배지 · 올림이체 · 통합검색 · 비고 · 할부 월분할 · 해지 자산 관리 · 정기항목 아코디언 상세보기)
// =========================================================
let atYear = todayObj.getFullYear();
let atMonth = todayObj.getMonth() + 1;
let atMasterFilter = 'active'; // 'all' | 'active' | 'paused' | 'ended'
let atFormOpen = false;
let atPendingExpandedUsers = {};
let atAppliedExpandedUsers = {};
let atMasterExpandedUsers = {};
let atMasterExpandedDetailIds = new Set();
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
        const monthsArr = Array.isArray(at.months) ? at.months : (Array.isArray(at.specificMonths) ? at.specificMonths : []);
        return monthsArr.includes(month);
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
    atMasterExpandedDetailIds.clear();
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

function getAtClosedAssetNames(at) {
    if (!at || typeof isAssetClosed !== 'function') return [];
    const list = [];
    const b = getTypeBehavior(at.type);
    if (isAssetClosed(at.method)) list.push(getAssetLabel(at.method));
    if ((b === 'transfer' || b === 'voucher') && isAssetClosed(at.targetAsset)) list.push(getAssetLabel(at.targetAsset));
    if (at.usePreTransfer && isAssetClosed(at.preTransferFrom)) list.push(getAssetLabel(at.preTransferFrom));
    return Array.from(new Set(list));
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

function renderAtMonthlyExecutionList(dueItems, instFollowups, ym) {
    const container = document.getElementById('atExecutionList');
    const selectAllWrap = document.getElementById('atSelectAllWrap');
    const execKeyword = (document.getElementById('atExecSearchInput')?.value || '').trim().toLowerCase();
    const clearBtn = document.getElementById('atExecSearchClearBtn');
    if (clearBtn) clearBtn.classList.toggle('hidden', !execKeyword);

    const allPendingItems = dueItems.filter(x => !x.applied);
    const allAppliedDueItems = dueItems.filter(x => !!x.applied);

    const validPendingSet = new Set(allPendingItems.map(x => x.at.id));
    Array.from(atSelectedPendingIds).forEach(id => {
        if (!validPendingSet.has(id)) atSelectedPendingIds.delete(id);
    });

    const pendingItems = execKeyword
        ? allPendingItems.filter(x => matchesAtExecKeyword(x.at, execKeyword))
        : allPendingItems;

    const appliedDueItems = execKeyword
        ? allAppliedDueItems.filter(x => matchesAtExecKeyword(x.at, execKeyword))
        : allAppliedDueItems;

    const filteredFollowups = execKeyword
        ? (instFollowups || []).filter(f => matchesFollowupExecKeyword(f, execKeyword))
        : (instFollowups || []);

    if (selectAllWrap) {
        selectAllWrap.classList.toggle('hidden', allPendingItems.length === 0);
        const bulkBtn = selectAllWrap.querySelector('button');
        if (bulkBtn) {
            bulkBtn.textContent = atSelectedPendingIds.size > 0
                ? `선택 일괄 반영 (${atSelectedPendingIds.size}건)`
                : '선택 일괄 반영';
        }
    }
    const selectAllChk = document.getElementById('atSelectAllChk');
    if (selectAllChk) {
        const allSel = allPendingItems.length > 0 && allPendingItems.every(x => atSelectedPendingIds.has(x.at.id));
        const someSel = atSelectedPendingIds.size > 0 && !allSel;
        selectAllChk.checked = allSel;
        selectAllChk.indeterminate = someSel;
    }

    const appliedEntries = [
        ...appliedDueItems.map(item => ({
            isFollowup: false,
            sortKey: item.at,
            item
        })),
        ...filteredFollowups.map(f => ({
            isFollowup: true,
            sortKey: f.sortKey,
            followup: f
        }))
    ].sort((a, b) => compareAutoTransferItems(a.sortKey, b.sortKey));

    if (allPendingItems.length === 0 && allAppliedDueItems.length === 0 && (instFollowups || []).length === 0) {
        container.innerHTML = `<div class="bg-white p-8 rounded-2xl border border-orange-100 text-center text-xs text-gray-400">이번 달에 예정된 정기 지출·이체 항목이 없습니다. 아래에서 새 항목을 등록해 보세요.</div>`;
        return;
    }

    if (execKeyword && pendingItems.length === 0 && appliedEntries.length === 0) {
        container.innerHTML = `<div class="bg-white p-8 rounded-2xl border border-orange-100 text-center text-xs text-gray-400">검색 조건에 맞는 미반영·반영완료 항목이 없습니다.</div>`;
        return;
    }

    // ---------------------------------------------------------
    // 1) 미반영 목록 (사전이체 완료 비율 X건/Y건 · 미입력 배지 제거 · 이체일/금액 우측 정렬)
    // ---------------------------------------------------------
    let pendingHtml = '';
    const indeterminateUserChkIds = [];

    if (allPendingItems.length === 0) {
        pendingHtml = `
            <div class="bg-green-50 p-5 rounded-2xl border border-green-200 text-center text-xs font-bold text-green-800">
                이번 달 예정된 정기 지출·이체를 모두 반영했습니다.
            </div>`;
    } else if (pendingItems.length > 0) {
        const pendingGroups = groupEntriesByOwner(pendingItems, x => x.at.user);
        const allPendingOpen = pendingGroups.every(g => !!atPendingExpandedUsers[g.owner]);
        const pendingTotalSum = pendingItems.reduce((s, x) => s + x.displayAmount, 0);

        const groupCardsHtml = pendingGroups.map((g, gIdx) => {
            const isOpen = !!execKeyword || !!atPendingExpandedUsers[g.owner];
            const escOwner = g.owner.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const groupSum = g.items.reduce((s, x) => s + x.displayAmount, 0);
            const specificCount = g.items.filter(x => x.at.cycleType === 'specific').length;
            const preTargetCount = g.items.filter(x => !!getPreTransferInfoForAt(x.at) || !!x.preTx).length;
            const preDoneCount = g.items.filter(x => !!x.preTx).length;
            const preAllDone = preTargetCount > 0 && preDoneCount >= preTargetCount;
            const preBadgeCls = preAllDone ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800';
            const selCount = g.items.filter(x => atSelectedPendingIds.has(x.at.id)).length;
            const allGroupSel = g.items.length > 0 && selCount === g.items.length;
            const chkId = `atPendingUserChk_${gIdx}`;
            if (selCount > 0 && !allGroupSel) indeterminateUserChkIds.push(chkId);

            const bodyHtml = isOpen ? `
                <div class="border-t border-orange-100 p-2.5 sm:p-3 space-y-2 bg-orange-50/30">
                    ${g.items.map(({ at, sched, applied, preTx, exp }) => {
                        const b = getTypeBehavior(at.type);
                        const isTr = (b === 'transfer' || b === 'voucher');
                        const methodHtml = isTr ? `${getAtAssetLabelHtml(at.method)} → ${getAtAssetLabelHtml(at.targetAsset)}` : getAtAssetLabelHtml(at.method);
                        const badges = buildAtItemBadgesHtml(at, sched, applied, exp, ym, preTx);
                        const draft = getAtDraftValues(at, sched, exp, ym, preTx);
                        const instSelectHtml = buildAtExecInstSelectHtml(at, draft.instMonths, ym);
                        const isChecked = atSelectedPendingIds.has(at.id);
                        const preInfo = getPreTransferInfoForAt(at);
                        const noteHtml = at.note
                            ? `<div class="text-[11px] text-amber-800 bg-amber-50/70 border border-amber-100 rounded-lg px-2 py-0.5 truncate" title="${escHtml(at.note)}">메모: ${escHtml(at.note)}</div>`
                            : '';

                        let preTransferBarHtml = '';
                        if (preTx) {
                            preTransferBarHtml = `
                                <div class="w-full pt-2 mt-1 border-t border-emerald-100 flex flex-wrap justify-between items-center gap-2 text-[11px] bg-emerald-50/60 px-2.5 py-1.5 rounded-xl">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] shrink-0">사전이체 완료</span>
                                        <span class="text-gray-600 truncate">${getAtAssetLabelHtml(preTx.method)} → ${getAtAssetLabelHtml(preTx.targetAsset)}</span>
                                    </div>
                                    <div class="flex flex-wrap items-center gap-2 ml-auto shrink-0">
                                        <span class="font-bold text-emerald-900 whitespace-nowrap">이체일 ${preTx.date}</span>
                                        <span class="text-emerald-300">|</span>
                                        <span class="font-bold text-emerald-900 whitespace-nowrap">이체금액 ${Number(preTx.amount).toLocaleString()}원</span>
                                        <button type="button" onclick="cancelPreTransferOnly('${preTx.id}')" class="px-2 py-1 bg-white hover:bg-red-50 border border-red-200 text-red-600 rounded-lg text-[10px] font-bold whitespace-nowrap shrink-0">이체 취소</button>
                                    </div>
                                </div>`;
                        } else if (preInfo) {
                            const preDayTxt = preInfo.day === 31 ? '말일' : `${preInfo.day}일`;
                            preTransferBarHtml = `
                                <div class="w-full pt-2 mt-1 border-t border-blue-100 flex flex-wrap justify-between items-center gap-2 text-[11px] bg-blue-50/50 px-2.5 py-1.5 rounded-xl">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">사전이체</span>
                                        <span class="text-blue-900 font-bold whitespace-nowrap">매월 ${preDayTxt}</span>
                                        <span class="text-gray-600 truncate">${getAtAssetLabelHtml(preInfo.fromId)} → ${getAtAssetLabelHtml(preInfo.targetId)}</span>
                                    </div>
                                    <button type="button" onclick="openPreTransferModal('${at.id}')" title="이체 날짜와 금액을 입력해 사전이체만 먼저 반영합니다" class="px-2.5 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-[11px] font-bold whitespace-nowrap shadow-sm ml-auto shrink-0">이체 반영</button>
                                </div>`;
                        }

                        return `
                            <div class="bg-white p-3 rounded-xl border border-orange-200 space-y-1.5 text-xs shadow-sm">
                                <div class="flex flex-wrap justify-between items-center gap-2.5">
                                    <div class="flex items-start gap-2 min-w-[200px] flex-1">
                                        <input type="checkbox" class="at-bulk-chk mt-1 rounded accent-orange-500" value="${at.id}" ${isChecked ? 'checked' : ''} onchange="togglePendingItemSelect('${at.id}', this.checked)">
                                        <div class="space-y-1 min-w-0 flex-1">
                                            <div class="flex items-center gap-1.5 flex-wrap">
                                                <span class="font-bold text-gray-800 text-sm">${escHtml(at.name)}</span>
                                                ${badges}
                                            </div>
                                            <div class="text-[11px] text-gray-500">
                                                ${escHtml(at.type)} (${formatCatPathHtml(at.catMain, at.catSub, 'font-bold text-gray-700', 'font-normal text-gray-500', 'text-gray-400 font-normal mx-1')}) · ${methodHtml}
                                            </div>
                                            ${noteHtml}
                                        </div>
                                    </div>
                                    <div class="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                                        <input type="date" id="atExecDate_${at.id}" title="실제 출금·결제일" value="${draft.date}" onchange="updateAtExecDraft('${ym}', '${at.id}', 'date', this.value)" class="w-[132px] p-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold">
                                        ${instSelectHtml}
                                        <input type="text" inputmode="numeric" id="atExecAmt_${at.id}" onfocus="if(this.value==='0') { this.value=''; updateAtExecDraft('${ym}', '${at.id}', 'amountStr', ''); }" oninput="formatCommaInput(this); updateAtExecDraft('${ym}', '${at.id}', 'amountStr', this.value)" value="${draft.amountStr}" placeholder="금액 입력" class="w-28 p-1.5 bg-white border border-orange-300 rounded-xl text-xs font-bold text-right">
                                        <button onclick="applySingleAutoTransfer('${at.id}')" class="px-3 py-1.5 btn-orange rounded-xl text-xs shadow-sm whitespace-nowrap">반영</button>
                                    </div>
                                </div>
                                ${preTransferBarHtml}
                            </div>`;
                    }).join('')}
                </div>` : '';

            return `
                <div class="bg-white rounded-2xl border border-orange-200 overflow-hidden shadow-sm">
                    <div onclick="toggleAtPendingUserGroup('${escOwner}')" class="px-3.5 py-3 flex flex-wrap justify-between items-center gap-2 cursor-pointer hover:bg-orange-50/40 select-none transition">
                        <div class="flex items-center gap-2 min-w-0 flex-wrap">
                            <input type="checkbox" id="${chkId}" ${allGroupSel ? 'checked' : ''} onclick="event.stopPropagation()" onchange="togglePendingUserSelect('${escOwner}', this.checked)" title="${escHtml(g.owner)} 미반영 전체 선택" class="rounded accent-orange-500 shrink-0">
                            ${getOwnerBadgeHtml(g.owner)}
                            <span class="font-bold text-sm text-orange-900 truncate">${escHtml(g.owner)}</span>
                            <span class="text-[11px] px-2 py-0.5 rounded-full bg-orange-50 text-orange-800 font-bold shrink-0 whitespace-nowrap">${g.items.length}건</span>
                            ${preTargetCount > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded ${preBadgeCls} font-bold shrink-0 whitespace-nowrap">이체완료 ${preDoneCount}건/${preTargetCount}건</span>` : ''}
                            ${specificCount > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold shrink-0 whitespace-nowrap">특정월 ${specificCount}건</span>` : ''}
                            ${selCount > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-500 text-white font-bold shrink-0 whitespace-nowrap">${selCount}건 선택</span>` : ''}
                        </div>
                        <div class="flex items-center gap-2 ml-auto shrink-0">
                            <span class="text-xs font-bold text-gray-800 whitespace-nowrap">예상 ${groupSum.toLocaleString()}원</span>
                            <span class="text-[11px] text-orange-600 font-bold">${isOpen ? '▲' : '▼'}</span>
                        </div>
                    </div>
                    ${bodyHtml}
                </div>`;
        }).join('');

        pendingHtml = `
            <div class="space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="text-xs font-bold text-orange-900 whitespace-nowrap">미반영 목록</span>
                        <span class="px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[10px] font-bold whitespace-nowrap">${pendingItems.length}건</span>
                        <span class="text-[11px] text-gray-500 truncate">예상 합계 ${pendingTotalSum.toLocaleString()}원</span>
                    </div>
                    ${!execKeyword ? `<button type="button" onclick="toggleAllAtPendingUserGroups()" class="px-2.5 py-1 bg-white hover:bg-orange-50 border border-orange-200 text-orange-800 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0">${allPendingOpen ? '모두 접기 ▲' : '모두 펼치기 ▼'}</button>` : ''}
                </div>
                ${groupCardsHtml}
            </div>`;
    }

    // ---------------------------------------------------------
    // 2) 반영완료 목록 (1단계 접기 · 기본 접힘 · 검색 시 자동 펼침)
    // ---------------------------------------------------------
    let appliedHtml = '';
    if (appliedEntries.length > 0) {
        const appliedGroups = groupEntriesByOwner(appliedEntries, entry => entry.sortKey.user);
        const allAppliedOpen = appliedGroups.every(g => !!atAppliedExpandedUsers[g.owner]);
        const appliedSum = appliedEntries.reduce((s, entry) => {
            return s + (entry.isFollowup ? entry.followup.displayAmount : entry.item.displayAmount);
        }, 0);

        const appliedGroupCardsHtml = appliedGroups.map(g => {
            const isOpen = !!execKeyword || !!atAppliedExpandedUsers[g.owner];
            const escOwner = g.owner.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const groupSum = g.items.reduce((s, entry) => {
                return s + (entry.isFollowup ? entry.followup.displayAmount : entry.item.displayAmount);
            }, 0);

            const bodyHtml = isOpen ? `
                <div class="border-t border-gray-200 p-2.5 sm:p-3 space-y-2 bg-gray-50/70">
                    ${g.items.map(entry => {
                        if (entry.isFollowup) {
                            const f = entry.followup;
                            const t = f.tx;
                            const shortOrig = f.originalDate ? f.originalDate.slice(2).replace(/-/g, '.') : '';
                            return `
                                <div class="at-applied-card bg-white p-3 rounded-xl border border-pink-200 flex flex-wrap justify-between items-center gap-2.5 text-xs opacity-90 hover:opacity-100 transition">
                                    <div class="space-y-1 min-w-[200px] flex-1">
                                        <div class="flex items-center gap-1.5 flex-wrap">
                                            <span class="px-2 py-0.5 rounded-lg bg-green-100 text-green-800 font-bold text-[10px]">반영 완료</span>
                                            <span class="font-bold text-gray-800 text-sm">${escHtml(t.memo)}</span>
                                            <span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold">${f.instIndex}/${f.instMonths}회차</span>
                                            <span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-bold">할부 자동반영</span>
                                        </div>
                                        <div class="text-[11px] text-gray-500">
                                            ${f.displayDate} · ${escHtml(t.type)} (${formatCatPathHtml(t.catMain, t.catSub, 'font-bold text-gray-700', 'font-normal text-gray-500', 'text-gray-400 font-normal mx-1')}) · ${getAtAssetLabelHtml(t.method)} · 원결제 ${shortOrig}
                                        </div>
                                    </div>
                                    <div class="flex items-center gap-2.5 ml-auto text-right">
                                        <div>
                                            <div class="font-bold text-sm text-gray-800 whitespace-nowrap">${f.displayAmount.toLocaleString()}원</div>
                                            <div class="text-[10px] text-gray-400 whitespace-nowrap">총 ${f.totalAmount.toLocaleString()}원</div>
                                        </div>
                                    </div>
                                </div>`;
                        }

                        const { at, sched, applied, preTx, exp, displayAmount, totalAmount, instMonths } = entry.item;
                        const b = getTypeBehavior(at.type);
                        const isTr = (b === 'transfer' || b === 'voucher');
                        const methodHtml = isTr ? `${getAtAssetLabelHtml(at.method)} → ${getAtAssetLabelHtml(at.targetAsset)}` : getAtAssetLabelHtml(at.method);
                        const badges = buildAtItemBadgesHtml(at, sched, applied, exp, ym, preTx);
                        const linkedPreTx = preTx || findLinkedPreTransferTx(applied);
                        const preDoneHtml = linkedPreTx
                            ? `<div class="text-[10px] text-blue-700 font-bold">사전이체 완료: ${linkedPreTx.date} · ${Number(linkedPreTx.amount).toLocaleString()}원 (${getAtAssetLabelHtml(linkedPreTx.method)} → ${getAtAssetLabelHtml(linkedPreTx.targetAsset)})</div>`
                            : '';

                        return `
                            <div class="at-applied-card bg-white p-3 rounded-xl border border-gray-200 flex flex-wrap justify-between items-center gap-2.5 text-xs opacity-90 hover:opacity-100 transition">
                                <div class="space-y-1 min-w-[200px] flex-1">
                                    <div class="flex items-center gap-1.5 flex-wrap">
                                        <span class="px-2 py-0.5 rounded-lg bg-green-100 text-green-800 font-bold text-[10px]">반영 완료</span>
                                        <span class="font-bold text-gray-800 text-sm">${escHtml(at.name)}</span>
                                        ${badges}
                                    </div>
                                    <div class="text-[11px] text-gray-500">
                                        ${applied.date} · ${escHtml(at.type)} (${formatCatPathHtml(at.catMain, at.catSub, 'font-bold text-gray-700', 'font-normal text-gray-500', 'text-gray-400 font-normal mx-1')}) · ${methodHtml}
                                    </div>
                                    ${preDoneHtml}
                                </div>
                                <div class="flex items-center gap-2.5 ml-auto">
                                    <div class="text-right">
                                        <div class="font-bold text-sm text-gray-800 whitespace-nowrap">${displayAmount.toLocaleString()}원</div>
                                        ${instMonths > 1 ? `<div class="text-[10px] text-gray-400 whitespace-nowrap">총 ${totalAmount.toLocaleString()}원</div>` : ''}
                                    </div>
                                    <button onclick="cancelAutoTransferApply('${applied.id}')" class="px-2.5 py-1.5 bg-white border border-red-200 hover:bg-red-50 text-red-600 rounded-xl text-[11px] font-bold whitespace-nowrap">반영 취소</button>
                                </div>
                            </div>`;
                    }).join('')}
                </div>` : '';

            return `
                <div class="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
                    <div onclick="toggleAtAppliedUserGroup('${escOwner}')" class="at-applied-header px-3.5 py-3 flex justify-between items-center gap-2 cursor-pointer hover:bg-gray-50 select-none transition">
                        <div class="flex items-center gap-2 min-w-0">
                            ${getOwnerBadgeHtml(g.owner)}
                            <span class="font-bold text-sm text-gray-800 truncate">${escHtml(g.owner)}</span>
                            <span class="text-[11px] px-2 py-0.5 rounded-full bg-green-50 text-green-800 font-bold shrink-0 whitespace-nowrap">${g.items.length}건</span>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <span class="text-xs font-bold text-gray-700 whitespace-nowrap">합계 ${groupSum.toLocaleString()}원</span>
                            <span class="text-[11px] text-gray-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                        </div>
                    </div>
                    ${bodyHtml}
                </div>`;
        }).join('');

        const appliedTopBorder = pendingHtml ? 'pt-3 border-t border-orange-200' : '';
        appliedHtml = `
            <div class="${appliedTopBorder} space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="px-2 py-0.5 rounded-lg bg-green-100 text-green-800 font-bold text-[11px] shrink-0">반영완료</span>
                        <span class="text-xs font-bold text-gray-700 whitespace-nowrap">${appliedEntries.length}건</span>
                        <span class="text-[11px] text-gray-500 truncate">합계 ${appliedSum.toLocaleString()}원</span>
                    </div>
                    ${!execKeyword ? `<button type="button" onclick="toggleAllAtAppliedUserGroups()" class="px-2.5 py-1 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0">${allAppliedOpen ? '모두 접기 ▲' : '모두 펼치기 ▼'}</button>` : ''}
                </div>
                ${appliedGroupCardsHtml}
            </div>`;
    }

    container.innerHTML = `<div class="space-y-4">${pendingHtml}${appliedHtml}</div>`;

    indeterminateUserChkIds.forEach(chkId => {
        const el = document.getElementById(chkId);
        if (el) el.indeterminate = true;
    });
}

function toggleSelectAllAt(checked) {
    const pendingItems = getDueItemsForAtMonth(atYear, atMonth).filter(x => !x.applied);
    if (checked) {
        pendingItems.forEach(x => atSelectedPendingIds.add(x.at.id));
    } else {
        atSelectedPendingIds.clear();
    }
    renderAtMonthlyExecutionListFromState();
}

function createPreTransferTxRecord(at, preInfo, preTransferDate, amount, ym, linkedMainTxId = '', idSuffix = '') {
    const transferTypeName = getTypeNameByBehavior('transfer');
    const trCatTree = db.categories[transferTypeName] || {};
    const trMain = trCatTree['계좌이동'] ? '계좌이동' : (Object.keys(trCatTree)[0] || '계좌이동');
    const trSubs = trCatTree[trMain] || [];
    const trSub = trSubs.includes('생활비 이체') ? '생활비 이체' : (trSubs.includes('내 계좌 이동') ? '내 계좌 이동' : (trSubs[0] || ''));
    const txId = 'TX_PRE_' + (idSuffix || (Date.now() + '_' + Math.floor(Math.random() * 1000)));

    db.transactions.push({
        id: txId,
        date: preTransferDate,
        user: at.user,
        type: transferTypeName,
        catMain: trMain,
        catSub: trSub,
        method: preInfo.fromId,
        targetAsset: preInfo.targetId,
        memo: `[사전이체] ${at.name}`,
        amount,
        installmentMonths: 1,
        includeInExpense: false,
        isPreTransfer: true,
        preTransferAutoId: at.id,
        preTransferYM: ym,
        preTransferForName: at.name,
        linkedAutoMainTxId: linkedMainTxId
    });
    return txId;
}

// 사전이체 미니 팝업 (이체일·이체금액 별도 입력 + 천원/만원 올림 빠른 버튼)
function openPreTransferModal(atId) {
    const at = db.autoTransfers.find(a => a.id === atId);
    if (!at) return;
    const preInfo = getPreTransferInfoForAt(at);
    if (!preInfo) return alert('사전 계좌이동 설정을 확인해 주세요.');

    const ym = formatYM(atYear, atMonth);
    if (findAppliedTxForAutoItem(atId, ym)) return alert('이미 본 내역까지 반영 완료된 항목입니다.');
    if (findPreTransferTxForAutoItem(atId, ym)) return alert('이미 이번 달 사전이체가 반영된 항목입니다.');

    const { preTransferDate, amount } = resolveExecInputValues(at, ym);
    const defaultDate = preTransferDate || formatYMD(new Date());
    const baseAmt = amount > 0 ? amount : 0;

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-blue-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-blue-900">사전 계좌이동 반영</h3>
                <p class="text-xs text-gray-600 mt-0.5"><b>${escHtml(at.name)}</b> (${atYear}년 ${atMonth}월)</p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">닫기</button>
        </div>

        <div class="bg-blue-50/70 p-3 rounded-xl border border-blue-100 text-xs space-y-1">
            <div class="text-blue-900 font-bold">${getAtAssetLabelHtml(preInfo.fromId)} → ${getAtAssetLabelHtml(preInfo.targetId)}</div>
            <div class="text-[11px] text-gray-500">
                ${baseAmt > 0 ? `출금 예정 금액: <b class="text-gray-700">${baseAmt.toLocaleString()}원</b> (더 넉넉하게 이체할 경우 아래에서 수정)` : '출금 예정 금액 미입력 · 실제 이체한 금액을 입력해 주세요.'}
            </div>
        </div>

        <div class="space-y-3 text-xs pt-1">
            <div>
                <label class="block font-bold text-gray-600 mb-1">실제 이체일</label>
                <div class="flex items-center gap-2">
                    <input type="date" id="atPreModalDate" value="${defaultDate}" class="flex-1 p-2 border border-gray-300 rounded-xl font-bold">
                    <button type="button" onclick="setPreTransferModalToday()" class="px-3 py-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-xl font-bold whitespace-nowrap">오늘</button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">사전이체 금액 (원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="atPreModalAmt" oninput="formatCommaInput(this)" value="${baseAmt > 0 ? formatNumberToInput(baseAmt) : ''}" placeholder="이체한 금액 입력" class="w-full p-2.5 pr-8 border border-blue-300 rounded-xl text-sm font-bold text-right focus:outline-none">
                    <button type="button" onclick="clearNumericInput('atPreModalAmt')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
                <div class="flex flex-wrap gap-1.5 mt-2">
                    <button type="button" onclick="roundUpPreTransferModalAmt(1000)" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[11px] font-bold">천원 올림</button>
                    <button type="button" onclick="roundUpPreTransferModalAmt(10000)" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[11px] font-bold">만원 올림</button>
                    ${baseAmt > 0 ? `<button type="button" onclick="setPreTransferModalAmt(${baseAmt})" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold">원래 금액 (${baseAmt.toLocaleString()}원)</button>` : ''}
                </div>
            </div>
        </div>

        <p class="text-[11px] text-gray-400">확인 시 계좌이동 1건만 가계부에 즉시 기록되며, 실제 출금일에 <b>[반영]</b>을 누르면 본 출금 내역과 자동 연결됩니다.</p>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button type="button" onclick="confirmPreTransferModal('${at.id}')" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">이체 반영 확정</button>
        </div>`);
}

function setPreTransferModalToday() {
    const el = document.getElementById('atPreModalDate');
    if (el) el.value = formatYMD(new Date());
}

function roundUpPreTransferModalAmt(unit) {
    const inp = document.getElementById('atPreModalAmt');
    if (!inp) return;
    const cur = parseCommaNumber(inp.value);
    if (cur <= 0) {
        inp.focus();
        return;
    }
    const rounded = Math.ceil(cur / unit) * unit;
    inp.value = formatNumberToInput(rounded);
    inp.focus();
}

function setPreTransferModalAmt(val) {
    const inp = document.getElementById('atPreModalAmt');
    if (!inp) return;
    inp.value = formatNumberToInput(val);
    inp.focus();
}

function confirmPreTransferModal(atId) {
    const at = db.autoTransfers.find(a => a.id === atId);
    if (!at) return;
    const preInfo = getPreTransferInfoForAt(at);
    if (!preInfo) return alert('사전 계좌이동 설정을 확인해 주세요.');

    const ym = formatYM(atYear, atMonth);
    if (findAppliedTxForAutoItem(atId, ym)) {
        closeCustomModal();
        return alert('이미 본 내역까지 반영 완료된 항목입니다.');
    }
    if (findPreTransferTxForAutoItem(atId, ym)) {
        closeCustomModal();
        return alert('이미 이번 달 사전이체가 반영된 항목입니다.');
    }

    const preDate = document.getElementById('atPreModalDate')?.value || '';
    const preAmt = parseCommaNumber(document.getElementById('atPreModalAmt')?.value);
    if (!preDate) return alert('실제 이체일을 확인해 주세요.');
    if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');

    createPreTransferTxRecord(at, preInfo, preDate, preAmt, ym, '');
    atPendingExpandedUsers[at.user] = true;
    closeCustomModal();
    saveDb();
}

// 출금 전 선반영한 사전 계좌이동만 단독 취소
function cancelPreTransferOnly(txId) {
    const preTx = db.transactions.find(t => t.id === txId);
    if (!preTx) return;
    const msg = `'${preTx.memo}' (${preTx.date} · ${Number(preTx.amount).toLocaleString()}원) 사전이체 기록을 취소하고 가계부에서 삭제하시겠습니까?`;
    if (!confirm(msg)) return;
    db.transactions = db.transactions.filter(t => t.id !== txId);
    db.transactions.forEach(t => {
        if (t.linkedPreTransferTxId === txId) t.linkedPreTransferTxId = '';
    });
    saveDb();
}

function pushAutoTransferToTransactions(at, date, amount, ym, overrideInstMonths, preTransferDate) {
    const b = getTypeBehavior(at.type);
    const isTr = (b === 'transfer' || b === 'voucher');
    const asset = findAsset(at.method);
    const isCredit = (b === 'expense' && asset && asset.type === '신용카드');
    const instVal = isCredit
        ? (Number(overrideInstMonths) || Number(at.installmentMonths) || 1)
        : 1;

    const suffix = Date.now() + '_' + Math.floor(Math.random() * 1000);
    const mainTxId = 'TX_AT_' + suffix;
    let linkedPreTxId = '';

    const existingPreTx = findPreTransferTxForAutoItem(at.id, ym);
    if (existingPreTx) {
        // 이미 사전이체를 먼저 반영해 둔 경우 중복 생성하지 않고 본 내역과 연결
        linkedPreTxId = existingPreTx.id;
        existingPreTx.linkedAutoMainTxId = mainTxId;
    } else {
        const preInfo = getPreTransferInfoForAt(at);
        if (preInfo) {
            linkedPreTxId = createPreTransferTxRecord(at, preInfo, preTransferDate || date, amount, ym, mainTxId, suffix);
        }
    }

    db.transactions.push({
        id: mainTxId,
        date,
        user: at.user,
        type: at.type,
        catMain: at.catMain,
        catSub: at.catSub || '',
        method: resolveToAssetId(at.method),
        targetAsset: isTr ? resolveToAssetId(at.targetAsset) : '',
        memo: at.name,
        amount,
        installmentMonths: instVal,
        includeInExpense: isTr ? !!at.includeInExpense : false,
        fromAutoTransfer: true,
        autoTransferId: at.id,
        autoTransferYM: ym,
        linkedPreTransferTxId: linkedPreTxId
    });
}

function resolveExecInputValues(at, ym) {
    const sched = getScheduledDateForAutoItem(at, atYear, atMonth);
    const exp = getExpectedAmountForAutoItem(at, atYear, atMonth);
    const preTx = findPreTransferTxForAutoItem(at.id, ym);
    const draft = getAtDraftValues(at, sched, exp, ym, preTx);

    const dateEl = document.getElementById('atExecDate_' + at.id);
    const amtEl = document.getElementById('atExecAmt_' + at.id);
    const instEl = document.getElementById('atExecInst_' + at.id);

    const date = dateEl ? dateEl.value : draft.date;
    const preTransferDate = draft.preTransferDate;
    const amount = amtEl ? parseCommaNumber(amtEl.value) : parseCommaNumber(draft.amountStr);
    const instMonths = instEl ? Number(instEl.value) : draft.instMonths;

    return { date, preTransferDate, amount, instMonths };
}

function applySingleAutoTransfer(atId) {
    const at = db.autoTransfers.find(a => a.id === atId);
    if (!at) return;
    const ym = formatYM(atYear, atMonth);
    if (findAppliedTxForAutoItem(atId, ym)) return alert('이미 이번 달에 반영된 항목입니다.');

    const { date, preTransferDate, amount, instMonths } = resolveExecInputValues(at, ym);

    if (!date) return alert('반영할 날짜를 확인해 주세요.');
    if (amount <= 0) return alert('금액을 1원 이상 입력해 주세요.');

    pushAutoTransferToTransactions(at, date, amount, ym, instMonths, preTransferDate);
    atSelectedPendingIds.delete(atId);
    delete atExecDrafts[getAtDraftKey(ym, atId)];
    saveDb();
}

function applySelectedAutoTransfers() {
    if (atSelectedPendingIds.size === 0) return alert('일괄 반영할 항목을 먼저 체크해 주세요.');

    const ym = formatYM(atYear, atMonth);
    let appliedCount = 0;
    const skippedNames = [];

    Array.from(atSelectedPendingIds).forEach(atId => {
        const at = db.autoTransfers.find(a => a.id === atId);
        if (!at || !isAutoItemDueInMonth(at, atYear, atMonth) || !matchesGlobalUser(at.user)) {
            atSelectedPendingIds.delete(atId);
            return;
        }
        if (findAppliedTxForAutoItem(atId, ym)) {
            atSelectedPendingIds.delete(atId);
            return;
        }

        const { date, preTransferDate, amount, instMonths } = resolveExecInputValues(at, ym);
        if (!date || amount <= 0) {
            skippedNames.push(at.name);
            return;
        }

        pushAutoTransferToTransactions(at, date, amount, ym, instMonths, preTransferDate);
        atSelectedPendingIds.delete(atId);
        delete atExecDrafts[getAtDraftKey(ym, atId)];
        appliedCount++;
    });

    if (appliedCount > 0) saveDb();
    if (skippedNames.length > 0) {
        if (appliedCount > 0) {
            alert(`${appliedCount}건 반영 완료.\n금액이 비어 있는 항목(${skippedNames.join(', ')})은 건너뛰었습니다.`);
        } else {
            alert(`금액이 비어 있는 항목(${skippedNames.join(', ')})은 해당 사용자를 펼쳐 금액을 입력한 뒤 반영해 주세요.`);
        }
    }
}

function cancelAutoTransferApply(txId) {
    const tx = db.transactions.find(t => t.id === txId);
    if (!tx) return;
    const preTx = findLinkedPreTransferTx(tx);
    const months = Number(tx.installmentMonths) || 1;
    let msg = months > 1
        ? `'${tx.memo}' (${months}개월 할부 · 총 ${Number(tx.amount).toLocaleString()}원) 반영을 취소하고 가계부 내역에서 모든 할부 회차를 삭제하시겠습니까?`
        : `'${tx.memo}' (${Number(tx.amount).toLocaleString()}원) 반영을 취소하고 가계부 내역에서 삭제하시겠습니까?`;
    if (preTx) {
        msg += `\n\n(연동된 사전 계좌이동 '${preTx.memo}' 내역도 함께 삭제됩니다.)`;
    }
    if (!confirm(msg)) return;
    db.transactions = db.transactions.filter(t =>
        t.id !== txId &&
        (!preTx || t.id !== preTx.id) &&
        t.linkedAutoMainTxId !== txId
    );
    db.cardEvents = db.cardEvents.filter(e => e.txId !== txId);
    saveDb();
}

// =========================================================
// 정기 항목 등록 · 수정 · 검색 관리 + 항목 클릭 아코디언 상세 보기
// =========================================================
function openAtFormFromHeader() {
    const secBody = document.getElementById('atMasterSectionBody');
    if (secBody && secBody.classList.contains('hidden')) {
        openCollapsibleSection('atMasterSectionBody', 'atMasterCollapseBtn', '접기 ▲');
        toggleAtForm(true);
    } else {
        toggleAtForm();
    }
}

function toggleAtForm(forceState) {
    atFormOpen = (typeof forceState === 'boolean') ? forceState : !atFormOpen;
    const wrap = document.getElementById('atFormCollapse');
    const btn = document.getElementById('atToggleFormBtn');
    if (wrap) wrap.classList.toggle('hidden', !atFormOpen);
    if (btn) btn.textContent = atFormOpen ? '등록 폼 접기 ▲' : '+ 새 정기 항목';
    if (atFormOpen) syncAtFormOptions();
}

function initAtFormMonthButtons() {
    const wrap = document.getElementById('atSpecificMonthsGrid');
    if (!wrap || wrap.children.length > 0) return;
    let html = '';
    for (let m = 1; m <= 12; m++) {
        html += `<button type="button" onclick="toggleAtSpecificMonth(${m})" id="atMonthBtn_${m}" class="py-1.5 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-600 transition">${m}월</button>`;
    }
    wrap.innerHTML = html;

    const fillDaySelect = (selId, defaultVal) => {
        const sel = document.getElementById(selId);
        if (sel && sel.children.length === 0) {
            for (let d = 1; d <= 31; d++) {
                const opt = document.createElement('option');
                opt.value = d;
                opt.textContent = d === 31 ? '31일 (말일)' : `${d}일`;
                sel.appendChild(opt);
            }
            sel.value = defaultVal;
        }
    };
    fillDaySelect('atDayOfMonth', 25);
    fillDaySelect('atPreTransferDay', 20);

    const instSel = document.getElementById('atInstallmentMonths');
    if (instSel && instSel.children.length === 0) {
        for (let m = 2; m <= 36; m++) {
            const opt = document.createElement('option');
            opt.value = m; opt.textContent = `${m}개월`;
            if (m === 3) opt.selected = true;
            instSel.appendChild(opt);
        }
    }
}

function toggleAtInstallmentMonths(checked) {
    const box = document.getElementById('atInstallmentMonthsBox');
    if (box) box.classList.toggle('hidden', !checked);
}

function toggleAtPreTransferFields(checked) {
    const box = document.getElementById('atPreTransferBox');
    if (box) box.classList.toggle('hidden', !checked);
    updateAtPreTransferPreview();
}

function updateAtPreTransferOptions(keepSelection = true) {
    const wrap = document.getElementById('atPreTransferWrap');
    const chk = document.getElementById('atUsePreTransfer');
    const fromSel = document.getElementById('atPreTransferFrom');
    if (!wrap || !fromSel) return;

    const type = document.getElementById('atType')?.value || '';
    const behavior = getTypeBehavior(type);
    const isTr = (behavior === 'transfer' || behavior === 'voucher');
    const selectedUser = document.getElementById('atUser')?.value || '';
    const curMethodId = isTr
        ? (document.getElementById('atFromAccount')?.value || '')
        : (document.getElementById('atMethod')?.value || '');

    const targetId = resolvePreTransferTargetId(type, curMethodId);
    if (!targetId) {
        wrap.classList.add('hidden');
        if (chk) chk.checked = false;
        toggleAtPreTransferFields(false);
        return;
    }

    wrap.classList.remove('hidden');
    const prevFrom = fromSel.value;
    const editId = document.getElementById('editAtId')?.value || '';
    const editingAt = editId ? (db.autoTransfers || []).find(a => a.id === editId) : null;
    const allowPreIds = editingAt && editingAt.preTransferFrom ? [resolveToAssetId(editingAt.preTransferFrom)] : [];
    const banksNoV = db.assets.filter(a => a.group === 'bank' && a.type !== '실물자산' && a.type !== '선불·상품권' && a.type !== '현금');
    const minus = db.assets.filter(a => a.group === 'debt' && a.type === '마이너스통장');
    const rawCandidates = (typeof filterAssetsForSelect === 'function')
        ? filterAssetsForSelect([...banksNoV, ...minus], allowPreIds)
        : [...banksNoV, ...minus];
    const candidates = sortAssetsForUser(rawCandidates, selectedUser);

    fromSel.innerHTML = candidates.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') || '<option value="">원천 계좌 없음</option>';
    if (keepSelection && prevFrom && candidates.some(a => a.id === prevFrom)) {
        fromSel.value = prevFrom;
    } else {
        const diffFirst = candidates.find(a => a.id !== targetId);
        if (diffFirst) fromSel.value = diffFirst.id;
    }

    toggleAtPreTransferFields(!!(chk && chk.checked));
}

function updateAtPreTransferPreview() {
    const hintEl = document.getElementById('atPreTransferRouteHint');
    if (!hintEl) return;

    const type = document.getElementById('atType')?.value || '';
    const behavior = getTypeBehavior(type);
    const isTr = (behavior === 'transfer' || behavior === 'voucher');
    const curMethodId = isTr
        ? (document.getElementById('atFromAccount')?.value || '')
        : (document.getElementById('atMethod')?.value || '');
    const targetId = resolvePreTransferTargetId(type, curMethodId);
    const fromId = document.getElementById('atPreTransferFrom')?.value || '';

    if (!targetId || !fromId) {
        hintEl.innerHTML = '<span class="text-gray-400">원천 계좌와 출금 계좌를 선택해 주세요.</span>';
        return;
    }
    if (fromId === targetId) {
        hintEl.innerHTML = '<span class="text-rose-600 font-bold">원천 계좌와 출금 계좌가 같습니다. 돈을 보낼 다른 통장을 선택해 주세요.</span>';
        return;
    }

    const mAsset = findAsset(curMethodId);
    if (isTr) {
        const toId = document.getElementById('atToAccount')?.value || '';
        hintEl.innerHTML = `흐름: <b>${getAtAssetLabelHtml(fromId)}</b> → <b>${getAtAssetLabelHtml(targetId)}</b> → ${getAtAssetLabelHtml(toId)} <span class="text-gray-500">(사전이체 먼저 반영 또는 출금일 일괄 반영 가능)</span>`;
    } else if (mAsset && mAsset.type === '체크카드') {
        hintEl.innerHTML = `체크카드 연결계좌 자동 매칭: <b>${getAtAssetLabelHtml(fromId)}</b> → <b>${getAtAssetLabelHtml(targetId)}</b> → ${escHtml(mAsset.name)} 결제`;
    } else {
        hintEl.innerHTML = `흐름: <b>${getAtAssetLabelHtml(fromId)}</b> → <b>${getAtAssetLabelHtml(targetId)}</b> → 지출 출금 <span class="text-gray-500">(사전이체 먼저 반영 또는 출금일 일괄 반영 가능)</span>`;
    }
}

function onAtTransferAccountChange() {
    updateAtPreTransferOptions(true);
}

function toggleAtSpecificMonth(m) {
    if (atSelectedMonths.includes(m)) atSelectedMonths = atSelectedMonths.filter(x => x !== m);
    else atSelectedMonths.push(m);
    atSelectedMonths.sort((a, b) => a - b);
    renderAtSpecificMonthButtons();
}

function renderAtSpecificMonthButtons() {
    for (let m = 1; m <= 12; m++) {
        const btn = document.getElementById('atMonthBtn_' + m);
        if (!btn) continue;
        const active = atSelectedMonths.includes(m);
        btn.className = active
            ? 'py-1.5 rounded-lg text-xs font-bold border border-orange-400 bg-orange-400 text-white shadow-sm transition'
            : 'py-1.5 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-600 hover:bg-orange-50 transition';
    }
}

function onAtCycleTypeChange() {
    const isSpec = document.getElementById('atCycleType').value === 'specific';
    document.getElementById('atSpecificMonthsWrap').classList.toggle('hidden', !isSpec);
    if (isSpec) {
        const daySel = document.getElementById('atDayOfMonth');
        if (daySel) daySel.value = '1';
    }
    renderAtSpecificMonthButtons();
}

function onAtAmountTypeChange() {
    const isVar = document.getElementById('atAmountType').value === 'variable';
    document.getElementById('atFixedAmountWrap').classList.toggle('hidden', isVar);
    document.getElementById('atVariableHintBox').classList.toggle('hidden', !isVar);
}

function onAtUserChange() {
    onAtTypeChange(true);
}

function syncAtFormOptions() {
    initAtFormMonthButtons();
    const isEditing = !!document.getElementById('editAtId').value;
    const userSel = document.getElementById('atUser');
    const typeSel = document.getElementById('atType');
    if (!userSel || !typeSel) return;

    const prevUser = userSel.value, prevType = typeSel.value;
    userSel.innerHTML = db.users.map(u => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
    if (!isEditing) userSel.value = db.users.includes(db.config.defaultUser) ? db.config.defaultUser : db.users[0];
    else if (db.users.includes(prevUser)) userSel.value = prevUser;

    typeSel.innerHTML = db.txTypes.map(t => `<option value="${escHtml(t.name)}">${escHtml(t.name)}</option>`).join('');
    if (!isEditing) {
        typeSel.value = db.txTypes.some(t => t.name === db.config.defaultType) ? db.config.defaultType : (db.txTypes[0]?.name || '');
        if (!document.getElementById('atStartYM').value) {
            document.getElementById('atStartYM').value = formatYM(atYear, atMonth);
        }
    } else if (db.txTypes.some(t => t.name === prevType)) {
        typeSel.value = prevType;
    }
    onAtTypeChange(isEditing);
}

function onAtTypeChange(keepSelection = false) {
    const type = document.getElementById('atType').value;
    const selectedUser = document.getElementById('atUser').value;
    const behavior = getTypeBehavior(type);
    const prevMain = document.getElementById('atCatMain').value;
    const prevSub = document.getElementById('atCatSub').value;

    const mainSel = document.getElementById('atCatMain');
    const mains = Object.keys(db.categories[type] || {});
    mainSel.innerHTML = mains.length ? mains.map(m => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join('') : '<option value="">카테고리 없음</option>';
    if (keepSelection && mains.includes(prevMain)) mainSel.value = prevMain;
    else if (!keepSelection && mains.includes('주거·공과금')) mainSel.value = '주거·공과금';
    else if (!keepSelection && mains.includes('고정비')) mainSel.value = '고정비';
    updateAtSubCategories(keepSelection ? prevSub : '');

    const isTr = (behavior === 'transfer' || behavior === 'voucher');
    const isExp = (behavior === 'expense');
    document.getElementById('atMethodSingleWrap').classList.toggle('hidden', isTr);
    document.getElementById('atMethodTransferWrap').classList.toggle('hidden', !isTr);

    const incWrap = document.getElementById('atIncludeExpenseWrap');
    if (incWrap) incWrap.classList.toggle('hidden', !isTr);

    const banksAll = db.assets.filter(a => a.group === 'bank' && a.type !== '실물자산');
    const banksNoV = banksAll.filter(a => a.type !== '선불·상품권');
    const vouchers = banksAll.filter(a => a.type === '선불·상품권');
    const cards = db.assets.filter(a => a.group === 'card');
    const minus = db.assets.filter(a => a.group === 'debt' && a.type === '마이너스통장');
    const generalLoans = db.assets.filter(a => a.group === 'debt' && a.type === '일반대출');

    const editId = document.getElementById('editAtId')?.value || '';
    const editingAt = editId ? (db.autoTransfers || []).find(a => a.id === editId) : null;
    const allowMethodIds = editingAt && editingAt.method ? [resolveToAssetId(editingAt.method)] : [];
    const allowTargetIds = editingAt && editingAt.targetAsset ? [resolveToAssetId(editingAt.targetAsset)] : [];
    const filterSel = (arr, allow) => (typeof filterAssetsForSelect === 'function') ? filterAssetsForSelect(arr, allow) : arr;

    if (isTr) {
        const fromSel = document.getElementById('atFromAccount');
        const toSel = document.getElementById('atToAccount');
        const prevFrom = fromSel.value, prevTo = toSel.value;
        const fromList = sortAssetsForUser(filterSel([...banksNoV, ...minus], allowMethodIds), selectedUser);
        const toList = sortAssetsForUser(filterSel((behavior === 'voucher') ? vouchers : [...banksNoV, ...minus, ...generalLoans], allowTargetIds), selectedUser);
        fromSel.innerHTML = fromList.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') || '<option value="">계좌 없음</option>';
        toSel.innerHTML = toList.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') || '<option value="">자산 없음</option>';
        if (keepSelection && fromList.some(a => a.id === prevFrom)) fromSel.value = prevFrom;
        if (keepSelection && toList.some(a => a.id === prevTo)) toSel.value = prevTo;

        const instWrap = document.getElementById('atInstallmentWrap');
        const instChk = document.getElementById('atIsInstallment');
        if (instWrap) instWrap.classList.add('hidden');
        if (instChk) instChk.checked = false;
        toggleAtInstallmentMonths(false);
        updateAtPreTransferOptions(keepSelection);
    } else {
        const mSel = document.getElementById('atMethod');
        const prevM = mSel.value;
        document.getElementById('atMethodLabel').textContent = isExp ? '결제수단' : '입금 계좌';
        const list = sortAssetsForUser(filterSel(isExp ? [...cards, ...banksAll, ...minus] : [...banksAll, ...minus], allowMethodIds), selectedUser);
        mSel.innerHTML = list.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') || '<option value="">자산 없음</option>';
        if (keepSelection && list.some(a => a.id === prevM)) mSel.value = prevM;
        onAtMethodChange();
    }
}

function updateAtSubCategories(preselect = '') {
    const type = document.getElementById('atType').value;
    const main = document.getElementById('atCatMain').value;
    const subSel = document.getElementById('atCatSub');
    const subs = (db.categories[type] && db.categories[type][main]) || [];
    subSel.innerHTML = '<option value="">(선택 안 함)</option>' + subs.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    if (preselect && subs.includes(preselect)) subSel.value = preselect;
}

function onAtMethodChange() {
    const isExp = getTypeBehavior(document.getElementById('atType').value) === 'expense';
    const asset = findAsset(document.getElementById('atMethod').value);
    const isCredit = isExp && asset && asset.type === '신용카드';
    const wrap = document.getElementById('atInstallmentWrap');
    const chk = document.getElementById('atIsInstallment');
    if (wrap) wrap.classList.toggle('hidden', !isCredit);
    if (!isCredit) {
        if (chk) chk.checked = false;
        toggleAtInstallmentMonths(false);
    }
    updateAtPreTransferOptions(true);
}

function handleAtSubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('editAtId').value;
    const name = document.getElementById('atName').value.trim();
    const user = document.getElementById('atUser').value;
    const type = document.getElementById('atType').value;
    const behavior = getTypeBehavior(type);
    const catMain = document.getElementById('atCatMain').value;
    const catSub = document.getElementById('atCatSub').value;
    const cycleType = document.getElementById('atCycleType').value;
    const dayOfMonth = Number(document.getElementById('atDayOfMonth').value) || 1;
    const shiftBusinessDay = document.getElementById('atShiftBusinessDay').checked;
    const amountType = document.getElementById('atAmountType').value;
    const amount = amountType === 'fixed' ? parseCommaNumber(document.getElementById('atAmount').value) : 0;
    const note = (document.getElementById('atNote')?.value || '').trim();
    const startYM = document.getElementById('atStartYM').value || formatYM(atYear, atMonth);
    const endYM = document.getElementById('atEndYM').value || '';

    if (!name) return alert('항목 이름을 입력해 주세요.');
    if (cycleType === 'specific' && atSelectedMonths.length === 0) return alert('납부할 특정 월을 1개 이상 선택해 주세요.');
    if (amountType === 'fixed' && amount <= 0) return alert('고정 금액은 1원 이상 입력해 주세요.');
    if (endYM && endYM < startYM) return alert('종료월은 시작월보다 같거나 이후여야 합니다.');

    const isTr = (behavior === 'transfer' || behavior === 'voucher');
    const includeInExpense = isTr ? !!document.getElementById('atIncludeInExpense')?.checked : false;
    let method = '', targetAsset = '', installmentMonths = 1;
    if (isTr) {
        method = document.getElementById('atFromAccount').value;
        targetAsset = document.getElementById('atToAccount').value;
        if (!method || !targetAsset || method === targetAsset) return alert('출금 계좌와 입금 자산을 서로 다르게 선택해 주세요.');
    } else {
        method = document.getElementById('atMethod').value;
        if (!method) return alert('결제수단 또는 계좌를 선택해 주세요.');
        const asset = findAsset(method);
        const isInstChecked = !!document.getElementById('atIsInstallment')?.checked;
        if (behavior === 'expense' && asset && asset.type === '신용카드' && isInstChecked) {
            installmentMonths = Number(document.getElementById('atInstallmentMonths').value) || 2;
        }
    }

    const preTargetId = resolvePreTransferTargetId(type, method);
    const usePreTransfer = !!(preTargetId && document.getElementById('atUsePreTransfer')?.checked);
    let preTransferFrom = '', preTransferDay = 20;
    if (usePreTransfer) {
        preTransferFrom = document.getElementById('atPreTransferFrom')?.value || '';
        preTransferDay = Number(document.getElementById('atPreTransferDay')?.value) || 20;
        if (!preTransferFrom) return alert('사전 계좌이동 원천 계좌를 선택해 주세요.');
        if (preTransferFrom === preTargetId) return alert('사전 계좌이동 원천 계좌와 출금 계좌는 서로 다르게 선택해 주세요.');
    }

    const payload = {
        id: editId || ('AT_' + Date.now()),
        name, user, type, catMain, catSub, method, targetAsset, installmentMonths,
        includeInExpense,
        usePreTransfer, preTransferFrom, preTransferDay,
        note,
        cycleType, months: cycleType === 'specific' ? [...atSelectedMonths] : [],
        dayOfMonth, shiftBusinessDay, amountType, amount, startYM, endYM,
        active: true
    };

    if (editId) {
        const idx = db.autoTransfers.findIndex(a => a.id === editId);
        if (idx > -1) {
            payload.active = db.autoTransfers[idx].active !== false;
            db.autoTransfers[idx] = payload;
        }
        db.transactions.forEach(t => {
            if (t.autoTransferId === editId) {
                t.includeInExpense = includeInExpense;
            }
        });
        clearAtDraftsForItem(editId);
    } else {
        db.autoTransfers.push(payload);
    }

    atMasterExpandedUsers[user] = true;
    resetAtForm();
    toggleAtForm(false);
    saveDb();
}

function startEditAt(id) {
    const at = db.autoTransfers.find(a => a.id === id);
    if (!at) return;
    openCollapsibleSection('atMasterSectionBody', 'atMasterCollapseBtn', '접기 ▲');
    toggleAtForm(true);

    document.getElementById('editAtId').value = at.id;
    document.getElementById('atFormTitle').textContent = `[${at.name}] 정기 항목 수정 중`;
    document.getElementById('atSubmitBtn').textContent = '수정 내용 저장';
    document.getElementById('atCancelEditBtn').classList.remove('hidden');

    document.getElementById('atName').value = at.name;
    document.getElementById('atUser').value = at.user;
    document.getElementById('atType').value = at.type;
    onAtTypeChange(false);
    document.getElementById('atCatMain').value = at.catMain;
    updateAtSubCategories(at.catSub);

    const b = getTypeBehavior(at.type);
    const incChk = document.getElementById('atIncludeInExpense');
    if (b === 'transfer' || b === 'voucher') {
        document.getElementById('atFromAccount').value = resolveToAssetId(at.method);
        document.getElementById('atToAccount').value = resolveToAssetId(at.targetAsset);
        if (incChk) incChk.checked = !!at.includeInExpense;
        updateAtPreTransferOptions(false);
    } else {
        if (incChk) incChk.checked = false;
        document.getElementById('atMethod').value = resolveToAssetId(at.method);
        onAtMethodChange();
        const months = Number(at.installmentMonths) || 1;
        const isInst = months > 1;
        const instChk = document.getElementById('atIsInstallment');
        if (instChk) instChk.checked = isInst;
        toggleAtInstallmentMonths(isInst);
        if (isInst) document.getElementById('atInstallmentMonths').value = months;
    }

    const preChk = document.getElementById('atUsePreTransfer');
    const preFromSel = document.getElementById('atPreTransferFrom');
    const preDaySel = document.getElementById('atPreTransferDay');
    const hasPre = !!at.usePreTransfer && !!resolvePreTransferTargetId(at.type, at.method);
    if (preChk) preChk.checked = hasPre;
    if (preFromSel && at.preTransferFrom) preFromSel.value = resolveToAssetId(at.preTransferFrom);
    if (preDaySel) preDaySel.value = String(at.preTransferDay || 20);
    toggleAtPreTransferFields(hasPre);

    document.getElementById('atCycleType').value = at.cycleType || 'monthly';
    atSelectedMonths = Array.isArray(at.months) ? [...at.months] : (Array.isArray(at.specificMonths) ? [...at.specificMonths] : []);
    onAtCycleTypeChange();
    document.getElementById('atDayOfMonth').value = at.dayOfMonth || 25;
    document.getElementById('atShiftBusinessDay').checked = !!at.shiftBusinessDay;
    document.getElementById('atAmountType').value = at.amountType || 'fixed';
    onAtAmountTypeChange();
    document.getElementById('atAmount').value = formatNumberToInput(at.amount);
    if (document.getElementById('atNote')) document.getElementById('atNote').value = at.note || '';
    document.getElementById('atStartYM').value = at.startYM || formatYM(atYear, atMonth);
    document.getElementById('atEndYM').value = at.endYM || '';

    const formWrap = document.getElementById('atFormCollapse');
    if (formWrap) formWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function resetAtForm() {
    document.getElementById('editAtId').value = '';
    document.getElementById('atFormTitle').textContent = '새 정기 항목 등록';
    document.getElementById('atSubmitBtn').textContent = '정기 항목 저장';
    document.getElementById('atCancelEditBtn').classList.add('hidden');
    document.getElementById('atName').value = '';
    document.getElementById('atCycleType').value = 'monthly';
    atSelectedMonths = [];
    onAtCycleTypeChange();
    document.getElementById('atDayOfMonth').value = '25';
    document.getElementById('atShiftBusinessDay').checked = true;
    document.getElementById('atAmountType').value = 'fixed';
    onAtAmountTypeChange();
    document.getElementById('atAmount').value = '';
    if (document.getElementById('atNote')) document.getElementById('atNote').value = '';
    document.getElementById('atStartYM').value = formatYM(atYear, atMonth);
    document.getElementById('atEndYM').value = '';

    const incChk = document.getElementById('atIncludeInExpense');
    if (incChk) incChk.checked = false;
    const instChk = document.getElementById('atIsInstallment');
    if (instChk) instChk.checked = false;
    toggleAtInstallmentMonths(false);
    const instSel = document.getElementById('atInstallmentMonths');
    if (instSel) instSel.value = '3';

    const preChk = document.getElementById('atUsePreTransfer');
    if (preChk) preChk.checked = false;
    const preDaySel = document.getElementById('atPreTransferDay');
    if (preDaySel) preDaySel.value = '20';
    toggleAtPreTransferFields(false);

    syncAtFormOptions();
}

function toggleAtActive(id) {
    const at = db.autoTransfers.find(a => a.id === id);
    if (!at) return;
    at.active = (at.active === false);
    saveDb();
}

function deleteAt(id) {
    const at = db.autoTransfers.find(a => a.id === id);
    if (!at) return;
    if (confirm(`'${at.name}' 정기 항목을 삭제하시겠습니까?\n(이미 가계부에 반영된 과거 내역은 삭제되지 않고 유지됩니다.)`)) {
        db.autoTransfers = db.autoTransfers.filter(a => a.id !== id);
        atSelectedPendingIds.delete(id);
        atMasterExpandedDetailIds.delete(id);
        clearAtDraftsForItem(id);
        saveDb();
    }
}

function getFilteredAtMasterList() {
    const nowYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    const keyword = (document.getElementById('atMasterSearchInput')?.value || '').trim().toLowerCase();
    const allUserItems = (db.autoTransfers || []).filter(at => matchesGlobalUser(at.user));
    let list = allUserItems.filter(at => {
        const isEnded = !!(at.endYM && at.endYM < nowYM);
        const isPaused = (at.active === false);
        if (atMasterFilter === 'active') return !isPaused && !isEnded;
        if (atMasterFilter === 'paused') return isPaused;
        if (atMasterFilter === 'ended') return isEnded;
        return true;
    });
    if (keyword) {
        list = list.filter(at => matchesAtExecKeyword(at, keyword));
    }
    list.sort(compareAutoTransferItems);
    return { allUserItems, list, nowYM, keyword };
}

function groupAutoItemsByOwner(sortedList) {
    return groupEntriesByOwner(sortedList, item => item.user);
}

function toggleAtMasterUserGroup(owner) {
    atMasterExpandedUsers[owner] = !atMasterExpandedUsers[owner];
    renderAtMasterList();
}

function toggleAllAtMasterUserGroups() {
    const { list } = getFilteredAtMasterList();
    const groups = groupAutoItemsByOwner(list);
    if (groups.length === 0) return;
    const allOpen = groups.every(g => !!atMasterExpandedUsers[g.owner]);
    groups.forEach(g => { atMasterExpandedUsers[g.owner] = !allOpen; });
    renderAtMasterList();
}

// 개별 정기 항목 상세 아코디언 토글 (기본: 한 번에 1개 항목만 펼침)
function toggleAtMasterItemDetail(atId) {
    if (atMasterExpandedDetailIds.has(atId)) {
        atMasterExpandedDetailIds.delete(atId);
    } else {
        atMasterExpandedDetailIds.clear();
        atMasterExpandedDetailIds.add(atId);
    }
    renderAtMasterList();
}

// 특정 사용자 그룹 내 모든 정기 항목 상세 일괄 펼치기/접기
function toggleAllAtMasterDetailsInOwner(owner) {
    const { list } = getFilteredAtMasterList();
    const ownerItems = list.filter(at => (at.user || '미지정') === owner);
    if (ownerItems.length === 0) return;
    const allOpen = ownerItems.every(at => atMasterExpandedDetailIds.has(at.id));
    ownerItems.forEach(at => {
        if (allOpen) atMasterExpandedDetailIds.delete(at.id);
        else atMasterExpandedDetailIds.add(at.id);
    });
    renderAtMasterList();
}

// 읽기 전용 아코디언 상세 보기 HTML 생성 (미입력 · 미체크 항목 자동 숨김)
function buildAtMasterDetailHtml(at, nowYM) {
    const isEnded = !!(at.endYM && at.endYM < nowYM);
    const isPaused = (at.active === false);
    const b = getTypeBehavior(at.type);
    const isTr = (b === 'transfer' || b === 'voucher');
    const isExp = (b === 'expense');
    const mAsset = findAsset(at.method);
    const isCredit = isExp && mAsset && mAsset.type === '신용카드';
    const instMonths = isCredit ? (Number(at.installmentMonths) || 1) : 1;
    const preInfo = getPreTransferInfoForAt(at);
    const closedNames = (!isPaused && !isEnded) ? getAtClosedAssetNames(at) : [];

    const behaviorMeta = (typeof BEHAVIOR_LABELS !== 'undefined' && BEHAVIOR_LABELS[b]) ? BEHAVIOR_LABELS[b] : null;
    const statusText = isEnded ? '종료됨' : (isPaused ? '일시중지' : '사용 중');
    const statusCls = isEnded
        ? 'bg-gray-200 text-gray-600'
        : (isPaused ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800');

    const dayLabel = Number(at.dayOfMonth) === 31 ? '말일 (31일)' : `${Number(at.dayOfMonth) || 1}일`;
    const monthsArr = Array.isArray(at.months) ? at.months : (Array.isArray(at.specificMonths) ? at.specificMonths : []);
    const cycleDetailText = at.cycleType === 'specific'
        ? `특정 월 (${monthsArr.length ? monthsArr.map(m => `${m}월`).join(', ') : '미선택'})`
        : '매월 반복';
    const periodText = `${at.startYM || '미지정'} ~ ${at.endYM || '무기한'}`;

    const amountDetailHtml = at.amountType === 'variable'
        ? `<span class="font-bold text-purple-700">변동 금액형</span> <span class="text-gray-500">(전년 동월 참조 · 미존재 시 전월 참고)</span>`
        : `<span class="font-bold text-gray-800">${Number(at.amount || 0).toLocaleString()}원</span> <span class="text-gray-500">(고정 금액형)</span>`;

    // 결제 · 출금 설정 항목 구성
    const paymentRows = [];
    if (isTr) {
        paymentRows.push(`
            <div class="flex justify-between items-start gap-2">
                <span class="text-gray-500 shrink-0">출금 계좌</span>
                <span class="font-bold text-gray-800 text-right">${getAtAssetLabelHtml(at.method)}</span>
            </div>
            <div class="flex justify-between items-start gap-2">
                <span class="text-gray-500 shrink-0">입금 자산</span>
                <span class="font-bold text-gray-800 text-right">${getAtAssetLabelHtml(at.targetAsset)}</span>
            </div>`);
    } else {
        paymentRows.push(`
            <div class="flex justify-between items-start gap-2">
                <span class="text-gray-500 shrink-0">${isExp ? '결제수단' : '입금 계좌'}</span>
                <span class="font-bold text-gray-800 text-right">${getAtAssetLabelHtml(at.method)}</span>
            </div>`);
    }

    if (instMonths > 1) {
        const monthlyHint = (at.amountType !== 'variable' && Number(at.amount) > 0)
            ? ` <span class="text-gray-500 font-normal">(월 약 ${getAtInstallmentSliceAmount(at.amount, instMonths, 2).toLocaleString()}원)</span>`
            : '';
        paymentRows.push(`
            <div class="flex justify-between items-start gap-2">
                <span class="text-gray-500 shrink-0">할부 설정</span>
                <span class="font-bold text-pink-700 text-right">기본 ${instMonths}개월 할부${monthlyHint}</span>
            </div>`);
    }

    if (preInfo) {
        const preDayLabel = preInfo.day === 31 ? '말일' : `${preInfo.day}일`;
        const showPreTargetRow = preInfo.targetId !== resolveToAssetId(at.method);
        paymentRows.push(`
            <div class="flex justify-between items-start gap-2 pt-1.5 border-t border-gray-100">
                <span class="text-blue-700 font-bold shrink-0">사전이체 출금</span>
                <span class="font-bold text-blue-800 text-right">${getAtAssetLabelHtml(preInfo.fromId)}</span>
            </div>`);
        if (showPreTargetRow) {
            paymentRows.push(`
                <div class="flex justify-between items-start gap-2">
                    <span class="text-blue-700 font-bold shrink-0">사전이체 입금</span>
                    <span class="font-bold text-blue-800 text-right">${getAtAssetLabelHtml(preInfo.targetId)}</span>
                </div>`);
        }
        paymentRows.push(`
            <div class="flex justify-between items-center gap-2">
                <span class="text-gray-500 shrink-0">사전이체일</span>
                <span class="font-bold text-gray-800 text-right">매월 ${preDayLabel} <span class="text-[10px] text-gray-400 font-normal">(지정일 고정)</span></span>
            </div>`);
    }

    // 켜져 있는 체크 옵션만 뱃지로 수집 (미체크 옵션 숨김)
    const activeOptionBadges = [];
    if (at.shiftBusinessDay) {
        activeOptionBadges.push(`<span class="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">주말·공휴일 다음 영업일 이동</span>`);
    }
    if (isTr && at.includeInExpense) {
        activeOptionBadges.push(`<span class="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-700 border border-purple-200 font-bold text-[10px]">지출 분석(고정비)에 포함</span>`);
    }
    if (preInfo) {
        activeOptionBadges.push(`<span class="px-2 py-0.5 rounded-lg bg-blue-100 text-blue-800 border border-blue-200 font-bold text-[10px]">사전 계좌이동 자동 연동</span>`);
    }
    if (instMonths > 1) {
        activeOptionBadges.push(`<span class="px-2 py-0.5 rounded-lg bg-pink-100 text-pink-800 border border-pink-200 font-bold text-[10px]">신용카드 기본 ${instMonths}개월 할부</span>`);
    }

    const optionSectionHtml = activeOptionBadges.length > 0 ? `
        <div class="bg-white p-2.5 rounded-xl border border-gray-200 flex flex-wrap items-center gap-1.5">
            <span class="text-[10px] font-bold text-gray-500 mr-1 shrink-0">적용된 옵션</span>
            ${activeOptionBadges.join('')}
        </div>` : '';

    const closedWarningHtml = closedNames.length > 0 ? `
        <div class="bg-rose-50/70 p-2.5 rounded-xl border border-rose-200 text-[11px] text-rose-700">
            <span class="font-bold">해지된 자산 연결 확인:</span> ${escHtml(closedNames.join(', '))} — [수정]에서 사용 중인 계좌·카드로 변경해 주세요.
        </div>` : '';

    const memoSectionHtml = at.note ? `
        <div class="bg-white p-2.5 rounded-xl border border-amber-200 text-[11px] text-gray-700 flex items-start gap-2">
            <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px] shrink-0">비고·메모</span>
            <span class="leading-relaxed break-words flex-1">${escHtml(at.note)}</span>
        </div>` : '';

    return `
        <div class="p-3 bg-amber-50/50 space-y-2.5 text-xs">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <!-- 1. 기본 · 분류 정보 -->
                <div class="bg-white p-3 rounded-xl border border-gray-200 space-y-1.5">
                    <div class="text-[10px] font-bold text-amber-800 pb-1 border-b border-gray-100">기본 · 분류 정보</div>
                    <div class="flex justify-between items-center gap-2">
                        <span class="text-gray-500 shrink-0">사용자 · 상태</span>
                        <span class="flex items-center gap-1">${getOwnerBadgeHtml(at.user)}<span class="px-1.5 py-0.5 rounded font-bold text-[10px] ${statusCls}">${statusText}</span></span>
                    </div>
                    <div class="flex justify-between items-center gap-2">
                        <span class="text-gray-500 shrink-0">구분</span>
                        <span class="font-bold text-gray-800">${escHtml(at.type)}${behaviorMeta ? ` <span class="text-[10px] text-gray-400 font-normal">(${behaviorMeta.text})</span>` : ''}</span>
                    </div>
                    <div class="flex justify-between items-start gap-2">
                        <span class="text-gray-500 shrink-0">분류</span>
                        <span class="text-right">${formatCatPathHtml(at.catMain, at.catSub, 'font-bold text-gray-800', 'font-medium text-gray-600', 'text-gray-400 mx-1')}</span>
                    </div>
                    <div class="flex justify-between items-start gap-2 pt-1 border-t border-gray-100">
                        <span class="text-gray-500 shrink-0">금액 기준</span>
                        <span class="text-right">${amountDetailHtml}</span>
                    </div>
                </div>

                <!-- 2. 결제 · 출금 설정 -->
                <div class="bg-white p-3 rounded-xl border border-gray-200 space-y-1.5">
                    <div class="text-[10px] font-bold text-blue-800 pb-1 border-b border-gray-100">결제 · 출금 설정</div>
                    ${paymentRows.join('')}
                </div>

                <!-- 3. 주기 · 기간 정보 -->
                <div class="bg-white p-3 rounded-xl border border-gray-200 space-y-1.5">
                    <div class="text-[10px] font-bold text-orange-800 pb-1 border-b border-gray-100">주기 · 기간 정보</div>
                    <div class="flex justify-between items-start gap-2">
                        <span class="text-gray-500 shrink-0">납부 주기</span>
                        <span class="font-bold text-gray-800 text-right">${escHtml(cycleDetailText)}</span>
                    </div>
                    <div class="flex justify-between items-center gap-2">
                        <span class="text-gray-500 shrink-0">결제 · 납부일</span>
                        <span class="font-bold text-gray-800">매월 ${escHtml(dayLabel)}</span>
                    </div>
                    <div class="flex justify-between items-center gap-2">
                        <span class="text-gray-500 shrink-0">적용 기간</span>
                        <span class="font-bold text-gray-800">${escHtml(periodText)}</span>
                    </div>
                </div>
            </div>
            ${optionSectionHtml}
            ${closedWarningHtml}
            ${memoSectionHtml}
        </div>`;
}

function renderAtMasterList() {
    const groupedWrap = document.getElementById('atMasterGroupedList');
    const toggleAllBtn = document.getElementById('atMasterToggleAllBtn');
    if (!groupedWrap) return;

    const { allUserItems, list, nowYM, keyword } = getFilteredAtMasterList();
    const badgeEl = document.getElementById('atMasterTotalBadge');
    if (badgeEl) badgeEl.textContent = `${allUserItems.length}건`;

    const groups = groupAutoItemsByOwner(list);
    if (groups.length === 0) {
        if (toggleAllBtn) toggleAllBtn.classList.add('hidden');
        groupedWrap.innerHTML = `<div class="bg-gray-50 p-6 rounded-2xl border border-gray-200 text-center text-xs text-gray-400">${keyword ? '검색 조건에 맞는 정기 항목이 없습니다.' : '해당 조건의 정기 항목이 없습니다.'}</div>`;
        return;
    }

    if (toggleAllBtn) {
        toggleAllBtn.classList.remove('hidden');
        const allOpen = groups.every(g => !!atMasterExpandedUsers[g.owner]);
        toggleAllBtn.textContent = allOpen ? '모두 접기' : '모두 펼치기';
    }

    groupedWrap.innerHTML = groups.map(g => {
        const isOpen = !!keyword || !!atMasterExpandedUsers[g.owner];
        const escOwner = g.owner.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const allDetailsOpenInGroup = g.items.length > 0 && g.items.every(at => atMasterExpandedDetailIds.has(at.id));

        const expCnt = g.items.filter(x => getTypeBehavior(x.type) === 'expense').length;
        const trCnt = g.items.filter(x => {
            const b = getTypeBehavior(x.type);
            return b === 'transfer' || b === 'voucher';
        }).length;
        const incCnt = g.items.filter(x => getTypeBehavior(x.type) === 'income').length;
        const summaryParts = [];
        if (expCnt > 0) summaryParts.push(`지출 ${expCnt}`);
        if (trCnt > 0) summaryParts.push(`이체 ${trCnt}`);
        if (incCnt > 0) summaryParts.push(`수입 ${incCnt}`);
        const summaryText = summaryParts.join(' · ');

        const detailControlBarHtml = `
            <div class="px-3.5 py-2 bg-gray-50 border-t border-gray-200 flex flex-wrap justify-between items-center gap-2 text-[11px]">
                <span class="text-gray-500">항목을 클릭하면 등록된 설정 전체를 아래에서 바로 확인할 수 있습니다.</span>
                <button type="button" onclick="toggleAllAtMasterDetailsInOwner('${escOwner}')" class="px-2.5 py-1 bg-white hover:bg-amber-50 border border-gray-200 text-gray-700 rounded-lg font-bold whitespace-nowrap shrink-0">
                    ${allDetailsOpenInGroup ? '상세 모두 접기 ▲' : '상세 모두 펼치기 ▼'}
                </button>
            </div>`;

        const bodyHtml = isOpen ? `
            ${detailControlBarHtml}
            <div class="hidden md:block border-t border-gray-200 overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                    <thead class="bg-gray-50 text-gray-500 border-b border-gray-200">
                        <tr>
                            <th class="py-2.5 px-3 whitespace-nowrap">상태</th>
                            <th class="py-2.5 px-3 whitespace-nowrap">항목 / 분류 / 비고</th>
                            <th class="py-2.5 px-3 whitespace-nowrap">주기 / 기간</th>
                            <th class="py-2.5 px-3 whitespace-nowrap">결제수단 / 사전이체</th>
                            <th class="py-2.5 px-3 text-right whitespace-nowrap">금액 기준</th>
                            <th class="py-2.5 px-3 text-center whitespace-nowrap">관리</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100">
                        ${g.items.map(at => {
                            const escId = String(at.id).replace(/'/g, "\\'");
                            const isDetailOpen = atMasterExpandedDetailIds.has(at.id);
                            const isEnded = !!(at.endYM && at.endYM < nowYM);
                            const isPaused = (at.active === false);
                            const b = getTypeBehavior(at.type);
                            const isTr = (b === 'transfer' || b === 'voucher');
                            const methodHtml = isTr ? `${getAtAssetLabelHtml(at.method)} → ${getAtAssetLabelHtml(at.targetAsset)}` : getAtAssetLabelHtml(at.method);
                            const preInfo = getPreTransferInfoForAt(at);
                            const monthsArr = Array.isArray(at.months) ? at.months : (Array.isArray(at.specificMonths) ? at.specificMonths : []);
                            const cycleLabel = at.cycleType === 'specific'
                                ? `${monthsArr.map(m => m + '월').join(', ')} (${at.dayOfMonth}일)`
                                : `매월 ${at.dayOfMonth === 31 ? '말일' : at.dayOfMonth + '일'}`;
                            const statusBadge = isEnded
                                ? `<span class="px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 font-bold text-[10px]">종료됨</span>`
                                : (isPaused
                                    ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">일시중지</span>`
                                    : `<span class="px-1.5 py-0.5 rounded bg-green-100 text-green-800 font-bold text-[10px]">사용 중</span>`);
                            const incBadge = (isTr && at.includeInExpense)
                                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold">고정비 포함</span>` : '';
                            const preBadge = preInfo
                                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">사전이체 ${preInfo.day === 31 ? '말일' : preInfo.day + '일'}</span>` : '';
                            const closedWarnBadge = (!isPaused && !isEnded && isAtUsingClosedAsset(at))
                                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold whitespace-nowrap">해지 자산 확인</span>` : '';

                            const rowHighlightCls = isDetailOpen
                                ? 'bg-amber-50/50 border-l-4 border-l-amber-400'
                                : 'hover:bg-amber-50/40';

                            const detailRowHtml = isDetailOpen ? `
                                <tr class="border-l-4 border-l-amber-400">
                                    <td colspan="6" class="p-0 border-t border-amber-200">${buildAtMasterDetailHtml(at, nowYM)}</td>
                                </tr>` : '';

                            return `
                                <tr onclick="toggleAtMasterItemDetail('${escId}')" class="cursor-pointer transition ${rowHighlightCls} ${isPaused || isEnded ? 'opacity-65' : ''}">
                                    <td class="py-2.5 px-3 whitespace-nowrap">
                                        <div class="flex items-center gap-1.5">
                                            <span class="text-[10px] font-bold ${isDetailOpen ? 'text-amber-700' : 'text-gray-400'}">${isDetailOpen ? '▴' : '▾'}</span>
                                            ${statusBadge}
                                        </div>
                                    </td>
                                    <td class="py-2.5 px-3">
                                        <div class="flex items-center gap-1.5 flex-wrap">
                                            <span class="font-bold text-gray-800">${escHtml(at.name)}</span>
                                            ${Number(at.installmentMonths) > 1 ? `<span class="text-[10px] px-1 rounded bg-pink-100 text-pink-800 font-bold">${at.installmentMonths}개월</span>` : ''}
                                            ${closedWarnBadge}${preBadge}${incBadge}
                                        </div>
                                        <div class="text-[10px] text-gray-400 mt-0.5">${escHtml(at.type)} (${formatCatPathHtml(at.catMain, at.catSub, 'font-bold text-gray-600', 'font-normal text-gray-400', 'text-gray-300 font-normal mx-0.5')})</div>
                                        ${!isDetailOpen && at.note ? `<div class="text-[10px] text-amber-800 mt-0.5 truncate max-w-[240px]">메모: ${escHtml(at.note)}</div>` : ''}
                                    </td>
                                    <td class="py-2.5 px-3 text-gray-600 whitespace-nowrap">
                                        <div>${cycleLabel}</div>
                                        <div class="text-[10px] text-gray-400">${at.startYM || '-'} ~ ${at.endYM || '무기한'}${at.shiftBusinessDay ? ' · 영업일' : ''}</div>
                                    </td>
                                    <td class="py-2.5 px-3 text-gray-600 whitespace-nowrap">
                                        <div>${methodHtml}</div>
                                        ${preInfo ? `<div class="text-[10px] text-blue-700 font-bold mt-0.5">사전: ${getAtAssetLabelHtml(preInfo.fromId)} → ${getAtAssetLabelHtml(preInfo.targetId)}</div>` : ''}
                                    </td>
                                    <td class="py-2.5 px-3 text-right font-bold whitespace-nowrap">
                                        ${at.amountType === 'variable' ? `<span class="text-purple-700">변동 (전년동월)</span>` : `${Number(at.amount).toLocaleString()}원`}
                                    </td>
                                    <td class="py-2.5 px-3 text-center whitespace-nowrap space-x-1" onclick="event.stopPropagation()">
                                        <button onclick="toggleAtActive('${escId}')" class="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 rounded text-amber-800 font-bold">${isPaused ? '재개' : '중지'}</button>
                                        <button onclick="startEditAt('${escId}')" class="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-bold">수정</button>
                                        <button onclick="deleteAt('${escId}')" class="px-2 py-0.5 bg-red-50 hover:bg-red-100 rounded text-red-600 font-bold">삭제</button>
                                    </td>
                                </tr>
                                ${detailRowHtml}`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
            <div class="md:hidden border-t border-gray-200 p-3 space-y-2 bg-gray-50">
                ${g.items.map(at => {
                    const escId = String(at.id).replace(/'/g, "\\'");
                    const isDetailOpen = atMasterExpandedDetailIds.has(at.id);
                    const isEnded = !!(at.endYM && at.endYM < nowYM);
                    const isPaused = (at.active === false);
                    const b = getTypeBehavior(at.type);
                    const isTr = (b === 'transfer' || b === 'voucher');
                    const methodHtml = isTr ? `${getAtAssetLabelHtml(at.method)} → ${getAtAssetLabelHtml(at.targetAsset)}` : getAtAssetLabelHtml(at.method);
                    const preInfo = getPreTransferInfoForAt(at);
                    const monthsArr = Array.isArray(at.months) ? at.months : (Array.isArray(at.specificMonths) ? at.specificMonths : []);
                    const cycleLabel = at.cycleType === 'specific'
                        ? `${monthsArr.map(m => m + '월').join(', ')} (${at.dayOfMonth}일)`
                        : `매월 ${at.dayOfMonth === 31 ? '말일' : at.dayOfMonth + '일'}`;
                    const statusBadge = isEnded
                        ? `<span class="px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 font-bold text-[10px] shrink-0 whitespace-nowrap">종료됨</span>`
                        : (isPaused
                            ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px] shrink-0 whitespace-nowrap">일시중지</span>`
                            : `<span class="px-1.5 py-0.5 rounded bg-green-100 text-green-800 font-bold text-[10px] shrink-0 whitespace-nowrap">사용 중</span>`);
                    const incBadge = (isTr && at.includeInExpense)
                        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold whitespace-nowrap">고정비 포함</span>` : '';
                    const preBadge = preInfo
                        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold whitespace-nowrap">사전이체 ${preInfo.day === 31 ? '말일' : preInfo.day + '일'}</span>` : '';
                    const closedWarnBadge = (!isPaused && !isEnded && isAtUsingClosedAsset(at))
                        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold whitespace-nowrap">해지 자산 확인</span>` : '';
                    const amtHtml = at.amountType === 'variable'
                        ? `<span class="text-purple-700 font-bold text-xs whitespace-nowrap">변동 (전년동월)</span>`
                        : `<span class="font-bold text-sm text-gray-800 whitespace-nowrap">${Number(at.amount).toLocaleString()}원</span>`;

                    const cardBorderCls = isDetailOpen
                        ? 'border-amber-300 border-l-4 border-l-amber-400 shadow-sm'
                        : 'border-gray-200';

                    return `
                        <div onclick="toggleAtMasterItemDetail('${escId}')" class="bg-white rounded-2xl border overflow-hidden text-xs cursor-pointer transition ${cardBorderCls} ${isPaused || isEnded ? 'opacity-65' : ''}">
                            <div class="p-3.5 space-y-2">
                                <div class="flex justify-between items-start gap-2">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        ${statusBadge}
                                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(at.name)}</span>
                                        ${Number(at.installmentMonths) > 1 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold whitespace-nowrap">${at.installmentMonths}개월</span>` : ''}
                                        ${closedWarnBadge}${preBadge}${incBadge}
                                    </div>
                                    <div class="flex items-center gap-1.5 shrink-0">
                                        ${amtHtml}
                                        <span class="text-[11px] font-bold ${isDetailOpen ? 'text-amber-700' : 'text-gray-400'}">${isDetailOpen ? '▴' : '▾'}</span>
                                    </div>
                                </div>
                                ${!isDetailOpen ? `
                                    <div class="text-[11px] text-gray-500 space-y-0.5">
                                        <div>${escHtml(at.type)} (${formatCatPathHtml(at.catMain, at.catSub, 'font-bold text-gray-700', 'font-normal text-gray-500', 'text-gray-400 font-normal mx-1')})</div>
                                        <div><b class="text-gray-700">${cycleLabel}</b> · ${at.startYM || '-'} ~ ${at.endYM || '무기한'}${at.shiftBusinessDay ? ' · 영업일' : ''}</div>
                                        <div class="truncate">수단: ${methodHtml}</div>
                                        ${preInfo ? `<div class="text-blue-700 font-bold truncate">사전이체: ${getAtAssetLabelHtml(preInfo.fromId)} → ${getAtAssetLabelHtml(preInfo.targetId)}</div>` : ''}
                                        ${at.note ? `<div class="text-amber-800 bg-amber-50/70 border border-amber-100 rounded-lg px-2 py-0.5 mt-1 truncate">메모: ${escHtml(at.note)}</div>` : ''}
                                    </div>` : ''}
                            </div>
                            ${isDetailOpen ? `<div class="border-t border-amber-200">${buildAtMasterDetailHtml(at, nowYM)}</div>` : ''}
                            <div class="px-3.5 py-2 flex justify-between items-center gap-1.5 border-t border-gray-100 bg-white" onclick="event.stopPropagation()">
                                <button type="button" onclick="toggleAtMasterItemDetail('${escId}')" class="text-[11px] font-bold ${isDetailOpen ? 'text-amber-700' : 'text-gray-400'} whitespace-nowrap">${isDetailOpen ? '상세 접기 ▴' : '상세 보기 ▾'}</button>
                                <div class="flex items-center gap-1.5">
                                    <button onclick="toggleAtActive('${escId}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 rounded-lg text-amber-800 font-bold text-[11px] whitespace-nowrap">${isPaused ? '재개' : '중지'}</button>
                                    <button onclick="startEditAt('${escId}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg text-gray-700 font-bold text-[11px] whitespace-nowrap">수정</button>
                                    <button onclick="deleteAt('${escId}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg text-red-600 font-bold text-[11px] whitespace-nowrap">삭제</button>
                                </div>
                            </div>
                        </div>`;
                }).join('')}
            </div>` : '';

        return `
            <div class="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
                <div onclick="toggleAtMasterUserGroup('${escOwner}')" class="px-4 py-3 flex justify-between items-center gap-2 cursor-pointer hover:bg-gray-50 select-none">
                    <div class="flex items-center gap-2 min-w-0">
                        ${getOwnerBadgeHtml(g.owner)}
                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(g.owner)}</span>
                        <span class="text-[11px] px-2 py-0.5 rounded-full bg-orange-50 text-orange-800 font-bold shrink-0">${g.items.length}건</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="text-[11px] text-gray-500 font-bold whitespace-nowrap">${summaryText}</span>
                        <span class="text-[11px] text-gray-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                    </div>
                </div>
                ${bodyHtml}
            </div>`;
    }).join('');
}
