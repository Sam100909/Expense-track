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
const context = vm.createContext({ state, console, Date, Number, String, Object, Array, Math,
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
context.setSelectedMonth('2027-02'); assert.equal(state.selectedDate, '2027-02-28');
assert.equal(context.getAllTimeBalance(), balance);
assert.equal(state.transactionMonth, '2026-09'); // dashboard month does not move the transactions filter
context.setSelectedMonth('2026-13'); assert.equal(state.selectedMonth, '2027-02'); // invalid month ignored
context.setSelectedMonth('2026-12');
// Transaction list: newest first, grouped by day.
element('searchInput').value = ''; element('typeFilter').value = 'all'; element('categoryFilter').value = 'all';
state.transactionMonth = '2026-12';
context.renderAllTransactions();
const list = element('allTransactions').innerHTML;
assert(list.indexOf('21 Dec 2026') < list.indexOf('20 Dec 2026'));
assert(list.indexOf('20 Dec 2026') < list.indexOf('>1 Dec 2026<'));
// Combined filters with no match show the empty state for that month.
element('searchInput').value = 'match'; element('typeFilter').value = 'expense'; element('categoryFilter').value = 'Salary';
state.transactionMonth = '2026-09';
context.renderAllTransactions();
assert(element('allTransactions').innerHTML.includes('September 2026'));
// Static markup: one search box, budget form present once, removed modal stays removed.
assert.equal((html.match(/id="searchInput"/g) || []).length, 1);
assert.equal((html.match(/id="budgetForm"/g) || []).length, 1);
assert(!html.includes('id="dateFilter"'));
assert(!html.includes('expenseCategoryModal'));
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
console.log('PASS: month rollover, income/expense separation, cumulative balance, newest-first list, combined filters, static markup, swipe click suppression, no month swipe.');
