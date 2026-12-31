// Exercise actual navigation functions without storage, authentication or network.
// Run from the repo root: node scripts/verify-modal-navigation.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('script.js', 'utf8');
// Every overlay clearModalDisplay() knows about; keep in sync with script.js.
const ids = ['dashboardMonthModal', 'colourModal', 'transactionModal', 'transactionViewModal', 'budgetModal', 'guestImportModal', 'categoryPickerModal', 'datePickerModal', 'recentModal', 'filterCategoryModal', 'filterMonthModal', 'budgetCategoryPickerModal', 'settingsPickerModal', 'settingsSectionModal', 'currencyPicker', 'addMenuModal'];
const elements = {};
function element(id) {
    return elements[id] ||= {
        dataset: {}, inert: false, style: { removeProperty() {}, setProperty() {} },
        classList: (() => { const classes = new Set(['hidden']); return { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x), toggle: (x, force) => force ? classes.add(x) : classes.delete(x) }; })(),
        reset() {}, focus() {}, blur() {},
    };
}
const state = { currentPage: 'dashboard', currentType: 'expense', activeModal: null, editingTransactionId: null, overlayReturnState: null, transactions: [{ id: 'income', type: 'income' }, { id: 'expense', type: 'expense' }] };
const originalData = JSON.stringify(state.transactions);
let stack = [{ expenseTracker: true, page: 'dashboard', modal: null }], index = 0;
const listeners = {};
const history = {
    get state() { return stack[index]; },
    pushState(entry) { stack = stack.slice(0, ++index); stack.push(entry); },
    replaceState(entry) { stack[index] = entry; },
    back() { if (index) { index--; context.restoreModalFromHistory(stack[index]); } },
};
let nativeBack, exits = 0;
const context = vm.createContext({ state, history, console, Set,
    document: { getElementById: element, querySelectorAll: () => [], activeElement: element('focus'), body: element('body'), documentElement: element('root'), addEventListener() {} },
    window: { location: { href: 'test://app' }, Capacitor: { getPlatform: () => 'android' }, addEventListener: (name, fn) => listeners[name] = fn },
    getNativePlugin: () => ({ addListener(name, fn) { if (name === 'backButton') nativeBack = fn; }, exitApp() { exits++; } }),
    closeSidebarMenu() {}, closeCurrencyPicker() { element('currencyPicker').classList.add('hidden'); },
    stopTransactionModalViewport() {}, setTransactionSubmitting() {}, setTransactionType(type) { state.currentType = type; },
    showPage(page) { state.currentPage = page; },
    displayTransactionModal(type, transaction) { state.currentType = type; state.editingTransactionId = transaction?.id || null; state.activeModal = 'transaction'; element('transactionModal').classList.remove('hidden'); element('body').classList.add('modal-open'); },
    displayTransactionView(transaction) { state.activeModal = 'view'; element('transactionViewModal').classList.remove('hidden'); element('body').classList.add('modal-open'); element('transactionViewModal').dataset.id = transaction.id; },
});
vm.runInContext('let modalSession = 0; const retiredModalSessions = new Set();', context);
for (const name of ['clearModalDisplay', 'dismissActiveModalForNavigation', 'prepareModalSwitch', 'createHistoryState', 'rememberOverlayReturnState', 'isOverlayVisible', 'closeTopOverlayForBack', 'navigateToPage', 'setupHistoryNavigation', 'restoreModalFromHistory', 'openTransactionView', 'openTransactionModal', 'closeTransactionView', 'hideTransactionView', 'closeTransactionModal', 'hideTransactionModal', 'closeBudgetModal', 'hideBudgetModal', 'hideAppearanceModal', 'setupNativeShell', 'openAddMenu', 'closeAddMenu']) {
    const start = source.indexOf('function ' + name + '(');
    assert(start >= 0, name);
    vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2), context);
}
function visible(expected) {
    assert.deepEqual(ids.filter(id => !element(id).classList.contains('hidden')), expected ? [expected] : []);
}
context.setupHistoryNavigation(); context.setupNativeShell();

// Transaction view: open, close, Back does not reopen it.
context.openTransactionView(state.transactions[0]); visible('transactionViewModal');
context.closeTransactionView(); visible(); history.back(); visible();
// Replacing the viewed transaction keeps a single overlay.
context.openTransactionView(state.transactions[0]);
context.openTransactionView(state.transactions[1]); visible('transactionViewModal');
assert.equal(element('transactionViewModal').dataset.id, 'expense');
// View -> edit is nested: Back returns to the view, then closes.
context.openTransactionModal('income', state.transactions[0]); visible('transactionModal');
nativeBack(); visible('transactionViewModal'); nativeBack(); visible();
// Reopening the form with the other type replaces it in place.
context.openTransactionModal('income'); context.openTransactionModal('expense'); visible('transactionModal');
assert.equal(state.currentType, 'expense'); nativeBack(); visible();
// Picker overlays have no history entry: Back closes only the overlay.
element('categoryPickerModal').classList.remove('hidden');
nativeBack(); visible(); assert.equal(state.currentPage, 'dashboard');
// Bottom navigation closes whichever modal is open.
for (const id of ids) {
    context.prepareModalSwitch(); element(id).classList.remove('hidden'); state.activeModal = id;
    history.pushState(context.createHistoryState('dashboard', id));
    context.navigateToPage('settings'); visible(); assert.equal(state.currentPage, 'settings');
    assert.equal(state.activeModal, null); assert.equal(element('body').classList.contains('modal-open'), false);
}
// Also recover existing accidental stacks, not just correctly tracked windows.
ids.forEach(id => element(id).classList.remove('hidden'));
context.navigateToPage('budget'); visible();
// A retired modal session must not come back through history.
state.currentPage = 'dashboard';
context.openTransactionView(state.transactions[0]); visible('transactionViewModal');
context.navigateToPage('settings'); visible();
history.back(); visible();
// Add menu is a stack step: form opened from it returns to the menu on
// Back, then to the page; a completed save skips the menu.
state.currentPage = 'dashboard';
context.openAddMenu(); visible('addMenuModal');
context.closeAddMenu({ keepHistory: true });
context.openTransactionModal('income'); visible('transactionModal');
nativeBack(); visible('addMenuModal');
nativeBack(); visible();
context.openAddMenu(); visible('addMenuModal');
context.closeAddMenu({ keepHistory: true });
context.openTransactionModal('expense'); visible('transactionModal');
state.skipReturnModal = true;
context.closeTransactionModal(); visible();
// Android Back on the dashboard with nothing open exits the app.
state.currentPage = 'dashboard'; nativeBack(); assert.equal(exits, 1);
assert.equal(JSON.stringify(state.transactions), originalData);
console.log('PASS: view/edit replacement, nested Back, picker-overlay Back, all modal-to-bottom-navigation transitions, stale-history suppression, one overlay, Android Back handler, unchanged transaction data.');
