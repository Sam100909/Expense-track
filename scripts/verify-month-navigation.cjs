// Isolated regression checks: no browser storage, accounts, or remote services.
// Run from the repo root: node scripts/verify-month-navigation.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('script.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const listeners = {}, elements = {};
function makeElement() {
    return {
        value: '', innerHTML: '', textContent: '', className: '', tabIndex: 0, dataset: {},
        classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
        setAttribute() {}, addEventListener() {},
        querySelector: () => ({ textContent: '' }),
        appendChild(child) { this.innerHTML += child.innerHTML; },
    };
}
const element = id => elements[id] ||= makeElement();
const state = { selectedMonth: '2026-12', transactionMonth: '2026-09', selectedDate: '2026-12-31', followingToday: false, currentPage: 'dashboard', activeModal: null, transactions: [
    { id:'a', date:'2026-12-01', type:'income', category:'Other', amount:100 },
    { id:'b', date:'2026-12-20', type:'income', category:'Other', amount:50 },
    { id:'c', date:'2026-12-21', type:'expense', category:'Other', amount:40 },
    { id:'d', date:'2027-01-01', type:'income', category:'Salary', amount:500 },
    { id:'e', date:'2026-09-02', type:'income', category:'Salary', amount:200, note:'match' }
] };
let modalOpen = false;
const txFilters = { type: 'all', category: 'all' };
const context = vm.createContext({ state, txFilters, console, Date, Number, String, Object, Array, Math,
    getLocale: () => 'en-GB', t: x => x, escapeHTML: x => x, getCategoryDisplayName: x => x, formatCurrency: x => String(x),
    categoryMeta: { Other: { color: '#000', icon: 'fa-shapes' }, Salary: { color: '#111', icon: 'fa-money-bill' } },
    loadBudget() {}, updateAll() {}, syncTransactionFilterUI() {}, openTransactionView() {},
    window: { innerWidth: 360 },
    getComputedStyle: () => ({ overflowX: 'visible' }),
    document: {
        getElementById: element,
        createElement: () => makeElement(),
        querySelector: () => modalOpen ? {} : null,
        body: { classList: { contains: () => modalOpen } },
        addEventListener: (name, fn) => listeners[name] = fn,
    },
});
for (const name of ['getMonthKey', 'getDateKey', 'monthLabel', 'isInSelectedMonth', 'getSelectedMonthTransactions', 'sortTransactionsNewestFirst', 'getAllTimeBalance', 'updateMonthUI', 'isValidMonth', 'setSelectedMonth', 'shiftDashboardMonth', 'getSelectedMonthExpenseBreakdown', 'renderAllTransactions', 'setupSwipeClickSuppression']) {
    const start = source.indexOf('function ' + name + '(');
    assert(start >= 0, name);
    vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2), context);
}
// Month totals and cumulative balance stay separate.
assert.equal(context.getSelectedMonthExpenseBreakdown('income').total, 150);
assert.equal(context.getSelectedMonthExpenseBreakdown('expense').total, 40);
const balance = context.getAllTimeBalance();
assert.equal(balance, 810);
context.shiftDashboardMonth(1); assert.equal(state.selectedMonth, '2027-01');
assert.equal(context.getSelectedMonthExpenseBreakdown('income').total, 500);
context.shiftDashboardMonth(-1); assert.equal(state.selectedMonth, '2026-12');
state.selectedDate = '2027-01-31'; context.setSelectedMonth('2027-02'); assert.equal(state.selectedDate, '2027-02-28');
assert.equal(context.getAllTimeBalance(), balance);
assert.equal(state.transactionMonth, '2026-09'); // dashboard month does not move the transactions filter
context.setSelectedMonth('2026-13'); assert.equal(state.selectedMonth, '2027-02'); // invalid month ignored
context.setSelectedMonth('2026-12');
// Transaction list: newest first, grouped by day.
element('searchInput').value = ''; txFilters.type = 'all'; txFilters.category = 'all';
state.transactionMonth = '2026-12';
context.renderAllTransactions();
const list = element('allTransactions').innerHTML;
assert(list.indexOf('21 Dec 2026') < list.indexOf('20 Dec 2026'));
assert(list.indexOf('20 Dec 2026') < list.indexOf('>1 Dec 2026<'));
// Combined filters with no match show the empty state for that month.
element('searchInput').value = 'match'; txFilters.type = 'expense'; txFilters.category = 'Salary';
state.transactionMonth = '2026-09';
context.renderAllTransactions();
assert(element('allTransactions').innerHTML.includes('September 2026'));
// Static markup: one search box, budget form present once, removed modal stays removed.
assert.equal((html.match(/id="searchInput"/g) || []).length, 1);
assert.equal((html.match(/id="budgetForm"/g) || []).length, 1);
assert(!html.includes('id="dateFilter"'));
assert(!html.includes('expenseCategoryModal'));
// Filter state is JS-only (1.13.2): the hidden native selects that
// surfaced on Bryan's Transactions page are gone for good.
assert(!html.includes('id="typeFilter"') && !html.includes('id="categoryFilter"') && !html.includes('id="selectedMonthInput"'));
// Converter lives on the balance card as a dialog now (1.13.0): no
// converter page, no Settings Tools entry, eight mainstream currencies.
assert(html.includes('id="converterOpenButton"') && html.includes('id="converterModal"'));
assert(!html.includes('id="converterPage"') && !html.includes('data-page="converter"'));
assert(!source.includes('loadConverterCurrencies'), 'no fetched currency list');
for (const code of ['MYR','USD','SGD','CNY','EUR','GBP','JPY','AUD']) assert(source.includes('["' + code + '",'), code);
const css = fs.readFileSync('style.css', 'utf8');
assert(html.includes('id="doughnutButton"') && html.indexOf('id="spendingLegend"') > html.indexOf('id="categoryListModal"')); // category list lives in the tap-the-ring modal, not on the dashboard
// Swipe click suppression: a tap still clicks, a drag does not, and
// swiping the dashboard header no longer changes the month.
context.setupSwipeClickSuppression();
const target = kind => ({
    classList: { contains: x => x === 'page' },
    parentElement: null, scrollWidth: 0, clientWidth: 0,
    closest: selector => selector === '.page' ? {} : kind === 'control' ? {} : null,
});
function swipe(kind, dx, dy = 0, x = 180) {
    const t = target(kind);
    listeners.touchstart({ touches: [{ clientX: x, clientY: 150 }], target: t });
    listeners.touchmove({ touches: [{ clientX: x + dx, clientY: 150 + dy }], cancelable: true, preventDefault() {} });
    listeners.touchend({ changedTouches: [{ clientX: x + dx, clientY: 150 + dy }] });
}
function clickPrevented() {
    let prevented = false;
    listeners.click({ detail: 1, preventDefault() { prevented = true; }, stopImmediatePropagation() {} });
    return prevented;
}
swipe('page', 4); assert.equal(clickPrevented(), false);
const monthBefore = state.selectedMonth;
swipe('page', -90); assert.equal(clickPrevented(), true);
assert.equal(state.selectedMonth, monthBefore);
swipe('control', -90); // controls keep their own gestures; no crash, no month change
assert.equal(state.selectedMonth, monthBefore);
modalOpen = true; swipe('page', -90); modalOpen = false; // blocked while a modal is open
// Swipe arbitration (1.12.5): while the Analysis month swipe owns a
// gesture, a touch starting outside the calendar card must not become
// a page swipe — that is how the page used to join in mid-drag and
// slide to Dashboard. After the month gesture and its settle lock
// end, page swiping works again.
{
    const lockStart = source.indexOf('let swipeGestureOwner');
    const navEnd = source.indexOf('\nfunction setupNavigation');
    assert(lockStart >= 0 && navEnd > lockStart, 'swipe lock + navigation present');
    let fakeNow = 100000;
    const FakeDate = function (...args) { return new Date(...args); };
    FakeDate.now = () => fakeNow;
    const pageListeners = {};
    const pageEls = {};
    const makePageEl = () => ({
        style: {}, classes: new Set(),
        classList: { add(c) { this.owner.classes.add(c); }, remove(...cs) { cs.forEach(c => this.owner.classes.delete(c)); } },
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 360, height: 640 }),
    });
    for (const id of ['dashboardPage', 'analyzePage', 'transactionsPage', 'settingsPage']) {
        pageEls[id] = makePageEl();
        pageEls[id].classList.owner = pageEls[id];
    }
    const navigated = [];
    const swipeContext = vm.createContext({
        console, Date: FakeDate, Math, Number, String, Object, Array,
        state: { currentPage: 'analyze', activeModal: null },
        window: { innerWidth: 360 },
        navigateToPage: page => navigated.push(page),
        setTimeout: fn => { fn(); return 0; },
        document: {
            body: { classList: { contains: () => false } },
            querySelector: () => null,
            getElementById: id => pageEls[id] || null,
            addEventListener: (name, fn) => { (pageListeners[name] ||= []).push(fn); },
        },
    });
    vm.runInContext(source.slice(lockStart, navEnd), swipeContext);
    swipeContext.setupSwipeNavigation();
    const fire = (name, event) => (pageListeners[name] || []).forEach(fn => fn(event));
    const outsideTarget = { closest: () => null };
    const pageSwipeRight = () => {
        fire('touchstart', { touches: [{ clientX: 100, clientY: 300 }], target: outsideTarget });
        fire('touchmove', { touches: [{ clientX: 250, clientY: 300 }], cancelable: true, preventDefault() {} });
        const dragging = pageEls.dashboardPage.classes.has('swipe-neighbor');
        fire('touchend', { changedTouches: [{ clientX: 250, clientY: 300 }] });
        return dragging;
    };
    assert.equal(swipeContext.claimSwipeGesture('analyze-month'), true);
    assert.equal(pageSwipeRight(), false, 'page swipe blocked while month swipe owns the gesture');
    assert.deepEqual(navigated, []);
    swipeContext.releaseSwipeGesture('analyze-month', 300);
    assert.equal(pageSwipeRight(), false, 'page swipe blocked during month settle lock');
    fakeNow += 301;
    assert.equal(pageSwipeRight(), true, 'page swipe works after the lock expires');
    assert.deepEqual(navigated, ['dashboard']);
    // The month drag must not re-render the real calendar card (that
    // destroyed the touched date cell), and must claim the gesture
    // instead of stopping propagation.
    const beginDrag = source.slice(source.indexOf('const beginAnalyzeDrag'), source.indexOf('const clearAnalyzeClones'));
    assert(beginDrag.includes('analyzeCalendarPreview(neighborMonth)'));
    assert(!beginDrag.includes('renderAnalyzePage()'), 'no mid-drag re-render of the real card');
    const calTouch = source.slice(source.indexOf('calendarSection?.addEventListener("touchstart"'), source.indexOf('document.addEventListener("touchmove"', source.indexOf('calendarSection?.addEventListener("touchstart"')));
    assert(calTouch.includes('claimSwipeGesture("analyze-month")'));
    assert(!calTouch.includes('stopPropagation()'), 'calendar touchstart lets document handlers reset');
}
console.log('PASS: month rollover, income/expense separation, cumulative balance, newest-first list, combined filters, static markup, swipe click suppression, no month swipe, swipe arbitration.');
