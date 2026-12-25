import {
  apiFetch,
  getCurrentUserMeta,
  getToken,
  logout,
  saveSession,
  solvePowChallenge,
} from "./api.js";

const ROLE_ROUTES = {
  student: "/student",
  volunteer: "/volunteer",
  admin: "/home",
};

const form = document.getElementById("login-form");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const togglePasswordBtn = document.getElementById("toggle-password-btn");
const totpToggleBtn = document.getElementById("toggle-totp-btn") || document.getElementById("totp-toggle-btn");
const totpToggleState = document.getElementById("totp-toggle-state");
const totpPanel = document.getElementById("totp-field-group") || document.getElementById("totp-panel");
const totpInput = document.getElementById("totp-code");
const submitBtn = document.getElementById("login-submit-btn");
const errorBox = document.getElementById("login-error");
const challengeStatus = document.getElementById("pow-status") || document.getElementById("challenge-status");
let turnstileContainer = document.getElementById("turnstile-container");
const auditBadge = document.getElementById("audit-mode-badge");
const auditFreezeBanner = document.getElementById("audit-freeze-banner");

let currentChallenge = null;
let turnstileWidgetId = null;
let turnstileToken = "";

function showError(err) {
  const msg = err?.toDisplayString ? err.toDisplayString() : (err?.message || String(err));
  if (errorBox) {
    errorBox.textContent = msg;
    errorBox.classList.remove("hidden");
  }
}

function hideError() {
  if (errorBox) {
    errorBox.classList.add("hidden");
    errorBox.textContent = "";
  }
}

function setChallengeStatus(text, pillClass = "pill-neutral") {
  if (!challengeStatus) return;
  challengeStatus.textContent = text;
  if (challengeStatus.classList.contains("pill")) {
    challengeStatus.className = `pill ${pillClass}`;
  } else {
    challengeStatus.classList.remove("hidden");
  }
}

function setTotpVisible(visible, focusField = false) {
  if (totpPanel) totpPanel.classList.toggle("hidden", !visible);
  if (totpToggleBtn) totpToggleBtn.setAttribute("aria-expanded", String(visible));
  if (totpToggleState) totpToggleState.textContent = visible ? "SHOWN" : "OPTIONAL";
  if (visible && focusField && totpInput) {
    totpInput.focus();
  }
}

if (togglePasswordBtn && passwordInput) {
  togglePasswordBtn.addEventListener("click", () => {
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    togglePasswordBtn.textContent = show ? "Hide" : "Show";
    togglePasswordBtn.setAttribute("aria-pressed", String(show));
    togglePasswordBtn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
}

if (totpToggleBtn && totpPanel) {
  totpToggleBtn.addEventListener("click", () => {
    const isHidden = totpPanel.classList.contains("hidden");
    setTotpVisible(isHidden, isHidden);
  });
}

function ensureTurnstileContainer() {
  if (turnstileContainer) return turnstileContainer;
  if (!form) return null;
  turnstileContainer = document.createElement("div");
  turnstileContainer.id = "turnstile-container";
  turnstileContainer.className = "form-field hidden";
  if (submitBtn && submitBtn.parentNode === form) {
    form.insertBefore(turnstileContainer, submitBtn);
  } else {
    form.appendChild(turnstileContainer);
  }
  return turnstileContainer;
}

function loadTurnstileScript(siteKey) {
  if (!siteKey) return;
  const container = ensureTurnstileContainer();
  if (!container) return;
  container.classList.remove("hidden");
  const renderWidget = () => {
    if (!window.turnstile) return;
    if (turnstileWidgetId !== null) {
      window.turnstile.reset(turnstileWidgetId);
      return;
    }
    turnstileWidgetId = window.turnstile.render("#turnstile-container", {
      sitekey: siteKey,
      theme: "dark",
      callback: (token) => {
        turnstileToken = token || "";
        setChallengeStatus("Human verification ready", "pill-participated");
      },
      "expired-callback": () => {
        turnstileToken = "";
        setChallengeStatus("Verification expired — please verify again", "pill-warning");
      },
    });
  };
  if (window.turnstile) {
    renderWidget();
    return;
  }
  if (!document.querySelector('script[data-turnstile-api="1"]')) {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstileApi = "1";
    script.onload = renderWidget;
    document.head.appendChild(script);
  }
}

async function refreshChallenge() {
  setChallengeStatus("Syncing security check...", "pill-neutral");
  try {
    currentChallenge = await apiFetch("/api/auth/challenge", { skipAuthRefresh: true });
    if (currentChallenge.turnstile_site_key) {
      loadTurnstileScript(currentChallenge.turnstile_site_key);
      setChallengeStatus("Human verification required", "pill-neutral");
    } else {
      setChallengeStatus("Security check ready (PoW)", "pill-participated");
    }
  } catch (_) {
    currentChallenge = null;
    setChallengeStatus("Security check offline", "pill-warning");
  }
}

async function buildChallengeFields() {
  if (currentChallenge && currentChallenge.turnstile_site_key && turnstileToken) {
    return { challenge_token: turnstileToken };
  }
  if (!currentChallenge || Math.floor(Date.now() / 1000) >= Number(currentChallenge.expires_at || 0) - 10) {
    await refreshChallenge();
  }
  if (!currentChallenge) {
    return {};
  }
  setChallengeStatus("Verifying Proof-of-Work...", "pill-warning");
  const powNonce = await solvePowChallenge(currentChallenge.prefix, Number(currentChallenge.difficulty || 0));
  setChallengeStatus("Security check verified", "pill-participated");
  return {
    challenge_token: currentChallenge.challenge_token,
    pow_nonce: powNonce,
  };
}

async function checkAuditModeAndExistingSession() {
  try {
    const health = await apiFetch("/api/health", { skipAuthRefresh: true });
    if (health?.audit_mode?.read_only_freeze) {
      if (auditBadge) auditBadge.classList.remove("hidden");
      if (auditFreezeBanner) auditFreezeBanner.classList.remove("hidden");
    }
  } catch (_) {}

  const existing = getCurrentUserMeta();
  const token = getToken();
  if (existing && token && ROLE_ROUTES[existing.role] && window.location.pathname === "/") {
    try {
      const me = await apiFetch("/api/auth/me");
      if (me && ROLE_ROUTES[me.role]) {
        window.location.href = ROLE_ROUTES[me.role];
      }
    } catch (_) {
      await logout({ skipRequest: true, redirectTo: null });
    }
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideError();

  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const totpRaw = totpInput.value.trim().replace(/\s+/g, "");

  if (!email) {
    showError("Please enter your email address.");
    emailInput.focus();
    return;
  }
  if (!password) {
    showError("Please enter your password.");
    passwordInput.focus();
    return;
  }
  if (totpRaw && !/^\d{6}$/.test(totpRaw)) {
    setTotpVisible(true, true);
    showError("Authenticator code must be a 6-digit number.");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Signing In...";

  try {
    const challengeFields = await buildChallengeFields();
    const payload = {
      email,
      password,
      ...challengeFields,
      ...(totpRaw ? { totp_code: totpRaw } : {}),
    };

    const data = await apiFetch("/api/auth/login", {
      method: "POST",
      skipAuthRefresh: true,
      body: JSON.stringify(payload),
    });
    saveSession(data.access_token, data.user);
    window.location.href = ROLE_ROUTES[data.user.role] || "/";
  } catch (err) {
    if (err.code === "TOTP_REQUIRED" || err.code === "INVALID_TOTP") {
      setTotpVisible(true, true);
    }
    showError(err);
    await refreshChallenge();
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Sign In";
  }
});

checkAuditModeAndExistingSession();
refreshChallenge();
