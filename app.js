const BEHAVIOR_LABELS = {
    expense: { text: '지출형', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
    income: { text: '수입형', badge: 'bg-blue-50 text-blue-700 border-blue-200' },
    transfer: { text: '이체형', badge: 'bg-purple-50 text-purple-700 border-purple-200' },
    voucher: { text: '상품권충전형', badge: 'bg-amber-50 text-amber-800 border-amber-200' }
};

function getDefaultDb() {
    return {
        config: {
            appTitle: '나만의 자산노트',
            theme: 'pastel',
            startDayOfWeek: 0,
            startDayOfMonth: 1,
            monthlyBudget: 1500000,
            savingsGoal: 1000000,
            defaultUser: '나',
            defaultType: '지출',
            defaultCatMain: '식비'
        },
        users: ['나', '가족', '공동'],
        txTypes: [
            { id: 'T1', name: '지출', behavior: 'expense' },
            { id: 'T2', name: '수입', behavior: 'income' },
            { id: 'T3', name: '이체·저축', behavior: 'transfer' },
            { id: 'T4', name: '선불·상품권 충전', behavior: 'voucher' }
        ],
        categories: {
            '지출': {
                '식비': ['식사(외식)', '카페(커피)', '배달', '장보기'],
                '주거·공과금': ['관리비', '전기·가스·수도', '월세·주거', '집관리·수리'],
                '통신·구독': ['휴대폰', '인터넷·TV', 'OTT·멤버십'],
                '생활·쇼핑': ['생필품', '의류·잡화', '미용', '헤어', '가전·가구'],
                '교통·차량': ['대중교통', '택시', '주유', '주차·통행료', '차량정비'],
                '의료·건강': ['병원', '약국', '영양제', '운동·헬스'],
                '보험·세금·금융': ['보장성보험', '자동차보험', '세금(재산·자동차세)', '이자·수수료'],
                '교육': ['강의·수강료', '자격증·응시료', '교재'],
                '문화·여가': ['여행·숙박', '나들이·공연', '취미', '도서'],
                '야구': ['티켓비', '굿즈', '교통비', '숙박비'],
                '경조·가족': ['경조사비', '부모님 용돈', '선물·기념일', '모임·회비', '기부·후원']
            },
            '수입': {
                '급여': ['월급', '상여·성과급', '수당'],
                '부수입·금융': ['이자·배당', '캐시백·포인트', '중고거래', '환급금'],
                '기타수입': ['용돈·지원금', '기타']
            },
            '이체·저축': {
                '저축·투자': ['예·적금', '청약', '주식·펀드', '연금·IRP'],
                '부채상환': ['대출 원금 상환', '마이너스통장 상환'],
                '계좌이동': ['생활비 이체', '용돈 이체', '내 계좌 이동']
            },
            '선불·상품권 충전': {
                '상품권 충전': ['온누리상품권', '지역사랑상품권', '기타 선불충전']
            }
        },
        assets: [
            { id: 'B1', group: 'bank', type: '입출금통장', name: '생활비통장', owner: '공동', initBalance: 2500000 },
            { id: 'B2', group: 'bank', type: '예·적금', name: '비상금적금', owner: '공동', initBalance: 3000000 },
            { id: 'B3', group: 'bank', type: '선불·상품권', name: '온누리상품권', owner: '나', initBalance: 150000 },
            { id: 'B4', group: 'bank', type: '선불·상품권', name: '지역사랑상품권', owner: '나', initBalance: 100000 },
            { id: 'C1', group: 'card', type: '신용카드', name: '신한카드', owner: '나', linkedAccount: 'B1', payDay: 14, startMonthType: '전월', startDay: 1, endMonthType: '전월', endDay: 31, trackPerf: true, targetSpend: 500000, perfBasis: 'calendar', revolving: 0 },
            { id: 'C2', group: 'card', type: '신용카드', name: '현대카드', owner: '가족', linkedAccount: 'B1', payDay: 25, startMonthType: '전월', startDay: 14, endMonthType: '당월', endDay: 13, trackPerf: true, targetSpend: 300000, perfBasis: 'calendar', revolving: 0 },
            { id: 'D1', group: 'debt', type: '일반대출', name: '주택담보대출', owner: '공동', linkedAccount: 'B1', initBalance: 50000000 },
            { id: 'D2', group: 'debt', type: '마이너스통장', name: '비상금마통', owner: '나', linkedAccount: 'B1', initBalance: 2000000 }
        ],
        anniversaries: [],
        monthlyBudgets: {},
        monthlySavingsGoals: {},
        transactions: [],
        cardEvents: [],
        autoTransfers: [],
        assetSnapshots: []
    };
}

let db = JSON.parse(localStorage.getItem('custom_budget_v2')) || getDefaultDb();

// =========================================================
// 자산 고유 ID · 소유자 · 공용 정렬 헬퍼 및 마이그레이션
// =========================================================
function compareKorean(a, b) {
    return String(a || '').localeCompare(String(b || ''), 'ko');
}

function getOwnerRank(owner) {
    const idx = (db.users || []).indexOf(owner);
    return idx >= 0 ? idx : 999;
}

function getAssetTypeRank(type) {
    const order = ['신용카드', '체크카드', '입출금통장', '현금', '선불·상품권', '예·적금', '투자', '실물자산', '일반대출', '마이너스통장'];
    const idx = order.indexOf(type);
    return idx >= 0 ? idx : 99;
}

function sortAssetsByName(list) {
    return [...list].sort((a, b) => compareKorean(a.name, b.name) || (getOwnerRank(a.owner) - getOwnerRank(b.owner)));
}

function sortAssetsByOwnerTypeName(list) {
    return [...list].sort((a, b) =>
        (getOwnerRank(a.owner) - getOwnerRank(b.owner)) ||
        (getAssetTypeRank(a.type) - getAssetTypeRank(b.type)) ||
        compareKorean(a.name, b.name)
    );
}

function sortAssetsByOwnerThenName(list) {
    return sortAssetsByOwnerTypeName(list);
}

function sortAssetsForUser(list, targetUser) {
    const uRank = (a) => {
        if (targetUser && a.owner === targetUser) return 0;
        if (a.owner === '공동') return 1;
        return 2;
    };
    return [...list].sort((a, b) =>
        (uRank(a) - uRank(b)) ||
        (getAssetTypeRank(a.type) - getAssetTypeRank(b.type)) ||
        compareKorean(a.name, b.name) ||
        (getOwnerRank(a.owner) - getOwnerRank(b.owner))
    );
}

function findAsset(idOrName) {
    if (!idOrName) return null;
    return db.assets.find(a => a.id === idOrName) || db.assets.find(a => a.name === idOrName) || null;
}

function resolveToAssetId(val) {
    if (!val) return '';
    const byId = db.assets.find(a => a.id === val);
    if (byId) return byId.id;
    const byName = db.assets.find(a => a.name === val);
    return byName ? byName.id : val;
}

function getAssetLabel(idOrName, withOwner = true) {
    if (!idOrName) return '-';
    const a = findAsset(idOrName);
    if (!a) return idOrName;
    return (withOwner && a.owner) ? `[${a.owner}] ${a.name}` : a.name;
}

function isAssetClosed(idOrName) {
    const a = findAsset(idOrName);
    return !!(a && a.closed);
}

function getClosedBadgeHtml(assetOrId, extraCls = '') {
    const a = (assetOrId && typeof assetOrId === 'object') ? assetOrId : findAsset(assetOrId);
    if (!a || !a.closed) return '';
    return `<span class="inline-block text-[9px] px-1 py-0.5 rounded bg-gray-200 text-gray-600 font-bold leading-none whitespace-nowrap align-middle ml-1 ${extraCls}">해지</span>`;
}

function getAssetLabelHtml(idOrName, withOwner = true) {
    if (!idOrName) return '-';
    const a = findAsset(idOrName);
    if (!a) return escHtml(idOrName);
    const txt = (withOwner && a.owner) ? `[${a.owner}] ${a.name}` : a.name;
    return `${escHtml(txt)}${a.closed ? getClosedBadgeHtml(a) : ''}`;
}

function getAssetOptionText(a) {
    const closedTag = a && a.closed ? ' (해지)' : '';
    return `[${a.type} · ${a.owner || '미지정'}] ${a.name}${closedTag}`;
}

function filterAssetsForSelect(list, allowIds = []) {
    const allowSet = new Set((allowIds || []).filter(Boolean).map(v => resolveToAssetId(v)));
    return (list || []).filter(a => !a.closed || allowSet.has(a.id));
}

function getAssetReferenceCounts(assetId) {
    const nowYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    const txCount = (db.transactions || []).filter(t =>
        resolveToAssetId(t.method) === assetId || resolveToAssetId(t.targetAsset) === assetId
    ).length;
    const evCount = (db.cardEvents || []).filter(ev =>
        (ev.cardId ? ev.cardId === assetId : resolveToAssetId(ev.cardName) === assetId) ||
        resolveToAssetId(ev.fromAccount) === assetId
    ).length;
    const atRefs = (db.autoTransfers || []).filter(at =>
        resolveToAssetId(at.method) === assetId ||
        resolveToAssetId(at.targetAsset) === assetId ||
        (at.usePreTransfer && resolveToAssetId(at.preTransferFrom) === assetId)
    );
    const activeAtList = atRefs.filter(at => at.active !== false && (!at.endYM || at.endYM >= nowYM));
    const linkedActiveCards = (db.assets || []).filter(a =>
        a.group === 'card' && !a.closed && a.id !== assetId && (
            resolveToAssetId(a.linkedAccount) === assetId ||
            (a.usePreTransfer && resolveToAssetId(a.preTransferFrom) === assetId)
        )
    );
    const linkedActiveDebts = (db.assets || []).filter(a =>
        a.group === 'debt' && !a.closed && a.id !== assetId &&
        resolveToAssetId(a.linkedAccount) === assetId
    );
    return { txCount, evCount, atAllCount: atRefs.length, activeAtList, linkedActiveCards, linkedActiveDebts };
}

function getAssetClosureWarnings(asset) {
    const warnings = [];
    const refs = getAssetReferenceCounts(asset.id);
    const formatNames = (arr) => {
        const names = arr.slice(0, 3).map(x => x.name).join(', ');
        return arr.length > 3 ? `${names} 외 ${arr.length - 3}건` : names;
    };

    if (refs.activeAtList.length > 0) {
        warnings.push(`사용 중인 [정기 지출] ${refs.activeAtList.length}건에 연결됨 (${formatNames(refs.activeAtList)})`);
    }
    if (refs.linkedActiveCards.length > 0) {
        warnings.push(`사용 중인 카드 ${refs.linkedActiveCards.length}장의 출금/사전이체 계좌로 연결됨 (${formatNames(refs.linkedActiveCards)})`);
    }
    if (refs.linkedActiveDebts.length > 0) {
        warnings.push(`사용 중인 대출·부채 ${refs.linkedActiveDebts.length}건의 상환 계좌로 연결됨 (${formatNames(refs.linkedActiveDebts)})`);
    }

    if (typeof computeAssetSnapshotAsOf === 'function') {
        const snap = computeAssetSnapshotAsOf(formatYMD(new Date()), true);
        if (asset.group === 'bank') {
            const bIt = snap.bankItems.find(x => x.asset.id === asset.id);
            if (bIt && bIt.currentVal !== 0) {
                warnings.push(`현재 잔액이 ${bIt.currentVal.toLocaleString()}원 남아 있습니다. (0원 정리 권장)`);
            }
        } else if (asset.group === 'debt') {
            if (asset.type === '마이너스통장') {
                const sIt = snap.bankItems.find(x => x.asset.id === asset.id && x.isMinusSurplus);
                const dIt = snap.debtItems.find(x => x.asset.id === asset.id);
                if (sIt && sIt.currentVal > 0) warnings.push(`예치 잔액 +${sIt.currentVal.toLocaleString()}원이 남아 있습니다.`);
                if (dIt && dIt.balance > 0) warnings.push(`마이너스 부채 잔액 ${dIt.balance.toLocaleString()}원이 남아 있습니다.`);
            } else {
                const dIt = snap.debtItems.find(x => x.asset.id === asset.id);
                if (dIt && dIt.balance > 0) warnings.push(`남은 대출 원금이 ${dIt.balance.toLocaleString()}원 남아 있습니다.`);
            }
        }
    }

    if (asset.group === 'card') {
        const rev = Number(asset.revolving) || 0;
        if (rev > 0) warnings.push(`리볼빙 잔액이 ${rev.toLocaleString()}원 남아 있습니다.`);
        if (asset.type === '신용카드') {
            const ymSet = new Set();
            const cy = todayObj.getFullYear(), cm = todayObj.getMonth() + 1;
            ymSet.add(formatYM(cy, cm));
            const n1 = addMonthToYM(cy, cm, 1);
            ymSet.add(formatYM(n1.y, n1.m));
            (db.transactions || []).forEach(t => {
                if (getTypeBehavior(t.type) !== 'expense' || resolveToAssetId(t.method) !== asset.id || !t.date) return;
                const fb = getEffectiveFirstBillingYMForTx(asset, t).firstBill;
                const months = Number(t.installmentMonths) || 1;
                for (let i = 0; i < months; i++) {
                    const bm = addMonthToYM(fb.y, fb.m, i);
                    ymSet.add(formatYM(bm.y, bm.m));
                }
            });
            (db.cardEvents || []).forEach(ev => {
                if (isCardEventMatch(ev, asset) && ev.billingYM) ymSet.add(ev.billingYM);
            });
            const pendingBills = [];
            Array.from(ymSet).sort().forEach(ym => {
                const [y, m] = ym.split('-').map(Number);
                const bill = computeCardBillForMonth(asset, y, m, false);
                if (!bill.settlement && bill.remainingAmount > 0) {
                    pendingBills.push({ ym, amt: bill.remainingAmount });
                }
            });
            if (pendingBills.length > 0) {
                const totalP = pendingBills.reduce((s, x) => s + x.amt, 0);
                const preview = pendingBills.slice(0, 3).map(x => `${x.ym}(${x.amt.toLocaleString()}원)`).join(', ');
                warnings.push(`미정산 청구 예정 ${pendingBills.length}건 · 총 ${totalP.toLocaleString()}원 (${preview}${pendingBills.length > 3 ? ` 외 ${pendingBills.length - 3}건` : ''})`);
            }
        }
    }
    return warnings;
}

function getOwnerBadgeHtml(owner) {
    if (!owner) return '';
    const cls = owner === '공동' ? 'bg-purple-50 text-purple-700' : 'bg-gray-100 text-gray-700';
    return `<span class="text-[10px] px-1.5 py-0.5 rounded font-bold whitespace-nowrap ${cls}">${escHtml(owner)}</span>`;
}

// 대분류 > 소분류 계층 표기 (연회색 꺾쇠 + 소분류 톤 분리)
function formatCatPathHtml(catMain, catSub, mainCls = 'font-bold text-gray-800', subCls = 'font-normal text-gray-500', sepCls = 'text-gray-400 font-normal mx-1') {
    const mainHtml = `<span class="${mainCls}">${escHtml(catMain || '')}</span>`;
    if (!catSub) return mainHtml;
    return `${mainHtml}<span class="${sepCls}">&gt;</span><span class="${subCls}">${escHtml(catSub)}</span>`;
}

// 지출형 거래 또는 '지출 분석(고정비)에 포함' 체크된 정기 이체·저축 여부 판별
function isTxIncludedInExpense(t) {
    if (!t) return false;
    if (getTypeBehavior(t.type) === 'expense') return true;
    if (typeof t.includeInExpense === 'boolean') return t.includeInExpense;
    if (t.autoTransferId && Array.isArray(db.autoTransfers)) {
        const at = db.autoTransfers.find(a => a.id === t.autoTransferId);
        if (at && at.includeInExpense) return true;
    }
    return false;
}

function migrateDbData() {
    if (!db.transactions) db.transactions = [];
    if (!db.cardEvents) db.cardEvents = [];
    if (!db.autoTransfers) db.autoTransfers = [];
    if (!db.anniversaries) db.anniversaries = [];
    if (!db.monthlyBudgets) db.monthlyBudgets = {};
    if (!db.monthlySavingsGoals) db.monthlySavingsGoals = {};
    if (!Array.isArray(db.assetSnapshots)) db.assetSnapshots = [];
    db.assetSnapshots.forEach(s => {
        if (!s) return;
        const m = Number(String(s.periodKey || '').split('-')[1]) || 0;
        if (!s.quarter) {
            if (m === 3) s.quarter = 1;
            else if (m === 6 || s.half === 1) s.quarter = 2;
            else if (m === 9) s.quarter = 3;
            else s.quarter = 4;
        }
        if (!s.year && s.periodKey) s.year = Number(String(s.periodKey).split('-')[0]) || todayObj.getFullYear();
    });
    if (!db.txTypes || db.txTypes.length === 0) db.txTypes = getDefaultDb().txTypes;
    if (!db.config.theme) db.config.theme = 'pastel';
    if (db.config.appTitle === '포켓몬 자산노트') db.config.appTitle = '나만의 자산노트';

    const fallbackOwner = db.users[0] || '나';
    (db.assets || []).forEach(a => {
        if (!a.owner) a.owner = fallbackOwner;
        if (typeof a.closed !== 'boolean') a.closed = false;
        if (typeof a.closedDate !== 'string') a.closedDate = '';
        if (a.group === 'card') {
            if (!a.perfBasis) a.perfBasis = 'calendar';
            if (typeof a.trackPerf !== 'boolean') {
                a.trackPerf = (Number(a.targetSpend) || 0) > 0;
            }
        }
    });
    (db.assets || []).forEach(a => {
        if (a.linkedAccount) a.linkedAccount = resolveToAssetId(a.linkedAccount);
        if (a.preTransferFrom) a.preTransferFrom = resolveToAssetId(a.preTransferFrom);
        if (a.payoutAccount) a.payoutAccount = resolveToAssetId(a.payoutAccount);
        if (a.closureRecord && a.closureRecord.payoutAccount) {
            a.closureRecord.payoutAccount = resolveToAssetId(a.closureRecord.payoutAccount);
        }
    });
    db.transactions.forEach(t => {
        if (t.method) t.method = resolveToAssetId(t.method);
        if (t.targetAsset) t.targetAsset = resolveToAssetId(t.targetAsset);
    });
    db.cardEvents.forEach(e => {
        if (!e.cardId && e.cardName) e.cardId = resolveToAssetId(e.cardName);
        if (e.fromAccount) e.fromAccount = resolveToAssetId(e.fromAccount);
    });
    db.autoTransfers.forEach(at => {
        if (at.method) at.method = resolveToAssetId(at.method);
        if (at.targetAsset) at.targetAsset = resolveToAssetId(at.targetAsset);
        if (at.preTransferFrom) at.preTransferFrom = resolveToAssetId(at.preTransferFrom);
    });
}
migrateDbData();

// =========================================================
// 상단 사용자 멀티 선택 필터 (전체 / 1명 / 복수 선택)
// =========================================================
let selectedGlobalUsers = null;

function isAllGlobalUsersSelected() {
    if (selectedGlobalUsers === null) return true;
    const users = db.users || [];
    if (users.length === 0) return true;
    return users.every(u => selectedGlobalUsers.includes(u));
}

function matchesGlobalUser(user) {
    if (isAllGlobalUsersSelected()) return true;
    return selectedGlobalUsers.includes(user);
}

function getGlobalUserShortLabel() {
    if (isAllGlobalUsersSelected()) return '전체 합산';
    const picked = (db.users || []).filter(u => selectedGlobalUsers.includes(u));
    if (picked.length === 0) return '전체 합산';
    if (picked.length === 1) return picked[0];
    if (picked.length === 2) return `${picked[0]}·${picked[1]}`;
    return `${picked[0]} 외 ${picked.length - 1}명`;
}

function syncSelectedGlobalUsersWithDb() {
    if (selectedGlobalUsers === null) return;
    const valid = selectedGlobalUsers.filter(u => (db.users || []).includes(u));
    if (valid.length === 0 || valid.length >= (db.users || []).length) {
        selectedGlobalUsers = null;
    } else {
        selectedGlobalUsers = valid;
    }
}

function renderGlobalUserDropdown() {
    syncSelectedGlobalUsersWithDb();
    const labelEl = document.getElementById('globalUserFilterLabel');
    if (labelEl) labelEl.textContent = getGlobalUserShortLabel();

    const menuEl = document.getElementById('globalUserDropdownMenu');
    if (!menuEl) return;
    const allChecked = isAllGlobalUsersSelected();

    const userItemsHtml = (db.users || []).map(u => {
        const checked = allChecked || selectedGlobalUsers.includes(u);
        const escU = u.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        return `
            <label class="flex items-center space-x-2 px-2 py-1.5 rounded-xl hover:bg-amber-50 cursor-pointer">
                <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleGlobalUserItem('${escU}', this.checked)" class="rounded accent-amber-500">
                <span class="font-bold text-gray-700 truncate">${escHtml(u)}</span>
            </label>`;
    }).join('');

    menuEl.innerHTML = `
        <label class="flex items-center space-x-2 px-2 py-1.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/70 cursor-pointer border border-amber-100">
            <input type="checkbox" ${allChecked ? 'checked' : ''} onchange="toggleGlobalUserAll(this.checked)" class="rounded accent-amber-500">
            <span class="font-bold text-amber-900">전체 합산</span>
        </label>
        <div class="border-t border-gray-100 my-1"></div>
        <div class="max-h-48 overflow-y-auto space-y-0.5">${userItemsHtml}</div>`;
}

function toggleGlobalUserDropdown(e) {
    if (e) e.stopPropagation();
    const menuEl = document.getElementById('globalUserDropdownMenu');
    if (!menuEl) return;
    renderGlobalUserDropdown();
    menuEl.classList.toggle('hidden');
}

function toggleGlobalUserAll(checked) {
    if (checked) {
        selectedGlobalUsers = null;
    } else {
        const firstUser = db.users.includes(db.config.defaultUser) ? db.config.defaultUser : db.users[0];
        selectedGlobalUsers = firstUser ? [firstUser] : null;
    }
    applyGlobalUserFilterChange();
}

function toggleGlobalUserItem(userName, checked) {
    let list = selectedGlobalUsers === null ? [...(db.users || [])] : [...selectedGlobalUsers];
    if (checked) {
        if (!list.includes(userName)) list.push(userName);
    } else {
        list = list.filter(u => u !== userName);
    }

    if (list.length === 0 || list.length >= (db.users || []).length) {
        selectedGlobalUsers = null;
    } else {
        selectedGlobalUsers = list;
    }
    applyGlobalUserFilterChange();
}

function applyGlobalUserFilterChange() {
    renderGlobalUserDropdown();
    renderTab1();
    renderTab2();
    if (typeof renderTab3 === 'function') renderTab3();
    if (typeof renderTab4 === 'function') renderTab4();
    if (typeof renderTab5 === 'function') renderTab5();
}

document.addEventListener('click', (e) => {
    const wrap = document.getElementById('globalUserDropdownWrap');
    const menu = document.getElementById('globalUserDropdownMenu');
    if (wrap && menu && !menu.classList.contains('hidden') && !wrap.contains(e.target)) {
        menu.classList.add('hidden');
    }
});

// =========================================================
// 공용 접기/펼치기 헬퍼 (PC·모바일 폼 · 목록용)
// =========================================================
function toggleCollapsibleSection(bodyId, btnId, closedLabel, openLabel) {
    const body = document.getElementById(bodyId);
    const btn = document.getElementById(btnId);
    if (!body) return;
    const isNowHidden = body.classList.toggle('hidden');
    if (btn) btn.textContent = isNowHidden ? closedLabel : openLabel;
}

function openCollapsibleSection(bodyId, btnId, openLabel, scrollTargetId) {
    const body = document.getElementById(bodyId);
    const btn = document.getElementById(btnId);
    if (body && body.classList.contains('hidden')) {
        body.classList.remove('hidden');
    }
    if (btn && openLabel) btn.textContent = openLabel;
    if (scrollTargetId) {
        const target = document.getElementById(scrollTargetId);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function closeCollapsibleSection(bodyId, btnId, closedLabel) {
    const body = document.getElementById(bodyId);
    const btn = document.getElementById(btnId);
    if (body && !body.classList.contains('hidden')) {
        body.classList.add('hidden');
    }
    if (btn && closedLabel) btn.textContent = closedLabel;
}

// =========================================================
// 한국 공휴일(제헌절 포함) & 음력 자동 변환 엔진
// =========================================================
const lunarYearCache = {};
const holidayYearCache = {};
let lunarFormatter = null;
try {
    lunarFormatter = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
        month: 'numeric', day: 'numeric', timeZone: 'Asia/Seoul'
    });
} catch (e) { lunarFormatter = null; }

function getLunarMapForYear(year) {
    if (lunarYearCache[year]) return lunarYearCache[year];
    const map = {};
    if (lunarFormatter) {
        const cur = new Date(year, 0, 1), end = new Date(year, 11, 31);
        while (cur <= end) {
            const y = cur.getFullYear(), m = cur.getMonth() + 1, d = cur.getDate();
            const dStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const parts = lunarFormatter.formatToParts(new Date(Date.UTC(y, m - 1, d, 3, 0, 0)));
            const mVal = parts.find(p => p.type === 'month')?.value || '';
            const dVal = parts.find(p => p.type === 'day')?.value || '';
            const mNum = mVal.match(/\d+/), dNum = dVal.match(/\d+/);
            map[dStr] = {
                lm: mNum ? parseInt(mNum[0], 10) : 0,
                ld: dNum ? parseInt(dNum[0], 10) : 0,
                isLeap: /bis|윤|L/i.test(mVal)
            };
            cur.setDate(cur.getDate() + 1);
        }
    }
    lunarYearCache[year] = map;
    return map;
}

function shiftDateStr(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return formatYMD(new Date(y, m - 1, d + deltaDays));
}
function getDowFromStr(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
}

function getKoreanHolidaysForYear(year) {
    if (holidayYearCache[year]) return holidayYearCache[year];
    const hols = {};
    const addHol = (dStr, name) => {
        if (!hols[dStr]) hols[dStr] = [];
        if (!hols[dStr].includes(name)) hols[dStr].push(name);
    };
    const pad = (n) => String(n).padStart(2, '0');
    const singleSubTargets = [], groupSubTargets = [];

    const fixedList = [
        { m: 1, d: 1, name: '신정', sub: false },
        { m: 3, d: 1, name: '삼일절', sub: true },
        { m: 5, d: 5, name: '어린이날', sub: true },
        { m: 6, d: 6, name: '현충일', sub: false },
        { m: 8, d: 15, name: '광복절', sub: true },
        { m: 10, d: 3, name: '개천절', sub: true },
        { m: 10, d: 9, name: '한글날', sub: true },
        { m: 12, d: 25, name: '성탄절', sub: true }
    ];
    if (year >= 2026) fixedList.push({ m: 7, d: 17, name: '제헌절', sub: true });

    fixedList.forEach(h => {
        const dStr = `${year}-${pad(h.m)}-${pad(h.d)}`;
        addHol(dStr, h.name);
        if (h.sub) singleSubTargets.push(dStr);
    });

    const lunarMap = getLunarMapForYear(year);
    let seollalDay = null, buddhaDay = null, chuseokDay = null;
    Object.keys(lunarMap).forEach(dStr => {
        const info = lunarMap[dStr];
        if (info.isLeap) return;
        if (info.lm === 1 && info.ld === 1) seollalDay = dStr;
        if (info.lm === 4 && info.ld === 8) buddhaDay = dStr;
        if (info.lm === 8 && info.ld === 15) chuseokDay = dStr;
    });

    if (seollalDay) {
        const d1 = shiftDateStr(seollalDay, -1), d3 = shiftDateStr(seollalDay, 1);
        addHol(d1, '설날 연휴'); addHol(seollalDay, '설날'); addHol(d3, '설날 연휴');
        groupSubTargets.push([d1, seollalDay, d3]);
    }
    if (buddhaDay) { addHol(buddhaDay, '부처님오신날'); singleSubTargets.push(buddhaDay); }
    if (chuseokDay) {
        const d1 = shiftDateStr(chuseokDay, -1), d3 = shiftDateStr(chuseokDay, 1);
        addHol(d1, '추석 연휴'); addHol(chuseokDay, '추석'); addHol(d3, '추석 연휴');
        groupSubTargets.push([d1, chuseokDay, d3]);
    }

    const addNextWeekdaySub = (baseDateStr) => {
        let cand = shiftDateStr(baseDateStr, 1);
        for (let i = 0; i < 10; i++) {
            const dow = getDowFromStr(cand);
            if (dow !== 0 && dow !== 6 && !hols[cand]) { addHol(cand, '대체공휴일'); return; }
            cand = shiftDateStr(cand, 1);
        }
    };
    groupSubTargets.forEach(days => {
        if (days.some(d => getDowFromStr(d) === 0 || (hols[d] && hols[d].length > 1))) addNextWeekdaySub(days[days.length - 1]);
    });
    singleSubTargets.forEach(d => {
        const dow = getDowFromStr(d);
        if (dow === 0 || dow === 6 || (hols[d] && hols[d].length > 1)) addNextWeekdaySub(d);
    });

    holidayYearCache[year] = hols;
    return hols;
}

function getSolarDatesForAnniversaryInYear(anniv, year) {
    const m = Number(anniv.month), d = Number(anniv.day);
    if (anniv.calType === 'solar') {
        const clampedD = Math.min(d, new Date(year, m, 0).getDate());
        return [`${year}-${String(m).padStart(2, '0')}-${String(clampedD).padStart(2, '0')}`];
    }
    const lunarMap = getLunarMapForYear(year);
    const exact = [], fallback29 = [];
    Object.keys(lunarMap).forEach(dStr => {
        const info = lunarMap[dStr];
        if (info.isLeap) return;
        if (info.lm === m && info.ld === d) exact.push(dStr);
        if (d === 30 && info.lm === m && info.ld === 29) fallback29.push(dStr);
    });
    return exact.length > 0 ? exact : fallback29;
}

function formatAnnivSolarDisplay(anniv, year) {
    const dates = getSolarDatesForAnniversaryInYear(anniv, year);
    if (!dates || dates.length === 0) return '-';
    const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
    return dates.map(dStr => {
        const [, mm, dd] = dStr.split('-').map(Number);
        const dow = dowNames[getDowFromStr(dStr)] || '';
        return `${mm}월 ${dd}일 (${dow})`;
    }).join(', ');
}

function getAnniversariesMapForYear(year) {
    const map = {};
    (db.anniversaries || []).forEach(a => {
        getSolarDatesForAnniversaryInYear(a, year).forEach(dStr => {
            if (!map[dStr]) map[dStr] = [];
            map[dStr].push(a);
        });
    });
    return map;
}

function getDaySpecialInfo(dateStr) {
    const year = Number(dateStr.slice(0, 4));
    return {
        hols: getKoreanHolidaysForYear(year)[dateStr] || [],
        annivs: getAnniversariesMapForYear(year)[dateStr] || []
    };
}

function getSpecificPendingDueListForRange(startStr, endStr) {
    if (typeof getSpecificPendingAutoItemsForMonth !== 'function') return [];
    const ymPairs = new Set([startStr.slice(0, 7), endStr.slice(0, 7)]);
    const result = [];
    ymPairs.forEach(ym => {
        const [y, m] = ym.split('-').map(Number);
        getSpecificPendingAutoItemsForMonth(y, m).forEach(item => {
            if (item.date >= startStr && item.date <= endStr) result.push(item);
        });
    });
    return result.sort((a, b) => a.date.localeCompare(b.date) || compareKorean(a.name, b.name));
}

function renderSpecificDueBanner(bannerId, dueList, targetY, targetM) {
    const el = document.getElementById(bannerId);
    if (!el) return;
    if (!dueList || dueList.length === 0) {
        el.classList.add('hidden'); el.innerHTML = ''; return;
    }
    el.classList.remove('hidden');
    const itemsText = dueList.map(it => {
        const mm = Number(it.date.slice(5, 7)), dd = Number(it.date.slice(8, 10));
        return `<span class="font-bold text-gray-800">${mm}/${dd} ${escHtml(it.name)}</span>`;
    }).join(' <span class="text-gray-400">·</span> ');

    el.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold text-[10px] shrink-0">이번 달 납부 예정</span>
            <span class="text-gray-700">${itemsText}</span>
        </div>
        <button onclick="jumpToAutoTransferMonth(${targetY}, ${targetM})" class="text-[11px] font-bold text-orange-700 hover:underline shrink-0">정기 지출에서 반영 →</button>`;
}

function renderPendingDueCardsHtml(dayDues, targetY, targetM) {
    return dayDues.map(it => {
        const amtText = it.expectedAmount ? `예상 ${it.expectedAmount.toLocaleString()}원` : '금액 직접 입력';
        return `
            <div class="bg-orange-50/70 p-3 rounded-xl border border-orange-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                <div class="space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold text-[10px]">납부 예정</span>
                        <span class="font-bold text-gray-800">${escHtml(it.name)}</span>
                        ${it.shifted ? '<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px]">영업일 보정</span>' : ''}
                    </div>
                    <div class="text-[11px] text-gray-500">특정 월 정기 납부 · ${amtText}</div>
                </div>
                <button onclick="jumpToAutoTransferMonth(${targetY}, ${targetM})" class="px-2.5 py-1 btn-orange rounded-lg font-bold text-[11px] ml-auto">반영하러 가기</button>
            </div>`;
    }).join('');
}

// =========================================================
// 공용 유틸리티 · 커서 유지 숫자 포맷 · 한글 입력 힌트 · 테마
// =========================================================
function formatCommaInput(el) {
    const oldVal = el.value;
    const selStart = el.selectionStart;
    let digitsBeforeCursor = 0;
    if (typeof selStart === 'number') {
        for (let i = 0; i < selStart; i++) {
            if (/[0-9]/.test(oldVal[i])) digitsBeforeCursor++;
        }
    }

    const raw = oldVal.replace(/[^0-9]/g, '');
    const formatted = raw ? Number(raw).toLocaleString() : '';
    el.value = formatted;

    if (typeof selStart === 'number' && typeof el.setSelectionRange === 'function') {
        const cleanNumStr = raw ? String(Number(raw)) : '';
        const strippedZeros = raw.length - cleanNumStr.length;
        const targetDigits = Math.max(0, digitsBeforeCursor - strippedZeros);
        let newPos = 0, seenDigits = 0;
        while (newPos < formatted.length && seenDigits < targetDigits) {
            if (/[0-9]/.test(formatted[newPos])) seenDigits++;
            newPos++;
        }
        try { el.setSelectionRange(newPos, newPos); } catch (e) {}
    }
}

function clearNumericInput(inputId, callback) {
    const el = document.getElementById(inputId);
    if (!el) return;
    el.value = '';
    el.focus();
    if (typeof callback === 'function') callback();
}

function applyKoreanInputHints(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('input[type="text"]:not([inputmode="numeric"])').forEach(inp => {
        inp.setAttribute('lang', 'ko');
        inp.setAttribute('autocapitalize', 'off');
        inp.setAttribute('autocorrect', 'off');
        inp.setAttribute('spellcheck', 'false');
        inp.style.imeMode = 'active';
    });
}

function parseCommaNumber(val) {
    const raw = String(val || '').replace(/[^0-9]/g, '');
    return raw ? Number(raw) : 0;
}
function formatNumberToInput(num, allowZero = false) {
    const n = Number(num) || 0;
    return n === 0 ? (allowZero ? '0' : '') : n.toLocaleString();
}
function escHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function getTypeBehavior(typeName) {
    const found = db.txTypes.find(t => t.name === typeName);
    if (found) return found.behavior;
    if (typeName === '수입') return 'income';
    if (typeName === '이체·저축') return 'transfer';
    if (typeName === '선불·상품권 충전') return 'voucher';
    return 'expense';
}
function getTypeNameByBehavior(behavior) {
    const found = db.txTypes.find(t => t.behavior === behavior);
    return found ? found.name : (behavior === 'income' ? '수입' : '지출');
}

const todayObj = new Date();
const formatYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const formatYM = (y, m) => `${y}-${String(m).padStart(2, '0')}`;

function addMonthToYM(y, m, offset) {
    const total = (y * 12 + (m - 1)) + offset;
    return { y: Math.floor(total / 12), m: (total % 12) + 1 };
}
function makeClampedDate(baseY, baseM, monthOffset, day) {
    const { y, m } = addMonthToYM(baseY, baseM, monthOffset);
    const lastDay = new Date(y, m, 0).getDate();
    const actualDay = (Number(day) === 31) ? lastDay : Math.min(Number(day) || 1, lastDay);
    return `${y}-${String(m).padStart(2, '0')}-${String(actualDay).padStart(2, '0')}`;
}

function applyTheme(themeName) {
    const t = themeName || 'pastel';
    document.documentElement.setAttribute('data-theme', t);
    const input = document.getElementById('cfgTheme');
    if (input) input.value = t;
    document.querySelectorAll('.theme-opt-btn').forEach(btn => {
        const isAct = btn.getAttribute('data-theme-btn') === t;
        btn.className = isAct
            ? 'theme-opt-btn p-3 rounded-xl border-2 border-amber-500 ring-2 ring-amber-200 bg-amber-50/40 text-left transition flex flex-col gap-1.5'
            : 'theme-opt-btn p-3 rounded-xl border-2 border-gray-200 hover:border-gray-300 bg-white text-left transition flex flex-col gap-1.5';
    });
}
function selectThemeOption(themeName) {
    db.config.theme = themeName;
    applyTheme(themeName);
    localStorage.setItem('custom_budget_v2', JSON.stringify(db));
    if (typeof syncDbToCloud === 'function') syncDbToCloud();
}

// 전역 상태
let activeMainTab = 'tab1';
let viewYear = todayObj.getFullYear(), viewMonth = todayObj.getMonth() + 1;
let selectedDateStr = formatYMD(todayObj), txViewMode = 'calendar';
function isDesktopViewport() {
    return typeof window === 'undefined' ? true : window.innerWidth >= 768;
}
let txDayNormalOpen = true;
let txDayAutoTransferOpen = isDesktopViewport();
let txDayPreTransferOpen = false;
function resetTxDayGroupStates() {
    txDayNormalOpen = true;
    txDayAutoTransferOpen = isDesktopViewport();
    txDayPreTransferOpen = false;
}
let txListPreTransferOpen = false;
let cfYear = todayObj.getFullYear(), cfMonth = todayObj.getMonth() + 1;
let cfSelectedDate = formatYMD(todayObj), cfAccountFilter = '전체', cfViewMode = 'calendar';
let cfHideZeroCards = true;
let cfCardListMobileOpen = false;
let selectedCatType = db.txTypes[0] ? db.txTypes[0].name : '지출';
let selectedMainCat = '';
let settingsAssetExpanded = {};
let settingsAssetFilter = 'active'; // 'active' | 'closed' | 'all'
let activeSettingsAssetTab = 'bank'; // 'bank' | 'card' | 'debt'
let pendingRestoreConfirmFn = null;

function saveDb() {
    localStorage.setItem('custom_budget_v2', JSON.stringify(db));
    renderAll();
    if (typeof syncDbToCloud === 'function') syncDbToCloud();
}

function getViewPeriodRange() {
    const startDay = Number(db.config.startDayOfMonth) || 1;
    const lastDayOfViewMonth = new Date(viewYear, viewMonth, 0).getDate();
    if (startDay === 1) {
        return {
            start: `${viewYear}-${String(viewMonth).padStart(2, '0')}-01`,
            end: `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(lastDayOfViewMonth).padStart(2, '0')}`
        };
    }
    const startDate = new Date(viewYear, viewMonth - 1, Math.min(startDay, lastDayOfViewMonth));
    const nextMonthDate = new Date(viewYear, viewMonth, Math.min(startDay, new Date(viewYear, viewMonth + 1, 0).getDate()));
    nextMonthDate.setDate(nextMonthDate.getDate() - 1);
    return { start: formatYMD(startDate), end: formatYMD(nextMonthDate) };
}

function initDropdowns() {
    const fillDays = (elId, includeEndText = false) => {
        const el = document.getElementById(elId);
        if (!el) return;
        el.innerHTML = '';
        for (let d = 1; d <= 31; d++) {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = (includeEndText && d === 31) ? '31일 (말일)' : `${d}일`;
            el.appendChild(opt);
        }
    };
    fillDays('cfgStartDayOfMonth');
    fillDays('cardPayDay');
    fillDays('cardStartDay');
    fillDays('cardEndDay', true);
    fillDays('annivDay');
    document.getElementById('cardPayDay').value = 25;
    document.getElementById('cardStartDay').value = 14;
    document.getElementById('cardEndDay').value = 13;

    const annivMonthSel = document.getElementById('annivMonth');
    annivMonthSel.innerHTML = '';
    for (let m = 1; m <= 12; m++) {
        const opt = document.createElement('option');
        opt.value = m; opt.textContent = `${m}월`;
        annivMonthSel.appendChild(opt);
    }

    const instSel = document.getElementById('txInstallmentMonths');
    instSel.innerHTML = '';
    for (let m = 2; m <= 36; m++) {
        const opt = document.createElement('option');
        opt.value = m; opt.textContent = `${m}개월`;
        if (m === 3) opt.selected = true;
        instSel.appendChild(opt);
    }

    const curYM = formatYM(todayObj.getFullYear(), todayObj.getMonth() + 1);
    const exS = document.getElementById('excelStartYM');
    const exE = document.getElementById('excelEndYM');
    if (exS && !exS.value) exS.value = curYM;
    if (exE && !exE.value) exE.value = curYM;
}

function switchMainTab(tabId) {
    activeMainTab = tabId;
    document.querySelectorAll('.main-tab-btn').forEach(b => {
        b.className = "main-tab-btn title-font py-2 sm:py-2.5 text-sm sm:text-base rounded-xl text-center text-gray-500 transition whitespace-nowrap";
    });
    const activeBtn = document.getElementById('main-' + tabId);
    if (activeBtn) activeBtn.className = "main-tab-btn title-font py-2 sm:py-2.5 text-sm sm:text-base rounded-xl text-center main-tab-active shadow-sm transition whitespace-nowrap";

    ['tab1', 'tab2', 'tab3', 'tab4', 'tab5', 'tab6'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', tabId !== id);
    });

    if (tabId === 'tab1') renderTab1();
    if (tabId === 'tab2') renderTab2();
    if (tabId === 'tab3' && typeof renderTab3 === 'function') renderTab3();
    if (tabId === 'tab4' && typeof renderTab4 === 'function') renderTab4();
    if (tabId === 'tab5' && typeof renderTab5 === 'function') renderTab5();
    if (tabId === 'tab6' && typeof renderCloudBackupList === 'function') renderCloudBackupList();
}

// =========================================================
// 홈 버튼: 저장된 데이터는 유지하고 화면·필터·접힘·입력창만 초기 상태로 복귀
// =========================================================
function goHomeAndResetUI() {
    const authOverlay = document.getElementById('firebaseAuthOverlay');
    if (authOverlay && !authOverlay.classList.contains('hidden')) return;

    const now = new Date();
    const nowY = now.getFullYear();
    const nowM = now.getMonth() + 1;
    const nowStr = formatYMD(now);
    const nowYM = formatYM(nowY, nowM);

    // 1. 열린 팝업 · 상단 사용자 드롭다운 닫기 & 전체 합산 복귀
    closeCustomModal();
    closeEditTypeModal();
    pendingRestoreConfirmFn = null;
    const userMenu = document.getElementById('globalUserDropdownMenu');
    if (userMenu) userMenu.classList.add('hidden');
    selectedGlobalUsers = null;

    // 2. [가계부] 오늘 날짜 · 달력 뷰 · 검색/필터 초기화 · 정기지출 펼침 / 계좌이동·사전이체 접힘 · 입력창 비우기
    viewYear = nowY;
    viewMonth = nowM;
    selectedDateStr = nowStr;
    resetTxDayGroupStates();
    txListPreTransferOpen = false;
    const listTypeEl = document.getElementById('listTypeFilter');
    if (listTypeEl) listTypeEl.value = '전체';
    const listSearchEl = document.getElementById('listSearchInput');
    if (listSearchEl) listSearchEl.value = '';
    switchTxViewMode('calendar');
    const txFormEl = document.getElementById('txForm');
    if (txFormEl) txFormEl.classList.remove('hidden');
    const txMobBtn = document.getElementById('txFormMobileToggleBtn');
    if (txMobBtn) txMobBtn.textContent = '접기 ▲';
    resetTxForm();

    // 3. [결제·출금] 오늘 날짜 · 달력 뷰 · 통장/검색/필터 · 모바일 카드 목록 기본 접힘
    cfYear = nowY;
    cfMonth = nowM;
    cfSelectedDate = nowStr;
    cfAccountFilter = '전체';
    cfHideZeroCards = true;
    cfCardListMobileOpen = false;
    const cfStatusEl = document.getElementById('cfListStatusFilter');
    if (cfStatusEl) cfStatusEl.value = '전체';
    const cfSearchEl = document.getElementById('cfListSearchInput');
    if (cfSearchEl) cfSearchEl.value = '';
    switchCfViewMode('calendar');

    // 4. [정기 지출] 이번 달 · 접힘 상태 · 검색어 · 체크/임시 입력값 · 등록 폼 초기화
    if (typeof atYear !== 'undefined') atYear = nowY;
    if (typeof atMonth !== 'undefined') atMonth = nowM;
    if (typeof atPendingExpandedUsers !== 'undefined') atPendingExpandedUsers = {};
    if (typeof atAppliedExpandedUsers !== 'undefined') atAppliedExpandedUsers = {};
    if (typeof atMasterExpandedUsers !== 'undefined') atMasterExpandedUsers = {};
    if (typeof atSelectedPendingIds !== 'undefined' && atSelectedPendingIds && typeof atSelectedPendingIds.clear === 'function') {
        atSelectedPendingIds.clear();
    }
    if (typeof atExecDrafts !== 'undefined') atExecDrafts = {};
    const atExecSearchEl = document.getElementById('atExecSearchInput');
    if (atExecSearchEl) atExecSearchEl.value = '';
    const atMasterSearchEl = document.getElementById('atMasterSearchInput');
    if (atMasterSearchEl) atMasterSearchEl.value = '';
    if (typeof resetAtForm === 'function') resetAtForm();
    if (typeof toggleAtForm === 'function') toggleAtForm(false);
    closeCollapsibleSection('atMasterSectionBody', 'atMasterCollapseBtn', '목록 펼치기 ▼');
    if (typeof setAtMasterFilter === 'function') setAtMasterFilter('active');

    // 5. [지출 분석] 이번 달 · 월간 · 전체 · 소비 기준 · 소분류 접기
    if (typeof sum3Year !== 'undefined') sum3Year = nowY;
    if (typeof sum3Month !== 'undefined') sum3Month = nowM;
    if (typeof sum3ExpandedCats !== 'undefined') sum3ExpandedCats = {};
    if (typeof sum3TrendMain !== 'undefined') sum3TrendMain = '';
    if (typeof sum3TrendSub !== 'undefined') sum3TrendSub = '전체';
    if (typeof setSum3Mode === 'function') setSum3Mode('month');
    if (typeof setSum3Nature === 'function') setSum3Nature('all');
    if (typeof setSum3Basis === 'function') setSum3Basis('consume');
    if (typeof setSum3InsightTab === 'function') setSum3InsightTab('pace');

    // 6. [자산 현황] 6개월 추이 · 보유자산/부채 아코디언 기본 접힘 · 결산기록 최근 4건 기본
    if (typeof asset5ExpandedBank !== 'undefined') asset5ExpandedBank = {};
    if (typeof asset5ExpandedDebt !== 'undefined') asset5ExpandedDebt = {};
    if (typeof setAsset5TrendSubMode === 'function') setAsset5TrendSubMode('quarter');
    if (typeof setAsset5TrendMode === 'function') setAsset5TrendMode('6m');
    if (typeof setAsset5SnapshotFilter === 'function') setAsset5SnapshotFilter('quarter');

    // 7. [설정] 하위 탭 1번 · 모든 신규 등록 폼/목록/비상 백업/초기화 영역 기본 접힘
    switchSubTab('sub1');
    selectAssetTab('bank');
    settingsAssetFilter = 'active';
    settingsAssetExpanded = {};
    selectedCatType = db.txTypes[0] ? db.txTypes[0].name : '지출';
    selectedMainCat = Object.keys(db.categories[selectedCatType] || {})[0] || '';
    resetBankForm();
    resetCardForm();
    resetDebtForm();
    resetAnnivForm();
    closeCollapsibleSection('bankFormBody', 'bankFormToggleBtn', '+ 신규 등록 ▼');
    closeCollapsibleSection('cardFormBody', 'cardFormToggleBtn', '+ 신규 등록 ▼');
    closeCollapsibleSection('debtFormBody', 'debtFormToggleBtn', '+ 신규 등록 ▼');
    closeCollapsibleSection('annivFormBody', 'annivFormToggleBtn', '+ 신규 등록 ▼');
    closeCollapsibleSection('annivListSectionBody', 'annivListToggleBtn', '목록 펼치기 ▼');
    closeCollapsibleSection('localBackupBody', 'localBackupToggleBtn', '펼치기 ▼');
    closeCollapsibleSection('resetDangerBody', 'resetDangerToggleBtn', '펼치기 ▼');
    closeCollapsibleSection('addTypeFormWrap', 'addTypeToggleBtn', '+ 추가');
    closeCollapsibleSection('addMainCatFormWrap', 'addMainCatToggleBtn', '+ 추가');
    closeCollapsibleSection('addSubCatFormWrap', 'addSubCatToggleBtn', '+ 추가');

    const excelAllRadio = document.querySelector('input[name="excelPeriodType"][value="all"]');
    if (excelAllRadio) {
        excelAllRadio.checked = true;
        toggleExcelRangeBox();
    }
    const exS = document.getElementById('excelStartYM');
    const exE = document.getElementById('excelEndYM');
    if (exS) exS.value = nowYM;
    if (exE) exE.value = nowYM;

    if (typeof fbBackupShowAll !== 'undefined') {
        fbBackupShowAll = false;
        if (typeof drawCloudBackupListFromCache === 'function') drawCloudBackupListFromCache();
    }

    // 8. 메인 [가계부] 탭으로 복귀 & 화면 전체 재렌더링 후 최상단 이동
    switchMainTab('tab1');
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}



 // app 2부 내용 시작

function renderAll() {
    applyTheme(db.config.theme);
    document.title = db.config.appTitle;
    document.getElementById('headerAppTitle').textContent = db.config.appTitle;

    renderGlobalUserDropdown();

    const listTypeSel = document.getElementById('listTypeFilter');
    const prevListType = listTypeSel.value || '전체';
    listTypeSel.innerHTML = `<option value="전체">전체 구분</option>` + db.txTypes.map(t => `<option value="${escHtml(t.name)}">${escHtml(t.name)}</option>`).join('');
    listTypeSel.value = (prevListType === '전체' || db.txTypes.some(t => t.name === prevListType)) ? prevListType : '전체';

    renderAllSettings();
    syncTxFormOptions();
    renderTab1();
    renderTab2();
    if (typeof renderTab3 === 'function') renderTab3();
    if (typeof renderTab4 === 'function') renderTab4();
    if (typeof renderTab5 === 'function') renderTab5();
    applyKoreanInputHints(document);
}

// =========================================================
// [1. 가계부] 로직 (할부 월분할 · 구분/세부 정렬 · 정기지출/사전이체 접이식 묶음)
// =========================================================
// [계좌이동·사전이체] 달력 보라색 숫자 제외 및 접이식 대상 판별
function isCollapsibleTransferTx(t) {
    if (!t) return false;
    if (t.isPreTransfer) return true;
    if (getTypeBehavior(t.type) === 'transfer' && t.catMain === '계좌이동' && !isTxIncludedInExpense(t)) {
        return true;
    }
    return false;
}

// [정기 지출]에서 반영된 본 내역 판별 (사전이체 제외, 고정비 미포함 계좌이동 및 할부 회차 포함)
function isAutoTransferLedgerTx(t) {
    return !!(t && !t.isPreTransfer && (t.fromAutoTransfer || t.autoTransferId));
}

// [가계부] 화면 표시용 메모: 파란 '사전이체' 배지가 붙는 경우 앞의 '[사전이체] ' 문구만 생략 (원본 데이터 유지)
function getDisplayTxMemo(t) {
    const raw = String((t && t.memo) || '');
    if (t && t.isPreTransfer) {
        return raw.replace(/^\[사전이체\]\s*/, '');
    }
    return raw;
}

// [가계부] 동일 날짜 내 정렬: 수입 -> 지출 -> 이체·저축 -> 선불·상품권 / 사용자 -> 대분류 -> 소분류 -> 내용
function getTxBehaviorSortRank(typeName) {
    const b = getTypeBehavior(typeName);
    if (b === 'income') return 0;
    if (b === 'expense') return 1;
    if (b === 'transfer') return 2;
    if (b === 'voucher') return 3;
    return 4;
}

function compareLedgerEntriesInDay(a, b) {
    return (
        (getTxBehaviorSortRank(a.type) - getTxBehaviorSortRank(b.type)) ||
        (getOwnerRank(a.user) - getOwnerRank(b.user)) ||
        compareKorean(a.catMain || '', b.catMain || '') ||
        compareKorean(a.catSub || '', b.catSub || '') ||
        compareKorean(getDisplayTxMemo(a), getDisplayTxMemo(b))
    );
}

function getExpandedTxEntriesForRange(startStr, endStr) {
    const entries = [];
    (db.transactions || []).forEach(t => {
        if (!matchesGlobalUser(t.user)) return;
        if (!t.date) return;

        const b = getTypeBehavior(t.type);
        const months = Number(t.installmentMonths) || 1;
        const totalAmt = Number(t.amount) || 0;

        if (b === 'expense' && months > 1) {
            const [ty, tm, td] = t.date.split('-').map(Number);
            const base = Math.floor(totalAmt / months);
            const rem = totalAmt - (base * months);

            for (let idx = 1; idx <= months; idx++) {
                const dispDate = (idx === 1) ? t.date : makeClampedDate(ty, tm, idx - 1, td);
                if (dispDate >= startStr && dispDate <= endStr) {
                    const dispAmt = (idx === 1) ? (base + rem) : base;
                    entries.push({
                        ...t,
                        displayDate: dispDate,
                        displayAmount: dispAmt,
                        originalDate: t.date,
                        totalAmount: totalAmt,
                        instIndex: idx,
                        instMonths: months,
                        isInstallmentSlice: true
                    });
                }
            }
        } else {
            if (t.date >= startStr && t.date <= endStr) {
                entries.push({
                    ...t,
                    displayDate: t.date,
                    displayAmount: totalAmt,
                    originalDate: t.date,
                    totalAmount: totalAmt,
                    instIndex: 1,
                    instMonths: 1,
                    isInstallmentSlice: false
                });
            }
        }
    });
    return entries;
}

function syncTxFormOptions() {
    const isEditing = !!document.getElementById('editTxId').value;
    const prevUser = document.getElementById('txUser').value;
    const prevType = document.getElementById('txType').value;

    const userSel = document.getElementById('txUser');
    userSel.innerHTML = db.users.map(u => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
    if (!isEditing) userSel.value = db.users.includes(db.config.defaultUser) ? db.config.defaultUser : db.users[0];
    else if (db.users.includes(prevUser)) userSel.value = prevUser;

    const typeSel = document.getElementById('txType');
    typeSel.innerHTML = db.txTypes.map(t => `<option value="${escHtml(t.name)}">${escHtml(t.name)}</option>`).join('');
    if (!isEditing) {
        document.getElementById('txDate').value = selectedDateStr;
        typeSel.value = db.txTypes.some(t => t.name === db.config.defaultType) ? db.config.defaultType : (db.txTypes[0]?.name || '');
    } else if (db.txTypes.some(t => t.name === prevType)) {
        typeSel.value = prevType;
    }
    onTxTypeChange(isEditing);
}

function onTxUserChange() {
    onTxTypeChange(true);
}

function updateTxMemoPlaceholder(behavior) {
    const labelEl = document.getElementById('txMemoLabel');
    const memoEl = document.getElementById('txMemo');
    if (!memoEl) return;
    if (behavior === 'income') {
        if (labelEl) labelEl.textContent = '내용 (수입처)';
        memoEl.placeholder = '예: 월급, 배당금 입금, 중고거래';
    } else if (behavior === 'transfer') {
        if (labelEl) labelEl.textContent = '내용 (이체 사유)';
        memoEl.placeholder = '예: 적금 이체, 주식 매수, 대출 원금 상환';
    } else if (behavior === 'voucher') {
        if (labelEl) labelEl.textContent = '내용 (충전 내역)';
        memoEl.placeholder = '예: 온누리상품권 충전, 지역사랑상품권 충전';
    } else {
        if (labelEl) labelEl.textContent = '내용 (사용처)';
        memoEl.placeholder = '예: 마트 장보기, 점심 식사';
    }
}

function onTxTypeChange(keepSelection = false) {
    const type = document.getElementById('txType').value;
    const selectedUser = document.getElementById('txUser').value;
    const behavior = getTypeBehavior(type);
    const prevMain = document.getElementById('txCatMain').value;
    const prevSub = document.getElementById('txCatSub').value;

    updateTxMemoPlaceholder(behavior);

    const catMainSel = document.getElementById('txCatMain');
    const mains = Object.keys(db.categories[type] || {});
    catMainSel.innerHTML = mains.length ? mains.map(m => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join('') : '<option value="">카테고리 없음</option>';

    if (keepSelection && mains.includes(prevMain)) catMainSel.value = prevMain;
    else if (!keepSelection && type === db.config.defaultType && mains.includes(db.config.defaultCatMain)) catMainSel.value = db.config.defaultCatMain;
    updateTxSubCategories(keepSelection ? prevSub : '');

    const isTransfer = (behavior === 'transfer' || behavior === 'voucher');
    const isExpense = (behavior === 'expense');

    document.getElementById('methodSingleBox').classList.toggle('hidden', isTransfer);
    document.getElementById('methodTransferBox').classList.toggle('hidden', !isTransfer);
    document.getElementById('expenseOptionsBox').classList.toggle('hidden', !isExpense);

    const banksAll = db.assets.filter(a => a.group === 'bank' && a.type !== '실물자산');
    const banksNoVoucher = banksAll.filter(a => a.type !== '선불·상품권');
    const vouchersOnly = banksAll.filter(a => a.type === '선불·상품권');
    const cards = db.assets.filter(a => a.group === 'card');
    const minusAccounts = db.assets.filter(a => a.group === 'debt' && a.type === '마이너스통장');
    const generalLoans = db.assets.filter(a => a.group === 'debt' && a.type === '일반대출');

    const editTxId = document.getElementById('editTxId')?.value || '';
    const editingTx = editTxId ? (db.transactions || []).find(t => t.id === editTxId) : null;
    const allowMethodIds = editingTx && editingTx.method ? [resolveToAssetId(editingTx.method)] : [];
    const allowTargetIds = editingTx && editingTx.targetAsset ? [resolveToAssetId(editingTx.targetAsset)] : [];

    if (isTransfer) {
        const fromSel = document.getElementById('txFromAccount');
        const toSel = document.getElementById('txToAccount');
        const prevFrom = fromSel.value, prevTo = toSel.value;
        const fromList = sortAssetsForUser(filterAssetsForSelect([...banksNoVoucher, ...minusAccounts], allowMethodIds), selectedUser);
        const toList = sortAssetsForUser(filterAssetsForSelect((behavior === 'voucher') ? vouchersOnly : [...banksNoVoucher, ...minusAccounts, ...generalLoans], allowTargetIds), selectedUser);

        document.getElementById('txToAccountLabel').textContent = (behavior === 'voucher') ? '입금 자산 (충전할 선불·상품권)' : '입금 자산 (통장·적금·투자·대출)';
        fromSel.innerHTML = fromList.length ? fromList.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') : '<option value="">등록된 출금 계좌 없음</option>';
        toSel.innerHTML = toList.length ? toList.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') : '<option value="">등록된 입금 자산 없음</option>';

        if (keepSelection && prevFrom && fromList.some(a => a.id === prevFrom)) fromSel.value = prevFrom;
        if (keepSelection && prevTo && toList.some(a => a.id === prevTo)) toSel.value = prevTo;
    } else {
        const methodSel = document.getElementById('txMethod');
        const prevMethod = methodSel.value;
        document.getElementById('txMethodLabel').textContent = isExpense ? '결제수단' : '입금 계좌 / 자산';
        const list = sortAssetsForUser(filterAssetsForSelect(isExpense ? [...cards, ...banksAll, ...minusAccounts] : [...banksAll, ...minusAccounts], allowMethodIds), selectedUser);
        methodSel.innerHTML = list.length ? list.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('') : '<option value="">등록된 자산 없음</option>';
        if (keepSelection && prevMethod && list.some(a => a.id === prevMethod)) methodSel.value = prevMethod;
        onTxMethodChange();
    }
}

function updateTxSubCategories(preselect = '') {
    const type = document.getElementById('txType').value;
    const main = document.getElementById('txCatMain').value;
    const subSel = document.getElementById('txCatSub');
    const subs = (db.categories[type] && db.categories[type][main]) || [];
    subSel.innerHTML = '<option value="">(선택 안 함)</option>' + subs.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    if (preselect && subs.includes(preselect)) subSel.value = preselect;
}

function onTxMethodChange() {
    if (getTypeBehavior(document.getElementById('txType').value) !== 'expense') return;
    const asset = findAsset(document.getElementById('txMethod').value);
    const isCredit = asset && asset.type === '신용카드';
    const box = document.getElementById('expenseOptionsBox');
    const check = document.getElementById('txIsInstallment');
    if (!isCredit) { box.classList.add('hidden'); check.checked = false; toggleInstallmentMonths(false); }
    else box.classList.remove('hidden');
}

function toggleInstallmentMonths(checked) {
    document.getElementById('installmentMonthsBox').classList.toggle('hidden', !checked);
}

function handleTxSubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('editTxId').value;
    const date = document.getElementById('txDate').value;
    const user = document.getElementById('txUser').value;
    const type = document.getElementById('txType').value;
    const behavior = getTypeBehavior(type);
    const catMain = document.getElementById('txCatMain').value;
    const catSub = document.getElementById('txCatSub').value;
    const memo = document.getElementById('txMemo').value.trim();
    const amount = parseCommaNumber(document.getElementById('txAmount').value);
    const isTransfer = (behavior === 'transfer' || behavior === 'voucher');

    if (amount <= 0) return alert('금액은 1원 이상 입력해 주세요.');
    let method = '', targetAsset = '';
    if (isTransfer) {
        method = document.getElementById('txFromAccount').value;
        targetAsset = document.getElementById('txToAccount').value;
        if (!method || !targetAsset) return alert('출금 계좌와 입금 자산을 모두 선택해 주세요.');
        if (method === targetAsset) return alert('출금 계좌와 입금 자산은 서로 다르게 선택해 주세요.');
    } else {
        method = document.getElementById('txMethod').value;
        if (!method) return alert('결제수단 또는 입금 계좌를 선택해 주세요.');
    }

    const asset = findAsset(method);
    const isInstallment = behavior === 'expense' && asset && asset.type === '신용카드' && document.getElementById('txIsInstallment').checked;
    const installmentMonths = isInstallment ? Number(document.getElementById('txInstallmentMonths').value) : 1;

    if (editId) {
        const target = db.transactions.find(t => t.id === editId);
        if (target) {
            if (target.date !== date || resolveToAssetId(target.method) !== resolveToAssetId(method)) {
                delete target.billingYMOverride;
            }
            Object.assign(target, { date, user, type, catMain, catSub, method, targetAsset, memo, amount, installmentMonths });
        }
    } else {
        db.transactions.push({ id: 'TX_' + Date.now(), date, user, type, catMain, catSub, method, targetAsset, memo, amount, installmentMonths });
    }
    selectedDateStr = date;
    resetTxForm();
    saveDb();
}

function startEditTx(id) {
    const t = db.transactions.find(x => x.id === id);
    if (!t) return;
    const txFormEl = document.getElementById('txForm');
    if (txFormEl && txFormEl.classList.contains('hidden')) {
        txFormEl.classList.remove('hidden');
        const txMobBtn = document.getElementById('txFormMobileToggleBtn');
        if (txMobBtn) txMobBtn.textContent = '접기 ▲';
    }

    const behavior = getTypeBehavior(t.type);
    const months = Number(t.installmentMonths) || 1;
    document.getElementById('editTxId').value = t.id;
    document.getElementById('txFormTitle').textContent = months > 1 ? '할부 원본 내역 수정 중' : '내역 수정 중';
    document.getElementById('txSubmitBtn').textContent = '수정 내용 저장';
    document.getElementById('txCancelEditBtn').classList.remove('hidden');
    document.getElementById('txDate').value = t.date;
    document.getElementById('txUser').value = t.user;
    document.getElementById('txType').value = t.type;
    onTxTypeChange(false);
    document.getElementById('txCatMain').value = t.catMain;
    updateTxSubCategories(t.catSub);
    if (behavior === 'transfer' || behavior === 'voucher') {
        document.getElementById('txFromAccount').value = resolveToAssetId(t.method);
        document.getElementById('txToAccount').value = resolveToAssetId(t.targetAsset);
    } else {
        document.getElementById('txMethod').value = resolveToAssetId(t.method);
        onTxMethodChange();
    }
    document.getElementById('txMemo').value = t.memo;
    document.getElementById('txAmount').value = formatNumberToInput(t.amount);
    document.getElementById('txIsInstallment').checked = months > 1;
    toggleInstallmentMonths(months > 1);
    if (months > 1) document.getElementById('txInstallmentMonths').value = months;
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetTxForm() {
    document.getElementById('editTxId').value = '';
    document.getElementById('txFormTitle').textContent = '내역 입력';
    document.getElementById('txSubmitBtn').textContent = '내역 저장하기';
    document.getElementById('txCancelEditBtn').classList.add('hidden');
    document.getElementById('txMemo').value = '';
    document.getElementById('txAmount').value = '';
    document.getElementById('txIsInstallment').checked = false;
    toggleInstallmentMonths(false);
    const instSel = document.getElementById('txInstallmentMonths');
    if (instSel) instSel.value = '3';
    syncTxFormOptions();
}

function deleteTx(id) {
    const t = db.transactions.find(x => x.id === id);
    if (!t) return;
    const months = Number(t.installmentMonths) || 1;

    // 1. 사전 계좌이동 내역 단독 삭제 시 안내 (신용카드 / 정기 지출 분기)
    if (t.isPreTransfer) {
        if (t.preTransferCardId) {
            const kindTxt = t.preTransferKind === 'card_prepay'
                ? '신용카드 선결제'
                : (t.preTransferKind === 'card_revolving' ? '신용카드 리볼빙 상환' : '신용카드 결제 대금');
            const extraNote = (t.preTransferKind === 'card_bill' || !t.preTransferKind)
                ? '\n\n삭제하면 [결제·출금]의 사전이체 완료 표시도 해제됩니다.'
                : '';
            const msg = `'${t.memo}' (${t.date} · ${Number(t.amount).toLocaleString()}원)은(는) ${kindTxt}과 연결된 사전 계좌이동 내역입니다.${extraNote}\n이 이체 내역만 삭제하시겠습니까?`;
            if (confirm(msg)) {
                db.transactions = db.transactions.filter(x => x.id !== id);
                if (document.getElementById('editTxId').value === id) resetTxForm();
                saveDb();
            }
            return;
        }

        const linkedMain = db.transactions.find(x =>
            (t.linkedAutoMainTxId && x.id === t.linkedAutoMainTxId) ||
            x.linkedPreTransferTxId === t.id ||
            (t.preTransferAutoId && t.preTransferYM && !x.isPreTransfer && x.autoTransferId === t.preTransferAutoId && x.autoTransferYM === t.preTransferYM)
        );
        const targetLabel = t.preTransferForName || (linkedMain ? linkedMain.memo : '정기 지출');
        const msg = linkedMain
            ? `'${t.memo}' (${Number(t.amount).toLocaleString()}원)은(는) 정기 지출(${targetLabel})과 연결된 사전 계좌이동 내역입니다.\n\n이 이체 내역만 삭제하시겠습니까?\n(본 정기 지출 내역은 그대로 유지됩니다.)`
            : `'${t.memo}' (${t.date} · ${Number(t.amount).toLocaleString()}원)은(는) [정기 지출]에서 미리 반영된 사전 계좌이동 내역입니다.\n\n삭제하면 [정기 지출]의 '사전이체 완료' 상태도 취소됩니다.\n삭제하시겠습니까?`;
        if (confirm(msg)) {
            db.transactions = db.transactions.filter(x => x.id !== id);
            if (linkedMain) linkedMain.linkedPreTransferTxId = '';
            if (document.getElementById('editTxId').value === id) resetTxForm();
            saveDb();
        }
        return;
    }

    // 2. 카드 정산·리볼빙 상환과 연결된 자동 이자·차액 내역 단독 삭제 시 안내
    if (t.linkedCardEventId) {
        const linkedEv = db.cardEvents.find(e => e.id === t.linkedCardEventId);
        if (linkedEv) {
            const evLabel = linkedEv.type === 'revolving_repay' ? '리볼빙 상환' : '카드 결제 대금 정산';
            const msg = `'${t.memo}' (${Number(t.amount).toLocaleString()}원)은(는) ${evLabel} 시 자동 기록된 이자·차액 내역입니다.\n\n이 내역만 삭제해도 상환 원금 및 정산 기록은 유지됩니다.\n삭제하시겠습니까?`;
            if (confirm(msg)) {
                db.transactions = db.transactions.filter(x => x.id !== id);
                if (linkedEv.autoTxId === id) linkedEv.autoTxId = null;
                if (document.getElementById('editTxId').value === id) resetTxForm();
                saveDb();
            }
            return;
        }
    }

    // 3. [정기 지출]에서 반영된 본 내역 삭제 시: 미반영 복귀 + 연결된 사전 계좌이동 동시 삭제 안내
    if (t.fromAutoTransfer || t.autoTransferId) {
        const preTx = db.transactions.find(x =>
            (t.linkedPreTransferTxId && x.id === t.linkedPreTransferTxId) ||
            x.linkedAutoMainTxId === t.id ||
            (x.isPreTransfer && t.autoTransferId && t.autoTransferYM && x.preTransferAutoId === t.autoTransferId && x.preTransferYM === t.autoTransferYM)
        );
        let msg = months > 1
            ? `'${t.memo}' (${months}개월 할부 · 총 ${Number(t.amount).toLocaleString()}원)은(는) [정기 지출]에서 반영된 항목입니다.\n\n삭제하면 모든 할부 회차가 지워지고 [정기 지출]의 미반영 목록으로 돌아갑니다.`
            : `'${t.memo}' (${Number(t.amount).toLocaleString()}원)은(는) [정기 지출]에서 반영된 항목입니다.\n\n삭제하면 [정기 지출]의 미반영 목록으로 돌아갑니다.`;
        if (preTx) {
            msg += `\n연결된 사전 계좌이동('${preTx.memo}') 내역도 함께 삭제됩니다.`;
        }
        msg += '\n\n삭제하시겠습니까?';

        if (confirm(msg)) {
            db.transactions = db.transactions.filter(x =>
                x.id !== id &&
                (!preTx || x.id !== preTx.id) &&
                x.linkedAutoMainTxId !== id
            );
            db.cardEvents = db.cardEvents.filter(e => e.txId !== id);
            const curEditId = document.getElementById('editTxId').value;
            if (curEditId === id || (preTx && curEditId === preTx.id)) resetTxForm();
            saveDb();
        }
        return;
    }

    // 3-2. 예·적금 만기/중도해지 자동 생성 내역 단독 삭제 시 안내
    if (t.linkedSavingClosureAssetId) {
        const savAsset = findAsset(t.linkedSavingClosureAssetId);
        if (savAsset && savAsset.closureRecord) {
            const kindTxt = savAsset.closureRecord.kind === 'early_cancel' ? '중도 해지' : '만기 수령';
            const msg = `'${t.memo}' (${Number(t.amount).toLocaleString()}원)은(는) [${savAsset.name}] ${kindTxt} 처리 시 자동 기록된 내역입니다.

전체 만기·해지를 되돌리려면 [자산 현황 → 만기·해지 이력]에서 [원복] 버튼을 사용해 주세요.
이 거래 내역 1건만 단독 삭제하시겠습니까?`;
            if (confirm(msg)) {
                db.transactions = db.transactions.filter(x => x.id !== id);
                if (savAsset.closureRecord.principalTxId === id) savAsset.closureRecord.principalTxId = '';
                if (savAsset.closureRecord.interestTxId === id) savAsset.closureRecord.interestTxId = '';
                if (document.getElementById('editTxId').value === id) resetTxForm();
                saveDb();
            }
            return;
        }
    }

    // 4. 일반 가계부 내역 삭제
    const msg = months > 1
        ? `'${t.memo}' (${months}개월 할부 · 총 ${Number(t.amount).toLocaleString()}원, 원결제일 ${t.date}) 원본 내역과 모든 할부 회차를 삭제하시겠습니까?`
        : `'${t.memo}' (${Number(t.amount).toLocaleString()}원) 내역을 삭제하시겠습니까?`;
    if (confirm(msg)) {
        db.transactions = db.transactions.filter(x => x.id !== id);
        db.cardEvents = db.cardEvents.filter(e => e.txId !== id);
        if (document.getElementById('editTxId').value === id) resetTxForm();
        saveDb();
    }
}

function getFilteredPeriodEntries() {
    const { start, end } = getViewPeriodRange();
    return getExpandedTxEntriesForRange(start, end);
}

function renderTab1() {
    const period = getViewPeriodRange();
    const entries = getFilteredPeriodEntries();
    let totalIn = 0, totalOut = 0, totalVoucher = 0;

    entries.forEach(t => {
        const amt = Number(t.displayAmount) || 0, b = getTypeBehavior(t.type);
        if (b === 'income') {
            totalIn += amt;
        } else if (b === 'expense' || isTxIncludedInExpense(t)) {
            totalOut += amt;
        }
        if (b === 'voucher') {
            totalVoucher += amt;
        }
    });

    document.getElementById('sumIncome').textContent = `+${totalIn.toLocaleString()}원`;
    document.getElementById('sumExpense').textContent = `-${totalOut.toLocaleString()}원`;
    const bal = totalIn - totalOut, balEl = document.getElementById('sumBalance');
    balEl.textContent = `${bal >= 0 ? '+' : ''}${bal.toLocaleString()}원`;
    balEl.className = `text-lg sm:text-xl font-bold mt-0.5 ${bal >= 0 ? 'text-gray-800' : 'text-rose-600'}`;
    document.getElementById('sumTransferInfo').textContent = `상품권충전 ${totalVoucher.toLocaleString()}원`;
    document.getElementById('calendarTitle').textContent = `${viewYear}년 ${viewMonth}월`;
    document.getElementById('calendarRangeLabel').textContent = Number(db.config.startDayOfMonth) > 1 ? `${period.start} ~ ${period.end}` : '';
    renderCalendarView(period, entries);
    renderListView(entries);
}

function changeViewMonth(delta) {
    const next = addMonthToYM(viewYear, viewMonth, delta);
    viewYear = next.y; viewMonth = next.m;
    selectedDateStr = getViewPeriodRange().start;
    resetTxDayGroupStates();
    txListPreTransferOpen = false;
    if (!document.getElementById('editTxId').value) document.getElementById('txDate').value = selectedDateStr;
    renderTab1();
}
function goToday() {
    const now = new Date();
    viewYear = now.getFullYear(); viewMonth = now.getMonth() + 1; selectedDateStr = formatYMD(now);
    resetTxDayGroupStates();
    txListPreTransferOpen = false;
    if (!document.getElementById('editTxId').value) document.getElementById('txDate').value = selectedDateStr;
    renderTab1();
}
function switchTxViewMode(mode) {
    txViewMode = mode;
    document.getElementById('calendarViewContainer').classList.toggle('hidden', mode !== 'calendar');
    document.getElementById('listViewContainer').classList.toggle('hidden', mode !== 'list');
    document.getElementById('viewModeCal').className = mode === 'calendar' ? "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg bg-white text-gray-800 shadow-sm whitespace-nowrap" : "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg text-gray-500 whitespace-nowrap";
    document.getElementById('viewModeList').className = mode === 'list' ? "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg bg-white text-gray-800 shadow-sm whitespace-nowrap" : "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg text-gray-500 whitespace-nowrap";
}

function renderSpecialBadgesHtml(dateStr) {
    const { hols, annivs } = getDaySpecialInfo(dateStr);
    let html = '';
    hols.forEach(h => { html += `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">${escHtml(h)}</span>`; });
    annivs.forEach(a => {
        const sub = a.calType === 'lunar' ? ` (음 ${a.month}.${a.day})` : '';
        html += `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold">${escHtml(a.name)}${sub}</span>`;
    });
    return html;
}

function renderCalendarView(period, periodEntries) {
    const startDow = Number(db.config.startDayOfWeek) || 0;
    const daysSun = [
        { label: '일', cls: 'text-rose-500' }, { label: '월', cls: '' }, { label: '화', cls: '' },
        { label: '수', cls: '' }, { label: '목', cls: '' }, { label: '금', cls: '' }, { label: '토', cls: 'text-blue-500' }
    ];
    const orderedDays = startDow === 1 ? [...daysSun.slice(1), daysSun[0]] : daysSun;
    document.getElementById('calendarWeekdays').innerHTML = orderedDays.map(d => `<div class="${d.cls}">${d.label}</div>`).join('');

    const pendingDues = getSpecificPendingDueListForRange(period.start, period.end);
    renderSpecificDueBanner('tab1SpecificDueBanner', pendingDues, viewYear, viewMonth);
    const dueByDate = {};
    pendingDues.forEach(it => {
        if (!dueByDate[it.date]) dueByDate[it.date] = [];
        dueByDate[it.date].push(it);
    });

    const dayMap = {};
    periodEntries.forEach(t => {
        const dKey = t.displayDate;
        if (!dayMap[dKey]) dayMap[dKey] = { in: 0, out: 0, tr: 0 };
        const amt = Number(t.displayAmount) || 0, b = getTypeBehavior(t.type);
        if (b === 'income') dayMap[dKey].in += amt;
        else if (b === 'expense') dayMap[dKey].out += amt;
        else if (!isCollapsibleTransferTx(t)) dayMap[dKey].tr += amt; // 달력 보라색 숫자에서 계좌이동·사전이체 제외 (고정비 포함 건은 유지)
    });

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';
    const [sy, sm, sd] = period.start.split('-').map(Number);
    const [ey, em, ed] = period.end.split('-').map(Number);
    const cur = new Date(sy, sm - 1, sd), end = new Date(ey, em - 1, ed);
    for (let i = 0; i < (cur.getDay() - startDow + 7) % 7; i++) grid.appendChild(document.createElement('div'));

    const todayStr = formatYMD(new Date()), isCustomStart = Number(db.config.startDayOfMonth) > 1;
    while (cur <= end) {
        const dStr = formatYMD(cur), dayNum = cur.getDate(), monthNum = cur.getMonth() + 1, dow = cur.getDay();
        const info = dayMap[dStr], { hols, annivs } = getDaySpecialInfo(dStr), dues = dueByDate[dStr] || [];
        const isHoliday = hols.length > 0, isSelected = (dStr === selectedDateStr), isToday = (dStr === todayStr);
        const cell = document.createElement('div');
        cell.onclick = () => selectCalendarDate(dStr);
        cell.className = `p-1.5 rounded-xl border min-h-[86px] flex flex-col justify-between cursor-pointer transition ${
            isSelected ? 'bg-amber-100/80 border-amber-400 ring-2 ring-amber-300' : 'bg-white border-gray-100 hover:border-amber-300 hover:bg-amber-50/30'
        }`;
        const dayLabel = (isCustomStart && (dayNum === 1 || dStr === period.start)) ? `${monthNum}/${dayNum}` : `${dayNum}`;
        const dayColor = (dow === 0 || isHoliday) ? 'text-rose-500' : (dow === 6 ? 'text-blue-500' : 'text-gray-700');
        cell.innerHTML = `
            <div>
                <div class="flex justify-between items-center gap-1">
                    <span class="text-[11px] font-bold ${dayColor} shrink-0">${dayLabel}</span>
                    ${isToday ? '<span class="text-[9px] bg-amber-400 text-gray-900 px-1 rounded font-bold shrink-0">오늘</span>' : ''}
                    ${!isToday && isHoliday ? `<span class="text-[9px] text-rose-500 font-medium truncate">${escHtml(hols[0])}</span>` : ''}
                </div>
                ${isToday && isHoliday ? `<div class="text-[9px] text-rose-500 font-medium truncate leading-tight">${escHtml(hols[0])}</div>` : ''}
                ${annivs.length > 0 ? `<div class="mt-0.5 text-[9px] bg-pink-50 text-pink-700 px-1 rounded font-bold truncate">${escHtml(annivs.map(a => a.name).join(', '))}</div>` : ''}
                ${dues.length > 0 ? `<div class="mt-0.5 text-[9px] bg-orange-50 text-orange-700 px-1 rounded font-bold truncate">납부: ${escHtml(dues.map(d => d.name).join(', '))}</div>` : ''}
            </div>
            <div class="space-y-0.5 text-right leading-tight mt-1">
                ${info && info.in > 0 ? `<div class="text-[10px] text-blue-600 font-bold truncate">+${info.in.toLocaleString()}</div>` : ''}
                ${info && info.out > 0 ? `<div class="text-[10px] text-rose-500 font-bold truncate">-${info.out.toLocaleString()}</div>` : ''}
                ${info && info.tr > 0 ? `<div class="text-[10px] text-purple-600 font-bold truncate">${info.tr.toLocaleString()}</div>` : ''}
            </div>`;
        grid.appendChild(cell);
        cur.setDate(cur.getDate() + 1);
    }
    renderSelectedDayPanel(dueByDate[selectedDateStr] || []);
}

function selectCalendarDate(dateStr) {
    selectedDateStr = dateStr;
    resetTxDayGroupStates();
    if (!document.getElementById('editTxId').value) document.getElementById('txDate').value = dateStr;
    renderTab1();
}

function toggleTxDayNormal() {
    txDayNormalOpen = !txDayNormalOpen;
    renderTab1();
}

function toggleTxDayAutoTransfer() {
    txDayAutoTransferOpen = !txDayAutoTransferOpen;
    renderTab1();
}

function toggleTxDayPreTransfer() {
    txDayPreTransferOpen = !txDayPreTransferOpen;
    renderTab1();
}

function buildSelectedDayTxCardHtml(t) {
    const b = getTypeBehavior(t.type), isTr = (b === 'transfer' || b === 'voucher');
    const isIncTransfer = isTr && isTxIncludedInExpense(t);
    const amtColor = b === 'income' ? 'text-blue-600' : (b === 'expense' ? 'text-rose-500' : 'text-purple-600');
    const sign = b === 'income' ? '+' : (b === 'expense' ? '-' : '');
    const instBadge = t.isInstallmentSlice
        ? `<span class="px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold text-[10px]">${t.instIndex}/${t.instMonths}회차</span>`
        : '';
    const autoBadge = t.fromAutoTransfer ? `<span class="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold text-[10px]">정기</span>` : '';
    const preBadge = t.isPreTransfer ? `<span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">사전이체</span>` : '';
    const incBadge = isIncTransfer ? `<span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold text-[10px]">고정비 포함</span>` : '';
    const methodDisplayHtml = isTr ? `${getAssetLabelHtml(t.method)} → ${getAssetLabelHtml(t.targetAsset)}` : getAssetLabelHtml(t.method);
    const instSub = t.isInstallmentSlice
        ? ` · 총 ${t.totalAmount.toLocaleString()}원${t.instIndex > 1 ? ` (원결제 ${t.originalDate})` : ''}`
        : '';
    const borderCls = isAutoTransferLedgerTx(t)
        ? 'border-emerald-100'
        : (isCollapsibleTransferTx(t) ? 'border-blue-100' : 'border-rose-100');

    return `
        <div class="bg-white p-3 rounded-xl border ${borderCls} flex flex-wrap justify-between items-center gap-2 text-xs">
            <div class="space-y-0.5">
                <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold text-[10px]">${escHtml(t.user)}</span>
                    <span class="inline-flex items-center flex-wrap">${formatCatPathHtml(t.catMain, t.catSub, 'font-bold text-amber-900', 'font-medium text-gray-600')}</span>
                    ${autoBadge}${preBadge}${incBadge}${instBadge}<span class="text-gray-800">${escHtml(getDisplayTxMemo(t))}</span>
                </div>
                <div class="text-[11px] text-gray-400">${escHtml(t.type)} | ${methodDisplayHtml}${instSub}</div>
            </div>
            <div class="flex items-center gap-2 ml-auto">
                <span class="font-bold text-sm ${amtColor}">${sign}${Number(t.displayAmount).toLocaleString()}원</span>
                <button onclick="startEditTx('${t.id}')" class="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-bold text-[11px]">수정</button>
                <button onclick="deleteTx('${t.id}')" class="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-bold text-[11px]">삭제</button>
            </div>
        </div>`;
}

function renderSelectedDayPanel(dayDues = []) {
    document.getElementById('selectedDayTitle').textContent = `${selectedDateStr} 상세 내역`;
    document.getElementById('selectedDayBadges').innerHTML = renderSpecialBadgesHtml(selectedDateStr);
    const dayEntries = getExpandedTxEntriesForRange(selectedDateStr, selectedDateStr);
    const autoEntries = dayEntries.filter(t => isAutoTransferLedgerTx(t)).sort(compareLedgerEntriesInDay);
    const preEntries = dayEntries.filter(t => !isAutoTransferLedgerTx(t) && isCollapsibleTransferTx(t)).sort(compareLedgerEntriesInDay);
    const normalEntries = dayEntries.filter(t => !isAutoTransferLedgerTx(t) && !isCollapsibleTransferTx(t)).sort(compareLedgerEntriesInDay);
    const [sy, sm] = selectedDateStr.split('-').map(Number);

    const countParts = [];
    if (normalEntries.length > 0 || (autoEntries.length === 0 && preEntries.length === 0 && dayDues.length === 0)) {
        countParts.push(`일반내역 ${normalEntries.length}건`);
    }
    if (autoEntries.length > 0) countParts.push(`정기지출 ${autoEntries.length}건`);
    if (preEntries.length > 0) countParts.push(`계좌이동·사전이체 ${preEntries.length}건`);
    if (dayDues.length > 0) countParts.push(`납부예정 ${dayDues.length}건`);
    document.getElementById('selectedDayCount').textContent = countParts.join(' · ');

    const listEl = document.getElementById('selectedDayList');
    if (dayEntries.length === 0 && dayDues.length === 0) {
        listEl.innerHTML = `<div class="text-xs text-gray-400 py-3 text-center bg-white rounded-xl border border-amber-100">이 날짜에 등록된 내역이 없습니다.</div>`;
        return;
    }

    const dueHtml = renderPendingDueCardsHtml(dayDues, sy, sm);

    let normalHtml = '';
    if (normalEntries.length > 0) {
        let incCnt = 0, incSum = 0, expCnt = 0, expSum = 0, savCnt = 0, savSum = 0;
        normalEntries.forEach(t => {
            const b = getTypeBehavior(t.type);
            const amt = Number(t.displayAmount) || 0;
            if (b === 'income') { incCnt++; incSum += amt; }
            else if (b === 'expense') { expCnt++; expSum += amt; }
            else { savCnt++; savSum += amt; }
        });
        const normalSummaryParts = [];
        if (incCnt > 0) normalSummaryParts.push(`<span class="text-blue-700 font-bold whitespace-nowrap">수입 ${incCnt}건 합계 ${incSum.toLocaleString()}원</span>`);
        if (expCnt > 0) normalSummaryParts.push(`<span class="text-rose-700 font-bold whitespace-nowrap">지출 ${expCnt}건 합계 ${expSum.toLocaleString()}원</span>`);
        if (savCnt > 0) normalSummaryParts.push(`<span class="text-purple-700 font-bold whitespace-nowrap">저축·충전 ${savCnt}건 합계 ${savSum.toLocaleString()}원</span>`);

        normalHtml = `
            <div class="bg-rose-50/60 rounded-xl border border-rose-200 overflow-hidden">
                <div onclick="toggleTxDayNormal()" class="px-3 py-2 flex justify-between items-center gap-2 cursor-pointer hover:bg-rose-50 select-none text-xs">
                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap text-[11px]">
                        <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px] shrink-0">일반내역</span>
                        ${normalSummaryParts.join('<span class="text-gray-400">·</span>')}
                    </div>
                    <span class="text-[11px] text-rose-700 font-bold whitespace-nowrap shrink-0">${txDayNormalOpen ? '접기 ▲' : '펼치기 ▼'}</span>
                </div>
                ${txDayNormalOpen ? `<div class="border-t border-rose-200 p-2 space-y-1.5 bg-white/70">${normalEntries.map(buildSelectedDayTxCardHtml).join('')}</div>` : ''}
            </div>`;
    }

    let autoSectionHtml = '';
    if (autoEntries.length > 0) {
        const autoSum = autoEntries.reduce((s, t) => s + (Number(t.displayAmount) || 0), 0);
        const autoTrEntries = autoEntries.filter(t => {
            const b = getTypeBehavior(t.type);
            return b === 'transfer' || b === 'voucher';
        });
        const autoTrSum = autoTrEntries.reduce((s, t) => s + (Number(t.displayAmount) || 0), 0);
        const autoTrNote = autoTrEntries.length > 0
            ? `<span class="text-[10px] text-emerald-700 font-medium">(이체·저축 ${autoTrEntries.length}건, ${autoTrSum.toLocaleString()}원 포함)</span>`
            : '';

        autoSectionHtml = `
            <div class="bg-emerald-50/60 rounded-xl border border-emerald-200 overflow-hidden">
                <div onclick="toggleTxDayAutoTransfer()" class="px-3 py-2 flex justify-between items-center gap-2 cursor-pointer hover:bg-emerald-50 select-none text-xs">
                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] shrink-0">정기지출</span>
                        <span class="font-bold text-emerald-900 whitespace-nowrap">${autoEntries.length}건</span>
                        <span class="text-[11px] text-emerald-700 font-bold whitespace-nowrap">· 합계 ${autoSum.toLocaleString()}원</span>
                        ${autoTrNote}
                    </div>
                    <span class="text-[11px] text-emerald-700 font-bold whitespace-nowrap shrink-0">${txDayAutoTransferOpen ? '접기 ▲' : '펼치기 ▼'}</span>
                </div>
                ${txDayAutoTransferOpen ? `<div class="border-t border-emerald-200 p-2 space-y-1.5 bg-white/70">${autoEntries.map(buildSelectedDayTxCardHtml).join('')}</div>` : ''}
            </div>`;
    }

    let preSectionHtml = '';
    if (preEntries.length > 0) {
        const preSum = preEntries.reduce((s, t) => s + (Number(t.displayAmount) || 0), 0);
        preSectionHtml = `
            <div class="bg-blue-50/60 rounded-xl border border-blue-200 overflow-hidden">
                <div onclick="toggleTxDayPreTransfer()" class="px-3 py-2 flex justify-between items-center gap-2 cursor-pointer hover:bg-blue-50 select-none text-xs">
                    <div class="flex items-center gap-1.5 min-w-0">
                        <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">계좌이동·사전이체</span>
                        <span class="font-bold text-blue-900 whitespace-nowrap">${preEntries.length}건</span>
                        <span class="text-[11px] text-blue-700 font-bold truncate">· 합계 ${preSum.toLocaleString()}원</span>
                    </div>
                    <span class="text-[11px] text-blue-700 font-bold whitespace-nowrap shrink-0">${txDayPreTransferOpen ? '접기 ▲' : '펼치기 ▼'}</span>
                </div>
                ${txDayPreTransferOpen ? `<div class="border-t border-blue-200 p-2 space-y-1.5 bg-white/70">${preEntries.map(buildSelectedDayTxCardHtml).join('')}</div>` : ''}
            </div>`;
    }

    listEl.innerHTML = dueHtml + normalHtml + autoSectionHtml + preSectionHtml;
}

function toggleTxListPreTransfer() {
    const keyword = (document.getElementById('listSearchInput')?.value || '').trim();
    if (keyword) return;
    txListPreTransferOpen = !txListPreTransferOpen;
    renderListView();
}

function buildTxListTableRowHtml(t, isPreRow = false) {
    const b = getTypeBehavior(t.type), isTr = (b === 'transfer' || b === 'voucher');
    const isIncTransfer = isTr && isTxIncludedInExpense(t);
    const amtColor = b === 'income' ? 'text-blue-600' : (b === 'expense' ? 'text-rose-500' : 'text-purple-600');
    const sign = b === 'income' ? '+' : (b === 'expense' ? '-' : '');
    const instBadge = t.isInstallmentSlice
        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold mr-1 whitespace-nowrap">${t.instIndex}/${t.instMonths}회차</span>`
        : '';
    const autoBadge = t.fromAutoTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold mr-1 whitespace-nowrap">정기</span>` : '';
    const preBadge = t.isPreTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold mr-1 whitespace-nowrap">사전이체</span>` : '';
    const incBadge = isIncTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold mr-1 whitespace-nowrap">고정비</span>` : '';
    const shortDate = t.displayDate ? t.displayDate.slice(2).replace(/-/g, '.') : '';

    const methodText = isTr
        ? `${getAssetLabel(t.method)} → ${getAssetLabel(t.targetAsset)}`
        : getAssetLabel(t.method);
    const methodHtml = isTr
        ? `${getAssetLabelHtml(t.method)} → ${getAssetLabelHtml(t.targetAsset)}`
        : getAssetLabelHtml(t.method);

    const catMethodHtml = `
        <div class="flex items-center gap-1 flex-wrap">
            <span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold shrink-0">${escHtml(t.type)}</span>
            <span class="inline-flex items-center flex-wrap">${formatCatPathHtml(t.catMain, t.catSub, 'font-bold text-gray-800', 'font-normal text-gray-500')}</span>
        </div>
        <div class="text-[10px] ${isTr ? 'text-purple-600' : 'text-gray-500'} mt-0.5 truncate max-w-[180px]" title="${escHtml(methodText)}">${methodHtml}</div>`;

    const instHint = t.isInstallmentSlice
        ? `<div class="text-[10px] text-gray-400 mt-0.5">총 ${t.totalAmount.toLocaleString()}원${t.instIndex > 1 ? ` · 원결제 ${t.originalDate.slice(2).replace(/-/g, '.')}` : ''}</div>`
        : '';

    return `
        <tr class="${isPreRow ? 'bg-blue-50/20 hover:bg-blue-50/50' : 'hover:bg-amber-50/40'} align-middle">
            <td class="py-2.5 px-2.5 whitespace-nowrap">
                <div class="text-[11px] text-gray-500" title="${escHtml(t.displayDate)}">${shortDate}</div>
                <div class="mt-0.5">${getOwnerBadgeHtml(t.user)}</div>
            </td>
            <td class="py-2.5 px-2.5 leading-snug">${catMethodHtml}</td>
            <td class="py-2.5 px-2.5 text-gray-800 leading-snug break-words">
                <div>${autoBadge}${preBadge}${incBadge}${instBadge}${escHtml(getDisplayTxMemo(t))}</div>
                ${instHint}
            </td>
            <td class="py-2.5 px-2.5 text-right font-bold whitespace-nowrap ${amtColor}">${sign}${Number(t.displayAmount).toLocaleString()}원</td>
            <td class="py-2.5 px-2 text-center whitespace-nowrap space-x-1">
                <button onclick="startEditTx('${t.id}')" class="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-bold">수정</button>
                <button onclick="deleteTx('${t.id}')" class="px-2 py-0.5 bg-red-50 hover:bg-red-100 rounded text-red-600 font-bold">삭제</button>
            </td>
        </tr>`;
}

function buildTxListMobileCardHtml(t) {
    const b = getTypeBehavior(t.type), isTr = (b === 'transfer' || b === 'voucher');
    const isIncTransfer = isTr && isTxIncludedInExpense(t);
    const amtColor = b === 'income' ? 'text-blue-600' : (b === 'expense' ? 'text-rose-500' : 'text-purple-600');
    const sign = b === 'income' ? '+' : (b === 'expense' ? '-' : '');
    const instBadge = t.isInstallmentSlice
        ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800 font-bold whitespace-nowrap">${t.instIndex}/${t.instMonths}회차</span>`
        : '';
    const autoBadge = t.fromAutoTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold whitespace-nowrap">정기</span>` : '';
    const preBadge = t.isPreTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold whitespace-nowrap">사전이체</span>` : '';
    const incBadge = isIncTransfer ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold whitespace-nowrap">고정비</span>` : '';
    const shortDate = t.displayDate ? t.displayDate.slice(2).replace(/-/g, '.') : '';
    const methodDisplayHtml = isTr ? `${getAssetLabelHtml(t.method)} → ${getAssetLabelHtml(t.targetAsset)}` : getAssetLabelHtml(t.method);
    const instHint = t.isInstallmentSlice
        ? `<div class="text-[10px] text-gray-400">총 ${t.totalAmount.toLocaleString()}원${t.instIndex > 1 ? ` · 원결제 ${t.originalDate.slice(2).replace(/-/g, '.')}` : ''}</div>`
        : '';
    const borderCls = (!isAutoTransferLedgerTx(t) && isCollapsibleTransferTx(t)) ? 'border-blue-100' : 'border-gray-200';

    return `
        <div class="bg-white p-3 rounded-2xl border ${borderCls} space-y-1.5 text-xs">
            <div class="flex justify-between items-center gap-2">
                <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="text-[11px] font-bold text-gray-500 whitespace-nowrap">${shortDate}</span>
                    ${getOwnerBadgeHtml(t.user)}
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold whitespace-nowrap">${escHtml(t.type)}</span>
                    <span class="truncate">${formatCatPathHtml(t.catMain, t.catSub, 'font-bold text-amber-900', 'font-medium text-gray-600')}</span>
                </div>
                <span class="font-bold text-sm shrink-0 whitespace-nowrap ${amtColor}">${sign}${Number(t.displayAmount).toLocaleString()}원</span>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap text-sm font-bold text-gray-800 leading-snug break-words">
                ${autoBadge}${preBadge}${incBadge}${instBadge}<span>${escHtml(getDisplayTxMemo(t))}</span>
            </div>
            ${instHint}
            <div class="flex justify-between items-center gap-2 pt-1.5 border-t border-gray-100">
                <span class="text-[11px] text-gray-500 truncate">${methodDisplayHtml}</span>
                <div class="flex gap-1.5 shrink-0">
                    <button onclick="startEditTx('${t.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-bold text-[11px]">수정</button>
                    <button onclick="deleteTx('${t.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-bold text-[11px]">삭제</button>
                </div>
            </div>
        </div>`;
}

function renderListView(passedEntries) {
    const typeFilter = document.getElementById('listTypeFilter').value;
    const keyword = document.getElementById('listSearchInput').value.trim().toLowerCase();
    let entries = passedEntries ? [...passedEntries] : getFilteredPeriodEntries();
    if (typeFilter !== '전체') entries = entries.filter(t => t.type === typeFilter);
    if (keyword) {
        entries = entries.filter(t => [t.memo, t.catMain, t.catSub, getAssetLabel(t.method), getAssetLabel(t.targetAsset)].some(v => (v || '').toLowerCase().includes(keyword)));
    }
    entries.sort((a, b) => b.displayDate.localeCompare(a.displayDate) || compareLedgerEntriesInDay(a, b));

    // 리스트 뷰에서는 정기지출은 날짜 자리 유지, 수동 계좌이동·사전이체만 하단 접이식 묶음
    const normalEntries = entries.filter(t => isAutoTransferLedgerTx(t) || !isCollapsibleTransferTx(t));
    const preEntries = entries.filter(t => !isAutoTransferLedgerTx(t) && isCollapsibleTransferTx(t));
    const preSum = preEntries.reduce((s, t) => s + (Number(t.displayAmount) || 0), 0);
    const isPreOpen = !!keyword || txListPreTransferOpen;

    const tbody = document.getElementById('transactionListTable');
    const cardList = document.getElementById('transactionCardList');

    if (entries.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-10 text-center text-gray-400">조건에 맞는 내역이 없습니다.</td></tr>`;
        if (cardList) cardList.innerHTML = `<div class="bg-gray-50 p-8 rounded-2xl border border-gray-200 text-center text-xs text-gray-400">조건에 맞는 내역이 없습니다.</div>`;
        return;
    }

    // 1. PC 5열 압축 표 렌더링 (일반·정기지출 날짜순 + 하단 접이식 계좌이동·사전이체 묶음)
    if (tbody) {
        let rowsHtml = normalEntries.map(t => buildTxListTableRowHtml(t, false)).join('');
        if (preEntries.length > 0) {
            rowsHtml += `
                <tr onclick="toggleTxListPreTransfer()" class="bg-blue-50/70 hover:bg-blue-100/70 ${keyword ? '' : 'cursor-pointer'} select-none border-t border-blue-200">
                    <td colspan="5" class="py-2.5 px-3">
                        <div class="flex justify-between items-center gap-2 text-xs">
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">계좌이동·사전이체</span>
                                <span class="font-bold text-blue-900">${preEntries.length}건</span>
                                <span class="text-[11px] text-blue-700 font-bold">· 합계 ${preSum.toLocaleString()}원</span>
                                ${keyword ? '<span class="text-[10px] text-blue-600">(검색 자동 펼침)</span>' : ''}
                            </div>
                            ${!keyword ? `<span class="text-[11px] text-blue-700 font-bold whitespace-nowrap">${isPreOpen ? '접기 ▲' : '펼치기 ▼'}</span>` : ''}
                        </div>
                    </td>
                </tr>`;
            if (isPreOpen) {
                rowsHtml += preEntries.map(t => buildTxListTableRowHtml(t, true)).join('');
            }
        }
        tbody.innerHTML = rowsHtml;
    }

    // 2. 모바일 카드형 리스트 렌더링
    if (cardList) {
        let cardsHtml = normalEntries.map(buildTxListMobileCardHtml).join('');
        if (preEntries.length > 0) {
            cardsHtml += `
                <div class="bg-blue-50/60 rounded-2xl border border-blue-200 overflow-hidden">
                    <div onclick="toggleTxListPreTransfer()" class="px-3.5 py-2.5 flex justify-between items-center gap-2 ${keyword ? '' : 'cursor-pointer hover:bg-blue-50'} select-none text-xs">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">계좌이동·사전이체</span>
                            <span class="font-bold text-blue-900 whitespace-nowrap">${preEntries.length}건</span>
                            <span class="text-[11px] text-blue-700 font-bold truncate">· 합계 ${preSum.toLocaleString()}원</span>
                        </div>
                        <span class="text-[11px] text-blue-700 font-bold whitespace-nowrap shrink-0">${keyword ? '검색 펼침' : (isPreOpen ? '접기 ▲' : '펼치기 ▼')}</span>
                    </div>
                    ${isPreOpen ? `<div class="border-t border-blue-200 p-2 space-y-2 bg-white/70">${preEntries.map(buildTxListMobileCardHtml).join('')}</div>` : ''}
                </div>`;
        }
        cardList.innerHTML = cardsHtml;
    }
}

// =========================================================
// [2. 결제·출금] 로직 (신용카드 사전이체 · 건별 청구월 이동 · 리볼빙 수시/합산 상환 · 상세 정렬)
// =========================================================
function getCardBillingPeriod(card, billY, billM) {
    const offsetMap = { '전전월': -2, '전월': -1, '당월': 0 };
    return {
        start: makeClampedDate(billY, billM, offsetMap[card.startMonthType] ?? -1, card.startDay || 1),
        end: makeClampedDate(billY, billM, offsetMap[card.endMonthType] ?? 0, card.endDay || 31)
    };
}
function findFirstBillingYMForTx(card, txDateStr) {
    const [ty, tm] = txDateStr.split('-').map(Number);
    for (let off = -1; off <= 3; off++) {
        const cand = addMonthToYM(ty, tm, off), p = getCardBillingPeriod(card, cand.y, cand.m);
        if (txDateStr >= p.start && txDateStr <= p.end) return cand;
    }
    return { y: ty, m: tm };
}
function getEffectiveFirstBillingYMForTx(card, tx) {
    const autoFirst = findFirstBillingYMForTx(card, tx.date);
    if (tx.billingYMOverride && /^\d{4}-\d{2}$/.test(tx.billingYMOverride)) {
        const [oy, om] = tx.billingYMOverride.split('-').map(Number);
        return { firstBill: { y: oy, m: om }, autoFirst, isShifted: tx.billingYMOverride !== formatYM(autoFirst.y, autoFirst.m) };
    }
    return { firstBill: autoFirst, autoFirst, isShifted: false };
}
function isItemPrepaid(txId, instIdx) {
    return db.cardEvents.some(e => e.type === 'prepay_item' && e.txId === txId && (e.installmentIndex === instIdx || (Array.isArray(e.prepaidIndices) && e.prepaidIndices.includes(instIdx))));
}
function isCardEventMatch(ev, card) {
    return ev.cardId ? ev.cardId === card.id : ev.cardName === card.name;
}
function isCardBillingMonthSettled(card, ym) {
    return db.cardEvents.some(e => e.type === 'settlement' && isCardEventMatch(e, card) && e.billingYM === ym);
}

// 당월 리볼빙 상환 이력 및 합계 조회 (수시 상환 + 결제일 합산 상환)
function getCardRevolvingMonthlySummary(card, year, month, billSettlement = null) {
    const ym = formatYM(year, month);
    const repayEvents = (db.cardEvents || [])
        .filter(e => e.type === 'revolving_repay' && isCardEventMatch(e, card) && (e.date || '').startsWith(ym))
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    const adhocPrincipalSum = repayEvents.reduce((s, e) => s + (Number(e.principalAmount !== undefined ? e.principalAmount : e.amount) || 0), 0);
    const adhocInterestSum = repayEvents.reduce((s, e) => s + (Number(e.interestAmount) || 0), 0);
    const settleRepaySum = billSettlement ? (Number(billSettlement.revolvingRepayAmount) || 0) : 0;
    const totalRepayPrincipal = adhocPrincipalSum + settleRepaySum;
    const totalRepayCount = repayEvents.length + (settleRepaySum > 0 ? 1 : 0);
    return { repayEvents, adhocPrincipalSum, adhocInterestSum, settleRepaySum, totalRepayPrincipal, totalRepayCount };
}

// 신용카드 사전이체 설정·조회·생성 헬퍼
function getCardPreTransferInfo(card) {
    if (!card || card.group !== 'card' || card.type !== '신용카드' || !card.usePreTransfer) return null;
    const fromId = resolveToAssetId(card.preTransferFrom);
    const targetId = resolveToAssetId(card.linkedAccount);
    if (!fromId || !targetId || fromId === targetId) return null;
    return { fromId, targetId };
}
function findCardBillPreTransferTx(cardId, billingYM) {
    return (db.transactions || []).find(t =>
        t.isPreTransfer &&
        t.preTransferCardId === cardId &&
        t.preTransferBillingYM === billingYM &&
        (t.preTransferKind === 'card_bill' || !t.preTransferKind)
    ) || null;
}
function createCardPreTransferTxRecord(card, preFromId, targetAccId, date, amount, billingYM, kind = 'card_bill', customMemo = '') {
    const transferTypeName = getTypeNameByBehavior('transfer');
    const trCatTree = db.categories[transferTypeName] || {};
    const trMain = trCatTree['계좌이동'] ? '계좌이동' : (Object.keys(trCatTree)[0] || '계좌이동');
    const trSubs = trCatTree[trMain] || [];
    const trSub = trSubs.includes('생활비 이체') ? '생활비 이체' : (trSubs.includes('내 계좌 이동') ? '내 계좌 이동' : (trSubs[0] || ''));
    const billM = Number((billingYM || '').split('-')[1]) || cfMonth;
    const txId = 'TX_PRE_CARD_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const memo = customMemo || (kind === 'card_prepay'
        ? `[사전이체] ${getAssetLabel(card.id)} 선결제`
        : (kind === 'card_revolving'
            ? `[사전이체] ${getAssetLabel(card.id)} 리볼빙 상환`
            : `[사전이체] ${getAssetLabel(card.id)} (${billM}월분)`));

    db.transactions.push({
        id: txId,
        date,
        user: card.owner || db.config.defaultUser || db.users[0],
        type: transferTypeName,
        catMain: trMain,
        catSub: trSub,
        method: resolveToAssetId(preFromId),
        targetAsset: resolveToAssetId(targetAccId),
        memo,
        amount,
        installmentMonths: 1,
        includeInExpense: false,
        isPreTransfer: true,
        preTransferKind: kind,
        preTransferCardId: card.id,
        preTransferBillingYM: billingYM,
        preTransferForName: `${card.name} (${billM}월)`
    });
    return txId;
}

function computeCardBillForMonth(card, billY, billM, filterByUser = false) {
    const billingYM = formatYM(billY, billM), period = getCardBillingPeriod(card, billY, billM), items = [];
    db.transactions.forEach(t => {
        if (filterByUser && !matchesGlobalUser(t.user)) return;
        const mAsset = findAsset(t.method);
        if (!mAsset || mAsset.id !== card.id || getTypeBehavior(t.type) !== 'expense') return;
        const months = Number(t.installmentMonths) || 1;
        const { firstBill, autoFirst, isShifted } = getEffectiveFirstBillingYMForTx(card, t);

        if (months === 1) {
            if (firstBill.y === billY && firstBill.m === billM) {
                items.push({
                    txId: t.id, user: t.user, date: t.date, memo: t.memo, catMain: t.catMain, catSub: t.catSub,
                    totalAmount: Number(t.amount), billAmount: Number(t.amount),
                    installmentMonths: 1, installmentIndex: 1, isPrepaid: isItemPrepaid(t.id, 1),
                    isBillingShifted: isShifted, autoSliceYM: formatYM(autoFirst.y, autoFirst.m)
                });
            }
        } else {
            const diff = (billY - firstBill.y) * 12 + (billM - firstBill.m);
            if (diff >= 0 && diff < months) {
                const idx = diff + 1, base = Math.floor(Number(t.amount) / months), rem = Number(t.amount) - (base * months);
                const autoSlice = addMonthToYM(autoFirst.y, autoFirst.m, diff);
                items.push({
                    txId: t.id, user: t.user, date: t.date, memo: t.memo, catMain: t.catMain, catSub: t.catSub,
                    totalAmount: Number(t.amount), billAmount: idx === 1 ? base + rem : base,
                    installmentMonths: months, installmentIndex: idx, isPrepaid: isItemPrepaid(t.id, idx),
                    isBillingShifted: isShifted, autoSliceYM: formatYM(autoSlice.y, autoSlice.m)
                });
            }
        }
    });
    items.sort((a, b) => a.date.localeCompare(b.date));
    const grossAmount = items.reduce((s, x) => s + x.billAmount, 0);
    const itemPrepaidSum = items.filter(x => x.isPrepaid).reduce((s, x) => s + x.billAmount, 0);
    const amountPrepaidSum = db.cardEvents.filter(e => e.type === 'prepay_amount' && isCardEventMatch(e, card) && e.billingYM === billingYM).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const settlement = db.cardEvents.find(e => e.type === 'settlement' && isCardEventMatch(e, card) && e.billingYM === billingYM);
    return { card, billingYM, period, payDate: makeClampedDate(billY, billM, 0, card.payDay || 25), items, grossAmount, itemPrepaidSum, amountPrepaidSum, remainingAmount: Math.max(0, grossAmount - itemPrepaidSum - amountPrepaidSum), settlement };
}

// [결제·출금] 정렬: 날짜 -> 유형(0:수입, 1:이체입금, 2:지출, 3:이체출금, 4:결제대금정산, 5:청구예정, 6:카드선결제, 7:리볼빙상환) -> 소유자 -> 계좌명 -> 항목명
function compareCashflowEntries(a, b) {
    const accA = findAsset(a.accountId);
    const accB = findAsset(b.accountId);
    return (
        a.date.localeCompare(b.date) ||
        ((a.cfSortGroup ?? 99) - (b.cfSortGroup ?? 99)) ||
        (getOwnerRank(accA ? accA.owner : '') - getOwnerRank(accB ? accB.owner : '')) ||
        compareKorean(accA ? accA.name : (a.account || ''), accB ? accB.name : (b.account || '')) ||
        compareKorean(a.title || '', b.title || '')
    );
}

function getCashflowEntriesForMonth(year, month, ignoreUserAndAccount = false) {
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
    const entries = [];
    const accFilter = ignoreUserAndAccount ? '전체' : cfAccountFilter;
    const isNonChecking = (id) => {
        const a = findAsset(id);
        return a && (a.type === '예·적금' || a.type === '선불·상품권' || a.type === '투자' || a.type === '실물자산' || a.type === '일반대출');
    };
    const isCC = (id) => { const a = findAsset(id); return a && a.type === '신용카드'; };
    const getChkLinkedId = (id) => { const a = findAsset(id); return (a && a.type === '체크카드') ? (resolveToAssetId(a.linkedAccount) || a.id) : null; };
    const matchUserAccount = (accId, fallbackUser) => {
        if (ignoreUserAndAccount || isAllGlobalUsersSelected()) return true;
        const a = findAsset(accId);
        return a ? matchesGlobalUser(a.owner) : matchesGlobalUser(fallbackUser);
    };

    db.transactions.forEach(t => {
        if (t.date < monthStart || t.date > monthEnd) return;
        const b = getTypeBehavior(t.type), amt = Number(t.amount) || 0;
        const mId = resolveToAssetId(t.method), toId = resolveToAssetId(t.targetAsset);

        if (b === 'income') {
            if (isCC(mId) || !matchUserAccount(mId, t.user)) return;
            if ((accFilter !== '전체' && mId !== accFilter) || (accFilter === '전체' && isNonChecking(mId))) return;
            entries.push({ id: 'CF_TX_' + t.id, date: t.date, kind: 'in', cfSortGroup: 0, accountId: mId, account: getAssetLabel(mId), title: `[${t.catMain}] ${t.memo}`, sub: t.type, amount: amt, sourceType: 'tx' });
        } else if (b === 'expense') {
            if (isCC(mId)) return;
            const chkLinked = getChkLinkedId(mId), accId = chkLinked || mId;
            if (!matchUserAccount(accId, t.user)) return;
            if (!chkLinked && isNonChecking(accId) && (accFilter === '전체' || accFilter !== accId)) return;
            if (accFilter !== '전체' && accId !== accFilter) return;
            entries.push({ id: 'CF_TX_' + t.id, date: t.date, kind: 'out', cfSortGroup: 2, accountId: accId, account: getAssetLabel(accId), title: `[${t.catMain}] ${t.memo}`, sub: chkLinked ? `${getAssetLabel(mId, false)} (체크)` : t.type, amount: amt, sourceType: 'tx' });
        } else if (b === 'transfer' || b === 'voucher') {
            if (accFilter === '전체') {
                if (!isNonChecking(mId) && isNonChecking(toId) && matchUserAccount(mId, t.user)) {
                    const toAsset = findAsset(toId);
                    const subLabel = b === 'voucher' ? '상품권 충전' : (toAsset && toAsset.type === '일반대출' ? '대출 원금 상환' : '저축·투자');
                    entries.push({ id: 'CF_TR_' + t.id, date: t.date, kind: 'out', cfSortGroup: 3, accountId: mId, account: getAssetLabel(mId), title: `${t.memo} (→ ${getAssetLabel(toId)})`, sub: subLabel, amount: amt, sourceType: 'tx' });
                } else if (isNonChecking(mId) && !isNonChecking(toId) && matchUserAccount(toId, t.user)) {
                    entries.push({ id: 'CF_TR_' + t.id, date: t.date, kind: 'in', cfSortGroup: 1, accountId: toId, account: getAssetLabel(toId), title: `${t.memo} (${getAssetLabel(mId)} →)`, sub: '저축·투자 회수', amount: amt, sourceType: 'tx' });
                }
            } else {
                if (mId === accFilter) entries.push({ id: 'CF_TR_O_' + t.id, date: t.date, kind: 'out', cfSortGroup: 3, accountId: mId, account: getAssetLabel(mId), title: `${t.memo} (→ ${getAssetLabel(toId)})`, sub: t.type, amount: amt, sourceType: 'tx' });
                else if (toId === accFilter) entries.push({ id: 'CF_TR_I_' + t.id, date: t.date, kind: 'in', cfSortGroup: 1, accountId: toId, account: getAssetLabel(toId), title: `${t.memo} (${getAssetLabel(mId)} →)`, sub: t.type, amount: amt, sourceType: 'tx' });
            }
        }
    });

    db.cardEvents.forEach(ev => {
        if (ev.date < monthStart || ev.date > monthEnd) return;
        const fromId = resolveToAssetId(ev.fromAccount);
        if (!matchUserAccount(fromId, '')) return;
        if (accFilter !== '전체' && fromId !== accFilter) return;
        const amt = ev.type === 'settlement'
            ? Number(ev.actualAmount)
            : (ev.type === 'revolving_repay' ? Number(ev.principalAmount !== undefined ? ev.principalAmount : ev.amount) : Number(ev.amount));
        if (amt <= 0) return;
        const cfSortGroup = ev.type === 'settlement' ? 4 : (ev.type === 'revolving_repay' ? 7 : 6);
        const sub = ev.type === 'settlement'
            ? (Number(ev.revolvingRepayAmount) > 0 ? `결제 대금 정산 (리볼빙 ${Number(ev.revolvingRepayAmount).toLocaleString()}원 포함)` : '결제 대금 정산')
            : (ev.type === 'prepay_item'
                ? '건별 선결제'
                : (ev.type === 'revolving_repay' ? '리볼빙 원금 상환' : '카드 선결제'));
        entries.push({ id: 'CF_EV_' + ev.id, eventId: ev.id, date: ev.date, kind: 'out', cfSortGroup, accountId: fromId, account: getAssetLabel(fromId), title: ev.memo, sub, amount: amt, sourceType: 'cardEvent' });
    });

    db.assets.filter(a => a.group === 'card' && a.type === '신용카드').forEach(card => {
        if (!ignoreUserAndAccount && !matchesGlobalUser(card.owner)) return;
        const bill = computeCardBillForMonth(card, year, month, false);
        if (!bill.settlement && bill.remainingAmount > 0) {
            const linkedId = resolveToAssetId(card.linkedAccount);
            if (accFilter !== '전체' && linkedId !== accFilter) return;
            entries.push({
                id: `CF_S_${card.id}_${bill.billingYM}`, date: bill.payDate, kind: 'scheduled', cfSortGroup: 5,
                accountId: linkedId, account: linkedId ? getAssetLabel(linkedId) : '계좌 미지정',
                title: `[청구 예정] ${getAssetLabel(card.id)} 카드대금`, sub: `결제일 ${month}월 ${card.payDay}일`,
                amount: bill.remainingAmount, sourceType: 'scheduled', cardClosed: !!card.closed
            });
        }
    });
    return entries.sort(compareCashflowEntries);
}

function renderTab2() {
    document.getElementById('cfMonthTitle').textContent = `${cfYear}년 ${cfMonth}월`;
    const accSel = document.getElementById('cfAccountFilter');
    const allMonthEntries = getCashflowEntriesForMonth(cfYear, cfMonth, true);
    const activeInMonthIds = new Set(allMonthEntries.map(e => e.accountId).filter(Boolean));
    const allowAccIds = [...activeInMonthIds, ...(cfAccountFilter !== '전체' ? [cfAccountFilter] : [])];
    const accs = sortAssetsByOwnerTypeName(filterAssetsForSelect(
        db.assets.filter(a =>
            ((a.group === 'bank' && a.type !== '선불·상품권' && a.type !== '실물자산') || (a.group === 'debt' && a.type === '마이너스통장')) &&
            matchesGlobalUser(a.owner)
        ),
        allowAccIds
    ));
    accSel.innerHTML = `<option value="전체">전체 통장 (내부이체 제외)</option>` + accs.map(a => `<option value="${escHtml(a.id)}">${escHtml(getAssetOptionText(a))}</option>`).join('');
    if (cfAccountFilter !== '전체' && !accs.some(a => a.id === cfAccountFilter)) cfAccountFilter = '전체';
    accSel.value = cfAccountFilter;

    const entries = getCashflowEntriesForMonth(cfYear, cfMonth);
    let sIn = 0, sOut = 0, sSched = 0;
    entries.forEach(e => { if (e.kind === 'in') sIn += e.amount; else if (e.kind === 'out') sOut += e.amount; else sSched += e.amount; });
    const totOut = sOut + sSched, diff = sIn - totOut;
    document.getElementById('cfSumIn').textContent = `+${sIn.toLocaleString()}원`;
    document.getElementById('cfSumOut').textContent = `-${totOut.toLocaleString()}원`;
    document.getElementById('cfSumOutSub').textContent = `확정 ${sOut.toLocaleString()}원 · 카드예정 ${sSched.toLocaleString()}원`;
    const diffEl = document.getElementById('cfSumDiff');
    diffEl.textContent = `${diff >= 0 ? '+' : ''}${diff.toLocaleString()}원`;
    diffEl.className = `text-lg sm:text-xl font-bold mt-0.5 ${diff >= 0 ? 'text-gray-800' : 'text-rose-600'}`;
    document.getElementById('cfAccountBadge').innerHTML = cfAccountFilter === '전체'
        ? escHtml(isAllGlobalUsersSelected() ? '전체 통장' : `${getGlobalUserShortLabel()} 통장`)
        : getAssetLabelHtml(cfAccountFilter);

    renderCfCardBillingBoxes();
    renderCfCalendarView(entries);
    renderCfListView(entries);
}

function toggleCfHideZeroCards(checked) {
    cfHideZeroCards = checked;
    renderCfCardBillingBoxes();
}

function updateCfCardListMobileUI(visibleCount) {
    const grid = document.getElementById('cfCardBillingGrid');
    const btn = document.getElementById('cfCardListToggleBtn');
    const label = document.getElementById('cfCardListToggleLabel');
    const icon = document.getElementById('cfCardListToggleIcon');
    if (!grid) return;

    if (cfCardListMobileOpen) {
        grid.classList.remove('hidden');
        grid.classList.add('block');
    } else {
        grid.classList.add('hidden');
        grid.classList.remove('block');
    }

    const cnt = (typeof visibleCount === 'number')
        ? visibleCount
        : (btn && btn.dataset.count !== undefined ? Number(btn.dataset.count) : null);
    const countText = cnt !== null ? ` (${cnt}장)` : '';

    if (label) label.textContent = cfCardListMobileOpen ? `카드별 목록 접기${countText}` : `카드별 목록 펼치기${countText}`;
    if (icon) icon.textContent = cfCardListMobileOpen ? '▲' : '▼';
    if (btn && typeof visibleCount === 'number') btn.dataset.count = String(visibleCount);
}

function toggleCfCardListMobile() {
    cfCardListMobileOpen = !cfCardListMobileOpen;
    updateCfCardListMobileUI();
}

function renderCfCardBillingBoxes() {
    const grid = document.getElementById('cfCardBillingGrid');
    const summaryEl = document.getElementById('cfCardTotalSummary');
    const chkEl = document.getElementById('cfHideZeroCardsChk');
    if (chkEl) chkEl.checked = cfHideZeroCards;

    // 사용자순 -> 카드명(가나다)순 정렬
    const allCards = db.assets
        .filter(a => a.group === 'card' && a.type === '신용카드' && matchesGlobalUser(a.owner))
        .sort((a, b) => (getOwnerRank(a.owner) - getOwnerRank(b.owner)) || compareKorean(a.name, b.name));

    const bills = allCards.map(c => {
        const bill = computeCardBillForMonth(c, cfYear, cfMonth, false);
        const revInfo = getCardRevolvingMonthlySummary(c, cfYear, cfMonth, bill.settlement);
        return { ...bill, revInfo };
    });

    let totalRemaining = 0, totalSettled = 0, totalPrepaid = 0, totalGross = 0, totalRevRepay = 0, totalRevolvingBal = 0;
    let pendingCardCount = 0, settledCardCount = 0;
    bills.forEach(b => {
        totalGross += b.grossAmount;
        totalPrepaid += (b.itemPrepaidSum + b.amountPrepaidSum);
        totalRevRepay += b.revInfo.totalRepayPrincipal;
        totalRevolvingBal += (Number(b.card.revolving) || 0);
        if (b.settlement) {
            settledCardCount++;
            totalSettled += (Number(b.settlement.actualAmount) || 0);
        } else if (b.remainingAmount > 0) {
            pendingCardCount++;
            totalRemaining += b.remainingAmount;
        }
    });

    if (summaryEl) {
        if (allCards.length === 0) {
            summaryEl.innerHTML = '';
        } else {
            const isAllSettled = (pendingCardCount === 0 && settledCardCount > 0);
            const cardBorderCls = isAllSettled ? 'border-emerald-300' : 'border-pink-300';
            const headerHtml = isAllSettled
                ? `<div class="flex justify-between items-center gap-2">
                       <span class="text-xs font-bold text-emerald-800">신용카드 대금 정산 완료</span>
                       <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold whitespace-nowrap">${settledCardCount}장 완료</span>
                   </div>`
                : `<div class="flex justify-between items-baseline gap-2">
                       <span class="text-xs font-bold text-pink-900">남은 결제 예정 합계 <span class="text-[10px] font-normal text-gray-500">(${pendingCardCount}장)</span></span>
                       <span class="text-lg font-bold text-rose-600 whitespace-nowrap">${totalRemaining.toLocaleString()}원</span>
                   </div>`;

            const line1Html = `
                <div class="flex flex-wrap justify-between items-center gap-x-2 gap-y-0.5">
                    <span class="whitespace-nowrap">당월청구 ${totalGross.toLocaleString()}원</span>
                    ${settledCardCount > 0 ? `<span class="whitespace-nowrap ml-auto">결제완료 ${totalSettled.toLocaleString()}원 (${settledCardCount}장)</span>` : ''}
                </div>`;

            const line2Html = (totalPrepaid > 0 || totalRevRepay > 0)
                ? `<div class="flex flex-wrap justify-between items-center gap-x-2 gap-y-0.5 text-purple-700/90 font-medium">
                       ${totalPrepaid > 0 ? `<span class="whitespace-nowrap">선결제 ${totalPrepaid.toLocaleString()}원</span>` : `<span></span>`}
                       ${totalRevRepay > 0 ? `<span class="whitespace-nowrap ml-auto">리볼빙상환 ${totalRevRepay.toLocaleString()}원</span>` : ''}
                   </div>`
                : '';

            const line3Html = totalRevolvingBal > 0
                ? `<div class="flex justify-between items-center gap-2 pt-1 mt-0.5 border-t border-rose-100 font-bold">
                       <span class="text-gray-600 whitespace-nowrap">남은 리볼빙 잔액</span>
                       <span class="text-rose-600 whitespace-nowrap">${totalRevolvingBal.toLocaleString()}원</span>
                   </div>`
                : '';

            summaryEl.innerHTML = `
                <div class="bg-white p-3.5 rounded-2xl border-2 ${cardBorderCls} shadow-sm space-y-1.5">
                    ${headerHtml}
                    <div class="text-[11px] text-gray-500 space-y-0.5 leading-snug">
                        ${line1Html}
                        ${line2Html}
                        ${line3Html}
                    </div>
                </div>`;
        }
    }

    const hasBillActivity = (b) =>
        b.grossAmount > 0 ||
        b.remainingAmount > 0 ||
        !!b.settlement ||
        !!findCardBillPreTransferTx(b.card.id, b.billingYM) ||
        (Number(b.card.revolving) || 0) > 0 ||
        b.revInfo.totalRepayPrincipal > 0;

    const visibleBills = bills.filter(b => {
        const hasAct = hasBillActivity(b);
        if (b.card.closed) return hasAct; // 해지 카드는 '0원 숨기기' 해제 시에도 잔액·청구 없으면 숨김
        return cfHideZeroCards ? hasAct : true;
    });
    const hiddenCount = cfHideZeroCards ? bills.filter(b => !b.card.closed && !hasBillActivity(b)).length : 0;

    const hintEl = document.getElementById('cfHiddenZeroCount');
    if (hintEl) hintEl.textContent = hiddenCount > 0 ? `(0원 ${hiddenCount}장 숨김)` : '';

    updateCfCardListMobileUI(visibleBills.length);

    if (allCards.length === 0) {
        grid.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-pink-100 text-center text-xs text-gray-400">해당 사용자의 신용카드가 없습니다.</div>`;
        return;
    }
    if (visibleBills.length === 0) {
        grid.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-pink-100 text-center text-xs text-gray-400">이번 달 청구 예정 금액이 있는 카드가 없습니다.<br><span class="text-[11px] text-gray-400">위 체크를 해제하면 0원 카드도 볼 수 있습니다.</span></div>`;
        return;
    }

    grid.innerHTML = visibleBills.map(bill => {
        const card = bill.card;
        const pre = bill.itemPrepaidSum + bill.amountPrepaidSum;
        const cardPreTx = findCardBillPreTransferTx(card.id, bill.billingYM);
        const curRev = Number(card.revolving) || 0;
        const revRepaySum = bill.revInfo.totalRepayPrincipal;
        const badge = bill.settlement
            ? `<span class="text-[10px] bg-green-100 text-green-800 px-1.5 py-0.5 rounded font-bold shrink-0">결제완료</span>`
            : `<span class="text-[10px] bg-pink-100 text-pink-800 px-1.5 py-0.5 rounded font-bold shrink-0">${cfMonth}월 ${card.payDay}일 결제</span>`;
        const preDoneLine = cardPreTx
            ? `<div class="flex items-center justify-between gap-1 pt-1 border-t border-emerald-100 text-[10px] text-emerald-800 font-bold">
                 <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">이체완료</span>
                 <span class="truncate">${cardPreTx.date.slice(5).replace('-', '/')} · ${Number(cardPreTx.amount).toLocaleString()}원</span>
               </div>`
            : '';
        const revLine = (curRev > 0 || revRepaySum > 0)
            ? `<div class="flex items-center justify-between gap-1.5 pt-1 border-t border-rose-100 text-[10px] font-bold flex-wrap">
                 ${revRepaySum > 0
                     ? `<span class="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 whitespace-nowrap">당월 상환 ${revRepaySum.toLocaleString()}원</span>`
                     : `<span></span>`}
                 ${curRev > 0
                     ? `<span class="text-rose-600 whitespace-nowrap ml-auto">리볼빙 잔액 ${curRev.toLocaleString()}원</span>`
                     : `<span class="text-emerald-700 whitespace-nowrap ml-auto">리볼빙 완납</span>`}
               </div>`
            : '';

        return `
            <div onclick="openCardDetailModal('${card.id}')" class="bg-white p-3.5 rounded-2xl border border-pink-200 hover:border-pink-400 hover:shadow-md cursor-pointer transition space-y-1.5 ${card.closed ? 'opacity-80' : ''}">
                <div class="flex justify-between items-center gap-2">
                    <div class="flex items-center gap-1.5 min-w-0">
                        ${getOwnerBadgeHtml(card.owner)}
                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(card.name)}${getClosedBadgeHtml(card)}</span>
                    </div>
                    ${badge}
                </div>
                <div class="flex justify-between items-baseline">
                    <div class="text-[11px] text-gray-400 truncate pr-2">
                        ${bill.items.length}건${pre > 0 ? ` · 선결제 -${pre.toLocaleString()}` : ''}
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="text-base font-bold ${bill.settlement ? 'text-gray-400 line-through' : 'text-pink-700'}">${bill.remainingAmount.toLocaleString()}원</span>
                        <span class="text-[11px] text-pink-500 font-bold">&gt;</span>
                    </div>
                </div>
                ${preDoneLine}
                ${revLine}
            </div>`;
    }).join('');
}

function openCardDetailModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const bill = computeCardBillForMonth(card, cfYear, cfMonth, false);
    const revInfo = getCardRevolvingMonthlySummary(card, cfYear, cfMonth, bill.settlement);
    const pre = bill.itemPrepaidSum + bill.amountPrepaidSum;
    const curRev = Number(card.revolving) || 0;
    const preInfo = getCardPreTransferInfo(card);
    const cardPreTx = findCardBillPreTransferTx(card.id, bill.billingYM);

    let preTransferSectionHtml = '';
    if (cardPreTx) {
        preTransferSectionHtml = `
            <div class="bg-emerald-50/70 p-3 rounded-2xl border border-emerald-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                <div class="min-w-0 space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">사전이체 완료</span>
                        <span class="text-[11px] text-gray-600 truncate">${getAssetLabelHtml(cardPreTx.method)} → ${getAssetLabelHtml(cardPreTx.targetAsset)}</span>
                    </div>
                </div>
                <div class="flex items-center gap-2 ml-auto shrink-0">
                    <span class="text-[11px] font-bold text-emerald-900 whitespace-nowrap">이체일 ${cardPreTx.date}</span>
                    <span class="text-emerald-300">|</span>
                    <span class="text-[11px] font-bold text-emerald-900 whitespace-nowrap">${Number(cardPreTx.amount).toLocaleString()}원</span>
                    <button type="button" onclick="cancelCardPreTransferTx('${cardPreTx.id}', '${card.id}')" class="px-2 py-1 bg-white hover:bg-red-50 border border-red-200 text-red-600 rounded-lg text-[10px] font-bold whitespace-nowrap">이체 취소</button>
                </div>
            </div>`;
    } else if (preInfo && !bill.settlement) {
        preTransferSectionHtml = `
            <div class="bg-blue-50/60 p-3 rounded-2xl border border-blue-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                        <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">사전이체</span>
                        <span class="text-[11px] font-bold text-blue-900 truncate">${getAssetLabelHtml(preInfo.fromId)} → ${getAssetLabelHtml(preInfo.targetId)}</span>
                    </div>
                </div>
                <button type="button" onclick="openCardPreTransferModal('${card.id}')" class="px-2.5 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded-xl text-[11px] font-bold whitespace-nowrap shadow-sm ml-auto shrink-0">사전이체 반영</button>
            </div>`;
    }

    const itemsHtml = bill.items.length === 0
        ? `<div class="text-xs text-gray-400 py-5 text-center bg-gray-50 rounded-xl">이번 달 청구 대상 내역이 없습니다.</div>`
        : `<div class="space-y-1.5 max-h-[230px] overflow-y-auto pr-1">${bill.items.map(it => {
            const origY = Number(it.autoSliceYM.split('-')[0]);
            const origM = Number(it.autoSliceYM.split('-')[1]);
            const origLabel = (origY === cfYear) ? `${origM}월` : `${String(origY).slice(2)}.${origM}월`;
            const shiftedBadge = it.isBillingShifted
                ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold whitespace-nowrap">이동됨 (원래 ${origLabel})</span>`
                : '';
            return `
            <div class="flex justify-between items-center p-2.5 rounded-xl border ${it.isPrepaid ? 'bg-gray-50 border-gray-200 opacity-60' : 'bg-pink-50/30 border-pink-100'} text-xs gap-2">
                <div class="min-w-0 flex-1">
                    <div class="font-bold text-gray-800 flex items-center gap-1 flex-wrap">
                        <span class="text-[10px] px-1 py-0.5 rounded bg-gray-100 text-gray-600">${escHtml(it.user)}</span>
                        <span class="truncate">${escHtml(it.memo)}</span>
                        ${it.installmentMonths > 1 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-800">${it.installmentIndex}/${it.installmentMonths}회차</span>` : ''}
                        ${shiftedBadge}
                    </div>
                    <div class="text-[10px] text-gray-400 mt-0.5">${it.date} · ${escHtml(it.catMain)}${it.installmentMonths > 1 ? ` (총 ${it.totalAmount.toLocaleString()}원)` : ''}</div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <span class="font-bold whitespace-nowrap ${it.isPrepaid ? 'line-through text-gray-400' : 'text-gray-800'}">${it.billAmount.toLocaleString()}원</span>
                    ${it.isPrepaid
                        ? `<span class="text-[10px] bg-gray-200 text-gray-600 px-1.5 py-0.5 rounded font-bold whitespace-nowrap">선결제됨</span>`
                        : (!bill.settlement ? `
                            <button type="button" onclick="openShiftBillingMonthModal('${card.id}', '${it.txId}')" title="청구월 이동 (앞달·다음달)" class="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 rounded-lg text-[10px] font-bold whitespace-nowrap">월이동</button>
                            <button type="button" onclick="openItemPrepayModal('${card.id}', '${it.txId}', ${it.installmentIndex}, ${it.installmentMonths}, ${it.billAmount}, ${it.totalAmount})" class="px-2 py-1 bg-orange-400 hover:bg-orange-500 text-white rounded-lg text-[10px] font-bold whitespace-nowrap">선결제</button>` : '')
                    }
                </div>
            </div>`;
        }).join('')}</div>`;

    let revHistoryHtml = '';
    if (revInfo.totalRepayCount > 0) {
        const adhocRowsHtml = revInfo.repayEvents.map(ev => {
            const pAmt = Number(ev.principalAmount !== undefined ? ev.principalAmount : ev.amount) || 0;
            const iAmt = Number(ev.interestAmount) || 0;
            return `
                <div class="flex justify-between items-center p-2 rounded-xl bg-purple-50/60 border border-purple-100 text-xs gap-2">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold whitespace-nowrap">수시 상환</span>
                            <span class="font-bold text-gray-800 whitespace-nowrap">${ev.date}</span>
                            <span class="text-[11px] text-gray-500 truncate">${getAssetLabelHtml(ev.fromAccount)}</span>
                        </div>
                        ${iAmt > 0 ? `<div class="text-[10px] text-rose-600 font-bold mt-0.5">이자·수수료 ${iAmt.toLocaleString()}원 별도 기록됨</div>` : ''}
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="font-bold text-purple-800 whitespace-nowrap">${pAmt.toLocaleString()}원</span>
                        <button type="button" onclick="cancelCardEvent('${ev.id}', '${card.id}')" class="px-2 py-0.5 bg-white hover:bg-red-50 border border-red-200 text-red-600 rounded-lg text-[10px] font-bold whitespace-nowrap">취소</button>
                    </div>
                </div>`;
        }).join('');

        const settleRepayRowHtml = revInfo.settleRepaySum > 0
            ? `<div class="flex justify-between items-center p-2 rounded-xl bg-green-50/60 border border-green-200 text-xs gap-2">
                 <div class="min-w-0">
                     <div class="flex items-center gap-1.5 flex-wrap">
                         <span class="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-800 font-bold whitespace-nowrap">결제일 합산</span>
                         <span class="font-bold text-gray-800 whitespace-nowrap">${bill.settlement.date}</span>
                         <span class="text-[11px] text-gray-500 truncate">${getAssetLabelHtml(bill.settlement.fromAccount)}</span>
                     </div>
                     <div class="text-[10px] text-gray-500 mt-0.5">대금 정산 취소 시 함께 원복됩니다.</div>
                 </div>
                 <span class="font-bold text-green-800 whitespace-nowrap shrink-0">${revInfo.settleRepaySum.toLocaleString()}원</span>
               </div>`
            : '';

        revHistoryHtml = `
            <div class="space-y-1.5 pt-1 border-t border-purple-100">
                <div class="flex justify-between items-center text-[11px]">
                    <span class="font-bold text-purple-900">이번 달 리볼빙 상환 내역 (${revInfo.totalRepayCount}건)</span>
                    <span class="font-bold text-purple-700">원금 합계 ${revInfo.totalRepayPrincipal.toLocaleString()}원</span>
                </div>
                <div class="space-y-1.5 max-h-[150px] overflow-y-auto pr-1">${adhocRowsHtml}${settleRepayRowHtml}</div>
            </div>`;
    }

    const revActionBtnHtml = curRev > 0
        ? `<button type="button" onclick="openRevolvingRepayModal('${card.id}')" class="flex-1 py-2.5 bg-purple-500 hover:bg-purple-600 text-white font-bold rounded-xl text-xs shadow-sm whitespace-nowrap">리볼빙 상환</button>`
        : '';

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-pink-100 pb-3">
            <div>
                <div class="flex items-center gap-1.5">
                    ${getOwnerBadgeHtml(card.owner)}
                    <h3 class="title-font text-xl text-pink-900">${escHtml(card.name)}${getClosedBadgeHtml(card)}</h3>
                </div>
                <div class="text-[11px] text-gray-500 mt-0.5">${cfYear}년 ${cfMonth}월 청구 · ${cfMonth}월 ${card.payDay}일 결제 · 출금: ${getAssetLabelHtml(card.linkedAccount)}${card.closed ? ` · <span class="text-gray-600 font-bold">해지 ${escHtml(card.closedDate || '')}</span>` : ''}</div>
            </div>
            <button onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">닫기</button>
        </div>

        <div class="bg-pink-50/50 p-3.5 rounded-2xl border border-pink-100 flex justify-between items-center gap-2">
            <div>
                <div class="text-[11px] text-gray-500">남은 청구 예정액</div>
                <div class="text-2xl font-bold ${bill.settlement ? 'text-gray-400 line-through' : 'text-pink-700'}">${bill.remainingAmount.toLocaleString()}원</div>
            </div>
            <div class="text-right text-[11px] text-gray-500 space-y-0.5">
                <div>총 청구원금 <b>${bill.grossAmount.toLocaleString()}원</b></div>
                ${pre > 0 ? `<div class="text-orange-600 font-bold">선결제 -${pre.toLocaleString()}원</div>` : ''}
                ${curRev > 0 ? `<div class="text-rose-600 font-bold">리볼빙 잔액 ${curRev.toLocaleString()}원</div>` : ''}
                ${revInfo.totalRepayPrincipal > 0 ? `<div class="text-purple-700 font-bold">당월 리볼빙 상환 ${revInfo.totalRepayPrincipal.toLocaleString()}원</div>` : ''}
                ${bill.settlement ? `<div class="text-green-700 font-bold">대금 정산 완료 (${Number(bill.settlement.actualAmount).toLocaleString()}원)</div>` : ''}
            </div>
        </div>

        ${preTransferSectionHtml}

        <div class="space-y-2">
            <div class="flex justify-between text-[11px] text-gray-500">
                <span class="font-bold">청구 포함 내역 (${bill.items.length}건 · 교차 사용 포함)</span>
                <span>${bill.period.start} ~ ${bill.period.end}</span>
            </div>
            ${itemsHtml}
        </div>

        ${revHistoryHtml}

        <div class="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
            ${bill.settlement
                ? `<button onclick="cancelCardEvent('${bill.settlement.id}'); closeCustomModal();" class="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold whitespace-nowrap">대금 정산 취소</button>${revActionBtnHtml}`
                : `<button onclick="openAmountPrepayModal('${card.id}')" class="flex-1 py-2.5 btn-orange rounded-xl text-xs shadow-sm whitespace-nowrap">금액 선결제</button>
                   ${revActionBtnHtml}
                   <button onclick="openCardSettleModal('${card.id}')" class="flex-1 py-2.5 btn-pink rounded-xl text-xs shadow-sm whitespace-nowrap">결제 대금 정산</button>`
            }
        </div>`);
}

// =========================================================
// 리볼빙 수시 상환 미니 팝업 (월 다회 가능 · 원금/이자 분리 · 사전이체 연동)
// =========================================================
function openRevolvingRepayModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const curRev = Number(card.revolving) || 0;
    if (curRev <= 0) return alert('남은 리볼빙 잔액이 없습니다.');

    const todayStr = formatYMD(new Date());
    const preInfo = getCardPreTransferInfo(card);
    const preBoxHtml = buildInlineCardPreTransferBoxHtml('revRepay', preInfo, todayStr, 0);

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-purple-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-purple-900">${escHtml(getAssetLabel(card.id))} 리볼빙 상환</h3>
                <p class="text-xs text-gray-500 mt-0.5">현재 리볼빙 잔액: <b class="text-rose-600">${curRev.toLocaleString()}원</b> (월 여러 번 나눠 상환 가능)</p>
            </div>
            <button type="button" onclick="openCardDetailModal('${card.id}')" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">뒤로</button>
        </div>

        <div class="space-y-3 text-xs pt-1">
            <div>
                <label class="block font-bold text-gray-600 mb-1">상환 출금일</label>
                <div class="flex items-center gap-2">
                    <input type="date" id="revRepayDate" value="${todayStr}" class="flex-1 p-2 border border-gray-300 rounded-xl font-bold">
                    <button type="button" onclick="document.getElementById('revRepayDate').value=formatYMD(new Date())" class="px-3 py-2 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-xl font-bold whitespace-nowrap">오늘</button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">출금 계좌</label>
                <select id="revRepayAcc" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${getBankAccountOptionsHtml(card.linkedAccount)}</select>
            </div>
            <div>
                <div class="flex justify-between items-center mb-1">
                    <label class="font-bold text-gray-600">상환할 리볼빙 원금 (원)</label>
                    <button type="button" onclick="setRevRepayFullAmount(${curRev})" class="px-2 py-0.5 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-lg text-[10px] font-bold">전액 입력 (${curRev.toLocaleString()}원)</button>
                </div>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="revRepayPrincipal" oninput="formatCommaInput(this); updateRevRepayPreview(${curRev})" placeholder="상환할 원금 입력" class="w-full p-2.5 pr-8 border border-purple-300 rounded-xl text-sm font-bold text-right focus:outline-none">
                    <button type="button" onclick="clearNumericInput('revRepayPrincipal', () => updateRevRepayPreview(${curRev}))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">함께 납부한 이자·수수료 (선택, 기본 0원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="revRepayInterest" oninput="formatCommaInput(this); updateRevRepayPreview(${curRev})" value="0" placeholder="0" class="w-full p-2 pr-8 border border-gray-300 rounded-xl text-sm font-bold text-right focus:outline-none">
                    <button type="button" onclick="clearNumericInput('revRepayInterest', () => updateRevRepayPreview(${curRev}))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
                <div id="revRepayTotalPreview" class="text-[11px] text-gray-500 mt-1.5">원금은 부채 차감(지출 미포함), 이자만 가계부 이자·수수료 지출로 기록됩니다.</div>
            </div>
            ${preBoxHtml}
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="openCardDetailModal('${card.id}')" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button type="button" onclick="confirmRevolvingRepay('${card.id}')" class="px-4 py-2 bg-purple-500 hover:bg-purple-600 text-white font-bold rounded-xl text-xs shadow-sm">상환 확정</button>
        </div>`);
}

function setRevRepayFullAmount(curRev) {
    const inp = document.getElementById('revRepayPrincipal');
    if (inp) {
        inp.value = formatNumberToInput(curRev);
        updateRevRepayPreview(curRev);
    }
}

function updateRevRepayPreview(curRev) {
    const principal = parseCommaNumber(document.getElementById('revRepayPrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('revRepayInterest')?.value);
    const total = principal + interest;
    const el = document.getElementById('revRepayTotalPreview');

    const usePreChk = document.getElementById('revRepayUsePre');
    const preAmtInp = document.getElementById('revRepayPreAmt');
    if (preAmtInp && (!usePreChk || !usePreChk.checked)) {
        preAmtInp.value = total > 0 ? formatNumberToInput(total) : '';
    }

    if (!el) return;
    if (principal > curRev) {
        el.innerHTML = `<span class="text-rose-600 font-bold">입력한 원금이 남은 리볼빙 잔액(${curRev.toLocaleString()}원)을 초과했습니다.</span>`;
        return;
    }
    if (total <= 0) {
        el.textContent = '원금은 부채 차감(지출 미포함), 이자만 가계부 이자·수수료 지출로 기록됩니다.';
        return;
    }
    const afterRev = Math.max(0, curRev - principal);
    const parts = [`원금 ${principal.toLocaleString()}원`];
    if (interest > 0) parts.push(`이자 ${interest.toLocaleString()}원`);
    el.innerHTML = `총 통장 출금액 <b class="text-purple-800">${total.toLocaleString()}원</b> (${parts.join(' + ')}) · 상환 후 잔액 <b>${afterRev.toLocaleString()}원</b>`;
}

function confirmRevolvingRepay(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const curRev = Number(card.revolving) || 0;
    const date = document.getElementById('revRepayDate')?.value || '';
    const fromAccount = document.getElementById('revRepayAcc')?.value || '';
    const principal = parseCommaNumber(document.getElementById('revRepayPrincipal')?.value);
    const interest = parseCommaNumber(document.getElementById('revRepayInterest')?.value);

    if (!date) return alert('상환 출금일을 확인해 주세요.');
    if (!fromAccount) return alert('출금 계좌를 선택해 주세요.');
    if (principal <= 0) return alert('상환할 리볼빙 원금을 1원 이상 입력해 주세요.');
    if (principal > curRev) return alert(`상환 원금은 남은 리볼빙 잔액(${curRev.toLocaleString()}원)을 초과할 수 없습니다.`);

    const billingYM = date.slice(0, 7);
    const eventId = 'EV_REV_' + Date.now();
    let autoTxId = null;
    let didPreTransfer = false;

    const preInfo = getCardPreTransferInfo(card);
    const usePreChk = document.getElementById('revRepayUsePre');
    if (preInfo && usePreChk && usePreChk.checked) {
        const preDate = document.getElementById('revRepayPreDate')?.value || date;
        const preAmt = parseCommaNumber(document.getElementById('revRepayPreAmt')?.value) || (principal + interest);
        if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');
        if (preInfo.fromId !== fromAccount) {
            createCardPreTransferTxRecord(card, preInfo.fromId, fromAccount, preDate, preAmt, billingYM, 'card_revolving');
            didPreTransfer = true;
        }
    }

    if (interest > 0) {
        autoTxId = 'TX_REV_INT_' + Date.now();
        const txTypeName = getTypeNameByBehavior('expense');
        const catTree = db.categories[txTypeName] || {};
        const feeMain = catTree['보험·세금·금융'] ? '보험·세금·금융' : (catTree['고정비'] ? '고정비' : (Object.keys(catTree)[0] || '보험·세금·금융'));
        db.transactions.push({
            id: autoTxId,
            date,
            user: card.owner || db.config.defaultUser || db.users[0],
            type: txTypeName,
            catMain: feeMain,
            catSub: '이자·수수료',
            method: fromAccount,
            targetAsset: '',
            memo: `[리볼빙 이자/수수료] ${getAssetLabel(card.id)}`,
            amount: interest,
            installmentMonths: 1,
            linkedCardEventId: eventId
        });
    }

    card.revolving = Math.max(0, curRev - principal);
    db.cardEvents.push({
        id: eventId,
        type: 'revolving_repay',
        date,
        cardId: card.id,
        cardName: card.name,
        billingYM,
        amount: principal,
        principalAmount: principal,
        interestAmount: interest,
        autoTxId,
        fromAccount,
        hasPreTransfer: didPreTransfer,
        memo: `[리볼빙 상환] ${getAssetLabel(card.id)}`
    });

    saveDb();
    openCardDetailModal(cardId);
}

// 건별 청구월 이동 (방식 2: 미니 선택 팝업)
function openShiftBillingMonthModal(cardId, txId) {
    const card = db.assets.find(a => a.id === cardId);
    const tx = db.transactions.find(t => t.id === txId);
    if (!card || !tx) return;

    const months = Number(tx.installmentMonths) || 1;
    const { firstBill, autoFirst, isShifted } = getEffectiveFirstBillingYMForTx(card, tx);
    const prevTarget = addMonthToYM(cfYear, cfMonth, -1);
    const nextTarget = addMonthToYM(cfYear, cfMonth, 1);
    const curSliceDiff = (cfYear - firstBill.y) * 12 + (cfMonth - firstBill.m);
    const origSlice = addMonthToYM(autoFirst.y, autoFirst.m, curSliceDiff);

    const prevYM = formatYM(prevTarget.y, prevTarget.m);
    const nextYM = formatYM(nextTarget.y, nextTarget.m);
    const origYM = formatYM(origSlice.y, origSlice.m);

    const prevSettled = isCardBillingMonthSettled(card, prevYM);
    const nextSettled = isCardBillingMonthSettled(card, nextYM);
    const origSettled = isCardBillingMonthSettled(card, origYM);

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-indigo-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-indigo-900">청구월 이동</h3>
                <p class="text-xs text-gray-600 mt-0.5"><b>${escHtml(tx.memo)}</b> · ${Number(tx.amount).toLocaleString()}원</p>
            </div>
            <button type="button" onclick="openCardDetailModal('${cardId}')" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">뒤로</button>
        </div>

        <div class="bg-indigo-50/60 p-3 rounded-xl border border-indigo-100 text-xs space-y-1">
            <div>실제 결제일: <b>${tx.date}</b> <span class="text-gray-400">(가계부·소비분석 날짜는 그대로 유지)</span></div>
            <div>현재 청구월: <b class="text-indigo-900">${cfYear}년 ${cfMonth}월 청구</b>${isShifted ? ` <span class="text-[11px] text-indigo-700">(원래 ${origSlice.y}년 ${origSlice.m}월)</span>` : ''}</div>
            ${months > 1 ? `<div class="text-[11px] text-pink-700 font-bold pt-0.5">${months}개월 할부 내역은 전체 회차의 청구월이 함께 1개월씩 이동합니다.</div>` : ''}
        </div>

        <div class="space-y-2 text-xs pt-1">
            <button type="button" ${prevSettled ? 'disabled' : ''} onclick="confirmShiftBillingMonth('${cardId}', '${txId}', -1, false)" class="w-full py-2.5 px-3 rounded-xl border font-bold flex justify-between items-center transition ${prevSettled ? 'bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed' : 'bg-white hover:bg-indigo-50 border-indigo-200 text-indigo-900'}">
                <span>◀ 이전 달로 이동 (${prevTarget.y}년 ${prevTarget.m}월 청구)</span>
                <span class="text-[11px]">${prevSettled ? '정산 완료됨' : '이동'}</span>
            </button>
            <button type="button" ${nextSettled ? 'disabled' : ''} onclick="confirmShiftBillingMonth('${cardId}', '${txId}', 1, false)" class="w-full py-2.5 px-3 rounded-xl border font-bold flex justify-between items-center transition ${nextSettled ? 'bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed' : 'bg-white hover:bg-indigo-50 border-indigo-200 text-indigo-900'}">
                <span>▶ 다음 달로 이동 (${nextTarget.y}년 ${nextTarget.m}월 청구)</span>
                <span class="text-[11px]">${nextSettled ? '정산 완료됨' : '이동'}</span>
            </button>
            ${isShifted ? `
                <button type="button" ${origSettled ? 'disabled' : ''} onclick="confirmShiftBillingMonth('${cardId}', '${txId}', 0, true)" class="w-full py-2.5 px-3 rounded-xl border font-bold flex justify-between items-center transition ${origSettled ? 'bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed' : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-900'}">
                    <span>원래 청구월로 되돌리기 (${origSlice.y}년 ${origSlice.m}월)</span>
                    <span class="text-[11px]">${origSettled ? '정산 완료됨' : '원복'}</span>
                </button>` : ''}
        </div>`);
}

function confirmShiftBillingMonth(cardId, txId, deltaMonths, resetToAuto) {
    const card = db.assets.find(a => a.id === cardId);
    const tx = db.transactions.find(t => t.id === txId);
    if (!card || !tx) return;

    const hasPrepay = db.cardEvents.some(e => e.type === 'prepay_item' && e.txId === txId);
    if (hasPrepay) return alert('이미 선결제된 회차가 있는 내역은 청구월을 이동할 수 없습니다.');

    const months = Number(tx.installmentMonths) || 1;
    const { firstBill, autoFirst } = getEffectiveFirstBillingYMForTx(card, tx);
    const autoFirstYM = formatYM(autoFirst.y, autoFirst.m);
    const targetFirst = resetToAuto ? autoFirst : addMonthToYM(firstBill.y, firstBill.m, deltaMonths);
    const targetFirstYM = formatYM(targetFirst.y, targetFirst.m);

    for (let i = 0; i < months; i++) {
        const sliceYMObj = addMonthToYM(targetFirst.y, targetFirst.m, i);
        const sliceYM = formatYM(sliceYMObj.y, sliceYMObj.m);
        if (isCardBillingMonthSettled(card, sliceYM)) {
            return alert(`이미 결제 정산이 완료된 달(${sliceYMObj.y}년 ${sliceYMObj.m}월)로는 이동할 수 없습니다.`);
        }
    }

    if (targetFirstYM === autoFirstYM) {
        delete tx.billingYMOverride;
    } else {
        tx.billingYMOverride = targetFirstYM;
    }
    saveDb();
    openCardDetailModal(cardId);
}

// 신용카드 결제 전 사전 계좌이동 미니 팝업
function openCardPreTransferModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const preInfo = getCardPreTransferInfo(card);
    if (!preInfo) return alert('카드 설정에서 사전이체 원천 계좌를 먼저 지정해 주세요.');

    const bill = computeCardBillForMonth(card, cfYear, cfMonth, false);
    if (findCardBillPreTransferTx(card.id, bill.billingYM)) {
        return alert('이미 이번 달 사전이체가 반영되어 있습니다.');
    }

    const baseAmt = bill.remainingAmount > 0 ? bill.remainingAmount : 0;
    const defaultDate = formatYMD(new Date());

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-blue-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-blue-900">카드 대금 사전이체 반영</h3>
                <p class="text-xs text-gray-600 mt-0.5"><b>${escHtml(getAssetLabel(card.id))}</b> (${cfYear}년 ${cfMonth}월 청구분)</p>
            </div>
            <button type="button" onclick="openCardDetailModal('${card.id}')" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">뒤로</button>
        </div>

        <div class="bg-blue-50/70 p-3 rounded-xl border border-blue-100 text-xs space-y-1">
            <div class="text-blue-900 font-bold">${escHtml(getAssetLabel(preInfo.fromId))} → ${escHtml(getAssetLabel(preInfo.targetId))}</div>
            <div class="text-[11px] text-gray-500">남은 청구 예정액: <b class="text-gray-700">${baseAmt.toLocaleString()}원</b> (더 넉넉하게 이체할 경우 아래에서 수정)</div>
        </div>

        <div class="space-y-3 text-xs pt-1">
            <div>
                <label class="block font-bold text-gray-600 mb-1">실제 이체일</label>
                <div class="flex items-center gap-2">
                    <input type="date" id="cardPreModalDate" value="${defaultDate}" class="flex-1 p-2 border border-gray-300 rounded-xl font-bold">
                    <button type="button" onclick="document.getElementById('cardPreModalDate').value=formatYMD(new Date())" class="px-3 py-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-xl font-bold whitespace-nowrap">오늘</button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-gray-600 mb-1">사전이체 금액 (원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="cardPreModalAmt" oninput="formatCommaInput(this)" value="${baseAmt > 0 ? formatNumberToInput(baseAmt) : ''}" placeholder="이체한 금액 입력" class="w-full p-2.5 pr-8 border border-blue-300 rounded-xl text-sm font-bold text-right focus:outline-none">
                    <button type="button" onclick="clearNumericInput('cardPreModalAmt')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
                <div class="flex flex-wrap gap-1.5 mt-2">
                    <button type="button" onclick="roundUpInputByUnit('cardPreModalAmt', 1000)" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[11px] font-bold">천원 올림</button>
                    <button type="button" onclick="roundUpInputByUnit('cardPreModalAmt', 10000)" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[11px] font-bold">만원 올림</button>
                    ${baseAmt > 0 ? `<button type="button" onclick="setInputExactAmount('cardPreModalAmt', ${baseAmt})" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold">청구 예정액 (${baseAmt.toLocaleString()}원)</button>` : ''}
                </div>
            </div>
        </div>

        <p class="text-[11px] text-gray-400">확인 시 계좌이동 1건만 가계부에 즉시 기록되며, 결제일에 정산할 때 중복 이체 없이 자동 연결됩니다.</p>

        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="openCardDetailModal('${card.id}')" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button type="button" onclick="confirmCardPreTransferModal('${card.id}')" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">이체 반영 확정</button>
        </div>`);
}

function roundUpInputByUnit(inputId, unit) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const cur = parseCommaNumber(inp.value);
    if (cur <= 0) { inp.focus(); return; }
    inp.value = formatNumberToInput(Math.ceil(cur / unit) * unit);
    inp.focus();
}
function setInputExactAmount(inputId, val) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    inp.value = formatNumberToInput(val);
    inp.focus();
}

function confirmCardPreTransferModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const preInfo = getCardPreTransferInfo(card);
    if (!preInfo) return alert('사전이체 설정을 확인해 주세요.');

    const billingYM = formatYM(cfYear, cfMonth);
    if (findCardBillPreTransferTx(card.id, billingYM)) {
        closeCustomModal();
        return alert('이미 이번 달 사전이체가 반영되어 있습니다.');
    }

    const preDate = document.getElementById('cardPreModalDate')?.value || '';
    const preAmt = parseCommaNumber(document.getElementById('cardPreModalAmt')?.value);
    if (!preDate) return alert('실제 이체일을 확인해 주세요.');
    if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');

    createCardPreTransferTxRecord(card, preInfo.fromId, preInfo.targetId, preDate, preAmt, billingYM, 'card_bill');
    saveDb();
    openCardDetailModal(cardId);
}

function cancelCardPreTransferTx(txId, cardId) {
    const preTx = db.transactions.find(t => t.id === txId);
    if (!preTx) return;
    const msg = `'${preTx.memo}' (${preTx.date} · ${Number(preTx.amount).toLocaleString()}원) 사전이체 기록을 취소하고 가계부에서 삭제하시겠습니까?`;
    if (!confirm(msg)) return;
    db.transactions = db.transactions.filter(t => t.id !== txId);
    saveDb();
    if (cardId) openCardDetailModal(cardId);
}

function getBankAccountOptionsHtml(selectedAccId) {
    const selId = resolveToAssetId(selectedAccId);
    const rawList = db.assets.filter(a => (a.group === 'bank' && a.type !== '선불·상품권' && a.type !== '실물자산') || (a.group === 'debt' && a.type === '마이너스통장'));
    return sortAssetsByOwnerTypeName(filterAssetsForSelect(rawList, selId ? [selId] : []))
        .map(b => `<option value="${escHtml(b.id)}" ${b.id === selId ? 'selected' : ''}>${escHtml(getAssetOptionText(b))}</option>`).join('');
}

function buildInlineCardPreTransferBoxHtml(prefix, preInfo, defaultDate, defaultAmt) {
    if (!preInfo) return '';
    return `
        <div class="bg-blue-50/60 p-3 rounded-xl border border-blue-200 space-y-2">
            <label class="flex items-center space-x-2 cursor-pointer">
                <input type="checkbox" id="${prefix}UsePre" onchange="document.getElementById('${prefix}PreBox').classList.toggle('hidden', !this.checked)" class="rounded accent-blue-600">
                <span class="font-bold text-blue-900">사전 계좌이동 함께 기록 <span class="font-normal text-[11px] text-blue-700">(${escHtml(getAssetLabel(preInfo.fromId))} → ${escHtml(getAssetLabel(preInfo.targetId))})</span></span>
            </label>
            <div id="${prefix}PreBox" class="hidden pt-2 border-t border-blue-200 space-y-2">
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block text-[11px] font-bold text-blue-900 mb-1">사전이체일</label>
                        <input type="date" id="${prefix}PreDate" value="${defaultDate}" class="w-full p-1.5 bg-white border border-blue-200 rounded-lg text-xs font-bold">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-blue-900 mb-1">사전이체 금액 (원)</label>
                        <input type="text" inputmode="numeric" id="${prefix}PreAmt" oninput="formatCommaInput(this)" value="${defaultAmt > 0 ? formatNumberToInput(defaultAmt) : ''}" placeholder="이체 금액" class="w-full p-1.5 bg-white border border-blue-200 rounded-lg text-xs font-bold text-right">
                    </div>
                </div>
                <div class="flex flex-wrap gap-1.5">
                    <button type="button" onclick="roundUpInputByUnit('${prefix}PreAmt', 1000)" class="px-2 py-0.5 bg-white hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[10px] font-bold">천원 올림</button>
                    <button type="button" onclick="roundUpInputByUnit('${prefix}PreAmt', 10000)" class="px-2 py-0.5 bg-white hover:bg-blue-100 border border-blue-200 text-blue-800 rounded-lg text-[10px] font-bold">만원 올림</button>
                </div>
            </div>
        </div>`;
}

function syncItemPrepayPreAmount(amt) {
    const inp = document.getElementById('itemPrepayPreAmt');
    if (inp) inp.value = formatNumberToInput(amt);
}

function openItemPrepayModal(cardId, txId, instIdx, instTotal, billAmt, totalAmt) {
    const card = db.assets.find(a => a.id === cardId), tx = db.transactions.find(t => t.id === txId);
    if (!card || !tx) return;
    let remainIndices = [], remainSum = 0;
    const base = Math.floor(totalAmt / instTotal), rem = totalAmt - (base * instTotal);
    for (let i = instIdx; i <= instTotal; i++) {
        if (!isItemPrepaid(txId, i)) { remainIndices.push(i); remainSum += (i === 1 ? base + rem : base); }
    }
    const isMulti = instTotal > 1 && remainIndices.length > 1;
    const todayStr = formatYMD(new Date());
    const preInfo = getCardPreTransferInfo(card);
    const preBoxHtml = buildInlineCardPreTransferBoxHtml('itemPrepay', preInfo, todayStr, billAmt);

    openCustomModal(`
        <h3 class="title-font text-lg text-orange-800">건별 카드 선결제</h3>
        <p class="text-xs text-gray-600"><b>${escHtml(tx.memo)}</b> (${escHtml(getAssetLabel(card.id))})</p>
        <div class="space-y-3 text-xs pt-1">
            <div><label class="block font-bold text-gray-600 mb-1">선결제 출금일</label><input type="date" id="modalPrepayDate" value="${todayStr}" class="w-full p-2 border border-gray-300 rounded-xl font-bold"></div>
            <div><label class="block font-bold text-gray-600 mb-1">출금 계좌</label><select id="modalPrepayAcc" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${getBankAccountOptionsHtml(card.linkedAccount)}</select></div>
            ${isMulti ? `<div class="bg-orange-50 p-3 rounded-xl border border-orange-200 space-y-2"><div class="font-bold text-orange-900">할부 선결제 범위 선택</div>
                <label class="flex items-center space-x-2 cursor-pointer"><input type="radio" name="itemPrepayScope" value="one" checked onchange="syncItemPrepayPreAmount(${billAmt})"><span>이번 회차(${instIdx}회차)만 (<b>${billAmt.toLocaleString()}원</b>)</span></label>
                <label class="flex items-center space-x-2 cursor-pointer"><input type="radio" name="itemPrepayScope" value="all" onchange="syncItemPrepayPreAmount(${remainSum})"><span>남은 ${remainIndices.length}회차 전체 완납 (<b>${remainSum.toLocaleString()}원</b>)</span></label></div>`
                : `<div class="bg-gray-50 p-3 rounded-xl font-bold text-gray-800">선결제 금액: ${billAmt.toLocaleString()}원</div>`}
            ${preBoxHtml}
        </div>
        <div class="flex justify-end gap-2 pt-2">
            <button onclick="openCardDetailModal('${cardId}')" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">뒤로</button>
            <button onclick="confirmItemPrepay('${cardId}', '${txId}', ${instIdx}, ${billAmt}, ${remainSum}, '${remainIndices.join(',')}')" class="px-4 py-2 btn-orange rounded-xl text-xs shadow-sm">선결제 확정</button>
        </div>`);
}

function confirmItemPrepay(cardId, txId, instIdx, oneAmt, allAmt, remainStr) {
    const card = db.assets.find(a => a.id === cardId), tx = db.transactions.find(t => t.id === txId);
    const scopeEl = document.querySelector('input[name="itemPrepayScope"]:checked'), isAll = scopeEl && scopeEl.value === 'all';
    const prepayDate = document.getElementById('modalPrepayDate').value;
    const fromAccount = document.getElementById('modalPrepayAcc').value;
    const prepayAmt = isAll ? allAmt : oneAmt;
    const billingYM = formatYM(cfYear, cfMonth);

    const preInfo = getCardPreTransferInfo(card);
    const usePreChk = document.getElementById('itemPrepayUsePre');
    if (preInfo && usePreChk && usePreChk.checked) {
        const preDate = document.getElementById('itemPrepayPreDate')?.value || prepayDate;
        const preAmt = parseCommaNumber(document.getElementById('itemPrepayPreAmt')?.value) || prepayAmt;
        if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');
        if (preInfo.fromId !== fromAccount) {
            createCardPreTransferTxRecord(card, preInfo.fromId, fromAccount, preDate, preAmt, billingYM, 'card_prepay', `[사전이체] ${getAssetLabel(card.id)} - ${tx.memo}`);
        }
    }

    db.cardEvents.push({
        id: 'EV_' + Date.now(), type: 'prepay_item', date: prepayDate,
        cardId: card.id, cardName: card.name, billingYM, txId, installmentIndex: instIdx,
        prepaidIndices: isAll ? remainStr.split(',').map(Number) : [instIdx],
        amount: prepayAmt, fromAccount,
        memo: `[선결제] ${getAssetLabel(card.id)} - ${tx.memo}${isAll ? ' (할부 완납)' : ''}`
    });
    closeCustomModal(); saveDb();
}

function openAmountPrepayModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const bill = computeCardBillForMonth(card, cfYear, cfMonth, false);
    const todayStr = formatYMD(new Date());
    const preInfo = getCardPreTransferInfo(card);
    const preBoxHtml = buildInlineCardPreTransferBoxHtml('amtPrepay', preInfo, todayStr, bill.remainingAmount);

    openCustomModal(`
        <h3 class="title-font text-lg text-orange-800">${escHtml(getAssetLabel(card.id))} 금액 선결제</h3>
        <p class="text-xs text-gray-500">${cfYear}년 ${cfMonth}월 남은 청구 예정액: <b>${bill.remainingAmount.toLocaleString()}원</b></p>
        <div class="space-y-3 text-xs pt-1">
            <div><label class="block font-bold text-gray-600 mb-1">선결제 출금일</label><input type="date" id="amtPrepayDate" value="${todayStr}" class="w-full p-2 border border-gray-300 rounded-xl font-bold"></div>
            <div><label class="block font-bold text-gray-600 mb-1">출금 계좌</label><select id="amtPrepayAcc" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${getBankAccountOptionsHtml(card.linkedAccount)}</select></div>
            <div><label class="block font-bold text-gray-600 mb-1">선결제할 금액 (원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="amtPrepayVal" oninput="formatCommaInput(this)" value="${formatNumberToInput(bill.remainingAmount)}" class="w-full p-2 pr-8 border border-orange-300 rounded-xl text-sm font-bold text-right">
                    <button type="button" onclick="clearNumericInput('amtPrepayVal')" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
            </div>
            ${preBoxHtml}
        </div>
        <div class="flex justify-end gap-2 pt-2">
            <button onclick="openCardDetailModal('${cardId}')" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">뒤로</button>
            <button onclick="confirmAmountPrepay('${cardId}')" class="px-4 py-2 btn-orange rounded-xl text-xs shadow-sm">선결제 반영</button>
        </div>`);
}

function confirmAmountPrepay(cardId) {
    const card = db.assets.find(a => a.id === cardId), amount = parseCommaNumber(document.getElementById('amtPrepayVal').value);
    if (amount <= 0) return alert('선결제 금액을 1원 이상 입력해 주세요.');
    const prepayDate = document.getElementById('amtPrepayDate').value;
    const fromAccount = document.getElementById('amtPrepayAcc').value;
    const billingYM = formatYM(cfYear, cfMonth);

    const preInfo = getCardPreTransferInfo(card);
    const usePreChk = document.getElementById('amtPrepayUsePre');
    if (preInfo && usePreChk && usePreChk.checked) {
        const preDate = document.getElementById('amtPrepayPreDate')?.value || prepayDate;
        const preAmt = parseCommaNumber(document.getElementById('amtPrepayPreAmt')?.value) || amount;
        if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');
        if (preInfo.fromId !== fromAccount) {
            createCardPreTransferTxRecord(card, preInfo.fromId, fromAccount, preDate, preAmt, billingYM, 'card_prepay', `[사전이체] ${getAssetLabel(card.id)} 선결제 (${cfMonth}월분)`);
        }
    }

    db.cardEvents.push({
        id: 'EV_' + Date.now(), type: 'prepay_amount', date: prepayDate,
        cardId: card.id, cardName: card.name, billingYM, amount,
        fromAccount, memo: `[선결제] ${getAssetLabel(card.id)} (${cfMonth}월 청구분)`
    });
    closeCustomModal(); saveDb();
}

function openCardSettleModal(cardId) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const bill = computeCardBillForMonth(card, cfYear, cfMonth, false);
    const curRev = Number(card.revolving) || 0;
    const preInfo = getCardPreTransferInfo(card);
    const cardPreTx = findCardBillPreTransferTx(card.id, bill.billingYM);

    let preSectionHtml = '';
    if (cardPreTx) {
        preSectionHtml = `
            <div class="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 text-xs flex flex-wrap justify-between items-center gap-1.5">
                <span class="font-bold text-emerald-800">사전이체 완료 (${cardPreTx.date} · ${Number(cardPreTx.amount).toLocaleString()}원)</span>
                <span class="text-[11px] text-emerald-700">중복 이체 없이 대금 정산만 실행됩니다.</span>
            </div>`;
    } else if (preInfo) {
        preSectionHtml = buildInlineCardPreTransferBoxHtml('settle', preInfo, bill.payDate, bill.remainingAmount);
    }

    const revolvingSectionHtml = curRev > 0
        ? `<div class="bg-gray-50 p-3 rounded-xl border border-gray-200 space-y-2.5">
             <div class="flex justify-between items-center gap-2">
                 <span class="font-bold text-gray-700">리볼빙 처리</span>
                 <span class="text-[11px] font-bold text-rose-600">현재 잔액 ${curRev.toLocaleString()}원</span>
             </div>
             <div class="flex flex-wrap gap-3 text-xs">
                 <label class="flex items-center space-x-1.5 cursor-pointer"><input type="radio" name="settleRevMode" value="none" checked onchange="onSettleRevModeChange(${bill.remainingAmount}, ${curRev})" class="accent-pink-500"><span>없음</span></label>
                 <label class="flex items-center space-x-1.5 cursor-pointer"><input type="radio" name="settleRevMode" value="add" onchange="onSettleRevModeChange(${bill.remainingAmount}, ${curRev})" class="accent-rose-500"><span>신규 이월 (+증가)</span></label>
                 <label class="flex items-center space-x-1.5 cursor-pointer"><input type="radio" name="settleRevMode" value="repay" onchange="onSettleRevModeChange(${bill.remainingAmount}, ${curRev})" class="accent-purple-600"><span class="font-bold text-purple-800">기존 원금 상환 (-차감)</span></label>
             </div>
             <div id="settleRevAddBox" class="hidden pt-1 border-t border-gray-200">
                 <label class="block text-[11px] text-gray-500 mb-1">추가 이월할 리볼빙 금액 (원)</label>
                 <div class="relative">
                     <input type="text" inputmode="numeric" id="settleRevAmt" oninput="formatCommaInput(this); updateSettleDiffPreview(${bill.remainingAmount}, ${curRev})" value="0" placeholder="0" class="w-full p-2 pr-8 bg-white border border-gray-300 rounded-lg text-xs font-bold text-right">
                     <button type="button" onclick="clearNumericInput('settleRevAmt', () => updateSettleDiffPreview(${bill.remainingAmount}, ${curRev}))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                 </div>
             </div>
             <div id="settleRevRepayBox" class="hidden pt-1.5 border-t border-purple-200 space-y-2">
                 <div class="flex justify-between items-center gap-1.5 flex-wrap">
                     <label class="text-[11px] font-bold text-purple-900">함께 상환할 리볼빙 원금 (원)</label>
                     <div class="flex gap-1.5">
                         <button type="button" onclick="setSettleRevRepayFull(${curRev}, ${bill.remainingAmount})" class="px-2 py-0.5 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-lg text-[10px] font-bold">전액</button>
                         <button type="button" onclick="fillSettleActualWithRevRepay(${bill.remainingAmount}, ${curRev})" class="px-2 py-0.5 bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-800 rounded-lg text-[10px] font-bold">출금액 합계 채우기</button>
                     </div>
                 </div>
                 <div class="relative">
                     <input type="text" inputmode="numeric" id="settleRevRepayAmt" oninput="formatCommaInput(this); updateSettleDiffPreview(${bill.remainingAmount}, ${curRev})" value="0" placeholder="상환할 리볼빙 원금" class="w-full p-2 pr-8 bg-white border border-purple-300 rounded-lg text-xs font-bold text-right">
                     <button type="button" onclick="clearNumericInput('settleRevRepayAmt', () => updateSettleDiffPreview(${bill.remainingAmount}, ${curRev}))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                 </div>
             </div>
           </div>`
        : `<div class="bg-gray-50 p-3 rounded-xl border border-gray-200 space-y-2">
             <label class="flex items-center space-x-2 cursor-pointer"><input type="checkbox" id="settleUseRevolving" onchange="document.getElementById('settleRevBox').classList.toggle('hidden', !this.checked); updateSettleDiffPreview(${bill.remainingAmount}, 0)"><span class="font-bold text-gray-700">리볼빙(일부결제 이월) 적용</span></label>
             <div id="settleRevBox" class="hidden"><label class="block text-[11px] text-gray-500 mb-1">이월할 리볼빙 금액 (원)</label>
                 <div class="relative">
                     <input type="text" inputmode="numeric" id="settleRevAmt" oninput="formatCommaInput(this); updateSettleDiffPreview(${bill.remainingAmount}, 0)" value="0" placeholder="0" class="w-full p-2 pr-8 bg-white border border-gray-300 rounded-lg text-xs font-bold text-right">
                     <button type="button" onclick="clearNumericInput('settleRevAmt', () => updateSettleDiffPreview(${bill.remainingAmount}, 0))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                 </div>
             </div>
           </div>`;

    openCustomModal(`
        <h3 class="title-font text-lg text-pink-900">${escHtml(getAssetLabel(card.id))} ${cfMonth}월 결제 대금 정산</h3>
        <div class="bg-pink-50/60 p-3 rounded-xl border border-pink-100 text-xs flex justify-between items-center"><span class="text-gray-600">청구 예정 원금</span><span class="font-bold text-base text-pink-800">${bill.remainingAmount.toLocaleString()}원</span></div>
        <div class="space-y-3 text-xs">
            <div class="grid grid-cols-2 gap-2">
                <div><label class="block font-bold text-gray-600 mb-1">실제 결제일</label><input type="date" id="settleDate" value="${bill.payDate}" class="w-full p-2 border border-gray-300 rounded-xl font-bold"></div>
                <div><label class="block font-bold text-gray-600 mb-1">출금 계좌</label><select id="settleAcc" class="w-full p-2 border border-gray-300 rounded-xl bg-white">${getBankAccountOptionsHtml(card.linkedAccount)}</select></div>
            </div>
            <div><label class="block font-bold text-gray-600 mb-1">실제 통장 출금액 (원)</label>
                <div class="relative">
                    <input type="text" inputmode="numeric" id="settleActual" oninput="formatCommaInput(this); updateSettleDiffPreview(${bill.remainingAmount}, ${curRev})" value="${formatNumberToInput(bill.remainingAmount, true)}" placeholder="금액 입력" class="w-full p-2 pr-8 border border-pink-300 rounded-xl text-sm font-bold text-right">
                    <button type="button" onclick="clearNumericInput('settleActual', () => updateSettleDiffPreview(${bill.remainingAmount}, ${curRev}))" title="금액 지우기" class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-xs font-bold">×</button>
                </div>
                <div id="settleDiffPreview" class="text-[11px] text-gray-500 mt-1">청구 원금과 동일합니다.</div>
            </div>
            ${revolvingSectionHtml}
            ${preSectionHtml}
        </div>
        <div class="flex justify-end gap-2 pt-2">
            <button onclick="openCardDetailModal('${cardId}')" class="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs">뒤로</button>
            <button onclick="confirmCardSettle('${cardId}', ${bill.remainingAmount})" class="px-4 py-2 btn-pink rounded-xl text-xs shadow-sm">결제 대금 정산 확정</button>
        </div>`);
}

function getSettleRevolvingInputs() {
    const modeRadio = document.querySelector('input[name="settleRevMode"]:checked');
    if (modeRadio) {
        const mode = modeRadio.value;
        return {
            mode,
            addAmt: mode === 'add' ? parseCommaNumber(document.getElementById('settleRevAmt')?.value) : 0,
            repayAmt: mode === 'repay' ? parseCommaNumber(document.getElementById('settleRevRepayAmt')?.value) : 0
        };
    }
    const useChk = document.getElementById('settleUseRevolving');
    return {
        mode: (useChk && useChk.checked) ? 'add' : 'none',
        addAmt: (useChk && useChk.checked) ? parseCommaNumber(document.getElementById('settleRevAmt')?.value) : 0,
        repayAmt: 0
    };
}

function onSettleRevModeChange(expectedAmt, curRev) {
    const { mode } = getSettleRevolvingInputs();
    const addBox = document.getElementById('settleRevAddBox');
    const repayBox = document.getElementById('settleRevRepayBox');
    if (addBox) addBox.classList.toggle('hidden', mode !== 'add');
    if (repayBox) repayBox.classList.toggle('hidden', mode !== 'repay');
    updateSettleDiffPreview(expectedAmt, curRev);
}

function setSettleRevRepayFull(curRev, expectedAmt) {
    const inp = document.getElementById('settleRevRepayAmt');
    if (inp) {
        inp.value = formatNumberToInput(curRev);
        updateSettleDiffPreview(expectedAmt, curRev);
    }
}

function fillSettleActualWithRevRepay(expectedAmt, curRev) {
    const repayAmt = parseCommaNumber(document.getElementById('settleRevRepayAmt')?.value);
    const total = expectedAmt + repayAmt;
    const actualInp = document.getElementById('settleActual');
    if (actualInp) actualInp.value = formatNumberToInput(total, true);
    const usePreChk = document.getElementById('settleUsePre');
    const preAmtInp = document.getElementById('settlePreAmt');
    if (preAmtInp && (!usePreChk || !usePreChk.checked)) {
        preAmtInp.value = formatNumberToInput(total);
    }
    updateSettleDiffPreview(expectedAmt, curRev);
}

function updateSettleDiffPreview(expectedAmt, curRev = 0) {
    const actual = parseCommaNumber(document.getElementById('settleActual')?.value);
    const { addAmt, repayAmt } = getSettleRevolvingInputs();
    const el = document.getElementById('settleDiffPreview');
    if (!el) return;

    if (repayAmt > 0 && curRev > 0 && repayAmt > curRev) {
        el.innerHTML = `<span class="text-rose-600 font-bold">리볼빙 상환 원금이 현재 잔액(${curRev.toLocaleString()}원)을 초과했습니다.</span>`;
        return;
    }

    const diff = (actual + addAmt) - (expectedAmt + repayAmt);
    const repayNote = repayAmt > 0 ? `<span class="text-purple-700 font-bold mr-1">[리볼빙 -${repayAmt.toLocaleString()}원]</span>` : '';
    if (diff > 0) el.innerHTML = `${repayNote}<span class="text-rose-600 font-bold">+${diff.toLocaleString()}원 → 이자·수수료 지출 자동 기록</span>`;
    else if (diff < 0) el.innerHTML = `${repayNote}<span class="text-blue-600 font-bold">${diff.toLocaleString()}원 → 청구할인/캐시백 수입 자동 기록</span>`;
    else el.innerHTML = repayAmt > 0
        ? `${repayNote}<span class="text-gray-600">당월 청구 + 리볼빙 상환 원금과 정확히 일치합니다.</span>`
        : '청구 원금과 동일합니다.';
}

function confirmCardSettle(cardId, expectedAmt) {
    const card = db.assets.find(a => a.id === cardId);
    if (!card) return;
    const curRev = Number(card.revolving) || 0;
    const date = document.getElementById('settleDate').value;
    const fromAccount = document.getElementById('settleAcc').value;
    const actualAmount = parseCommaNumber(document.getElementById('settleActual').value);
    const { addAmt: revolvingAmount, repayAmt: revolvingRepayAmount } = getSettleRevolvingInputs();

    if (revolvingRepayAmount > curRev) {
        return alert(`상환할 리볼빙 원금은 현재 잔액(${curRev.toLocaleString()}원)을 초과할 수 없습니다.`);
    }

    const diff = (actualAmount + revolvingAmount) - (expectedAmt + revolvingRepayAmount);
    const eventId = 'EV_' + Date.now();
    const billingYM = formatYM(cfYear, cfMonth);
    let autoTxId = null;

    // 정산 팝업에서 '사전 계좌이동 함께 기록' 체크 시 (기존 선반영 이체가 없을 때만)
    const preInfo = getCardPreTransferInfo(card);
    const usePreChk = document.getElementById('settleUsePre');
    if (preInfo && usePreChk && usePreChk.checked && !findCardBillPreTransferTx(card.id, billingYM)) {
        const preDate = document.getElementById('settlePreDate')?.value || date;
        const preAmt = parseCommaNumber(document.getElementById('settlePreAmt')?.value) || actualAmount;
        if (preAmt <= 0) return alert('사전이체 금액을 1원 이상 입력해 주세요.');
        if (preInfo.fromId !== fromAccount) {
            createCardPreTransferTxRecord(card, preInfo.fromId, fromAccount, preDate, preAmt, billingYM, 'card_bill');
        }
    }

    if (diff !== 0) {
        autoTxId = 'TX_DIFF_' + Date.now();
        const isFee = diff > 0;
        const txTypeName = getTypeNameByBehavior(isFee ? 'expense' : 'income');
        const catTree = db.categories[txTypeName] || {};
        const feeMain = catTree['보험·세금·금융'] ? '보험·세금·금융' : (catTree['고정비'] ? '고정비' : (Object.keys(catTree)[0] || '보험·세금·금융'));
        const incMain = catTree['부수입·금융'] ? '부수입·금융' : (catTree['부수입'] ? '부수입' : (Object.keys(catTree)[0] || '부수입·금융'));
        db.transactions.push({
            id: autoTxId, date, user: card.owner || db.config.defaultUser || db.users[0],
            type: txTypeName,
            catMain: isFee ? feeMain : incMain, catSub: isFee ? '이자·수수료' : '캐시백·포인트',
            method: fromAccount, targetAsset: '', memo: isFee ? `[카드수수료/이자] ${getAssetLabel(card.id)}` : `[카드청구할인] ${getAssetLabel(card.id)}`,
            amount: Math.abs(diff), installmentMonths: 1, linkedCardEventId: eventId
        });
    }
    if (revolvingAmount > 0 || revolvingRepayAmount > 0) {
        card.revolving = Math.max(0, curRev + revolvingAmount - revolvingRepayAmount);
    }
    db.cardEvents.push({
        id: eventId, type: 'settlement', date, cardId: card.id, cardName: card.name, billingYM,
        expectedAmount: expectedAmt, actualAmount, revolvingAmount, revolvingRepayAmount, diffAmount: diff, autoTxId, fromAccount,
        memo: `[카드대금결제] ${getAssetLabel(card.id)} (${cfMonth}월분)`
    });
    closeCustomModal(); saveDb();
}

function cancelCardEvent(eventId, reopenCardId = '') {
    const ev = db.cardEvents.find(e => e.id === eventId);
    if (!ev) return;

    const hasPreTx = (ev.type === 'settlement' && !!findCardBillPreTransferTx(ev.cardId || resolveToAssetId(ev.cardName), ev.billingYM)) ||
        (ev.type === 'revolving_repay' && !!ev.hasPreTransfer);
    const extraLines = [];
    if (ev.type === 'revolving_repay' && ev.autoTxId) extraLines.push('연결된 리볼빙 이자 지출도 함께 삭제됩니다.');
    if (hasPreTx) extraLines.push('미리 반영해 둔 사전 계좌이동 내역은 그대로 유지됩니다.');

    const msg = extraLines.length > 0
        ? `'${ev.memo}' 기록을 취소하시겠습니까?\n\n(${extraLines.join('\n')})`
        : `'${ev.memo}' 기록을 취소하시겠습니까?`;
    if (!confirm(msg)) return;

    if (ev.type === 'settlement') {
        const card = findAsset(ev.cardId || ev.cardName);
        if (card) {
            if (ev.revolvingAmount > 0) card.revolving = Math.max(0, (Number(card.revolving) || 0) - Number(ev.revolvingAmount));
            if (ev.revolvingRepayAmount > 0) card.revolving = (Number(card.revolving) || 0) + Number(ev.revolvingRepayAmount);
        }
        if (ev.autoTxId) db.transactions = db.transactions.filter(t => t.id !== ev.autoTxId);
    } else if (ev.type === 'revolving_repay') {
        const card = findAsset(ev.cardId || ev.cardName);
        const principal = Number(ev.principalAmount !== undefined ? ev.principalAmount : ev.amount) || 0;
        if (card && principal > 0) {
            card.revolving = (Number(card.revolving) || 0) + principal;
        }
        if (ev.autoTxId) db.transactions = db.transactions.filter(t => t.id !== ev.autoTxId);
    }

    db.cardEvents = db.cardEvents.filter(e => e.id !== eventId);
    saveDb();
    if (reopenCardId) openCardDetailModal(reopenCardId);
}

function changeCfMonth(delta) {
    const next = addMonthToYM(cfYear, cfMonth, delta);
    cfYear = next.y; cfMonth = next.m; cfSelectedDate = `${cfYear}-${String(cfMonth).padStart(2, '0')}-01`;
    renderTab2();
}
function goCfToday() {
    const now = new Date(); cfYear = now.getFullYear(); cfMonth = now.getMonth() + 1; cfSelectedDate = formatYMD(now); renderTab2();
}
function onCfAccountChange(val) { cfAccountFilter = val; renderTab2(); }
function switchCfViewMode(mode) {
    cfViewMode = mode;
    document.getElementById('cfCalendarContainer').classList.toggle('hidden', mode !== 'calendar');
    document.getElementById('cfListContainer').classList.toggle('hidden', mode !== 'list');
    document.getElementById('cfViewModeCal').className = mode === 'calendar' ? "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg bg-white text-gray-800 shadow-sm whitespace-nowrap" : "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg text-gray-500 whitespace-nowrap";
    document.getElementById('cfViewModeList').className = mode === 'list' ? "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg bg-white text-gray-800 shadow-sm whitespace-nowrap" : "px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold rounded-lg text-gray-500 whitespace-nowrap";
}

function renderCfCalendarView(entries) {
    const startDow = Number(db.config.startDayOfWeek) || 0;
    const daysSun = [
        { label: '일', cls: 'text-rose-500' }, { label: '월', cls: '' }, { label: '화', cls: '' },
        { label: '수', cls: '' }, { label: '목', cls: '' }, { label: '금', cls: '' }, { label: '토', cls: 'text-blue-500' }
    ];
    document.getElementById('cfCalendarWeekdays').innerHTML = (startDow === 1 ? [...daysSun.slice(1), daysSun[0]] : daysSun).map(d => `<div class="${d.cls}">${d.label}</div>`).join('');

    const lastDay = new Date(cfYear, cfMonth, 0).getDate();
    const mStart = `${cfYear}-${String(cfMonth).padStart(2, '0')}-01`;
    const mEnd = `${cfYear}-${String(cfMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const pendingDues = getSpecificPendingDueListForRange(mStart, mEnd);
    renderSpecificDueBanner('tab2SpecificDueBanner', pendingDues, cfYear, cfMonth);
    const dueByDate = {};
    pendingDues.forEach(it => {
        if (!dueByDate[it.date]) dueByDate[it.date] = [];
        dueByDate[it.date].push(it);
    });

    const dayMap = {};
    entries.forEach(e => {
        if (!dayMap[e.date]) dayMap[e.date] = { in: 0, out: 0, sched: 0 };
        if (e.kind === 'in') dayMap[e.date].in += e.amount;
        else if (e.kind === 'out') dayMap[e.date].out += e.amount;
        else dayMap[e.date].sched += e.amount;
    });

    const grid = document.getElementById('cfCalendarGrid'); grid.innerHTML = '';
    const firstDate = new Date(cfYear, cfMonth - 1, 1);
    for (let i = 0; i < (firstDate.getDay() - startDow + 7) % 7; i++) grid.appendChild(document.createElement('div'));
    const todayStr = formatYMD(new Date());

    for (let d = 1; d <= lastDay; d++) {
        const dStr = `${cfYear}-${String(cfMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dow = new Date(cfYear, cfMonth - 1, d).getDay(), info = dayMap[dStr], { hols, annivs } = getDaySpecialInfo(dStr), dues = dueByDate[dStr] || [];
        const isHol = hols.length > 0, isSel = (dStr === cfSelectedDate), isToday = (dStr === todayStr);
        const cell = document.createElement('div');
        cell.onclick = () => { cfSelectedDate = dStr; renderCfCalendarView(entries); };
        cell.className = `p-1.5 rounded-xl border min-h-[86px] flex flex-col justify-between cursor-pointer transition ${
            isSel ? 'bg-pink-100/70 border-pink-400 ring-2 ring-pink-200' : 'bg-white border-gray-100 hover:border-pink-300 hover:bg-pink-50/30'
        }`;
        const dayColor = (dow === 0 || isHol) ? 'text-rose-500' : (dow === 6 ? 'text-blue-500' : 'text-gray-700');
        cell.innerHTML = `
            <div>
                <div class="flex justify-between items-center gap-1">
                    <span class="text-[11px] font-bold ${dayColor} shrink-0">${d}</span>
                    ${isToday ? '<span class="text-[9px] bg-pink-400 text-white px-1 rounded font-bold shrink-0">오늘</span>' : ''}
                    ${!isToday && isHol ? `<span class="text-[9px] text-rose-500 font-medium truncate">${escHtml(hols[0])}</span>` : ''}
                </div>
                ${isToday && isHol ? `<div class="text-[9px] text-rose-500 font-medium truncate leading-tight">${escHtml(hols[0])}</div>` : ''}
                ${annivs.length > 0 ? `<div class="mt-0.5 text-[9px] bg-pink-50 text-pink-700 px-1 rounded font-bold truncate">${escHtml(annivs.map(a => a.name).join(', '))}</div>` : ''}
                ${dues.length > 0 ? `<div class="mt-0.5 text-[9px] bg-orange-50 text-orange-700 px-1 rounded font-bold truncate">납부: ${escHtml(dues.map(x => x.name).join(', '))}</div>` : ''}
            </div>
            <div class="space-y-0.5 text-right leading-tight mt-1">
                ${info && info.in > 0 ? `<div class="text-[10px] text-blue-600 font-bold truncate">+${info.in.toLocaleString()}</div>` : ''}
                ${info && info.out > 0 ? `<div class="text-[10px] text-rose-500 font-bold truncate">-${info.out.toLocaleString()}</div>` : ''}
                ${info && info.sched > 0 ? `<div class="text-[10px] text-orange-500 font-bold truncate">예정 -${info.sched.toLocaleString()}</div>` : ''}
            </div>`;
        grid.appendChild(cell);
    }
    renderCfSelectedDayPanel(entries, dueByDate[cfSelectedDate] || []);
}

function renderCfSelectedDayPanel(entries, dayDues = []) {
    document.getElementById('cfSelectedDayTitle').textContent = `${cfSelectedDate} 결제·출금 상세`;
    document.getElementById('cfSelectedDayBadges').innerHTML = renderSpecialBadgesHtml(cfSelectedDate);
    const dayEntries = entries.filter(e => e.date === cfSelectedDate);
    document.getElementById('cfSelectedDayCount').textContent = dayDues.length > 0
        ? `입출금 ${dayEntries.length}건 · 납부예정 ${dayDues.length}건`
        : `총 ${dayEntries.length}건`;

    const listEl = document.getElementById('cfSelectedDayList');
    if (dayEntries.length === 0 && dayDues.length === 0) {
        listEl.innerHTML = `<div class="text-xs text-gray-400 py-3 text-center bg-white rounded-xl border border-pink-100">이 날짜에 예정되거나 발생한 입출금이 없습니다.</div>`;
        return;
    }

    const dueHtml = renderPendingDueCardsHtml(dayDues, cfYear, cfMonth);
    const entryHtml = dayEntries.map(e => {
        const badge = e.kind === 'in' ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px]">입금</span>` : (e.kind === 'out' ? `<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-[10px]">출금</span>` : `<span class="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold text-[10px]">결제 예정</span>`);
        const amtColor = e.kind === 'in' ? 'text-blue-600' : (e.kind === 'out' ? 'text-rose-500' : 'text-orange-500');
        return `
            <div class="bg-white p-3 rounded-xl border border-pink-100 flex flex-wrap justify-between items-center gap-2 text-xs">
                <div class="space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">${badge}<span class="font-bold text-gray-800">${e.accountId ? getAssetLabelHtml(e.accountId) : escHtml(e.account)}</span><span class="text-gray-700">${escHtml(e.title)}${e.cardClosed ? '<span class="inline-block text-[9px] px-1 py-0.5 rounded bg-gray-200 text-gray-600 font-bold leading-none whitespace-nowrap align-middle ml-1">해지</span>' : ''}</span></div>
                    <div class="text-[11px] text-gray-400">${escHtml(e.sub)}</div>
                </div>
                <div class="flex items-center gap-2 ml-auto">
                    <span class="font-bold text-sm ${amtColor}">${e.kind === 'in' ? '+' : '-'}${e.amount.toLocaleString()}원</span>
                    ${e.sourceType === 'cardEvent' ? `<button onclick="cancelCardEvent('${e.eventId}')" class="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-bold text-[11px]">취소</button>` : ''}
                </div>
            </div>`;
    }).join('');
    listEl.innerHTML = dueHtml + entryHtml;
}

function renderCfListView(passedEntries) {
    const entries = passedEntries || getCashflowEntriesForMonth(cfYear, cfMonth);
    const statusFilter = document.getElementById('cfListStatusFilter').value;
    const keyword = document.getElementById('cfListSearchInput').value.trim().toLowerCase();
    let filtered = statusFilter === '전체' ? entries : entries.filter(e => e.kind === statusFilter);
    if (keyword) filtered = filtered.filter(e => [e.account, e.title, e.sub].some(v => (v || '').toLowerCase().includes(keyword)));

    const tbody = document.getElementById('cfListTableBody');
    const cardList = document.getElementById('cfListCardContainer');

    if (filtered.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-gray-400">조건에 맞는 입출금 내역이 없습니다.</td></tr>`;
        if (cardList) cardList.innerHTML = `<div class="bg-gray-50 p-8 rounded-2xl border border-gray-200 text-center text-xs text-gray-400">조건에 맞는 입출금 내역이 없습니다.</div>`;
        return;
    }

    // 1. PC 표 형태 렌더링
    if (tbody) {
        tbody.innerHTML = filtered.map(e => {
            const badge = e.kind === 'in' ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px]">입금</span>` : (e.kind === 'out' ? `<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-[10px]">출금</span>` : `<span class="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold text-[10px]">예정</span>`);
            const amtColor = e.kind === 'in' ? 'text-blue-600' : (e.kind === 'out' ? 'text-rose-500' : 'text-orange-500');
            return `
                <tr class="hover:bg-pink-50/30">
                    <td class="py-2.5 px-3 text-gray-500 whitespace-nowrap">${e.date}</td>
                    <td class="py-2.5 px-3 whitespace-nowrap">${badge}</td>
                    <td class="py-2.5 px-3 font-bold text-gray-700 whitespace-nowrap">${e.accountId ? getAssetLabelHtml(e.accountId) : escHtml(e.account)}</td>
                    <td class="py-2.5 px-3 text-gray-800 min-w-[160px] leading-snug">${escHtml(e.title)}${e.cardClosed ? '<span class="inline-block text-[9px] px-1 py-0.5 rounded bg-gray-200 text-gray-600 font-bold leading-none whitespace-nowrap align-middle ml-1">해지</span>' : ''} <span class="text-[10px] text-gray-400 ml-1">${escHtml(e.sub)}</span></td>
                    <td class="py-2.5 px-3 text-right font-bold whitespace-nowrap ${amtColor}">${e.kind === 'in' ? '+' : '-'}${e.amount.toLocaleString()}원</td>
                    <td class="py-2.5 px-3 text-center whitespace-nowrap">${e.sourceType === 'cardEvent' ? `<button onclick="cancelCardEvent('${e.eventId}')" class="px-2 py-0.5 bg-red-50 hover:bg-red-100 rounded text-red-600 font-bold">취소</button>` : '<span class="text-gray-300">-</span>'}</td>
                </tr>`;
        }).join('');
    }

    // 2. 모바일 카드형 리스트 렌더링
    if (cardList) {
        cardList.innerHTML = filtered.map(e => {
            const badge = e.kind === 'in'
                ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px] whitespace-nowrap">입금</span>`
                : (e.kind === 'out'
                    ? `<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-[10px] whitespace-nowrap">출금</span>`
                    : `<span class="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-bold text-[10px] whitespace-nowrap">예정</span>`);
            const amtColor = e.kind === 'in' ? 'text-blue-600' : (e.kind === 'out' ? 'text-rose-500' : 'text-orange-500');
            const shortDate = e.date ? e.date.slice(2).replace(/-/g, '.') : '';

            return `
                <div class="bg-white p-3 rounded-2xl border border-pink-100 space-y-1.5 text-xs">
                    <div class="flex justify-between items-center gap-2">
                        <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span class="text-[11px] font-bold text-gray-500 whitespace-nowrap">${shortDate}</span>
                            ${badge}
                            <span class="font-bold text-gray-700 truncate">${e.accountId ? getAssetLabelHtml(e.accountId) : escHtml(e.account)}</span>
                        </div>
                        <span class="font-bold text-sm shrink-0 whitespace-nowrap ${amtColor}">${e.kind === 'in' ? '+' : '-'}${e.amount.toLocaleString()}원</span>
                    </div>
                    <div class="text-sm font-bold text-gray-800 leading-snug break-words">${escHtml(e.title)}${e.cardClosed ? '<span class="inline-block text-[9px] px-1 py-0.5 rounded bg-gray-200 text-gray-600 font-bold leading-none whitespace-nowrap align-middle ml-1">해지</span>' : ''}</div>
                    <div class="flex justify-between items-center gap-2 pt-1.5 border-t border-gray-100">
                        <span class="text-[11px] text-gray-500 truncate">${escHtml(e.sub)}</span>
                        ${e.sourceType === 'cardEvent'
                            ? `<button onclick="cancelCardEvent('${e.eventId}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-bold text-[11px] shrink-0">취소</button>`
                            : ''}
                    </div>
                </div>`;
        }).join('');
    }
}

function openCustomModal(html) {
    const body = document.getElementById('customModalBody');
    body.innerHTML = html;
    applyKoreanInputHints(body);
    document.getElementById('customModal').classList.remove('hidden');
}
function closeCustomModal() { document.getElementById('customModal').classList.add('hidden'); }


    // app 3부 내용 시작

// =========================================================
// [6. 설정] 로직
// =========================================================
function switchSubTab(subId) {
    document.querySelectorAll('.sub-tab-content').forEach(el => el.classList.add('hidden'));
    const targetEl = document.getElementById(subId);
    if (targetEl) targetEl.classList.remove('hidden');
    document.querySelectorAll('.sub-tab-btn').forEach(btn => {
        btn.className = "sub-tab-btn py-2 sm:py-2.5 px-2 rounded-xl text-xs font-bold text-gray-600 transition whitespace-nowrap";
    });
    const activeBtn = document.getElementById('btn-' + subId);
    if (activeBtn) {
        activeBtn.className = "sub-tab-btn sub-tab-active py-2 sm:py-2.5 px-2 rounded-xl text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 transition whitespace-nowrap";
    }
}

function renderAllSettings() {
    applyTheme(db.config.theme);
    document.getElementById('cfgAppTitle').value = db.config.appTitle;
    document.getElementById('cfgStartDayOfWeek').value = db.config.startDayOfWeek;
    document.getElementById('cfgStartDayOfMonth').value = db.config.startDayOfMonth;
    document.getElementById('cfgMonthlyBudget').value = formatNumberToInput(db.config.monthlyBudget, true);
    document.getElementById('cfgSavingsGoal').value = formatNumberToInput(db.config.savingsGoal, true);

    const fixedExpected = (typeof getMonthlyFixedExpenseHint === 'function')
        ? getMonthlyFixedExpenseHint()
        : (db.autoTransfers || []).filter(a => a.active !== false && a.cycleType !== 'specific' && (getTypeBehavior(a.type) === 'expense' || !!a.includeInExpense)).reduce((s, a) => s + (Number(a.amount) || 0), 0);
    const hintEl = document.getElementById('cfgFixedRefHint');
    if (hintEl) hintEl.textContent = `참고: 등록된 매월 예상 고정비 합계 ${fixedExpected.toLocaleString()}원`;

    const defUserSel = document.getElementById('cfgDefaultUser');
    defUserSel.innerHTML = db.users.map(u => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
    defUserSel.value = db.users.includes(db.config.defaultUser) ? db.config.defaultUser : db.users[0];

    const defTypeSel = document.getElementById('cfgDefaultType');
    defTypeSel.innerHTML = db.txTypes.map(t => `<option value="${escHtml(t.name)}">${escHtml(t.name)}</option>`).join('');
    defTypeSel.value = db.txTypes.some(t => t.name === db.config.defaultType) ? db.config.defaultType : (db.txTypes[0]?.name || '');
    updateDefaultCatDropdown();
    if (db.config.defaultCatMain) document.getElementById('cfgDefaultCatMain').value = db.config.defaultCatMain;

    renderUsers(); renderCategories(); renderAssets(); renderAnniversaries();
}

function updateDefaultCatDropdown() {
    const mains = Object.keys(db.categories[document.getElementById('cfgDefaultType').value] || {});
    document.getElementById('cfgDefaultCatMain').innerHTML = mains.map(m => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join('');
}

function saveBasicSettings() {
    db.config.theme = document.getElementById('cfgTheme').value || 'pastel';
    db.config.appTitle = document.getElementById('cfgAppTitle').value.trim() || '나만의 자산노트';
    db.config.startDayOfWeek = Number(document.getElementById('cfgStartDayOfWeek').value);
    db.config.startDayOfMonth = Number(document.getElementById('cfgStartDayOfMonth').value);
    db.config.monthlyBudget = parseCommaNumber(document.getElementById('cfgMonthlyBudget').value);
    db.config.savingsGoal = parseCommaNumber(document.getElementById('cfgSavingsGoal').value);
    db.config.defaultUser = document.getElementById('cfgDefaultUser').value;
    db.config.defaultType = document.getElementById('cfgDefaultType').value;
    db.config.defaultCatMain = document.getElementById('cfgDefaultCatMain').value;
    saveDb();
    alert('기본 화면 설정 및 테마가 저장되었습니다.');
}

function renderUsers() {
    document.getElementById('userListTableBody').innerHTML = db.users.map((u, idx) => `
        <tr class="hover:bg-pink-50/40"><td class="py-3 px-4 font-bold text-gray-800">${escHtml(u)}</td>
        <td class="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
            <button onclick="editUser(${idx})" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold">수정</button>
            <button onclick="deleteUser(${idx})" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold">삭제</button>
        </td></tr>`).join('');
}
function addUser() {
    const inp = document.getElementById('newUserName'), name = inp.value.trim();
    if (!name) return alert('사용자 이름을 입력해 주세요.');
    if (db.users.includes(name)) return alert('이미 등록된 이름입니다.');
    db.users.push(name); inp.value = ''; saveDb();
}
function editUser(idx) {
    const oldName = db.users[idx], newName = prompt(`'${oldName}' 사용자의 새 이름:`, oldName);
    if (newName && newName.trim() && newName.trim() !== oldName) {
        const trimmed = newName.trim();
        if (db.users.includes(trimmed)) return alert('이미 존재하는 이름입니다.');
        db.users[idx] = trimmed;
        if (db.config.defaultUser === oldName) db.config.defaultUser = trimmed;
        if (Array.isArray(selectedGlobalUsers)) {
            selectedGlobalUsers = selectedGlobalUsers.map(u => u === oldName ? trimmed : u);
        }
        db.transactions.forEach(t => { if (t.user === oldName) t.user = trimmed; });
        db.autoTransfers.forEach(a => { if (a.user === oldName) a.user = trimmed; });
        db.assets.forEach(a => { if (a.owner === oldName) a.owner = trimmed; });
        (db.assetSnapshots || []).forEach(s => {
            if (s.ownerScope === oldName) s.ownerScope = trimmed;
            (s.bankItems || []).forEach(b => { if (b.owner === oldName) b.owner = trimmed; });
            (s.debtItems || []).forEach(d => { if (d.owner === oldName) d.owner = trimmed; });
            (s.cardDebtItems || []).forEach(c => { if (c.owner === oldName) c.owner = trimmed; });
        });
        saveDb();
    }
}
function deleteUser(idx) {
    if (db.users.length <= 1) return alert('최소 1명의 사용자는 남아있어야 합니다.');
    const target = db.users[idx];
    if (confirm(`'${target}' 사용자를 삭제하시겠습니까?`)) {
        db.users.splice(idx, 1);
        if (Array.isArray(selectedGlobalUsers)) {
            selectedGlobalUsers = selectedGlobalUsers.filter(u => u !== target);
        }
        saveDb();
    }
}

function selectCatType(t) { selectedCatType = t; selectedMainCat = Object.keys(db.categories[t] || {})[0] || ''; renderCategories(); }
function selectMainCategory(m) { selectedMainCat = m; renderCategories(); }

function renderCategories() {
    if (!db.txTypes.some(t => t.name === selectedCatType)) selectedCatType = db.txTypes[0]?.name || '';
    document.getElementById('txTypeList').innerHTML = db.txTypes.map(t => {
        const isSel = t.name === selectedCatType, meta = BEHAVIOR_LABELS[t.behavior] || BEHAVIOR_LABELS.expense;
        return `<div onclick="selectCatType('${t.name.replace(/'/g, "\\'")}')" class="flex justify-between items-center p-2.5 rounded-xl border cursor-pointer transition ${isSel ? 'bg-amber-100 border-amber-400 font-bold text-amber-900' : 'bg-gray-50 border-gray-200 hover:bg-amber-50/50 text-gray-700'}">
            <div class="min-w-0 pr-1"><div class="text-xs truncate">${escHtml(t.name)}</div><span class="inline-block mt-0.5 text-[10px] px-1.5 rounded border ${meta.badge}">${meta.text}</span></div>
            <div class="space-x-1 shrink-0" onclick="event.stopPropagation()">
                <button onclick="openEditTypeModal('${t.id}')" class="px-2 py-0.5 bg-white border border-gray-300 rounded text-[11px]">수정</button>
                <button onclick="deleteTxType('${t.id}')" class="px-2 py-0.5 bg-white border border-red-200 rounded text-[11px] text-red-600">삭제</button>
            </div></div>`;
    }).join('');

    document.getElementById('currentCatTypeLabel').textContent = selectedCatType || '-';
    const mainObj = db.categories[selectedCatType] || {}, mains = Object.keys(mainObj);
    if (!mains.includes(selectedMainCat)) selectedMainCat = mains[0] || '';
    document.getElementById('mainCategoryList').innerHTML = mains.length === 0 ? `<div class="text-xs text-gray-400 py-8 text-center">등록된 대분류가 없습니다.</div>` : mains.map(m => {
        const isSel = m === selectedMainCat, escM = m.replace(/'/g, "\\'");
        return `<div onclick="selectMainCategory('${escM}')" class="flex justify-between items-center p-2.5 rounded-xl border cursor-pointer transition ${isSel ? 'bg-amber-100 border-amber-400 font-bold text-amber-900' : 'bg-gray-50 border-gray-200 hover:bg-amber-50/50 text-gray-700'}">
            <div class="flex items-center space-x-1.5 min-w-0 pr-1"><span class="text-xs truncate">${escHtml(m)}</span><span class="text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${isSel ? 'bg-amber-300 text-amber-900' : 'bg-gray-200 text-gray-600'}">${(mainObj[m] || []).length}</span></div>
            <div class="space-x-1 shrink-0" onclick="event.stopPropagation()">
                <button onclick="editMainCategory('${escM}')" class="px-2 py-0.5 bg-white border border-gray-300 rounded text-[11px]">수정</button>
                <button onclick="deleteMainCategory('${escM}')" class="px-2 py-0.5 bg-white border border-red-200 rounded text-[11px] text-red-600">삭제</button>
            </div></div>`;
    }).join('');

    document.getElementById('selectedMainCatBadge').textContent = selectedMainCat || '대분류 선택';
    const subEl = document.getElementById('subCategoryList');
    if (!selectedMainCat) { subEl.innerHTML = `<div class="text-xs text-gray-400 py-8 text-center">대분류를 먼저 선택해 주세요.</div>`; return; }
    const subs = mainObj[selectedMainCat] || [];
    subEl.innerHTML = subs.length === 0 ? `<div class="text-xs text-gray-400 py-8 text-center">등록된 소분류가 없습니다.</div>` : subs.map((s, idx) => `
        <div class="flex justify-between items-center p-2.5 rounded-xl bg-gray-50 border border-gray-200">
            <span class="text-xs font-medium text-gray-800 truncate pr-1">${escHtml(s)}</span>
            <div class="space-x-1 shrink-0"><button onclick="editSubCategory(${idx})" class="px-2 py-0.5 bg-white border border-gray-300 rounded text-[11px]">수정</button><button onclick="deleteSubCategory(${idx})" class="px-2 py-0.5 bg-white border border-red-200 rounded text-[11px] text-red-600">삭제</button></div>
        </div>`).join('');
}

function addTxType() {
    const inp = document.getElementById('newTxTypeName'), name = inp.value.trim();
    if (!name) return alert('구분 이름을 입력해 주세요.');
    if (db.txTypes.some(t => t.name === name)) return alert('이미 존재하는 이름입니다.');
    db.txTypes.push({ id: 'T_' + Date.now(), name, behavior: document.getElementById('newTxTypeBehavior').value });
    if (!db.categories[name]) db.categories[name] = {};
    selectedCatType = name; selectedMainCat = ''; inp.value = ''; saveDb();
}
function openEditTypeModal(id) {
    const item = db.txTypes.find(t => t.id === id); if (!item) return;
    document.getElementById('editTypeId').value = item.id;
    document.getElementById('editTypeNameInput').value = item.name;
    document.getElementById('editTypeBehaviorSelect').value = item.behavior;
    document.getElementById('editTypeModal').classList.remove('hidden');
}
function closeEditTypeModal() { document.getElementById('editTypeModal').classList.add('hidden'); }
function saveEditedTxType() {
    const id = document.getElementById('editTypeId').value, newName = document.getElementById('editTypeNameInput').value.trim();
    const item = db.txTypes.find(t => t.id === id); if (!item || !newName) return;
    const oldName = item.name;
    if (newName !== oldName && db.txTypes.some(t => t.name === newName)) return alert('이미 존재하는 이름입니다.');
    item.name = newName; item.behavior = document.getElementById('editTypeBehaviorSelect').value;
    if (newName !== oldName) {
        db.categories[newName] = db.categories[oldName] || {}; delete db.categories[oldName];
        if (db.config.defaultType === oldName) db.config.defaultType = newName;
        if (selectedCatType === oldName) selectedCatType = newName;
        db.transactions.forEach(t => { if (t.type === oldName) t.type = newName; });
        db.autoTransfers.forEach(a => { if (a.type === oldName) a.type = newName; });
    }
    closeEditTypeModal(); saveDb();
}
function deleteTxType(id) {
    if (db.txTypes.length <= 1) return alert('최소 1개의 구분은 남아있어야 합니다.');
    const item = db.txTypes.find(t => t.id === id);
    if (item && confirm(`'${item.name}' 구분을 삭제하시겠습니까?`)) {
        db.txTypes = db.txTypes.filter(t => t.id !== id); delete db.categories[item.name];
        if (selectedCatType === item.name) selectedCatType = db.txTypes[0].name;
        saveDb();
    }
}
function addMainCategory() {
    const inp = document.getElementById('newMainCatInput'), name = inp.value.trim();
    if (!selectedCatType || !name) return;
    if (!db.categories[selectedCatType]) db.categories[selectedCatType] = {};
    if (db.categories[selectedCatType][name]) return alert('이미 존재하는 대분류입니다.');
    db.categories[selectedCatType][name] = []; selectedMainCat = name; inp.value = ''; saveDb();
}
function editMainCategory(oldName) {
    const newName = prompt(`'${oldName}' 대분류의 새 이름:`, oldName);
    if (newName && newName.trim() && newName.trim() !== oldName) {
        const trimmed = newName.trim();
        if (db.categories[selectedCatType][trimmed]) return alert('이미 존재하는 이름입니다.');
        const updated = {};
        Object.keys(db.categories[selectedCatType]).forEach(k => { updated[k === oldName ? trimmed : k] = db.categories[selectedCatType][k]; });
        db.categories[selectedCatType] = updated;
        if (selectedMainCat === oldName) selectedMainCat = trimmed;
        if (db.config.defaultType === selectedCatType && db.config.defaultCatMain === oldName) db.config.defaultCatMain = trimmed;
        db.transactions.forEach(t => { if (t.type === selectedCatType && t.catMain === oldName) t.catMain = trimmed; });
        db.autoTransfers.forEach(a => { if (a.type === selectedCatType && a.catMain === oldName) a.catMain = trimmed; });
        saveDb();
    }
}
function deleteMainCategory(name) {
    if (confirm(`'${name}' 대분류를 삭제하시겠습니까?`)) { delete db.categories[selectedCatType][name]; saveDb(); }
}
function addSubCategory() {
    const inp = document.getElementById('newSubCatInput'), name = inp.value.trim();
    if (!selectedMainCat || !name) return;
    const subs = db.categories[selectedCatType][selectedMainCat];
    if (subs.includes(name)) return alert('이미 등록된 소분류입니다.');
    subs.push(name); inp.value = ''; saveDb();
}
function editSubCategory(idx) {
    const subs = db.categories[selectedCatType][selectedMainCat], oldName = subs[idx];
    const newName = prompt(`'${oldName}' 소분류의 새 이름:`, oldName);
    if (newName && newName.trim() && newName.trim() !== oldName) {
        const trimmed = newName.trim();
        if (subs.includes(trimmed)) return alert('이미 존재하는 이름입니다.');
        subs[idx] = trimmed;
        db.transactions.forEach(t => { if (t.type === selectedCatType && t.catMain === selectedMainCat && t.catSub === oldName) t.catSub = trimmed; });
        db.autoTransfers.forEach(a => { if (a.type === selectedCatType && a.catMain === selectedMainCat && a.catSub === oldName) a.catSub = trimmed; });
        saveDb();
    }
}
function deleteSubCategory(idx) {
    const subs = db.categories[selectedCatType][selectedMainCat];
    if (confirm(`'${subs[idx]}' 소분류를 삭제하시겠습니까?`)) { subs.splice(idx, 1); saveDb(); }
}

function updateSettingsAssetFilterButtons() {
    const tabAssets = (db.assets || []).filter(a => a.group === activeSettingsAssetTab);
    const activeCnt = tabAssets.filter(a => !a.closed).length;
    const closedCnt = tabAssets.filter(a => !!a.closed).length;
    const filterLabelMap = {
        active: `사용 중 (${activeCnt})`,
        closed: `해지(보관) (${closedCnt})`,
        all: `전체 (${tabAssets.length})`
    };
    ['active', 'closed', 'all'].forEach(f => {
        const btn = document.getElementById('settingsAssetFilter-' + f);
        if (!btn) return;
        btn.textContent = filterLabelMap[f];
        btn.className = (f === settingsAssetFilter)
            ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-900 shadow-sm whitespace-nowrap'
            : 'px-2.5 py-1 rounded-lg text-xs font-bold text-gray-500 whitespace-nowrap';
    });
}

function selectAssetTab(tab) {
    activeSettingsAssetTab = tab;
    ['bank', 'card', 'debt'].forEach(t => {
        document.getElementById('assetSection-' + t).classList.toggle('hidden', t !== tab);
        document.getElementById('assetTab-' + t).className = (t === tab)
            ? "asset-tab-btn px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-500 text-white whitespace-nowrap"
            : "asset-tab-btn px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold text-gray-600 whitespace-nowrap";
    });
    updateSettingsAssetFilterButtons();
}
function toggleCardFields() {
    const isCredit = document.getElementById('cardType').value === '신용카드';
    document.getElementById('creditCardOnlyBox').classList.toggle('hidden', !isCredit);
    const preWrap = document.getElementById('cardPreTransferWrap');
    const preChk = document.getElementById('cardUsePreTransfer');
    if (preWrap) preWrap.classList.toggle('hidden', !isCredit);
    if (!isCredit) {
        if (preChk) preChk.checked = false;
        toggleCardPreTransferFields(false);
    }
}

function toggleCardPreTransferFields(checked) {
    const box = document.getElementById('cardPreTransferBox');
    if (box) box.classList.toggle('hidden', !checked);
    updateCardPreTransferPreview();
}

function updateCardPreTransferPreview() {
    const hintEl = document.getElementById('cardPreTransferRouteHint');
    if (!hintEl) return;
    const fromId = document.getElementById('cardPreTransferFrom')?.value || '';
    const linkedId = document.getElementById('cardLinkedAccount')?.value || '';
    if (!fromId || !linkedId) {
        hintEl.innerHTML = '<span class="text-gray-400">원천 계좌와 연결 출금 계좌를 선택해 주세요.</span>';
        return;
    }
    if (fromId === linkedId) {
        hintEl.innerHTML = '<span class="text-rose-600 font-bold">원천 계좌와 연결 출금 계좌가 같습니다. 돈을 보낼 다른 통장을 선택해 주세요.</span>';
        return;
    }
    hintEl.innerHTML = `흐름: <b>${escHtml(getAssetLabel(fromId))}</b> → <b>${escHtml(getAssetLabel(linkedId))}</b> → 카드 대금 출금 <span class="text-gray-500">(정산·선결제·리볼빙 팝업 연동)</span>`;
}

function toggleCardPerfFields() {
    const chk = document.getElementById('cardTrackPerf');
    const enabled = chk ? chk.checked : true;
    const targetEl = document.getElementById('cardTargetSpend');
    const basisEl = document.getElementById('cardPerfBasis');
    if (targetEl) targetEl.disabled = !enabled;
    if (basisEl) basisEl.disabled = !enabled;
}

function toggleBankSavingFields() {
    const typeEl = document.getElementById('bankType');
    const box = document.getElementById('bankSavingFieldsBox');
    if (box) box.classList.toggle('hidden', !typeEl || typeEl.value !== '예·적금');
}

function toggleDebtSignField() {
    const typeEl = document.getElementById('debtType');
    const isMinus = typeEl && typeEl.value === '마이너스통장';
    const signEl = document.getElementById('debtBalanceSign');
    const labelEl = document.getElementById('debtInitBalanceLabel');
    const hintEl = document.getElementById('debtMinusHint');
    if (signEl) signEl.classList.toggle('hidden', !isMinus);
    if (labelEl) labelEl.textContent = isMinus ? '초기 잔액 (원)' : '남은 원금 (원)';
    if (hintEl) hintEl.classList.toggle('hidden', !isMinus);
}

function toggleSettingsAssetGroup(groupKey) {
    settingsAssetExpanded[groupKey] = !settingsAssetExpanded[groupKey];
    renderAssets();
}

function setSettingsAssetFilter(filter) {
    settingsAssetFilter = filter;
    renderAssets();
}

function populateAssetLinkSelects() {
    const allBanks = db.assets.filter(a => a.group === 'bank');
    const allDebts = db.assets.filter(a => a.group === 'debt');
    const checkingBanks = allBanks.filter(b => b.type !== '선불·상품권' && b.type !== '실물자산' && b.type !== '투자');
    const minusAccounts = allDebts.filter(d => d.type === '마이너스통장');
    const baseLinked = [...checkingBanks, ...minusAccounts];

    const editCardId = document.getElementById('editCardId')?.value || '';
    const editingCard = editCardId ? db.assets.find(a => a.id === editCardId) : null;
    const allowCardLinkedIds = editingCard ? [resolveToAssetId(editingCard.linkedAccount)] : [];
    const allowCardPreIds = editingCard ? [resolveToAssetId(editingCard.preTransferFrom)] : [];

    const editDebtId = document.getElementById('editDebtId')?.value || '';
    const editingDebt = editDebtId ? db.assets.find(a => a.id === editDebtId) : null;
    const allowDebtLinkedIds = editingDebt ? [resolveToAssetId(editingDebt.linkedAccount)] : [];

    const cardAccSel = document.getElementById('cardLinkedAccount');
    if (cardAccSel) {
        const prevCardAcc = cardAccSel.value;
        const cardLinkedList = sortAssetsByOwnerTypeName(filterAssetsForSelect(baseLinked, allowCardLinkedIds));
        cardAccSel.innerHTML = cardLinkedList.map(b => `<option value="${escHtml(b.id)}">${escHtml(getAssetOptionText(b))}</option>`).join('') || '<option value="">통장 등록 필요</option>';
        if (prevCardAcc && cardLinkedList.some(b => b.id === prevCardAcc)) cardAccSel.value = prevCardAcc;
    }

    const cardPreFromSel = document.getElementById('cardPreTransferFrom');
    if (cardPreFromSel) {
        const prevPreFrom = cardPreFromSel.value;
        const preCandidates = sortAssetsByOwnerTypeName(filterAssetsForSelect(baseLinked.filter(b => b.type !== '현금'), allowCardPreIds));
        cardPreFromSel.innerHTML = preCandidates.map(b => `<option value="${escHtml(b.id)}">${escHtml(getAssetOptionText(b))}</option>`).join('') || '<option value="">통장 등록 필요</option>';
        if (prevPreFrom && preCandidates.some(b => b.id === prevPreFrom)) cardPreFromSel.value = prevPreFrom;
    }

    const debtAccSel = document.getElementById('debtLinkedAccount');
    if (debtAccSel) {
        const prevDebtAcc = debtAccSel.value;
        const debtLinkedList = sortAssetsByOwnerTypeName(filterAssetsForSelect(baseLinked, allowDebtLinkedIds));
        debtAccSel.innerHTML = debtLinkedList.map(b => `<option value="${escHtml(b.id)}">${escHtml(getAssetOptionText(b))}</option>`).join('') || '<option value="">통장 등록 필요</option>';
        if (prevDebtAcc && debtLinkedList.some(b => b.id === prevDebtAcc)) debtAccSel.value = prevDebtAcc;
    }

    const editBankId = document.getElementById('editBankId')?.value || '';
    const editingBank = editBankId ? db.assets.find(a => a.id === editBankId) : null;
    const allowBankPayoutIds = editingBank ? [resolveToAssetId(editingBank.payoutAccount)] : [];
    const bankPayoutSel = document.getElementById('bankPayoutAccount');
    if (bankPayoutSel) {
        const prevPayout = bankPayoutSel.value;
        const payoutList = sortAssetsByOwnerTypeName(filterAssetsForSelect(
            baseLinked.filter(b => b.type !== '예·적금' && b.type !== '현금'),
            allowBankPayoutIds
        ));
        bankPayoutSel.innerHTML = '<option value="">(선택 안 함)</option>' +
            payoutList.map(b => `<option value="${escHtml(b.id)}">${escHtml(getAssetOptionText(b))}</option>`).join('');
        if (prevPayout && payoutList.some(b => b.id === prevPayout)) bankPayoutSel.value = prevPayout;
    }
}

function groupAssetsByOwner(sortedList) {
    const map = {};
    const order = [];
    (db.users || []).forEach(u => { map[u] = []; order.push(u); });
    sortedList.forEach(item => {
        const own = item.owner || '미지정';
        if (!map[own]) { map[own] = []; order.push(own); }
        map[own].push(item);
    });
    return order.filter(o => map[o].length > 0).map(o => ({ owner: o, items: map[o] }));
}

function renderAssets() {
    const userOpts = db.users.map(u => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
    ['bankOwner', 'cardOwner', 'debtOwner'].forEach(elId => {
        const el = document.getElementById(elId);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = userOpts;
        el.value = db.users.includes(prev) ? prev : (db.config.defaultUser || db.users[0]);
    });

    const allAssets = db.assets || [];
    updateSettingsAssetFilterButtons();

    const matchAssetFilter = (a) => {
        if (settingsAssetFilter === 'active') return !a.closed;
        if (settingsAssetFilter === 'closed') return !!a.closed;
        return true;
    };
    const emptyMsg = settingsAssetFilter === 'closed' ? '해지(보관)된 항목이 없습니다.' : '등록된 항목이 없습니다.';

    const banks = sortAssetsByOwnerTypeName(allAssets.filter(a => a.group === 'bank' && matchAssetFilter(a)));
    const cards = sortAssetsByOwnerTypeName(allAssets.filter(a => a.group === 'card' && matchAssetFilter(a)));
    const debts = sortAssetsByOwnerTypeName(allAssets.filter(a => a.group === 'debt' && matchAssetFilter(a)));

    populateAssetLinkSelects();
    toggleBankSavingFields();
    toggleCardFields();
    toggleCardPerfFields();
    updateCardPreTransferPreview();
    toggleDebtSignField();

    // 1. 통장·투자·실물 (사용자별 묶음 아코디언)
    const bankWrap = document.getElementById('bankGroupedList');
    if (bankWrap) {
        const groups = groupAssetsByOwner(banks);
        if (groups.length === 0) {
            bankWrap.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-blue-200 text-center text-xs text-gray-400">${emptyMsg}</div>`;
        } else {
            bankWrap.innerHTML = groups.map(g => {
                const gKey = 'bank_' + g.owner;
                const escKey = gKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                const isOpen = !!settingsAssetExpanded[gKey];
                const sumInit = g.items.reduce((s, b) => s + (Number(b.initBalance) || 0), 0);

                const bodyHtml = isOpen ? `
                    <div class="hidden md:block border-t border-blue-100 overflow-x-auto">
                        <table class="w-full text-left text-xs">
                            <thead class="bg-blue-50/70 text-blue-900 border-b border-blue-100">
                                <tr>
                                    <th class="py-2.5 px-4">종류</th>
                                    <th class="py-2.5 px-4">자산명</th>
                                    <th class="py-2.5 px-4 text-right">설정된 초기 잔액</th>
                                    <th class="py-2.5 px-4 text-right">관리</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-100">
                                ${g.items.map(b => {
                                    const savSubParts = [];
                                    if (b.type === '예·적금') {
                                        if (b.savingType) savSubParts.push(b.savingType);
                                        if (b.maturityDate) savSubParts.push(`만기 ${b.maturityDate}`);
                                        if (b.interestRate) savSubParts.push(`연 ${b.interestRate}%`);
                                        if (b.closed && b.closureRecord) {
                                            const cr = b.closureRecord;
                                            savSubParts.push(`${cr.kind === 'early_cancel' ? '중도해지' : '만기수령'} 원금 ${Number(cr.principal || 0).toLocaleString()}원${Number(cr.interest || 0) > 0 ? ` + 이자 ${Number(cr.interest).toLocaleString()}원` : ''}`);
                                        }
                                    }
                                    const closeActionBtn = b.closed
                                        ? (b.closureRecord && typeof undoSavingClosure === 'function'
                                            ? `<button onclick="undoSavingClosure('${b.id}')" class="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded font-bold">만기·해지 원복</button>`
                                            : `<button onclick="reopenAsset('${b.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded font-bold">복구</button>`)
                                        : `<button onclick="openCloseAssetModal('${b.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded font-bold">해지</button>`;
                                    return `
                                    <tr class="hover:bg-blue-50/30 ${b.closed ? 'opacity-65 bg-gray-50/70' : ''}">
                                        <td class="py-2.5 px-4 whitespace-nowrap"><span class="px-2 py-0.5 bg-blue-50 text-blue-800 rounded font-bold">${escHtml(b.type)}</span></td>
                                        <td class="py-2.5 px-4 whitespace-nowrap">
                                            <div class="font-bold text-gray-800">${escHtml(b.name)}${getClosedBadgeHtml(b)}${b.closed && b.closedDate ? `<span class="text-[10px] text-gray-400 font-normal ml-1">${escHtml(b.closedDate)}</span>` : ''}</div>
                                            ${savSubParts.length ? `<div class="text-[10px] text-emerald-700 font-medium mt-0.5">${escHtml(savSubParts.join(' · '))}</div>` : ''}
                                        </td>
                                        <td class="py-2.5 px-4 text-right font-bold whitespace-nowrap">${Number(b.initBalance).toLocaleString()}원</td>
                                        <td class="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                                            ${closeActionBtn}
                                            <button onclick="startEditBank('${b.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded font-bold">수정</button>
                                            <button onclick="deleteAsset('${b.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded font-bold">삭제</button>
                                        </td>
                                    </tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="md:hidden border-t border-blue-100 p-3 space-y-2 bg-blue-50/20">
                        ${g.items.map(b => {
                            const savSubParts = [];
                            if (b.type === '예·적금') {
                                if (b.savingType) savSubParts.push(b.savingType);
                                if (b.maturityDate) savSubParts.push(`만기 ${b.maturityDate}`);
                                if (b.interestRate) savSubParts.push(`연 ${b.interestRate}%`);
                                if (b.closed && b.closureRecord) {
                                    const cr = b.closureRecord;
                                    savSubParts.push(`${cr.kind === 'early_cancel' ? '중도해지' : '만기수령'} 원금 ${Number(cr.principal || 0).toLocaleString()}원${Number(cr.interest || 0) > 0 ? ` + 이자 ${Number(cr.interest).toLocaleString()}원` : ''}`);
                                }
                            }
                            const closeActionBtn = b.closed
                                ? (b.closureRecord && typeof undoSavingClosure === 'function'
                                    ? `<button onclick="undoSavingClosure('${b.id}')" class="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 rounded-lg font-bold text-[11px] text-purple-700">만기·해지 원복</button>`
                                    : `<button onclick="reopenAsset('${b.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 rounded-lg font-bold text-[11px] text-emerald-700">복구</button>`)
                                : `<button onclick="openCloseAssetModal('${b.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 rounded-lg font-bold text-[11px] text-amber-800">해지</button>`;
                            return `
                            <div class="bg-white p-3 rounded-xl border border-blue-100 space-y-1.5 text-xs ${b.closed ? 'opacity-65 bg-gray-50/70' : ''}">
                                <div class="flex justify-between items-center gap-2">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span class="px-1.5 py-0.5 bg-blue-50 text-blue-800 rounded font-bold text-[10px] shrink-0 whitespace-nowrap">${escHtml(b.type)}</span>
                                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(b.name)}${getClosedBadgeHtml(b)}</span>
                                        ${b.closed && b.closedDate ? `<span class="text-[10px] text-gray-400">${escHtml(b.closedDate)}</span>` : ''}
                                    </div>
                                    <span class="font-bold text-sm text-gray-800 shrink-0 whitespace-nowrap">${Number(b.initBalance).toLocaleString()}원</span>
                                </div>
                                ${savSubParts.length ? `<div class="text-[11px] text-emerald-700 font-medium">${escHtml(savSubParts.join(' · '))}</div>` : ''}
                                <div class="flex justify-end gap-1.5 pt-1 border-t border-gray-100">
                                    ${closeActionBtn}
                                    <button onclick="startEditBank('${b.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-[11px] text-gray-700">수정</button>
                                    <button onclick="deleteAsset('${b.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg font-bold text-[11px] text-red-600">삭제</button>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>` : '';

                return `
                    <div class="bg-white rounded-2xl border border-blue-200 overflow-hidden shadow-sm">
                        <div onclick="toggleSettingsAssetGroup('${escKey}')" class="px-4 py-3 flex justify-between items-center gap-2 cursor-pointer hover:bg-blue-50/40 select-none">
                            <div class="flex items-center gap-2 min-w-0">
                                ${getOwnerBadgeHtml(g.owner)}
                                <span class="font-bold text-sm text-blue-900 truncate">${escHtml(g.owner)}</span>
                                <span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold shrink-0">${g.items.length}건</span>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <span class="text-xs font-bold text-gray-700 whitespace-nowrap">초기 ${sumInit.toLocaleString()}원</span>
                                <span class="text-[11px] text-blue-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                            </div>
                        </div>
                        ${bodyHtml}
                    </div>`;
            }).join('');
        }
    }

    // 2. 신용·체크카드 (사용자별 묶음 아코디언)
    const cardWrap = document.getElementById('cardGroupedList');
    if (cardWrap) {
        const groups = groupAssetsByOwner(cards);
        if (groups.length === 0) {
            cardWrap.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-blue-200 text-center text-xs text-gray-400">${emptyMsg}</div>`;
        } else {
            cardWrap.innerHTML = groups.map(g => {
                const gKey = 'card_' + g.owner;
                const escKey = gKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                const isOpen = !!settingsAssetExpanded[gKey];
                const trackedCnt = g.items.filter(c => !c.closed && c.trackPerf !== false).length;

                const bodyHtml = isOpen ? `
                    <div class="hidden md:block border-t border-blue-100 overflow-x-auto">
                        <table class="w-full text-left text-xs">
                            <thead class="bg-blue-50/70 text-blue-900 border-b border-blue-100">
                                <tr>
                                    <th class="py-2.5 px-4">구분</th>
                                    <th class="py-2.5 px-4">카드명</th>
                                    <th class="py-2.5 px-4">출금계좌 / 사전이체</th>
                                    <th class="py-2.5 px-4">결제일</th>
                                    <th class="py-2.5 px-4">청구 이용기간</th>
                                    <th class="py-2.5 px-4 text-right">실적 관리 / 목표</th>
                                    <th class="py-2.5 px-4 text-right">관리</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-100">
                                ${g.items.map(c => {
                                    const perfText = (c.type === '신용카드' && c.perfBasis === 'billing') ? '이용기간' : '1일~말일';
                                    const preInfo = getCardPreTransferInfo(c);
                                    const trackHtml = c.trackPerf !== false
                                        ? `<span class="font-bold text-gray-800">${Number(c.targetSpend || 0).toLocaleString()}원</span> <span class="text-[10px] text-gray-400">(${perfText})</span>`
                                        : `<span class="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">실적 미관리</span>`;
                                    return `
                                    <tr class="hover:bg-blue-50/30 ${c.closed ? 'opacity-60 bg-gray-50/70' : ''}">
                                        <td class="py-2.5 px-4 whitespace-nowrap"><span class="px-2 py-0.5 ${c.type==='신용카드'?'bg-pink-50 text-pink-800':'bg-green-50 text-green-800'} rounded font-bold">${escHtml(c.type)}</span></td>
                                        <td class="py-2.5 px-4 font-bold text-gray-800 whitespace-nowrap">${escHtml(c.name)}${getClosedBadgeHtml(c)}${c.closed && c.closedDate ? `<span class="text-[10px] text-gray-400 font-normal ml-1">${escHtml(c.closedDate)}</span>` : ''}</td>
                                        <td class="py-2.5 px-4 text-gray-600 whitespace-nowrap">
                                            <div>${getAssetLabelHtml(c.linkedAccount)}</div>
                                            ${preInfo ? `<div class="text-[10px] text-indigo-700 font-bold mt-0.5">사전: ${getAssetLabelHtml(preInfo.fromId)} →</div>` : ''}
                                        </td>
                                        <td class="py-2.5 px-4 font-bold text-blue-900 whitespace-nowrap">${c.type==='신용카드'?`매월 ${c.payDay}일`:'-'}</td>
                                        <td class="py-2.5 px-4 text-gray-700 whitespace-nowrap">${c.type==='신용카드'?`${c.startMonthType} ${c.startDay}일 ~ ${c.endMonthType} ${c.endDay===31?'말일':c.endDay+'일'}`:'사용 즉시 출금'}</td>
                                        <td class="py-2.5 px-4 text-right whitespace-nowrap">${trackHtml}</td>
                                        <td class="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                                            ${c.closed
                                                ? `<button onclick="reopenAsset('${c.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded font-bold">복구</button>`
                                                : `<button onclick="openCloseAssetModal('${c.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded font-bold">해지</button>`}
                                            <button onclick="startEditCard('${c.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded font-bold">수정</button>
                                            <button onclick="deleteAsset('${c.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded font-bold">삭제</button>
                                        </td>
                                    </tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="md:hidden border-t border-blue-100 p-3 space-y-2 bg-blue-50/20">
                        ${g.items.map(c => {
                            const perfText = (c.type === '신용카드' && c.perfBasis === 'billing') ? '이용기간 기준' : '1일~말일';
                            const preInfo = getCardPreTransferInfo(c);
                            const periodTxt = c.type === '신용카드'
                                ? `${c.startMonthType} ${c.startDay}일 ~ ${c.endMonthType} ${c.endDay === 31 ? '말일' : c.endDay + '일'}`
                                : '사용 즉시 출금';
                            const trackLine = c.trackPerf !== false
                                ? `목표 실적: <b class="text-gray-700">${Number(c.targetSpend || 0).toLocaleString()}원</b> <span class="text-gray-400">(${perfText})</span>`
                                : `실적 관리: <span class="text-gray-400">지출 분석에서 숨김</span>`;
                            return `
                            <div class="bg-white p-3 rounded-xl border border-blue-100 space-y-1.5 text-xs ${c.closed ? 'opacity-60 bg-gray-50/70' : ''}">
                                <div class="flex justify-between items-center gap-2">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span class="px-1.5 py-0.5 ${c.type==='신용카드'?'bg-pink-50 text-pink-800':'bg-green-50 text-green-800'} rounded font-bold text-[10px] shrink-0 whitespace-nowrap">${escHtml(c.type)}</span>
                                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(c.name)}${getClosedBadgeHtml(c)}</span>
                                        ${c.closed && c.closedDate ? `<span class="text-[10px] text-gray-400">${escHtml(c.closedDate)}</span>` : ''}
                                    </div>
                                    <span class="font-bold text-blue-900 text-[11px] shrink-0 whitespace-nowrap">${c.type==='신용카드'?`매월 ${c.payDay}일 결제`:'체크카드'}</span>
                                </div>
                                <div class="text-[11px] text-gray-500 space-y-0.5">
                                    <div>출금: <b class="text-gray-700">${getAssetLabelHtml(c.linkedAccount)}</b> · ${periodTxt}</div>
                                    ${preInfo ? `<div class="text-indigo-700 font-bold">사전이체: ${getAssetLabelHtml(preInfo.fromId)} → ${getAssetLabelHtml(preInfo.targetId)}</div>` : ''}
                                    <div>${trackLine}</div>
                                </div>
                                <div class="flex justify-end gap-1.5 pt-1 border-t border-gray-100">
                                    ${c.closed
                                        ? `<button onclick="reopenAsset('${c.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 rounded-lg font-bold text-[11px] text-emerald-700">복구</button>`
                                        : `<button onclick="openCloseAssetModal('${c.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 rounded-lg font-bold text-[11px] text-amber-800">해지</button>`}
                                    <button onclick="startEditCard('${c.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-[11px] text-gray-700">수정</button>
                                    <button onclick="deleteAsset('${c.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg font-bold text-[11px] text-red-600">삭제</button>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>` : '';

                return `
                    <div class="bg-white rounded-2xl border border-blue-200 overflow-hidden shadow-sm">
                        <div onclick="toggleSettingsAssetGroup('${escKey}')" class="px-4 py-3 flex justify-between items-center gap-2 cursor-pointer hover:bg-blue-50/40 select-none">
                            <div class="flex items-center gap-2 min-w-0">
                                ${getOwnerBadgeHtml(g.owner)}
                                <span class="font-bold text-sm text-blue-900 truncate">${escHtml(g.owner)}</span>
                                <span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold shrink-0">${g.items.length}장</span>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <span class="text-[11px] text-gray-500 font-bold whitespace-nowrap">실적관리 ${trackedCnt}장</span>
                                <span class="text-[11px] text-blue-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                            </div>
                        </div>
                        ${bodyHtml}
                    </div>`;
            }).join('');
        }
    }

    // 3. 대출·마이너스통장 (사용자별 묶음 아코디언)
    const debtWrap = document.getElementById('debtGroupedList');
    if (debtWrap) {
        const groups = groupAssetsByOwner(debts);
        if (groups.length === 0) {
            debtWrap.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-blue-200 text-center text-xs text-gray-400">${emptyMsg}</div>`;
        } else {
            const formatDebtInitHtml = (d) => {
                const raw = Number(d.initBalance) || 0;
                if (d.type === '마이너스통장' && raw < 0) {
                    return `<span class="text-blue-600">+${Math.abs(raw).toLocaleString()}원 (예치)</span>`;
                }
                if (raw > 0) return `<span class="text-red-600">${raw.toLocaleString()}원</span>`;
                return `<span class="text-gray-500">0원</span>`;
            };

            debtWrap.innerHTML = groups.map(g => {
                const gKey = 'debt_' + g.owner;
                const escKey = gKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                const isOpen = !!settingsAssetExpanded[gKey];
                const sumDebt = g.items.reduce((s, d) => s + Math.max(0, Number(d.initBalance) || 0), 0);
                const sumSurplus = g.items.reduce((s, d) => s + (d.type === '마이너스통장' && Number(d.initBalance) < 0 ? Math.abs(Number(d.initBalance)) : 0), 0);
                const headerSumHtml = sumSurplus > 0
                    ? `<span class="text-xs font-bold text-red-600 whitespace-nowrap">${sumDebt.toLocaleString()}원</span> <span class="text-[11px] font-bold text-blue-600 whitespace-nowrap">(예치 +${sumSurplus.toLocaleString()}원)</span>`
                    : `<span class="text-xs font-bold text-red-600 whitespace-nowrap">${sumDebt.toLocaleString()}원</span>`;

                const bodyHtml = isOpen ? `
                    <div class="hidden md:block border-t border-blue-100 overflow-x-auto">
                        <table class="w-full text-left text-xs">
                            <thead class="bg-blue-50/70 text-blue-900 border-b border-blue-100">
                                <tr>
                                    <th class="py-2.5 px-4">종류</th>
                                    <th class="py-2.5 px-4">부채명</th>
                                    <th class="py-2.5 px-4">연결계좌</th>
                                    <th class="py-2.5 px-4 text-right">설정된 초기 원금 / 잔액</th>
                                    <th class="py-2.5 px-4 text-right">관리</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-100">
                                ${g.items.map(d => `
                                    <tr class="hover:bg-blue-50/30 ${d.closed ? 'opacity-60 bg-gray-50/70' : ''}">
                                        <td class="py-2.5 px-4 whitespace-nowrap"><span class="px-2 py-0.5 bg-orange-50 text-orange-800 rounded font-bold">${escHtml(d.type)}</span></td>
                                        <td class="py-2.5 px-4 font-bold text-gray-800 whitespace-nowrap">${escHtml(d.name)}${getClosedBadgeHtml(d)}${d.closed && d.closedDate ? `<span class="text-[10px] text-gray-400 font-normal ml-1">${escHtml(d.closedDate)}</span>` : ''}</td>
                                        <td class="py-2.5 px-4 text-gray-600 whitespace-nowrap">${getAssetLabelHtml(d.linkedAccount)}</td>
                                        <td class="py-2.5 px-4 text-right font-bold whitespace-nowrap">${formatDebtInitHtml(d)}</td>
                                        <td class="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                                            ${d.closed
                                                ? `<button onclick="reopenAsset('${d.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded font-bold">복구</button>`
                                                : `<button onclick="openCloseAssetModal('${d.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded font-bold">해지</button>`}
                                            <button onclick="startEditDebt('${d.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded font-bold">수정</button>
                                            <button onclick="deleteAsset('${d.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded font-bold">삭제</button>
                                        </td>
                                    </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="md:hidden border-t border-blue-100 p-3 space-y-2 bg-blue-50/20">
                        ${g.items.map(d => `
                            <div class="bg-white p-3 rounded-xl border border-blue-100 space-y-1.5 text-xs ${d.closed ? 'opacity-60 bg-gray-50/70' : ''}">
                                <div class="flex justify-between items-center gap-2">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span class="px-1.5 py-0.5 bg-orange-50 text-orange-800 rounded font-bold text-[10px] shrink-0 whitespace-nowrap">${escHtml(d.type)}</span>
                                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(d.name)}${getClosedBadgeHtml(d)}</span>
                                        ${d.closed && d.closedDate ? `<span class="text-[10px] text-gray-400">${escHtml(d.closedDate)}</span>` : ''}
                                    </div>
                                    <span class="font-bold text-sm shrink-0 whitespace-nowrap">${formatDebtInitHtml(d)}</span>
                                </div>
                                <div class="flex justify-between items-center pt-1 border-t border-gray-100 gap-2">
                                    <span class="text-[11px] text-gray-500 truncate">연결: <b class="text-gray-700">${getAssetLabelHtml(d.linkedAccount)}</b></span>
                                    <div class="flex gap-1.5 shrink-0">
                                        ${d.closed
                                            ? `<button onclick="reopenAsset('${d.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 rounded-lg font-bold text-[11px] text-emerald-700">복구</button>`
                                            : `<button onclick="openCloseAssetModal('${d.id}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 rounded-lg font-bold text-[11px] text-amber-800">해지</button>`}
                                        <button onclick="startEditDebt('${d.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-[11px] text-gray-700">수정</button>
                                        <button onclick="deleteAsset('${d.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg font-bold text-[11px] text-red-600">삭제</button>
                                    </div>
                                </div>
                            </div>`).join('')}
                    </div>` : '';

                return `
                    <div class="bg-white rounded-2xl border border-blue-200 overflow-hidden shadow-sm">
                        <div onclick="toggleSettingsAssetGroup('${escKey}')" class="px-4 py-3 flex justify-between items-center gap-2 cursor-pointer hover:bg-blue-50/40 select-none">
                            <div class="flex items-center gap-2 min-w-0">
                                ${getOwnerBadgeHtml(g.owner)}
                                <span class="font-bold text-sm text-blue-900 truncate">${escHtml(g.owner)}</span>
                                <span class="text-[11px] px-2 py-0.5 rounded-full bg-orange-50 text-orange-800 font-bold shrink-0">${g.items.length}건</span>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                ${headerSumHtml}
                                <span class="text-[11px] text-blue-500 font-bold">${isOpen ? '▲' : '▼'}</span>
                            </div>
                        </div>
                        ${bodyHtml}
                    </div>`;
            }).join('');
        }
    }
}

function saveBankAsset() {
    const editId = document.getElementById('editBankId').value, type = document.getElementById('bankType').value;
    const owner = document.getElementById('bankOwner')?.value || db.users[0];
    const name = document.getElementById('bankName').value.trim(), initBalance = parseCommaNumber(document.getElementById('bankInitBalance').value);
    if (!name) return alert('자산 이름을 입력해 주세요.');

    const savingExtra = (type === '예·적금') ? {
        savingType: document.getElementById('bankSavingType')?.value || '',
        startDate: document.getElementById('bankStartDate')?.value || '',
        maturityDate: document.getElementById('bankMaturityDate')?.value || '',
        interestRate: (document.getElementById('bankInterestRate')?.value || '').trim(),
        payoutAccount: document.getElementById('bankPayoutAccount')?.value || ''
    } : {};

    if (editId) {
        const item = db.assets.find(a => a.id === editId);
        if (item) {
            Object.assign(item, { owner, type, name, initBalance }, savingExtra);
            if (type !== '예·적금') {
                delete item.savingType;
                delete item.startDate;
                delete item.maturityDate;
                delete item.interestRate;
                delete item.payoutAccount;
            }
        }
    } else {
        db.assets.push({ id: 'B_' + Date.now(), group: 'bank', owner, type, name, initBalance, closed: false, closedDate: '', ...savingExtra });
    }
    settingsAssetExpanded['bank_' + owner] = true;
    resetBankForm(); saveDb();
}
function startEditBank(id) {
    const item = db.assets.find(a => a.id === id); if (!item) return;
    document.getElementById('editBankId').value = item.id;
    populateAssetLinkSelects();
    if (document.getElementById('bankOwner')) document.getElementById('bankOwner').value = item.owner || db.users[0];
    document.getElementById('bankType').value = item.type;
    toggleBankSavingFields();
    document.getElementById('bankName').value = item.name; document.getElementById('bankInitBalance').value = formatNumberToInput(item.initBalance, true);
    if (document.getElementById('bankSavingType')) document.getElementById('bankSavingType').value = item.savingType || '';
    if (document.getElementById('bankStartDate')) document.getElementById('bankStartDate').value = item.startDate || '';
    if (document.getElementById('bankMaturityDate')) document.getElementById('bankMaturityDate').value = item.maturityDate || '';
    if (document.getElementById('bankInterestRate')) document.getElementById('bankInterestRate').value = item.interestRate || '';
    if (document.getElementById('bankPayoutAccount')) document.getElementById('bankPayoutAccount').value = resolveToAssetId(item.payoutAccount || '');
    document.getElementById('bankFormTitle').textContent = `[${item.owner || ''}] ${item.name} 수정 중`; document.getElementById('bankSubmitBtn').textContent = '수정 저장'; document.getElementById('bankCancelBtn').classList.remove('hidden');
    openCollapsibleSection('bankFormBody', 'bankFormToggleBtn', '접기 ▲', 'bankFormCard');
}
function resetBankForm() {
    ['editBankId', 'bankName', 'bankInitBalance', 'bankSavingType', 'bankStartDate', 'bankMaturityDate', 'bankInterestRate', 'bankPayoutAccount'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    toggleBankSavingFields();
    populateAssetLinkSelects();
    document.getElementById('bankFormTitle').textContent = '통장 · 투자 · 실물자산 신규 등록'; document.getElementById('bankSubmitBtn').textContent = '저장하기'; document.getElementById('bankCancelBtn').classList.add('hidden');
}

function saveCardAsset() {
    const editId = document.getElementById('editCardId').value, name = document.getElementById('cardName').value.trim();
    const existingCard = editId ? db.assets.find(a => a.id === editId) : null;
    const owner = document.getElementById('cardOwner')?.value || db.users[0];
    const cardType = document.getElementById('cardType').value;
    const linkedAccount = document.getElementById('cardLinkedAccount').value;
    const trackPerf = document.getElementById('cardTrackPerf')?.checked ?? true;
    const perfBasis = document.getElementById('cardPerfBasis')?.value || 'calendar';
    if (!name) return alert('카드 이름을 입력해 주세요.');

    const preChkEl = document.getElementById('cardUsePreTransfer');
    const preFromEl = document.getElementById('cardPreTransferFrom');
    const usePreTransfer = (cardType === '신용카드')
        ? (preChkEl ? !!preChkEl.checked : !!(existingCard && existingCard.usePreTransfer))
        : false;
    let preTransferFrom = preFromEl ? (preFromEl.value || '') : (existingCard ? (existingCard.preTransferFrom || '') : '');
    if (usePreTransfer && preChkEl) {
        if (!preTransferFrom) return alert('사전이체 원천 계좌를 선택해 주세요.');
        if (preTransferFrom === linkedAccount) return alert('사전이체 원천 계좌와 연결 출금 계좌는 서로 다르게 선택해 주세요.');
    }

    const payload = {
        id: editId || ('C_' + Date.now()), group: 'card', owner, type: cardType, name,
        linkedAccount,
        usePreTransfer,
        preTransferFrom: usePreTransfer ? preTransferFrom : '',
        trackPerf,
        targetSpend: parseCommaNumber(document.getElementById('cardTargetSpend').value),
        perfBasis,
        payDay: Number(document.getElementById('cardPayDay').value) || 25, startMonthType: document.getElementById('cardStartMonthType').value,
        startDay: Number(document.getElementById('cardStartDay').value) || 1, endMonthType: document.getElementById('cardEndMonthType').value,
        endDay: Number(document.getElementById('cardEndDay').value) || 31, revolving: parseCommaNumber(document.getElementById('cardRevolving').value),
        closed: existingCard ? !!existingCard.closed : false,
        closedDate: existingCard ? (existingCard.closedDate || '') : ''
    };
    if (editId) {
        const idx = db.assets.findIndex(a => a.id === editId);
        if (idx > -1) db.assets[idx] = payload;
    } else db.assets.push(payload);
    settingsAssetExpanded['card_' + owner] = true;
    resetCardForm(); saveDb();
}
function startEditCard(id) {
    const c = db.assets.find(a => a.id === id); if (!c) return;
    document.getElementById('editCardId').value = c.id;
    populateAssetLinkSelects();
    if (document.getElementById('cardOwner')) document.getElementById('cardOwner').value = c.owner || db.users[0];
    if (document.getElementById('cardTrackPerf')) document.getElementById('cardTrackPerf').checked = (c.trackPerf !== false);
    toggleCardPerfFields();
    if (document.getElementById('cardPerfBasis')) document.getElementById('cardPerfBasis').value = c.perfBasis || 'calendar';
    document.getElementById('cardType').value = c.type; toggleCardFields();
    document.getElementById('cardName').value = c.name; document.getElementById('cardLinkedAccount').value = resolveToAssetId(c.linkedAccount);
    document.getElementById('cardTargetSpend').value = formatNumberToInput(c.targetSpend, true); document.getElementById('cardPayDay').value = c.payDay || 25;
    document.getElementById('cardStartMonthType').value = c.startMonthType || '전월'; document.getElementById('cardStartDay').value = c.startDay || 1;
    document.getElementById('cardEndMonthType').value = c.endMonthType || '당월'; document.getElementById('cardEndDay').value = c.endDay || 31;
    document.getElementById('cardRevolving').value = formatNumberToInput(c.revolving, true);

    const preChk = document.getElementById('cardUsePreTransfer');
    const preFromSel = document.getElementById('cardPreTransferFrom');
    const hasPre = (c.type === '신용카드') && !!c.usePreTransfer;
    if (preChk) preChk.checked = hasPre;
    if (preFromSel && c.preTransferFrom) preFromSel.value = resolveToAssetId(c.preTransferFrom);
    toggleCardPreTransferFields(hasPre);

    document.getElementById('cardFormTitle').textContent = `[${c.owner || ''}] ${c.name} 수정 중`; document.getElementById('cardSubmitBtn').textContent = '카드 수정 저장'; document.getElementById('cardCancelBtn').classList.remove('hidden');
    openCollapsibleSection('cardFormBody', 'cardFormToggleBtn', '접기 ▲', 'cardFormCard');
}
function resetCardForm() {
    ['editCardId', 'cardName', 'cardTargetSpend'].forEach(id => document.getElementById(id).value = '');
    if (document.getElementById('cardTrackPerf')) document.getElementById('cardTrackPerf').checked = true;
    toggleCardPerfFields();
    if (document.getElementById('cardPerfBasis')) document.getElementById('cardPerfBasis').value = 'calendar';
    if (document.getElementById('cardUsePreTransfer')) document.getElementById('cardUsePreTransfer').checked = false;
    toggleCardPreTransferFields(false);
    document.getElementById('cardRevolving').value = '0';
    document.getElementById('cardFormTitle').textContent = '신용 · 체크카드 신규 등록'; document.getElementById('cardSubmitBtn').textContent = '카드 설정 저장하기'; document.getElementById('cardCancelBtn').classList.add('hidden');
    populateAssetLinkSelects();
}

function saveDebtAsset() {
    const editId = document.getElementById('editDebtId').value, type = document.getElementById('debtType').value;
    const owner = document.getElementById('debtOwner')?.value || db.users[0];
    const name = document.getElementById('debtName').value.trim();
    const absBal = parseCommaNumber(document.getElementById('debtInitBalance').value);
    const sign = document.getElementById('debtBalanceSign')?.value || 'minus';
    const initBalance = (type === '마이너스통장' && sign === 'plus' && absBal > 0) ? -absBal : absBal;
    const linkedAccount = document.getElementById('debtLinkedAccount').value;
    if (!name) return alert('부채 이름을 입력해 주세요.');
    if (editId) {
        const item = db.assets.find(a => a.id === editId);
        if (item) Object.assign(item, { owner, type, name, initBalance, linkedAccount });
    } else db.assets.push({ id: 'D_' + Date.now(), group: 'debt', owner, type, name, initBalance, linkedAccount, closed: false, closedDate: '' });
    settingsAssetExpanded['debt_' + owner] = true;
    resetDebtForm(); saveDb();
}
function startEditDebt(id) {
    const d = db.assets.find(a => a.id === id); if (!d) return;
    document.getElementById('editDebtId').value = d.id;
    populateAssetLinkSelects();
    if (document.getElementById('debtOwner')) document.getElementById('debtOwner').value = d.owner || db.users[0];
    document.getElementById('debtType').value = d.type;
    toggleDebtSignField();
    const rawBal = Number(d.initBalance) || 0;
    const signEl = document.getElementById('debtBalanceSign');
    if (signEl) signEl.value = (d.type === '마이너스통장' && rawBal < 0) ? 'plus' : 'minus';
    document.getElementById('debtName').value = d.name;
    document.getElementById('debtInitBalance').value = formatNumberToInput(Math.abs(rawBal), true);
    document.getElementById('debtLinkedAccount').value = resolveToAssetId(d.linkedAccount);
    document.getElementById('debtFormTitle').textContent = `[${d.owner || ''}] ${d.name} 수정 중`; document.getElementById('debtSubmitBtn').textContent = '수정 저장'; document.getElementById('debtCancelBtn').classList.remove('hidden');
    openCollapsibleSection('debtFormBody', 'debtFormToggleBtn', '접기 ▲', 'debtFormCard');
}
function resetDebtForm() {
    ['editDebtId', 'debtName', 'debtInitBalance'].forEach(id => document.getElementById(id).value = '');
    const signEl = document.getElementById('debtBalanceSign');
    if (signEl) signEl.value = 'minus';
    toggleDebtSignField();
    document.getElementById('debtFormTitle').textContent = '대출 · 마이너스통장 신규 등록'; document.getElementById('debtSubmitBtn').textContent = '부채 저장하기'; document.getElementById('debtCancelBtn').classList.add('hidden');
    populateAssetLinkSelects();
}

function openCloseAssetModal(id) {
    const item = db.assets.find(a => a.id === id);
    if (!item || item.closed) return;
    const warnings = getAssetClosureWarnings(item);
    const todayStr = formatYMD(new Date());
    const warnHtml = warnings.length > 0
        ? `<div class="bg-amber-50 border border-amber-300 rounded-2xl p-3 space-y-1.5 text-xs">
               <div class="font-bold text-amber-900">해지 전 확인 권장 항목 (${warnings.length}건)</div>
               <ul class="list-disc pl-4 space-y-1 text-[11px] text-amber-900/90">
                   ${warnings.map(w => `<li>${escHtml(w)}</li>`).join('')}
               </ul>
               <p class="text-[11px] text-amber-800 pt-1 border-t border-amber-200">위 항목이 남아 있어도 해지 처리는 가능하지만, 잔액·정기지출·연결계좌를 먼저 정리하시는 것을 권장합니다.</p>
           </div>`
        : `<div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-[11px] text-emerald-800 font-bold">
               연결된 활성 정기지출·계좌 및 남은 잔액·미정산 대금이 없습니다. 안전하게 해지할 수 있습니다.
           </div>`;
    const perfNote = (item.group === 'card' && item.trackPerf !== false)
        ? `<div class="text-[11px] text-blue-800 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">해지 시 <b>[지출 분석] 카드 실적 관리</b>가 자동으로 해제됩니다.</div>`
        : '';

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-amber-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-amber-900">자산·카드 해지(보관)</h3>
                <p class="text-xs text-gray-600 mt-0.5">[${escHtml(item.owner || '')}] <b>${escHtml(item.name)}</b> <span class="text-gray-400">(${escHtml(item.type)})</span></p>
            </div>
            <button type="button" onclick="closeCustomModal()" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">닫기</button>
        </div>
        ${warnHtml}
        ${perfNote}
        <div class="space-y-2 text-xs">
            <label class="block font-bold text-gray-600">해지일 기록</label>
            <div class="flex items-center gap-2">
                <input type="date" id="closeAssetDateInput" value="${todayStr}" class="flex-1 p-2 border border-gray-300 rounded-xl font-bold">
                <button type="button" onclick="document.getElementById('closeAssetDateInput').value=formatYMD(new Date())" class="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold whitespace-nowrap">오늘</button>
            </div>
            <p class="text-[11px] text-gray-400">해지 후에도 과거 가계부·정산 내역은 그대로 보존되며, 새 입력 드롭다운에서만 숨겨집니다. 언제든 [복구]할 수 있습니다.</p>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button type="button" onclick="confirmCloseAsset('${item.id.replace(/'/g, "\\'")}')" class="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs shadow-sm">해지(보관) 처리</button>
        </div>`);
}

function confirmCloseAsset(id) {
    const item = db.assets.find(a => a.id === id);
    if (!item) return;
    item.closed = true;
    item.closedDate = document.getElementById('closeAssetDateInput')?.value || formatYMD(new Date());
    if (item.group === 'card') {
        item.trackPerf = false;
    }
    closeCustomModal();
    saveDb();
}

function reopenAsset(id) {
    const item = db.assets.find(a => a.id === id);
    if (!item || !item.closed) return;
    const extra = item.group === 'card'
        ? '\n\n(실적 관리가 필요하면 복구 후 [수정]에서 다시 체크해 주세요.)'
        : '';
    if (!confirm(`'[${item.owner || ''}] ${item.name}' 항목을 다시 [사용 중] 상태로 복구하시겠습니까?${extra}`)) return;
    item.closed = false;
    item.closedDate = '';
    saveDb();
}

function executeDeleteAssetForce(id) {
    const item = db.assets.find(a => a.id === id);
    if (!item) return;
    if (!confirm(`정말 삭제하시겠습니까?\n과거 내역에 '${item.name}' 대신 내부 ID(${item.id})가 표시되며 통계 집계가 달라질 수 있습니다.`)) return;
    db.assets = db.assets.filter(a => a.id !== id);
    closeCustomModal();
    saveDb();
}

function deleteAsset(id) {
    const item = db.assets.find(a => a.id === id);
    if (!item) return;
    const refs = getAssetReferenceCounts(id);
    const hasRefs = refs.txCount > 0 || refs.evCount > 0 || refs.atAllCount > 0 ||
        refs.linkedActiveCards.length > 0 || refs.linkedActiveDebts.length > 0;

    if (!hasRefs) {
        if (confirm(`'[${item.owner || ''}] ${item.name}' 항목을 삭제하시겠습니까?`)) {
            db.assets = db.assets.filter(a => a.id !== id);
            saveDb();
        }
        return;
    }

    const escId = item.id.replace(/'/g, "\\'");
    const refParts = [];
    if (refs.txCount > 0) refParts.push(`가계부 내역 ${refs.txCount}건`);
    if (refs.evCount > 0) refParts.push(`카드 정산·선결제·상환 ${refs.evCount}건`);
    if (refs.atAllCount > 0) refParts.push(`정기 지출 ${refs.atAllCount}건`);
    if (refs.linkedActiveCards.length > 0) refParts.push(`연결 카드 ${refs.linkedActiveCards.length}장`);
    if (refs.linkedActiveDebts.length > 0) refParts.push(`연결 대출·부채 ${refs.linkedActiveDebts.length}건`);

    openCustomModal(`
        <h3 class="title-font text-lg text-rose-700">삭제 대신 [해지]를 권장합니다</h3>
        <p class="text-xs text-gray-600 leading-relaxed"><b>[${escHtml(item.owner || '')}] ${escHtml(item.name)}</b> 항목은 아래 기록에서 사용 중입니다. 삭제하면 과거 이름이 내부 ID로 깨지고 집계·청구 계산이 어긋날 수 있습니다.</p>
        <div class="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 font-bold">${refParts.join(' · ')}</div>
        <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onclick="closeCustomModal()" class="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button type="button" onclick="executeDeleteAssetForce('${escId}')" class="px-3.5 py-2 bg-white hover:bg-red-50 border border-red-200 text-red-600 font-bold rounded-xl text-xs">그래도 삭제</button>
            ${!item.closed ? `<button type="button" onclick="closeCustomModal(); openCloseAssetModal('${escId}');" class="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs shadow-sm">해지(보관)로 전환</button>` : ''}
        </div>`);
}

function renderAnniversaries() {
    const tbody = document.getElementById('annivListBody');
    const cardEl = document.getElementById('annivCardList');
    const badgeEl = document.getElementById('annivTotalBadge');
    const curYear = todayObj.getFullYear();
    const yearHeaderEl = document.getElementById('annivDisplayYearHeader');
    if (yearHeaderEl) yearHeaderEl.textContent = `${curYear}년 달력 표시일`;

    const list = db.anniversaries || [];
    if (badgeEl) badgeEl.textContent = `${list.length}건`;

    if (list.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-gray-400">등록된 기념일이 없습니다.</td></tr>`;
        if (cardEl) cardEl.innerHTML = `<div class="bg-white p-6 rounded-2xl border border-pink-200 text-center text-xs text-gray-400">등록된 기념일이 없습니다.</div>`;
        return;
    }
    const sorted = [...list].sort((a, b) =>
        (Number(a.month) - Number(b.month)) || (Number(a.day) - Number(b.day)) || compareKorean(a.name, b.name)
    );
    if (tbody) {
        tbody.innerHTML = sorted.map(a => {
            const solarText = formatAnnivSolarDisplay(a, curYear);
            return `
            <tr class="hover:bg-pink-50/30">
                <td class="py-3 px-4 whitespace-nowrap"><span class="px-2 py-0.5 ${a.calType==='lunar'?'bg-purple-50 text-purple-700':'bg-pink-50 text-pink-700'} rounded font-bold">${a.calType==='lunar'?'음력':'양력'}</span></td>
                <td class="py-3 px-4 font-bold text-gray-800 whitespace-nowrap">${escHtml(a.name)}</td>
                <td class="py-3 px-4 text-gray-600 whitespace-nowrap">${a.calType==='lunar'?'음력 ':'양력 '}${a.month}월 ${a.day}일</td>
                <td class="py-3 px-4 font-bold whitespace-nowrap ${a.calType==='lunar'?'text-purple-700':'text-gray-700'}">${escHtml(solarText)}</td>
                <td class="py-3 px-4 text-right space-x-1 whitespace-nowrap"><button onclick="startEditAnniv('${a.id}')" class="px-2.5 py-1 bg-gray-100 rounded font-bold">수정</button><button onclick="deleteAnniv('${a.id}')" class="px-2.5 py-1 bg-red-50 text-red-600 rounded font-bold">삭제</button></td>
            </tr>`;
        }).join('');
    }
    if (cardEl) {
        cardEl.innerHTML = sorted.map(a => {
            const solarText = formatAnnivSolarDisplay(a, curYear);
            return `
            <div class="bg-white p-3 rounded-2xl border border-pink-200 flex justify-between items-center gap-2 text-xs">
                <div class="min-w-0 space-y-0.5">
                    <div class="flex items-center gap-1.5">
                        <span class="px-1.5 py-0.5 ${a.calType==='lunar'?'bg-purple-50 text-purple-700':'bg-pink-50 text-pink-700'} rounded font-bold text-[10px] shrink-0 whitespace-nowrap">${a.calType==='lunar'?'음력':'양력'}</span>
                        <span class="font-bold text-sm text-gray-800 truncate">${escHtml(a.name)}</span>
                    </div>
                    <div class="text-[11px] text-gray-500">등록: ${a.calType==='lunar'?'음력 ':'양력 '}${a.month}월 ${a.day}일</div>
                    <div class="text-[11px] font-bold ${a.calType==='lunar'?'text-purple-700':'text-gray-700'}">${curYear}년 달력 표시일: ${escHtml(solarText)}</div>
                </div>
                <div class="flex gap-1.5 shrink-0">
                    <button onclick="startEditAnniv('${a.id}')" class="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-[11px] text-gray-700 whitespace-nowrap">수정</button>
                    <button onclick="deleteAnniv('${a.id}')" class="px-2.5 py-1 bg-red-50 hover:bg-red-100 rounded-lg font-bold text-[11px] text-red-600 whitespace-nowrap">삭제</button>
                </div>
            </div>`;
        }).join('');
    }
}
function saveAnniversary() {
    const editId = document.getElementById('editAnnivId').value, name = document.getElementById('annivName').value.trim();
    const calType = document.getElementById('annivCalType').value, month = Number(document.getElementById('annivMonth').value), day = Number(document.getElementById('annivDay').value);
    if (!name) return alert('기념일 이름을 입력해 주세요.');
    if (calType === 'lunar' && day === 31) return alert('음력은 최대 30일까지 선택할 수 있습니다.');
    if (editId) { const item = db.anniversaries.find(a => a.id === editId); if (item) Object.assign(item, { name, calType, month, day }); }
    else db.anniversaries.push({ id: 'AN_' + Date.now(), name, calType, month, day });
    openCollapsibleSection('annivListSectionBody', 'annivListToggleBtn', '접기 ▲');
    resetAnnivForm(); saveDb();
}
function startEditAnniv(id) {
    const a = db.anniversaries.find(x => x.id === id); if (!a) return;
    document.getElementById('editAnnivId').value = a.id; document.getElementById('annivName').value = a.name;
    document.getElementById('annivCalType').value = a.calType; document.getElementById('annivMonth').value = a.month; document.getElementById('annivDay').value = a.day;
    document.getElementById('annivFormTitle').textContent = `[${a.name}] 수정 중`; document.getElementById('annivSubmitBtn').textContent = '수정 저장'; document.getElementById('annivCancelBtn').classList.remove('hidden');
    openCollapsibleSection('annivFormBody', 'annivFormToggleBtn', '접기 ▲', 'annivFormCard');
}
function resetAnnivForm() {
    document.getElementById('editAnnivId').value = ''; document.getElementById('annivName').value = '';
    document.getElementById('annivCalType').value = 'solar'; document.getElementById('annivMonth').value = '1'; document.getElementById('annivDay').value = '1';
    document.getElementById('annivFormTitle').textContent = '기념일 신규 등록'; document.getElementById('annivSubmitBtn').textContent = '기념일 저장'; document.getElementById('annivCancelBtn').classList.add('hidden');
}
function deleteAnniv(id) {
    const a = db.anniversaries.find(x => x.id === id);
    if (a && confirm(`'${a.name}' 기념일을 삭제하시겠습니까?`)) { db.anniversaries = db.anniversaries.filter(x => x.id !== id); saveDb(); }
}

// =========================================================
// 백업 (JSON) · 복원 미리보기 · 엑셀 다운로드 · 안전 초기화
// =========================================================
function summarizeDbCounts(targetDb) {
    const d = targetDb || {};
    return {
        txCount: Array.isArray(d.transactions) ? d.transactions.length : 0,
        evCount: Array.isArray(d.cardEvents) ? d.cardEvents.length : 0,
        assetCount: Array.isArray(d.assets) ? d.assets.length : 0,
        atCount: Array.isArray(d.autoTransfers) ? d.autoTransfers.length : 0,
        annivCount: Array.isArray(d.anniversaries) ? d.anniversaries.length : 0,
        snapshotCount: Array.isArray(d.assetSnapshots) ? d.assetSnapshots.length : 0,
        usersText: Array.isArray(d.users) && d.users.length ? d.users.join(', ') : '-'
    };
}

function openRestorePreviewModal(parsedDb, sourceLabel, onConfirm) {
    const cur = summarizeDbCounts(db);
    const bak = summarizeDbCounts(parsedDb);
    pendingRestoreConfirmFn = onConfirm;

    openCustomModal(`
        <div class="flex justify-between items-start gap-2 border-b border-blue-100 pb-3">
            <div>
                <h3 class="title-font text-lg text-blue-900">백업 데이터 복원 미리보기</h3>
                <p class="text-[11px] text-gray-500 mt-0.5">${escHtml(sourceLabel)}</p>
            </div>
            <button onclick="pendingRestoreConfirmFn=null; closeCustomModal();" class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg font-bold text-gray-600">닫기</button>
        </div>

        <p class="text-xs text-gray-600 leading-relaxed">아래 요약 내용을 확인해 주세요. 복원을 실행하면 <b>현재 데이터와 클라우드 동기화 내용</b>이 선택한 백업 시점으로 덮어씌워집니다.</p>

        <div class="rounded-2xl border border-blue-200 overflow-hidden text-xs">
            <table class="w-full text-left border-collapse">
                <thead class="bg-blue-50 text-blue-900 border-b border-blue-100">
                    <tr>
                        <th class="py-2 px-3">항목</th>
                        <th class="py-2 px-3 text-right">현재 데이터</th>
                        <th class="py-2 px-3 text-right">복원될 백업</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 bg-white">
                    <tr><td class="py-2 px-3 font-bold text-gray-700">가계부 내역</td><td class="py-2 px-3 text-right text-gray-500">${cur.txCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.txCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">카드 정산·선결제</td><td class="py-2 px-3 text-right text-gray-500">${cur.evCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.evCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">자산·카드·부채</td><td class="py-2 px-3 text-right text-gray-500">${cur.assetCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.assetCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">정기 지출 항목</td><td class="py-2 px-3 text-right text-gray-500">${cur.atCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.atCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">등록된 기념일</td><td class="py-2 px-3 text-right text-gray-500">${cur.annivCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.annivCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">자산 결산 기록</td><td class="py-2 px-3 text-right text-gray-500">${cur.snapshotCount.toLocaleString()}건</td><td class="py-2 px-3 text-right font-bold text-blue-700">${bak.snapshotCount.toLocaleString()}건</td></tr>
                    <tr><td class="py-2 px-3 font-bold text-gray-700">사용자 목록</td><td class="py-2 px-3 text-right text-gray-500 truncate max-w-[110px]">${escHtml(cur.usersText)}</td><td class="py-2 px-3 text-right font-bold text-blue-700 truncate max-w-[110px]">${escHtml(bak.usersText)}</td></tr>
                </tbody>
            </table>
        </div>

        <div class="flex justify-end gap-2 pt-2">
            <button onclick="pendingRestoreConfirmFn=null; closeCustomModal();" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button id="restoreConfirmBtn" onclick="executePendingRestore()" class="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl text-xs shadow-sm">이 백업으로 복원하기</button>
        </div>`);
}

async function executePendingRestore() {
    if (typeof pendingRestoreConfirmFn !== 'function') return;
    const btn = document.getElementById('restoreConfirmBtn');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '복원 적용 중...';
    }
    const fn = pendingRestoreConfirmFn;
    pendingRestoreConfirmFn = null;
    try {
        closeCustomModal();
        await fn();
    } catch (err) {
        alert('복원 중 오류가 발생했습니다: ' + err.message);
    }
}

function exportBackupJson() {
    const todayStr = formatYMD(new Date());
    const a = document.createElement('a');
    a.setAttribute("href", "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(db, null, 2)));
    a.setAttribute("download", `${db.config.appTitle}_${todayStr}.json`);
    document.body.appendChild(a); a.click(); a.remove();
}

function importBackupJson(e) {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
        try {
            const loaded = JSON.parse(evt.target.result);
            if (loaded && loaded.config && loaded.categories) {
                openRestorePreviewModal(loaded, `파일 복원: ${file.name}`, async () => {
                    db = loaded;
                    migrateDbData();
                    saveDb();
                    alert('백업 파일이 성공적으로 복원되었습니다.');
                });
            } else alert('올바른 가계부 백업 파일 형식이 아닙니다.');
        } catch (err) { alert('파일을 읽는 중 오류가 발생했습니다.'); }
    };
    reader.readAsText(file);
    e.target.value = '';
}

function toggleExcelRangeBox() {
    const mode = document.querySelector('input[name="excelPeriodType"]:checked')?.value || 'all';
    const wrap = document.getElementById('excelRangeWrap');
    if (wrap) wrap.classList.toggle('hidden', mode !== 'range');
}

function exportExcelXlsx() {
    if (typeof XLSX === 'undefined') {
        return alert('엑셀 변환 라이브러리를 불러오지 못했습니다. 인터넷 연결 상태를 확인해 주세요.');
    }

    const mode = document.querySelector('input[name="excelPeriodType"]:checked')?.value || 'all';
    let startDate = '0000-01-01', endDate = '9999-12-31';
    let periodTag = '전체';

    if (mode === 'range') {
        const sYM = document.getElementById('excelStartYM')?.value;
        const eYM = document.getElementById('excelEndYM')?.value;
        if (!sYM || !eYM) return alert('시작월과 종료월을 모두 선택해 주세요.');
        if (sYM > eYM) return alert('시작월은 종료월보다 같거나 이전이어야 합니다.');
        const [ey, em] = eYM.split('-').map(Number);
        const lastD = new Date(ey, em, 0).getDate();
        startDate = `${sYM}-01`;
        endDate = `${eYM}-${String(lastD).padStart(2, '0')}`;
        periodTag = (sYM === eYM) ? sYM : `${sYM}~${eYM}`;
    }

    const txRows = (db.transactions || [])
        .filter(t => t.date >= startDate && t.date <= endDate)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(t => {
            const b = getTypeBehavior(t.type);
            const isTr = (b === 'transfer' || b === 'voucher');
            return {
                '날짜': t.date,
                '사용자': t.user,
                '구분': t.type,
                '대분류': t.catMain || '',
                '소분류': t.catSub || '',
                '내용': t.memo || '',
                '결제수단/출금계좌': getAssetLabel(t.method),
                '입금자산': isTr ? getAssetLabel(t.targetAsset) : '',
                '금액': Number(t.amount) || 0,
                '할부개월': Number(t.installmentMonths) > 1 ? `${t.installmentMonths}개월` : '일시불',
                '정기지출': t.fromAutoTransfer ? 'Y' : (t.isPreTransfer ? '사전이체' : '')
            };
        });

    const ymSet = new Set();
    if (mode === 'range') {
        let [cy, cm] = document.getElementById('excelStartYM').value.split('-').map(Number);
        const [ey, em] = document.getElementById('excelEndYM').value.split('-').map(Number);
        while (cy < ey || (cy === ey && cm <= em)) {
            ymSet.add(formatYM(cy, cm));
            const next = addMonthToYM(cy, cm, 1);
            cy = next.y; cm = next.m;
        }
    } else {
        (db.transactions || []).forEach(t => { if (t.date) ymSet.add(t.date.slice(0, 7)); });
        (db.cardEvents || []).forEach(e => { if (e.date) ymSet.add(e.date.slice(0, 7)); });
    }

    let cfAll = [];
    Array.from(ymSet).sort().forEach(ym => {
        const [y, m] = ym.split('-').map(Number);
        cfAll = cfAll.concat(getCashflowEntriesForMonth(y, m, true));
    });

    const kindMap = { in: '입금', out: '출금(확정)', scheduled: '결제 예정' };
    const cfRows = cfAll
        .filter(e => e.date >= startDate && e.date <= endDate)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(e => ({
            '날짜': e.date,
            '흐름': kindMap[e.kind] || e.kind,
            '통장/계좌': e.account,
            '항목/내용': e.title,
            '세부구분': e.sub,
            '금액': e.kind === 'in' ? e.amount : -e.amount
        }));

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(txRows.length ? txRows : [{ '안내': '해당 기간에 등록된 가계부 내역이 없습니다.' }]);
    const ws2 = XLSX.utils.json_to_sheet(cfRows.length ? cfRows : [{ '안내': '해당 기간에 등록된 결제·출금 내역이 없습니다.' }]);
    XLSX.utils.book_append_sheet(wb, ws1, '가계부_수입지출');
    XLSX.utils.book_append_sheet(wb, ws2, '결제_출금');

    const todayStr = formatYMD(new Date());
    XLSX.writeFile(wb, `${db.config.appTitle}_내역_${periodTag}_${todayStr}.xlsx`);
}

function resetTransactionsOnly() {
    openResetConfirmModal('tx');
}
function resetAllFactory() {
    openResetConfirmModal('all');
}

function openResetConfirmModal(mode) {
    const isAll = (mode === 'all');
    const keyword = isAll ? '전체초기화' : '내역초기화';
    const title = isAll ? '설정 포함 전체 초기화' : '가계부 내역만 초기화';
    const desc = isAll
        ? '사용자·카테고리·자산·정기항목·기념일 및 모든 거래 내역이 기본 샘플 상태로 초기화됩니다. (최신 프로그램 기능과 디자인 코드는 유지됩니다.)'
        : '설정(사용자·카테고리·자산·정기항목·기념일)은 그대로 유지하고, 입력한 거래 내역과 카드 정산 기록만 모두 삭제합니다.';
    const btnCls = isAll ? 'bg-red-500 hover:bg-red-600' : 'bg-amber-500 hover:bg-amber-600';

    openCustomModal(`
        <h3 class="title-font text-lg ${isAll ? 'text-red-700' : 'text-amber-900'}">${title}</h3>
        <p class="text-xs text-gray-600 leading-relaxed">${desc}</p>
        <div class="bg-blue-50 border border-blue-200 rounded-xl p-3 text-[11px] text-blue-900 space-y-1">
            <div class="font-bold">초기화 직전 자동 안전백업이 먼저 실행됩니다</div>
            <p>실행 시 현재 데이터가 클라우드 백업함에 <b>[초기화 직전 자동백업]</b>으로 자동 저장된 뒤 초기화됩니다. 클라우드 저장에 실패하면 데이터 보호를 위해 초기화가 중단됩니다.</p>
        </div>
        <div class="space-y-2 text-xs pt-1">
            <label class="block font-bold text-gray-700">실행하려면 아래 칸에 <span class="text-rose-600 underline">${keyword}</span> 라고 직접 입력해 주세요.</label>
            <input type="text" id="resetConfirmKeywordInput" oninput="onResetKeywordInput('${keyword}')" placeholder="${keyword}" class="w-full p-2.5 border border-gray-300 rounded-xl text-sm font-bold focus:outline-none">
        </div>
        <div class="flex justify-end gap-2 pt-2">
            <button onclick="closeCustomModal()" class="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">취소</button>
            <button id="resetExecuteBtn" disabled onclick="executeSafeReset('${mode}')" class="px-4 py-2 ${btnCls} text-white font-bold rounded-xl text-xs shadow-sm opacity-40 cursor-not-allowed">초기화 실행</button>
        </div>`);
}

function onResetKeywordInput(expectedKeyword) {
    const inp = document.getElementById('resetConfirmKeywordInput');
    const btn = document.getElementById('resetExecuteBtn');
    if (!inp || !btn) return;
    const matched = inp.value.trim() === expectedKeyword;
    btn.disabled = !matched;
    btn.classList.toggle('opacity-40', !matched);
    btn.classList.toggle('cursor-not-allowed', !matched);
}

async function executeSafeReset(mode) {
    const isAll = (mode === 'all');
    const expectedKeyword = isAll ? '전체초기화' : '내역초기화';
    const reasonLabel = isAll ? '전체 초기화' : '내역 초기화';
    const inp = document.getElementById('resetConfirmKeywordInput');
    if (!inp || inp.value.trim() !== expectedKeyword) return;

    const btn = document.getElementById('resetExecuteBtn');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '클라우드 안전백업 저장 중...';
    }

    if (typeof createPreResetCloudBackup === 'function') {
        const res = await createPreResetCloudBackup(reasonLabel);
        if (!res.ok) {
            alert(res.error);
            if (btn) {
                btn.disabled = false;
                btn.textContent = '초기화 실행';
            }
            return;
        }
    }

    if (isAll) {
        db = getDefaultDb();
    } else {
        db.transactions = [];
        db.cardEvents = [];
    }

    closeCustomModal();
    saveDb();
    alert(
        (isAll ? '전체 초기화가 완료되었습니다.' : '가계부 내역 초기화가 완료되었습니다.') +
        '\n\n직전 데이터는 [클라우드 백업 목록] 맨 위에 자동 안전백업으로 보관되어 언제든 복원할 수 있습니다.'
    );
}

// 숫자 입력칸 포커스 시 값이 '0'이면 자동으로 비워 오타 방지
document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (el && el.tagName === 'INPUT' && el.getAttribute('inputmode') === 'numeric' && el.value === '0') {
        el.value = '';
    }
});

// 날짜·연월 입력칸은 달력 아이콘뿐 아니라 입력칸 아무 곳이나 눌러도 달력 상자 열기
document.addEventListener('click', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    if (el.type !== 'date' && el.type !== 'month') return;
    if (el.disabled || el.readOnly) return;
    if (typeof el.showPicker === 'function') {
        try {
            el.showPicker();
        } catch (err) {
            // 이미 열려 있거나 브라우저 정책상 제한되는 경우 기본 동작 유지
        }
    }
});

window.addEventListener('DOMContentLoaded', () => {
    initDropdowns();
    renderAll();
    applyKoreanInputHints(document);
});

