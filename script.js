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
            if (state.activeModal === "expense-category") { closeExpenseCategory(); return; }
            if (state.activeModal === "expense-analysis") { closeExpenseAnalysis(); return; }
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
    transactionMonth: getMonthKey(new Date()),
    analysisType: "expense",
    selectedDate: getDateKey(new Date()),
    followingToday: true,
    currentBudget: null,
    unsubscribeBudget: null,
    spendingChart: null,
    dashboardReady: false,
    dashboardUid: null,
    dashboardSignature: null,
    dashboardSpendingSignature: null,
    dashboardRenderCounts: { amount: 0, chartCreate: 0, chartUpdate: 0, empty: 0 },
    syncStatus: navigator.onLine ? "synced" : "offline",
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

    console.log("Expense Tracker JS started");

    setupLogin();
    setupGuestLogin();
    setupNavigation();
    setupTransactionModal();
    setupTransactionView();
    setupSplashScreen();
    setupHistoryNavigation();
    setupExpenseAnalysis();
    setupQuickActions();
    setupFilters();
    setupSettings();
    setupNativeShell();

    loadLocalSettings();
    document.body.classList.add("dashboard-active");
    scheduleGreetingBoundaryCheck();
    updateAll();
    applyLanguage(getLanguage());
    scheduleDashboardLayoutAssertion();
    window.addEventListener("resize", scheduleDashboardLayoutAssertion, { passive: true });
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

        console.log("User signed in:", user);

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

        console.log("No user signed in.");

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

    console.log("LOGIN BUTTON:", loginButton);

    if (!loginButton) {
        console.error("loginButton not found");
        return;
    }

    loginButton.addEventListener("click", async function () {

        console.log("GOOGLE BUTTON CLICKED");

        try {

            console.log("Opening Google popup...");

            const result =
                await signInWithNativeGoogle() ||
                await signInWithPopup(
                    auth,
                    googleProvider
                );

            console.log(
                "GOOGLE LOGIN SUCCESS:",
                result.user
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

            console.log("Guest mode");

            state.guestMode = true;
            state.currentUser = null;
            state.transactions = loadGuestTransactions();
            state.transactionsLoaded = true;
            state.dashboardUid = "guest";
            state.dashboardReady = true;
            state.dashboardSignature = null;
            state.dashboardSpendingSignature = null;

            completeStartup("app");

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

    const transactionData = {
        type: state.currentType,
        amount: amount,
        category: category,
        subcategory: category === "Food" ? (state.selectedSubcategory || "") : "",
        date: date,
        note: note
    };

    setTransactionSubmitting(true);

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

            resetTransactionForm();
            closeTransactionModal();
            updateAll();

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

function setupSwipeNavigation() {
    const pageOrder = ["dashboard", "analyze", "transactions", "settings"];
    let startX = 0, startY = 0, startTime = 0, tracking = false, dragging = false, startPage = null;
    let currentEl = null, neighborEl = null, neighborPage = null, lastDx = 0, direction = 0;
    let overlay = null, track = null, placeholders = [];
    function restore() {
        placeholders.forEach(function (item) {
            item.el.classList.remove("swipe-neighbor", "swipe-dragging");
            item.el.removeAttribute("style");
            item.marker.parentNode?.insertBefore(item.el, item.marker);
            item.marker.remove();
        });
        placeholders = [];
        overlay?.remove(); overlay = track = null;
        currentEl = neighborEl = neighborPage = null; dragging = false; direction = 0;
    }
    function buildOverlay(dx) {
        const index = pageOrder.indexOf(startPage);
        direction = dx < 0 ? 1 : -1;
        neighborPage = pageOrder[index + direction];
        if (!neighborPage) return false;
        neighborEl = document.getElementById(neighborPage + "Page");
        if (!neighborEl || !currentEl) return false;
        const bg = document.body.classList.contains("dark") ? "#19191d" : "#f5f5f7";
        overlay = document.createElement("div");
        overlay.style.cssText = "position:fixed;inset:0;z-index:900;overflow:hidden;background:" + bg;
        track = document.createElement("div");
        track.style.cssText = "display:flex;width:200vw;height:100dvh;will-change:transform";
        overlay.appendChild(track);
        const ordered = direction > 0 ? [currentEl, neighborEl] : [neighborEl, currentEl];
        ordered.forEach(function (el) {
            const marker = document.createComment("swipe-placeholder");
            el.parentNode.insertBefore(marker, el);
            placeholders.push({ el: el, marker: marker });
            el.classList.add("swipe-neighbor");
            el.style.cssText = "display:" + (el.id === "analyzePage" || el.id === "dashboardPage" || el.id === "transactionsPage" ? "flex" : "block") + ";flex-direction:column;position:static;width:100vw;height:100dvh;flex:0 0 100vw;box-sizing:border-box;padding:18px 16px 110px;margin:0;overflow:hidden;background:" + bg + ";opacity:1;animation:none";
            track.appendChild(el);
        });
        document.body.appendChild(overlay);
        return true;
    }
    function trackX(dx) {
        const base = direction > 0 ? 0 : -window.innerWidth;
        return base + dx;
    }
    document.addEventListener("touchstart", function (event) {
        tracking = false; dragging = false;
        if (event.touches.length !== 1) return;
        if (state.activeModal || document.body.classList.contains("modal-open")) return;
        if (document.querySelector('[role="dialog"]:not(.hidden)')) return;
        if (document.getElementById("sidebar")?.classList.contains("open")) return;
        if (!pageOrder.includes(state.currentPage)) return;
        const target = event.target;
        if (target.closest("input, textarea, select, canvas, [data-no-swipe], [data-no-page-swipe], #dashboardMonthHeader, .mobile-floating-nav")) return;
        const touch = event.touches[0];
        if (touch.clientX < 28 || touch.clientX > window.innerWidth - 28) return;
        startX = touch.clientX; startY = touch.clientY; startTime = Date.now(); startPage = state.currentPage; lastDx = 0;
        currentEl = document.getElementById(startPage + "Page");
        tracking = Boolean(currentEl);
    }, { passive: true });
    document.addEventListener("touchmove", function (event) {
        if (!tracking || event.touches.length !== 1) return;
        const touch = event.touches[0];
        const dx = touch.clientX - startX, dy = touch.clientY - startY;
        if (!dragging) {
            if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
            if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
            if (!buildOverlay(dx)) { tracking = false; return; }
            dragging = true;
        }
        if (event.cancelable) event.preventDefault();
        lastDx = dx;
        track.style.transform = "translateX(" + trackX(dx) + "px)";
    }, { passive: false });
    function finish() {
        if (!tracking) return;
        tracking = false;
        if (!dragging || !track) { restore(); return; }
        const dx = lastDx, width = window.innerWidth;
        const velocity = Math.abs(dx) / Math.max(1, Date.now() - startTime);
        const commit = Math.abs(dx) > width * 0.28 || (Math.abs(dx) > 45 && velocity > 0.45);
        const targetPage = neighborPage;
        track.style.transition = "transform .24s ease-out";
        const finalX = commit ? (direction > 0 ? -width : 0) : trackX(0);
        track.style.transform = "translateX(" + finalX + "px)";
        setTimeout(function () {
            const targetEl = targetPage ? document.getElementById(targetPage + "Page") : null;
            if (commit && targetPage && state.currentPage === startPage) {
                targetEl?.classList.add("no-page-enter");
                restore();
                navigateToPage(targetPage);
                requestAnimationFrame(function () { targetEl?.classList.remove("no-page-enter"); });
            } else {
                restore();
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
    const ids = ["dashboardMonthModal", "colourModal", "expenseAnalysisModal", "expenseCategoryModal", "transactionModal", "transactionViewModal", "budgetModal", "guestImportModal", "categoryPickerModal", "datePickerModal", "recentModal", "filterCategoryModal", "filterMonthModal", "budgetCategoryPickerModal", "settingsPickerModal", "settingsSectionModal", "currencyPicker", "addMenuModal"];
    const visible = id => {
        const element = document.getElementById(id);
        return element && !element.classList.contains("hidden");
    };
    const wasOpen = Boolean(state.activeModal || ids.some(visible));
    if (visible("transactionModal")) hideTransactionModal({ discard: true });
    if (visible("budgetModal")) hideBudgetModal({ discard: true });
    if (visible("colourModal")) hideAppearanceModal();
    ids.forEach(id => document.getElementById(id)?.classList.add("hidden"));
    const analysis = document.getElementById("expenseAnalysisModal");
    if (analysis) analysis.inert = false;
    const category = document.getElementById("expenseCategoryModal");
    if (category) delete category.dataset.category;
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
    if (isOverlayVisible("addMenuModal")) {
        document.getElementById("addMenuModal").classList.add("hidden");
        return true;
    }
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


    const pageOrder = ["dashboard", "transactions", "analyze", "budget", "converter", "settings"];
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
    scheduleDashboardLayoutAssertion();

}

/* Development-only layout guard; remove when mobile viewport coverage is automated. */
function scheduleDashboardLayoutAssertion() {
    window.requestAnimationFrame(function () {
        const viewportWidth = window.innerWidth;
        const app = document.getElementById("app");
        if (state.currentPage !== "dashboard" || viewportWidth < 360 || viewportWidth > 430 || app?.classList.contains("hidden")) return;
        const minimumWidth = viewportWidth - 40;
        [".topbar", "#dashboardPage .balance-card", "#dashboardPage .dashboard-spending-card"].forEach(function (selector) {
            const element = document.querySelector(selector);
            if (!element) return;
            const rect = element.getBoundingClientRect();
            console.assert(
                rect.width >= minimumWidth && rect.left <= 20 && rect.right >= viewportWidth - 20,
                "Dashboard mobile layout assertion failed: " + selector,
                { viewportWidth: viewportWidth, minimumWidth: minimumWidth, left: rect.left, right: rect.right, width: rect.width }
            );
        });
    });
}


function setupMobileBackNavigation() {

    document
        .querySelectorAll("[data-back]")
        .forEach(function (button) {

            button.addEventListener(
                "click",
                function () {

                    if (state.currentPage !== "dashboard") {
                        history.back();
                    }

                }
            );

        });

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

function setupTransactionModalViewport(modal) {
    const syncViewport = function () {
        if (modal.classList.contains("hidden")) return;
        const viewport = window.visualViewport;
        const viewportHeight = Math.round(viewport ? viewport.height : window.innerHeight);
        const viewportTop = Math.round(viewport ? viewport.offsetTop : 0);
        modal.style.setProperty("--transaction-modal-viewport-height", viewportHeight + "px");
        modal.style.setProperty("--transaction-modal-viewport-top", viewportTop + "px");
        modal.classList.toggle("keyboard-open", Boolean(viewport && viewport.height < window.innerHeight - 120));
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
    modal.style.removeProperty("--transaction-modal-viewport-height");
    modal.style.removeProperty("--transaction-modal-viewport-top");
}


function openTransactionModal(type, transaction = null) {

    const modal = document.getElementById("transactionModal");
    if (state.activeModal === "transaction" && modal && !modal.classList.contains("hidden") && state.currentType === type && state.editingTransactionId === (transaction?.id || null)) return;

    prepareModalSwitch({ nested: state.activeModal === "view" });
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
        amount.value = transaction ? transaction.amount : "";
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

    if (entry.modal === "expense-category") {
        showExpenseAnalysis({ fromHistory: true, type: entry.analysisType });
        showExpenseCategory(entry.category, { fromHistory: true });
        return;
    }

    if (entry.modal === "expense-analysis") {
        hideExpenseCategory();
        showExpenseAnalysis({ fromHistory: true, type: entry.analysisType });
        return;
    }

    hideTransactionModal();
    hideTransactionView();
    hideBudgetModal();
    hideAppearanceModal();
    hideExpenseAnalysis();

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
    document.getElementById("datePickerPrev")?.addEventListener("click", function () {
        datePickerViewMonth -= 1;
        if (datePickerViewMonth < 0) { datePickerViewMonth = 11; datePickerViewYear -= 1; }
        renderDatePicker();
    });
    document.getElementById("datePickerNext")?.addEventListener("click", function () {
        datePickerViewMonth += 1;
        if (datePickerViewMonth > 11) { datePickerViewMonth = 0; datePickerViewYear += 1; }
        renderDatePicker();
    });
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
    const form = document.getElementById("transactionForm");
    if (form) form.reset();
    setTransactionType("expense");
}


/* =========================================================
   CALCULATIONS
========================================================= */

function getAllTransactionsIncomeLegacy() {

    return state.transactions
        .filter(function (transaction) {

            return (
                transaction.type ===
                "income"
            );

        })
        .reduce(function (
            total,
            transaction
        ) {

            return (
                total +
                Number(
                    transaction.amount
                )
            );

        }, 0);

}


function getAllTransactionsExpensesLegacy() {

    return state.transactions
        .filter(function (transaction) {

            return (
                transaction.type ===
                "expense"
            );

        })
        .reduce(function (
            total,
            transaction
        ) {

            return (
                total +
                Number(
                    transaction.amount
                )
            );

        }, 0);

}


function getAllTransactionsBalanceLegacy() {

    return (
        getAllTransactionsIncomeLegacy() -
        getAllTransactionsExpensesLegacy()
    );

}


/* =========================================================
   DASHBOARD
========================================================= */

function updateDashboardLegacy() {

    const income =
        getAllTransactionsIncomeLegacy();

    const expenses =
        getAllTransactionsExpensesLegacy();

    const balance =
        getAllTransactionsBalanceLegacy();


    setMoney(
        "balanceAmount",
        balance
    );

    setMoney(
        "incomeAmount",
        income
    );

    setMoney(
        "expenseAmount",
        expenses
    );


    const status =
        document.getElementById(
            "balanceStatus"
        );


    if (status) {

        if (balance > 0) {

            status.textContent =
                "Healthy";

        } else if (balance === 0) {

            status.textContent =
                "Balanced";

        } else {

            status.textContent =
                "Over budget";

        }

    }


    renderRecentTransactionsLegacy();

}


function setMoney(id, amount) {

    const element =
        document.getElementById(id);


    if (!element) {
        return;
    }


    if (
        !state.balanceVisible &&
        id === "balanceAmount"
    ) {

        element.textContent =
            "RM •••••";

        return;

    }


    element.textContent =
        formatCurrency(amount);

}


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

function renderRecentTransactionsLegacy() {

    const container =
        document.getElementById(
            "recentTransactions"
        );


    if (!container) {
        return;
    }


    container.innerHTML = "";


    if (
        state.transactions.length === 0
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">
                    <i class="fa-solid fa-receipt"></i>
                </div>

                <h4>No transactions yet</h4>

                <p>
                    Add your first transaction
                    to get started.
                </p>

                <button
                    class="primary-button"
                    id="recentEmptyAdd"
                    type="button"
                >
                    <i class="fa-solid fa-plus"></i>
                    Add transaction
                </button>
            </div>
        `;


        const button =
            document.getElementById(
                "recentEmptyAdd"
            );


        if (button) {

            button.addEventListener(
                "click",
                function () {

                    openTransactionModal(
                        "expense"
                    );

                }
            );

        }


        return;

    }


    state.transactions
        .slice(0, 5)
        .forEach(function (transaction) {

            container.appendChild(
                createTransactionElement(
                    transaction
                )
            );

        });

}


function createTransactionElement(
    transaction
) {

    const item =
        document.createElement(
            "div"
        );


    item.className =
        "transaction-item";


    const icon =
        transaction.type === "income"
            ? "fa-arrow-down"
            : transaction.category === "Car Maintenance"
                ? "fa-screwdriver-wrench"
                : "fa-arrow-up";


    const sign =
        transaction.type === "income"
            ? "+"
            : "-";


    const amountClass =
        transaction.type === "income"
            ? "income"
            : "expense";


    item.innerHTML = `
        <div class="transaction-icon ${amountClass}">
            <i class="fa-solid ${icon}"></i>
        </div>

        <div class="transaction-info">
            <strong>
                ${escapeHTML(
                    transaction.category
                )}
            </strong>

            <span>
                ${escapeHTML(
                    transaction.note ||
                    transaction.date
                )}
            </span>
        </div>

        <div class="transaction-amount ${amountClass}">
            ${sign}${formatCurrency(
                transaction.amount
            )}
        </div>
    `;

    item.addEventListener("click", function () {
        openTransactionView(transaction);
    });


    return item;

}


/* =========================================================
   TRANSACTIONS PAGE
========================================================= */

function renderAllTransactionsLegacy() {

    const container =
        document.getElementById(
            "allTransactions"
        );


    if (!container) {
        return;
    }


    const searchElement =
        document.getElementById(
            "searchInput"
        );

    const typeElement =
        document.getElementById(
            "typeFilter"
        );

    const categoryElement =
        document.getElementById(
            "categoryFilter"
        );

    const dateElement =
        document.getElementById(
            "dateFilter"
        );


    const search =
        searchElement
            ? searchElement.value
                .toLowerCase()
            : "";


    const type =
        typeElement
            ? typeElement.value
            : "all";


    const category =
        categoryElement
            ? categoryElement.value
            : "all";


    const dateFilter =
        dateElement
            ? dateElement.value
            : "all";


    const filtered =
        state.transactions.filter(
            function (transaction) {

                const categoryText =
                    String(
                        transaction.category ||
                        ""
                    ).toLowerCase();

                const noteText =
                    String(
                        transaction.note ||
                        ""
                    ).toLowerCase();


                const matchesSearch =
                    categoryText.includes(
                        search
                    ) ||
                    noteText.includes(
                        search
                    );


                const matchesType =
                    type === "all" ||
                    transaction.type === type;


                const matchesCategory =
                    category === "all" ||
                    transaction.category ===
                    category;


                let matchesDate = true;


                if (
                    dateFilter !== "all"
                ) {

                    const transactionDate =
                        new Date(
                            transaction.date +
                            "T00:00:00"
                        );

                    const today =
                        new Date();


                    if (
                        dateFilter === "today"
                    ) {

                        matchesDate =
                            transactionDate
                                .toDateString() ===
                            today.toDateString();

                    }


                    if (
                        dateFilter === "week"
                    ) {

                        const weekAgo =
                            new Date();

                        weekAgo.setDate(
                            today.getDate() -
                            7
                        );

                        matchesDate =
                            transactionDate >=
                            weekAgo;

                    }


                    if (
                        dateFilter === "month"
                    ) {

                        matchesDate =
                            transactionDate
                                .getMonth() ===
                            today.getMonth() &&
                            transactionDate
                                .getFullYear() ===
                            today.getFullYear();

                    }

                }


                return (
                    matchesSearch &&
                    matchesType &&
                    matchesCategory &&
                    matchesDate
                );

            }
        );


    container.innerHTML = "";


    if (
        filtered.length === 0
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">
                    <i class="fa-solid fa-receipt"></i>
                </div>

                <h4>No transactions found</h4>
            </div>
        `;

        return;

    }


    filtered.forEach(
        function (transaction) {

            const element =
                createTransactionElement(
                    transaction
                );


            const deleteButton =
                document.createElement(
                    "button"
                );


            deleteButton.className =
                "icon-button transaction-delete";

            deleteButton.type =
                "button";

            deleteButton.innerHTML =
                '<i class="fa-solid fa-trash"></i>';

            deleteButton.setAttribute(
                "aria-label",
                "Delete transaction"
            );


            deleteButton.addEventListener(
                "click",
                function (event) {

                    event.stopPropagation();

                    deleteTransaction(
                        transaction.id
                    );

                }
            );


            element.appendChild(
                deleteButton
            );


            container.appendChild(
                element
            );

        }
    );

}


/* =========================================================
   FILTERS
========================================================= */

function setupFilters() {

    [
        "searchInput",
        "typeFilter",
        "categoryFilter",
        "selectedMonthInput"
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


    updateCategoryFilter();

    setupTransactionFilterUI();

}


let filterMonthViewYear = null;

function syncTransactionFilterUI(resultCount) {
    const type = document.getElementById("typeFilter")?.value || "all";
    const category = document.getElementById("categoryFilter")?.value || "all";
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
    const count = document.getElementById("txResultCount");
    if (count && typeof resultCount === "number") {
        count.textContent = getLanguage() === "zh" ? resultCount + " 筆" : resultCount + (resultCount === 1 ? " result" : " results");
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
    }
}

function setTransactionTypeFilter(value) {
    const select = document.getElementById("typeFilter");
    if (select) { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }
}
function setTransactionCategoryFilter(value) {
    const select = document.getElementById("categoryFilter");
    if (select) { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }
}

function renderFilterCategoryPicker() {
    const grid = document.getElementById("filterCategoryGrid");
    if (!grid) return;
    document.getElementById("filterCategoryTitle").textContent = t("All categories");
    const current = document.getElementById("categoryFilter")?.value || "all";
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
            document.getElementById("selectedMonthInput").value = key;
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
    document.getElementById("filterMonthPrevYear")?.addEventListener("click", function () { filterMonthViewYear -= 1; renderFilterMonthPicker(); });
    document.getElementById("filterMonthNextYear")?.addEventListener("click", function () { filterMonthViewYear += 1; renderFilterMonthPicker(); });
    document.getElementById("filterMonthThisMonth")?.addEventListener("click", function () {
        state.transactionMonth = getMonthKey(new Date());
        document.getElementById("selectedMonthInput").value = state.transactionMonth;
        monthModal?.classList.add("hidden");
        renderAllTransactions();
    });
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (categoryModal && !categoryModal.classList.contains("hidden")) categoryModal.classList.add("hidden");
        if (monthModal && !monthModal.classList.contains("hidden")) monthModal.classList.add("hidden");
    });
    syncTransactionFilterUI();
}

function updateCategoryFilter() {

    const select =
        document.getElementById(
            "categoryFilter"
        );


    if (!select) {
        return;
    }


    const current =
        select.value || "all";


    const allCategories = [
        ...categories.expense,
        ...categories.income
    ];


    const unique = [
        ...new Set(
            allCategories
        )
    ];


    select.innerHTML = '<option value="all">' + t("All categories") + '</option>';


    unique.forEach(
        function (category) {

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

        }
    );


    select.value =
        current;

}

function refreshTransactionFilterLanguage() {
    const searchInput = document.getElementById("searchInput");
    if (searchInput) searchInput.placeholder = t("Search transactions");
    syncTransactionFilterUI();
}


/* =========================================================
   ANALYTICS
========================================================= */

function updateAnalyticsLegacy() {

    const income =
        getAllTransactionsIncomeLegacy();

    const expenses =
        getAllTransactionsExpensesLegacy();

    const savings =
        income - expenses;


    setMoney(
        "analyticsIncome",
        income
    );

    setMoney(
        "analyticsExpenses",
        expenses
    );

    setMoney(
        "analyticsSavings",
        savings
    );


    const count =
        document.getElementById(
            "analyticsCount"
        );


    if (count) {

        count.textContent =
            state.transactions.length;

    }


    renderCategoryChart();

}


function renderCategoryChart() {

    const container =
        document.getElementById(
            "categoryChart"
        );


    if (!container) {
        return;
    }


    const expenses =
        state.transactions.filter(
            function (transaction) {

                return (
                    transaction.type ===
                    "expense"
                );

            }
        );


    if (
        expenses.length === 0
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <p>
                    Add transactions to see
                    your spending breakdown.
                </p>
            </div>
        `;

        return;

    }


    const totals = {};


    expenses.forEach(
        function (transaction) {

            if (
                !totals[
                    transaction.category
                ]
            ) {

                totals[
                    transaction.category
                ] = 0;

            }


            totals[
                transaction.category
            ] += Number(
                transaction.amount
            );

        }
    );


    const total =
        Object.values(totals)
            .reduce(
                function (
                    sum,
                    value
                ) {

                    return sum + value;

                },
                0
            );


    container.innerHTML = "";


    Object.entries(totals)
        .sort(
            function (a, b) {

                return b[1] - a[1];

            }
        )
        .forEach(
            function (
                [category, amount]
            ) {

                const percentage =
                    total === 0
                        ? 0
                        : (
                            amount /
                            total
                        ) * 100;


                const row =
                    document.createElement(
                        "div"
                    );


                row.className =
                    "category-row";


                row.innerHTML = `
                    <div class="category-row-top">
                        <strong>
                            ${escapeHTML(
                                category
                            )}
                        </strong>

                        <span>
                            ${formatCurrency(
                                amount
                            )}
                        </span>
                    </div>

                    <div class="category-bar">
                        <div
                            class="category-bar-fill"
                            style="width:${percentage}%"
                        ></div>
                    </div>
                `;


                container.appendChild(
                    row
                );

            }
        );

}


/* =========================================================
   SETTINGS
========================================================= */

function syncSettingsPickerButtons() {
    const currency = document.getElementById("currencySelect");
    const currencyLabel = document.querySelector("#currencyPickerButton span");
    if (currency && currencyLabel) currencyLabel.textContent = currency.options[currency.selectedIndex]?.textContent || currency.value;
    const language = document.getElementById("languageSelect");
    const languageLabel = document.querySelector("#languagePickerButton span");
    if (language && languageLabel) languageLabel.textContent = language.options[language.selectedIndex]?.textContent || language.value;
}

function setupSettingsPickers() {
    const modal = document.getElementById("settingsPickerModal");
    if (!modal) return;
    const close = function () { modal.classList.add("hidden"); };
    const openPicker = function (selectId, title) {
        const select = document.getElementById(selectId);
        if (!select) return;
        rememberOverlayReturnState();
        document.getElementById("settingsPickerTitle").textContent = t(title);
        const list = document.getElementById("settingsPickerList");
        list.innerHTML = "";
        Array.from(select.options).forEach(function (option) {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "settings-picker-item" + (option.value === select.value ? " selected" : "");
            item.innerHTML = "<span>" + escapeHTML(option.textContent) + "</span>" + (option.value === select.value ? '<i class="fa-solid fa-circle-check"></i>' : "");
            item.addEventListener("click", function () {
                select.value = option.value;
                select.dispatchEvent(new Event("change", { bubbles: true }));
                syncSettingsPickerButtons();
                close();
            });
            list.appendChild(item);
        });
        modal.classList.remove("hidden");
    };
    document.getElementById("currencyPickerButton")?.addEventListener("click", function () { openPicker("currencySelect", "Currency"); });
    document.getElementById("languagePickerButton")?.addEventListener("click", function () { openPicker("languageSelect", "Language"); });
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
    if (sections.length < 3) return;
    const holder = document.createElement("div");
    holder.className = "hidden";
    holder.id = "settingsSectionHolder";
    page.appendChild(holder);
    sections.forEach(function (section) { holder.appendChild(section); });
    const menu = document.createElement("div");
    menu.className = "settings-card settings-menu-card";
    menu.id = "settingsMenuCard";
    const entries = [
        { title: "Tools", icon: "fa-screwdriver-wrench", color: "#F97316", section: sections[0] },
        { title: "Preferences", icon: "fa-sliders", color: "#3B82F6", section: sections[1] },
        { title: "Appearance", icon: "fa-palette", color: "#EC4899", section: sections[2] }
    ];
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


    const language =
        document.getElementById(
            "languageSelect"
        );


    if (language) {

        language.addEventListener(
            "change",
            function () {

                localStorage.setItem(
                    "expense_language",
                    language.value
                );
                applyLanguage(language.value);


                showToast(
                    language.value === "zh"
                        ? "语言已更新"
                        : "Language updated"
                );

            }
        );

    }


    const currency =
        document.getElementById(
            "currencySelect"
        );


    if (currency) {

        currency.addEventListener(
            "change",
            function () {

                state.currency =
                    currency.value;


                localStorage.setItem(
                    "expense_currency",
                    state.currency
                );


                updateAll();


                showToast(
                    "Currency updated"
                );

            }
        );

    }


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

function loadLocalSettingsLegacy() {

    const currency =
        localStorage.getItem(
            "expense_currency"
        );


    if (currency) {

        state.currency =
            currency;


        const select =
            document.getElementById(
                "currencySelect"
            );


        if (select) {
            select.value =
                currency;
        }

    }


    const theme =
        localStorage.getItem(
            "expense_theme"
        );


    if (theme) {

        applyTheme(theme);


        document
            .querySelectorAll(
                "[data-theme]"
            )
            .forEach(
                function (button) {

                    button.classList.toggle(
                        "active",
                        button.dataset.theme ===
                        theme
                    );

                }
            );

    }

}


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

    updateAnalytics();

    updateCategoryFilter();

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
    renderExpenseAnalysis();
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
    state.syncStatus = resolvedStatus;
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

function getIncome() {
    return getSelectedMonthTransactions().filter(function (item) { return item.type === "income"; })
        .reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
}

function getExpenses() {
    return getSelectedMonthTransactions().filter(function (item) { return item.type === "expense"; })
        .reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
}

function getAllTimeBalance() {
    return state.transactions.reduce(function (balance, item) {
        const amount = Number(item.amount || 0);
        if (!Number.isFinite(amount)) return balance;
        return item.type === "income" ? balance + amount : item.type === "expense" ? balance - amount : balance;
    }, 0);
}

function updateMonthUI() {
    const input = document.getElementById("selectedMonthInput");
    if (input) input.value = state.transactionMonth;
    const label = document.getElementById("dashboardMonthLabel");
    if (label) label.textContent = monthLabel().toLocaleUpperCase(getLocale());
    const picker = document.getElementById("dashboardMonthInput");
    if (picker) picker.value = state.selectedMonth;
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


function setupBreakdownMonthSwipe() {
    const card = document.querySelector(".dashboard-spending-card");
    const header = document.getElementById("dashboardMonthHeader");
    if (!card || !header) return;
    let startX = 0, startY = 0, tracking = false, dragging = false, lastDx = 0;
    header.addEventListener("touchstart", function (event) {
        tracking = false; dragging = false; lastDx = 0;
        if (event.touches.length !== 1 || state.currentPage !== "dashboard") return;
        if (event.target.closest("button")) return;
        startX = event.touches[0].clientX; startY = event.touches[0].clientY;
        tracking = true;
    }, { passive: true });
    header.addEventListener("touchmove", function (event) {
        if (!tracking || event.touches.length !== 1) return;
        const dx = event.touches[0].clientX - startX, dy = event.touches[0].clientY - startY;
        if (!dragging) {
            if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
            if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
            dragging = true;
            card.style.transition = "none";
        }
        if (event.cancelable) event.preventDefault();
        lastDx = dx;
        card.style.transform = "translateX(" + dx * 0.55 + "px)";
        card.style.opacity = String(1 - Math.min(0.35, Math.abs(dx) / 500));
    }, { passive: false });
    function finish() {
        if (!tracking) return;
        tracking = false;
        if (!dragging) return;
        dragging = false;
        const dx = lastDx;
        card.style.transition = "transform .22s ease-out, opacity .22s ease-out";
        if (Math.abs(dx) > 60) {
            const sign = dx < 0 ? -1 : 1;
            card.style.transform = "translateX(" + sign * 70 + "px)";
            card.style.opacity = "0";
            setTimeout(function () {
                shiftDashboardMonth(dx < 0 ? 1 : -1);
                card.style.transition = "none";
                card.style.transform = "translateX(" + -sign * 70 + "px)";
                requestAnimationFrame(function () {
                    card.style.transition = "transform .24s ease-out, opacity .24s ease-out";
                    card.style.transform = "";
                    card.style.opacity = "";
                });
            }, 220);
        } else {
            card.style.transform = "";
            card.style.opacity = "";
        }
    }
    header.addEventListener("touchend", finish, { passive: true });
    header.addEventListener("touchcancel", finish, { passive: true });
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
    document.getElementById("dashboardMonthPrevYear").addEventListener("click", function () { pickerYear--; renderDashboardMonthGrid(); });
    document.getElementById("dashboardMonthNextYear").addEventListener("click", function () { pickerYear++; renderDashboardMonthGrid(); });
    document.getElementById("dashboardMonthThisMonth").addEventListener("click", function () { const now = new Date(); setSelectedMonth(now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0")); pickerYear = null; close(); });
    setupBreakdownMonthSwipe();
}

// A single recognizer owns each touch, including click suppression after a drag.
function setupPageSwipes() {
    let gesture = null, suppressClickUntil = 0;
    const blocked = () => Boolean(state.activeModal || document.body.classList.contains("modal-open") || document.querySelector('[role="dialog"]:not(.hidden), .modal-overlay:not(.hidden)'));
    document.addEventListener("touchstart", function (event) {
        gesture = null;
        if (event.touches.length !== 1 || blocked()) return;
        const touch = event.touches[0], target = event.target;
        if (!target.closest(".page") || touch.clientX < 28 || touch.clientX > window.innerWidth - 28) return;
        const month = target.closest("#dashboardMonthHeader");
        if (!month && target.closest('input, select, textarea, button, a, [contenteditable], canvas, [data-no-page-swipe], [data-swipe-ignore], [role="slider"], .spending-content, .colour-wheel, .mobile-bottom-nav')) return;
        // Preserve components with their own horizontal scrolling.
        for (let node = target; !month && node && !node.classList.contains("page"); node = node.parentElement) {
            if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
        }
        gesture = { x: touch.clientX, y: touch.clientY, month: Boolean(month), page: state.currentPage, horizontal: false };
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
        if (blocked() || state.currentPage !== current.page || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
        if (current.month) { shiftDashboardMonth(dx < 0 ? 1 : -1); return; }
        // Page swiping is handled by setupSwipeNavigation (finger-following).
    }, { passive: true });
    document.addEventListener("touchcancel", function () { gesture = null; });
    document.addEventListener("click", function (event) {
        if (Date.now() < suppressClickUntil && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
}

function setupMonthSelector() {
    document.getElementById("selectedMonthInput")?.addEventListener("change", function (event) { if (isValidMonth(event.target.value)) { state.transactionMonth = event.target.value; renderAllTransactions(); } });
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
    updateBudgetUI();
    if (!state.currentUser || state.guestMode) return;
    const budgetRef = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
    state.unsubscribeBudget = onSnapshot(budgetRef, function (snapshot) {
        state.currentBudget = snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
        updateBudgetUI();
    }, function (error) { console.error("Budget load failed:", error); showToast("Could not load budget", true); });
}

function updateBudgetUILegacy() {
    const empty = document.getElementById("budgetEmpty"), details = document.getElementById("budgetDetails"), button = document.getElementById("setBudgetButton");
    const categorySection = document.getElementById("categoryBudgetSection"), categoryList = document.getElementById("categoryBudgetList");
    if (!empty || !details || !button || !categorySection || !categoryList) return;
    const budgetCategories = getBudgetCategories();
    const hasTotal = isPositiveAmount(state.currentBudget?.amount);
    const hasCategories = Object.keys(getCurrentCategoryBudgets()).length > 0;
    const categorySpending = getCategorySpending();
    const visibleCategories = budgetCategories.filter(function (category) {
        return isPositiveAmount(getCurrentCategoryBudgets()[category]) || isPositiveAmount(categorySpending[category]);
    });

    button.textContent = hasTotal || hasCategories ? "Edit Budget" : "Set Budget";
    empty.classList.toggle("hidden", hasTotal || hasCategories);
    details.classList.toggle("hidden", !hasTotal);
    categorySection.classList.toggle("hidden", visibleCategories.length === 0);

    if (hasTotal) {
        const amount = Number(state.currentBudget.amount), spent = getExpenses(), remaining = amount - spent, percentage = Math.round((spent / amount) * 100);
        document.getElementById("budgetProgress").textContent = formatCurrency(spent) + " / " + formatCurrency(amount);
        document.getElementById("budgetUsage").textContent = percentage + "% used";
        document.getElementById("budgetProgressBar").style.width = Math.min(percentage, 100) + "%";
        document.querySelector(".budget-progress")?.classList.toggle("over", remaining < 0);
        document.getElementById("budgetRemaining").textContent = remaining >= 0 ? formatCurrency(remaining) + " remaining" : formatCurrency(Math.abs(remaining)) + " over budget";
    }

    if (!visibleCategories.length) return;
    const categoryBudgets = getCurrentCategoryBudgets();
    const sorted = visibleCategories.map(function (category) {
        const spent = Number(categorySpending[category] || 0), amount = Number(categoryBudgets[category] || 0);
        const ratio = amount ? spent / amount : -1;
        return { category, spent, amount, ratio, over: amount > 0 && spent > amount };
    }).sort(function (a, b) {
        return Number(b.over) - Number(a.over) || b.ratio - a.ratio || Number(b.amount > 0) - Number(a.amount > 0) || b.spent - a.spent || a.category.localeCompare(b.category);
    });
    document.getElementById("categoryBudgetHint").textContent = monthLabel();
    categoryList.innerHTML = sorted.map(function (item) {
        const percentage = item.amount ? Math.round(item.ratio * 100) : null;
        const status = item.amount ? (item.over ? formatCurrency(item.spent - item.amount) + " over budget" : formatCurrency(item.amount - item.spent) + " remaining") : "No budget set";
        return '<div class="category-budget-row' + (item.over ? ' over' : '') + '"><div class="category-budget-row-top"><strong>' + escapeHTML(item.category) + '</strong><span>' + (item.amount ? formatCurrency(item.spent) + ' / ' + formatCurrency(item.amount) : formatCurrency(item.spent) + ' spent') + '</span></div>' + (item.amount ? '<div class="category-progress"><span style="width:' + Math.min(percentage, 100) + '%"></span></div><div class="category-budget-status">' + percentage + '% used · ' + status + '</div>' : '<div class="category-budget-status">' + status + '</div>') + '</div>';
    }).join("");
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

function setupBudgetLegacy() {
    const modal = document.getElementById("budgetModal");
    const close = function () { modal?.classList.add("hidden"); };
    document.getElementById("setBudgetButton")?.addEventListener("click", function () {
        document.getElementById("budgetModalTitle").textContent = state.currentBudget ? "Edit Budget" : "Set Budget";
        document.getElementById("budgetMonthName").textContent = monthLabel();
        document.getElementById("budgetAmountInput").value = state.currentBudget?.amount || "";
        document.getElementById("budgetCurrencyPrefix").textContent = (formatCurrency(0).match(/^\S+/) || [state.currency])[0];
        renderBudgetCategoryInputs();
        modal?.classList.remove("hidden"); document.getElementById("budgetAmountInput")?.focus();
    });
    document.getElementById("closeBudgetModal")?.addEventListener("click", close);
    document.getElementById("cancelBudgetButton")?.addEventListener("click", close);
    document.getElementById("budgetForm")?.addEventListener("submit", async function (event) {
        event.preventDefault(); const rawAmount = document.getElementById("budgetAmountInput").value.trim(); const amount = rawAmount ? Number(rawAmount) : null;
        if (!state.currentUser || state.guestMode) { showToast("Please login to save a budget", true); return; }
        if (rawAmount && !isPositiveAmount(amount)) { showToast("Enter a valid budget amount", true); return; }
        const invalidCategory = Array.from(document.querySelectorAll("[data-budget-category]")).some(function (input) { return input.value.trim() && !isPositiveAmount(Number(input.value)); });
        if (invalidCategory) { showToast("Category budgets must be greater than zero", true); return; }
        const categoryBudgets = readBudgetCategoryInputs();
        if (rawAmount === "" && Object.keys(categoryBudgets).length === 0) { showToast("Set a total or category budget", true); return; }
        const [year, month] = state.selectedMonth.split("-").map(Number);
        const budgetData = { year, month, updatedAt: serverTimestamp(), categories: categoryBudgets };
        if (rawAmount) budgetData.amount = amount;
        else if (state.currentBudget?.amount) budgetData.amount = state.currentBudget.amount;
        const budgetRef = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        try {
            if (state.currentBudget) await updateDoc(budgetRef, budgetData);
            else await setDoc(budgetRef, budgetData);
            close(); showToast("Budget saved");
        }
        catch (error) { console.error("Budget save failed:", error); showToast("Failed to save budget", true); }
    });
}

function renderBudgetCategoryInputsLegacy() {
    const container = document.getElementById("budgetCategoryInputs");
    if (!container) return;
    const categoryBudgets = getCurrentCategoryBudgets();
    const currency = (formatCurrency(0).match(/^\S+/) || [state.currency])[0];
    container.innerHTML = getBudgetCategories().map(function (category) {
        const value = categoryBudgets[category] || "";
        return '<label class="budget-category-input-row"><span>' + escapeHTML(category) + '</span><span class="budget-input-wrap"><i>' + escapeHTML(currency) + '</i><input type="number" min="0.01" step="0.01" inputmode="decimal" data-budget-category="' + escapeHTML(category) + '" value="' + escapeHTML(value) + '" aria-label="' + escapeHTML(category) + ' budget"></span></label>';
    }).join("");
    container.querySelectorAll("[data-budget-category]").forEach(function (input) { input.addEventListener("input", updateCategoryBudgetTotal); });
    updateCategoryBudgetTotal();
}

function readBudgetCategoryInputsLegacy() {
    const budgets = {};
    document.querySelectorAll("[data-budget-category]").forEach(function (input) {
        const raw = input.value.trim(); if (!raw) return;
        const amount = Number(raw);
        if (isPositiveAmount(amount)) budgets[input.dataset.budgetCategory] = amount;
    });
    return budgets;
}

function updateCategoryBudgetTotalLegacy() {
    const total = Object.values(readBudgetCategoryInputs()).reduce(function (sum, amount) { return sum + amount; }, 0);
    const target = document.getElementById("categoryBudgetTotal");
    if (target) target.textContent = "Category budgets total: " + (total ? formatCurrency(total) : "—");
}

function renderAllTransactions() {
    const container = document.getElementById("allTransactions"); if (!container) return;
    const search = (document.getElementById("searchInput")?.value || "").toLowerCase(), type = document.getElementById("typeFilter")?.value || "all", category = document.getElementById("categoryFilter")?.value || "all";
    const items = state.transactions.filter(function (item) {
        const matchesText = String(item.category || "").toLowerCase().includes(search) || String(item.subcategory || "").toLowerCase().includes(search) || getCategoryDisplayName(item.category || "").toLowerCase().includes(search) || getCategoryDisplayName(item.subcategory || "").toLowerCase().includes(search) || String(item.note || "").toLowerCase().includes(search);
        const matchesType = type === "all" || item.type === type, matchesCategory = category === "all" || item.category === category;
        const matchesDate = String(item.date || "").slice(0, 7) === state.transactionMonth;
        return matchesText && matchesType && matchesCategory && matchesDate;
    }).sort(sortTransactionsNewestFirst);
    container.innerHTML = "";
    syncTransactionFilterUI(items.length);
    if (!items.length) { container.innerHTML = '<div class="empty-state"><div class="empty-icon"><i class="fa-solid fa-receipt"></i></div><h4>' + t("No transactions for") + ' ' + escapeHTML(monthLabel(state.transactionMonth)) + '</h4></div>'; return; }
    const groups = items.reduce(function (all, item) { const key = String(item.date || ""); (all[key] ||= []).push(item); return all; }, {});
    Object.keys(groups).sort(function (a, b) { return b.localeCompare(a); }).forEach(function (date) {
        const group = document.createElement("section"); group.className = "transaction-date-group";
        const isToday = date === getDateKey(new Date());
        const displayDate = new Date(date + "T00:00:00").toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
        const dayNet = groups[date].reduce(function (sum, item) { return sum + (item.type === "income" ? Number(item.amount || 0) : -Number(item.amount || 0)); }, 0);
        group.innerHTML = '<h2><span>' + (isToday ? t("Today") + " · " : "") + escapeHTML(displayDate) + '</span><small class="tx-day-total ' + (dayNet >= 0 ? "income" : "expense") + '">' + (dayNet >= 0 ? "+" : "−") + escapeHTML(formatCurrency(Math.abs(dayNet))) + '</small></h2>';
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

function updateAnalytics() {
    // Dashboard is the single analysis surface; transaction data stays unchanged.
}

function renderSpendingBreakdownLegacy() {
    return;
    /* Retained only as historical reference; it is deliberately non-executable.
    const expenses = getSelectedMonthTransactions().filter(function (item) { return item.type === "expense"; });
    const totals = expenses.reduce(function (all, item) { const key = item.category || "Other"; all[key] = (all[key] || 0) + Number(item.amount || 0); return all; }, {});
    const entries = Object.entries(totals).sort(function (a, b) { return b[1] - a[1]; }), total = entries.reduce(function (sum, item) { return sum + item[1]; }, 0);
    const empty = document.getElementById("spendingEmpty"), content = document.getElementById("spendingContent");
    if (empty) empty.classList.toggle("hidden", total > 0); if (content) content.classList.toggle("hidden", total <= 0);
    if (!total || typeof Chart === "undefined") return;
    document.getElementById("chartTotal").textContent = formatCurrency(total);
    const colors = entries.map(function (entry) { return (categoryMeta[entry[0]] || categoryMeta["Other"]).color; });
    const legend = document.getElementById("spendingLegend"); legend.innerHTML = entries.map(function (entry, index) { const percent = Math.round(entry[1] / total * 100); const meta = categoryMeta[entry[0]] || categoryMeta["Other"]; return '<div class="legend-item"><span class="legend-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><span>' + escapeHTML(entry[0]) + '</span><strong>' + formatCurrency(entry[1]) + '<small> · ' + percent + '%</small></strong></div>'; }).join("");
    if (state.spendingChart) return;
    state.spendingChart = new Chart(document.getElementById("spendingChart"), { type: "doughnut", data: { labels: entries.map(function (entry) { return entry[0]; }), datasets: [{ data: entries.map(function (entry) { return entry[1]; }), backgroundColor: entries.map(function (_, index) { return colors[index % colors.length]; }), borderWidth: 0, borderRadius: 12, spacing: 2, hoverOffset: 6 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: "74%", animation: { duration: 0 }, transitions: { active: { animation: { duration: 140 } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (ctx) { return ctx.label + ": " + formatCurrency(ctx.raw); } } } } } });
    */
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
        recordDashboardRender("amount");
    }
    updateBudgetUI(); renderSpendingBreakdown();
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

function recordDashboardRender(kind) {
    state.dashboardRenderCounts[kind] += 1;
    window.__expenseDashboardRenderStats = { ...state.dashboardRenderCounts, uid: state.dashboardUid };
    console.debug("[dashboard render]", kind, window.__expenseDashboardRenderStats);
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
    const primary = document.getElementById("modalPrimaryColor"), secondary = document.getElementById("modalSecondaryColor");
    const preview = document.getElementById("appearancePreview");
    if (!modal || wheels.length !== 2 || !primary || !secondary) return;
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
        primary.style.background = values.primary; secondary.style.background = values.secondary;
        ["primary", "secondary"].forEach(function (target) {
            const chosen = document.getElementById(target + "ChosenPreview"), tone = document.querySelector('[data-colour-tone="' + target + '"]');
            if (chosen) chosen.style.background = values[target];
            if (tone) { tone.value = String(Math.round(tones[target] * 1000)); tone.style.setProperty("--tone-current", values[target]); tone.style.setProperty("--tone-gradient", "linear-gradient(90deg,#000," + baseColours[target] + " 50%,#fff)"); }
        });
        wheels.forEach(drawWheel);
    };
    const refresh = function () { const styles = getComputedStyle(document.documentElement); if (preview) { preview.children[0].style.background = styles.getPropertyValue("--primary").trim(); preview.children[1].style.background = styles.getPropertyValue("--secondary").trim(); } renderSpendingBreakdown(); };
    const apply = function () { values.primary = colourAtTone("primary"); values.secondary = colourAtTone("secondary"); document.documentElement.style.setProperty("--primary", values.primary); document.documentElement.style.setProperty("--secondary", values.secondary); updateControls(); refresh(); };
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
        restoreSavedPickerState("secondary", modal.__appearanceOriginal.secondary, savedPicker);
        history.pushState(createHistoryState(state.currentPage, "appearance"), "", window.location.href);
        modal.classList.remove("hidden");
        document.body.classList.add("modal-open");
        state.activeModal = "appearance";
        requestAnimationFrame(updateControls);
        document.getElementById("closeColourModal")?.focus();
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
    document.getElementById("saveColoursButton")?.addEventListener("click", function () { values.primary = values.primary.toUpperCase(); values.secondary = values.secondary.toUpperCase(); localStorage.setItem("expense_primary_color", values.primary); localStorage.setItem("expense_secondary_color", values.secondary); localStorage.setItem(pickerStorageKey, JSON.stringify({ primary: { colour: values.primary, base: baseColours.primary.toUpperCase(), tone: tones.primary }, secondary: { colour: values.secondary, base: baseColours.secondary.toUpperCase(), tone: tones.secondary } })); localStorage.setItem("expense_has_custom_colors", "true"); closeAppearanceModal({ restore: false }); showToast("Colours saved"); });
    document.getElementById("resetColoursButton")?.addEventListener("click", function () { baseColours.primary = "#7C5CFC"; baseColours.secondary = "#5CC8FF"; tones.primary = .5; tones.secondary = .5; apply(); });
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
    if (currency) { state.currency = currency; const select = document.getElementById("currencySelect"); if (select) select.value = currency; }
    state.balanceVisible = localStorage.getItem("expense_balance_visible") !== "false";
    updateBalanceVisibilityUI();
    let appearance = localStorage.getItem("expense_appearance") || localStorage.getItem("expense_theme") || "light";
    if (appearance === "system") { appearance = "light"; localStorage.setItem("expense_appearance", appearance); }
    applyTheme(appearance);
    migrateLegacyThemeColors();
    applySavedAccentColors();
    document.querySelectorAll("[data-theme]").forEach(function (button) { button.classList.toggle("active", button.dataset.theme === appearance); });
}


function getCategoryColor(category) {
    const hash = Array.from(String(category)).reduce(function (value, char) { return ((value << 5) - value + char.charCodeAt(0)) | 0; }, 0);
    const index = Math.abs(hash) % 6;
    const styles = getComputedStyle(document.documentElement);
    const base = index % 2 ? styles.getPropertyValue("--secondary").trim() : styles.getPropertyValue("--primary").trim();
    const match = /^#([0-9a-f]{6})$/i.exec(base); if (!match) return base;
    const value = parseInt(match[1], 16), r = value >> 16, g = (value >> 8) & 255, b = value & 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), hue = ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI) + 360) % 360;
    const saturation = max === min ? 0 : ((max - min) / (255 - Math.abs(max + min - 255))) * 100;
    const lightness = ((max + min) / 510) * 100 + (index - 2.5) * 8;
    return "hsl(" + Math.round(hue) + " " + Math.round(Math.min(85, Math.max(18, saturation))) + "% " + Math.round(Math.min(78, Math.max(24, lightness))) + "%)";
}

function renderSpendingLabels(entries, colors) {
    const labels = document.getElementById("spendingLabels"); if (!labels) return;
    labels.innerHTML = "";
    const left = [], right = [];
    entries.forEach(function (entry, index) { (index / entries.length < .5 ? right : left).push([entry, index]); });
    [left, right].forEach(function (side, sideIndex) { side.forEach(function (pair, position) {
        const entry = pair[0], index = pair[1], label = document.createElement("span");
        const y = ((position + 1) / (side.length + 1)) * 82 + 9;
        label.textContent = entry[0]; label.className = "spending-label";
        label.style.setProperty("--label-x", (sideIndex === 0 ? 90 : 10) + "%"); label.style.setProperty("--label-y", y + "%"); label.style.setProperty("--label-color", colors[index]); label.classList.toggle("label-left", sideIndex === 1);
        labels.appendChild(label);
    }); });
}

function getExternalLabelGeometry(centerX, centerY, outerRadius, canvasWidth, chartTop, chartBottom, side, desiredY, textWidth) {
    const labelY = Math.max(chartTop + 9, Math.min(chartBottom - 9, desiredY));
    const vertical = Math.min(outerRadius, Math.abs(labelY - centerY));
    const ringEdgeX = centerX + side * Math.sqrt(Math.max(0, outerRadius * outerRadius - vertical * vertical));
    const textX = side > 0 ? Math.max(ringEdgeX + 12, Math.min(canvasWidth - textWidth - 6, ringEdgeX + 12)) : Math.min(ringEdgeX - 12, Math.max(textWidth + 6, ringEdgeX - 12));
    return { labelY, textX, left: side > 0 ? textX : textX - textWidth, right: side > 0 ? textX + textWidth : textX };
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
        ctx.save(); ctx.font = "500 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"; ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--text-secondary").trim();
        sides.forEach(function (side, sideIndex) {
            side.sort(function (a, b) { return Math.sin(a.angle) - Math.sin(b.angle); });
            let previousY = chart.chartArea.top - 18;
            side.forEach(function (item, position) {
                const arc = item.arc, direction = sideIndex ? 1 : -1, text = t(labels[item.index] || ""), textWidth = ctx.measureText(text).width;
                const midpointY = meta.data.length === 1 ? arc.y : arc.y + Math.sin(item.angle) * (arc.outerRadius + 12);
                const desiredY = side.length === 1 ? midpointY : Math.max(chart.chartArea.top + 12, Math.min(chart.chartArea.bottom - 12, midpointY));
                const geometry = getExternalLabelGeometry(arc.x, arc.y, arc.outerRadius, chart.width, chart.chartArea.top, chart.chartArea.bottom, direction, Math.max(desiredY, previousY + 18), textWidth);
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
    const signature = [state.dashboardUid, state.selectedMonth, total, entries.map(function (entry) { return entry[0] + ":" + entry[1]; }).join(","), visualSignature].join("|");
    if (state.dashboardSpendingSignature === signature) return;
    state.dashboardSpendingSignature = signature;
    if (empty) empty.classList.toggle("hidden", total > 0); if (content) content.classList.toggle("hidden", total <= 0);
    if (!total) recordDashboardRender("empty");
    if (!total || typeof Chart === "undefined") return;
    document.getElementById("chartTotal").textContent = formatCurrency(total);
    const colors = entries.map(function (entry) { return (categoryMeta[entry[0]] || categoryMeta["Other"]).color; });
    const legend = document.getElementById("spendingLegend");
    if (legend) legend.innerHTML = entries.map(function (entry, index) { const percentage = total > 0 ? (entry[1] / total) * 100 : 0; const label = Number.isInteger(percentage) ? String(percentage) : percentage.toFixed(1).replace(/\.0$/, ""); const meta = categoryMeta[entry[0]] || categoryMeta["Other"]; return '<span class="chart-legend-item"><span class="legend-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><span>' + escapeHTML(getCategoryDisplayName(entry[0])) + '</span><strong>' + escapeHTML(formatCurrency(entry[1])) + '</strong><small>' + label + '%</small></span>'; }).join("");
    const labels = entries.map(function (entry) { return entry[1] / total >= 0.04 ? getCategoryDisplayName(entry[0]).replace("Car Maintenance", "Maintenance") : ""; });
    const values = entries.map(function (entry) { return entry[1]; });
    if (state.spendingChart) {
        state.spendingChart.data.labels = labels;
        state.spendingChart.data.datasets[0].data = values;
        state.spendingChart.data.datasets[0].backgroundColor = colors;
        if (state.spendingChart.options.plugins.chartExternalLabels) state.spendingChart.options.plugins.chartExternalLabels.labels = labels;
        state.spendingChart.update("none");
        recordDashboardRender("chartUpdate");
        return;
    }
    state.spendingChart = new Chart(document.getElementById("spendingChart"), { type: "doughnut", data: { labels: labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 0, borderRadius: 0, spacing: 3, hoverOffset: 0 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: "88%", animation: false, events: [], layout: { padding: { left: 74, right: 60, top: 12, bottom: 12 } }, plugins: { legend: { display: false }, tooltip: { enabled: false }, chartExternalLabels: { labels: labels } } }, plugins: [chartExternalLabels] });
    recordDashboardRender("chartCreate");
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

function getSelectedMonthExpenseBreakdown(type = "expense") {
    const totals = getSelectedMonthTransactions().filter(function (item) { return item.type === type; }).reduce(function (all, item) {
        const category = item.category || "Other";
        all[category] = (all[category] || 0) + Number(item.amount || 0);
        return all;
    }, {});
    const entries = Object.entries(totals).sort(function (a, b) { return b[1] - a[1]; });
    return { entries: entries, total: entries.reduce(function (sum, entry) { return sum + entry[1]; }, 0) };
}

function setupExpenseAnalysis() {
    const card = document.getElementById("expenseBreakdownCard"), modal = document.getElementById("expenseAnalysisModal");
    if (!card || !modal) return;
    card.addEventListener("click", function (event) { if (event.target.closest("[data-no-page-swipe]")) showExpenseAnalysis(); });
    card.addEventListener("keydown", function (event) {
        if (!event.target.closest("[data-no-page-swipe]")) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        showExpenseAnalysis();
    });
    document.getElementById("analysisIncomeButton")?.addEventListener("click", function () { showExpenseAnalysis({ type: "income" }); });
    const list = document.getElementById("expenseAnalysisList");
    list?.addEventListener("click", function (event) {
        const row = event.target.closest("[data-expense-category]");
        if (row) showExpenseCategory(row.dataset.expenseCategory);
    });
    list?.addEventListener("keydown", function (event) {
        const row = event.target.closest("[data-expense-category]");
        if (!row || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        showExpenseCategory(row.dataset.expenseCategory);
    });
    document.getElementById("closeExpenseCategory")?.addEventListener("click", closeExpenseCategory);
    document.getElementById("expenseCategoryModal")?.addEventListener("click", function (event) {
        if (event.target === event.currentTarget) closeExpenseCategory();
    });
    document.getElementById("closeExpenseAnalysis")?.addEventListener("click", closeExpenseAnalysis);
    modal.addEventListener("click", function (event) { if (event.target === modal) closeExpenseAnalysis(); });
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (state.activeModal === "expense-category") closeExpenseCategory();
        else if (state.activeModal === "expense-analysis") closeExpenseAnalysis();
    });
}

function showExpenseAnalysis(options = {}) {
    const modal = document.getElementById("expenseAnalysisModal");
    if (!modal) return;
    if (!options.fromHistory) prepareModalSwitch();
    state.analysisType = options.type === "income" ? "income" : "expense";
    if (!options.fromHistory) history.pushState({ ...createHistoryState(state.currentPage, "expense-analysis"), analysisType: state.analysisType }, "", window.location.href);
    renderExpenseAnalysis();
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    state.activeModal = "expense-analysis";
    document.getElementById("closeExpenseAnalysis")?.focus();
}

function closeExpenseAnalysis() {
    if (state.activeModal === "expense-analysis" && history.state?.expenseTracker && history.state.modal === "expense-analysis") {
        history.back();
        return;
    }
    hideExpenseAnalysis();
}

function hideExpenseAnalysis() {
    hideExpenseCategory();
    const modal = document.getElementById("expenseAnalysisModal");
    modal?.classList.add("hidden");
    if (state.activeModal === "expense-analysis") state.activeModal = null;
    document.body.classList.remove("modal-open");
}

function showExpenseCategory(category, options = {}) {
    const modal = document.getElementById("expenseCategoryModal");
    if (!modal) return;
    const replacingCategory = state.activeModal === "expense-category";
    if (!options.fromHistory) prepareModalSwitch({ nested: state.activeModal === "expense-analysis" || replacingCategory });
    if (!options.fromHistory) history[replacingCategory ? "replaceState" : "pushState"]({ ...createHistoryState(state.currentPage, "expense-category"), category: category, analysisType: state.analysisType }, "", window.location.href);
    modal.dataset.category = category;
    renderExpenseCategory();
    modal.classList.remove("hidden");
    document.getElementById("expenseAnalysisModal").classList.add("hidden");
    document.getElementById("expenseAnalysisModal").inert = true;
    document.body.classList.add("modal-open");
    state.activeModal = "expense-category";
    document.getElementById("closeExpenseCategory")?.focus();
}

function closeExpenseCategory() {
    if (state.activeModal === "expense-category" && history.state?.expenseTracker && history.state.modal === "expense-category") {
        history.back();
        return;
    }
    const type = state.analysisType;
    hideExpenseCategory();
    showExpenseAnalysis({ fromHistory: true, type });
}

function hideExpenseCategory() {
    const modal = document.getElementById("expenseCategoryModal");
    if (!modal || modal.classList.contains("hidden")) return;
    modal.classList.add("hidden");
    document.getElementById("expenseAnalysisModal").inert = false;
    if (state.activeModal === "expense-category") state.activeModal = null;
    const row = Array.from(document.querySelectorAll("[data-expense-category]")).find(function (item) {
        return item.dataset.expenseCategory === modal.dataset.category;
    });
    delete modal.dataset.category;
    (row || document.getElementById("closeExpenseAnalysis"))?.focus();
}

function renderExpenseCategory() {
    const modal = document.getElementById("expenseCategoryModal");
    if (!modal || modal.dataset.category === undefined) return;
    const category = modal.dataset.category;
    const transactions = getSelectedMonthTransactions().filter(function (item) {
        return item.type === state.analysisType && (item.category || "Other") === category;
    }).sort(sortTransactionsNewestFirst);
    document.getElementById("expenseCategoryTitle").textContent = getCategoryDisplayName(category);
    document.getElementById("expenseCategoryMonth").textContent = monthLabel();
    modal.querySelector(".expense-analysis-total span").textContent = t(state.analysisType === "income" ? "Total Income" : "Total Expenses");
    document.getElementById("expenseCategoryTotal").textContent = formatCurrency(transactions.reduce(function (sum, item) {
        return sum + Number(item.amount || 0);
    }, 0));
    document.getElementById("expenseCategoryTransactions").innerHTML = transactions.map(function (item) {
        return '<article class="expense-analysis-row expense-category-transaction"><div><small>' + escapeHTML(item.date || "—") + '</small><p>' + escapeHTML(item.note || "—") + '</p></div><strong>' + formatCurrency(item.amount) + '</strong></article>';
    }).join("");
}

function renderExpenseAnalysis() {
    const modal = document.getElementById("expenseAnalysisModal");
    if (!modal) return;
    const breakdown = getSelectedMonthExpenseBreakdown(state.analysisType), entries = breakdown.entries, total = breakdown.total;
    renderExpenseCategory();
    document.getElementById("analysisIncomeButton").classList.toggle("hidden", state.analysisType === "income");
    document.getElementById("analysisIncomeTotal").textContent = formatCurrency(getIncome());
    document.querySelector("#analysisIncomeButton span").textContent = t("Total Income");
    document.getElementById("expenseAnalysisList").setAttribute("aria-label", t(state.analysisType === "income" ? "Income categories" : "Expense categories"));
    document.getElementById("analysisPeriodLabel").textContent = monthLabel().toLocaleUpperCase(getLocale());
    const title = document.getElementById("expenseAnalysisTitle"), month = document.getElementById("expenseAnalysisMonth"), totalLabel = modal.querySelector("div.expense-analysis-total span"), totalAmount = document.getElementById("expenseAnalysisTotal"), empty = document.getElementById("expenseAnalysisEmpty"), list = document.getElementById("expenseAnalysisList");
    if (title) title.textContent = t(state.analysisType === "income" ? "Income Analysis" : "Expense Analysis");
    if (month) month.textContent = monthLabel();
    if (totalLabel) totalLabel.textContent = t(state.analysisType === "income" ? "Total Income" : "Total Expenses");
    if (totalAmount) totalAmount.textContent = formatCurrency(total);
    if (empty) { empty.classList.toggle("hidden", total > 0); empty.querySelector("h4").textContent = t(state.analysisType === "income" ? "No income this month" : "No expenses this month"); }
    if (!list) return;
    list.classList.toggle("hidden", total <= 0);
    list.innerHTML = entries.map(function (entry) {
        const percentage = total ? entry[1] / total * 100 : 0;
        const label = Number.isInteger(percentage) ? String(percentage) : percentage.toFixed(1).replace(/\.0$/, "");
        const colour = getCategoryColor(entry[0]);
        return '<article class="expense-analysis-row" role="button" tabindex="0" data-expense-category="' + escapeHTML(entry[0]) + '" aria-haspopup="dialog"><div class="expense-analysis-row-heading"><span class="expense-analysis-category"><i style="background:' + colour + '"></i>' + escapeHTML(getCategoryDisplayName(entry[0])) + '</span><strong>' + formatCurrency(entry[1]) + '</strong></div><div class="expense-analysis-progress"><span style="width:' + percentage + '%;background:' + colour + '"></span></div><small>' + label + '%</small></article>';
    }).join("");
}

/* =========================================================
   CURRENCY CONVERTER
========================================================= */

const converterDefaults = [
    ["AUD", "Australian Dollar"], ["CAD", "Canadian Dollar"], ["CHF", "Swiss Franc"], ["CNY", "Chinese Yuan"],
    ["CZK", "Czech Koruna"], ["DKK", "Danish Krone"], ["EUR", "Euro"], ["GBP", "British Pound"],
    ["HKD", "Hong Kong Dollar"], ["HUF", "Hungarian Forint"], ["IDR", "Indonesian Rupiah"], ["INR", "Indian Rupee"],
    ["JPY", "Japanese Yen"], ["KRW", "South Korean Won"], ["MYR", "Malaysian Ringgit"], ["NOK", "Norwegian Krone"],
    ["NZD", "New Zealand Dollar"], ["PHP", "Philippine Peso"], ["PLN", "Polish Zloty"], ["SEK", "Swedish Krona"],
    ["SGD", "Singapore Dollar"], ["THB", "Thai Baht"], ["TRY", "Turkish Lira"], ["USD", "US Dollar"], ["ZAR", "South African Rand"]
];

const converterCurrencyDetails = {
    AUD: ["🇦🇺", "A$"], CAD: ["🇨🇦", "CA$"], CHF: ["🇨🇭", "CHF"], CNY: ["🇨🇳", "¥"],
    CZK: ["🇨🇿", "Kč"], DKK: ["🇩🇰", "kr"], EUR: ["🇪🇺", "€"], GBP: ["🇬🇧", "£"],
    HKD: ["🇭🇰", "HK$"], HUF: ["🇭🇺", "Ft"], IDR: ["🇮🇩", "Rp"], INR: ["🇮🇳", "₹"],
    JPY: ["🇯🇵", "¥"], KRW: ["🇰🇷", "₩"], MYR: ["🇲🇾", "RM"], NOK: ["🇳🇴", "kr"],
    NZD: ["🇳🇿", "NZ$"], PHP: ["🇵🇭", "₱"], PLN: ["🇵🇱", "zł"], SEK: ["🇸🇪", "kr"],
    SGD: ["🇸🇬", "S$"], THB: ["🇹🇭", "฿"], TRY: ["🇹🇷", "₺"], USD: ["🇺🇸", "US$"], ZAR: ["🇿🇦", "R"]
};

const CONVERTER_RATE_CACHE_KEY = "expense_converter_rates_v1";
const CONVERTER_CURRENCY_CACHE_KEY = "expense_converter_currencies_v1";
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
        if (nameLabel) nameLabel.textContent = details.name;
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
    const picker = document.getElementById("currencyPicker"), search = document.getElementById("currencyPickerSearch");
    if (!picker || !search) return;
    search.value = "";
    renderCurrencyPickerList();
    picker.classList.remove("hidden");
    requestAnimationFrame(function () { search.focus(); });
}


function selectConverterCurrency(code) {
    if (!activeCurrencyPickerTarget) return;
    const input = document.getElementById("converter" + activeCurrencyPickerTarget[0].toUpperCase() + activeCurrencyPickerTarget.slice(1));
    if (!input) return;
    input.value = normalizeCurrencyCode(code);
    input.dispatchEvent(new Event("change", { bubbles: true }));
    updateConverterCurrencyCards();
    closeCurrencyPicker();
}


function renderConverterCurrencies(items) {
    const unique = new Map(converterDefaults);
    (items || []).forEach(function (item) {
        const code = normalizeCurrencyCode(item.iso_code || item.code || item.currency || item[0]);
        const name = item.name || item[1] || "";
        if (/^[A-Z]{3}$/.test(code)) unique.set(code, name || unique.get(code) || code);
    });
    converterCurrencyEntries = Array.from(unique.entries()).sort(function (a, b) { return a[0].localeCompare(b[0]); })
        .map(function (entry) { return { code: entry[0], name: entry[1] }; });
    updateConverterCurrencyCards();
    renderCurrencyPickerList(document.getElementById("currencyPickerSearch")?.value);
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


async function loadConverterCurrencies() {
    const cached = getConverterCache(CONVERTER_CURRENCY_CACHE_KEY, []);
    renderConverterCurrencies(cached);
    if (!navigator.onLine) return;
    try {
        const response = await fetch("https://api.frankfurter.dev/v2/currencies");
        if (!response.ok) throw new Error("Currency list request failed");
        const data = await response.json();
        const items = Array.isArray(data) ? data : Object.entries(data || {}).map(function ([code, name]) { return { code: code, name: name }; });
        setConverterCache(CONVERTER_CURRENCY_CACHE_KEY, items);
        renderConverterCurrencies(items);
    } catch (error) {
        console.warn("Using cached converter currencies:", error);
    }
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
    rememberOverlayReturnState();
    document.getElementById("addMenuModal")?.classList.remove("hidden");
}
function closeAddMenu() {
    document.getElementById("addMenuModal")?.classList.add("hidden");
}
function setupAddMenu() {
    const modal = document.getElementById("addMenuModal");
    if (!modal) return;
    document.getElementById("closeAddMenu")?.addEventListener("click", closeAddMenu);
    modal.addEventListener("click", function (event) { if (event.target === modal) closeAddMenu(); });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) closeAddMenu();
    });
    document.getElementById("addMenuExpense")?.addEventListener("click", function () { closeAddMenu(); openTransactionModal("expense"); });
    document.getElementById("addMenuIncome")?.addEventListener("click", function () { closeAddMenu(); openTransactionModal("income"); });
    document.getElementById("addMenuBudget")?.addEventListener("click", function () { closeAddMenu(); navigateToPage("budget"); });
    let analyzeSwipeX = null;
    const calendarCard = document.querySelector(".analyze-calendar-card");
    calendarCard?.addEventListener("touchstart", function (event) { analyzeSwipeX = event.touches[0].clientX; }, { passive: true });
    calendarCard?.addEventListener("touchend", function (event) {
        if (analyzeSwipeX === null) return;
        const dx = event.changedTouches[0].clientX - analyzeSwipeX;
        analyzeSwipeX = null;
        if (Math.abs(dx) > 50) shiftDashboardMonth(dx < 0 ? 1 : -1);
    }, { passive: true });
    document.getElementById("analyzeCalendar")?.addEventListener("click", function (event) {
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

function renderAnalyzePage() {
    const page = document.getElementById("analyzePage");
    if (!page) return;
    const monthKey = state.selectedMonth;
    const [year, month] = monthKey.split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = new Date(year, month - 1, 1).getDay();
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
    const byDay = {};
    expenses.forEach(function (item) {
        const day = Number(String(item.date).slice(8, 10));
        if (day >= 1 && day <= daysInMonth) byDay[day] = (byDay[day] || 0) + Number(item.amount || 0);
    });
    const maxDayAmount = Math.max(0, ...Object.values(byDay));
    const todayKey = getDateKey(new Date());
    if (!analyzeSelectedDate || analyzeSelectedDate.slice(0, 7) !== monthKey) {
        analyzeSelectedDate = todayKey.slice(0, 7) === monthKey ? todayKey : monthKey + "-" + String(daysInMonth).padStart(2, "0");
    }
    const elapsedDays = todayKey.slice(0, 7) === monthKey ? Number(todayKey.slice(8, 10)) : daysInMonth;
    document.getElementById("analyzeDailyAverage").textContent = spent > 0 ? "Avg " + formatCurrency(spent / Math.max(1, elapsedDays)) + " / day" : "";
    let calendarHTML = "";
    for (let i = 0; i < firstWeekday; i += 1) calendarHTML += '<span class="analyze-day empty"></span>';
    for (let day = 1; day <= daysInMonth; day += 1) {
        const dateKey = monthKey + "-" + String(day).padStart(2, "0");
        const amount = byDay[day] || 0;
        const intensity = maxDayAmount > 0 ? amount / maxDayAmount : 0;
        const style = amount > 0 ? ' style="--heat:' + (0.12 + intensity * 0.88).toFixed(2) + '"' : "";
        calendarHTML += '<button class="analyze-day' + (amount > 0 ? " has-spend" : "") + (dateKey === analyzeSelectedDate ? " selected" : "") + (dateKey === todayKey ? " today" : "") + '" type="button" data-analyze-date="' + dateKey + '"' + style + ' aria-label="' + dateKey + '"><span class="analyze-day-num">' + day + '</span>' + (amount > 0 ? '<span class="analyze-day-amount">' + compactAmount(amount) + '</span>' : '') + '</button>';
    }
    document.getElementById("analyzeCalendar").innerHTML = calendarHTML;
    const dayItems = items.filter(function (item) { return String(item.date) === analyzeSelectedDate; }).sort(sortTransactionsNewestFirst);
    const dayTotal = dayItems.filter(function (item) { return item.type === "expense"; }).reduce(function (sum, item) { return sum + Number(item.amount || 0); }, 0);
    const dayLabel = new Date(analyzeSelectedDate + "T00:00:00").toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short" });
    document.getElementById("analyzeDayDetail").innerHTML =
        '<div class="analyze-day-detail-heading"><strong>' + escapeHTML(dayLabel) + '</strong><span>' + (dayTotal > 0 ? formatCurrency(dayTotal) : "") + '</span></div>' +
        (dayItems.length ? dayItems.slice(0, 2).map(function (item) {
            const meta = categoryMeta[item.category] || categoryMeta["Other"];
            const sign = item.type === "income" ? "+" : "-";
            return '<div class="analyze-day-row"><span class="recent-item-icon tx-row-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><span class="analyze-day-row-copy"><strong>' + escapeHTML(item.title || getCategoryDisplayName(item.category)) + '</strong><small>' + escapeHTML(getCategoryDisplayName(item.category)) + '</small></span><strong class="' + (item.type === "income" ? "analyze-income-value" : "") + '">' + sign + formatCurrency(item.amount) + '</strong></div>';
        }).join("") + (dayItems.length > 2 ? '<p class="analyze-empty">+' + (dayItems.length - 2) + ' more</p>' : "") : '<p class="analyze-empty">No transactions this day.</p>');
    const byCategory = {};
    expenses.forEach(function (item) { byCategory[item.category] = (byCategory[item.category] || 0) + Number(item.amount || 0); });
    const categoryEntries = Object.entries(byCategory).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 3);
    document.getElementById("analyzeCategories").innerHTML = categoryEntries.length ? categoryEntries.map(function (entry) {
        const meta = categoryMeta[entry[0]] || categoryMeta["Other"];
        const percent = spent > 0 ? Math.round(entry[1] / spent * 100) : 0;
        return '<div class="analyze-category-row"><span class="recent-item-icon tx-row-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><div class="analyze-category-main"><div class="analyze-category-top"><strong>' + escapeHTML(getCategoryDisplayName(entry[0])) + '</strong><span>' + formatCurrency(entry[1]) + ' · ' + percent + '%</span></div><div class="analyze-category-bar"><span style="width:' + percent + '%;background:' + meta.color + '"></span></div></div></div>';
    }).join("") : '<p class="analyze-empty">No expenses this month.</p>';
}

function setupCurrencyConverter() {
    const amount = document.getElementById("converterAmount");
    const from = document.getElementById("converterFrom");
    const to = document.getElementById("converterTo");
    const swap = document.getElementById("swapCurrenciesButton");
    const search = document.getElementById("currencyPickerSearch"), picker = document.getElementById("currencyPicker");
    if (!amount || !from || !to || !swap) return;
    [amount, from, to].forEach(function (input) { input.addEventListener("input", scheduleCurrencyConversion); input.addEventListener("change", scheduleCurrencyConversion); });
    document.querySelectorAll("[data-currency-target]").forEach(function (button) { button.addEventListener("click", function () { openCurrencyPicker(button.dataset.currencyTarget); }); });
    document.getElementById("closeCurrencyPicker")?.addEventListener("click", closeCurrencyPicker);
    picker?.addEventListener("click", function (event) { if (event.target === picker) closeCurrencyPicker(); });
    document.getElementById("currencyPickerList")?.addEventListener("click", function (event) { const option = event.target.closest("[data-currency-code]"); if (option) selectConverterCurrency(option.dataset.currencyCode); });
    search?.addEventListener("input", function () { renderCurrencyPickerList(search.value); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape") closeCurrencyPicker(); });
    swap.addEventListener("click", function () { const previous = from.value; from.value = to.value; to.value = previous; updateConverterCurrencyCards(); convertCurrency(); });
    window.addEventListener("online", function () { loadConverterCurrencies(); convertCurrency(); });
    updateConverterCurrencyCards();
    loadConverterCurrencies();
    convertCurrency();
}

document.addEventListener("DOMContentLoaded", function () { setupDashboardMonthControls(); setupPageSwipes(); setupSyncStatus(); setupMonthSelector(); updateTodayDateLabel(); scheduleSelectedDateMidnightCheck(); setupBudget(); renderBudgetLanguage(); setupGuestImport(); setupAppearancePersistence(); setupCurrencyConverter(); setupAddMenu(); updateDashboardControlsVisibility(); updateAll(); });
onAuthStateChanged(auth, function (user) {
    if (!user) { if (state.unsubscribeBudget) { state.unsubscribeBudget(); state.unsubscribeBudget = null; } state.currentBudget = null; updateBudgetUI(); return; }
    loadBudget(); const guestItems = loadGuestTransactions();
    if (guestItems.length) { document.getElementById("guestImportMessage").textContent = "You have " + guestItems.length + " transaction" + (guestItems.length === 1 ? "" : "s") + " saved on this device. Would you like to add them to your account?"; prepareModalSwitch(); rememberOverlayReturnState(); document.getElementById("guestImportModal")?.classList.remove("hidden"); state.activeModal = "guest-import"; document.body.classList.add("modal-open"); }
});

/* Active budget implementation: category budgets only. Existing document.amount is untouched. */
function setupBudget() {
    const source = document.querySelector("#dashboardPage .budget-card");
    const target = document.getElementById("budgetPageContent");
    if (source && target) target.appendChild(source);
    const card = target?.querySelector(".budget-card");
    if (card) card.innerHTML = '<div class="budget-heading"><div><span class="eyebrow">PLAN</span><h3 id="budgetTitle">Category Budgets</h3></div></div><div id="budgetEmpty" class="budget-empty"><strong>No category budgets set</strong><span>Add a category budget to track your spending.</span></div><div id="categoryBudgetSection" class="category-budget-section hidden"><div class="category-budget-title"><span class="eyebrow">CATEGORY BUDGETS</span><span id="categoryBudgetHint"></span></div><div id="categoryBudgetList" class="category-budget-list"></div></div><button id="addCategoryBudgetButton" class="secondary-button budget-add-category" type="button">+ Add Category Budget</button>';
    const modal = document.getElementById("budgetModal");
    if (!modal) return;
    modal.innerHTML = '<div class="modal-card budget-modal-card"><div class="modal-header"><div><span class="eyebrow">CATEGORY BUDGET</span><h2 id="budgetModalTitle">Add Category Budget</h2><p id="budgetMonthName"></p></div><button id="closeBudgetModal" class="icon-button" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><form id="budgetForm"><div class="form-group"><label for="budgetAmountInput">Amount</label><div class="amount-input"><span id="budgetCurrencyPrefix">RM</span><input id="budgetAmountInput" type="number" min="0.01" step="0.01" required></div></div><div class="form-group"><label>Category</label><select id="budgetCategorySelect" class="category-select-hidden" aria-hidden="true" tabindex="-1"><option value="">Select category</option></select><button id="budgetCategoryPickerButton" class="category-picker-button" type="button" aria-haspopup="dialog"><span class="category-picker-icon"><i class="fa-solid fa-shapes"></i></span><span class="category-picker-label">Select category</span><i class="fa-solid fa-chevron-down category-picker-chevron"></i></button></div><div class="modal-actions"><button id="cancelBudgetButton" class="secondary-button" type="button">Cancel</button><button id="deleteCategoryBudgetButton" class="danger-button hidden" type="button"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>Delete</span></button><button class="primary-button" type="submit">Save</button></div></form></div>';
    let editingCategory = null;
    const close = function () { closeBudgetModal(); };
    const open = function (category = null) {
        if (state.activeModal === "budget" && !modal.classList.contains("hidden")) return;
        prepareModalSwitch();
        history.pushState(createHistoryState(state.currentPage, "budget"), "", window.location.href);
        editingCategory = category;
        const select = document.getElementById("budgetCategorySelect");
        document.getElementById("budgetModalTitle").textContent = t(category ? "Edit Category Budget" : "Add Category Budget");
        document.getElementById("budgetMonthName").textContent = monthLabel();
        document.getElementById("budgetCurrencyPrefix").textContent = (formatCurrency(0).match(/^\S+/) || [state.currency])[0];
        select.innerHTML = '<option value="">' + t("Select category") + '</option>' + getBudgetCategories().map(function (name) { return '<option value="' + escapeHTML(name) + '">' + escapeHTML(getCategoryDisplayName(name)) + '</option>'; }).join("");
        select.value = category || "";
        select.disabled = Boolean(category);
        syncBudgetCategoryPickerButton();
        document.getElementById("budgetAmountInput").value = category ? getCurrentCategoryBudgets()[category] || "" : "";
        const deleteButton = document.getElementById("deleteCategoryBudgetButton");
        deleteButton.classList.toggle("hidden", !category);
        deleteButton.setAttribute("aria-label", t("Delete Category Budget"));
        deleteButton.title = t("Delete");
        modal.classList.remove("hidden");
        state.activeModal = "budget";
        document.body.classList.add("modal-open");
        applyLanguage(getLanguage());
        document.getElementById("budgetAmountInput").focus();
    };
    document.getElementById("addCategoryBudgetButton")?.addEventListener("click", function () { if (!state.currentUser || state.guestMode) return showToast("Sign in to manage budgets", true); open(); });
    document.getElementById("closeBudgetModal").addEventListener("click", close);
    document.getElementById("cancelBudgetButton").addEventListener("click", close);
    document.getElementById("deleteCategoryBudgetButton").addEventListener("click", async function () {
        if (!editingCategory || !state.currentUser || state.guestMode) return;
        const button = this;
        button.disabled = true;
        const ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        try {
            await updateDoc(ref, { ["categories." + editingCategory]: deleteField(), updatedAt: serverTimestamp() });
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
    setupBudgetCategoryPicker();
    document.getElementById("budgetForm").addEventListener("submit", async function (event) {
        event.preventDefault();
        const amount = Number(document.getElementById("budgetAmountInput").value);
        const category = editingCategory || document.getElementById("budgetCategorySelect").value;
        if (!isPositiveAmount(amount)) return showToast("Please enter a valid budget amount.", true);
        if (!category || !getBudgetCategories().includes(category)) return showToast("Please select a category.", true);
        if (!state.currentUser || state.guestMode) return showToast("Sign in to manage budgets", true);
        const [year, month] = state.selectedMonth.split("-").map(Number);
        const ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        const payload = { ["categories." + category]: amount, year, month, updatedAt: serverTimestamp() };
        try { if (state.currentBudget) await updateDoc(ref, payload); else await setDoc(ref, { categories: { [category]: amount }, year, month, updatedAt: serverTimestamp() }); close(); showToast("Category budget saved"); }
        catch (error) { console.error("Failed to save category budget:", error); showToast("Failed to save category budget", true); }
    });
    const openBudgetRow = function (event) {
        const row = event.target.closest("[data-budget-row-category]");
        if (!row || !target?.contains(row)) return;
        if (!state.currentUser || state.guestMode) return showToast(t("Sign in to manage budgets"), true);
        open(row.dataset.budgetRowCategory);
    };
    target?.addEventListener("click", openBudgetRow);
    target?.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        const row = event.target.closest("[data-budget-row-category]");
        if (!row || !target.contains(row)) return;
        event.preventDefault();
        openBudgetRow(event);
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

function setupBudgetCategoryPicker() {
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
    const card = document.querySelector("#budgetPageContent .budget-card");
    const setText = function (root, selector, key) {
        const element = root?.querySelector(selector);
        if (element) element.textContent = t(key);
    };
    if (card) {
        setText(card, ".budget-heading .eyebrow", "PLAN");
        setText(card, "#budgetTitle", "Category Budgets");
        setText(card, ".category-budget-title .eyebrow", "CATEGORY BUDGETS");
        setText(card, "#addCategoryBudgetButton", "+ Add Category Budget");
        if (state.currentUser && !state.guestMode) {
            setText(card, "#budgetEmpty strong", "No category budgets set");
            setText(card, "#budgetEmpty span", "Add a category budget to track your spending.");
        }
    }
    const modal = document.getElementById("budgetModal");
    if (!modal) return;
    setText(modal, ".modal-header .eyebrow", "CATEGORY BUDGET");
    setText(modal, 'label[for="budgetAmountInput"]', "Amount");
    setText(modal, 'label[for="budgetCategorySelect"]', "Category");
    setText(modal, "#cancelBudgetButton", "Cancel");
    setText(modal, "#deleteCategoryBudgetButton span", "Delete");
    setText(modal, 'button[type="submit"]', "Save");
    const closeButton = modal.querySelector("#closeBudgetModal");
    if (closeButton) closeButton.setAttribute("aria-label", t("Close"));
}

function updateBudgetUI() {
    const card = document.querySelector("#budgetPageContent .budget-card"), pageMonth = document.getElementById("budgetPageMonth");
    if (pageMonth) pageMonth.textContent = monthLabel();
    if (!card) return;
    const empty = card.querySelector("#budgetEmpty"), section = card.querySelector("#categoryBudgetSection"), list = card.querySelector("#categoryBudgetList");
    if (state.guestMode || !state.currentUser) { empty.classList.remove("hidden"); empty.innerHTML = '<strong>' + t("Sign in to manage category budgets") + '</strong><span>' + t("Budgets sync securely across your devices.") + '</span>'; section.classList.add("hidden"); return; }
    const spending = getCategorySpending();
    const entries = Object.entries(getCurrentCategoryBudgets()).map(function ([category, budget]) { const spent = Number(spending[category] || 0); return { category, budget, spent, percent: Math.round(spent / budget * 100), over: spent > budget }; }).sort(function (a, b) { return Number(b.over) - Number(a.over) || b.percent - a.percent || a.category.localeCompare(b.category); });
    empty.classList.toggle("hidden", entries.length > 0); section.classList.toggle("hidden", entries.length === 0);
    renderBudgetLanguage();
    if (!entries.length) { list.innerHTML = ""; return; }
    section.querySelector("#categoryBudgetHint").textContent = monthLabel();
    list.innerHTML = entries.map(function (item) { const status = item.over ? formatCurrency(item.spent - item.budget) + " over budget" : formatCurrency(item.budget - item.spent) + " remaining"; const meta = categoryMeta[item.category] || categoryMeta["Other"]; return '<div class="category-budget-row category-budget-row-trigger' + (item.over ? ' over' : '') + '" role="button" tabindex="0" data-budget-row-category="' + escapeHTML(item.category) + '" aria-label="' + escapeHTML(t("Edit Category Budget") + ": " + getCategoryDisplayName(item.category) + ", " + formatCurrency(item.spent) + " / " + formatCurrency(item.budget)) + '"><div class="category-budget-row-top"><span class="recent-item-icon tx-row-icon" style="--category-color:' + meta.color + '"><i class="fa-solid ' + meta.icon + '"></i></span><strong>' + escapeHTML(item.category) + '</strong><span>' + formatCurrency(item.spent) + ' / ' + formatCurrency(item.budget) + '</span></div><div class="category-progress"><span style="width:' + Math.min(item.percent, 100) + '%"></span></div><div class="category-budget-status">' + item.percent + '% used · ' + status + '</div></div>'; }).join("");
    list.querySelectorAll(".category-budget-row-top strong").forEach(function (label, index) { label.textContent = getCategoryDisplayName(entries[index].category); });
    list.querySelectorAll(".category-budget-status").forEach(function (status) { const raw = status.dataset.i18nSource || status.textContent; status.dataset.i18nSource = raw; status.textContent = getLanguage() === "zh" ? raw.replace("used", t("used")).replace("over budget", t("over budget")).replace("remaining", t("remaining")) : raw; });
}

/* Legacy budget implementation retained for reference only. */
function setupBudgetLegacy2() {
    const source = document.querySelector("#dashboardPage .budget-card");
    const target = document.getElementById("budgetPageContent");
    if (source && target) target.appendChild(source);
    const card = target?.querySelector(".budget-card");
    if (card) card.insertAdjacentHTML("beforeend", '<button id="addCategoryBudgetButton" class="primary-button full-width budget-add-category" type="button">+ Add Category Budget</button>');
    const modal = document.getElementById("budgetModal");
    if (!modal) return;
    modal.innerHTML = '<div class="modal-card budget-modal-card"><div class="modal-header"><div><span class="eyebrow">MONTHLY PLAN</span><h2 id="budgetModalTitle">Budget</h2><p id="budgetMonthName"></p></div><button id="closeBudgetModal" class="icon-button" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><form id="budgetForm"><div class="form-group"><label for="budgetAmountInput">Amount</label><div class="amount-input"><span id="budgetCurrencyPrefix">RM</span><input id="budgetAmountInput" type="number" min="0.01" step="0.01" required></div></div><div id="budgetCategoryField" class="form-group"><label for="budgetCategorySelect">Category</label><select id="budgetCategorySelect" class="form-input"><option value="">Select category</option></select></div><div class="modal-actions"><button id="cancelBudgetButton" class="secondary-button" type="button">Cancel</button><button id="saveBudgetBtn" class="primary-button" type="submit">Save</button></div></form></div>';
    let mode = "category", editingCategory = null;
    const close = function () { modal.classList.add("hidden"); };
    const open = function (nextMode, category = null) {
        mode = nextMode; editingCategory = category;
        const categoryField = document.getElementById("budgetCategoryField"), select = document.getElementById("budgetCategorySelect");
        document.getElementById("budgetModalTitle").textContent = mode === "total" ? (isPositiveAmount(state.currentBudget?.amount) ? "Edit Total Budget" : "Set Total Budget") : (category ? "Edit Category Budget" : "Add Category Budget");
        document.getElementById("budgetMonthName").textContent = monthLabel();
        document.getElementById("budgetCurrencyPrefix").textContent = (formatCurrency(0).match(/^\S+/) || [state.currency])[0];
        categoryField.classList.toggle("hidden", mode === "total");
        select.innerHTML = '<option value="">Select category</option>' + getBudgetCategories().map(function (name) { return '<option value="' + escapeHTML(name) + '">' + escapeHTML(name) + '</option>'; }).join("");
        if (category) { select.value = category; select.disabled = true; }
        else select.disabled = false;
        document.getElementById("budgetAmountInput").value = mode === "total" ? (state.currentBudget?.amount || "") : (category ? getCurrentCategoryBudgets()[category] || "" : "");
        modal.classList.remove("hidden"); document.getElementById("budgetAmountInput").focus();
    };
    card?.querySelector("#setBudgetButton")?.addEventListener("click", function () { if (state.guestMode || !state.currentUser) return showToast("Sign in to manage budgets", true); open("total"); });
    document.getElementById("addCategoryBudgetButton")?.addEventListener("click", function () { if (state.guestMode || !state.currentUser) return showToast("Sign in to manage budgets", true); open("category"); });
    document.getElementById("closeBudgetModal").addEventListener("click", close); document.getElementById("cancelBudgetButton").addEventListener("click", close);
    document.getElementById("budgetForm").addEventListener("submit", async function (event) {
        event.preventDefault(); const amount = Number(document.getElementById("budgetAmountInput").value); const category = document.getElementById("budgetCategorySelect").value;
        if (!isPositiveAmount(amount)) return showToast("Please enter a valid budget amount.", true);
        if (mode === "category" && (!category || !getBudgetCategories().includes(category))) return showToast("Please select a category.", true);
        if (!state.currentUser || state.guestMode || !/^\d{4}-\d{2}$/.test(state.selectedMonth)) return showToast("Sign in to manage budgets", true);
        const [year, month] = state.selectedMonth.split("-").map(Number), ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
        const payload = mode === "total" ? { amount, year, month, updatedAt: serverTimestamp() } : { ["categories." + category]: amount, year, month, updatedAt: serverTimestamp() };
        try { if (state.currentBudget) await updateDoc(ref, payload); else await setDoc(ref, mode === "total" ? payload : { categories: { [category]: amount }, year, month, updatedAt: serverTimestamp() }); close(); showToast("Budget saved"); }
        catch (error) { console.error("Failed to save budget:", error); showToast("Failed to save budget", true); }
    });
    target?.addEventListener("click", async function (event) {
        const edit = event.target.closest("[data-edit-budget]"); const remove = event.target.closest("[data-delete-budget]");
        if (edit) open("category", edit.dataset.editBudget);
        if (remove && state.currentUser && !state.guestMode) {
            const category = remove.dataset.deleteBudget, ref = doc(db, "users", state.currentUser.uid, "budgets", state.selectedMonth);
            try { await updateDoc(ref, { ["categories." + category]: deleteField(), updatedAt: serverTimestamp() }); showToast("Category budget deleted"); }
            catch (error) { console.error("Failed to delete budget:", error); showToast("Failed to delete budget", true); }
        }
    });
}

const translations = {
    zh: {
        "Dashboard":"儀表板", "Transactions":"交易", "Budget":"預算", "Settings":"設定", "Converter":"匯率換算", "Home":"首頁", "Search":"搜尋", "Hide filters":"隱藏篩選", "Search transactions":"搜尋交易", "All types":"所有類型", "All categories":"所有分類", "Selected month":"所選月份", "All time":"所有時間", "Today":"今天", "Last 7 days":"最近 7 天", "This month":"本月", "Expense":"支出", "Income":"收入", "Add Expense":"新增支出", "Add Income":"新增收入", "Edit transaction":"編輯交易", "Save Changes":"儲存變更", "Saving…":"儲存中…", "Amount":"金額", "Category":"分類", "Date":"日期", "Note":"備註", "Select category":"選擇分類", "Select date":"選擇日期", "Yesterday":"昨天", "Recent transactions":"最近交易", "Recent":"最近", "All":"全部", "Select month":"選擇月份", "This month":"本月", "View all":"查看全部", "Add a note…":"新增備註…", "Edit":"編輯", "Delete":"刪除", "Cancel":"取消", "Close":"關閉", "No transactions":"沒有交易", "No transactions found":"找不到交易", "No expenses this month":"本月沒有支出", "Expense Breakdown":"支出分類", "Expenses":"支出", "Total Balance":"總餘額", "Available balance":"可用餘額", "Healthy":"健康", "Balanced":"平衡", "Over budget":"超出預算", "Category Budgets":"分類預算", "No category budgets set":"尚未設定分類預算", "Add a category budget to track your spending.":"新增分類預算以追蹤支出。", "Add Category Budget":"新增分類預算", "Edit Category Budget":"編輯分類預算", "Category budget saved":"分類預算已儲存", "Category budget deleted":"分類預算已刪除", "remaining":"剩餘", "over budget":"超出預算", "used":"已使用", "Language":"語言", "Choose the app language":"選擇應用程式語言", "Currency":"貨幣", "Theme":"主題", "Light":"淺色", "Dark":"深色", "Tools":"工具", "Preferences":"偏好設定", "Account":"帳戶", "Currency Converter":"匯率換算", "Exchange estimate":"匯率估算", "From":"從", "To":"至", "Converted amount":"換算金額", "Choose currency":"選擇貨幣", "Search currency":"搜尋貨幣", "Offline":"離線", "Sync failed":"同步失敗", "Food":"餐飲", "Delivery":"外賣", "Dine-in":"堂食", "Home Cooking":"自己煮", "Back":"返回", "Transport":"交通", "Car Maintenance":"汽車保養", "Shopping":"購物", "Household":"家居", "Rent":"房租", "Bills":"帳單", "Entertainment":"娛樂", "Education":"教育", "Health":"健康", "Other":"其他", "Salary":"薪資", "Allowance":"津貼", "Bonus":"獎金", "Gift":"禮物", "Business":"商業"
    }
};

Object.assign(translations.zh, {
    "Welcome":"歡迎", "Good morning":"早安", "Good afternoon":"午安", "Good evening":"晚上好", "Good night":"晚安", "Show balance":"顯示餘額", "Hide balance":"隱藏餘額", "Guest":"訪客", "Sign in":"登入", "Log out":"登出", "Continue with Google":"使用 Google 繼續", "Continue as Guest":"以訪客身分繼續", "Transaction":"交易", "Add transaction":"新增交易", "Save transaction":"儲存交易", "Please enter a valid amount":"請輸入有效金額", "Please select a category":"請選擇分類", "Please select a date":"請選擇日期", "Please login first":"請先登入", "Transaction added":"交易已新增", "Transaction updated":"交易已更新", "Failed to save transaction":"儲存交易失敗", "Failed to update transaction":"更新交易失敗", "Transaction deleted":"交易已刪除", "Transaction restored":"交易已還原", "Undo":"復原", "Saving…":"儲存中…", "Synced":"已同步", "Offline":"離線", "Sync failed":"同步失敗", "Saving":"儲存中", "No transactions for this filter":"此篩選條件沒有交易", "No transactions for":"沒有符合以下條件的交易：", "No expenses this month":"本月沒有支出", "Add an expense to see your category breakdown.":"新增支出後即可查看分類圖表。", "This month":"本月", "Expense Breakdown":"支出分類", "Category Budgets":"分類預算", "Sign in to manage category budgets":"登入以管理分類預算", "Budgets sync securely across your devices.":"預算會安全同步到你的裝置。", "Please enter a valid budget amount.":"請輸入有效的預算金額。", "Please select a category.":"請選擇分類。", "Failed to save category budget":"儲存分類預算失敗", "Failed to delete category budget":"刪除分類預算失敗", "Currency Converter":"匯率換算", "Reference rate":"參考匯率", "Last updated":"最後更新", "Ready":"準備完成", "Converted amount":"換算金額", "Exchange estimate":"匯率估算", "Choose currency":"選擇貨幣", "Search currency":"搜尋貨幣", "Swap currencies":"交換貨幣", "Reference rates only. Your bank, card provider, or transfer service may use a different rate.":"僅供參考；銀行、發卡機構或匯款服務的匯率可能不同。", "Nickname":"暱稱", "Shown in your Dashboard greeting":"顯示在儀表板問候語中", "Save":"儲存", "Appearance":"外觀", "Accent colors":"主題色彩", "Personalize the dashboard gradient":"自訂儀表板色彩", "Generate colors":"產生色彩", "Choose how the app looks":"選擇應用程式外觀", "Used for all transaction totals":"用於所有交易總計", "Select category":"選擇分類", "Add a note…":"新增備註…", "Search transactions":"搜尋交易", "Filter by type":"依類型篩選", "Filter by category":"依分類篩選", "Filter by date":"依日期篩選", "Show or hide balance":"顯示或隱藏餘額", "Close":"關閉", "Delete transaction":"刪除交易", "Edit transaction":"編輯交易", "Add Category Budget":"新增分類預算", "Edit Category Budget":"編輯分類預算", "No category budgets set":"尚未設定分類預算", "Add a category budget to track your spending.":"新增分類預算以追蹤支出。"
});

Object.assign(translations.zh, {
    "Expense Tracker":"記帳管理", "Close navigation":"關閉導覽", "Search and filter transactions":"搜尋及篩選交易", "Filter by selected month":"依選定月份篩選", "No transactions for":"沒有符合以下條件的交易", "this filter":"此篩選條件", "View transaction":"查看交易", "Close transaction details":"關閉交易詳情", "Type":"類型", "Total Monthly Budget":"每月總預算", "(optional)":"（選填）", "Leave blank for no category budget":"留空則不設定分類預算", "Category budgets total:":"分類預算總計：", "Save Budget":"儲存預算", "MONTHLY PLAN":"每月規劃", "GUEST DATA":"訪客資料", "Import guest data?":"匯入訪客資料？", "You have transactions saved on this device.":"此裝置上有已儲存的交易。", "Not now":"暫不", "Import":"匯入", "Guest mode":"訪客模式", "Logged out":"已登出", "Transaction form is unavailable. Please reopen it.":"交易表單暫時無法使用，請重新開啟。", "Transaction saved offline and will sync when you reconnect":"交易已離線儲存，重新連線後會同步", "Failed to update transaction. Your changes are still in the form.":"更新交易失敗，變更仍保留在表單中。", "Guest transactions imported":"訪客交易已匯入", "Guest import failed. Your local data is safe.":"匯入訪客交易失敗，本機資料仍安全保留。", "No currencies found.":"找不到貨幣。", "Reference rate: unavailable":"參考匯率：無法取得", "Last updated:":"最後更新：", "cached":"快取", "Ready":"準備完成", "Loading…":"載入中…", "Failed to load currencies":"載入貨幣失敗", "Failed to load exchange rate":"載入匯率失敗", "Close currency picker":"關閉貨幣選擇器", "Currencies":"貨幣", "Choose source currency":"選擇來源貨幣", "Choose target currency":"選擇目標貨幣", "Amount to convert":"換算金額", "Mobile navigation":"行動導覽", "Build version":"建置版本", "REFERENCE RATES":"參考匯率", "CONVERT":"換算", "Estimate your conversion with the latest available reference rate.":"使用最新可用參考匯率估算換算結果。", "Reference rate:":"參考匯率：", "Log out":"登出", "Close":"關閉", "Add transaction":"新增交易", "Delete transaction":"刪除交易", "Transaction updated":"交易已更新", "Transaction saved":"交易已儲存", "Transaction deleted":"交易已刪除", "Failed to save transaction":"儲存交易失敗", "Please login first":"請先登入", "All types":"所有類型", "All categories":"所有分類", "Selected month":"所選月份", "All time":"所有時間", "Last 7 days":"最近 7 天", "Nickname saved":"暱稱已儲存", "Failed to restore transaction":"還原交易失敗", "Could not load budget":"無法載入預算", "Please login to save a budget":"請先登入以儲存預算", "Enter a valid budget amount":"請輸入有效的預算金額", "Category budgets must be greater than zero":"分類預算必須大於零", "Set a total or category budget":"請設定總預算或分類預算", "Budget saved":"預算已儲存", "Failed to save budget":"儲存預算失敗", "Colours saved":"色彩已儲存", "Add a note...":"新增備註…", "Filter by type":"依類型篩選", "Filter by category":"依分類篩選", "Filter by date":"依日期篩選", "Show or hide balance":"顯示或隱藏餘額"
});

Object.assign(translations.zh, {
    "Your nickname":"你的暱稱", "Sign in to save a nickname":"登入後才能儲存暱稱", "Use a nickname of 1–40 characters":"暱稱長度須為 1 至 40 個字元", "Failed to save nickname":"儲存暱稱失敗", "Personalise your dashboard palette":"自訂儀表板色彩", "Accent colours":"主題色彩", "APPEARANCE":"外觀", "Current primary and secondary colours":"目前的主要與次要色彩", "Customise Colours":"自訂色彩", "Primary Colour":"主要色彩", "Secondary Colour":"次要色彩", "Chosen":"已選擇", "Reset Default":"恢復預設", "Save Colours":"儲存色彩", "Primary colour wheel. Use arrow keys to adjust hue and saturation.":"主要色彩圓盤。使用方向鍵調整色相與飽和度。", "Secondary colour wheel. Use arrow keys to adjust hue and saturation.":"次要色彩圓盤。使用方向鍵調整色相與飽和度。", "Primary colour tone":"主要色彩明暗", "Secondary colour tone":"次要色彩明暗", "Sign in to manage category budgets":"登入以管理分類預算", "Budgets sync securely across your devices.":"預算會安全同步到你的裝置。", "Edit Category Budget":"編輯分類預算", "Delete Category Budget":"刪除分類預算", "Please enter a valid budget amount.":"請輸入有效的預算金額。", "Please select a category.":"請選擇分類。", "Failed to save category budget":"儲存分類預算失敗", "Failed to delete category budget":"刪除分類預算失敗", "Category":"分類", "Amount":"金額", "Save":"儲存", "Cancel":"取消", "Delete":"刪除", "Edit":"編輯", "PLAN":"規劃", "CATEGORY BUDGET":"分類預算", "CATEGORY BUDGETS":"分類預算", "+ Add Category Budget":"＋ 新增分類預算", "Add":"新增", "Set Budget":"設定預算", "Set Total Budget":"設定總預算", "Edit Total Budget":"編輯總預算", "Sign in to manage budgets":"登入以管理預算"
});

Object.assign(translations.zh, {
    "Updated":"更新於", "Updated —":"更新於 —", "Reference rate only":"僅供參考匯率", "Nickname saved locally.":"暱稱已儲存在本機。"
});

Object.assign(translations.zh, {
    "Expense Analysis":"开销分析", "Total Expenses":"总支出", "No expenses this month":"本月暂无支出", "Open expense analysis":"打开开销分析"
});

Object.assign(translations.zh, {
    "Search transaction": "搜尋交易", "Total Income": "總收入", "Income Analysis": "收入分析",
    "Income categories": "收入分類", "Expense categories": "支出分類", "No income this month": "本月沒有收入",
    "Previous month": "上一月", "Next month": "下一月", "Select month": "選擇年月",
    "Cached rate": "快取匯率", "Rate unavailable": "匯率暫不可用",
    "Transaction saved and will sync when you reconnect": "交易已儲存，重新連線後會同步"
});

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
    const select = document.getElementById("languageSelect"); if (select) select.value = getLanguage();
    updateAll(); updateMonthUI(); refreshTransactionFilterLanguage(); refreshNicknameLanguage(); updateBudgetUI(); updateTodayDateLabel();
    const modalTitle = document.querySelector("#transactionModal:not(.hidden) h2"); if (modalTitle) modalTitle.textContent = getTransactionModalTitle();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) { const raw = node.__sourceText || node.nodeValue; node.__sourceText = raw; const trimmed = raw.trim(), translated = t(trimmed); node.nodeValue = raw.replace(trimmed, translated); });
    document.querySelectorAll("[placeholder],[aria-label]").forEach(function (element) { ["placeholder", "aria-label"].forEach(function (attribute) { const key = "i18n" + attribute.replace(/-([a-z])/g, function (_, letter) { return letter.toUpperCase(); }), value = element.dataset[key] || element.getAttribute(attribute); if (value) { element.dataset[key] = value; element.setAttribute(attribute, t(value)); } }); });
    renderBudgetLanguage();
    updateMonthUI();
    renderExpenseAnalysis();
    syncSettingsPickerButtons();
}

function updateBudgetUILegacy2() {
    const card = document.querySelector("#budgetPageContent .budget-card"), pageMonth = document.getElementById("budgetPageMonth");
    if (pageMonth) pageMonth.textContent = monthLabel();
    if (!card) return;
    const button = card.querySelector("#setBudgetButton"), empty = card.querySelector("#budgetEmpty"), details = card.querySelector("#budgetDetails"), section = card.querySelector("#categoryBudgetSection"), list = card.querySelector("#categoryBudgetList");
    if (state.guestMode || !state.currentUser) { empty.classList.remove("hidden"); empty.innerHTML = '<strong>Sign in to manage budgets</strong><span>Budgets sync securely across your devices.</span>'; details.classList.add("hidden"); section.classList.add("hidden"); button.textContent = "Set Total Budget"; return; }
    const categoriesMap = getCurrentCategoryBudgets(), categorySpending = getCategorySpending(), entries = Object.keys(categoriesMap).map(function (category) { const budget = categoriesMap[category], spent = Number(categorySpending[category] || 0), percent = Math.round(spent / budget * 100); return { category, budget, spent, percent, over: spent > budget }; }).sort(function (a,b) { return Number(b.over)-Number(a.over) || b.percent-a.percent || a.category.localeCompare(b.category); });
    const hasTotal = isPositiveAmount(state.currentBudget?.amount); button.textContent = hasTotal ? "Edit Total Budget" : "Set Total Budget"; empty.classList.toggle("hidden", hasTotal || entries.length); details.classList.toggle("hidden", !hasTotal); section.classList.toggle("hidden", !entries.length);
    if (hasTotal) { const amount = Number(state.currentBudget.amount), spent = getExpenses(), remaining = amount-spent, percent = Math.round(spent/amount*100); card.querySelector("#budgetProgress").textContent = formatCurrency(spent)+" / "+formatCurrency(amount); card.querySelector("#budgetUsage").textContent = percent+"% used"; card.querySelector("#budgetProgressBar").style.width = Math.min(percent,100)+"%"; card.querySelector("#budgetRemaining").textContent = remaining >= 0 ? formatCurrency(remaining)+" remaining" : formatCurrency(-remaining)+" over budget"; }
    if (entries.length) { section.querySelector("#categoryBudgetHint").textContent = monthLabel(); list.innerHTML = entries.map(function (item) { const status = item.over ? formatCurrency(item.spent-item.budget)+" over budget" : formatCurrency(item.budget-item.spent)+" remaining"; return '<div class="category-budget-row'+(item.over?' over':'')+'"><div class="category-budget-row-top"><strong>'+escapeHTML(item.category)+'</strong><span>'+formatCurrency(item.spent)+' / '+formatCurrency(item.budget)+'</span></div><div class="category-progress"><span style="width:'+Math.min(item.percent,100)+'%"></span></div><div class="category-budget-status">'+item.percent+'% used · '+status+'</div><div class="budget-row-actions"><button type="button" class="text-button" data-edit-budget="'+escapeHTML(item.category)+'">Edit</button><button type="button" class="text-button budget-delete" data-delete-budget="'+escapeHTML(item.category)+'">Delete</button></div></div>'; }).join(""); }
}
