import { app, db } from "./firebase-config.js";

import {
    getAuth,
    GoogleAuthProvider,
    signInWithCredential,
    signInWithPopup,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    deleteDoc,
    updateDoc,
    doc,
    getDoc,
    getDocs,
    query,
    orderBy,
    onSnapshot,
    serverTimestamp,
    setDoc,
    deleteField,
    waitForPendingWrites
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   FIREBASE
========================================================= */

const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

function getNativePlugin(name) {
    return window.Capacitor?.isNativePlatform?.()
        ? window.Capacitor?.Plugins?.[name]
        : null;
}

async function signInWithNativeGoogle() {
    const firebaseAuthentication = getNativePlugin("FirebaseAuthentication");
    if (!firebaseAuthentication) return null;

    const result = await firebaseAuthentication.signInWithGoogle();
    const idToken = result?.credential?.idToken;
    if (!idToken) {
        throw new Error("Native Google Sign-In did not return an ID token.");
    }

    return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}

function setupNativeShell() {
    const appPlugin = getNativePlugin("App");
    if (appPlugin) {
        appPlugin.addListener("backButton", function () {
            if (closeTopOverlayForBack()) return;
            if (state.activeModal === "dashboard-month") { history.back(); return; }
            if (state.activeModal && history.state?.expenseTracker && history.state.modal) { history.back(); return; }
            if (document.getElementById("sidebar")?.classList.contains("open")) { closeSidebarMenu(); return; }
            if (dismissActiveModalForNavigation()) return;
            closeSidebarMenu();

            if (history.state?.expenseTracker && state.currentPage !== "dashboard") {
                history.back();
                return;
            }

            if (window.Capacitor?.getPlatform?.() === "android") {
                appPlugin.exitApp();
            }
        });
    }

    document.addEventListener("click", async function (event) {
        const link = event.target.closest("a[href]");
        if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        const url = new URL(link.href, window.location.href);
        if (url.protocol !== "http:" && url.protocol !== "https:") return;
        if (url.origin === window.location.origin) return;

        const browser = getNativePlugin("Browser");
        if (!browser) return;
        event.preventDefault();
        await browser.open({ url: url.href });
    }, true);
}


/* =========================================================
   STATE
========================================================= */

const state = {
    transactions: [],
    currentType: "expense",
    balanceVisible: true,
    currency: "MYR",
    currentUser: null,
    nickname: "",
    nicknameSaving: false,
    nicknameRequestId: 0,
    unsubscribeTransactions: null,
    guestMode: false,
    authResolved: false,
    transactionsLoaded: false,
    currentPage: "dashboard",
    activeModal: null,
    editingTransactionId: null,
    selectedSubcategory: "",
    overlayReturnState: null,
    selectedMonth: getMonthKey(new Date()),
    analyzeMonth: getMonthKey(new Date()),
    transactionMonth: getMonthKey(new Date()),
    selectedDate: getDateKey(new Date()),
    followingToday: true,
    currentBudget: null,
    unsubscribeBudget: null,
    spendingChart: null,
    dashboardReady: false,
    dashboardUid: null,
    dashboardSignature: null,
    dashboardSpendingSignature: null,
    hasPendingWrites: false,
    syncFailed: false,
    transactionSubmitting: false,
    pendingWriteCheck: 0,
    pendingUndo: null,
    toastTimer: null,
    greetingTimer: null,
    transactionViewportSync: null,
    transactionViewportListening: false
};


/* =========================================================
   CATEGORIES
========================================================= */

const categories = {
    expense: [
        "Food",
        "Transport",
        "Car Maintenance",
        "Shopping",
        "Household",

        "Rent",
        "Bills",
        "Entertainment",
        "Education",
        "Health",
        "Other"
    ],

    income: [
        "Salary",
        "Allowance",
        "Bonus",
        "Gift",
        "Business",
        "Other"
    ]
};


/* =========================================================
   START APP
========================================================= */

document.addEventListener("DOMContentLoaded", function () {


    setupLogin();
    setupGuestLogin();
    setupNavigation();
    setupTransactionModal();
    setupTransactionView();
    setupSplashScreen();
    setupHistoryNavigation();
    setupQuickActions();
    setupFilters();
    setupSettings();
    setupNativeShell();

    loadLocalSettings();
    document.body.classList.add("dashboard-active");
    scheduleGreetingBoundaryCheck();
    updateAll();
    applyLanguage(getLanguage());
    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) { updateTodayDateLabel(); updateGreeting(); scheduleGreetingBoundaryCheck(); updateDashboard(); }
    });

});


/* =========================================================
   AUTH STATE
========================================================= */

onAuthStateChanged(auth, function (user) {

    state.authResolved = true;

    if (user) {


        state.currentUser = user;
        state.guestMode = false;
        state.transactionsLoaded = false;
        const nicknameRequestId = ++state.nicknameRequestId;
        state.nickname = getCachedNickname(user.uid);
        beginDashboardLoad(user.uid);

        updateUserProfile(user);
        updateNicknameInput();
        loadNickname(user, nicknameRequestId);

        completeStartup("app");

        loadFirestoreTransactions(user.uid);

    } else {


        if (!state.guestMode) {

            state.currentUser = null;
            state.nickname = "";
            state.nicknameRequestId++;
            resetDashboardDisplay();
            state.transactions = [];
            state.transactionsLoaded = false;

            if (state.unsubscribeTransactions) {
                state.unsubscribeTransactions();
                state.unsubscribeTransactions = null;
            }

            updateUserProfile(null);
            completeStartup("login");

        }

    }

});


/* =========================================================
   GOOGLE LOGIN
========================================================= */

function setupLogin() {

    const loginButton =
        document.getElementById("loginButton");


    if (!loginButton) {
        console.error("loginButton not found");
        return;
    }

    loginButton.addEventListener("click", async function () {


        try {


            const result =
                await signInWithNativeGoogle() ||
                await signInWithPopup(
                    auth,
                    googleProvider
                );


            state.currentUser =
                result.user;

            state.guestMode = false;

            updateUserProfile(
                result.user
            );

            completeStartup("app");

            showToast(
                "Welcome, " +
                (
                    result.user.displayName ||
                    "User"
                ) +
                "!"
            );

        } catch (error) {

            console.error(
                "GOOGLE LOGIN ERROR:",
                error
            );

            console.error(
                "ERROR CODE:",
                error.code
            );

            console.error(
                "ERROR MESSAGE:",
                error.message
            );

            alert(
                "Google Login Error\n\n" +
                error.code +
                "\n\n" +
                error.message
            );

        }

    });

}


/* =========================================================
   GUEST LOGIN
========================================================= */

function setupGuestLogin() {

    const guestButton =
        document.getElementById("guestButton");

    if (!guestButton) {
        return;
    }

    guestButton.addEventListener(
        "click",
        function () {


            state.guestMode = true;
            state.currentUser = null;
            state.transactions = loadGuestTransactions();
            state.transactionsLoaded = true;
            loadRecurringRules();
            state.dashboardUid = "guest";
            state.dashboardReady = true;
            state.dashboardSignature = null;
            state.dashboardSpendingSignature = null;

            completeStartup("app");
            updateUserProfile(null);

            updateAll();
            document.body.classList.remove("dashboard-pending");

            showToast("Guest mode");

        }
    );

}


/* =========================================================
   SHOW / HIDE
========================================================= */

function completeStartup(destination) {
    if (destination === "app") {
        hideLogin();
        showApp();
    } else {
        hideApp();
        showLogin();
    }

    document.body.classList.remove("auth-pending");
}


function hideLogin() {

    const login =
        document.getElementById("loginScreen");

    if (login) {
        login.classList.add("hidden");
    }

}


function showLogin() {

    const login =
        document.getElementById("loginScreen");

    if (login) {
        login.classList.remove("hidden");
    }

}


function showApp() {

    const appScreen =
        document.getElementById("app");

    if (appScreen) {
        appScreen.classList.remove("hidden");
    }

}


function hideApp() {

    const appScreen =
        document.getElementById("app");

    if (appScreen) {
        appScreen.classList.add("hidden");
    }

}


/* =========================================================
   LOGOUT
========================================================= */

async function logoutUser() {

    try {

        await getNativePlugin("FirebaseAuthentication")?.signOut();

        await signOut(auth);

        state.currentUser = null;
        state.guestMode = false;
        resetDashboardDisplay();
        state.transactions = [];

        if (state.unsubscribeTransactions) {

            state.unsubscribeTransactions();

            state.unsubscribeTransactions =
                null;

        }

        hideApp();
        showLogin();

        showToast("Logged out");

    } catch (error) {

        console.error(
            "Logout failed:",
            error
        );

        showToast(
            "Logout failed",
            true
        );

    }

}


/* =========================================================
   FIRESTORE LOAD
========================================================= */

function loadFirestoreTransactions(userId) {

    if (!userId) {
        return;
    }

    if (state.unsubscribeTransactions) {

        state.unsubscribeTransactions();

    }

    state.transactionsLoaded = false;

    const transactionsRef =
        collection(
            db,
            "users",
            userId,
            "transactions"
        );

    state.unsubscribeTransactions =
        onSnapshot(
            transactionsRef,
            { includeMetadataChanges: true },
            function (snapshot) {

                // An old listener can resolve after an account switch; never display
                // its cached documents for the new account.
                if (!state.currentUser || state.currentUser.uid !== userId || state.dashboardUid !== userId) return;

                state.transactions =
                    snapshot.docs.map(
                        function (document) {

                            const data =
                                document.data();

                            return {
                                id: document.id,
                                type:
                                    data.type ||
                                    "expense",
                                amount:
                                    Number(
                                        data.amount ||
                                        0
                                    ),
                                category:
                                    data.category ||
                                    "Other",
                                subcategory:
                                    data.subcategory ||
                                    "",
                                date:
                                    data.date ||
                                    "",
                                note:
                                    data.note ||
                                    "",
                                createdAt: data.createdAt || null
                            };

                        }
                    ).sort(sortTransactionsNewestFirst);

                state.transactionsLoaded = true;
                state.dashboardReady = true;
                if (!state.unsubscribeRecurring) loadRecurringRules(); else materializeRecurring();

                updatePendingWriteStatus(snapshot.metadata.hasPendingWrites);
                updateAll();
                document.body.classList.remove("dashboard-pending");

            },
            function (error) {

                console.error(
                    "Firestore error:",
                    error
                );

                state.syncFailed = true;
                refreshSyncStatus();

                showToast(
                    "Could not load transactions",
                    true
                );

            }
        );

}


/* =========================================================
   MONEY SOUND (cha-ching after adding expense/income)
   Synthesised with Web Audio — no audio file, works offline.
========================================================= */

let moneyAudioContext = null;

function primeMoneySound() {
    // Create/resume inside the save tap's gesture, so playback after the
    // async save is not blocked by autoplay policies.
    try {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        if (!moneyAudioContext) moneyAudioContext = new AudioCtor();
        if (moneyAudioContext.state === "suspended") moneyAudioContext.resume();
    } catch (error) { /* sound is optional; never block saving */ }
}

function playMoneySound() {
    try {
        primeMoneySound();
        const ctx = moneyAudioContext;
        if (!ctx) return;
        const start = ctx.currentTime + 0.01;
        const master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(ctx.destination);

        // "Ka": short mechanical click of the register drawer.
        const clickBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
        const clickData = clickBuffer.getChannelData(0);
        for (let i = 0; i < clickData.length; i++) {
            clickData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / clickData.length, 2);
        }
        const click = ctx.createBufferSource();
        click.buffer = clickBuffer;
        const clickFilter = ctx.createBiquadFilter();
        clickFilter.type = "bandpass";
        clickFilter.frequency.value = 2400;
        clickFilter.Q.value = 0.8;
        const clickGain = ctx.createGain();
        clickGain.gain.setValueAtTime(0.35, start);
        clickGain.gain.exponentialRampToValueAtTime(0.001, start + 0.05);
        click.connect(clickFilter).connect(clickGain).connect(master);
        click.start(start);

        // Low thunk under the click.
        const thunk = ctx.createOscillator();
        thunk.type = "sine";
        thunk.frequency.setValueAtTime(190, start);
        thunk.frequency.exponentialRampToValueAtTime(90, start + 0.09);
        const thunkGain = ctx.createGain();
        thunkGain.gain.setValueAtTime(0.18, start);
        thunkGain.gain.exponentialRampToValueAtTime(0.001, start + 0.1);
        thunk.connect(thunkGain).connect(master);
        thunk.start(start);
        thunk.stop(start + 0.11);

        // "Ching": register bell plus coin sparkle, slightly after the click.
        const bellAt = start + 0.07;
        [[2093, 0.16, 0.55], [2637, 0.09, 0.42], [3136, 0.05, 0.3]].forEach(function (partial) {
            const osc = ctx.createOscillator();
            osc.type = "sine";
            osc.frequency.value = partial[0];
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(partial[1], bellAt);
            gain.gain.exponentialRampToValueAtTime(0.0008, bellAt + partial[2]);
            osc.connect(gain).connect(master);
            osc.start(bellAt);
            osc.stop(bellAt + partial[2] + 0.02);
        });
        [[4200, 0.1], [5600, 0.16]].forEach(function (coin) {
            const osc = ctx.createOscillator();
            osc.type = "triangle";
            osc.frequency.value = coin[0];
            const gain = ctx.createGain();
            const at = start + coin[1];
            gain.gain.setValueAtTime(0.045, at);
            gain.gain.exponentialRampToValueAtTime(0.0008, at + 0.16);
            osc.connect(gain).connect(master);
            osc.start(at);
            osc.stop(at + 0.18);
        });
    } catch (error) { /* sound is optional; never block saving */ }
}


/* =========================================================
   SAVE TRANSACTION
========================================================= */

async function saveTransaction() {

    const amountInput =
        document.getElementById("amountInput");

    const categoryInput =
        document.getElementById("categoryInput");

    const dateInput =
        document.getElementById("dateInput");

    const noteInput =
        document.getElementById("noteInput");


    const form = document.getElementById("transactionForm");
    if (!amountInput || !categoryInput || !dateInput || !noteInput || !form) {
        showToast("Transaction form is unavailable. Please reopen it.", true);
        return;
    }

    if (state.transactionSubmitting) return;


    const amount =
        Number(amountInput.value);

    const category =
        categoryInput.value;

    const date =
        dateInput.value;

    const note =
        noteInput.value.trim();


    if (!Number.isFinite(amount) || amount <= 0) {

        showToast(
            "Please enter a valid amount",
            true
        );

        amountInput.focus();
        return;

    }


    if (!category) {

        showToast(
            "Please select a category",
            true
        );

        document.getElementById("categoryPickerButton")?.focus();
        return;

    }


    if (!date) {

        showToast(
            "Please select a date",
            true
        );

        document.getElementById("datePickerButton")?.focus();
        return;

    }

    let finalAmount = amount;
    let finalNote = note;
    if (txFormCurrency && txFormCurrency !== state.currency) {
        const rate = await fetchExchangeRate(txFormCurrency, state.currency);
        if (!rate) {
            showToast(t("Rate unavailable — try again when online"), true);
            return;
        }
        finalAmount = Math.round(amount * rate * 100) / 100;
        const original = txFormCurrency + " " + amount.toFixed(2);
        finalNote = note ? note + " (" + original + ")" : original;
    }

    const transactionData = {
        type: state.currentType,
        amount: finalAmount,
        category: category,
        subcategory: category === "Food" ? (state.selectedSubcategory || "") : "",
        date: date,
        note: finalNote
    };

    setTransactionSubmitting(true);
    if (!state.editingTransactionId) primeMoneySound();

    if (state.editingTransactionId) {

        const id = state.editingTransactionId;

        if (state.guestMode) {

            state.transactions = state.transactions.map(
                function (transaction) {
                    return transaction.id === id
                        ? { ...transaction, ...transactionData }
                        : transaction;
                }
            );

            persistGuestTransactions();

            resetTransactionForm();
            closeTransactionModal();
            updateAll();
            showToast("Transaction updated");
            setTransactionSubmitting(false);
            return;

        }

        if (!state.currentUser) {
            showToast("Please login first", true);
            setTransactionSubmitting(false);
            return;
        }

        try {

            const writePromise = updateDoc(
                doc(
                    db,
                    "users",
                    state.currentUser.uid,
                    "transactions",
                    id
                ),
                transactionData
            );

            queueTransactionWrite(writePromise, "Failed to update transaction");
            if (!navigator.onLine) {
                resetTransactionForm();
                closeTransactionModal();
                updateAll();
                showToast("Transaction saved and will sync when you reconnect");
                setTransactionSubmitting(false);
                return;
            }
            await writePromise;
            resetTransactionForm();
            closeTransactionModal();
            updateAll();
            showToast("Transaction updated");

        } catch (error) {

            console.error("Failed to update transaction:", error);
            showToast("Failed to update transaction. Your changes are still in the form.", true);

        }

        setTransactionSubmitting(false);

        return;

    }


    if (!state.currentUser) {

        if (state.guestMode) {

            const transaction = {
                id:
                    Date.now().toString(),
                ...transactionData
            };

            state.transactions.unshift(
                transaction
            );

            persistGuestTransactions();
            createRecurringRuleIfNeeded(transactionData);
            mascotReact(transactionData.type === "income" ? "income" : "expense");

            resetTransactionForm();
            closeTransactionModal();
            updateAll();
            playMoneySound();

            showToast(
                "Transaction added"
            );

            setTransactionSubmitting(false);
            return;

        }

        showToast(
            "Please login first",
            true
        );

        setTransactionSubmitting(false);

        return;

    }


    try {

        const transactionsRef =
            collection(
                db,
                "users",
                state.currentUser.uid,
                "transactions"
            );


        const transactionRef = doc(transactionsRef);
        const writePromise = setDoc(
            transactionRef,
            {
                ...transactionData,
                createdAt:
                    serverTimestamp()
            }
        );

        queueTransactionWrite(writePromise, "Failed to save transaction");
        createRecurringRuleIfNeeded(transactionData);
            mascotReact(transactionData.type === "income" ? "income" : "expense");
        if (!navigator.onLine) {
            resetTransactionForm();
            closeTransactionModal();
            updateAll();
            playMoneySound();
            showToast("Transaction saved and will sync when you reconnect");
            setTransactionSubmitting(false);
            return;
        }
        await writePromise;
        resetTransactionForm();
        closeTransactionModal();
        updateAll();
        playMoneySound();

        showToast(
            state.currentType === "income"
                ? "Income added successfully"
                : "Expense added successfully"
        );

    } catch (error) {

        console.error(
            "Failed to save transaction:",
            error
        );

        showToast(
            "Failed to save transaction. Your entry is still in the form.",
            true
        );

    }

    setTransactionSubmitting(false);

}


/* =========================================================
   DELETE TRANSACTION
========================================================= */

async function deleteTransaction(id) {

    const viewDelete =
        document.getElementById("deleteTransactionButton");

    if (viewDelete && viewDelete.dataset.transactionId === id) {
        closeTransactionView();
    }


    if (state.guestMode) {

        state.transactions =
            state.transactions.filter(
                function (transaction) {
                    return transaction.id !== id;
                }
            );

        persistGuestTransactions();

        updateAll();

        showToast(
            "Transaction deleted"
        );

        return;

    }


    if (!state.currentUser) {
        return;
    }


    const transaction = state.transactions.find(function (item) { return item.id === id; });
    if (!transaction) return;
    state.transactions = state.transactions.filter(function (item) { return item.id !== id; });
    updateAll();
    try {
        const writePromise = deleteDoc(doc(db, "users", state.currentUser.uid, "transactions", id));
        queueTransactionWrite(writePromise, "Failed to delete transaction");
        showUndoToast(transaction);

    } catch (error) {

        state.transactions.unshift(transaction); updateAll(); state.syncFailed = true; refreshSyncStatus(); console.error(
            "Delete failed:",
            error
        );

        showToast(
            "Delete failed",
            true
        );

    }

}


/* =========================================================
   NAVIGATION
========================================================= */

// One horizontal gesture, one owner. The page swipe and the Analysis
// month swipe must never run together (Bryan's video, 1.12.3/1.12.4:
// the calendar moved first, then the whole page joined in and slid to
// Dashboard). Zone exclusion alone cannot guarantee that: when the
// month drag re-rendered the calendar, the touched date cell was
// destroyed mid-gesture, and the browser could start a fresh touch
// sequence on whatever was under the finger by then — outside the
// calendar card, so the page swipe claimed it. Two defences now:
// the month drag no longer destroys the touched element (see
// setupAddMenu), and whichever swipe claims a gesture locks the
// other out until the gesture and its settle animation are over,
// including any touch sequence the browser synthesises in between.
let swipeGestureOwner = null;
let swipeGestureLockUntil = 0;
function claimSwipeGesture(owner) {
    if (swipeGestureOwner && swipeGestureOwner !== owner) return false;
    if (swipeGestureOwner !== owner && Date.now() < swipeGestureLockUntil) return false;
    swipeGestureOwner = owner;
    return true;
}
function releaseSwipeGesture(owner, lockMs) {
    // Only the owner can release (and set the settle lock); the other
    // swipe's touchend for the same finger must not clear it.
    if (swipeGestureOwner !== owner) return;
    swipeGestureOwner = null;
    swipeGestureLockUntil = lockMs ? Date.now() + lockMs : 0;
}

function setupSwipeNavigation() {
    const pageOrder = ["dashboard", "analyze", "transactions", "settings"];
    let startX = 0, startY = 0, startTime = 0, tracking = false, dragging = false, startPage = null;
    let currentEl = null, neighborEl = null, neighborPage = null, lastDx = 0, direction = 0;
    // Pages are never moved in the DOM and entrance animations are never
    // replayed: the current page slides in place, the neighbour slides in
    // as a fixed layer sized exactly like the current page. Moving nodes
    // into an overlay (the old approach) shifted layout twice per swipe,
    // and removing the no-animation class restarted the fade-in.
    function clearDragStyles() {
        [currentEl, neighborEl].forEach(function (el) {
            if (!el) return;
            el.classList.remove("swipe-neighbor", "swipe-dragging");
            el.style.transform = "";
            el.style.transition = "";
            el.style.top = ""; el.style.left = "";
            el.style.width = ""; el.style.height = "";
        });
        currentEl = neighborEl = neighborPage = null; dragging = false; direction = 0;
    }
    function beginDrag(dx) {
        const index = pageOrder.indexOf(startPage);
        direction = dx < 0 ? 1 : -1;
        // Circular paging (Bryan, 2026-12-31): Settings swipes on
        // to Home, Home swipes back to Settings, so switching
        // ends takes one swipe instead of three.
        neighborPage = pageOrder[(index + direction + pageOrder.length) % pageOrder.length];
        neighborEl = document.getElementById(neighborPage + "Page");
        if (!neighborEl || !currentEl) return false;
        const rect = currentEl.getBoundingClientRect();
        neighborEl.classList.add("swipe-neighbor");
        neighborEl.style.top = rect.top + "px";
        neighborEl.style.left = rect.left + "px";
        neighborEl.style.width = rect.width + "px";
        neighborEl.style.height = rect.height + "px";
        currentEl.classList.add("swipe-dragging");
        return true;
    }
    function applyDrag(dx) {
        const width = window.innerWidth;
        currentEl.style.transform = "translateX(" + dx + "px)";
        neighborEl.style.transform = "translateX(" + (dx + direction * width) + "px)";
    }
    document.addEventListener("touchstart", function (event) {
        tracking = false; dragging = false;
        if (event.touches.length !== 1) return;
        if (state.activeModal || document.body.classList.contains("modal-open")) return;
        if (document.querySelector('[role="dialog"]:not(.hidden)')) return;
        if (document.getElementById("sidebar")?.classList.contains("open")) return;
        if (!pageOrder.includes(state.currentPage)) return;
        const target = event.target;
        if (target.closest("input, textarea, select, [data-no-page-swipe], .analyze-calendar-card, .mobile-floating-nav")) return;
        // The month swipe owns this gesture (or just finished settling):
        // a touch starting now, even outside the calendar card, is not
        // a page swipe.
        if (!claimSwipeGesture("page")) return;
        const touch = event.touches[0];
        if (touch.clientX < 28 || touch.clientX > window.innerWidth - 28) { releaseSwipeGesture("page", 0); return; }
        startX = touch.clientX; startY = touch.clientY; startTime = Date.now(); startPage = state.currentPage; lastDx = 0;
        currentEl = document.getElementById(startPage + "Page");
        tracking = Boolean(currentEl);
        if (!tracking) releaseSwipeGesture("page", 0);
    }, { passive: true });
    document.addEventListener("touchmove", function (event) {
        if (!tracking || event.touches.length !== 1) return;
        if (swipeGestureOwner !== "page") { tracking = false; clearDragStyles(); return; }
        const touch = event.touches[0];
        const dx = touch.clientX - startX, dy = touch.clientY - startY;
        if (!dragging) {
            if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { tracking = false; releaseSwipeGesture("page", 0); return; }
            if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
            if (!beginDrag(dx)) { tracking = false; releaseSwipeGesture("page", 0); return; }
            dragging = true;
        }
        if (event.cancelable) event.preventDefault();
        lastDx = dx;
        applyDrag(dx);
    }, { passive: false });
    function finish() {
        if (!tracking) { releaseSwipeGesture("page", 0); return; }
        tracking = false;
        // No settle lock for the page swipe: it never destroys the
        // touched element, so no synthesised touch follows it, and a
        // quick swipe back must work immediately.
        releaseSwipeGesture("page", 0);
        if (!dragging || !neighborEl) { clearDragStyles(); return; }
        const dx = lastDx, width = window.innerWidth;
        const velocity = Math.abs(dx) / Math.max(1, Date.now() - startTime);
        const commit = Math.abs(dx) > width * 0.28 || (Math.abs(dx) > 45 && velocity > 0.45);
        const targetPage = neighborPage, targetEl = neighborEl, fromPage = startPage;
        [currentEl, neighborEl].forEach(function (el) { el.style.transition = "transform .24s ease-out"; });
        applyDrag(commit ? -direction * width : 0);
        setTimeout(function () {
            if (commit && targetPage && state.currentPage === fromPage) {
                // Keep entrance animations off this page for good: removing
                // the class later would restart the fade-in (the flicker).
                targetEl.classList.add("no-page-enter");
                clearDragStyles();
                navigateToPage(targetPage);
            } else {
                clearDragStyles();
            }
        }, 250);
    }
    document.addEventListener("touchend", finish, { passive: true });
    document.addEventListener("touchcancel", finish, { passive: true });
}

function setupNavigation() {
    setupSwipeNavigation();

    document
        .querySelectorAll(".nav-item, .mobile-nav-item")
        .forEach(function (button) {

            button.addEventListener(
                "click",
                function () {

                    const page =
                        button.dataset.page;

                    if (page) {
                        navigateToPage(page);
                    }

                }
            );

        });


    document
        .querySelectorAll("[data-page]")
        .forEach(function (element) {

            if (
                element.classList.contains(
                    "nav-item"
                ) ||
                element.classList.contains(
                    "mobile-nav-item"
                )
            ) {
                return;
            }

            element.addEventListener(
                "click",
                function () {

                    const page =
                        element.dataset.page;

                    if (page) {
                        navigateToPage(page);
                    }

                }
            );

        });


    const openSidebar =
        document.getElementById(
            "openSidebarButton"
        );

    const closeSidebar =
        document.getElementById(
            "closeSidebarButton"
        );

    const overlay =
        document.getElementById(
            "sidebarOverlay"
        );


    if (openSidebar) {

        openSidebar.addEventListener(
            "click",
            function () {
                if (dismissActiveModalForNavigation() && history.state?.modal) {
                    history.replaceState(createHistoryState(state.currentPage), "", window.location.href);
                }

                rememberOverlayReturnState();
                const sidebar =
                    document.getElementById(
                        "sidebar"
                    );

                if (sidebar) {
                    sidebar.classList.add(
                        "open"
                    );
                }

                if (overlay) {
                    overlay.classList.remove(
                        "hidden"
                    );
                }

            }
        );

    }


    if (closeSidebar) {

        closeSidebar.addEventListener(
            "click",
            closeSidebarMenu
        );

    }


    if (overlay) {

        overlay.addEventListener(
            "click",
            closeSidebarMenu
        );

    }

}

function navigateToPage(pageName) {
    if (!dismissActiveModalForNavigation()) {
        showPage(pageName);
        return;
    }

    history.replaceState(createHistoryState(pageName), "", window.location.href);
    showPage(pageName, "none");
}


function closeSidebarMenu() {

    const sidebar =
        document.getElementById(
            "sidebar"
        );

    const overlay =
        document.getElementById(
            "sidebarOverlay"
        );


    if (sidebar) {
        sidebar.classList.remove(
            "open"
        );
    }

    if (overlay) {
        overlay.classList.add(
            "hidden"
        );
    }

}


let modalSession = 0;
const retiredModalSessions = new Set();

function clearModalDisplay() {
    closeSidebarMenu();
    const ids = ["dashboardMonthModal", "colourModal", "transactionModal", "transactionViewModal", "budgetModal", "guestImportModal", "categoryPickerModal", "datePickerModal", "recentModal", "categoryListModal", "analyzeDayModal", "txFilterModal", "filterCategoryModal", "filterMonthModal", "budgetCategoryPickerModal", "settingsPickerModal", "settingsSectionModal", "currencyPicker", "converterModal", "addMenuModal", "recurringModal", "txCurrencyModal", "scanModal"];
    const visible = id => {
        const element = document.getElementById(id);
        return element && !element.classList.contains("hidden");
    };
    const wasOpen = Boolean(state.activeModal || ids.some(visible));
    if (visible("transactionModal")) hideTransactionModal({ discard: true });
    if (visible("budgetModal")) hideBudgetModal({ discard: true });
    if (visible("colourModal")) hideAppearanceModal();
    ids.forEach(id => document.getElementById(id)?.classList.add("hidden"));
    state.activeModal = null;
    state.editingTransactionId = null;
    document.body.classList.remove("modal-open");
    document.documentElement.classList.remove("transaction-modal-open");
    return wasOpen;
}

function dismissActiveModalForNavigation() {
    const wasOpen = clearModalDisplay();
    if (history.state?.modalSession) retiredModalSessions.add(history.state.modalSession);
    return wasOpen;
}

function prepareModalSwitch(options = {}) {
    const previous = history.state;
    const wasOpen = clearModalDisplay();
    if (!options.nested) {
        if (wasOpen && previous?.modalSession) retiredModalSessions.add(previous.modalSession);
        if (wasOpen && previous?.expenseTracker && previous.modal) {
            history.replaceState(createHistoryState(state.currentPage), "", window.location.href);
        }
        modalSession += 1;
    }
}

function createHistoryState(page, modal = null, transactionId = null) {

    return {
        expenseTracker: true,
        page: page,
        modal: modal,
        modalSession: modal ? (history.state?.modal && !retiredModalSessions.has(history.state.modalSession) ? history.state.modalSession || modalSession : modalSession) : null,
        transactionId: transactionId
    };

}


function rememberOverlayReturnState() {
    state.overlayReturnState = history.state && history.state.expenseTracker
        ? { ...history.state }
        : createHistoryState(state.currentPage, state.activeModal === "transaction" ? "transaction" : null, state.editingTransactionId);
}

function isOverlayVisible(id) {
    const element = document.getElementById(id);
    return Boolean(element && !element.classList.contains("hidden"));
}

// Overlays without their own history entry (category picker, currency
// picker, guest import, sidebar): Back must close the overlay first and
// stay on the current page/form, not switch the page behind it.
function closeTopOverlayForBack() {
    if (isOverlayVisible("categoryPickerModal")) {
        document.getElementById("categoryPickerModal").classList.add("hidden");
        document.getElementById("categoryPickerButton")?.focus();
        return true;
    }
    if (isOverlayVisible("datePickerModal")) {
        document.getElementById("datePickerModal").classList.add("hidden");
        document.getElementById("datePickerButton")?.focus();
        return true;
    }
    if (isOverlayVisible("recentModal")) {
        document.getElementById("recentModal").classList.add("hidden");
        document.getElementById("recentButton")?.focus();
        return true;
    }
    if (isOverlayVisible("categoryListModal")) {
        document.getElementById("categoryListModal").classList.add("hidden");
        document.getElementById("doughnutButton")?.focus();
        return true;
    }
    if (isOverlayVisible("analyzeDayModal")) {
        document.getElementById("analyzeDayModal").classList.add("hidden");
        document.getElementById("analyzeDaySummary")?.focus();
        return true;
    }
    if (isOverlayVisible("filterCategoryModal")) {
        document.getElementById("filterCategoryModal").classList.add("hidden");
        document.getElementById("categoryFilterButton")?.focus();
        return true;
    }
    if (isOverlayVisible("filterMonthModal")) {
        document.getElementById("filterMonthModal").classList.add("hidden");
        document.getElementById("monthFilterButton")?.focus();
        return true;
    }
    if (isOverlayVisible("txFilterModal")) {
        document.getElementById("txFilterModal").classList.add("hidden");
        document.getElementById("txFilterButton")?.focus();
        return true;
    }
    if (isOverlayVisible("budgetCategoryPickerModal")) {
        document.getElementById("budgetCategoryPickerModal").classList.add("hidden");
        document.getElementById("budgetCategoryPickerButton")?.focus();
        return true;
    }
    if (isOverlayVisible("settingsPickerModal")) {
        document.getElementById("settingsPickerModal").classList.add("hidden");
        return true;
    }
    if (isOverlayVisible("settingsSectionModal")) {
        const sectionModal = document.getElementById("settingsSectionModal");
        if (sectionModal.__closeSettingsSection) sectionModal.__closeSettingsSection();
        else sectionModal.classList.add("hidden");
        return true;
    }
    if (isOverlayVisible("currencyPicker")) {
        closeCurrencyPicker();
        return true;
    }
    if (isOverlayVisible("converterModal")) {
        document.getElementById("converterModal").classList.add("hidden");
        document.getElementById("converterOpenButton")?.focus();
        return true;
    }
    // add-menu and scan have their own history entries: Back pops to
    // the previous screen and restoreModalFromHistory reopens it.
    if (isOverlayVisible("guestImportModal")) {
        document.getElementById("guestImportModal").classList.add("hidden");
        if (state.activeModal === "guest-import") state.activeModal = null;
        document.body.classList.remove("modal-open");
        return true;
    }
    if (document.getElementById("sidebar")?.classList.contains("open")) {
        closeSidebarMenu();
        return true;
    }
    return false;
}

function setupSplashScreen() {
    const splash = document.getElementById("splashScreen");
    if (!splash) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hide = function () {
        splash.classList.add("splash-done");
        setTimeout(function () { splash.remove(); }, 500);
    };
    splash.addEventListener("click", hide);
    setTimeout(hide, reduced ? 150 : 1500);
}

function setupHistoryNavigation() {

    const current = history.state;

    if (!current || !current.expenseTracker) {
        history.replaceState(
            createHistoryState("dashboard"),
            "",
            window.location.href
        );
    }

    window.addEventListener("popstate", function (event) {

        if (closeTopOverlayForBack()) {
            history.pushState(
                state.overlayReturnState || createHistoryState(state.currentPage, state.activeModal === "transaction" ? "transaction" : null, state.editingTransactionId),
                "",
                window.location.href
            );
            return;
        }

        const entry = event.state;

        // A null/external entry means the browser is leaving this app. Do not
        // push another entry or trap the device/browser Back action.
        if (!entry || !entry.expenseTracker) {
            return;
        }

        showPage(entry.page || "dashboard", "none");
        restoreModalFromHistory(entry);

    });

}


function showPage(pageName, historyMode = "push") {

    const target =
        document.getElementById(
            pageName + "Page"
        );


    if (!target) {
        console.warn("Unknown page:", pageName);
        return;
    }


    window.__syncScanAvailability?.();
    if (historyMode !== "none") dismissActiveModalForNavigation();

    if (pageName === state.currentPage) {
        return;
    }

    if (historyMode === "push") {
        history.pushState(
            createHistoryState(pageName),
            "",
            window.location.href
        );
    }


    const pageOrder = ["dashboard", "transactions", "analyze", "settings"];
    const previousIndex = pageOrder.indexOf(state.currentPage), nextIndex = pageOrder.indexOf(pageName);
    state.currentPage = pageName;
    document.body.classList.toggle("dashboard-active", pageName === "dashboard");
    updateDashboardControlsVisibility();

    document
        .querySelectorAll(".page")
        .forEach(function (page) {

            page.classList.remove(
                "active"
            );

        });

    target.classList.add(
        "active"
    );
    target.style.setProperty("--page-enter-x", (nextIndex >= previousIndex ? "10px" : "-10px"));


    document
        .querySelectorAll(".nav-item, .mobile-nav-item")
        .forEach(function (item) {

            item.classList.toggle(
                "active",
                item.dataset.page ===
                pageName
            );

        });


    closeSidebarMenu();

    updateAll();

}


/* =========================================================
   QUICK ACTIONS
========================================================= */

function setupQuickActions() {

    const mobileAdd =
        document.getElementById(
            "mobileAddButton"
        );


    if (mobileAdd) {

        mobileAdd.addEventListener(
            "click",
            function () {

                openAddMenu();

            }
        );

    }

    const quickAdd =
        document.getElementById(
            "quickAddButton"
        );


    if (quickAdd) {

        quickAdd.addEventListener(
            "click",
            function () {

                openTransactionModal(
                    "expense"
                );

            }
        );

    }


    document
        .querySelectorAll(".quick-action")
        .forEach(function (button) {

            button.addEventListener(
                "click",
                function () {

                    const type =
                        button.dataset.type;

                    const page =
                        button.dataset.page;


                    if (type) {

                        openTransactionModal(
                            type
                        );

                    }


                    if (page) {

                        showPage(
                            page
                        );

                    }

                }
            );

        });


    const emptyAdd =
        document.getElementById(
            "emptyAddButton"
        );


    if (emptyAdd) {

        emptyAdd.addEventListener(
            "click",
            function () {

                openTransactionModal(
                    "expense"
                );

            }
        );

    }

}


/* =========================================================
   TRANSACTION MODAL
========================================================= */

function setupTransactionModal() {
    setupCategoryPicker();
    setupDatePicker();
    setupRecentModal();
    setupCategoryListModal();
    const amountField = document.getElementById("amountInput");
    amountField?.addEventListener("input", function () {
        const digits = amountField.value.replace(/\D/g, "").slice(0, 9);
        amountField.value = (Number(digits || 0) / 100).toFixed(2);
        amountField.setSelectionRange(amountField.value.length, amountField.value.length);
    });
    amountField?.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        if (!isPositiveAmount(Number(amountField.value))) return;
        amountField.blur();
        document.getElementById("categoryPickerButton")?.click();
    });
    ["focus", "click"].forEach(function (eventName) {
        amountField?.addEventListener(eventName, function () {
            requestAnimationFrame(function () {
                amountField.setSelectionRange(amountField.value.length, amountField.value.length);
            });
        });
    });
    document.getElementById("deleteEditingTransactionButton")?.addEventListener("click", function () {
        const id = state.editingTransactionId;
        if (!id) return;
        state.skipReturnModal = true;
        closeTransactionModal();
        deleteTransaction(id);
    });

    const modal =
        document.getElementById(
            "transactionModal"
        );

    const closeButton =
        document.getElementById(
            "closeTransactionModal"
        );

    const form =
        document.getElementById(
            "transactionForm"
        );

    if (closeButton) {

        closeButton.addEventListener(
            "click",
            closeTransactionModal
        );

    }


    if (modal) {

        setupTransactionModalViewport(modal);

        modal.addEventListener(
            "click",
            function (event) {

                if (
                    event.target === modal
                ) {

                    closeTransactionModal();

                }

            }
        );

    }

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && state.activeModal === "transaction" && !isOverlayVisible("categoryPickerModal") && !isOverlayVisible("datePickerModal")) closeTransactionModal();
    });


    document
        .querySelectorAll(".type-button")
        .forEach(function (button) {

            button.addEventListener(
                "click",
                function () {

                    setTransactionType(
                        button.dataset.type
                    );

                }
            );

        });


    if (form) {

        form.addEventListener(
            "submit",
            function (event) {

                event.preventDefault();

                saveTransaction();

            }
        );

    }

}

/* Global keyboard state: with interactive-widget=resizes-visual the
   layout viewport no longer shrinks, so the page behind never gets
   pushed up; surfaces that must fit above the keyboard read the
   visual viewport size from these variables instead. */
function setupKeyboardViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = function () {
        const keyboardOpen = viewport.height < window.innerHeight - 120;
        document.body.classList.toggle("keyboard-open", keyboardOpen);
        document.documentElement.style.setProperty("--visual-viewport-height", Math.round(viewport.height) + "px");
        document.documentElement.style.setProperty("--visual-viewport-top", Math.round(viewport.offsetTop) + "px");
    };
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    sync();
}

function setupTransactionModalViewport(modal) {
    const syncViewport = function () {
        if (modal.classList.contains("hidden")) return;
        const viewport = window.visualViewport;
        const viewportHeight = Math.round(viewport ? viewport.height : window.innerHeight);
        const viewportTop = Math.round(viewport ? viewport.offsetTop : 0);
        modal.style.setProperty("--transaction-modal-viewport-height", viewportHeight + "px");
        modal.style.setProperty("--transaction-modal-viewport-top", viewportTop + "px");
        const keyboardOpen = Boolean(viewport && viewport.height < window.innerHeight - 120);
        modal.classList.toggle("keyboard-open", keyboardOpen);
        document.body.classList.toggle("keyboard-open", keyboardOpen);
    };
    modal.addEventListener("focusin", syncViewport);
    modal.addEventListener("transitionend", syncViewport);
    state.transactionViewportSync = syncViewport;
}

function startTransactionModalViewport() {
    if (!state.transactionViewportSync || state.transactionViewportListening) return;
    window.visualViewport?.addEventListener("resize", state.transactionViewportSync);
    window.visualViewport?.addEventListener("scroll", state.transactionViewportSync);
    state.transactionViewportListening = true;
    state.transactionViewportSync();
}

function stopTransactionModalViewport() {
    if (state.transactionViewportSync && state.transactionViewportListening) {
        window.visualViewport?.removeEventListener("resize", state.transactionViewportSync);
        window.visualViewport?.removeEventListener("scroll", state.transactionViewportSync);
    }
    state.transactionViewportListening = false;
    const modal = document.getElementById("transactionModal");
    if (!modal) return;
    modal.classList.remove("keyboard-open");
    document.body.classList.remove("keyboard-open");
    modal.style.removeProperty("--transaction-modal-viewport-height");
    modal.style.removeProperty("--transaction-modal-viewport-top");
}


function openTransactionModal(type, transaction = null) {

    const modal = document.getElementById("transactionModal");
    if (state.activeModal === "transaction" && modal && !modal.classList.contains("hidden") && state.currentType === type && state.editingTransactionId === (transaction?.id || null)) return;

    prepareModalSwitch({ nested: ["view", "add-menu", "scan"].includes(state.activeModal) });
    history.pushState(
        createHistoryState(
            state.currentPage,
            "transaction",
            transaction ? transaction.id : null
        ),
        "",
        window.location.href
    );

    displayTransactionModal(type, transaction);

}


function displayTransactionModal(type, transaction = null) {

    const modal =
        document.getElementById(
            "transactionModal"
        );


    if (!modal) {
        return;
    }


    state.editingTransactionId = transaction ? transaction.id : null;
    txFormCurrency = state.currency || "MYR";
    repeatMonthlyOn = false;
    syncTxFormSmallButtons();

    setTransactionType(type || "expense");


    const amount =
        document.getElementById(
            "amountInput"
        );

    const note =
        document.getElementById(
            "noteInput"
        );

    const date =
        document.getElementById(
            "dateInput"
        );

    const category =
        document.getElementById(
            "categoryInput"
        );


    if (amount) {
        amount.value = transaction ? Number(transaction.amount || 0).toFixed(2) : "0.00";
    }


    if (note) {
        note.value = transaction ? (transaction.note || "") : "";
    }

    if (category) {
        category.value = transaction ? transaction.category : "";
    }
    state.selectedSubcategory = transaction ? (transaction.subcategory || "") : "";
    syncCategoryPickerButton();


    if (date && transaction) {

        date.value = transaction.date || "";

    } else if (date && state.currentPage === "analyze" && typeof analyzeSelectedDate !== "undefined" && analyzeSelectedDate) {

        date.value = analyzeSelectedDate;

    } else if (date) {

        const today =
            new Date();

        const yyyy =
            today.getFullYear();

        const mm =
            String(
                today.getMonth() + 1
            ).padStart(
                2,
                "0"
            );

        const dd =
            String(
                today.getDate()
            ).padStart(
                2,
                "0"
            );


        date.value =
            yyyy +
            "-" +
            mm +
            "-" +
            dd;

    }


    syncDatePickerButton();
    const title = modal.querySelector("h2");
    const submitButton = document.getElementById("transactionSubmitButton");

    if (title) title.textContent = getTransactionModalTitle();

    if (submitButton) {
        submitButton.innerHTML = transaction
            ? '<i class="fa-solid fa-check"></i> ' + t("Save Changes")
            : '<i class="fa-solid fa-check"></i> ' + t(state.currentType === "income" ? "Add Income" : "Add Expense");
    }
    document.getElementById("deleteEditingTransactionButton")?.classList.toggle("hidden", !transaction);
    const noteInput = document.getElementById("noteInput");
    if (noteInput) noteInput.placeholder = t("Add a note...");

    document.getElementById("transactionViewModal")?.classList.add("hidden");
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    document.documentElement.classList.add("transaction-modal-open");
    state.activeModal = "transaction";
    startTransactionModalViewport();

}


function closeTransactionModal() {

    if (state.activeModal === "transaction" && history.state?.expenseTracker && history.state.modal === "transaction") {
        history.back();
        return;
    }

    hideTransactionModal();

}


function hideTransactionModal(options = {}) {

    const modal =
        document.getElementById(
            "transactionModal"
        );


    document.activeElement?.blur();
    stopTransactionModalViewport();

    if (options.discard !== false) {
        const form = document.getElementById("transactionForm");
        if (form) form.reset();
        setTransactionType("expense");
    }

    if (modal) {

        modal.classList.add(
            "hidden"
        );

    }

    state.activeModal = null;
    state.editingTransactionId = null;
    document.body.classList.remove("modal-open");
    document.documentElement.classList.remove("transaction-modal-open");
    setTransactionSubmitting(false);

}


function restoreModalFromHistory(entry) {
    const currentType = state.currentType;
    clearModalDisplay();
    if (entry.modalSession && retiredModalSessions.has(entry.modalSession)) {
        history.replaceState(createHistoryState(entry.page || "dashboard"), "", window.location.href);
        return;
    }
    document.getElementById("dashboardMonthModal")?.classList.add("hidden");
    if (state.activeModal === "dashboard-month") state.activeModal = null;
    if (entry.modal === "dashboard-month") {
        document.getElementById("dashboardMonthModal").classList.remove("hidden");
        document.body.classList.add("modal-open");
        state.activeModal = "dashboard-month";
        return;
    }

    if (entry.modal === "add-menu" || entry.modal === "scan") {
        if (state.skipReturnModal) {
            state.skipReturnModal = false;
            history.replaceState(createHistoryState(entry.page || "dashboard"), "", window.location.href);
            return;
        }
        if (entry.modal === "add-menu") {
            window.__syncScanAvailability?.();
            document.getElementById("addMenuModal")?.classList.remove("hidden");
            state.activeModal = "add-menu";
        } else {
            window.__showScanChoose?.();
            state.activeModal = "scan";
        }
        document.body.classList.add("modal-open");
        return;
    }

    if (entry.modal === "transaction") {
        const transaction = entry.transactionId
            ? state.transactions.find(function (item) { return item.id === entry.transactionId; })
            : null;

        displayTransactionModal(transaction ? transaction.type : currentType, transaction);
        return;
    }

    if (entry.modal === "view") {
        const transaction = state.transactions.find(function (item) {
            return item.id === entry.transactionId;
        });

        if (transaction) {
            displayTransactionView(transaction);
            return;
        }
    }


    hideTransactionModal();
    hideTransactionView();
    hideBudgetModal();
    hideAppearanceModal();

}

function closeAppearanceModal(options = {}) {
    const modal = document.getElementById("colourModal");
    if (!modal || modal.classList.contains("hidden")) return;

    modal.__appearanceRestoreOnClose = options.restore !== false;
    if (history.state?.expenseTracker && history.state.modal === "appearance") {
        history.back();
        return;
    }
    hideAppearanceModal({ restore: modal.__appearanceRestoreOnClose });
}

function hideAppearanceModal(options = {}) {
    const modal = document.getElementById("colourModal");
    if (!modal) return;

    const restore = options.restore !== undefined
        ? options.restore
        : modal.__appearanceRestoreOnClose !== false;
    const original = modal.__appearanceOriginal;
    if (restore && original) {
        document.documentElement.style.setProperty("--primary", original.primary);
        document.documentElement.style.setProperty("--secondary", original.secondary);
        modal.__appearanceRefresh?.();
    }

    modal.classList.add("hidden");
    if (state.activeModal === "appearance") state.activeModal = null;
    modal.__appearanceOriginal = null;
    modal.__appearanceRestoreOnClose = true;
    document.body.classList.remove("modal-open");
    document.activeElement?.blur();
}

function closeBudgetModal() {
    if (state.activeModal === "budget" && history.state?.expenseTracker && history.state.modal === "budget") {
        history.back();
        return;
    }
    hideBudgetModal();
}

function hideBudgetModal(options = {}) {
    const modal = document.getElementById("budgetModal");
    document.activeElement?.blur();
    if (options.discard !== false) document.getElementById("budgetForm")?.reset();
    modal?.classList.add("hidden");
    if (state.activeModal === "budget") state.activeModal = null;
    document.body.classList.remove("modal-open");
}


function setupTransactionView() {

    const modal = document.getElementById("transactionViewModal");
    const closeButton = document.getElementById("closeTransactionView");
    const editButton = document.getElementById("editTransactionButton");
    const deleteButton = document.getElementById("deleteTransactionButton");

    closeButton?.addEventListener("click", closeTransactionView);

    modal?.addEventListener("click", function (event) {
        if (event.target === modal) {
            closeTransactionView();
        }
    });

    editButton?.addEventListener("click", function () {
        const transaction = state.transactions.find(function (item) {
            return item.id === editButton.dataset.transactionId;
        });

        if (transaction) {
            openTransactionModal(transaction.type, transaction);
        }
    });

    deleteButton?.addEventListener("click", function () {
        if (deleteButton.dataset.transactionId) {
            deleteTransaction(deleteButton.dataset.transactionId);
        }
    });

    document.getElementById("duplicateTransactionButton")?.addEventListener("click", function () {
        const transaction = state.transactions.find(function (item) {
            return item.id === editButton.dataset.transactionId;
        });
        if (transaction) {
            openTransactionModal(transaction.type, { ...transaction, id: null, date: getDateKey(new Date()) });
        }
    });

}


function openTransactionView(transaction) {
    prepareModalSwitch();

    history.pushState(
        createHistoryState(state.currentPage, "view", transaction.id),
        "",
        window.location.href
    );

    displayTransactionView(transaction);

}


function displayTransactionView(transaction) {

    const modal = document.getElementById("transactionViewModal");
    if (!modal) {
        return;
    }

    const sign = transaction.type === "income" ? "+" : "-";
    const amountClass = transaction.type === "income" ? "income" : "expense";

    document.getElementById("viewTransactionType").textContent =
        transaction.type === "income" ? "Income" : "Expense";
    document.getElementById("viewTransactionAmount").textContent =
        sign + formatCurrency(transaction.amount);
    document.getElementById("viewTransactionAmount").className =
        "view-transaction-amount " + amountClass;
    document.getElementById("viewTransactionCategory").textContent = transaction.category ? getCategoryDisplayName(transaction.category) + (transaction.subcategory ? " · " + getCategoryDisplayName(transaction.subcategory) : "") : "—";
    document.getElementById("viewTransactionDate").textContent = transaction.date || "—";
    document.getElementById("viewTransactionNote").textContent = transaction.note || "—";
    document.getElementById("editTransactionButton").dataset.transactionId = transaction.id;
    document.getElementById("deleteTransactionButton").dataset.transactionId = transaction.id;

    document.getElementById("transactionModal")?.classList.add("hidden");
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    state.activeModal = "view";
    state.editingTransactionId = null;

}


function closeTransactionView() {

    if (state.activeModal === "view" && history.state?.expenseTracker && history.state.modal === "view") {
        history.back();
        return;
    }

    hideTransactionView();

}


function hideTransactionView() {

    document.getElementById("transactionViewModal")?.classList.add("hidden");
    document.body.classList.remove("modal-open");

    if (state.activeModal === "view") {
        state.activeModal = null;
    }

}


function setTransactionType(type) {

    state.currentType =
        type || "expense";


    document
        .querySelectorAll(".type-button")
        .forEach(function (button) {

            button.classList.toggle(
                "active",
                button.dataset.type ===
                state.currentType
            );

        });


    updateCategoryOptions();

    const submitButton = document.getElementById("transactionSubmitButton");
    if (submitButton && !state.editingTransactionId && !state.transactionSubmitting) {
        submitButton.innerHTML = '<i class="fa-solid fa-check"></i> ' + t(state.currentType === "income" ? "Add Income" : "Add Expense");
    }
    const title = document.querySelector("#transactionModal h2");
    if (title && !document.getElementById("transactionModal")?.classList.contains("hidden")) title.textContent = getTransactionModalTitle();

}

function getTransactionModalTitle() {
    const income = state.currentType === "income";
    if (getLanguage() === "zh") return state.editingTransactionId ? (income ? "編輯收入" : "編輯支出") : (income ? "新增收入" : "新增支出");
    return state.editingTransactionId ? (income ? "Edit Income" : "Edit Expense") : (income ? "Add Income" : "Add Expense");
}


const categoryMeta = {
    "Food": { icon: "fa-utensils", color: "#F59E0B" },
    "Transport": { icon: "fa-bus", color: "#3B82F6" },
    "Car Maintenance": { icon: "fa-screwdriver-wrench", color: "#64748B" },
    "Shopping": { icon: "fa-bag-shopping", color: "#EC4899" },
    "Household": { icon: "fa-house", color: "#10B981" },
    "Rent": { icon: "fa-key", color: "#14B8A6" },
    "Bills": { icon: "fa-file-invoice-dollar", color: "#8B5CF6" },
    "Entertainment": { icon: "fa-clapperboard", color: "#EF4444" },
    "Education": { icon: "fa-graduation-cap", color: "#06B6D4" },
    "Health": { icon: "fa-heart-pulse", color: "#F43F5E" },
    "Salary": { icon: "fa-money-bill-wave", color: "#16A34A" },
    "Allowance": { icon: "fa-wallet", color: "#0EA5E9" },
    "Bonus": { icon: "fa-gift", color: "#D946EF" },
    "Gift": { icon: "fa-gift", color: "#F97316" },
    "Business": { icon: "fa-briefcase", color: "#6366F1" },
    "Other": { icon: "fa-ellipsis", color: "#78716C" }
};

const foodSubcategories = [
    { value: "Delivery", icon: "fa-motorcycle", color: "#F97316" },
    { value: "Dine-in", icon: "fa-utensils", color: "#F59E0B" },
    { value: "Takeaway", icon: "fa-bag-shopping", color: "#0EA5E9" },
    { value: "Home Cooking", icon: "fa-kitchen-set", color: "#22C55E" }
];

function setupCategoryPicker() {
    const button = document.getElementById("categoryPickerButton");
    const modal = document.getElementById("categoryPickerModal");
    const closeButton = document.getElementById("closeCategoryPicker");
    if (!button || !modal) return;
    button.addEventListener("click", function () {
        rememberOverlayReturnState();
        renderCategoryPicker();
        modal.classList.remove("hidden");
    });
    if (closeButton) closeButton.addEventListener("click", closeCategoryPicker);
    const backButton = document.getElementById("categoryPickerBack");
    if (backButton) backButton.addEventListener("click", renderCategoryPicker);
    modal.addEventListener("click", function (event) {
        if (event.target === modal) closeCategoryPicker();
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) closeCategoryPicker();
    });
}

function closeCategoryPicker() {
    document.getElementById("categoryPickerModal")?.classList.add("hidden");
    document.getElementById("categoryPickerButton")?.focus();
}

function renderCategoryPicker() {
    const grid = document.getElementById("categoryPickerGrid");
    const select = document.getElementById("categoryInput");
    const title = document.getElementById("categoryPickerTitle");
    if (!grid || !select) return;
    if (title) title.textContent = t("Select category");
    document.getElementById("categoryPickerBack")?.classList.add("hidden");
    grid.classList.remove("subcategory-grid");
    grid.innerHTML = "";
    categories[state.currentType].forEach(function (category) {
        const meta = categoryMeta[category] || categoryMeta["Other"];
        const selected = select.value === category;
        const item = document.createElement("button");
        item.type = "button";
        item.className = "category-picker-item" + (selected ? " selected" : "");
        item.setAttribute("aria-pressed", String(selected));
        item.innerHTML = '<span class="category-picker-item-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span>'
            + '<span class="category-picker-item-label">' + escapeHTML(getCategoryDisplayName(category)) + '</span>'
            + (selected ? '<i class="fa-solid fa-circle-check category-picker-check"></i>' : "");
        item.addEventListener("click", function () {
            if (category === "Food") { renderFoodSubcategoryPicker(); return; }
            select.value = category;
            state.selectedSubcategory = "";
            select.dispatchEvent(new Event("change", { bubbles: true }));
            syncCategoryPickerButton();
            closeCategoryPicker();
        });
        grid.appendChild(item);
    });
}

function renderFoodSubcategoryPicker() {
    const grid = document.getElementById("categoryPickerGrid");
    const select = document.getElementById("categoryInput");
    const title = document.getElementById("categoryPickerTitle");
    if (!grid || !select) return;
    if (title) title.textContent = getCategoryDisplayName("Food");
    document.getElementById("categoryPickerBack")?.classList.remove("hidden");
    grid.classList.add("subcategory-grid");
    grid.innerHTML = "";
    foodSubcategories.forEach(function (sub) {
        const selected = select.value === "Food" && state.selectedSubcategory === sub.value;
        const item = document.createElement("button");
        item.type = "button";
        item.className = "category-picker-item" + (selected ? " selected" : "");
        item.setAttribute("aria-pressed", String(selected));
        item.innerHTML = '<span class="category-picker-item-icon" style="--category-color:' + sub.color + '"><i class="fa-solid ' + sub.icon + '"></i></span>'
            + '<span class="category-picker-item-label">' + escapeHTML(getCategoryDisplayName(sub.value)) + '</span>'
            + (selected ? '<i class="fa-solid fa-circle-check category-picker-check"></i>' : "");
        item.addEventListener("click", function () {
            select.value = "Food";
            state.selectedSubcategory = sub.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            syncCategoryPickerButton();
            closeCategoryPicker();
        });
        grid.appendChild(item);
    });
}

let datePickerViewYear = null;
let datePickerViewMonth = null;

function formatDateKey(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function parseDateKey(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
}

function syncDatePickerButton() {
    const label = document.getElementById("datePickerLabel");
    const button = document.getElementById("datePickerButton");
    const input = document.getElementById("dateInput");
    if (!label || !input) return;
    const date = parseDateKey(input.value);
    if (!date) {
        label.textContent = t("Select date");
        button?.classList.remove("has-value");
        return;
    }
    const todayKey = formatDateKey(new Date());
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const formatted = new Intl.DateTimeFormat(getLocale(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(date);
    label.textContent = input.value === todayKey ? t("Today") + " · " + formatted
        : input.value === formatDateKey(yesterday) ? t("Yesterday") + " · " + formatted
        : formatted;
    button?.classList.add("has-value");
}

function closeDatePicker() {
    document.getElementById("datePickerModal")?.classList.add("hidden");
    document.getElementById("datePickerButton")?.focus();
}

function selectDatePickerDate(date) {
    const input = document.getElementById("dateInput");
    if (!input) return;
    input.value = formatDateKey(date);
    input.dispatchEvent(new Event("change", { bubbles: true }));
    syncDatePickerButton();
    closeDatePicker();
}

function renderDatePicker() {
    const grid = document.getElementById("datePickerGrid");
    const weekdays = document.getElementById("datePickerWeekdays");
    const monthLabel = document.getElementById("datePickerMonthLabel");
    const title = document.getElementById("datePickerTitle");
    if (!grid || datePickerViewYear === null) return;
    if (title) title.textContent = t("Select date");
    const todayBtn = document.getElementById("datePickerToday");
    const yesterdayBtn = document.getElementById("datePickerYesterday");
    if (todayBtn) todayBtn.textContent = t("Today");
    if (yesterdayBtn) yesterdayBtn.textContent = t("Yesterday");
    const first = new Date(datePickerViewYear, datePickerViewMonth, 1);
    if (monthLabel) monthLabel.textContent = new Intl.DateTimeFormat(getLocale(), { month: "long", year: "numeric" }).format(first);
    if (weekdays) {
        weekdays.innerHTML = "";
        const sunday = new Date(2026, 11, 27);
        for (let i = 0; i < 7; i++) {
            const day = new Date(sunday); day.setDate(sunday.getDate() + i);
            const cell = document.createElement("span");
            cell.textContent = new Intl.DateTimeFormat(getLocale(), { weekday: "narrow" }).format(day);
            weekdays.appendChild(cell);
        }
    }
    const selectedKey = document.getElementById("dateInput")?.value || "";
    const todayKey = formatDateKey(new Date());
    const startOffset = first.getDay();
    const daysInMonth = new Date(datePickerViewYear, datePickerViewMonth + 1, 0).getDate();
    grid.innerHTML = "";
    for (let i = 0; i < startOffset; i++) {
        const blank = document.createElement("span");
        blank.className = "date-picker-blank";
        grid.appendChild(blank);
    }
    for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(datePickerViewYear, datePickerViewMonth, day);
        const key = formatDateKey(date);
        const item = document.createElement("button");
        item.type = "button";
        item.className = "date-picker-day" + (key === selectedKey ? " selected" : "") + (key === todayKey ? " today" : "");
        item.textContent = String(day);
        item.setAttribute("aria-pressed", String(key === selectedKey));
        item.setAttribute("aria-label", new Intl.DateTimeFormat(getLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date));
        item.addEventListener("click", function () { selectDatePickerDate(date); });
        grid.appendChild(item);
    }
}

/* Left/right swipe on a picker card: grid follows the finger a little,
   releasing past the threshold steps one unit (month or year), and the
   click that follows a swipe is swallowed. Edge swipes stay system Back. */
function attachHorizontalSwipe(card, grid, onDelta) {
    if (!card) return;
    let start = null, suppressClickUntil = 0;
    card.addEventListener("touchstart", function (event) {
        const touch = event.changedTouches[0];
        if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) { start = null; return; }
        start = { x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    card.addEventListener("touchmove", function (event) {
        if (!start) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            event.preventDefault();
            if (grid) { grid.style.transition = "none"; grid.style.transform = "translateX(" + dx * 0.35 + "px)"; }
        }
    }, { passive: false });
    card.addEventListener("touchend", function (event) {
        if (!start) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        start = null;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            suppressClickUntil = Date.now() + 350;
            onDelta(dx < 0 ? 1 : -1);
        } else if (grid) {
            grid.style.transition = "transform .18s ease";
            grid.style.transform = "";
        }
    }, { passive: true });
    card.addEventListener("click", function (event) {
        if (Date.now() < suppressClickUntil) { event.stopPropagation(); event.preventDefault(); }
    }, true);
}

function slideGridIn(grid, delta) {
    if (!grid) return;
    grid.style.transition = "none";
    grid.style.transform = "translateX(" + (delta > 0 ? 36 : -36) + "px)";
    grid.style.opacity = "0";
    requestAnimationFrame(function () {
        grid.style.transition = "transform .2s ease, opacity .2s ease";
        grid.style.transform = "";
        grid.style.opacity = "";
    });
}

function setupDatePicker() {
    const button = document.getElementById("datePickerButton");
    const modal = document.getElementById("datePickerModal");
    if (!button || !modal) return;
    button.addEventListener("click", function () {
        rememberOverlayReturnState();
        const selected = parseDateKey(document.getElementById("dateInput")?.value) || new Date();
        datePickerViewYear = selected.getFullYear();
        datePickerViewMonth = selected.getMonth();
        renderDatePicker();
        modal.classList.remove("hidden");
        modal.querySelector(".date-picker-day.selected, .date-picker-day.today")?.focus();
    });
    document.getElementById("closeDatePicker")?.addEventListener("click", closeDatePicker);
    modal.addEventListener("click", function (event) { if (event.target === modal) closeDatePicker(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) closeDatePicker();
    });
    const shiftMonth = function (delta) {
        datePickerViewMonth += delta;
        if (datePickerViewMonth < 0) { datePickerViewMonth = 11; datePickerViewYear -= 1; }
        if (datePickerViewMonth > 11) { datePickerViewMonth = 0; datePickerViewYear += 1; }
        renderDatePicker();
        slideGridIn(document.getElementById("datePickerGrid"), delta);
    };
    document.getElementById("datePickerPrev")?.addEventListener("click", function () { shiftMonth(-1); });
    document.getElementById("datePickerNext")?.addEventListener("click", function () { shiftMonth(1); });
    // Swipe left/right changes month, like the Analysis calendar (Bryan).
    attachHorizontalSwipe(modal.querySelector(".modal-card") || modal, document.getElementById("datePickerGrid"), shiftMonth);
    document.getElementById("datePickerToday")?.addEventListener("click", function () { selectDatePickerDate(new Date()); });
    document.getElementById("datePickerYesterday")?.addEventListener("click", function () {
        const date = new Date(); date.setDate(date.getDate() - 1); selectDatePickerDate(date);
    });
    syncDatePickerButton();
}

function syncCategoryPickerButton() {
    const button = document.getElementById("categoryPickerButton");
    const select = document.getElementById("categoryInput");
    if (!button || !select) return;
    const value = select.value;
    const meta = categoryMeta[value];
    const icon = button.querySelector(".category-picker-icon");
    const label = button.querySelector(".category-picker-label");
    if (value !== "Food") state.selectedSubcategory = "";
    if (label) label.textContent = value ? getCategoryDisplayName(value) + (state.selectedSubcategory ? " · " + getCategoryDisplayName(state.selectedSubcategory) : "") : t("Select category");
    button.classList.toggle("has-value", Boolean(value));
    if (icon) {
        const subMeta = foodSubcategories.find(function (sub) { return sub.value === state.selectedSubcategory; });
        icon.innerHTML = '<i class="fa-solid ' + (subMeta ? subMeta.icon : (meta ? meta.icon : "fa-shapes")) + '"></i>';
        icon.style.setProperty("--category-color", subMeta ? subMeta.color : (meta ? meta.color : "var(--primary)"));
    }
}

function updateCategoryOptions() {

    const select =
        document.getElementById(
            "categoryInput"
        );


    if (!select) {
        return;
    }


    const selectedCategory = select.value;
    select.innerHTML = "";


    const firstOption =
        document.createElement(
            "option"
        );


    firstOption.value = "";

    firstOption.textContent = t("Select category");


    select.appendChild(
        firstOption
    );


    categories[
        state.currentType
    ].forEach(function (category) {

        const option =
            document.createElement(
                "option"
            );


        option.value =
            category;

        option.textContent = getCategoryDisplayName(category);


        select.appendChild(
            option
        );

    });

    if (categories[state.currentType].includes(selectedCategory)) {
        select.value = selectedCategory;
    }
    syncCategoryPickerButton();

}

function setTransactionSubmitting(isSubmitting) {
    state.transactionSubmitting = isSubmitting;
    const submitButton = document.getElementById("transactionSubmitButton");
    const form = document.getElementById("transactionForm");
    if (!submitButton || !form) return;

    submitButton.disabled = isSubmitting;
    form.querySelectorAll("input, select, textarea, .type-button, #categoryPickerButton, #datePickerButton").forEach(function (field) {
        field.disabled = isSubmitting;
    });
    form.setAttribute("aria-busy", String(isSubmitting));
    if (isSubmitting) {
        submitButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + t("Saving…");
    } else if (state.editingTransactionId) {
        submitButton.innerHTML = '<i class="fa-solid fa-check"></i> ' + t("Save Changes");
    } else {
        submitButton.innerHTML = '<i class="fa-solid fa-check"></i> ' + t(state.currentType === "income" ? "Add Income" : "Add Expense");
    }
}

function resetTransactionForm() {
    // Only called on a completed save: closing now goes to the page,
    // not back to the add menu the form was opened from.
    state.skipReturnModal = true;
    const form = document.getElementById("transactionForm");
    if (form) form.reset();
    setTransactionType("expense");
}


/* =========================================================
   CALCULATIONS
========================================================= */


/* =========================================================
   DASHBOARD
========================================================= */


function formatCurrency(amount) {

    const symbols = {

        MYR: "RM",
        USD: "$",
        SGD: "S$",
        CNY: "¥",
        EUR: "€",
        GBP: "£",
        JPY: "¥",
        AUD: "A$"

    };


    const currency =
        state.currency || "MYR";


    const symbol =
        symbols[currency] ||
        currency;


    return (
        symbol +
        " " +
        Number(amount).toLocaleString(
            "en-MY",
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }
        )
    );

}


/* =========================================================
   RECENT TRANSACTIONS
========================================================= */


/* =========================================================
   TRANSACTIONS PAGE
========================================================= */


/* =========================================================
   FILTERS
========================================================= */

function setupFilters() {
    document.getElementById("searchInput")?.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); event.target.blur(); }
    });

    [
        "searchInput"
    ].forEach(function (id) {

        const element =
            document.getElementById(id);


        if (!element) {
            return;
        }


        element.addEventListener(
            "input",
            renderAllTransactions
        );


        element.addEventListener(
            "change",
            renderAllTransactions
        );

    });


    setupTransactionFilterUI();

}


let filterMonthViewYear = null;
const txFilters = { type: "all", category: "all" };
let txLastResult = { count: null, net: 0 };

function syncTransactionFilterUI(resultCount, netTotal) {
    if (typeof resultCount === "number") txLastResult = { count: resultCount, net: Number(netTotal || 0) };
    const type = txFilters.type;
    const category = txFilters.category;
    const search = document.getElementById("searchInput");
    document.querySelectorAll("[data-tx-type]").forEach(function (button) {
        button.classList.toggle("active", button.dataset.txType === type);
        button.textContent = t(button.dataset.txType === "all" ? "All" : button.dataset.txType === "income" ? "Income" : "Expense");
    });
    const categoryLabel = document.querySelector("#categoryFilterButton span");
    if (categoryLabel) categoryLabel.textContent = category === "all" ? t("All categories") : getCategoryDisplayName(category);
    document.getElementById("categoryFilterButton")?.classList.toggle("has-filter", category !== "all");
    const monthLabelEl = document.querySelector("#monthFilterButton span");
    if (monthLabelEl) { const parts = String(state.transactionMonth).split("-"); monthLabelEl.textContent = new Intl.DateTimeFormat(getLocale(), { month: "short", year: "numeric" }).format(new Date(Number(parts[0]), Number(parts[1]) - 1, 1)); }
    document.getElementById("clearSearchButton")?.classList.toggle("hidden", !search?.value);
    const filtersActive = type !== "all" || category !== "all" || state.transactionMonth !== getMonthKey(new Date());
    document.getElementById("txFilterDot")?.classList.toggle("hidden", !filtersActive);
    document.getElementById("txFilterButton")?.classList.toggle("has-filter", filtersActive);
    const count = document.getElementById("txResultCount");
    if (count && txLastResult.count !== null) {
        const parts = String(state.transactionMonth).split("-");
        const monthText = new Intl.DateTimeFormat(getLocale(), { month: "short", year: "numeric" }).format(new Date(Number(parts[0]), Number(parts[1]) - 1, 1));
        const countText = getLanguage() === "zh" ? txLastResult.count + " 筆" : txLastResult.count + (txLastResult.count === 1 ? " result" : " results");
        const netText = (txLastResult.net >= 0 ? "+" : "−") + formatCurrency(Math.abs(txLastResult.net));
        count.textContent = monthText + " · " + countText + " · " + netText;
    }
    const chips = document.getElementById("txActiveFilters");
    if (chips) {
        chips.innerHTML = "";
        const addChip = function (label, clear) {
            const chip = document.createElement("button");
            chip.type = "button"; chip.className = "tx-filter-chip";
            chip.innerHTML = escapeHTML(label) + ' <i class="fa-solid fa-xmark"></i>';
            chip.addEventListener("click", clear);
            chips.appendChild(chip);
        };
        if (search?.value) addChip(search.value, function () { search.value = ""; renderAllTransactions(); });
        if (type !== "all") addChip(t(type === "income" ? "Income" : "Expense"), function () { setTransactionTypeFilter("all"); });
        if (category !== "all") addChip(getCategoryDisplayName(category), function () { setTransactionCategoryFilter("all"); });
        if (state.transactionMonth !== getMonthKey(new Date())) {
            const parts = String(state.transactionMonth).split("-");
            addChip(new Intl.DateTimeFormat(getLocale(), { month: "short", year: "numeric" }).format(new Date(Number(parts[0]), Number(parts[1]) - 1, 1)), function () {
                state.transactionMonth = getMonthKey(new Date());
                renderAllTransactions();
            });
        }
    }
}

function setTransactionTypeFilter(value) {
    txFilters.type = value;
    renderAllTransactions();
}
function setTransactionCategoryFilter(value) {
    txFilters.category = value;
    renderAllTransactions();
}

function renderFilterCategoryPicker() {
    const grid = document.getElementById("filterCategoryGrid");
    if (!grid) return;
    document.getElementById("filterCategoryTitle").textContent = t("All categories");
    const current = txFilters.category;
    const unique = [...new Set([...categories.expense, ...categories.income])];
    grid.innerHTML = "";
    const addItem = function (value, label, icon, color) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "category-picker-item" + (current === value ? " selected" : "");
        item.innerHTML = '<span class="category-picker-item-icon" style="--category-color:' + color + '"><i class="fa-solid ' + icon + '"></i></span><span class="category-picker-item-label">' + escapeHTML(label) + "</span>"
            + (current === value ? '<i class="fa-solid fa-circle-check category-picker-check"></i>' : "");
        item.addEventListener("click", function () {
            document.getElementById("filterCategoryModal")?.classList.add("hidden");
            setTransactionCategoryFilter(value);
            document.getElementById("categoryFilterButton")?.focus();
        });
        grid.appendChild(item);
    };
    addItem("all", t("All categories"), "fa-shapes", "#7C5CFC");
    unique.forEach(function (category) {
        const meta = categoryMeta[category] || categoryMeta["Other"];
        addItem(category, getCategoryDisplayName(category), meta.icon, meta.color);
    });
}

function renderFilterMonthPicker() {
    const grid = document.getElementById("filterMonthGrid");
    if (!grid || filterMonthViewYear === null) return;
    document.getElementById("filterMonthTitle").textContent = t("Select month");
    document.getElementById("filterMonthYearLabel").textContent = String(filterMonthViewYear);
    document.getElementById("filterMonthThisMonth").textContent = t("This month");
    grid.innerHTML = "";
    for (let month = 1; month <= 12; month++) {
        const key = filterMonthViewYear + "-" + String(month).padStart(2, "0");
        const item = document.createElement("button");
        item.type = "button";
        item.className = "filter-month-item" + (key === state.transactionMonth ? " selected" : "");
        item.textContent = new Intl.DateTimeFormat(getLocale(), { month: "short" }).format(new Date(filterMonthViewYear, month - 1, 1));
        item.addEventListener("click", function () {
            state.transactionMonth = key;
            document.getElementById("filterMonthModal")?.classList.add("hidden");
            renderAllTransactions();
            document.getElementById("monthFilterButton")?.focus();
        });
        grid.appendChild(item);
    }
}

function setupTransactionFilterUI() {
    document.querySelectorAll("[data-tx-type]").forEach(function (button) {
        button.addEventListener("click", function () { setTransactionTypeFilter(button.dataset.txType); });
    });
    document.getElementById("clearSearchButton")?.addEventListener("click", function () {
        const search = document.getElementById("searchInput");
        if (search) { search.value = ""; renderAllTransactions(); search.focus(); }
    });
    const filterModal = document.getElementById("txFilterModal");
    const closeFilterModal = function () { filterModal?.classList.add("hidden"); document.getElementById("txFilterButton")?.focus(); };
    document.getElementById("txFilterButton")?.addEventListener("click", function () {
        rememberOverlayReturnState(); syncTransactionFilterUI(); filterModal?.classList.remove("hidden");
    });
    document.getElementById("closeTxFilter")?.addEventListener("click", closeFilterModal);
    document.getElementById("txFilterDone")?.addEventListener("click", closeFilterModal);
    filterModal?.addEventListener("click", function (event) { if (event.target === filterModal) closeFilterModal(); });
    document.getElementById("txFilterClear")?.addEventListener("click", function () {
        state.transactionMonth = getMonthKey(new Date());
        setTransactionTypeFilter("all");
        setTransactionCategoryFilter("all");
        renderAllTransactions();
    });
    const categoryModal = document.getElementById("filterCategoryModal");
    document.getElementById("categoryFilterButton")?.addEventListener("click", function () {
        rememberOverlayReturnState(); renderFilterCategoryPicker(); categoryModal?.classList.remove("hidden");
    });
    document.getElementById("closeFilterCategory")?.addEventListener("click", function () { categoryModal?.classList.add("hidden"); });
    categoryModal?.addEventListener("click", function (event) { if (event.target === categoryModal) categoryModal.classList.add("hidden"); });
    const monthModal = document.getElementById("filterMonthModal");
    document.getElementById("monthFilterButton")?.addEventListener("click", function () {
        rememberOverlayReturnState();
        filterMonthViewYear = Number(String(state.transactionMonth).slice(0, 4)) || new Date().getFullYear();
        renderFilterMonthPicker(); monthModal?.classList.remove("hidden");
    });
    document.getElementById("closeFilterMonth")?.addEventListener("click", function () { monthModal?.classList.add("hidden"); });
    monthModal?.addEventListener("click", function (event) { if (event.target === monthModal) monthModal.classList.add("hidden"); });
    const shiftFilterYear = function (delta) { filterMonthViewYear += delta; renderFilterMonthPicker(); slideGridIn(document.getElementById("filterMonthGrid"), delta); };
    document.getElementById("filterMonthPrevYear")?.addEventListener("click", function () { shiftFilterYear(-1); });
    document.getElementById("filterMonthNextYear")?.addEventListener("click", function () { shiftFilterYear(1); });
    attachHorizontalSwipe(monthModal?.querySelector(".modal-card") || monthModal, document.getElementById("filterMonthGrid"), shiftFilterYear);
    document.getElementById("filterMonthThisMonth")?.addEventListener("click", function () {
        state.transactionMonth = getMonthKey(new Date());
        monthModal?.classList.add("hidden");
        renderAllTransactions();
    });
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (categoryModal && !categoryModal.classList.contains("hidden")) { categoryModal.classList.add("hidden"); return; }
        if (monthModal && !monthModal.classList.contains("hidden")) { monthModal.classList.add("hidden"); return; }
        if (filterModal && !filterModal.classList.contains("hidden")) closeFilterModal();
    });
    syncTransactionFilterUI();
}

function refreshTransactionFilterLanguage() {
    const searchInput = document.getElementById("searchInput");
    if (searchInput) searchInput.placeholder = t("Search transactions");
    syncTransactionFilterUI();
}


/* =========================================================
   ANALYTICS
========================================================= */


/* =========================================================
   SETTINGS
========================================================= */

const settingsCurrencyOptions = [
    ["MYR", "MYR (RM)"], ["USD", "USD ($)"], ["SGD", "SGD (S$)"], ["CNY", "CNY (¥)"],
    ["EUR", "EUR (€)"], ["GBP", "GBP (£)"], ["JPY", "JPY (¥)"], ["AUD", "AUD (A$)"]
];
const settingsLanguageOptions = [["en", "English"], ["zh", "中文"]];

function syncSettingsPickerButtons() {
    const currencyLabel = document.querySelector("#currencyPickerButton .settings-row-value span");
    if (currencyLabel) {
        const found = settingsCurrencyOptions.find(function (option) { return option[0] === state.currency; });
        currencyLabel.textContent = found ? found[1] : state.currency;
    }
    const languageLabel = document.querySelector("#languagePickerButton .settings-row-value span");
    if (languageLabel) languageLabel.textContent = getLanguage() === "zh" ? "中文" : "English";
}

function setCurrencyPreference(value) {
    state.currency = value;
    localStorage.setItem("expense_currency", state.currency);
    updateAll();
    syncSettingsPickerButtons();
    showToast(t("Currency updated"));
}

function setLanguagePreference(value) {
    localStorage.setItem("expense_language", value);
    applyLanguage(value);
    showToast(value === "zh" ? "语言已更新" : "Language updated");
}

function setupSettingsPickers() {
    const modal = document.getElementById("settingsPickerModal");
    if (!modal) return;
    const close = function () { modal.classList.add("hidden"); };
    const openPicker = function (options, current, title, onPick) {
        rememberOverlayReturnState();
        document.getElementById("settingsPickerTitle").textContent = t(title);
        const list = document.getElementById("settingsPickerList");
        list.innerHTML = "";
        options.forEach(function (option) {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "settings-picker-item" + (option[0] === current ? " selected" : "");
            item.innerHTML = "<span>" + escapeHTML(option[1]) + "</span>" + (option[0] === current ? '<i class="fa-solid fa-circle-check"></i>' : "");
            item.addEventListener("click", function () {
                onPick(option[0]);
                syncSettingsPickerButtons();
                close();
            });
            list.appendChild(item);
        });
        modal.classList.remove("hidden");
    };
    document.getElementById("currencyPickerButton")?.addEventListener("click", function () { openPicker(settingsCurrencyOptions, state.currency, "Currency", setCurrencyPreference); });
    document.getElementById("languagePickerButton")?.addEventListener("click", function () { openPicker(settingsLanguageOptions, getLanguage(), "Language", setLanguagePreference); });
    document.getElementById("closeSettingsPicker")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
    syncSettingsPickerButtons();
}

function setupSettingsSections() {
    const page = document.getElementById("settingsPage");
    if (!page || document.getElementById("settingsMenuCard")) return;
    const sections = Array.from(page.querySelectorAll(".settings-section")).slice(1);
    if (sections.length < 2) return;
    const holder = document.createElement("div");
    holder.className = "hidden";
    holder.id = "settingsSectionHolder";
    page.appendChild(holder);
    sections.forEach(function (section) { holder.appendChild(section); });
    const menu = document.createElement("div");
    menu.className = "settings-card settings-menu-card";
    menu.id = "settingsMenuCard";
    const entries = [
        { title: "Preferences", icon: "fa-sliders", color: "#3B82F6", section: sections[0] },
        { title: "Appearance", icon: "fa-palette", color: "#EC4899", section: sections[1] }
    ];
    if (sections[2]) entries.push({ title: "AI Scan", icon: "fa-camera", color: "#06B6D4", section: sections[2] });
    const modal = document.createElement("div");
    modal.id = "settingsSectionModal";
    modal.className = "modal category-picker-modal hidden";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = '<div class="modal-card category-picker-card settings-section-modal-card"><div class="modal-header"><div class="category-picker-heading"><h2 id="settingsSectionTitle"></h2></div><button id="closeSettingsSection" class="icon-button" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><div id="settingsSectionBody"></div></div>';
    document.body.appendChild(modal);
    const body = modal.querySelector("#settingsSectionBody");
    const close = function () {
        Array.from(body.children).forEach(function (child) { holder.appendChild(child); });
        modal.classList.add("hidden");
    };
    modal.__closeSettingsSection = close;
    entries.forEach(function (entry) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "settings-menu-item";
        button.dataset.settingsEntry = entry.title;
        button.innerHTML = '<span class="recent-item-icon tx-row-icon" style="--category-color:' + entry.color + '"><i class="fa-solid ' + entry.icon + '"></i></span><strong>' + escapeHTML(t(entry.title)) + '</strong><i class="fa-solid fa-chevron-right settings-menu-chevron"></i>';
        button.addEventListener("click", function () {
            rememberOverlayReturnState();
            modal.querySelector("#settingsSectionTitle").textContent = t(entry.title);
            const heading = entry.section.querySelector("h3");
            if (heading) heading.classList.add("hidden");
            Array.from(body.children).forEach(function (child) { holder.appendChild(child); });
            body.appendChild(entry.section);
            modal.classList.remove("hidden");
        });
        menu.appendChild(button);
    });
    const firstSection = page.querySelector(".settings-section");
    firstSection.after(menu);
    modal.querySelector("#closeSettingsSection").addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden") && !isOverlayVisible("settingsPickerModal")) close();
    });
    modal.addEventListener("click", function (event) {
        if (event.target.closest("[data-page]") || event.target.closest("#openColourModal")) close();
    }, true);
}

function setupSettings() {

    setupBalanceToggle();
    setupNicknameSetting();
    setupSettingsPickers();
    setupSettingsSections();


    document
        .querySelectorAll(
            "[data-theme]"
        )
        .forEach(
            function (button) {

                button.addEventListener(
                    "click",
                    function () {

                        document
                            .querySelectorAll(
                                "[data-theme]"
                            )
                            .forEach(
                                function (item) {

                                    item.classList.remove(
                                        "active"
                                    );

                                }
                            );


                        button.classList.add(
                            "active"
                        );


                        const theme =
                            button.dataset.theme;


                        applyTheme(
                            theme
                        );
                        renderSpendingBreakdown();


                    }
                );

            }
        );


    const primary =
        document.getElementById(
            "primaryColor"
        );

    const secondary =
        document.getElementById(
            "secondaryColor"
        );


    if (primary) {

        primary.addEventListener(
            "input",
            function () {

                document.documentElement
                    .style.setProperty(
                        "--primary",
                        primary.value
                    );

            }
        );

    }


    if (secondary) {

        secondary.addEventListener(
            "input",
            function () {

                document.documentElement
                    .style.setProperty(
                        "--secondary",
                        secondary.value
                    );

            }
        );

    }


    const generate =
        document.getElementById(
            "generateThemeButton"
        );


    if (generate) {

        generate.addEventListener(
            "click",
            function () {

                const colors = [
                    ["#36383D", "#72757C"],
                    ["#242628", "#5F6264"],
                    ["#3F4244", "#858889"],
                    ["#4A4D50", "#AEB0B0"],
                    ["#2C2F32", "#D0D1D0"]
                ];


                const random =
                    colors[
                        Math.floor(
                            Math.random() *
                            colors.length
                        )
                    ];


                if (primary) {
                    primary.value =
                        random[0];
                }


                if (secondary) {
                    secondary.value =
                        random[1];
                }


                document.documentElement
                    .style.setProperty(
                        "--primary",
                        random[0]
                    );


                document.documentElement
                    .style.setProperty(
                        "--secondary",
                        random[1]
                    );


                showToast(
                    "Beautiful theme generated"
                );

            }
        );

    }


    const logout =
        document.getElementById(
            "logoutButton"
        );


    if (logout) {

        logout.addEventListener(
            "click",
            logoutUser
        );

    }

    document.getElementById("switchAccountButton")?.addEventListener("click", switchAccountUser);

}


/* Switch Google account without a trip through the login screen
   (Bryan's request). Web: popup with account picker replaces the
   signed-in user, cancelling keeps the current account. Native:
   sign out of the plugin first so its picker shows. Guest mode
   uses the same button to sign in. */
async function switchAccountUser() {
    const button = document.getElementById("switchAccountButton");
    if (button) button.disabled = true;
    try {
        let result = null;
        if (getNativePlugin("FirebaseAuthentication")) {
            await getNativePlugin("FirebaseAuthentication").signOut().catch(function () { });
            result = await signInWithNativeGoogle();
        } else {
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters({ prompt: "select_account" });
            result = await signInWithPopup(auth, provider);
        }
        if (!result?.user) return;
        state.currentUser = result.user;
        state.guestMode = false;
        updateUserProfile(result.user);
        completeStartup("app");
        window.__syncScanAvailability?.();
        showToast("Welcome, " + (result.user.displayName || "User") + "!");
    } catch (error) {
        if (error?.code !== "auth/popup-closed-by-user" && error?.code !== "auth/cancelled-popup-request") {
            console.error("SWITCH ACCOUNT ERROR:", error);
            showToast(t("Could not switch account. Try again."), true);
        }
    } finally {
        if (button) button.disabled = false;
    }
}

/* =========================================================
   BALANCE TOGGLE
========================================================= */

function setupBalanceToggle() {

    const button =
        document.getElementById(
            "toggleBalanceButton"
        );


    if (!button) {
        return;
    }


    button.addEventListener(
        "click",
        function () {

            state.balanceVisible =
                !state.balanceVisible;
            localStorage.setItem("expense_balance_visible", String(state.balanceVisible));
            updateBalanceVisibilityUI();
            updateDashboard();

        }
    );

}

function updateBalanceVisibilityUI() {
    const button = document.getElementById("toggleBalanceButton");
    const icon = document.getElementById("balanceEyeIcon");
    if (icon) icon.className = state.balanceVisible ? "fa-regular fa-eye" : "fa-regular fa-eye-slash";
    if (button) {
        button.setAttribute("aria-pressed", String(state.balanceVisible));
        button.setAttribute("aria-label", state.balanceVisible ? t("Hide balance") : t("Show balance"));
    }
}


/* =========================================================
   USER PROFILE
========================================================= */

function updateUserProfile(user) {

    const name = getUserDisplayName(user);


    const email =
        user
            ? (
                user.email ||
                ""
            )
            : "";


    const sidebarUserName =
        document.getElementById(
            "sidebarUserName"
        );

    const sidebarUserEmail =
        document.getElementById(
            "sidebarUserEmail"
        );

    const settingsUserName =
        document.getElementById(
            "settingsUserName"
        );

    const settingsUserEmail =
        document.getElementById(
            "settingsUserEmail"
        );


    if (sidebarUserName) {
        sidebarUserName.textContent =
            name;
    }


    if (sidebarUserEmail) {
        sidebarUserEmail.textContent =
            email;
    }


    if (settingsUserName) {
        settingsUserName.textContent =
            name;
    }


    if (settingsUserEmail) {
        settingsUserEmail.textContent =
            email;
    }

    const switchLabel = document.getElementById("switchAccountLabel");
    if (switchLabel) switchLabel.textContent = t(user ? "Switch account" : "Sign in with Google");

    updateGreeting();

}


function getUserDisplayName(user) {
    if (!user) return "Guest";
    return state.nickname || user.displayName || "User";
}


function normalizeNickname(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
}


function isValidNickname(value) {
    return value.length > 0 && Array.from(value).length <= 40 && !/[\u0000-\u001F\u007F]/.test(value);
}


function getNicknameCacheKey(uid) {
    return "expense_nickname_" + uid;
}


function getCachedNickname(uid) {
    const nickname = normalizeNickname(localStorage.getItem(getNicknameCacheKey(uid)));
    return isValidNickname(nickname) ? nickname : "";
}


function updateNicknameInput() {
    const input = document.getElementById("nicknameInput");
    if (input) input.value = state.nickname;
}


async function loadNickname(user, requestId) {
    if (!user) return;
    const cached = getCachedNickname(user.uid);
    try {
        const snapshot = await getDoc(doc(db, "users", user.uid, "profile", "settings"));
        if (state.currentUser?.uid !== user.uid || requestId !== state.nicknameRequestId) return;
        const nickname = snapshot.exists() ? normalizeNickname(snapshot.data().nickname) : "";
        state.nickname = isValidNickname(nickname) ? nickname : (isValidNickname(cached) ? cached : "");
        if (isValidNickname(nickname)) localStorage.setItem(getNicknameCacheKey(user.uid), nickname);
        updateUserProfile(user);
        updateNicknameInput();
    } catch (error) {
        console.error("Failed to load nickname:", error);
        if (state.currentUser?.uid !== user.uid || requestId !== state.nicknameRequestId) return;
        state.nickname = isValidNickname(cached) ? cached : "";
        updateUserProfile(user); updateNicknameInput();
    }
}


function setupNicknameSetting() {
    const form = document.getElementById("nicknameForm");
    const input = document.getElementById("nicknameInput");
    if (!form || !input) return;
    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (!state.currentUser || state.guestMode) return showToast("Sign in to save a nickname", true);
        if (state.nicknameSaving) return;
        const nickname = normalizeNickname(input.value);
        if (!isValidNickname(nickname)) return showToast("Use a nickname of 1–40 characters", true);
        const button = document.getElementById("saveNicknameButton");
        const user = state.currentUser;
        state.nicknameSaving = true;
        state.nicknameRequestId++;
        state.nickname = nickname;
        localStorage.setItem(getNicknameCacheKey(user.uid), nickname);
        input.value = nickname;
        updateUserProfile(user);
        if (button) button.disabled = true;
        try {
            await setDoc(doc(db, "users", user.uid, "profile", "settings"), { nickname: nickname, updatedAt: serverTimestamp() }, { merge: true });
            showToast("Nickname saved");
        } catch (error) {
            console.error("Failed to save nickname:", error);
            showToast("Nickname saved locally.");
        } finally {
            state.nicknameSaving = false;
            if (button) button.disabled = false;
        }
    });
}

function refreshNicknameLanguage() {
    const input = document.getElementById("nicknameInput"), button = document.getElementById("saveNicknameButton"), row = input?.closest(".setting-row");
    if (input) { input.placeholder = t("Your nickname"); input.setAttribute("aria-label", t("Nickname")); }
    if (button) button.textContent = t("Save");
    if (row) { const heading = row.querySelector("strong"), description = row.querySelector(".setting-row-main > div span"); if (heading) heading.textContent = t("Nickname"); if (description) description.textContent = t("Shown in your Dashboard greeting"); }
}


function updateDashboardControlsVisibility() {
    const todayDate = document.getElementById("dashboardTodayDate");
    const homeGreeting = document.getElementById("homeGreeting");
    if (todayDate) todayDate.classList.toggle("hidden", state.currentPage !== "dashboard");
    if (homeGreeting) homeGreeting.classList.toggle("hidden", state.currentPage !== "dashboard");
    document.getElementById("recentButton")?.classList.toggle("hidden", state.currentPage !== "dashboard");
}


/* =========================================================
   LOCAL SETTINGS
========================================================= */


/* =========================================================
   THEME
========================================================= */

function applyTheme(theme) {

    if (theme === "dark" || theme === "light") {
        localStorage.setItem("expense_theme", theme);
        localStorage.setItem("expense_appearance", theme);
    }

    const useDarkTheme =
        theme === "dark";


    document.body.classList.toggle(
        "dark",
        useDarkTheme
    );

    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute("content", useDarkTheme ? "#19191d" : "#ffffff");
    const appleStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatusBar) appleStatusBar.setAttribute("content", useDarkTheme ? "black-translucent" : "default");

    if (
        theme === "dark"
    ) {

        document.documentElement
            .setAttribute(
                "data-theme",
                "dark"
            );

    } else if (
        theme === "light"
    ) {

        document.documentElement
            .setAttribute(
                "data-theme",
                "light"
            );

    } else {

        document.documentElement
            .removeAttribute(
                "data-theme"
            );

    }

}


/* =========================================================
   UPDATE EVERYTHING
========================================================= */

function updateAll() {

    updateDashboard();


    renderAllTransactions();

    updateCategoryOptions();

    const viewModal = document.getElementById("transactionViewModal");
    const viewedId = document.getElementById("editTransactionButton")?.dataset.transactionId;

    if (viewModal && !viewModal.classList.contains("hidden") && viewedId) {
        const transaction = state.transactions.find(function (item) {
            return item.id === viewedId;
        });

        if (transaction) {
            displayTransactionView(transaction);
        }
    }

    updateGreeting();
    renderAnalyzePage();

}


/* =========================================================
   GREETING
========================================================= */

function updateGreeting() {

    const greetingElement =
        document.getElementById(
            "greeting"
        );


    if (!greetingElement) {
        return;
    }


    if (!state.authResolved) {
        greetingElement.textContent = "Welcome";
        return;
    }

    const hour =
        new Date().getHours();


    const greeting = hour >= 5 && hour < 12
        ? "Good morning"
        : hour >= 12 && hour < 18
            ? "Good afternoon"
            : hour >= 18 && hour < 22
                ? "Good evening"
                : "Good night";

    greetingElement.textContent =
        t(greeting) + ", " + getUserDisplayName(state.currentUser);

}

function scheduleGreetingBoundaryCheck() {
    if (state.greetingTimer) clearTimeout(state.greetingTimer);
    const now = new Date();
    const next = new Date(now);
    const boundaries = [5, 12, 18, 22, 24];
    const nextHour = boundaries.find(function (hour) { return hour > now.getHours(); }) || 24;
    next.setHours(nextHour, 0, 1, 0);
    if (nextHour === 24) next.setDate(next.getDate() + 1);
    state.greetingTimer = setTimeout(function () {
        updateGreeting();
        updateTodayDateLabel();
        scheduleGreetingBoundaryCheck();
    }, Math.max(1000, next.getTime() - Date.now()));
}


/* =========================================================
   TOAST
========================================================= */

function showToast(
    message,
    error = false
) {

    const toast =
        document.getElementById(
            "toast"
        );

    const messageElement =
        document.getElementById(
            "toastMessage"
        );


    if (
        !toast ||
        !messageElement
    ) {

        return;

    }


    if (state.toastTimer) {
        clearTimeout(state.toastTimer);
        state.toastTimer = null;
    }

    messageElement.textContent = t(message);


    toast.classList.toggle(
        "error",
        Boolean(error)
    );


    toast.classList.add(
        "show"
    );


    state.toastTimer = setTimeout(
        function () {

            toast.classList.remove(
                "show"
            );

            state.toastTimer = null;

        },
        2500
    );

}

function setSyncStatus(status) {
    const resolvedStatus = !navigator.onLine ? "offline" : status;
    const element = document.getElementById("syncStatus");
    if (!element) return;
    element.hidden = resolvedStatus !== "failed";
    const labels = { saving: "Saving…", synced: "Synced", offline: "Offline", failed: "Sync failed" };
    element.textContent = t(labels[resolvedStatus] || labels.synced);
    element.className = "sync-status " + resolvedStatus;
}

function refreshSyncStatus() {
    if (!navigator.onLine) {
        setSyncStatus("offline");
        return;
    }
    if (state.syncFailed) {
        setSyncStatus("failed");
        return;
    }
    setSyncStatus(state.hasPendingWrites ? "saving" : "synced");
}

function waitForFirestoreCommit() {
    if (!state.currentUser || state.guestMode) return;
    const check = ++state.pendingWriteCheck;
    waitForPendingWrites(db).then(function () {
        if (check !== state.pendingWriteCheck) return;
        state.hasPendingWrites = false;
        state.syncFailed = false;
        refreshSyncStatus();
    }).catch(function (error) {
        if (check !== state.pendingWriteCheck) return;
        console.error("Pending Firestore writes were not confirmed:", error);
        state.syncFailed = true;
        refreshSyncStatus();
    });
}

function updatePendingWriteStatus(hasPendingWrites) {
    state.hasPendingWrites = Boolean(hasPendingWrites);
    if (state.hasPendingWrites) {
        state.syncFailed = false;
        waitForFirestoreCommit();
    }
    refreshSyncStatus();
}

function queueTransactionWrite(writePromise, failureMessage) {
    state.hasPendingWrites = true;
    state.syncFailed = false;
    refreshSyncStatus();
    Promise.resolve(writePromise).then(function () {
        waitForFirestoreCommit();
    }).catch(function (error) {
        console.error(failureMessage, error);
        state.syncFailed = true;
        state.hasPendingWrites = false;
        refreshSyncStatus();
        showToast(failureMessage, true);
    });
}

function showUndoToast(transaction) {
    if (state.pendingUndo?.timer) clearTimeout(state.pendingUndo.timer);
    if (state.toastTimer) {
        clearTimeout(state.toastTimer);
        state.toastTimer = null;
    }
    const toast = document.getElementById("toast"), message = document.getElementById("toastMessage");
    if (!toast || !message) return;
    state.pendingUndo = { transaction };
    message.innerHTML = "Transaction deleted · ";
    const undo = document.createElement("button"); undo.type = "button"; undo.className = "toast-undo"; undo.textContent = "Undo";
    undo.addEventListener("click", function () {
        const pending = state.pendingUndo; if (!pending || !state.currentUser) return;
        undo.disabled = true;
        try {
            const { id, ...data } = pending.transaction;
            const writePromise = setDoc(doc(db, "users", state.currentUser.uid, "transactions", id), data);
            queueTransactionWrite(writePromise, "Failed to restore transaction");
            clearTimeout(pending.timer); state.pendingUndo = null; toast.classList.remove("show"); showToast("Transaction restored");
        } catch (error) { console.error("Failed to restore transaction:", error); state.syncFailed = true; refreshSyncStatus(); showToast("Failed to restore transaction", true); undo.disabled = false; }
    });
    message.appendChild(undo); toast.classList.remove("error"); toast.classList.add("show");
    state.pendingUndo.timer = setTimeout(function () { if (state.pendingUndo?.transaction.id === transaction.id) { state.pendingUndo = null; toast.classList.remove("show"); } }, 5000);
}

function setupSyncStatus() {
    refreshSyncStatus();
    window.addEventListener("offline", refreshSyncStatus);
    window.addEventListener("online", function () { refreshSyncStatus(); if (state.hasPendingWrites) waitForFirestoreCommit(); });
}


/* =========================================================
   ESCAPE HTML
========================================================= */

function escapeHTML(value) {

    return String(value)
        .replace(
            /&/g,
            "&amp;"
        )
        .replace(
            /</g,
            "&lt;"
        )
        .replace(
            />/g,
            "&gt;"
        )
        .replace(
            /"/g,
            "&quot;"
        )
        .replace(
            /'/g,
            "&#039;"
        );

}

/* =========================================================
   MONTHLY VIEW, BUDGETS, AND GUEST DATA
========================================================= */

function getMonthKey(date) {
    const year = date.getFullYear();
    return year + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

function getDateKey(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function monthLabel(monthKey = state.selectedMonth) {
    const parts = String(monthKey).split("-");
    return new Date(parts[0] + "-" + parts[1] + "-01T00:00:00")
        .toLocaleDateString(getLocale(), { month: "long", year: "numeric" });
}

function isInSelectedMonth(transaction) {
    return String(transaction.date || "").slice(0, 7) === state.selectedMonth;
}

function getSelectedMonthTransactions() {
    return state.transactions.filter(isInSelectedMonth);
}

function sortTransactionsNewestFirst(a, b) {
    const aDate = String(a.date || "");
    const bDate = String(b.date || "");
    if (aDate !== bDate) return bDate.localeCompare(aDate);
    const aTime = a.createdAt && typeof a.createdAt.toMillis === "function" ? a.createdAt.toMillis() : 0;
    const bTime = b.createdAt && typeof b.createdAt.toMillis === "function" ? b.createdAt.toMillis() : 0;
    return bTime - aTime || String(b.id).localeCompare(String(a.id));
}

// Analysis-style lists (a day's records, a category's records) read
// biggest first so the largest expense/income is seen at a glance;
// equal amounts fall back to newest first.
function sortTransactionsLargestFirst(a, b) {
    const diff = Math.abs(Number(b.amount || 0)) - Math.abs(Number(a.amount || 0));
    return diff || sortTransactionsNewestFirst(a, b);
}



function getAllTimeBalance() {
    return state.transactions.reduce(function (balance, item) {
        const amount = Number(item.amount || 0);
        if (!Number.isFinite(amount)) return balance;
        return item.type === "income" ? balance + amount : item.type === "expense" ? balance - amount : balance;
    }, 0);
}

function updateMonthUI() {
    const label = document.getElementById("dashboardMonthLabel");
    if (label) label.textContent = monthLabel().toLocaleUpperCase(getLocale());
}

function updateTodayDateLabel() {
    const label = document.getElementById("dashboardTodayDate");
    if (!label) return;
    const today = new Date();
    label.dateTime = getDateKey(today);
    label.textContent = today.toLocaleDateString(getLocale(), { day: "numeric", month: "long", year: "numeric" });
}

function setSelectedMonth(monthKey) {
    if (!isValidMonth(monthKey)) return;
    state.selectedMonth = monthKey;
    const todayKey = getDateKey(new Date());
    const isCurrentMonth = monthKey === todayKey.slice(0, 7);
    if (isCurrentMonth) {
        state.selectedDate = todayKey;
        state.followingToday = true;
    }
    const monthStart = new Date(monthKey + "-01T00:00:00");
    const maxDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
    const existingDay = Number(String(state.selectedDate || "").slice(8, 10)) || 1;
    if (!isCurrentMonth) {
        state.selectedDate = monthKey + "-" + String(Math.min(existingDay, maxDay)).padStart(2, "0");
        state.followingToday = false;
    }
    updateMonthUI();
    loadBudget();
    updateAll();
}

function isValidMonth(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) > 0;
}

function shiftDashboardMonth(delta) {
    const [year, month] = state.selectedMonth.split("-").map(Number);
    const index = year * 12 + month - 1 + delta;
    if (index < 12 || index > 9999 * 12 + 11) return;
    setSelectedMonth(String(Math.floor(index / 12)).padStart(4, "0") + "-" + String(index % 12 + 1).padStart(2, "0"));
}


function setupDashboardMonthControls() {
    const modal = document.getElementById("dashboardMonthModal");
    const close = function () {
        if (history.state?.modal === "dashboard-month") { history.back(); return; }
        modal.classList.add("hidden");
        state.activeModal = null;
        document.body.classList.remove("modal-open");
        document.getElementById("dashboardMonthButton").focus();
    };
    document.getElementById("dashboardMonthButton").addEventListener("click", function () {
        prepareModalSwitch();
        updateMonthUI();
        history.pushState(createHistoryState(state.currentPage, "dashboard-month"), "", window.location.href);
        state.activeModal = "dashboard-month";
        modal.classList.remove("hidden");
        document.body.classList.add("modal-open");
        renderDashboardMonthGrid();
    });
    document.getElementById("closeDashboardMonth").addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (modal.classList.contains("hidden")) return;
        if (event.key === "Escape") { event.preventDefault(); close(); }
        if (event.key === "Tab") {
            const first = document.getElementById("closeDashboardMonth"), last = document.getElementById("dashboardMonthThisMonth");
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });
    let pickerYear = null;
    window.renderDashboardMonthGrid = function () {
        const parts = String(state.selectedMonth || "").split("-");
        if (pickerYear === null) pickerYear = Number(parts[0]) || new Date().getFullYear();
        document.getElementById("dashboardMonthYearLabel").textContent = pickerYear;
        const grid = document.getElementById("dashboardMonthGrid");
        grid.innerHTML = "";
        for (let m = 1; m <= 12; m++) {
            const key = pickerYear + "-" + String(m).padStart(2, "0");
            const btn = document.createElement("button");
            btn.type = "button"; btn.className = "filter-month-item" + (key === state.selectedMonth ? " selected" : "");
            btn.textContent = new Intl.DateTimeFormat(getLocale(), { month: "short" }).format(new Date(pickerYear, m - 1, 1));
            btn.addEventListener("click", function () { setSelectedMonth(key); pickerYear = null; close(); });
            grid.appendChild(btn);
        }
    };
    const shiftPickerYear = function (delta) { pickerYear += delta; renderDashboardMonthGrid(); slideGridIn(document.getElementById("dashboardMonthGrid"), delta); };
    document.getElementById("dashboardMonthPrevYear").addEventListener("click", function () { shiftPickerYear(-1); });
    document.getElementById("dashboardMonthNextYear").addEventListener("click", function () { shiftPickerYear(1); });
    attachHorizontalSwipe(document.getElementById("dashboardMonthModal")?.querySelector(".modal-card"), document.getElementById("dashboardMonthGrid"), shiftPickerYear);
    document.getElementById("dashboardMonthThisMonth").addEventListener("click", function () { const now = new Date(); setSelectedMonth(now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0")); pickerYear = null; close(); });
}

// Suppress the click that follows a horizontal drag, so swiping between
// pages does not also activate whatever was under the finger.
// Page swiping itself is handled by setupSwipeNavigation (finger-following).
function setupSwipeClickSuppression() {
    let gesture = null, suppressClickUntil = 0;
    const blocked = () => Boolean(state.activeModal || document.body.classList.contains("modal-open") || document.querySelector('[role="dialog"]:not(.hidden), .modal-overlay:not(.hidden)'));
    document.addEventListener("touchstart", function (event) {
        gesture = null;
        if (event.touches.length !== 1 || blocked()) return;
        const touch = event.touches[0], target = event.target;
        if (!target.closest(".page") || touch.clientX < 28 || touch.clientX > window.innerWidth - 28) return;
        if (target.closest('input, select, textarea, a, [contenteditable], [data-no-page-swipe], [data-swipe-ignore], [role="slider"], .colour-wheel, .mobile-bottom-nav')) return;
        // Preserve components with their own horizontal scrolling.
        for (let node = target; node && !node.classList.contains("page"); node = node.parentElement) {
            if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
        }
        gesture = { x: touch.clientX, y: touch.clientY, horizontal: false };
    }, { passive: true });
    document.addEventListener("touchmove", function (event) {
        if (!gesture) return;
        if (event.touches.length !== 1 || blocked()) { gesture = null; return; }
        const dx = event.touches[0].clientX - gesture.x, dy = event.touches[0].clientY - gesture.y;
        if (!gesture.horizontal && Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx) / 1.5) { gesture = null; return; }
        if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.8) gesture.horizontal = true;
        if (gesture.horizontal && event.cancelable) event.preventDefault();
    }, { passive: false });
    document.addEventListener("touchend", function (event) {
        const current = gesture; gesture = null;
        if (!current || !event.changedTouches.length) return;
        const dx = event.changedTouches[0].clientX - current.x, dy = event.changedTouches[0].clientY - current.y;
        if (Math.abs(dx) > 16 || Math.abs(dy) > 16) suppressClickUntil = Date.now() + 500;
    }, { passive: true });
    document.addEventListener("touchcancel", function () { gesture = null; });
    document.addEventListener("click", function (event) {
        if (Date.now() < suppressClickUntil && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
}

function setupMonthSelector() {
    updateMonthUI();
}

function scheduleSelectedDateMidnightCheck() {
    const check = function () {
        const now = new Date();
        updateTodayDateLabel();
        if (state.followingToday) {
            const todayKey = getDateKey(now);
            if (state.selectedMonth !== getMonthKey(now) || state.selectedDate !== todayKey) {
                setSelectedMonth(getMonthKey(now));
            }
        }
        const next = new Date(); next.setHours(24, 0, 2, 0);
        setTimeout(check, next.getTime() - Date.now());
    };
    check();
}

function loadBudget() {
    if (state.unsubscribeBudget) { state.unsubscribeBudget(); state.unsubscribeBudget = null; }
    state.currentBudget = null;
    if (!state.currentUser || state.guestMode) return;
    const budgetRef = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
    state.unsubscribeBudget = onSnapshot(budgetRef, function (snapshot) {
        state.currentBudget = snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
        updateBudgetAlert();
        }, function (error) { console.error("Budget load failed:", error); showToast("Could not load budget", true); });
}


function isPositiveAmount(value) { return Number.isFinite(Number(value)) && Number(value) > 0; }

function getCurrentCategoryBudgets() {
    const values = state.currentBudget?.categories;
    if (!values || typeof values !== "object" || Array.isArray(values)) return {};
    return Object.fromEntries(Object.entries(values).filter(function (entry) { return isPositiveAmount(entry[1]); }));
}

function getBudgetCategories() { return categories.expense.slice(); }

function getCategorySpending() {
    return getSelectedMonthTransactions().filter(function (item) { return item.type === "expense"; })
        .reduce(function (totals, item) { const category = item.category || "Other"; totals[category] = (totals[category] || 0) + Number(item.amount || 0); return totals; }, {});
}


function renderAllTransactions() {
    const container = document.getElementById("allTransactions"); if (!container) return;
    const search = (document.getElementById("searchInput")?.value || "").toLowerCase(), type = txFilters.type, category = txFilters.category;
    const items = state.transactions.filter(function (item) {
        const matchesText = String(item.category || "").toLowerCase().includes(search) || String(item.subcategory || "").toLowerCase().includes(search) || getCategoryDisplayName(item.category || "").toLowerCase().includes(search) || getCategoryDisplayName(item.subcategory || "").toLowerCase().includes(search) || String(item.note || "").toLowerCase().includes(search);
        const matchesType = type === "all" || item.type === type, matchesCategory = category === "all" || item.category === category;
        const matchesDate = String(item.date || "").slice(0, 7) === state.transactionMonth;
        return matchesText && matchesType && matchesCategory && matchesDate;
    }).sort(sortTransactionsNewestFirst);
    container.innerHTML = "";
    syncTransactionFilterUI(items.length, items.reduce(function (sum, item) { return sum + (item.type === "income" ? Number(item.amount || 0) : -Number(item.amount || 0)); }, 0));
    if (!items.length) { container.innerHTML = '<div class="empty-state"><div class="empty-icon"><i class="fa-solid fa-receipt"></i></div><h4>' + t("No transactions for") + ' ' + escapeHTML(monthLabel(state.transactionMonth)) + '</h4></div>'; return; }
    const groups = items.reduce(function (all, item) { const key = String(item.date || ""); (all[key] ||= []).push(item); return all; }, {});
    Object.keys(groups).sort(function (a, b) { return b.localeCompare(a); }).forEach(function (date) {
        const group = document.createElement("section"); group.className = "transaction-date-group";
        const isToday = date === getDateKey(new Date());
        const yesterdayDate = new Date(); yesterdayDate.setDate(yesterdayDate.getDate() - 1);
        const isYesterday = date === getDateKey(yesterdayDate);
        const displayDate = new Date(date + "T00:00:00").toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
        const dayNet = groups[date].reduce(function (sum, item) { return sum + (item.type === "income" ? Number(item.amount || 0) : -Number(item.amount || 0)); }, 0);
        group.innerHTML = '<h2><span>' + (isToday ? t("Today") + " · " : isYesterday ? t("Yesterday") + " · " : "") + escapeHTML(displayDate) + '</span><small class="tx-day-total ' + (dayNet >= 0 ? "income" : "expense") + '">' + (dayNet >= 0 ? "+" : "−") + escapeHTML(formatCurrency(Math.abs(dayNet))) + '</small></h2>';
        groups[date].forEach(function (item) {
            const row = document.createElement("article"), amountClass = item.type === "income" ? "income" : "expense";
            const note = String(item.note || "").trim();
            row.className = "transaction-item compact-transaction transaction-row-trigger " + amountClass;
            row.setAttribute("role", "button");
            row.tabIndex = 0;
            row.setAttribute("aria-label", t("View transaction") + ": " + getCategoryDisplayName(item.category || "Other") + ", " + formatCurrency(item.amount));
            const meta = categoryMeta[item.category] || categoryMeta["Other"];
            row.innerHTML = '<span class="recent-item-icon tx-row-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><div class="transaction-info"><strong>' + escapeHTML(item.category || "Other") + '</strong>' + (note ? '<span class="transaction-note">' + escapeHTML(note) + '</span>' : '') + '</div><strong class="transaction-amount ' + amountClass + '">' + (item.type === "income" ? "+" : "−") + formatCurrency(item.amount) + '</strong>';
            row.querySelector(".transaction-info strong").textContent = getCategoryDisplayName(item.category || "Other") + (item.subcategory ? " · " + getCategoryDisplayName(item.subcategory) : "");
            row.addEventListener("click", function () { openTransactionView(item); });
            row.addEventListener("keydown", function (event) {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                openTransactionView(item);
            });
            group.appendChild(row);
        });
        container.appendChild(group);
    });
}

function updateDashboard() {
    if (!isDashboardReady()) return;
    const balance = getAllTimeBalance();
    const balanceText = state.balanceVisible ? formatCurrency(balance) : "••••••";
    const balanceStatus = balance > 0 ? "Healthy" : balance === 0 ? "Balanced" : "Over budget";
    const signature = [state.dashboardUid, balanceText, balanceStatus].join("|");
    if (state.dashboardSignature !== signature) {
        const balanceElement = document.getElementById("balanceAmount");
        const status = document.getElementById("balanceStatus");
        if (balanceElement) balanceElement.textContent = balanceText;
        if (status) status.textContent = t(balanceStatus);
        state.dashboardSignature = signature;
    }
    renderSpendingBreakdown();
    updateBudgetAlert();
}

function isDashboardReady() {
    return state.authResolved && state.dashboardReady && (state.guestMode || Boolean(state.currentUser && state.currentUser.uid === state.dashboardUid));
}

function beginDashboardLoad(uid) {
    state.dashboardReady = false;
    state.dashboardUid = uid;
    state.dashboardSignature = null;
    state.dashboardSpendingSignature = null;
    state.transactions = [];
    state.transactionsLoaded = false;
    document.body.classList.add("dashboard-pending");
    const balance = document.getElementById("balanceAmount"), status = document.getElementById("balanceStatus");
    const empty = document.getElementById("spendingEmpty"), content = document.getElementById("spendingContent");
    if (balance) balance.textContent = "";
    if (status) status.textContent = "";
    if (empty) empty.classList.add("hidden");
    if (content) content.classList.add("hidden");
}

function resetDashboardDisplay() {
    state.dashboardReady = false;
    state.dashboardUid = null;
    state.dashboardSignature = null;
    state.dashboardSpendingSignature = null;
    document.body.classList.add("dashboard-pending");
    const balance = document.getElementById("balanceAmount"), status = document.getElementById("balanceStatus");
    const empty = document.getElementById("spendingEmpty"), content = document.getElementById("spendingContent");
    if (balance) balance.textContent = "";
    if (status) status.textContent = "";
    if (empty) empty.classList.add("hidden");
    if (content) content.classList.add("hidden");
}


function persistGuestTransactions() { localStorage.setItem("expense_guest_transactions", JSON.stringify(state.transactions)); }
function loadGuestTransactions() { try { const data = JSON.parse(localStorage.getItem("expense_guest_transactions") || "[]"); return Array.isArray(data) ? data.filter(function (item) { return item && item.id; }).sort(sortTransactionsNewestFirst) : []; } catch (_) { return []; } }

function setupGuestImport() {
    const modal = document.getElementById("guestImportModal"), close = function () { if (state.activeModal === "guest-import") dismissActiveModalForNavigation(); else modal?.classList.add("hidden"); };
    document.getElementById("skipGuestImportButton")?.addEventListener("click", close);
    document.getElementById("confirmGuestImportButton")?.addEventListener("click", async function () {
        const guestItems = loadGuestTransactions(); if (!state.currentUser || !guestItems.length) return close();
        const button = document.getElementById("confirmGuestImportButton"); button.disabled = true;
        try { await Promise.all(guestItems.map(function (item) { const { id, ...data } = item; return setDoc(doc(db, "users", state.currentUser.uid, "transactions", "guest_" + id), { ...data, createdAt: serverTimestamp() }); })); localStorage.removeItem("expense_guest_transactions"); close(); showToast("Guest transactions imported"); }
        catch (error) { console.error("Guest import failed:", error); showToast("Guest import failed. Your local data is safe.", true); }
        finally { button.disabled = false; }
    });
}

function normalizeAccentColour(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(String(hex || ""))) return hex;
    const value = parseInt(hex.slice(1), 16);
    let r = (value >> 16 & 255) / 255, g = (value >> 8 & 255) / 255, b = (value & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    let hue = 0;
    if (delta) hue = ((max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta) * 60 + 360) % 360;
    let lightness = (max + min) / 2;
    let saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
    lightness = Math.max(.34, Math.min(.56, lightness));
    if (saturation > .08) saturation = Math.max(.45, Math.min(.92, saturation));
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation, x = chroma * (1 - Math.abs(hue / 60 % 2 - 1)), match = lightness - chroma / 2;
    const rgb = hue < 60 ? [chroma, x, 0] : hue < 120 ? [x, chroma, 0] : hue < 180 ? [0, chroma, x] : hue < 240 ? [0, x, chroma] : hue < 300 ? [x, 0, chroma] : [chroma, 0, x];
    return "#" + rgb.map(function (channel) { return Math.round((channel + match) * 255).toString(16).padStart(2, "0"); }).join("").toUpperCase();
}

function setupAppearancePersistence() {
    const modal = document.getElementById("colourModal"), wheels = Array.from(document.querySelectorAll("[data-colour-wheel]"));
    const preview = document.getElementById("appearancePreview");
    if (!modal || wheels.length !== 1) return;
    // Curated theme pairs. Every coloured surface derives from these
    // two values: balance-card and + button gradients, primary
    // buttons, Analysis calendar heat and trend bars, converter
    // tints. Category colours stay fixed on purpose — they are
    // identity colours (Food amber, Transport blue) shared by the
    // doughnut ring and every category icon, so recognition survives
    // a theme change; the pairs below are chosen to sit well with
    // that palette instead of fighting it.
    // Pairs adapted from widely loved published gradients
    // (uiGradients' Purple Love / Sexy Blue / Roseanna, Pacific,
    // Crimson Tide, Deep Space, Amber Glow, 50 Shades of Grey),
    // deepened at the primary end so white text on buttons and the
    // selected Analysis day stays readable.
    const themePresets = [
        ["Violet", "#7C5CFC", "#5CC8FF"], ["Love", "#B51E4E", "#753A88"],
        ["Ocean", "#177E96", "#6DD5ED"], ["Pacific", "#0E7C66", "#34E89E"],
        ["Crimson", "#642B73", "#C6426E"], ["Roseanna", "#D95D6A", "#F6BD8A"],
        ["Ember", "#D90429", "#FF6B35"], ["Midnight", "#0B5FA5", "#2B3A9E"],
        ["Amber", "#B96A00", "#F2C94C"], ["Graphite", "#334155", "#94A3B8"]
    ];
    const values = { primary: "#7C5CFC", secondary: "#5CC8FF" }, baseColours = { ...values }, tones = { primary: .5, secondary: .5 }, pickerStorageKey = "expense_colour_picker_state";
    let pointerFrame = 0, pendingPointer = null, resizeFrame = 0;
    const hsvToHex = function (hue, saturation, value = 1) {
        const chroma = value * saturation, segment = hue / 60, x = chroma * (1 - Math.abs(segment % 2 - 1)), match = value - chroma;
        const rgb = segment < 1 ? [chroma, x, 0] : segment < 2 ? [x, chroma, 0] : segment < 3 ? [0, chroma, x] : segment < 4 ? [0, x, chroma] : segment < 5 ? [x, 0, chroma] : [chroma, 0, x];
        return "#" + rgb.map(function (channel) { return Math.round((channel + match) * 255).toString(16).padStart(2, "0"); }).join("");
    };
    const hexToHsv = function (hex) {
        const value = parseInt(hex.slice(1), 16), rgb = [value >> 16, (value >> 8) & 255, value & 255].map(function (channel) { return channel / 255; });
        const max = Math.max(...rgb), min = Math.min(...rgb), delta = max - min;
        let hue = 0;
        if (delta) hue = ((max === rgb[0] ? (rgb[1] - rgb[2]) / delta : max === rgb[1] ? 2 + (rgb[2] - rgb[0]) / delta : 4 + (rgb[0] - rgb[1]) / delta) * 60 + 360) % 360;
        return { hue: hue, saturation: max ? delta / max : 0, value: max };
    };
    const mix = function (from, to, amount) {
        const start = parseInt(from.slice(1), 16), end = parseInt(to.slice(1), 16);
        return "#" + [16, 8, 0].map(function (shift) { return Math.round(((start >> shift) & 255) + ((((end >> shift) & 255) - ((start >> shift) & 255)) * amount)).toString(16).padStart(2, "0"); }).join("");
    };
    const colourAtTone = function (target) { const raw = tones[target] <= .5 ? mix(baseColours[target], "#000000", (.5 - tones[target]) * .7) : mix(baseColours[target], "#FFFFFF", (tones[target] - .5) * .36); return normalizeAccentColour(raw); };
    const drawWheel = function (wheel) {
        const rect = wheel.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const cssSize = Math.min(rect.width, rect.height), dpr = window.devicePixelRatio || 1, pixelSize = Math.round(cssSize * dpr);
        if (wheel.width !== pixelSize || wheel.height !== pixelSize || !wheel.__wheelBackground) {
            wheel.width = pixelSize; wheel.height = pixelSize;
            const background = document.createElement("canvas"); background.width = pixelSize; background.height = pixelSize;
            const backgroundContext = background.getContext("2d"), image = backgroundContext.createImageData(pixelSize, pixelSize), pixels = image.data, radius = pixelSize / 2;
            for (let y = 0; y < pixelSize; y += 1) for (let x = 0; x < pixelSize; x += 1) {
                const dx = x - radius, dy = y - radius, distance = Math.hypot(dx, dy), index = (y * pixelSize + x) * 4;
                if (distance > radius) continue;
                const hex = hsvToHex((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, Math.min(1, distance / radius));
                const colour = parseInt(hex.slice(1), 16);
                pixels[index] = colour >> 16; pixels[index + 1] = (colour >> 8) & 255; pixels[index + 2] = colour & 255; pixels[index + 3] = 255;
            }
            backgroundContext.putImageData(image, 0, 0);
            wheel.__wheelBackground = background;
        }
        const context = wheel.getContext("2d"), target = wheel.dataset.colourWheel, hsv = hexToHsv(baseColours[target]), radius = cssSize / 2, markerDistance = hsv.saturation * radius, markerAngle = hsv.hue * Math.PI / 180;
        context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, cssSize, cssSize); context.drawImage(wheel.__wheelBackground, 0, 0, cssSize, cssSize);
        context.beginPath(); context.arc(radius + Math.cos(markerAngle) * markerDistance, radius + Math.sin(markerAngle) * markerDistance, 7, 0, Math.PI * 2);
        context.lineWidth = 3; context.strokeStyle = "#ffffff"; context.shadowColor = "rgba(0,0,0,.42)"; context.shadowBlur = 4; context.stroke(); context.shadowBlur = 0;
    };
    const updateControls = function () {
        const chosenPrimary = document.getElementById("primaryChosenPreview"), chosenSecondary = document.getElementById("secondaryChosenPreview");
        if (chosenPrimary) chosenPrimary.style.background = values.primary;
        if (chosenSecondary) chosenSecondary.style.background = values.secondary;
        const tone = document.querySelector('[data-colour-tone="primary"]');
        if (tone) { tone.value = String(Math.round(tones.primary * 1000)); tone.style.setProperty("--tone-current", values.primary); tone.style.setProperty("--tone-gradient", "linear-gradient(90deg,#000," + baseColours.primary + " 50%,#fff)"); }
        document.querySelectorAll(".theme-preset").forEach(function (item) {
            const selected = item.dataset.primary === values.primary.toUpperCase() && item.dataset.secondary === values.secondary.toUpperCase();
            item.classList.toggle("selected", selected);
            item.setAttribute("aria-pressed", String(selected));
        });
        const yourButton = document.getElementById("yourColourButton"), original = modal.__appearanceOriginal;
        if (yourButton && original) yourButton.classList.toggle("selected", values.primary.toUpperCase() === original.primary.toUpperCase() && values.secondary.toUpperCase() === original.secondary.toUpperCase());
        wheels.forEach(drawWheel);
    };
    const refresh = function () { const styles = getComputedStyle(document.documentElement); if (preview) { preview.children[0].style.background = styles.getPropertyValue("--primary").trim(); preview.children[1].style.background = styles.getPropertyValue("--secondary").trim(); } renderSpendingBreakdown(); };
    const applyPair = function (primaryColour, secondaryColour) { values.primary = primaryColour.toUpperCase(); values.secondary = secondaryColour.toUpperCase(); document.documentElement.style.setProperty("--primary", values.primary); document.documentElement.style.setProperty("--secondary", values.secondary); updateControls(); refresh(); };
    // Custom colour: the user picks one colour and the partner is
    // derived (hue shifted, slightly lighter) so the pair always
    // harmonises. Until the wheel or tone is touched, a saved custom
    // pair stays exactly as it was.
    const deriveSecondary = function (hex) { const hsv = hexToHsv(hex); return normalizeAccentColour(hsvToHex((hsv.hue + 42) % 360, Math.max(.45, Math.min(.85, hsv.saturation)), Math.max(.72, Math.min(.95, hsv.value + .08)))); };
    const apply = function () { const primaryColour = colourAtTone("primary"); applyPair(primaryColour, deriveSecondary(primaryColour)); };
    const setBaseFromValue = function (target, colour) {
        const hsv = hexToHsv(colour); values[target] = colour;
        if (hsv.value < .01) { baseColours[target] = "#000000"; tones[target] = 0; return; }
        if (hsv.value > .99 && hsv.saturation < .01) { baseColours[target] = "#FFFFFF"; tones[target] = 1; return; }
        baseColours[target] = colour; tones[target] = .5;
    };
    const restoreSavedPickerState = function (target, colour, saved) {
        const entry = saved?.[target];
        if (entry && /^#[0-9a-f]{6}$/i.test(entry.base) && /^#[0-9a-f]{6}$/i.test(entry.colour) && Number.isFinite(entry.tone) && entry.tone >= 0 && entry.tone <= 1 && entry.colour.toUpperCase() === colour.toUpperCase()) {
            baseColours[target] = entry.base.toUpperCase(); tones[target] = entry.tone; values[target] = entry.colour.toUpperCase(); return;
        }
        setBaseFromValue(target, colour);
    };
    modal.__appearanceRefresh = refresh;
    document.getElementById("openColourModal")?.addEventListener("click", function () {
        if (!modal.classList.contains("hidden")) return;
        prepareModalSwitch();
        const styles = getComputedStyle(document.documentElement);
        modal.__appearanceOriginal = { primary: styles.getPropertyValue("--primary").trim(), secondary: styles.getPropertyValue("--secondary").trim() };
        modal.__appearanceRestoreOnClose = true;
        let savedPicker = null;
        try { savedPicker = JSON.parse(localStorage.getItem(pickerStorageKey) || "null"); } catch (error) { localStorage.removeItem(pickerStorageKey); }
        restoreSavedPickerState("primary", modal.__appearanceOriginal.primary, savedPicker);
        values.primary = modal.__appearanceOriginal.primary.toUpperCase();
        values.secondary = modal.__appearanceOriginal.secondary.toUpperCase();
        const isPreset = themePresets.some(function (preset) { return preset[1] === values.primary && preset[2] === values.secondary; });
        const yourButton = document.getElementById("yourColourButton");
        if (yourButton) {
            yourButton.classList.toggle("hidden", isPreset);
            document.getElementById("yourColourPrimary").style.background = values.primary;
            document.getElementById("yourColourSecondary").style.background = values.secondary;
        }
        history.pushState(createHistoryState(state.currentPage, "appearance"), "", window.location.href);
        modal.classList.remove("hidden");
        document.body.classList.add("modal-open");
        state.activeModal = "appearance";
        requestAnimationFrame(updateControls);
        document.getElementById("closeColourModal")?.focus();
        updateControls();
    });
    const queuePointerUpdate = function (wheel, event) {
        pendingPointer = { wheel: wheel, x: event.clientX, y: event.clientY };
        if (pointerFrame) return;
        pointerFrame = requestAnimationFrame(function () {
            pointerFrame = 0;
            const point = pendingPointer; pendingPointer = null;
            if (!point) return;
            const rect = point.wheel.getBoundingClientRect(), radius = Math.min(rect.width, rect.height) / 2, dx = point.x - rect.left - radius, dy = point.y - rect.top - radius, distance = Math.hypot(dx, dy);
            if (!radius || distance > radius) return;
            const target = point.wheel.dataset.colourWheel;
            baseColours[target] = hsvToHex((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, .38 + .62 * Math.min(1, distance / radius));
            apply();
        });
    };
    wheels.forEach(function (wheel) {
        let dragging = false;
        wheel.addEventListener("pointerdown", function (event) { dragging = true; wheel.setPointerCapture?.(event.pointerId); queuePointerUpdate(wheel, event); });
        wheel.addEventListener("pointermove", function (event) { if (dragging) queuePointerUpdate(wheel, event); });
        wheel.addEventListener("pointerup", function () { dragging = false; });
        wheel.addEventListener("pointercancel", function () { dragging = false; });
        wheel.addEventListener("keydown", function (event) { if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return; const target = wheel.dataset.colourWheel, hsv = hexToHsv(baseColours[target]); if (event.key === "ArrowLeft" || event.key === "ArrowRight") hsv.hue = (hsv.hue + (event.key === "ArrowRight" ? 4 : -4) + 360) % 360; else hsv.saturation = Math.max(.38, Math.min(1, hsv.saturation + (event.key === "ArrowUp" ? .04 : -.04))); baseColours[target] = hsvToHex(hsv.hue, hsv.saturation); apply(); event.preventDefault(); });
    });
    document.querySelectorAll("[data-colour-tone]").forEach(function (tone) { tone.addEventListener("input", function () { tones[tone.dataset.colourTone] = Number(tone.value) / 1000; apply(); }); });
    const scheduleWheelResize = function () { if (resizeFrame) return; resizeFrame = requestAnimationFrame(function () { resizeFrame = 0; if (!modal.classList.contains("hidden")) updateControls(); }); };
    window.addEventListener("resize", scheduleWheelResize, { passive: true });
    window.addEventListener("orientationchange", scheduleWheelResize, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(scheduleWheelResize).observe(modal);
    const presetGrid = document.getElementById("themePresetGrid");
    if (presetGrid) themePresets.forEach(function (preset) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "theme-preset";
        item.dataset.primary = preset[1];
        item.dataset.secondary = preset[2];
        item.setAttribute("aria-pressed", "false");
        item.innerHTML = '<span class="theme-preset-swatch" style="background:linear-gradient(135deg,' + preset[1] + ',' + preset[2] + ')"><i class="fa-solid fa-check" aria-hidden="true"></i></span><span class="theme-preset-name">' + preset[0] + "</span>";
        item.addEventListener("click", function () { baseColours.primary = preset[1]; tones.primary = .5; applyPair(preset[1], preset[2]); });
        presetGrid.appendChild(item);
    });
    document.getElementById("yourColourButton")?.addEventListener("click", function () { const original = modal.__appearanceOriginal; if (original) { setBaseFromValue("primary", original.primary); applyPair(original.primary, original.secondary); } });
    document.getElementById("saveColoursButton")?.addEventListener("click", function () { values.primary = values.primary.toUpperCase(); values.secondary = values.secondary.toUpperCase(); localStorage.setItem("expense_primary_color", values.primary); localStorage.setItem("expense_secondary_color", values.secondary); localStorage.setItem(pickerStorageKey, JSON.stringify({ primary: { colour: values.primary, base: baseColours.primary.toUpperCase(), tone: tones.primary }, secondary: { colour: values.secondary, base: values.secondary, tone: .5 } })); localStorage.setItem("expense_has_custom_colors", "true"); closeAppearanceModal({ restore: false }); showToast("Theme saved"); });
    document.getElementById("resetColoursButton")?.addEventListener("click", function () { baseColours.primary = "#7C5CFC"; tones.primary = .5; applyPair("#7C5CFC", "#5CC8FF"); });
    document.getElementById("closeColourModal")?.addEventListener("click", function () { closeAppearanceModal({ restore: true }); });
    modal.addEventListener("click", function (event) { if (event.target === modal) closeAppearanceModal({ restore: true }); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !modal.classList.contains("hidden")) closeAppearanceModal({ restore: true }); });
    refresh();
}

function applySavedAccentColors() {
    const primary = localStorage.getItem("expense_primary_color");
    const secondary = localStorage.getItem("expense_secondary_color");
    const hasCustomColors = localStorage.getItem("expense_has_custom_colors") === "true";
    const defaultPrimary = "#7C5CFC", defaultSecondary = "#5CC8FF";
    document.documentElement.style.setProperty("--primary", hasCustomColors && primary && /^#[0-9a-f]{6}$/i.test(primary) ? normalizeAccentColour(primary) : defaultPrimary);
    document.documentElement.style.setProperty("--secondary", hasCustomColors && secondary && /^#[0-9a-f]{6}$/i.test(secondary) ? normalizeAccentColour(secondary) : defaultSecondary);
}

function migrateLegacyThemeColors() {
    const primary = localStorage.getItem("expense_primary_color"), secondary = localStorage.getItem("expense_secondary_color");
    const legacyPairs = [["#242628", "#858889"]];
    const normalized = [String(primary || "").toLowerCase(), String(secondary || "").toLowerCase()];
    if (localStorage.getItem("expense_has_custom_colors") !== "true" && legacyPairs.some(function (pair) { return pair[0] === normalized[0] && pair[1] === normalized[1]; })) {
        localStorage.setItem("expense_primary_color", "#7C5CFC");
        localStorage.setItem("expense_secondary_color", "#5CC8FF");
    }
}

function loadLocalSettings() {
    const currency = localStorage.getItem("expense_currency");
    if (currency) state.currency = currency;
    state.balanceVisible = localStorage.getItem("expense_balance_visible") !== "false";
    updateBalanceVisibilityUI();
    let appearance = localStorage.getItem("expense_appearance") || localStorage.getItem("expense_theme") || "light";
    if (appearance === "system") { appearance = "light"; localStorage.setItem("expense_appearance", appearance); }
    applyTheme(appearance);
    migrateLegacyThemeColors();
    applySavedAccentColors();
    document.querySelectorAll("[data-theme]").forEach(function (button) { button.classList.toggle("active", button.dataset.theme === appearance); });
}




function getExternalLabelGeometry(centerX, centerY, outerRadius, canvasWidth, chartTop, chartBottom, side, desiredY, textWidth) {
    const labelY = Math.max(chartTop + 9, Math.min(chartBottom - 9, desiredY));
    const vertical = Math.min(outerRadius, Math.abs(labelY - centerY));
    const ringEdgeX = centerX + side * Math.sqrt(Math.max(0, outerRadius * outerRadius - vertical * vertical));
    // Clamp inside the canvas so a long label (e.g. Maintenance) is never
    // clipped at either edge; the old min/max order always picked the
    // unclamped position, so the clamp never applied.
    const textX = side > 0 ? Math.min(canvasWidth - textWidth - 2, ringEdgeX + 9) : Math.max(textWidth + 2, ringEdgeX - 9);
    return { labelY, textX, left: side > 0 ? textX : textX - textWidth, right: side > 0 ? textX + textWidth : textX, ringEdgeX };
}

const chartExternalLabels = {
    id: "chartExternalLabels",
    afterDatasetsDraw: function (chart, args, options) {
        const meta = chart.getDatasetMeta(0), labels = options.labels || [], ctx = chart.ctx;
        const sides = [[], []];
        meta.data.forEach(function (arc, index) {
            if (!labels[index]) return;
            const angle = (arc.startAngle + arc.endAngle) / 2;
            (Math.cos(angle) >= 0 ? sides[1] : sides[0]).push({ arc, index, angle });
        });
        // Labels are 12px and the ring keeps its full size (fixed 70px side
        // padding). A label too wide for the space beside the ring shrinks
        // just enough to fit (floor 9.5px) instead of clipping or forcing
        // the ring smaller; shorter labels stay at 12px.
        const baseFontSize = 12, fontFamily = "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
        ctx.save(); ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--text-secondary").trim();
        sides.forEach(function (side, sideIndex) {
            side.sort(function (a, b) { return Math.sin(a.angle) - Math.sin(b.angle); });
            let previousY = chart.chartArea.top - 18;
            side.forEach(function (item, position) {
                const arc = item.arc, direction = sideIndex ? 1 : -1, text = t(labels[item.index] || "");
                const midpointY = meta.data.length === 1 ? arc.y : arc.y + Math.sin(item.angle) * (arc.outerRadius + 12);
                const desiredY = side.length === 1 ? midpointY : Math.max(chart.chartArea.top + 12, Math.min(chart.chartArea.bottom - 12, midpointY));
                ctx.font = "500 " + baseFontSize + "px " + fontFamily;
                let textWidth = ctx.measureText(text).width;
                let geometry = getExternalLabelGeometry(arc.x, arc.y, arc.outerRadius, chart.width, chart.chartArea.top, chart.chartArea.bottom, direction, Math.max(desiredY, previousY + 18), textWidth);
                const available = direction > 0 ? chart.width - geometry.ringEdgeX - 11 : geometry.ringEdgeX - 11;
                if (textWidth > available && available > 0) {
                    const fontSize = Math.max(9.5, baseFontSize * available / textWidth);
                    ctx.font = "500 " + fontSize + "px " + fontFamily;
                    textWidth = ctx.measureText(text).width;
                    geometry = getExternalLabelGeometry(arc.x, arc.y, arc.outerRadius, chart.width, chart.chartArea.top, chart.chartArea.bottom, direction, geometry.labelY, textWidth);
                }
                previousY = geometry.labelY;
                ctx.textAlign = direction > 0 ? "left" : "right"; ctx.textBaseline = "middle"; ctx.fillText(text, geometry.textX, geometry.labelY);
            });
        });
        ctx.restore();
    }
};

function renderSpendingBreakdown() {
    const empty = document.getElementById("spendingEmpty"), content = document.getElementById("spendingContent");
    if (!isDashboardReady()) return;
    const breakdown = getSelectedMonthExpenseBreakdown(), entries = breakdown.entries, total = breakdown.total;
    const styles = getComputedStyle(document.documentElement);
    const visualSignature = [getLanguage(), styles.getPropertyValue("--primary").trim(), styles.getPropertyValue("--secondary").trim()].join("|");
    const budgets = getCurrentCategoryBudgets();
    const signature = [state.dashboardUid, state.selectedMonth, total, entries.map(function (entry) { return entry[0] + ":" + entry[1]; }).join(","), Object.entries(budgets).map(function (entry) { return entry[0] + ":" + entry[1]; }).join(","), visualSignature].join("|");
    if (state.dashboardSpendingSignature === signature) return;
    state.dashboardSpendingSignature = signature;
    if (empty) empty.classList.toggle("hidden", total > 0); if (content) content.classList.toggle("hidden", total <= 0);
    if (!total || typeof Chart === "undefined") return;
    document.getElementById("chartTotal").textContent = formatCurrency(total);
    const colors = entries.map(function (entry) { return (categoryMeta[entry[0]] || categoryMeta["Other"]).color; });
    const legend = document.getElementById("spendingLegend");
    if (legend) {
        const legendEntries = entries.concat(Object.keys(budgets).filter(function (category) {
            return !entries.some(function (entry) { return entry[0] === category; });
        }).map(function (category) { return [category, 0]; }));
        legend.innerHTML = legendEntries.map(function (entry) {
            const percentage = total > 0 ? (entry[1] / total) * 100 : 0;
            const label = Number.isInteger(percentage) ? String(percentage) : percentage.toFixed(1).replace(/\.0$/, "");
            const meta = categoryMeta[entry[0]] || categoryMeta["Other"];
            const budget = budgets[entry[0]];
            let budgetLine = "";
            if (budget) {
                const used = Math.round(entry[1] / budget * 100);
                budgetLine = '<span class="legend-budget' + (entry[1] > budget ? " over" : "") + '"><span class="legend-budget-bar"><span style="width:' + Math.min(used, 100) + '%;background:' + meta.color + '"></span></span><span>' + escapeHTML(formatCurrency(entry[1])) + " / " + escapeHTML(formatCurrency(budget)) + " · " + used + "% " + t("used") + "</span></span>";
            }
            return '<button type="button" class="chart-legend-item" data-category="' + escapeHTML(entry[0]) + '" style="--category-color:' + meta.color + ';--share:' + percentage.toFixed(1) + '%"><span class="legend-icon"><i class="fa-solid ' + meta.icon + '"></i></span><span class="legend-name">' + escapeHTML(getCategoryDisplayName(entry[0])) + '</span><strong class="legend-amount">' + escapeHTML(formatCurrency(entry[1])) + '</strong><small class="legend-percent">' + label + '%</small>' + budgetLine + '</button>';
        }).join("");
        legend.scrollTop = 0;
    }
    const labels = entries.map(function (entry) { return entry[1] / total >= 0.04 ? getCategoryDisplayName(entry[0]).replace("Car Maintenance", "Maintenance") : ""; });
    const values = entries.map(function (entry) { return entry[1]; });
    if (state.spendingChart) {
        state.spendingChart.data.labels = labels;
        state.spendingChart.data.datasets[0].data = values;
        state.spendingChart.data.datasets[0].backgroundColor = colors;
        state.spendingChart.options.layout.padding.left = 70;
        state.spendingChart.options.layout.padding.right = 70;
        if (state.spendingChart.options.plugins.chartExternalLabels) state.spendingChart.options.plugins.chartExternalLabels.labels = labels;
        state.spendingChart.update("none");
        return;
    }
    state.spendingChart = new Chart(document.getElementById("spendingChart"), { type: "doughnut", data: { labels: labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 0, borderRadius: 0, spacing: 3, hoverOffset: 0 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: "88%", animation: false, events: [], layout: { padding: { left: 70, right: 70, top: 12, bottom: 12 } }, plugins: { legend: { display: false }, tooltip: { enabled: false }, chartExternalLabels: { labels: labels } } }, plugins: [chartExternalLabels] });
}

function renderRecentDashboard() {
    const list = document.getElementById("recentList");
    if (!list) return;
    const items = [...state.transactions].sort(sortTransactionsNewestFirst).slice(0, 10);
    const title = document.getElementById("recentModalTitle");
    if (title) title.textContent = t("Recent transactions");
    const viewAll = document.getElementById("recentViewAll");
    if (viewAll) viewAll.textContent = t("View all");
    list.innerHTML = items.length ? "" : '<p class="recent-empty">' + escapeHTML(t("No transactions")) + "</p>";
    items.forEach(function (item) {
        const meta = categoryMeta[item.category] || categoryMeta["Other"];
        const date = parseDateKey(item.date);
        const dateText = date ? new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "short" }).format(date) : (item.date || "");
        const label = getCategoryDisplayName(item.category || "Other") + (item.subcategory ? " · " + getCategoryDisplayName(item.subcategory) : "");
        const row = document.createElement("button");
        row.type = "button";
        row.className = "recent-item";
        row.innerHTML = '<span class="recent-item-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span>'
            + '<span class="recent-item-copy"><strong>' + escapeHTML(item.note || label) + '</strong><small>' + escapeHTML(label) + " · " + escapeHTML(dateText) + '</small></span>'
            + '<span class="recent-item-amount ' + (item.type === "income" ? "income" : "expense") + '">' + (item.type === "income" ? "+" : "−") + escapeHTML(formatCurrency(item.amount)) + '</span>';
        row.addEventListener("click", function () {
            document.getElementById("recentModal")?.classList.add("hidden");
            openTransactionView(item);
        });
        list.appendChild(row);
    });
}

function setupRecentModal() {
    const button = document.getElementById("recentButton");
    const modal = document.getElementById("recentModal");
    if (!button || !modal) return;
    const close = function () { modal.classList.add("hidden"); button.focus(); };
    button.addEventListener("click", function () {
        rememberOverlayReturnState();
        renderRecentDashboard();
        modal.classList.remove("hidden");
    });
    document.getElementById("closeRecentModal")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
    document.getElementById("recentViewAll")?.addEventListener("click", function () {
        modal.classList.add("hidden");
        navigateToPage("transactions");
    });
    const label = button.querySelector("span");
    if (label) label.textContent = t("Recent");
}

function setupCategoryListModal() {
    const button = document.getElementById("doughnutButton");
    const modal = document.getElementById("categoryListModal");
    if (!button || !modal) return;
    const close = function () { modal.classList.add("hidden"); button.focus(); };
    button.addEventListener("click", function () {
        rememberOverlayReturnState();
        state.dashboardSpendingSignature = null;
        renderSpendingBreakdown();
        modal.classList.remove("hidden");
    });
    document.getElementById("spendingLegend")?.addEventListener("click", function (event) {
        const editRow = event.target.closest("[data-transaction-id]");
        if (editRow) {
            const transaction = state.transactions.find(function (item) { return item.id === editRow.dataset.transactionId; });
            if (transaction) { modal.classList.add("hidden"); openTransactionModal(transaction.type, transaction); }
            return;
        }
        const row = event.target.closest("[data-category]");
        if (!row) return;
        const category = row.dataset.category;
        const items = state.transactions.filter(function (item) {
            return item.type === "expense" && (item.category || "Other") === category && String(item.date || "").slice(0, 7) === state.selectedMonth;
        }).sort(sortTransactionsLargestFirst);
        if (items.length === 1) {
            modal.classList.add("hidden");
            openTransactionModal(items[0].type, items[0]);
            return;
        }
        if (!items.length) return;
        const legend = document.getElementById("spendingLegend");
        const meta = categoryMeta[category] || categoryMeta["Other"];
        const categoryTotal = items.reduce(function (sum, item) { return sum + Math.abs(Number(item.amount || 0)); }, 0);
        legend.innerHTML = items.map(function (item) {
            const label = item.note || getCategoryDisplayName(category) + (item.subcategory ? " · " + getCategoryDisplayName(item.subcategory) : "");
            const share = categoryTotal > 0 ? Math.abs(Number(item.amount || 0)) / categoryTotal * 100 : 0;
            return '<button type="button" class="chart-legend-item" data-transaction-id="' + escapeHTML(item.id) + '" style="--category-color:' + meta.color + ';--share:' + share.toFixed(1) + '%"><span class="legend-icon"><i class="fa-solid ' + meta.icon + '"></i></span><span class="legend-name">' + escapeHTML(label) + '</span><strong class="legend-amount">' + escapeHTML(formatCurrency(item.amount)) + '</strong><small class="legend-percent">' + escapeHTML(String(item.date || "").slice(5)) + '</small></button>';
        }).join("");
        legend.scrollTop = 0;
    });
    document.getElementById("closeCategoryList")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
}

function getSelectedMonthExpenseBreakdown(type = "expense") {
    const totals = getSelectedMonthTransactions().filter(function (item) { return item.type === type; }).reduce(function (all, item) {
        const category = item.category || "Other";
        all[category] = (all[category] || 0) + Number(item.amount || 0);
        return all;
    }, {});
    const entries = Object.entries(totals).sort(function (a, b) { return b[1] - a[1]; });
    return { entries: entries, total: entries.reduce(function (sum, entry) { return sum + entry[1]; }, 0) };
}


/* =========================================================
   SMALL BUTTONS: duplicate, foreign currency, recurring,
   budget alert, analysis insight (Bryan asked for all five,
   subtle placements)
========================================================= */

let txFormCurrency = null;
let repeatMonthlyOn = false;
let recurringMaterializing = false;

function syncTxFormSmallButtons() {
    const currencyButton = document.getElementById("txCurrencyButton");
    if (currencyButton) currencyButton.textContent = txFormCurrency || state.currency || "MYR";
    const symbol = document.getElementById("amountCurrencySymbol");
    if (symbol) symbol.textContent = (converterCurrencyDetails[txFormCurrency] || [null, txFormCurrency])[1] || txFormCurrency;
    const repeatButton = document.getElementById("repeatMonthlyButton");
    if (repeatButton) {
        repeatButton.classList.toggle("active", repeatMonthlyOn);
        repeatButton.setAttribute("aria-pressed", String(repeatMonthlyOn));
        repeatButton.classList.toggle("hidden", Boolean(state.editingTransactionId));
    }
    updateTxConvertedPreview();
}

async function fetchExchangeRate(from, to) {
    if (from === to) return 1;
    const cache = getConverterCache(CONVERTER_RATE_CACHE_KEY, {});
    const key = from + ":" + to;
    if (navigator.onLine) {
        try {
            const response = await fetch("https://api.frankfurter.dev/v2/rate/" + encodeURIComponent(from) + "/" + encodeURIComponent(to));
            if (response.ok) {
                const data = await response.json();
                const rate = Number(data.rate);
                if (Number.isFinite(rate) && rate > 0) {
                    cache[key] = { rate: rate, date: data.date || "" };
                    setConverterCache(CONVERTER_RATE_CACHE_KEY, cache);
                    return rate;
                }
            }
        } catch (error) { /* fall through to cache */ }
    }
    const cached = cache[key];
    return cached && Number(cached.rate) > 0 ? Number(cached.rate) : null;
}

async function updateTxConvertedPreview() {
    const preview = document.getElementById("txConvertedPreview");
    const amountInput = document.getElementById("amountInput");
    if (!preview || !amountInput) return;
    const foreign = txFormCurrency && txFormCurrency !== state.currency;
    const amount = Number(amountInput.value);
    if (!foreign || !Number.isFinite(amount) || amount <= 0) { preview.classList.add("hidden"); return; }
    const rate = await fetchExchangeRate(txFormCurrency, state.currency);
    if (!rate) { preview.textContent = t("Rate unavailable"); preview.classList.remove("hidden"); return; }
    preview.textContent = "≈ " + formatCurrency(amount * rate);
    preview.classList.remove("hidden");
}

function loadRecurringRules() {
    if (state.unsubscribeRecurring) { state.unsubscribeRecurring(); state.unsubscribeRecurring = null; }
    if (state.guestMode) {
        try { state.recurringRules = JSON.parse(localStorage.getItem("expense_recurring_rules") || "[]"); }
        catch (_) { state.recurringRules = []; }
        materializeRecurring();
        return;
    }
    if (!state.currentUser) { state.recurringRules = []; return; }
    const uid = state.currentUser.uid;
    state.unsubscribeRecurring = onSnapshot(collection(db, "users", uid, "recurring"), function (snapshot) {
        if (!state.currentUser || state.currentUser.uid !== uid) return;
        state.recurringRules = snapshot.docs.map(function (document) { return { id: document.id, ...document.data() }; });
        materializeRecurring();
        renderRecurringList();
    }, function (error) { console.error("Recurring load failed:", error); });
}

function persistGuestRecurringRules() {
    localStorage.setItem("expense_recurring_rules", JSON.stringify(state.recurringRules || []));
}

async function createRecurringRuleIfNeeded(data) {
    if (!repeatMonthlyOn || state.editingTransactionId) return;
    repeatMonthlyOn = false;
    const rule = {
        type: data.type, amount: data.amount, category: data.category,
        subcategory: data.subcategory || "", note: data.note || "",
        dayOfMonth: Number(String(data.date).slice(8, 10)) || 1,
        startMonth: String(data.date).slice(0, 7)
    };
    try {
        if (state.guestMode) {
            rule.id = "rule_" + Date.now().toString(36);
            state.recurringRules = [...(state.recurringRules || []), rule];
            persistGuestRecurringRules();
        } else if (state.currentUser) {
            const ref = doc(collection(db, "users", state.currentUser.uid, "recurring"));
            await setDoc(ref, { ...rule, createdAt: serverTimestamp() });
        }
        showToast(t("Monthly repeat set"));
    } catch (error) {
        console.error("Recurring rule failed:", error);
        showToast(t("Could not set monthly repeat"), true);
    }
}

// Adds due monthly entries. Deterministic transaction IDs
// (recurring_<rule>_<yyyymm>) make this safe to run on every
// load and on several devices: an existing entry is never
// duplicated, and past entries are never touched.
function materializeRecurring() {
    if (recurringMaterializing || !state.transactionsLoaded || !Array.isArray(state.recurringRules) || !state.recurringRules.length) return;
    const today = new Date();
    const todayKey = getDateKey(today);
    const currentMonth = todayKey.slice(0, 7);
    const existing = new Set(state.transactions.map(function (item) { return item.id; }));
    const due = [];
    state.recurringRules.forEach(function (rule) {
        if (!rule || !rule.startMonth || !(Number(rule.amount) > 0)) return;
        let [year, month] = String(rule.startMonth).split("-").map(Number);
        for (let guard = 0; guard < 36; guard += 1) {
            month += 1;
            if (month > 12) { month = 1; year += 1; }
            const monthKey = year + "-" + String(month).padStart(2, "0");
            if (monthKey > currentMonth) break;
            const day = Math.min(Number(rule.dayOfMonth) || 1, new Date(year, month, 0).getDate());
            const dateKey = monthKey + "-" + String(day).padStart(2, "0");
            if (dateKey > todayKey) break;
            const id = "recurring_" + rule.id + "_" + monthKey.replace("-", "");
            if (!existing.has(id)) {
                due.push({ id: id, type: rule.type || "expense", amount: Number(rule.amount), category: rule.category || "Other", subcategory: rule.subcategory || "", date: dateKey, note: rule.note || "" });
            }
        }
    });
    if (!due.length) return;
    recurringMaterializing = true;
    if (state.guestMode) {
        state.transactions = [...due, ...state.transactions].sort(sortTransactionsNewestFirst);
        persistGuestTransactions();
        updateAll();
        recurringMaterializing = false;
        showToast(t("Recurring entries added"));
        return;
    }
    if (!state.currentUser) { recurringMaterializing = false; return; }
    const uid = state.currentUser.uid;
    Promise.all(due.map(function (item) {
        const { id, ...data } = item;
        return setDoc(doc(db, "users", uid, "transactions", id), { ...data, createdAt: serverTimestamp() });
    })).then(function () { showToast(t("Recurring entries added")); })
      .catch(function (error) { console.error("Recurring materialize failed:", error); })
      .finally(function () { recurringMaterializing = false; });
}

function renderRecurringList() {
    const list = document.getElementById("recurringList");
    if (!list) return;
    const rules = state.recurringRules || [];
    if (!rules.length) {
        list.innerHTML = '<p class="recurring-empty">' + escapeHTML(t("No recurring entries yet. Turn on Monthly when adding a transaction.")) + "</p>";
        return;
    }
    list.innerHTML = "";
    rules.forEach(function (rule) {
        const meta = categoryMeta[rule.category] || categoryMeta["Other"];
        const row = document.createElement("div");
        row.className = "recurring-row";
        row.innerHTML = '<span class="tx-row-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span>'
            + '<span class="recurring-copy"><strong>' + escapeHTML(getCategoryDisplayName(rule.category)) + '</strong><span>'
            + escapeHTML((rule.type === "income" ? "+" : "−") + formatCurrency(rule.amount) + " · " + t("Day") + " " + rule.dayOfMonth + (rule.note ? " · " + rule.note : ""))
            + '</span></span><button class="icon-button recurring-delete" type="button" aria-label="Delete recurring"><i class="fa-solid fa-trash"></i></button>';
        row.querySelector(".recurring-delete").addEventListener("click", async function () {
            try {
                if (state.guestMode) {
                    state.recurringRules = rules.filter(function (item) { return item.id !== rule.id; });
                    persistGuestRecurringRules();
                    renderRecurringList();
                } else if (state.currentUser) {
                    await deleteDoc(doc(db, "users", state.currentUser.uid, "recurring", rule.id));
                }
                showToast(t("Recurring removed"));
            } catch (error) { console.error(error); showToast(t("Could not remove recurring"), true); }
        });
        list.appendChild(row);
    });
}

function setupTxSmallButtons() {
    const currencyModal = document.getElementById("txCurrencyModal");
    document.getElementById("txCurrencyButton")?.addEventListener("click", function () {
        const list = document.getElementById("txCurrencyList");
        if (!list || !currencyModal) return;
        list.innerHTML = "";
        settingsCurrencyOptions.forEach(function (option) {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "settings-picker-item" + (option[0] === txFormCurrency ? " selected" : "");
            item.innerHTML = "<span>" + escapeHTML(option[1]) + "</span>" + (option[0] === txFormCurrency ? '<i class="fa-solid fa-circle-check"></i>' : "");
            item.addEventListener("click", function () {
                txFormCurrency = option[0];
                currencyModal.classList.add("hidden");
                syncTxFormSmallButtons();
            });
            list.appendChild(item);
        });
        currencyModal.classList.remove("hidden");
    });
    document.getElementById("closeTxCurrency")?.addEventListener("click", function () { currencyModal?.classList.add("hidden"); });
    currencyModal?.addEventListener("click", function (event) { if (event.target === currencyModal) currencyModal.classList.add("hidden"); });
    document.getElementById("repeatMonthlyButton")?.addEventListener("click", function () {
        repeatMonthlyOn = !repeatMonthlyOn;
        syncTxFormSmallButtons();
    });
    document.getElementById("amountInput")?.addEventListener("input", updateTxConvertedPreview);
    const recurringModal = document.getElementById("recurringModal");
    document.getElementById("openRecurringButton")?.addEventListener("click", function () {
        renderRecurringList();
        recurringModal?.classList.remove("hidden");
    });
    document.getElementById("closeRecurring")?.addEventListener("click", function () { recurringModal?.classList.add("hidden"); });
    recurringModal?.addEventListener("click", function (event) { if (event.target === recurringModal) recurringModal.classList.add("hidden"); });
    document.getElementById("budgetAlertPill")?.addEventListener("click", function () {
        document.getElementById("doughnutButton")?.click();
    });
}

function updateBudgetAlert() {
    const pill = document.getElementById("budgetAlertPill");
    if (!pill) return;
    const budgets = getCurrentCategoryBudgets();
    const spending = getCategorySpending();
    let worst = null;
    Object.entries(budgets).forEach(function (entry) {
        const ratio = (spending[entry[0]] || 0) / entry[1];
        if (ratio >= .8 && (!worst || ratio > worst.ratio)) worst = { category: entry[0], ratio: ratio };
    });
    if (!worst) { pill.classList.add("hidden"); return; }
    const percent = Math.round(worst.ratio * 100);
    pill.textContent = "⚠ " + getCategoryDisplayName(worst.category) + " · " + percent + "% " + t("of budget");
    pill.classList.toggle("over", worst.ratio >= 1);
    pill.classList.remove("hidden");
}

/* =========================================================
   MASCOT: lucky cat tap reactions
========================================================= */

let mascotTapCount = 0;
let mascotBubbleTimer = null;

function mascotSay(text) {
    const bubble = document.getElementById("mascotBubble");
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.remove("hidden");
    clearTimeout(mascotBubbleTimer);
    mascotBubbleTimer = setTimeout(function () { bubble.classList.add("hidden"); }, 1900);
}

function mascotFx(symbols) {
    const fx = document.getElementById("mascotFx");
    if (!fx) return;
    fx.innerHTML = "";
    symbols.forEach(function (symbol, index) {
        const el = document.createElement("i");
        el.textContent = symbol;
        el.style.setProperty("--fx-x", (index - (symbols.length - 1) / 2) * 22 + "px");
        el.style.setProperty("--fx-r", (index % 2 ? 18 : -18) + "deg");
        el.style.animationDelay = index * 70 + "ms";
        fx.appendChild(el);
    });
    setTimeout(function () { fx.innerHTML = ""; }, 1300);
}

function playBellDing() {
    try {
        const ctx = playBellDing.ctx || (playBellDing.ctx = new (window.AudioContext || window.webkitAudioContext)());
        if (ctx.state === "suspended") ctx.resume();
        [2093, 2637].forEach(function (freq, index) {
            const osc = ctx.createOscillator(), gain = ctx.createGain();
            osc.type = "sine"; osc.frequency.value = freq;
            const start = ctx.currentTime + index * .09;
            gain.gain.setValueAtTime(.12, start);
            gain.gain.exponentialRampToValueAtTime(.0001, start + .55);
            osc.connect(gain).connect(ctx.destination);
            osc.start(start); osc.stop(start + .6);
        });
    } catch (error) { /* sound is decoration only */ }
}

function mascotReact(kind) {
    const button = document.getElementById("mascotButton");
    if (!button) return;
    const zh = getLanguage() === "zh";
    const reactions = {
        income: { anim: "react-jump", fx: ["⭐", "🪙", "⭐"], say: zh ? "喵！收入到賬，招財！" : "Meow! Income in!" },
        expense: { anim: "react-nod", fx: ["🪙"], say: zh ? "喵，記好了，存起來。" : "Meow, noted and saved." },
        tapHappy: { anim: "react-jump", fx: ["❤️"], say: zh ? "喵～摸摸頭" : "Meow~ head pats" },
        tapCoins: { anim: "react-wave", fx: ["🪙", "✨", "🪙"], say: zh ? "金幣來啦！" : "Coins incoming!" },
        tapWave: { anim: "react-wave", fx: [], say: zh ? "招財招財，今天也要記帳哦" : "Lucky lucky, track today too" },
        tapSleepy: { anim: "react-nod", fx: ["💤"], say: zh ? "喵……別戳了，我困了" : "Meow... stop poking, sleepy" }
    };
    const reaction = reactions[kind] || reactions.tapHappy;
    if (kind === "tapWave" || kind === "tapCoins" || kind === "income") playBellDing();
    button.classList.remove("react-jump", "react-wave", "react-nod");
    void button.offsetWidth;
    button.classList.add(reaction.anim);
    mascotFx(reaction.fx);
    mascotSay(reaction.say);
    setTimeout(function () {
        button.classList.remove(reaction.anim);
    }, 1500);
}

const mascotRecolorCache = {};

// The artwork is fixed, so outfit colours follow the theme by
// recolouring only the red collar pixels on a canvas; face,
// hair and shoes stay exactly as drawn.
function recolorMascotOutfit() {
    const img = document.querySelector(".mascot-img");
    if (!img) return;
    const primary = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
    const key = "cat:" + primary;
    if (mascotRecolorCache[key]) { img.src = mascotRecolorCache[key]; return; }
    const base = new Image();
    base.onload = function () {
        const canvas = document.createElement("canvas");
        canvas.width = base.naturalWidth; canvas.height = base.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(base, 0, 0);
        const target = hexToHsl(primary);
        if (target) {
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const px = data.data;
            for (let i = 0; i < px.length; i += 4) {
                if (px[i + 3] < 24) continue;
                const hsl = rgbToHsl(px[i], px[i + 1], px[i + 2]);
                const yRatio = Math.floor(i / 4 / canvas.width) / canvas.height;
                if ((hsl.h <= 14 || hsl.h >= 346) && hsl.s > .45 && yRatio > .47 && yRatio < .63) {
                    const shifted = hslToRgb(
                        target.s < .14 ? hsl.h : target.h + ((hsl.h + 360) % 360) * .2,
                        target.s < .14 ? hsl.s * .22 : Math.min(.92, hsl.s * (0.55 + target.s * .75)),
                        hsl.l
                    );
                    px[i] = shifted.r; px[i + 1] = shifted.g; px[i + 2] = shifted.b;
                }
            }
            ctx.putImageData(data, 0, 0);
        }
        mascotRecolorCache[key] = canvas.toDataURL("image/png");
        img.src = mascotRecolorCache[key];
    };
    base.src = "./mascot-cat.png?v=1.24.0";
}

function hexToHsl(hex) {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!match) return null;
    const n = parseInt(match[1], 16);
    return rgbToHsl(n >> 16 & 255, n >> 8 & 255, n & 255);
}
function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l: l };
    const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: s, l: l };
}
function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = function (t) {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) };
}

function setupMascot() {
    const button = document.getElementById("mascotButton");
    if (!button) return;
    recolorMascotOutfit();
    new MutationObserver(function () { recolorMascotOutfit(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    button.addEventListener("click", function () {
        mascotTapCount += 1;
        const cycle = ["tapWave", "tapHappy", "tapCoins", "tapWave"];
        mascotReact(mascotTapCount % 7 === 0 ? "tapSleepy" : cycle[mascotTapCount % cycle.length]);
    });
}

/* =========================================================
   CURRENCY CONVERTER
========================================================= */

// The same eight mainstream currencies as Preferences > Currency, in
// the same order. No fetched currency list and no search: eight rows
// fit on one screen.
const converterDefaults = [
    ["MYR", "Malaysian Ringgit"], ["USD", "US Dollar"], ["SGD", "Singapore Dollar"], ["CNY", "Chinese Yuan"],
    ["EUR", "Euro"], ["GBP", "British Pound"], ["JPY", "Japanese Yen"], ["AUD", "Australian Dollar"]
];

const converterCurrencyDetails = {
    MYR: ["🇲🇾", "RM"], USD: ["🇺🇸", "$"], SGD: ["🇸🇬", "S$"], CNY: ["🇨🇳", "¥"],
    EUR: ["🇪🇺", "€"], GBP: ["🇬🇧", "£"], JPY: ["🇯🇵", "¥"], AUD: ["🇦🇺", "A$"]
};

const CONVERTER_RATE_CACHE_KEY = "expense_converter_rates_v1";
let converterRequestId = 0;
let converterDebounceTimer = null;
let converterCurrencyEntries = converterDefaults.map(function (entry) { return { code: entry[0], name: entry[1] }; });
let activeCurrencyPickerTarget = null;


function getConverterCache(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "") || fallback; }
    catch (_) { return fallback; }
}


function setConverterCache(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (error) { console.warn("Unable to cache converter data:", error); }
}


function normalizeCurrencyCode(value) {
    return String(value || "").trim().toUpperCase();
}


function getConverterCurrencyDetails(code, name) {
    const normalized = normalizeCurrencyCode(code);
    const details = converterCurrencyDetails[normalized] || ["🌐", normalized];
    return { code: normalized, name: name || normalized, flag: details[0], symbol: details[1] };
}


function updateConverterCurrencyCards() {
    ["from", "to"].forEach(function (target) {
        const code = normalizeCurrencyCode(document.getElementById("converter" + target[0].toUpperCase() + target.slice(1))?.value);
        const entry = converterCurrencyEntries.find(function (item) { return item.code === code; });
        const details = getConverterCurrencyDetails(code, entry?.name);
        const prefix = "converter" + target[0].toUpperCase() + target.slice(1);
        const flag = document.getElementById(prefix + "Flag"), codeLabel = document.getElementById(prefix + "Code"), nameLabel = document.getElementById(prefix + "Name"), symbol = document.getElementById(prefix + "Symbol");
        if (flag) flag.textContent = details.flag;
        if (codeLabel) codeLabel.textContent = details.code;
        const shortNames = { MYR: "Ringgit", AUD: "Aussie Dollar" };
        if (nameLabel) nameLabel.textContent = shortNames[details.code] || details.name;
        if (symbol) symbol.textContent = details.symbol;
    });
}


function renderCurrencyPickerList(query) {
    const list = document.getElementById("currencyPickerList");
    if (!list) return;
    const needle = String(query || "").trim().toLowerCase();
    const entries = converterCurrencyEntries.filter(function (entry) { return !needle || entry.code.toLowerCase().includes(needle) || entry.name.toLowerCase().includes(needle); });
    const activeCode = activeCurrencyPickerTarget ? normalizeCurrencyCode(document.getElementById("converter" + activeCurrencyPickerTarget[0].toUpperCase() + activeCurrencyPickerTarget.slice(1))?.value) : "";
    list.innerHTML = entries.length ? entries.map(function (entry) {
        const details = getConverterCurrencyDetails(entry.code, entry.name);
        const selected = details.code === activeCode;
        return '<button class="settings-picker-item currency-picker-option' + (selected ? ' selected' : '') + '" type="button" role="option" aria-selected="' + selected + '" data-currency-code="' + details.code + '"><span class="currency-flag" aria-hidden="true">' + details.flag + '</span><span class="currency-picker-copy"><strong>' + details.code + ' (' + escapeHTML(details.symbol) + ')</strong><small>' + escapeHTML(details.name) + '</small></span>' + (selected ? '<i class="fa-solid fa-circle-check"></i>' : '') + '</button>';
    }).join("") : '<p class="currency-picker-empty">No currencies found.</p>';
}


function closeCurrencyPicker() {
    document.getElementById("currencyPicker")?.classList.add("hidden");
    activeCurrencyPickerTarget = null;
}


function openCurrencyPicker(target) {
    rememberOverlayReturnState();
    activeCurrencyPickerTarget = target;
    const picker = document.getElementById("currencyPicker");
    if (!picker) return;
    renderCurrencyPickerList();
    picker.classList.remove("hidden");
}


function selectConverterCurrency(code) {
    if (!activeCurrencyPickerTarget) return;
    const input = document.getElementById("converter" + activeCurrencyPickerTarget[0].toUpperCase() + activeCurrencyPickerTarget.slice(1));
    const other = document.getElementById(activeCurrencyPickerTarget === "from" ? "converterTo" : "converterFrom");
    if (!input) return;
    const next = normalizeCurrencyCode(code);
    if (other && normalizeCurrencyCode(other.value) === next) other.value = normalizeCurrencyCode(input.value);
    input.value = next;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    updateConverterCurrencyCards();
    closeCurrencyPicker();
}


function updateConverterStatus(message, kind) {
    const status = document.getElementById("converterStatus");
    if (!status) return;
    status.textContent = t(message);
    status.className = "converter-status" + (kind ? " " + kind : "");
}


function renderConverterRate(rateData, cached) {
    const amount = Number(document.getElementById("converterAmount")?.value || 0);
    const from = normalizeCurrencyCode(document.getElementById("converterFrom")?.value);
    const to = normalizeCurrencyCode(document.getElementById("converterTo")?.value);
    const result = document.getElementById("converterResult");
    const rate = document.getElementById("converterRate");
    const updated = document.getElementById("converterUpdated");
    updateConverterCurrencyCards();
    if (!result || !rate || !updated) return;
    if (!rateData || !Number.isFinite(Number(rateData.rate))) {
        result.textContent = "—";
        rate.textContent = t("Reference rate: unavailable");
        updated.textContent = t("Updated —");
        return;
    }
    const converted = Number.isFinite(amount) ? amount * Number(rateData.rate) : 0;
    result.textContent = new Intl.NumberFormat(undefined, { style: "currency", currency: to, maximumFractionDigits: 2 }).format(converted);
    rate.textContent = "1 " + from + " = " + Number(rateData.rate).toLocaleString(undefined, { maximumFractionDigits: 6 }) + " " + to;
    updated.textContent = t("Updated") + " " + (rateData.date || "—") + (cached ? " · " + t("cached") : "");
}


async function convertCurrency() {
    const fromInput = document.getElementById("converterFrom");
    const toInput = document.getElementById("converterTo");
    if (!fromInput || !toInput) return;
    const from = normalizeCurrencyCode(fromInput.value);
    const to = normalizeCurrencyCode(toInput.value);
    fromInput.value = from;
    toInput.value = to;
    const key = from + ":" + to;
    const cache = getConverterCache(CONVERTER_RATE_CACHE_KEY, {});
    const cached = cache[key];
    const requestId = ++converterRequestId;
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
        renderConverterRate(null, false);
        updateConverterStatus("Enter 3-letter codes", "error");
        return;
    }
    if (from === to) {
        const sameCurrency = { rate: 1, date: new Date().toISOString().slice(0, 10) };
        renderConverterRate(sameCurrency, false);
        updateConverterStatus("Same currency");
        return;
    }
    if (cached) renderConverterRate(cached, true);
    if (!navigator.onLine) {
        updateConverterStatus(cached ? "Cached rate" : "Rate unavailable", cached ? "cached" : "error");
        return;
    }
    updateConverterStatus(cached ? "Refreshing rate…" : "Loading rate…");
    try {
        const response = await fetch("https://api.frankfurter.dev/v2/rate/" + encodeURIComponent(from) + "/" + encodeURIComponent(to));
        if (!response.ok) throw new Error("Rate request failed");
        const data = await response.json();
        const fresh = { rate: Number(data.rate), date: data.date || "" };
        if (!Number.isFinite(fresh.rate)) throw new Error("Invalid rate response");
        cache[key] = fresh;
        setConverterCache(CONVERTER_RATE_CACHE_KEY, cache);
        if (requestId !== converterRequestId) return;
        renderConverterRate(fresh, false);
        updateConverterStatus("Latest reference rate");
    } catch (error) {
        if (requestId !== converterRequestId) return;
        renderConverterRate(cached || null, Boolean(cached));
        updateConverterStatus(cached ? "Cached rate · update unavailable" : "Rate unavailable", cached ? "cached" : "error");
    }
}


function scheduleCurrencyConversion() {
    clearTimeout(converterDebounceTimer);
    converterDebounceTimer = setTimeout(convertCurrency, 180);
}


/* =========================================================
   ANALYZE PAGE + ADD MENU (1.1.0)
========================================================= */
let analyzeSelectedDate = "";

function openAddMenu() {
    window.__syncScanAvailability?.();
    state.skipReturnModal = false;
    rememberOverlayReturnState();
    // The menu is a real step in the stack (Bryan: Back always returns
    // to the previous screen), so forms opened from it come back here.
    modalSession += 1;
    history.pushState(createHistoryState(state.currentPage, "add-menu"), "", window.location.href);
    document.getElementById("addMenuModal")?.classList.remove("hidden");
    document.body.classList.add("modal-open");
    state.activeModal = "add-menu";
}
function closeAddMenu(options = {}) {
    document.getElementById("addMenuModal")?.classList.add("hidden");
    if (state.activeModal === "add-menu") state.activeModal = null;
    document.body.classList.remove("modal-open");
    if (!options.keepHistory && history.state?.expenseTracker && history.state.modal === "add-menu") {
        history.back();
    }
}
function setupAddMenu() {
    const modal = document.getElementById("addMenuModal");
    if (!modal) return;
    document.getElementById("closeAddMenu")?.addEventListener("click", closeAddMenu);
    modal.addEventListener("click", function (event) { if (event.target === modal) closeAddMenu(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) closeAddMenu();
    });
    document.getElementById("addMenuExpense")?.addEventListener("click", function () { closeAddMenu({ keepHistory: true }); openTransactionModal("expense"); });
    document.getElementById("addMenuIncome")?.addEventListener("click", function () { closeAddMenu({ keepHistory: true }); openTransactionModal("income"); });
    let analyzeSwipe = null, analyzeSwipeSuppressClickUntil = 0;
    const calendarSection = document.querySelector(".analyze-calendar-card");
    // Month swipe: only the calendar card moves. It slides out under the
    // finger while the neighbouring month's calendar slides in beside it,
    // like the page swipe but scoped to the card. The summary and trend
    // cards stay still and keep the old month's values during the drag;
    // they update when the swipe commits. Cancelling restores the
    // original month and selected day.
    const monthKeyShifted = function (key, delta) {
        const [year, month] = key.split("-").map(Number);
        const index = year * 12 + month - 1 + delta;
        if (index < 12 || index > 9999 * 12 + 11) return null;
        return String(Math.floor(index / 12)).padStart(4, "0") + "-" + String(index % 12 + 1).padStart(2, "0");
    };
    const makeCalendarClone = function (rect) {
        const clone = calendarSection.cloneNode(true);
        clone.removeAttribute("id");
        clone.querySelectorAll("[id]").forEach(function (el) { el.removeAttribute("id"); });
        clone.setAttribute("aria-hidden", "true");
        clone.classList.add("analyze-month-clone", "no-page-enter");
        clone.style.top = rect.top + "px";
        clone.style.left = rect.left + "px";
        clone.style.width = rect.width + "px";
        clone.style.height = rect.height + "px";
        document.body.appendChild(clone);
        return clone;
    };
    const applyAnalyzeDrag = function (dx) {
        if (!analyzeSwipe || !analyzeSwipe.clone || !analyzeSwipe.incoming) return;
        analyzeSwipe.clone.style.transform = "translateX(" + dx + "px)";
        analyzeSwipe.incoming.style.transform = "translateX(" + (dx + analyzeSwipe.direction * analyzeSwipe.width) + "px)";
    };
    const beginAnalyzeDrag = function (dx) {
        const direction = dx < 0 ? 1 : -1;
        const neighborMonth = monthKeyShifted(state.analyzeMonth, direction);
        if (!neighborMonth || !calendarSection) return false;
        const rect = calendarSection.getBoundingClientRect();
        // Both months are clones; the real card stays untouched (only
        // hidden) until the swipe commits. Re-rendering it mid-drag —
        // the old approach — destroyed the date cell under the finger,
        // after which the browser could hand the rest of the gesture
        // to whatever was under the finger, i.e. the page swipe.
        // Summary/trend keep the old month until commit, as before.
        const clone = makeCalendarClone(rect);
        const incoming = makeCalendarClone(rect);
        // The neighbouring month may have one more calendar row; let
        // the incoming clone size to its own content instead of
        // cropping its last row to the current card's height.
        incoming.style.height = "auto";
        const preview = analyzeCalendarPreview(neighborMonth);
        const heading = incoming.querySelector(".analyze-card-heading");
        if (heading) {
            const title = heading.querySelector("h3");
            const average = heading.querySelector("span");
            if (title) title.textContent = preview.monthLabel;
            if (average) average.textContent = preview.dailyAverage;
        }
        const grid = incoming.querySelector(".analyze-calendar");
        if (grid) grid.innerHTML = preview.calendarHTML;
        const summary = incoming.querySelector(".analyze-day-summary");
        if (summary) { summary.disabled = preview.daySummaryDisabled; summary.innerHTML = preview.daySummaryHTML; }
        analyzeSwipe.direction = direction;
        analyzeSwipe.width = rect.width;
        analyzeSwipe.clone = clone;
        analyzeSwipe.incoming = incoming;
        analyzeSwipe.neighborMonth = neighborMonth;
        calendarSection.style.visibility = "hidden";
        return true;
    };
    const clearAnalyzeClones = function () {
        document.querySelectorAll(".analyze-month-clone").forEach(function (el) { el.remove(); });
        if (calendarSection) calendarSection.style.visibility = "";
    };
    calendarSection?.addEventListener("touchstart", function (event) {
        if (event.touches.length !== 1) return;
        // Claim the gesture for the month swipe. No stopPropagation:
        // the document handlers must still reset their own state, and
        // the claim (not the zone) is what keeps the page swipe out,
        // even if a fresh touch sequence starts outside the card.
        if (!claimSwipeGesture("analyze-month")) { analyzeSwipe = null; return; }
        clearAnalyzeClones();
        analyzeSwipe = { x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, horizontal: false, startTime: Date.now(), clone: null, incoming: null, direction: 0, width: 0, neighborMonth: null };
    }, { passive: true });
    document.addEventListener("touchmove", function (event) {
        if (!analyzeSwipe || event.touches.length !== 1) return;
        const dx = event.touches[0].clientX - analyzeSwipe.x;
        const dy = event.touches[0].clientY - analyzeSwipe.y;
        if (!analyzeSwipe.horizontal) {
            if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { analyzeSwipe = null; releaseSwipeGesture("analyze-month", 0); return; }
            if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
            if (!beginAnalyzeDrag(dx)) { analyzeSwipe = null; releaseSwipeGesture("analyze-month", 0); return; }
            analyzeSwipe.horizontal = true;
        }
        if (event.cancelable) event.preventDefault();
        analyzeSwipe.dx = dx;
        applyAnalyzeDrag(dx);
    }, { passive: false });
    const finishAnalyzeSwipe = function (event) {
        if (!analyzeSwipe) return;
        const swipe = analyzeSwipe;
        analyzeSwipe = null;
        if (!swipe.horizontal || !swipe.clone) { releaseSwipeGesture("analyze-month", 0); return; }
        analyzeSwipeSuppressClickUntil = Date.now() + 500;
        const velocity = Math.abs(swipe.dx) / Math.max(1, Date.now() - swipe.startTime);
        const commit = Math.abs(swipe.dx) > swipe.width * 0.28 || (Math.abs(swipe.dx) > 45 && velocity > 0.45);
        analyzeSwipe = swipe;
        [swipe.clone, swipe.incoming].forEach(function (el) { if (el) el.style.transition = "transform .24s ease-out"; });
        applyAnalyzeDrag(commit ? -swipe.direction * swipe.width : 0);
        analyzeSwipe = null;
        // Hold the lock through the settle animation. A touchcancel
        // mid-drag gets a longer lock: the finger may still be down
        // and moving, and none of that may become a page swipe.
        releaseSwipeGesture("analyze-month", event && event.type === "touchcancel" ? 900 : 300);
        setTimeout(function () {
            if (commit) {
                // Render the new month into the real card while the
                // clones still cover it, then reveal: no flash of the
                // old month, and summary/trend update now.
                state.analyzeMonth = swipe.neighborMonth;
                renderAnalyzePage();
            }
            clearAnalyzeClones();
        }, 250);
    };
    document.addEventListener("touchend", finishAnalyzeSwipe, { passive: true });
    document.addEventListener("touchcancel", finishAnalyzeSwipe, { passive: true });
    document.getElementById("analyzeCalendar")?.addEventListener("click", function (event) {
        if (Date.now() < analyzeSwipeSuppressClickUntil) return;
        const cell = event.target.closest("[data-analyze-date]");
        if (!cell) return;
        analyzeSelectedDate = cell.dataset.analyzeDate;
        renderAnalyzePage();
    });
}

function compactAmount(amount) {
    const value = Math.abs(Number(amount || 0));
    if (value >= 10000) return Math.round(value / 1000) + "k";
    if (value >= 1000) return (value / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(value));
}

// Calendar-card contents for one month, without touching the live DOM
// or analyzeSelectedDate. renderAnalyzePage uses it for the real card;
// the month swipe uses it to fill the incoming clone, so the real card
// (and the date cell under the finger) is never re-rendered mid-drag.
function analyzeCalendarPreview(monthKey) {
    const [year, month] = monthKey.split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const items = state.transactions.filter(function (item) { return String(item.date || "").slice(0, 7) === monthKey; });
    const expenses = items.filter(function (item) { return item.type === "expense"; });
    const spent = expenses.reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const byDay = {};
    expenses.forEach(function (item) {
        const day = Number(String(item.date).slice(8, 10));
        if (day >= 1 && day <= daysInMonth) byDay[day] = (byDay[day] || 0) + Number(item.amount || 0);
    });
    const maxDayAmount = Math.max(0, ...Object.values(byDay));
    const todayKey = getDateKey(new Date());
    const selectedDate = analyzeSelectedDate && analyzeSelectedDate.slice(0, 7) === monthKey
        ? analyzeSelectedDate
        : todayKey.slice(0, 7) === monthKey ? todayKey : monthKey + "-" + String(daysInMonth).padStart(2, "0");
    const elapsedDays = todayKey.slice(0, 7) === monthKey ? Number(todayKey.slice(8, 10)) : daysInMonth;
    let calendarHTML = "";
    for (let i = 0; i < firstWeekday; i += 1) calendarHTML += '<span class="analyze-day empty"></span>';
    for (let day = 1; day <= daysInMonth; day += 1) {
        const dateKey = monthKey + "-" + String(day).padStart(2, "0");
        const amount = byDay[day] || 0;
        const intensity = maxDayAmount > 0 ? amount / maxDayAmount : 0;
        const style = amount > 0 ? ' style="--heat:' + (0.12 + intensity * 0.88).toFixed(2) + '"' : "";
        calendarHTML += '<button class="analyze-day' + (amount > 0 ? " has-spend" : "") + (dateKey === selectedDate ? " selected" : "") + (dateKey === todayKey ? " today" : "") + '" type="button" data-analyze-date="' + dateKey + '"' + style + ' aria-label="' + dateKey + '"><span class="analyze-day-num">' + day + '</span>' + (amount > 0 ? '<span class="analyze-day-amount">' + compactAmount(amount) + '</span>' : '') + '</button>';
    }
    const dayItems = items.filter(function (item) { return String(item.date) === selectedDate; });
    const dayTotal = dayItems.filter(function (item) { return item.type === "expense"; }).reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const dayLabel = new Date(selectedDate + "T00:00:00").toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short" });
    return {
        selectedDate: selectedDate,
        monthLabel: monthLabel(monthKey),
        dailyAverage: spent > 0 ? "Avg " + formatCurrency(spent / Math.max(1, elapsedDays)) + " / day" : "",
        calendarHTML: calendarHTML,
        daySummaryDisabled: !dayItems.length,
        daySummaryHTML:
            '<span class="analyze-day-summary-label"><strong>' + escapeHTML(dayLabel) + '</strong>' +
            (dayItems.length ? '<small>' + dayItems.length + (dayItems.length === 1 ? " record" : " records") + '</small>' : '<small>No transactions</small>') + '</span>' +
            (dayItems.length ? '<span class="analyze-day-summary-total">' + (dayTotal > 0 ? formatCurrency(dayTotal) : "") + '</span><i class="fa-solid fa-chevron-right analyze-day-summary-chevron"></i>' : "")
    };
}

function renderAnalyzePage() {
    const page = document.getElementById("analyzePage");
    if (!page) return;
    const monthKey = state.analyzeMonth;
    const [year, month] = monthKey.split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const items = state.transactions.filter(function (item) { return String(item.date || "").slice(0, 7) === monthKey; });
    const expenses = items.filter(function (item) { return item.type === "expense"; });
    const income = items.filter(function (item) { return item.type === "income"; }).reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const spent = expenses.reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const saved = income - spent;
    document.getElementById("analyzeMonthLabel").textContent = monthLabel(monthKey);
    document.getElementById("analyzeIncome").textContent = formatCurrency(income);
    document.getElementById("analyzeExpenses").textContent = formatCurrency(spent);
    document.getElementById("analyzeSaved").textContent = formatCurrency(saved);
    document.getElementById("analyzeSavedRate").textContent = income > 0 ? Math.round(saved / income * 100) + "% of income" : "";
    const prevIndex = year * 12 + month - 2;
    const prevKey = String(Math.floor(prevIndex / 12)).padStart(4, "0") + "-" + String(prevIndex % 12 + 1).padStart(2, "0");
    const prevSpent = state.transactions.filter(function (item) { return item.type === "expense" && String(item.date || "").slice(0, 7) === prevKey; })
        .reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const vs = document.getElementById("analyzeVsLastMonth");
    if (prevSpent > 0) {
        const diff = Math.round((spent - prevSpent) / prevSpent * 100);
        vs.textContent = (diff > 0 ? "▲ " + diff + "% more than last month" : diff < 0 ? "▼ " + Math.abs(diff) + "% less than last month" : "Same as last month");
        vs.className = "analyze-vs " + (diff > 0 ? "up" : diff < 0 ? "down" : "");
    } else {
        vs.textContent = spent > 0 ? "No spending recorded last month" : "";
        vs.className = "analyze-vs";
    }
    const insight = document.getElementById("analyzeInsight");
    if (insight) {
        const totalsFor = function (key) {
            return state.transactions.filter(function (item) { return item.type === "expense" && String(item.date || "").slice(0, 7) === key; })
                .reduce(function (totals, item) { const category = item.category || "Other"; totals[category] = (totals[category] || 0) + Number(item.amount || 0); return totals; }, {});
        };
        const currentTotals = totalsFor(monthKey), prevTotals = totalsFor(prevKey);
        let biggest = null;
        Object.keys(currentTotals).forEach(function (category) {
            const prev = prevTotals[category] || 0;
            if (prev < 20) return;
            const change = (currentTotals[category] - prev) / prev;
            if (Math.abs(change) >= .3 && (!biggest || Math.abs(change) > Math.abs(biggest.change))) biggest = { category: category, change: change };
        });
        insight.textContent = biggest
            ? "💡 " + getCategoryDisplayName(biggest.category) + " " + (biggest.change > 0 ? "▲" : "▼") + Math.abs(Math.round(biggest.change * 100)) + "% " + t("vs last month")
            : "";
    }
    const byDay = {};
    expenses.forEach(function (item) {
        const day = Number(String(item.date).slice(8, 10));
        if (day >= 1 && day <= daysInMonth) byDay[day] = (byDay[day] || 0) + Number(item.amount || 0);
    });
    const maxDayAmount = Math.max(0, ...Object.values(byDay));
    const todayKey = getDateKey(new Date());
    const preview = analyzeCalendarPreview(monthKey);
    analyzeSelectedDate = preview.selectedDate;
    const elapsedDays = todayKey.slice(0, 7) === monthKey ? Number(todayKey.slice(8, 10)) : daysInMonth;
    document.getElementById("analyzeDailyAverage").textContent = preview.dailyAverage;
    document.getElementById("analyzeCalendar").innerHTML = preview.calendarHTML;
    const daySummary = document.getElementById("analyzeDaySummary");
    if (daySummary) {
        // One summary line under the calendar; the day's records themselves
        // open in a dialog so the month trend stays on the page.
        daySummary.disabled = preview.daySummaryDisabled;
        daySummary.innerHTML = preview.daySummaryHTML;
    }
    // Daily spending trend: one bar per day, dashed average line, highest
    // day labelled in the heading. Tapping a bar selects that day, in sync
    // with the calendar and the day summary above.
    const trendChart = document.getElementById("analyzeTrendChart");
    const trendPeak = document.getElementById("analyzeTrendPeak");
    if (trendChart) {
        if (!spent || !maxDayAmount) {
            if (trendPeak) trendPeak.textContent = "";
            trendChart.innerHTML = '<p class="analyze-empty">No expenses this month.</p>';
        } else {
            const average = spent / Math.max(1, elapsedDays);
            const peakDay = Object.keys(byDay).reduce(function (best, day) { return byDay[day] > (byDay[best] || 0) ? day : best; }, Object.keys(byDay)[0]);
            if (trendPeak) trendPeak.textContent = "Highest " + formatCurrency(maxDayAmount) + " · " + peakDay + " " + new Date(year, month - 1, 1).toLocaleDateString(getLocale(), { month: "short" });
            let barsHTML = "";
            for (let day = 1; day <= daysInMonth; day += 1) {
                const dateKey = monthKey + "-" + String(day).padStart(2, "0");
                const amount = byDay[day] || 0;
                const height = amount > 0 ? Math.max(4, amount / maxDayAmount * 100) : 0;
                const classes = "analyze-trend-bar" + (amount > average ? " above-average" : "") + (dateKey === analyzeSelectedDate ? " selected" : "") + (dateKey > todayKey ? " future" : "");
                barsHTML += '<button class="' + classes + '" type="button" data-analyze-date="' + dateKey + '" aria-label="' + dateKey + (amount > 0 ? " " + escapeHTML(formatCurrency(amount)) : "") + '"><span style="height:' + height.toFixed(1) + '%"></span></button>';
            }
            const labelDays = [1, 7, 14, 21, 28, daysInMonth].filter(function (day, index, all) { return day <= daysInMonth && all.indexOf(day) === index; });
            const labelsHTML = labelDays.map(function (day) {
                return '<span style="left:' + ((day - 0.5) / daysInMonth * 100).toFixed(1) + '%">' + day + '</span>';
            }).join("");
            trendChart.innerHTML =
                '<div class="analyze-trend-bars">' + barsHTML +
                '<div class="analyze-trend-average" style="bottom:' + Math.min(100, average / maxDayAmount * 100).toFixed(1) + '%"><span>Avg ' + escapeHTML(formatCurrency(average)) + '</span></div></div>' +
                '<div class="analyze-trend-labels">' + labelsHTML + '</div>';
        }
    }
}

function setupAnalyzeDayModal() {
    const modal = document.getElementById("analyzeDayModal");
    const summary = document.getElementById("analyzeDaySummary");
    if (!modal || !summary) return;
    const close = function () { modal.classList.add("hidden"); summary.focus(); };
    document.getElementById("analyzeTrendChart")?.addEventListener("click", function (event) {
        const bar = event.target.closest("[data-analyze-date]");
        if (!bar) return;
        analyzeSelectedDate = bar.dataset.analyzeDate;
        renderAnalyzePage();
    });
    summary.addEventListener("click", function () {
        const dayItems = state.transactions.filter(function (item) { return String(item.date) === analyzeSelectedDate; }).sort(sortTransactionsLargestFirst);
        if (!dayItems.length) return;
        const dayLabel = new Date(analyzeSelectedDate + "T00:00:00").toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short" });
        document.getElementById("analyzeDayModalTitle").textContent = dayLabel;
        const list = document.getElementById("analyzeDayList");
        list.innerHTML = "";
        // Rows wear the category dialog's coloured-card design (Bryan):
        // tint fill up to the record's share of that day's expenses (or
        // income), with the share repeated in a pill.
        const dayTotals = { expense: 0, income: 0 };
        dayItems.forEach(function (item) { dayTotals[item.type === "income" ? "income" : "expense"] += Math.abs(Number(item.amount || 0)); });
        dayItems.forEach(function (item) {
            const meta = categoryMeta[item.category] || categoryMeta["Other"];
            const label = getCategoryDisplayName(item.category || "Other") + (item.subcategory ? " · " + getCategoryDisplayName(item.subcategory) : "");
            const dayTotal = dayTotals[item.type === "income" ? "income" : "expense"];
            const percentage = dayTotal > 0 ? Math.abs(Number(item.amount || 0)) / dayTotal * 100 : 0;
            const percentLabel = Number.isInteger(percentage) ? String(percentage) : percentage.toFixed(1).replace(/\.0$/, "");
            const row = document.createElement("button");
            row.type = "button";
            row.className = "recent-item analyze-day-item";
            row.style.setProperty("--category-color", meta.color);
            row.style.setProperty("--share", percentage.toFixed(1) + "%");
            row.innerHTML = '<span class="recent-item-icon"><i class="fa-solid ' + meta.icon + '"></i></span>'
                + '<span class="recent-item-copy"><strong>' + escapeHTML(item.note || item.title || label) + '</strong><small>' + escapeHTML(label) + '</small></span>'
                + '<span class="recent-item-amount ' + (item.type === "income" ? "income" : "expense") + '">' + (item.type === "income" ? "+" : "−") + escapeHTML(formatCurrency(item.amount)) + '</span>'
                + '<small class="analyze-day-percent">' + percentLabel + '%</small>';
            row.addEventListener("click", function () {
                modal.classList.add("hidden");
                openTransactionModal(item.type, item);
            });
            list.appendChild(row);
        });
        list.scrollTop = 0;
        rememberOverlayReturnState();
        modal.classList.remove("hidden");
    });
    document.getElementById("closeAnalyzeDay")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
}

/* =========================================================
   AI RECEIPT SCAN (Bryan asked to try it, 2026-12-31)
   Google Gemini with the user's own free API key. The key
   lives only in this device's localStorage and the photo
   goes straight from the phone to Google — never embed a
   key in the app, it is public and anyone could spend it.
   The result only prefills the expense form; the user
   checks and saves, nothing is recorded automatically.
========================================================= */

const GEMINI_KEY_STORAGE = "expense_gemini_key";
const scanExpenseCategories = ["Food", "Transport", "Car Maintenance", "Shopping", "Household", "Rent", "Bills", "Entertainment", "Education", "Health", "Other"];
let scanAbortController = null;
let scanUserCancelled = false;

function getGeminiKey() {
    try { return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim(); } catch (_) { return ""; }
}

function setGeminiKey(key) {
    try {
        if (key) localStorage.setItem(GEMINI_KEY_STORAGE, key);
        else localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch (_) { /* storage unavailable; key simply will not persist */ }
    syncGeminiKeyStatus();
}

function syncGeminiKeyStatus() {
    const status = document.getElementById("geminiKeyStatus");
    if (status) status.textContent = t(getGeminiKey() ? "Key saved on this device." : "No key saved yet.");
}

async function scanImageToJpegBase64(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(file); });
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return { base64: dataUrl.split(",")[1], previewUrl: dataUrl };
}

async function readReceiptWithGemini(base64) {
    const prompt = "Read this receipt photo. It may be in any language (English, Chinese, Malay, or others) and may be rotated. Reply with JSON only, no markdown: "
        + '{"amount": <final total paid as a number>, "currency": "<ISO currency code, e.g. MYR>", '
        + '"date": "<YYYY-MM-DD or null>", "merchant": "<shop name, short>", '
        + '"category": "<one of: ' + scanExpenseCategories.join(", ") + '>"}. '
        + "Use the grand total actually paid (after tax and discounts), not subtotals or cash tendered. "
        + "Ignore watermarks overlaid on the photo when naming the merchant. "
        + "If it is not a receipt or the total is unreadable, reply {\"amount\": null}.";
    const body = JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: base64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json" }
    });
    // Fastest lite model first — reading a receipt is easy work and Bryan
    // rightly said a slow scan loses to typing it himself. Rolling alias
    // behind it so Google retiring a dated model cannot break scanning.
    const models = ["gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.8-flash"];
    let lastError = null;
    let lastErrorDetail = "";
    for (const model of models) {
        const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": getGeminiKey() },
            body: body,
            signal: scanAbortController ? scanAbortController.signal : undefined
        });
        if (response.ok) {
            const data = await response.json();
            const text = data?.candidates?.[0]?.content?.parts?.map(function (part) { return part.text || ""; }).join("") || "";
            const jsonText = text.replace(/```json|```/g, "").trim();
            try {
                return JSON.parse(jsonText);
            } catch (_) {
                const match = jsonText.match(/\{[\s\S]*\}/);
                if (match) return JSON.parse(match[0]);
                const parseError = new Error("unparseable");
                parseError.detail = "AI reply: " + jsonText.slice(0, 80);
                throw parseError;
            }
        }
        lastError = response.status;
        try {
            const detail = await response.json();
            lastErrorDetail = detail?.error?.message || "";
        } catch (_) { lastErrorDetail = ""; }
        if (response.status !== 404) break;
    }
    const error = new Error("gemini-" + lastError);
    error.status = lastError;
    error.detail = lastErrorDetail;
    throw error;
}

function setupAiScan() {
    const modal = document.getElementById("scanModal");
    const fileInput = document.getElementById("scanFileInput");
    if (!modal || !fileInput) return;
    const keyState = document.getElementById("scanKeyState");
    const chooseState = document.getElementById("scanChooseState");
    const readingState = document.getElementById("scanReadingState");
    const cameraInput = document.getElementById("scanCameraInput");
    const showScanState = function (state) {
        keyState.classList.toggle("hidden", state !== "key");
        chooseState.classList.toggle("hidden", state !== "choose");
        readingState.classList.toggle("hidden", state !== "reading");
    };
    const close = function () {
        scanUserCancelled = true;
        if (scanAbortController) scanAbortController.abort();
        modal.classList.add("hidden");
        if (state.activeModal === "scan") state.activeModal = null;
        if (history.state?.expenseTracker && history.state.modal === "scan") history.back();
    };
    syncGeminiKeyStatus();

    // Scan is Bryan-only for now: other users see it marked in
    // development and cannot open it, so nobody taps into a feature
    // that needs a key they do not have. Having a saved key unlocks
    // it; ?scan=dev unlocks key entry on a new device.
    try {
        if (new URLSearchParams(window.location.search).get("scan") === "dev") {
            localStorage.setItem("expense_scan_dev", "1");
        }
    } catch (_) { /* ignore */ }
    const scanEnabled = function () {
        // Signed-in only: guest mode on Bryan's own phone must not inherit
        // the saved key (he caught this testing as guest).
        if (!state.currentUser || state.guestMode) return false;
        try { return Boolean(getGeminiKey() || localStorage.getItem("expense_scan_dev") === "1"); }
        catch (_) { return Boolean(getGeminiKey()); }
    };
    const syncScanAvailability = function () {
        const enabled = scanEnabled();
        document.getElementById("addMenuScanBadge")?.classList.toggle("hidden", enabled);
        document.getElementById("addMenuScan")?.classList.toggle("scan-dev-disabled", !enabled);
        document.querySelector('[data-settings-entry="AI Scan"]')?.classList.toggle("hidden", !enabled);
    };
    syncScanAvailability();
    window.__syncScanAvailability = syncScanAvailability;
    window.__showScanChoose = function () {
        showScanState(getGeminiKey() ? "choose" : "key");
        modal.classList.remove("hidden");
    };

    document.getElementById("geminiKeyForm")?.addEventListener("submit", function (event) {
        event.preventDefault();
        const input = document.getElementById("geminiKeyInput");
        setGeminiKey(input.value.trim());
        input.value = "";
        syncScanAvailability();
        showToast(t(getGeminiKey() ? "Key saved on this device." : "No key saved yet."));
    });

    document.getElementById("addMenuScan")?.addEventListener("click", function () {
        if (!scanEnabled()) {
            showToast(t("AI scanning is in development."));
            return;
        }
        closeAddMenu({ keepHistory: true });
        // Two clear choices (Bryan): shoot now, or pick an existing photo.
        showScanState(getGeminiKey() ? "choose" : "key");
        rememberOverlayReturnState();
        history.pushState(createHistoryState(state.currentPage, "scan"), "", window.location.href);
        state.activeModal = "scan";
        modal.classList.remove("hidden");
        if (!getGeminiKey()) document.getElementById("scanKeyInput")?.focus();
    });

    document.getElementById("scanTakePhoto")?.addEventListener("click", function () {
        cameraInput.value = "";
        cameraInput.click();
    });
    document.getElementById("scanPickGallery")?.addEventListener("click", function () {
        fileInput.value = "";
        fileInput.click();
    });

    document.getElementById("scanKeyForm")?.addEventListener("submit", function (event) {
        event.preventDefault();
        const input = document.getElementById("scanKeyInput");
        if (!input.value.trim()) return;
        setGeminiKey(input.value.trim());
        input.value = "";
        showScanState("choose");
    });

    document.getElementById("closeScanModal")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });

    const onScanFileChosen = async function (input) {
        const file = input.files && input.files[0];
        if (!file) return;
        showScanState("reading");
        document.getElementById("scanStatusText").textContent = t("Reading receipt…");
        rememberOverlayReturnState();
        modal.classList.remove("hidden");
        scanAbortController = new AbortController();
        scanUserCancelled = false;
        const timeout = setTimeout(function () { scanAbortController?.abort(); }, 25000);
        try {
            const image = await scanImageToJpegBase64(file);
            document.getElementById("scanPreview").src = image.previewUrl;
            const result = await readReceiptWithGemini(image.base64);
            const amount = Number(String(result?.amount ?? "").replace(/[^0-9.]/g, ""));
            const hasAmount = Number.isFinite(amount) && amount > 0;
            if (!hasAmount && !result?.merchant) {
                const unreadable = new Error("unreadable");
                unreadable.detail = "AI could not find a total in this photo";
                throw unreadable;
            }
            modal.classList.add("hidden");
            openTransactionModal("expense");
            if (hasAmount) document.getElementById("amountInput").value = amount.toFixed(2);
            const merchant = String(result.merchant || "").trim().slice(0, 60);
            if (merchant) document.getElementById("noteInput").value = merchant;
            if (/^\d{4}-\d{2}-\d{2}$/.test(String(result.date || ""))) {
                document.getElementById("dateInput").value = result.date;
                syncDatePickerButton();
            }
            if (scanExpenseCategories.includes(result.category)) {
                document.getElementById("categoryInput").value = result.category;
                state.selectedSubcategory = "";
                syncCategoryPickerButton();
            }
            const currency = String(result.currency || "").toUpperCase();
            if (currency && currency !== (state.currency || "MYR")
                && converterDefaults.some(function (entry) { return entry[0] === currency; })) {
                txFormCurrency = currency;
                syncTxFormSmallButtons();
                updateTxConvertedPreview();
            }
            showToast(t("Receipt read — check the details, then save."));
        } catch (error) {
            modal.classList.add("hidden");
            if (error?.name === "AbortError") {
                if (!scanUserCancelled) showToast(t("Scan timed out. Check your connection and try again."), true);
                return;
            }
            const base = t(error?.status === 400 || error?.status === 403
                ? "API key rejected. Check the key and try again."
                : "Could not read this receipt. Try a clearer photo.");
            // Show Google's own reason (truncated) so a failure can be
            // diagnosed from a screenshot instead of guessed at.
            const detail = error?.detail ? " (" + String(error.detail).slice(0, 90) + ")"
                : error?.status ? " (error " + error.status + ")" : "";
            showToast(base + detail, true);
        } finally {
            clearTimeout(timeout);
            scanAbortController = null;
        }
    };
    fileInput.addEventListener("change", function () { onScanFileChosen(fileInput); });
    cameraInput?.addEventListener("change", function () { onScanFileChosen(cameraInput); });
}

function setupCurrencyConverter() {
    const amount = document.getElementById("converterAmount");
    const from = document.getElementById("converterFrom");
    const to = document.getElementById("converterTo");
    const swap = document.getElementById("swapCurrenciesButton");
    const picker = document.getElementById("currencyPicker");
    const modal = document.getElementById("converterModal");
    if (!amount || !from || !to || !swap || !modal) return;
    amount.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); amount.blur(); }
    });
    // From defaults to the user's own currency; To defaults to USD
    // (or MYR when the user's currency already is USD).
    const own = normalizeCurrencyCode(state.currency || "MYR");
    if (converterDefaults.some(function (entry) { return entry[0] === own; })) from.value = own;
    to.value = from.value === "USD" ? "MYR" : "USD";
    const close = function () { modal.classList.add("hidden"); document.getElementById("converterOpenButton")?.focus(); };
    document.getElementById("converterOpenButton")?.addEventListener("click", function () {
        rememberOverlayReturnState();
        // Opened from the balance card, so prefill the balance when it
        // is visible; a hidden balance stays hidden.
        const balance = getAllTimeBalance();
        if (state.balanceVisible && balance > 0) amount.value = balance.toFixed(2);
        modal.classList.remove("hidden");
        updateConverterCurrencyCards();
        convertCurrency();
    });
    document.getElementById("closeConverterModal")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    [amount, from, to].forEach(function (input) { input.addEventListener("input", scheduleCurrencyConversion); input.addEventListener("change", scheduleCurrencyConversion); });
    document.querySelectorAll("[data-currency-target]").forEach(function (button) { button.addEventListener("click", function () { openCurrencyPicker(button.dataset.currencyTarget); }); });
    document.getElementById("closeCurrencyPicker")?.addEventListener("click", closeCurrencyPicker);
    picker?.addEventListener("click", function (event) { if (event.target === picker) closeCurrencyPicker(); });
    document.getElementById("currencyPickerList")?.addEventListener("click", function (event) { const option = event.target.closest("[data-currency-code]"); if (option) selectConverterCurrency(option.dataset.currencyCode); });
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (isOverlayVisible("currencyPicker")) closeCurrencyPicker();
        else if (!modal.classList.contains("hidden")) close();
    });
    swap.addEventListener("click", function () { const previous = from.value; from.value = to.value; to.value = previous; updateConverterCurrencyCards(); convertCurrency(); });
    window.addEventListener("online", function () { if (!modal.classList.contains("hidden")) convertCurrency(); });
    updateConverterCurrencyCards();
}

document.addEventListener("DOMContentLoaded", function () { setupDashboardMonthControls(); setupSwipeClickSuppression(); setupSyncStatus(); setupMonthSelector(); updateTodayDateLabel(); scheduleSelectedDateMidnightCheck(); setupBudget(); renderBudgetLanguage(); setupGuestImport(); setupAppearancePersistence(); setupCurrencyConverter(); setupTxSmallButtons(); setupMascot(); setupKeyboardViewport(); setupAddMenu(); setupAnalyzeDayModal(); setupAiScan(); updateDashboardControlsVisibility(); updateAll(); });
onAuthStateChanged(auth, function (user) {
    if (!user) { if (state.unsubscribeBudget) { state.unsubscribeBudget(); state.unsubscribeBudget = null; } state.currentBudget = null; return; }
    loadBudget(); const guestItems = loadGuestTransactions();
    if (guestItems.length) { document.getElementById("guestImportMessage").textContent = "You have " + guestItems.length + " transaction" + (guestItems.length === 1 ? "" : "s") + " saved on this device. Would you like to add them to your account?"; prepareModalSwitch(); rememberOverlayReturnState(); document.getElementById("guestImportModal")?.classList.remove("hidden"); state.activeModal = "guest-import"; document.body.classList.add("modal-open"); }
});

/* Category budgets only. Existing document.amount is untouched. */
function setupBudget() {
    const modal = document.getElementById("budgetModal");
    if (!modal) return;
    let amountDirty = false;
    const close = function () { closeBudgetModal(); };
    const syncForCategory = function () {
        const category = document.getElementById("budgetCategorySelect").value;
        const existing = category ? getCurrentCategoryBudgets()[category] : null;
        if (!amountDirty) {
            document.getElementById("budgetAmountInput").value = existing ? Number(existing).toFixed(2) : "0.00";
        }
        const deleteButton = document.getElementById("deleteCategoryBudgetButton");
        deleteButton.classList.toggle("hidden", !existing);
        deleteButton.setAttribute("aria-label", t("Delete Category Budget"));
        deleteButton.title = t("Delete");
        const hint = document.getElementById("budgetSpentHint");
        if (existing) {
            const spent = Number(getCategorySpending()[category] || 0);
            hint.textContent = formatCurrency(spent) + " / " + formatCurrency(existing) + " · " + Math.round(spent / existing * 100) + "% " + t("used");
            hint.classList.remove("hidden");
        } else {
            hint.classList.add("hidden");
        }
    };
    const open = function () {
        if (state.activeModal === "budget" && !modal.classList.contains("hidden")) return;
        prepareModalSwitch({ nested: state.activeModal === "add-menu" });
        history.pushState(createHistoryState(state.currentPage, "budget"), "", window.location.href);
        amountDirty = false;
        const select = document.getElementById("budgetCategorySelect");
        document.getElementById("budgetModalTitle").textContent = t("Budget");
        document.getElementById("budgetMonthName").textContent = monthLabel();
        document.getElementById("budgetCurrencyPrefix").textContent = (formatCurrency(0).match(/^\S+/) || [state.currency])[0];
        select.innerHTML = '<option value="">' + t("Select category") + '</option>' + getBudgetCategories().map(function (name) { return '<option value="' + escapeHTML(name) + '">' + escapeHTML(getCategoryDisplayName(name)) + '</option>'; }).join("");
        select.value = "";
        select.disabled = false;
        syncBudgetCategoryPickerButton();
        document.getElementById("budgetAmountInput").value = "0.00";
        syncForCategory();
        modal.classList.remove("hidden");
        state.activeModal = "budget";
        document.body.classList.add("modal-open");
        applyLanguage(getLanguage());
    };
    document.getElementById("addMenuBudget")?.addEventListener("click", function () {
        closeAddMenu({ keepHistory: true });
        if (!state.currentUser || state.guestMode) return showToast(t("Sign in to manage budgets"), true);
        open();
    });
    document.getElementById("closeBudgetModal").addEventListener("click", close);
    const amountField = document.getElementById("budgetAmountInput");
    amountField.addEventListener("input", function () {
        amountDirty = true;
        const digits = amountField.value.replace(/\D/g, "").slice(0, 9);
        amountField.value = (Number(digits || 0) / 100).toFixed(2);
        amountField.setSelectionRange(amountField.value.length, amountField.value.length);
    });
    ["focus", "click"].forEach(function (eventName) {
        amountField.addEventListener(eventName, function () {
            requestAnimationFrame(function () {
                amountField.setSelectionRange(amountField.value.length, amountField.value.length);
            });
        });
    });
    document.getElementById("deleteCategoryBudgetButton").addEventListener("click", async function () {
        const category = document.getElementById("budgetCategorySelect").value;
        if (!category || !state.currentUser || state.guestMode) return;
        const button = this;
        button.disabled = true;
        const ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        try {
            await updateDoc(ref, { ["categories." + category]: deleteField(), updatedAt: serverTimestamp() });
            state.skipReturnModal = true;
            close();
            showToast(t("Category budget deleted"));
        } catch (error) {
            console.error("Failed to delete category budget:", error);
            showToast(t("Failed to delete category budget"), true);
        } finally {
            button.disabled = false;
        }
    });
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && state.activeModal === "budget" && !isOverlayVisible("budgetCategoryPickerModal")) close(); });
    setupBudgetCategoryPicker(syncForCategory);
    document.getElementById("budgetForm").addEventListener("submit", async function (event) {
        event.preventDefault();
        const amount = Number(document.getElementById("budgetAmountInput").value);
        const category = document.getElementById("budgetCategorySelect").value;
        if (!category || !getBudgetCategories().includes(category)) return showToast("Please select a category.", true);
        if (!isPositiveAmount(amount)) return showToast("Please enter a valid budget amount.", true);
        if (!state.currentUser || state.guestMode) return showToast("Sign in to manage budgets", true);
        const [year, month] = state.selectedMonth.split("-").map(Number);
        const ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        const payload = { ["categories." + category]: amount, year, month, updatedAt: serverTimestamp() };
        try { if (state.currentBudget) await updateDoc(ref, payload); else await setDoc(ref, { categories: { [category]: amount }, year, month, updatedAt: serverTimestamp() }); state.skipReturnModal = true; close(); showToast("Category budget saved"); }
        catch (error) { console.error("Failed to save category budget:", error); showToast("Failed to save category budget", true); }
    });
}

function syncBudgetCategoryPickerButton() {
    const button = document.getElementById("budgetCategoryPickerButton");
    const select = document.getElementById("budgetCategorySelect");
    if (!button || !select) return;
    const value = select.value;
    const meta = categoryMeta[value];
    const icon = button.querySelector(".category-picker-icon");
    const label = button.querySelector(".category-picker-label");
    if (label) label.textContent = value ? getCategoryDisplayName(value) : t("Select category");
    button.classList.toggle("has-value", Boolean(value));
    button.disabled = select.disabled;
    if (icon) {
        icon.innerHTML = '<i class="fa-solid ' + (meta ? meta.icon : "fa-shapes") + '"></i>';
        icon.style.setProperty("--category-color", meta ? meta.color : "var(--primary)");
    }
}

function setupBudgetCategoryPicker(onPick) {
    let modal = document.getElementById("budgetCategoryPickerModal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "budgetCategoryPickerModal";
        modal.className = "modal category-picker-modal hidden";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.innerHTML = '<div class="modal-card category-picker-card"><div class="modal-header"><div class="category-picker-heading"><h2 id="budgetCategoryPickerTitle">Select category</h2></div><button id="closeBudgetCategoryPicker" class="icon-button" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><div id="budgetCategoryPickerGrid" class="category-picker-grid"></div></div>';
        document.body.appendChild(modal);
    }
    const close = function () { modal.classList.add("hidden"); document.getElementById("budgetCategoryPickerButton")?.focus(); };
    document.getElementById("budgetCategoryPickerButton")?.addEventListener("click", function () {
        if (this.disabled) return;
        rememberOverlayReturnState();
        document.getElementById("budgetCategoryPickerTitle").textContent = t("Select category");
        const grid = document.getElementById("budgetCategoryPickerGrid");
        const current = document.getElementById("budgetCategorySelect")?.value || "";
        grid.innerHTML = "";
        getBudgetCategories().forEach(function (category) {
            const meta = categoryMeta[category] || categoryMeta["Other"];
            const item = document.createElement("button");
            item.type = "button";
            item.className = "category-picker-item" + (current === category ? " selected" : "");
            item.innerHTML = '<span class="category-picker-item-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><span class="category-picker-item-label">' + escapeHTML(getCategoryDisplayName(category)) + "</span>"
                + (current === category ? '<i class="fa-solid fa-circle-check category-picker-check"></i>' : "");
            item.addEventListener("click", function () {
                const select = document.getElementById("budgetCategorySelect");
                if (select) select.value = category;
                syncBudgetCategoryPickerButton();
                if (onPick) onPick();
                close();
            });
            grid.appendChild(item);
        });
        modal.classList.remove("hidden");
    });
    document.getElementById("closeBudgetCategoryPicker")?.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
}

function renderBudgetLanguage() {
    const modal = document.getElementById("budgetModal");
    if (!modal) return;
    const setText = function (selector, key) {
        const element = modal.querySelector(selector);
        if (element) element.textContent = t(key);
    };
    setText('label[for="budgetAmountInput"]', "Amount");
    setText('label[for="budgetCategorySelect"]', "Category");
    setText("#deleteCategoryBudgetButton span", "Delete");
    setText('button[type="submit"] span', "Save Budget");
    const closeButton = modal.querySelector("#closeBudgetModal");
    if (closeButton) closeButton.setAttribute("aria-label", t("Close"));
}

/* Chinese UI strings. Keys are the English source text shown in the app. */
const translations = {
    zh: {
        "(optional)": "（選填）", "+ Add Category Budget": "＋ 新增分類預算", "Accent colors": "主題色彩", "Accent colours": "主題色彩",
        "Account": "帳戶", "Add": "新增", "Add a category budget to track your spending.": "新增分類預算以追蹤支出。",
        "Add a note...": "新增備註…", "Add a note…": "新增備註…",
        "Add an expense to see your category breakdown.": "新增支出後即可查看分類圖表。", "Add Category Budget": "新增分類預算",
        "Add Expense": "新增支出", "Add Income": "新增收入", "Add transaction": "新增交易", "All": "全部",
        "All categories": "所有分類", "Analysis": "分析", "All time": "所有時間", "All types": "所有類型", "Allowance": "津貼", "Amount": "金額",
        "Amount to convert": "換算金額", "Appearance": "外觀", "APPEARANCE": "外觀", "Available balance": "可用餘額",
        "Back": "返回", "Balanced": "平衡", "Bills": "帳單", "Bonus": "獎金", "Budget": "預算", "Budget saved": "預算已儲存",
        "Budgets sync securely across your devices.": "預算會安全同步到你的裝置。", "Build version": "建置版本", "Business": "商業",
        "cached": "快取", "Cached rate": "快取匯率", "Cancel": "取消", "Car Maintenance": "汽車保養", "Category": "分類",
        "CATEGORY BUDGET": "分類預算", "Category budget deleted": "分類預算已刪除", "Category budget saved": "分類預算已儲存",
        "Category Budgets": "分類預算", "CATEGORY BUDGETS": "分類預算",
        "Category budgets must be greater than zero": "分類預算必須大於零", "Category budgets total:": "分類預算總計：",
        "Choose currency": "選擇貨幣", "Choose how the app looks": "選擇應用程式外觀", "Choose source currency": "選擇來源貨幣",
        "Choose target currency": "選擇目標貨幣", "Choose the app language": "選擇應用程式語言", "Chosen": "已選擇", "Close": "關閉",
        "Close currency picker": "關閉貨幣選擇器", "Close navigation": "關閉導覽", "Close transaction details": "關閉交易詳情",
        "Colours saved": "色彩已儲存", "Continue as Guest": "以訪客身分繼續", "Continue with Google": "使用 Google 繼續",
        "CONVERT": "換算", "Converted amount": "換算金額", "Converter": "匯率換算", "Could not load budget": "無法載入預算",
        "Currencies": "貨幣", "Currency": "貨幣", "Currency Converter": "匯率換算",
        "Current primary and secondary colours": "目前的主要與次要色彩", "Customise Colours": "自訂色彩", "Dark": "深色",
        "Dashboard": "儀表板", "Date": "日期", "Delete": "刪除", "Delete Category Budget": "刪除分類預算",
        "Delete transaction": "刪除交易", "Delivery": "外賣", "Dine-in": "堂食", "Takeaway": "打包", "Edit": "編輯",
        "Edit Category Budget": "編輯分類預算", "Edit Total Budget": "編輯總預算", "Edit transaction": "編輯交易",
        "Education": "教育", "Enter a valid budget amount": "請輸入有效的預算金額", "Entertainment": "娛樂",
        "Estimate your conversion with the latest available reference rate.": "使用最新可用參考匯率估算換算結果。",
        "Exchange estimate": "匯率估算", "Expense": "支出", "Expense Analysis": "开销分析", "Expense Breakdown": "支出分類",
        "Expense categories": "支出分類", "View expense categories": "查看支出分類", "Expense Tracker": "記帳管理", "Expenses": "支出",
        "Failed to delete category budget": "刪除分類預算失敗", "Failed to load currencies": "載入貨幣失敗",
        "Failed to load exchange rate": "載入匯率失敗", "Failed to restore transaction": "還原交易失敗",
        "Failed to save budget": "儲存預算失敗", "Failed to save category budget": "儲存分類預算失敗",
        "Failed to save nickname": "儲存暱稱失敗", "Failed to save transaction": "儲存交易失敗",
        "Failed to update transaction": "更新交易失敗",
        "Failed to update transaction. Your changes are still in the form.": "更新交易失敗，變更仍保留在表單中。",
        "Clear all": "清除全部", "Done": "完成", "Filter transactions": "篩選交易", "Filters": "篩選", "Month": "月份", "Filter by category": "依分類篩選", "Filter by date": "依日期篩選", "Filter by selected month": "依選定月份篩選",
        "Filter by type": "依類型篩選", "Food": "餐飲", "From": "從", "Generate colors": "產生色彩", "Gift": "禮物",
        "Good afternoon": "午安", "Good evening": "晚上好", "Good morning": "早安", "Good night": "晚安", "Guest": "訪客",
        "GUEST DATA": "訪客資料", "Guest import failed. Your local data is safe.": "匯入訪客交易失敗，本機資料仍安全保留。",
        "Guest mode": "訪客模式", "Guest transactions imported": "訪客交易已匯入", "Health": "健康", "Healthy": "健康",
        "Hide balance": "隱藏餘額", "Hide filters": "隱藏篩選", "Home": "首頁", "Home Cooking": "自己煮", "Household": "家居",
        "Import": "匯入", "Import guest data?": "匯入訪客資料？", "Income": "收入", "Income Analysis": "收入分析",
        "Income categories": "收入分類", "Language": "語言", "Last 7 days": "最近 7 天", "Last updated": "最後更新",
        "Last updated:": "最後更新：", "Leave blank for no category budget": "留空則不設定分類預算", "Light": "淺色",
        "Loading…": "載入中…", "Log out": "登出", "Logged out": "已登出", "Mobile navigation": "行動導覽",
        "MONTHLY PLAN": "每月規劃", "Next month": "下一月", "Nickname": "暱稱", "Nickname saved": "暱稱已儲存",
        "Nickname saved locally.": "暱稱已儲存在本機。", "No category budgets set": "尚未設定分類預算",
        "No currencies found.": "找不到貨幣。", "No expenses this month": "本月暂无支出", "No income this month": "本月沒有收入",
        "No transactions": "沒有交易", "No transactions for": "沒有符合以下條件的交易",
        "No transactions for this filter": "此篩選條件沒有交易", "No transactions found": "找不到交易", "Not now": "暫不",
        "Note": "備註", "Offline": "離線", "Open expense analysis": "打开开销分析", "Other": "其他", "over budget": "超出預算",
        "Over budget": "超出預算", "Personalise your dashboard palette": "自訂儀表板色彩",
        "Personalize the dashboard gradient": "自訂儀表板色彩", "PLAN": "規劃", "Please enter a valid amount": "請輸入有效金額",
        "Please enter a valid budget amount.": "請輸入有效的預算金額。", "Please login first": "請先登入",
        "Please login to save a budget": "請先登入以儲存預算", "Please select a category": "請選擇分類",
        "Please select a category.": "請選擇分類。", "Please select a date": "請選擇日期", "Preferences": "偏好設定",
        "Previous month": "上一月", "Primary Colour": "主要色彩", "Primary colour tone": "主要色彩明暗",
        "Primary colour wheel. Use arrow keys to adjust hue and saturation.": "主要色彩圓盤。使用方向鍵調整色相與飽和度。",
        "Rate unavailable": "匯率暫不可用", "Ready": "準備完成", "Recent": "最近", "Recent transactions": "最近交易",
        "Reference rate": "參考匯率", "Reference rate only": "僅供參考匯率", "Reference rate:": "參考匯率：",
        "Reference rate: unavailable": "參考匯率：無法取得", "REFERENCE RATES": "參考匯率",
        "Reference rates only. Your bank, card provider, or transfer service may use a different rate.": "僅供參考；銀行、發卡機構或匯款服務的匯率可能不同。",
        "remaining": "剩餘", "Rent": "房租", "Reset Default": "恢復預設", "Salary": "薪資", "Save": "儲存",
        "Save Budget": "儲存預算", "Save Changes": "儲存變更", "Save Colours": "儲存色彩", "Save transaction": "儲存交易",
        "Saving": "儲存中", "Saving…": "儲存中…", "Search": "搜尋", "Search and filter transactions": "搜尋及篩選交易",
        "Search currency": "搜尋貨幣", "Search transaction": "搜尋交易", "Search transactions": "搜尋交易",
        "Secondary Colour": "次要色彩", "Secondary colour tone": "次要色彩明暗",
        "Secondary colour wheel. Use arrow keys to adjust hue and saturation.": "次要色彩圓盤。使用方向鍵調整色相與飽和度。",
        "Select category": "選擇分類", "Select date": "選擇日期", "Select month": "選擇年月", "Selected month": "所選月份",
        "Set a total or category budget": "請設定總預算或分類預算", "Set Budget": "設定預算", "Set Total Budget": "設定總預算",
        "Settings": "設定", "Shopping": "購物", "Show balance": "顯示餘額", "Show or hide balance": "顯示或隱藏餘額",
        "Shown in your Dashboard greeting": "顯示在儀表板問候語中", "Sign in": "登入", "Sign in to manage budgets": "登入以管理預算",
        "Sign in to manage category budgets": "登入以管理分類預算", "Sign in to save a nickname": "登入後才能儲存暱稱",
        "Swap currencies": "交換貨幣", "Sync failed": "同步失敗", "Synced": "已同步", "Theme": "主題", "this filter": "此篩選條件",
        "This month": "本月", "To": "至", "Today": "今天", "Tools": "工具", "Total Balance": "總餘額", "Total Expenses": "总支出",
        "Total Income": "總收入", "Total Monthly Budget": "每月總預算", "Transaction": "交易", "Transaction added": "交易已新增",
        "Transaction deleted": "交易已刪除", "Transaction form is unavailable. Please reopen it.": "交易表單暫時無法使用，請重新開啟。",
        "Transaction restored": "交易已還原", "Transaction saved": "交易已儲存",
        "Transaction saved and will sync when you reconnect": "交易已儲存，重新連線後會同步",
        "Transaction saved offline and will sync when you reconnect": "交易已離線儲存，重新連線後會同步",
        "Transaction updated": "交易已更新", "Transactions": "交易", "Transport": "交通", "Type": "類型", "Undo": "復原",
        "Updated": "更新於", "Updated —": "更新於 —", "Use a nickname of 1–40 characters": "暱稱長度須為 1 至 40 個字元",
        "used": "已使用", "Used for all transaction totals": "用於所有交易總計", "View all": "查看全部", "View transaction": "查看交易",
        "Welcome": "歡迎", "Yesterday": "昨天", "You have transactions saved on this device.": "此裝置上有已儲存的交易。",
        "Your nickname": "你的暱稱",
        "Scan Receipt": "掃描收據", "AI Scan": "AI 掃描", "Gemini API key": "Gemini API key",
        "For scanning receipts with AI. Stored only on this device.": "用 AI 掃描收據。只儲存在這台裝置。",
        "Paste your API key": "貼上你的 API key", "Get a free key": "取得免費 key",
        "Get a free key from Google AI Studio": "去 Google AI Studio 取得免費 key",
        "Save & Scan": "儲存並掃描", "Reading receipt…": "正在讀取收據…",
        "AI scanning uses Google Gemini with your own free API key. The key is stored only on this device, and the photo goes straight from your phone to Google.": "AI 掃描使用 Google Gemini 和你自己的免費 API key。Key 只儲存在這台裝置，照片從你的手機直接傳給 Google。",
        "Key saved on this device.": "Key 已儲存在這台裝置。", "No key saved yet.": "尚未儲存 key。",
        "Could not read this receipt. Try a clearer photo.": "讀不到這張收據，試試更清楚的照片。",
        "API key rejected. Check the key and try again.": "API key 被拒絕，檢查 key 後再試。",
        "Receipt read — check the details, then save.": "收據讀好了，檢查內容後保存。",
        "Take Photo": "直接拍照", "Choose from Gallery": "從圖庫選擇",
        "Scan timed out. Check your connection and try again.": "掃描逾時，檢查網絡後再試。",
        "In development": "開發中", "AI scanning is in development.": "AI 掃描開發中，敬請期待。",
        "Switch account": "切換帳號", "Sign in with Google": "用 Google 登入",
        "Could not switch account. Try again.": "切換帳號失敗，再試一次。"
    }
};

function getLanguage() { return localStorage.getItem("expense_language") === "zh" ? "zh" : "en"; }
function getLocale() { return getLanguage() === "zh" ? "zh-Hans-MY" : "en-GB"; }
function t(value) {
    if (getLanguage() !== "zh" || typeof value !== "string") return value;
    return translations.zh[value] || value;
}

function getCategoryDisplayName(category, language = getLanguage()) {
    const value = String(category || "Other");
    return language === "zh" ? (translations.zh[value] || value) : value;
}

function applyLanguage(language) {
    localStorage.setItem("expense_language", language === "zh" ? "zh" : "en");
    updateAll(); updateMonthUI(); refreshTransactionFilterLanguage(); refreshNicknameLanguage(); updateTodayDateLabel();
    const modalTitle = document.querySelector("#transactionModal:not(.hidden) h2"); if (modalTitle) modalTitle.textContent = getTransactionModalTitle();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) { const raw = node.__sourceText || node.nodeValue; node.__sourceText = raw; const trimmed = raw.trim(), translated = t(trimmed); node.nodeValue = raw.replace(trimmed, translated); });
    document.querySelectorAll("[placeholder],[aria-label]").forEach(function (element) { ["placeholder", "aria-label"].forEach(function (attribute) { const key = "i18n" + attribute.replace(/-([a-z])/g, function (_, letter) { return letter.toUpperCase(); }), value = element.dataset[key] || element.getAttribute(attribute); if (value) { element.dataset[key] = value; element.setAttribute(attribute, t(value)); } }); });
    renderBudgetLanguage();
    updateMonthUI();
    syncSettingsPickerButtons();
}
