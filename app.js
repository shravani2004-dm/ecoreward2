// app.js

// Import Firebase SDKs - UPDATED TO USE STANDARD MODULAR PATHS (version 10+)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.3/firebase-app.js";
import { 
    getAuth, 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.3/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    setDoc, 
    getDoc, 
    updateDoc,
    collection, 
    getDocs,
    query, // Added for querying public data
    where, // Added for filtering public data by userId
} from "https://www.gstatic.com/firebasejs/10.12.3/firebase-firestore.js"; 

// --- CONFIGURATION ---
// Your web app's Firebase configuration (PASTE YOUR SNIPPET HERE)
const firebaseConfig = {
    apiKey: "AIzaSyCLBCRzeiESDcdwI8L_1ltFOAzu9WSRO4s",
    authDomain: "smartwasterewardsystem.firebaseapp.com",
    projectId: "smartwasterewardsystem",
    storageBucket: "smartwasterewardsystem.firebasestorage.app",
    messagingSenderId: "1072656937629",
    appId: "1:1072656937629:web:e8080d4909f44299e645a74"
};
const REDEMPTION_RATE = 10; // 10 points = 1 unit of currency/credit

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app); 

// Determine the current page
const currentPage = window.location.pathname.includes('qrcode.html') ? 'qrcode' : 
                    window.location.pathname.includes('dashboard.html') ? 'dashboard' : 
                    window.location.pathname.includes('profile.html') ? 'profile' : 
                    window.location.pathname.includes('analysis.html') ? 'analysis' : 'auth';

// --- Utility Functions ---
function displayAuthMessage(message, type = 'default', targetId = 'auth-status') {
    let statusElement = document.getElementById(targetId);
    
    // Logic to find the correct status element based on the active form (kept from previous version)
    if (currentPage === 'auth') {
        const registerForm = document.getElementById('register-form');
        const loginForm = document.getElementById('login-form');
        const resetForm = document.getElementById('forgot-password-form');
        
        if (registerForm && registerForm.classList.contains('active')) {
            statusElement = document.getElementById('register-status');
        } else if (loginForm && loginForm.classList.contains('active')) {
            statusElement = document.getElementById('login-status');
        } else if (resetForm && resetForm.classList.contains('active')) {
            statusElement = document.getElementById('reset-status');
        }
    }
    
    // Logic to display status message on redemption
    if (targetId === 'redemption-status') {
        statusElement = document.getElementById('redemption-status');
    }

    if (statusElement) {
        statusElement.textContent = message;
        statusElement.className = ''; 
        statusElement.classList.add('status-message', type); 
        setTimeout(() => { statusElement.textContent = ''; statusElement.className = 'status-message'; }, 5000);
    } else {
        console.warn(`Status element not found for ID: ${targetId}`);
    }
}

function setupLogout(redirectUrl = "index.html") {
    const logoutBtn = document.getElementById('logoutBtn') || document.querySelector('.logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await signOut(auth);
                window.location.href = redirectUrl; 
            } catch (error) {
                console.error('Logout error:', error);
                displayAuthMessage(`Error logging out: ${error.message}`, 'error', 'auth-status'); 
            }
        });
    }
}

// *** Firestore Data Management (User Creation/Fetching) ***
async function createInitialUserDocument(user, fullName) { 
    // We are using 'users' collection instead of the complex path for simplicity in vanilla JS demo,
    // but the principle remains: each user gets a private document.
    const userDocRef = doc(db, "users", user.uid);
    try {
        await setDoc(userDocRef, {
            email: user.email,
            // Use the fullName from the registration input
            fullName: fullName || user.email.split('@')[0], 
            householdId: `HH-${user.uid.substring(0, 8).toUpperCase()}`,
            address: "Update your address",
            phoneNumber: "N/A",
            memberSince: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
            accountStatus: "Active",
            pointsBalance: 0, 
            totalDisposedKg: 0,
            segregationAccuracy: 0,
            co2SavedKg: 0,
            waterSavedL: 0,
            lastLogin: new Date().toISOString()
        }, { merge: true });
        console.log("Initial user document created/updated for:", user.uid);
    } catch (error) {
        console.error("Error creating initial user document:", error);
    }
}

async function fetchUserData(user) {
    const userDocRef = doc(db, "users", user.uid);
    try {
        const docSnap = await getDoc(userDocRef);
        if (!docSnap.exists()) {
            // If document doesn't exist, create it without the name (should ideally run at register)
            await createInitialUserDocument(user, null);
            return (await getDoc(userDocRef)).data(); 
        }
        return docSnap.data();
    } catch (error) {
        console.error("Error fetching user data:", error);
        return null;
    }
}

// NEW FUNCTION: Fetch Collection Data (Public Read)
async function fetchCollectionData(userId) {
    // Data is stored in: /artifacts/{appId}/public/data/collections
    const collectionsRef = collection(db, "artifacts/default-smart-waste-app-id/public/data/collections");
    // Filter by the current user's ID
    const q = query(collectionsRef, where("userId", "==", userId));
    
    try {
        const snapshot = await getDocs(q);
        const history = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        // Sort by timestamp descending
        history.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        return history;
    } catch (error) {
        console.error("Error fetching collection history:", error);
        return [];
    }
}

// NEW FUNCTION: Update Dashboard UI (Step 3 & 6)
function updateDashboardUI(userData, collectionHistory) {
    if (!userData) return;

    // --- Core Data Aggregation ---
    let totalSegregatedKg = 0;
    let wetKg = 0;
    let dryKg = 0;
    let ewasteKg = 0;
    let segregatedCount = 0;
    let totalCount = 0;

    collectionHistory.forEach(col => {
        const weight = col.weightKg || 0;
        totalCount++;
        if (col.wasteType !== 'Unsegregated') {
            segregatedCount++;
            totalSegregatedKg += weight;
            if (col.wasteType === 'Wet') wetKg += weight;
            else if (col.wasteType === 'Dry') dryKg += weight;
            else if (col.wasteType === 'E-Waste') ewasteKg += weight;
        }
    });

    const segregationAccuracy = totalCount > 0 ? (segregatedCount / totalCount) * 100 : 0;
    
    // --- UI Population ---
    document.getElementById('user-display-name').textContent = userData.fullName || userData.email.split('@')[0];
    document.getElementById('points-available').textContent = userData.pointsBalance.toLocaleString() || '0';
    document.getElementById('total-earned-points').textContent = userData.pointsBalance.toLocaleString() || '0'; 

    document.getElementById('wet-waste-kg').textContent = wetKg.toFixed(1);
    document.getElementById('dry-waste-kg').textContent = dryKg.toFixed(1);
    document.getElementById('ewaste-kg').textContent = ewasteKg.toFixed(1);
    document.getElementById('segregation-accuracy').textContent = `${segregationAccuracy.toFixed(0)}%`;


    // --- Latest Collections List ---
    const listElement = document.getElementById('latest-collection-list');
    if (listElement) {
        listElement.innerHTML = '';
        if (collectionHistory.length === 0) {
            listElement.innerHTML = '<li style="font-size: 14px; color: #777;">No recent activity.</li>';
        } else {
            // Show only the 3 latest items
            collectionHistory.slice(0, 3).forEach(col => {
                const li = document.createElement('li');
                const date = new Date(col.timestamp).toLocaleDateString();
                const points = col.pointsEarned ? col.pointsEarned.toLocaleString() : '0';
                
                let typeClass = 'text-green-600';
                if (col.wasteType === 'Dry') typeClass = 'text-blue-600';
                if (col.wasteType === 'Unsegregated') typeClass = 'text-red-600';

                li.innerHTML = `<i class="fas fa-trash-alt" style="margin-right: 8px; color: #4CAF50;"></i>
                                ${date}: <span class="${typeClass}">${col.wasteType}</span> - ${col.weightKg.toFixed(1)} kg. 
                                <span style="font-weight: 600; color: #FF9800;">+${points} PTS</span>`;
                li.style.cssText = 'padding: 8px 0; border-bottom: 1px dashed #eee; font-size: 14px; list-style: none; display: flex; align-items: center;';
                listElement.appendChild(li);
            });
        }
    }
}

// NEW FUNCTION: Update Analysis UI (Step 5)
function updateAnalysisUI(userData, collectionHistory) {
    if (!userData) return;

    // --- Environmental Impact ---
    document.getElementById('co2-saved-kg').textContent = (userData.co2SavedKg || 0).toFixed(1);
    document.getElementById('water-saved-l').textContent = (userData.waterSavedL || 0).toLocaleString();

    // --- Detailed History Table ---
    const tableBody = document.querySelector('#collection-table tbody');
    if (tableBody) {
        tableBody.innerHTML = '';
        if (collectionHistory.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #aaa;">No collections recorded yet.</td></tr>';
            return;
        }

        collectionHistory.forEach(col => {
            const tr = document.createElement('tr');
            const date = new Date(col.timestamp).toLocaleDateString();
            const points = col.pointsEarned ? col.pointsEarned.toLocaleString() : '0';
            
            let badgeClass = 'badge-unsegregated';
            if (col.wasteType === 'Wet') badgeClass = 'badge-wet';
            else if (col.wasteType === 'Dry') badgeClass = 'badge-dry';
            else if (col.wasteType === 'E-Waste') badgeClass = 'badge-e';

            tr.innerHTML = `
                <td>${date}</td>
                <td><span class="waste-type-badge ${badgeClass}">${col.wasteType}</span></td>
                <td style="text-align: right; color: #4CAF50;">${col.weightKg.toFixed(1)}</td>
                <td style="text-align: right; font-weight: 600; color: #FF9800;">${points}</td>
            `;
            tableBody.appendChild(tr);
        });
    }
}

// NEW FUNCTION: Handle Redemption (Step 6 Logic)
async function handleRedeemPoints(userData) {
    const redeemBtn = document.getElementById('redeem-btn');
    const redemptionAmountInput = document.getElementById('redemption-amount');
    const rewardTypeSelect = document.getElementById('reward-type');

    if (!redeemBtn || !redemptionAmountInput || !rewardTypeSelect) return;

    const unitsToRedeem = parseInt(redemptionAmountInput.value);
    const rewardType = rewardTypeSelect.value;
    const pointsToRedeem = unitsToRedeem * REDEMPTION_RATE;
    const currentPoints = userData.pointsBalance;

    if (unitsToRedeem <= 0 || isNaN(unitsToRedeem)) {
        displayAuthMessage("Please enter a valid redemption unit amount.", 'error', 'redemption-status');
        return;
    }

    if (pointsToRedeem > currentPoints) {
        displayAuthMessage(`Insufficient points. You need ${pointsToRedeem} PTS.`, 'error', 'redemption-status');
        return;
    }

    // Disable button to prevent double-click
    redeemBtn.disabled = true;
    displayAuthMessage(`Processing redemption for ${pointsToRedeem} points...`, 'default', 'redemption-status');

    try {
        // 1. Update User Profile (Private Write)
        const newPoints = currentPoints - pointsToRedeem;
        const userDocRef = doc(db, "users", auth.currentUser.uid);
        await updateDoc(userDocRef, {
            pointsBalance: newPoints,
            lastRedemption: new Date().toISOString()
        });

        // 2. Create Redemption Record (Public Write)
        const redemptionRef = collection(db, "artifacts/default-smart-waste-app-id/public/data/redemptions");
        await setDoc(doc(redemptionRef), {
            userId: auth.currentUser.uid,
            timestamp: Date.now(),
            pointsDeducted: pointsToRedeem,
            redeemedFor: rewardType,
            redemptionValueUnits: unitsToRedeem,
            status: 'Pending',
        });

        displayAuthMessage(`Success! Redeemed ${pointsToRedeem} PTS for ${unitsToRedeem} units of ${rewardType}.`, 'success', 'redemption-status');
        redemptionAmountInput.value = ''; // Clear input
        
        // Refresh UI via the main AuthStateChanged listener when user data is fetched again
    } catch (error) {
        console.error("Redemption Error:", error);
        displayAuthMessage(`Redemption failed: ${error.message}`, 'error', 'redemption-status');
    } finally {
        redeemBtn.disabled = false;
    }
}

// Function to attach redemption listeners
function setupRedemptionListeners(userData) {
    const redeemBtn = document.getElementById('redeem-btn');
    const redemptionAmountInput = document.getElementById('redemption-amount');
    const pointsRequiredSpan = document.getElementById('points-required');

    if (redemptionAmountInput && pointsRequiredSpan) {
        const updatePointsRequired = () => {
            const units = parseInt(redemptionAmountInput.value) || 0;
            const points = units * REDEMPTION_RATE;
            pointsRequiredSpan.textContent = points.toLocaleString();
            
            if (redeemBtn) {
                redeemBtn.disabled = points > userData.pointsBalance || units <= 0;
            }
        };

        redemptionAmountInput.addEventListener('input', updatePointsRequired);
        // Initial setup
        updatePointsRequired();
    }
    
    if (redeemBtn) {
        redeemBtn.onclick = () => handleRedeemPoints(userData);
    }
}


// Function to update user profile screen
function updateProfileUI(userData) {
    if (!userData) return;
    
    // Update header stats
    document.getElementById('profile-full-name').textContent = userData.fullName;
    document.getElementById('profile-total-points').textContent = userData.pointsBalance.toLocaleString();
    document.getElementById('profile-kg-sorted').textContent = (userData.totalDisposedKg || 0).toFixed(1);
    
    // Update info card
    document.getElementById('profile-display-name').textContent = userData.fullName;
    document.getElementById('profile-email').textContent = userData.email;
    document.getElementById('profile-phone').textContent = userData.phoneNumber || 'N/A';
    document.getElementById('profile-member-since').textContent = userData.memberSince || 'N/A';
}

// Function to generate the QR Code
function generateQRCode(userId) {
    const qrContainer = document.getElementById('qrcode-container');
    const userEmailSpan = document.getElementById('user-display-email');
    
    if (!qrContainer || !userId) return;

    // Clear existing QR code
    qrContainer.innerHTML = ''; 

    // Instantiate QRCode
    new QRCode(qrContainer, {
        text: userId, // The unique identifier for the GCV to scan
        width: 200,
        height: 200,
        colorDark: "#202020",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.H
    });

    if (userEmailSpan && auth.currentUser) {
        userEmailSpan.textContent = auth.currentUser.email;
    }
}

// Combined Update UI function
async function updateUI(user) {
    const userData = await fetchUserData(user);
    if (!userData) return;
    
    // Fetch and aggregate public collection data
    const collectionHistory = await fetchCollectionData(user.uid);
    
    if (currentPage === 'dashboard') {
        updateDashboardUI(userData, collectionHistory);
        setupRedemptionListeners(userData);
    } else if (currentPage === 'profile') {
        updateProfileUI(userData);
    } else if (currentPage === 'analysis') {
        updateAnalysisUI(userData, collectionHistory);
    } else if (currentPage === 'qrcode') {
        generateQRCode(user.uid);
    }
    // Removed call to fetchAllUserEmails
}


// =========================================================================
// --- ROUTING AND PAGE-SPECIFIC EXECUTION ---
// =========================================================================

// FORGOT PASSWORD / RESET LOGIC 
async function handlePasswordReset() {
    const email = document.getElementById('reset-email').value;
    displayAuthMessage('Sending reset email...', 'default', 'reset-status');
    
    if (!email) {
        displayAuthMessage('Please enter your email.', 'error', 'reset-status');
        return;
    }

    try {
        await sendPasswordResetEmail(auth, email);
        displayAuthMessage(`Password reset link sent to ${email}. Check your inbox.`, 'success', 'reset-status');
    } catch (error) {
        console.error("Password reset error:", error);
        displayAuthMessage(`Error: ${error.message}. Please check the email address.`, 'error', 'reset-status');
    }
}

// REMOVED: The fetchAllUserEmails function block has been completely deleted.


if (currentPage === 'auth') {
    // --- AUTH PAGE ELEMENTS ---
    const registerForm = document.getElementById('register-form'); 
    const loginForm = document.getElementById('login-form');
    const resetForm = document.getElementById('forgot-password-form'); 
    
    // --- LINKS/BUTTONS ---
    const showLoginLink = document.getElementById('show-login');
    const showRegisterLink = document.getElementById('show-register');
    const forgotPasswordLink = document.getElementById('forgot-password'); 
    const backToLoginLink = document.getElementById('back-to-login'); 
    const registerBtn = document.getElementById('register-btn'); 
    const loginBtn = document.getElementById('login-btn');       
    const resetBtn = document.getElementById('reset-btn'); 

    // Function to switch visible form
    function showForm(formToShow) {
        if(registerForm) registerForm.classList.remove('active');
        if(loginForm) loginForm.classList.remove('active');
        if(resetForm) resetForm.classList.remove('active');
        if(formToShow) formToShow.classList.add('active');
        displayAuthMessage(''); // Clear previous messages
    }

    // --- NEW LINK EVENT LISTENERS ---
    if(forgotPasswordLink) forgotPasswordLink.addEventListener('click', (e) => { 
        e.preventDefault(); 
        showForm(resetForm); 
        document.getElementById('reset-email').focus(); 
    });
    if(backToLoginLink) backToLoginLink.addEventListener('click', (e) => { 
        e.preventDefault(); 
        showForm(loginForm); 
    }); 
    
    // --- NEW BUTTON EVENT LISTENER ---
    if(resetBtn) resetBtn.addEventListener('click', handlePasswordReset); 

    // --- EXISTING EVENT LISTENERS (simplified) ---
    if(showLoginLink) showLoginLink.addEventListener('click', (e) => { e.preventDefault(); showForm(loginForm); });
    if(showRegisterLink) showRegisterLink.addEventListener('click', (e) => { e.preventDefault(); showForm(registerForm); });
    
    if(registerBtn) registerBtn.addEventListener('click', async () => {
        const fullName = document.getElementById('register-name').value; // HIGHLIGHT: Read the new input field
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;
        displayAuthMessage('Registering...', 'default', 'register-status');
        try {
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            // HIGHLIGHT: Pass fullName to user document creation
            await createInitialUserDocument(userCredential.user, fullName);
            displayAuthMessage('Registration successful! Redirecting...', 'success', 'register-status');
        } catch (error) { 
            console.error(error);
            displayAuthMessage(`Error registering: ${error.message}`, 'error', 'register-status'); 
        }
    });

    if(loginBtn) loginBtn.addEventListener('click', async () => {
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        displayAuthMessage('Logging in...', 'default', 'login-status');
        try {
            await signInWithEmailAndPassword(auth, email, password);
            displayAuthMessage('Login successful! Redirecting...', 'success', 'login-status');
        } catch (error) { 
            console.error(error);
            displayAuthMessage(`Error logging in: ${error.message}`, 'error', 'login-status'); 
        }
    });
    
    // Auth State Listener (Redirects to QR Code Page)
    onAuthStateChanged(auth, (user) => {
        if (user) {
            setTimeout(() => {
                window.location.href = "qrcode.html";
            }, 500);
            return; 
        } else {
            if(registerForm && !loginForm.classList.contains('active') && !resetForm.classList.contains('active')) {
                showForm(registerForm);
            }
        }
    });
    
    // Removed: Code to call fetchAllUserEmails was here.

} else if (currentPage === 'qrcode') {
    // --- QR CODE PAGE LOGIC (qrcode.html) ---
    setupLogout("index.html");
    
    const continueBtn = document.getElementById('continueBtn');
    if(continueBtn) {
        continueBtn.addEventListener('click', () => {
            window.location.href = "dashboard.html";
        });
    }

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            updateUI(user);
        } else {
            window.location.href = "index.html";
            return; 
        }
    });

} else if (currentPage === 'dashboard' || currentPage === 'profile' || currentPage === 'analysis') {
    // --- DASHBOARD/PROFILE/ANALYSIS PAGE LOGIC ---
    setupLogout("index.html");

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            updateUI(user);
        } else {
            window.location.href = "index.html";
            return; 
        }
    });
}