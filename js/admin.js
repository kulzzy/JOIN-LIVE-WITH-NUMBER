// ======================================================
// KULZZY RADIO NETWORK — LIVE COMMUNITY ADMIN
// Complete replacement: js/admin.js
// Login loads independently of the WebRTC engine.
// Firebase configuration and database paths are unchanged.
// ======================================================

import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

import {
  ref,
  onValue,
  update
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-database.js";

function startAdmin() {
  const $ = id => document.getElementById(id);

  const loginBox = $("loginBox");
  const adminPanel = $("adminPanel");
  const adminEmail = $("adminEmail");
  const adminPassword = $("adminPassword");
  const loginButton = $("loginButton");
  const logoutButton = $("logoutButton");
  const adminMessage = $("adminMessage");
  const controlMessage = $("controlMessage");
  const generalMuteButton = $("generalMuteButton");
  const allowOneButton = $("allowOneButton");
  const callersList = $("callersList");
  const callerCount = $("callerCount");

  if (!loginBox || !adminPanel || !adminEmail || !adminPassword ||
      !loginButton || !callersList || !callerCount) {
    console.error("Admin page is missing one or more required HTML elements.");
    if (adminMessage) {
      adminMessage.textContent =
        "Admin page setup error: a required page element is missing. Refresh the page.";
    }
    return;
  }

  let callers = {};
  let generalMute = true;
  let allowOneMode = false;
  let selectedCaller = null;
  let connectedCaller = null;
  let callersUnsubscribe = null;
  let webRTCModulePromise = null;
  let loginInProgress = false;

  const showLoginMessage = message => {
    if (adminMessage) adminMessage.textContent = message || "";
  };

  const showControlMessage = message => {
    if (controlMessage) controlMessage.textContent = message || "";
  };

  // WebRTC is loaded only when an administrator actually connects a caller.
  // This prevents a WebRTC module loading/syntax/network problem from
  // stopping the Firebase login button from being initialized.
  function getWebRTC() {
    if (!webRTCModulePromise) {
      webRTCModulePromise = import("./webrtc.js").catch(error => {
        webRTCModulePromise = null;
        console.error("WebRTC module could not be loaded:", error);
        throw new Error(
          "The caller microphone engine could not be loaded. Login is working, but check js/webrtc.js."
        );
      });
    }
    return webRTCModulePromise;
  }

  async function connectCallerMicrophone(uid) {
    const webRTC = await getWebRTC();
    return webRTC.connectHost(uid);
  }

  async function closeCallerMicrophone(uid) {
    if (!uid) return;
    const webRTC = await getWebRTC();
    return webRTC.closeWebRTC(uid);
  }

  function escapeHTML(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function updateControlUI() {
    if (generalMuteButton) {
      generalMuteButton.classList.toggle("active", generalMute);
    }
    if (allowOneButton) {
      allowOneButton.classList.toggle("active", allowOneMode);
    }
  }

  function renderCallers() {
    const ids = Object.keys(callers);
    callerCount.textContent = String(ids.length);

    if (!ids.length) {
      callersList.innerHTML =
        '<div class="empty-callers">📭 No callers connected.</div>';
      return;
    }

    callersList.innerHTML = "";

    ids.forEach(uid => {
      const caller = callers[uid];
      if (!caller) return;

      const isMuted = caller.muted === true;
      const isOnline =
        caller.online !== false && caller.status !== "disconnected";
      const isAllowed =
        caller.allowedToSpeak === true && caller.muted === false;

      let statusText = "⏳ WAITING";
      if (!isOnline) statusText = "⚫ OFFLINE";
      else if (isAllowed) statusText = "🎙️ SPEAKING";
      else if (isMuted) statusText = "🔇 MUTED";

      const card = document.createElement("div");
      card.className = "caller-card";
      card.innerHTML = `
        <div class="caller-information">
          <div class="caller-icon">👤</div>
          <div>
            <div class="caller-phone">${escapeHTML(caller.phone || "Unknown caller")}</div>
            <div class="caller-status">${statusText}</div>
          </div>
        </div>
        <div class="caller-controls">
          <button class="allow-button" data-action="allow" data-uid="${escapeHTML(uid)}">🎙️ ALLOW</button>
          <button class="mute-button" data-action="mute" data-uid="${escapeHTML(uid)}">
            ${isMuted ? "🔊 UNMUTE" : "🔇 MUTE"}
          </button>
          <button class="disconnect-button" data-action="disconnect" data-uid="${escapeHTML(uid)}">❌ DISCONNECT</button>
        </div>`;
      callersList.appendChild(card);
    });
  }

  function stopCallerListener() {
    if (typeof callersUnsubscribe === "function") {
      try { callersUnsubscribe(); }
      catch (error) { console.warn("Could not stop callers listener:", error); }
    }
    callersUnsubscribe = null;
  }

  function startCallerListener() {
    if (callersUnsubscribe || !auth.currentUser) return;

    showControlMessage("📡 Connecting to the live callers list...");

    callersUnsubscribe = onValue(
      ref(db, "callers"),
      snapshot => {
        const data = snapshot.val() || {};

        // Preserve the existing caller-list behaviour: merge updates so
        // previously displayed caller records are not erased by an empty
        // or partial snapshot.
        Object.keys(data).forEach(uid => {
          if (data[uid]) {
            callers[uid] = {
              ...(callers[uid] || {}),
              ...data[uid]
            };
          }
        });

        renderCallers();
        showControlMessage("✅ Live callers list is connected.");
      },
      error => {
        console.error("Firebase callers listener error:", error);
        stopCallerListener();
        showControlMessage(
          "❌ Firebase cannot read callers: " +
          (error.message || error.code || "Database error")
        );
        callersList.innerHTML =
          '<div class="empty-callers">❌ Unable to load callers. Check Firebase Database rules and connection.</div>';
      }
    );
  }

  async function activateGeneralMute() {
    try {
      generalMute = true;
      allowOneMode = false;

      const updates = {};
      Object.keys(callers).forEach(uid => {
        updates[`callers/${uid}/muted`] = true;
        updates[`callers/${uid}/allowedToSpeak`] = false;
        updates[`callers/${uid}/status`] = "muted";
      });

      if (Object.keys(updates).length) {
        await update(ref(db), updates);
      }

      if (connectedCaller) {
        const oldUid = connectedCaller;
        connectedCaller = null;
        selectedCaller = null;
        try { await closeCallerMicrophone(oldUid); }
        catch (error) { console.error("Close microphone error:", error); }
      }

      Object.keys(callers).forEach(uid => {
        callers[uid] = {
          ...callers[uid],
          muted: true,
          allowedToSpeak: false,
          status: "muted"
        };
      });

      updateControlUI();
      renderCallers();
      showControlMessage("🔇 General Mute is active. All callers are muted.");
    } catch (error) {
      console.error("General mute error:", error);
      showControlMessage("❌ Unable to activate General Mute: " + (error.message || ""));
    }
  }

  async function allowCaller(uid) {
    const caller = callers[uid];

    if (!caller) {
      showControlMessage("❌ Caller is no longer available.");
      return;
    }

    if (caller.online === false || caller.status === "disconnected") {
      showControlMessage("📱 This caller is offline. Their number remains in the list.");
      return;
    }

    try {
      const updates = {};

      if (allowOneMode) {
        Object.keys(callers).forEach(otherUid => {
          if (otherUid === uid) return;
          updates[`callers/${otherUid}/muted`] = true;
          updates[`callers/${otherUid}/allowedToSpeak`] = false;
          updates[`callers/${otherUid}/status`] = "muted";
        });
      }

      updates[`callers/${uid}/muted`] = false;
      updates[`callers/${uid}/allowedToSpeak`] = true;
      updates[`callers/${uid}/status`] = "speaking";
      updates[`callers/${uid}/online`] = true;

      await update(ref(db), updates);

      if (connectedCaller && connectedCaller !== uid) {
        const oldUid = connectedCaller;
        connectedCaller = null;
        selectedCaller = null;
        try { await closeCallerMicrophone(oldUid); }
        catch (error) { console.error("Previous WebRTC close error:", error); }
      }

      showControlMessage("🎙️ Caller allowed. Connecting microphone...");
      await connectCallerMicrophone(uid);

      connectedCaller = uid;
      selectedCaller = uid;

      Object.keys(updates).forEach(path => {
        const parts = path.split("/");
        if (parts[0] === "callers" && callers[parts[1]]) {
          callers[parts[1]][parts[2]] = updates[path];
        }
      });

      renderCallers();
      showControlMessage(
        "🎙️ Caller is allowed. Waiting for them to press PLAY LIVE AUDIO."
      );
    } catch (error) {
      console.error("Allow caller error:", error);
      showControlMessage("❌ Unable to connect this caller: " + (error.message || ""));
    }
  }

  async function toggleMute(uid) {
    const caller = callers[uid];
    if (!caller) {
      showControlMessage("❌ Caller is no longer available.");
      return;
    }

    const currentlyMuted = caller.muted === true;

    try {
      if (currentlyMuted) {
        if (allowOneMode && selectedCaller && selectedCaller !== uid) {
          showControlMessage("GENERAL MUTE + ALLOW 1 PERSON allows only one caller.");
          return;
        }

        await update(ref(db, `callers/${uid}`), {
          muted: false,
          allowedToSpeak: true,
          status: "speaking",
          online: true
        });

        if (connectedCaller !== uid) {
          if (connectedCaller) {
            const oldUid = connectedCaller;
            connectedCaller = null;
            try { await closeCallerMicrophone(oldUid); }
            catch (error) { console.error("Previous WebRTC close error:", error); }
          }

          showControlMessage("🎙️ Connecting caller...");
          await connectCallerMicrophone(uid);
          connectedCaller = uid;
          selectedCaller = uid;
        }

        caller.muted = false;
        caller.allowedToSpeak = true;
        caller.status = "speaking";
        showControlMessage("🔊 Caller microphone is unmuted.");
      } else {
        await update(ref(db, `callers/${uid}`), {
          muted: true,
          allowedToSpeak: false,
          status: "muted"
        });

        if (connectedCaller === uid) {
          connectedCaller = null;
          selectedCaller = null;
          try { await closeCallerMicrophone(uid); }
          catch (error) { console.error("WebRTC mute error:", error); }
        }

        caller.muted = true;
        caller.allowedToSpeak = false;
        caller.status = "muted";
        showControlMessage("🔇 Caller microphone muted.");
      }

      renderCallers();
    } catch (error) {
      console.error("Mute/unmute error:", error);
      showControlMessage("❌ Unable to change caller microphone: " + (error.message || ""));
    }
  }

  async function disconnectCaller(uid) {
    try {
      // Keep the caller record in Firebase; only mark it disconnected.
      await update(ref(db, `callers/${uid}`), {
        online: false,
        status: "disconnected",
        muted: true,
        allowedToSpeak: false
      });

      if (connectedCaller === uid) {
        connectedCaller = null;
        selectedCaller = null;
        try { await closeCallerMicrophone(uid); }
        catch (error) { console.error("WebRTC disconnect error:", error); }
      }

      if (callers[uid]) {
        callers[uid] = {
          ...callers[uid],
          online: false,
          status: "disconnected",
          muted: true,
          allowedToSpeak: false
        };
      }

      renderCallers();
      showControlMessage("❌ Caller disconnected. Their number remains in the caller list.");
    } catch (error) {
      console.error("Disconnect error:", error);
      showControlMessage("❌ Unable to disconnect caller: " + (error.message || ""));
    }
  }

  // LOGIN: this listener is registered as soon as Firebase modules load.
  loginButton.addEventListener("click", async () => {
    if (loginInProgress) return;

    showLoginMessage("");
    const email = adminEmail.value.trim();
    const password = adminPassword.value;

    if (!email) {
      showLoginMessage("Please enter your admin email.");
      adminEmail.focus();
      return;
    }

    if (!password) {
      showLoginMessage("Please enter your password.");
      adminPassword.focus();
      return;
    }

    loginInProgress = true;
    loginButton.disabled = true;
    loginButton.textContent = "LOGGING IN...";

    try {
      await signInWithEmailAndPassword(auth, email, password);
      showLoginMessage("");
    } catch (error) {
      console.error("Firebase login error:", error);

      const messages = {
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/user-not-found": "Admin account was not found.",
        "auth/wrong-password": "Incorrect password.",
        "auth/too-many-requests": "Too many login attempts. Please try again later.",
        "auth/user-disabled": "This admin account has been disabled.",
        "auth/network-request-failed": "Network error. Check your internet connection and try again.",
        "auth/operation-not-allowed": "Email/password login is not enabled in Firebase Authentication."
      };

      showLoginMessage(
        messages[error.code] || error.message || "Unable to login. Please try again."
      );
      loginInProgress = false;
      loginButton.disabled = false;
      loginButton.textContent = "LOGIN";
    }
  });

  adminPassword.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      loginButton.click();
    }
  });

  if (generalMuteButton) {
    generalMuteButton.addEventListener("click", activateGeneralMute);
  }

  if (allowOneButton) {
    allowOneButton.addEventListener("click", () => {
      allowOneMode = true;
      generalMute = true;
      updateControlUI();
      showControlMessage(
        "🎙️ GENERAL MUTE + ALLOW 1 PERSON is active. Choose ALLOW beside one caller."
      );
    });
  }

  callersList.addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const uid = button.dataset.uid;
    if (!uid) return;

    button.disabled = true;
    try {
      if (button.dataset.action === "allow") await allowCaller(uid);
      else if (button.dataset.action === "mute") await toggleMute(uid);
      else if (button.dataset.action === "disconnect") await disconnectCaller(uid);
    } finally {
      button.disabled = false;
    }
  });

  if (logoutButton) {
    logoutButton.addEventListener("click", async () => {
      logoutButton.disabled = true;
      try {
        if (connectedCaller) {
          const oldUid = connectedCaller;
          connectedCaller = null;
          selectedCaller = null;
          try { await closeCallerMicrophone(oldUid); }
          catch (error) { console.error("WebRTC logout close error:", error); }
        }
        stopCallerListener();
        await signOut(auth);
      } catch (error) {
        console.error("Logout error:", error);
        showControlMessage("❌ Unable to logout: " + (error.message || ""));
      } finally {
        logoutButton.disabled = false;
      }
    });
  }

  onAuthStateChanged(
    auth,
    user => {
      loginInProgress = false;
      loginButton.disabled = false;
      loginButton.textContent = "LOGIN";

      if (user) {
        loginBox.style.display = "none";
        adminPanel.style.display = "block";
        showLoginMessage("");
        startCallerListener();
        updateControlUI();
        console.log("Admin authenticated:", user.email || user.uid);
      } else {
        stopCallerListener();
        loginBox.style.display = "block";
        adminPanel.style.display = "none";
        console.log("No admin user logged in.");
      }
    },
    error => {
      console.error("Firebase authentication state error:", error);
      loginInProgress = false;
      loginButton.disabled = false;
      loginButton.textContent = "LOGIN";
      showLoginMessage(
        "Firebase authentication could not start: " +
        (error.message || error.code || "Please refresh and try again.")
      );
    }
  );

  updateControlUI();
  console.log("Kulzzy Radio Admin initialized. Login listener is ready.");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startAdmin, { once: true });
} else {
  startAdmin();
}
