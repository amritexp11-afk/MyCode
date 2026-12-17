// Google Sign-In for web using the Google Identity Services popup flow.
// This is modeled after the Boom Cards-style single-click Google login flow.
const clientId = '29477443243-975gdgm5909u09l225btg532r49masfi.apps.googleusercontent.com'; // Replace with your actual Google client ID
let accountInter = null;
let lastPayload = null;

// Persist minimal account info so UI can survive refresh.
const LAST_ACCOUNT_KEY = 'gp_lastAccount';
function saveLastAccount(payload) {
  try {
    const toSave = { name: payload.name, email: payload.email, picture: payload.picture, token: payload.token };
    localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify(toSave));
  } catch (e) {
    console.warn('saveLastAccount failed', e);
  }
}

function loadLastAccount() {
  try {
    const raw = localStorage.getItem(LAST_ACCOUNT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function clearLastAccount() {
  try { localStorage.removeItem(LAST_ACCOUNT_KEY); } catch (e) {}
}

function updateAccountUI(payload) {
  try {
    if (!accountInter) return;
    const acct = accountInter.accountDisplay;
    if (!acct) return;
    const avatar = acct.querySelector('.account-avatar');
    const nameEl = acct.querySelector('.account-name');
    const emailEl = acct.querySelector('.account-email');
    if (avatar && payload.picture) avatar.src = payload.picture;
    if (nameEl) nameEl.textContent = payload.name || '';
    if (emailEl) emailEl.textContent = payload.email || '';
    acct.style.display = 'flex';
    if (accountInter.signOutBtn) accountInter.signOutBtn.style.display = 'inline-block';
    if (accountInter.accountInfo) accountInter.accountInfo.textContent = `Signed in as ${payload.name || payload.email || 'unknown user'}`;
  } catch (e) {
    console.warn('updateAccountUI failed', e);
  }
}

function parseGoogleJwt(jwt) {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;

    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const normalized = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const decoded = atob(normalized);
    return JSON.parse(decoded);
  } catch (error) {
    console.error('Failed to parse Google JWT:', error);
    return null;
  }
}

function createLoginCard(parent, buttonId) {
  const existingCard = parent.querySelector(`#${buttonId}-card`);
  if (existingCard) {
    return {
      card: existingCard,
      button: existingCard.querySelector(`#${buttonId}`),
      accountInfo: existingCard.querySelector('.account-inter-info'),
      signOutBtn: existingCard.querySelector('.account-signout-btn'),
      accountDisplay: existingCard.querySelector('.account-display'),
    };
  }

  const card = document.createElement('div');
  card.id = `${buttonId}-card`;
  card.style.maxWidth = '460px';
  card.style.width = '100%';
  card.style.background = '#ffffff';
  card.style.border = '1px solid rgba(15, 23, 42, 0.08)';
  card.style.borderRadius = '26px';
  card.style.boxShadow = '0 24px 64px rgba(15, 23, 42, 0.08)';
  card.style.padding = '28px';
  card.style.boxSizing = 'border-box';
  card.style.fontFamily = 'Segoe UI, system-ui, sans-serif';
  card.style.color = '#111827';

  const badge = document.createElement('div');
  badge.textContent = 'Made in HTML';
  badge.style.fontSize = '0.75rem';
  badge.style.fontWeight = '700';
  badge.style.textTransform = 'uppercase';
  badge.style.letterSpacing = '0.14em';
  badge.style.color = '#2563eb';
  badge.style.marginBottom = '12px';
  card.appendChild(badge);

  const buttonWrapper = document.createElement('div');
  buttonWrapper.id = buttonId;
  buttonWrapper.style.width = '100%';
  card.appendChild(buttonWrapper);

  const accountDisplay = document.createElement('div');
  accountDisplay.className = 'account-display';
  accountDisplay.style.display = 'none';
  accountDisplay.style.marginTop = '12px';
  accountDisplay.style.display = 'flex';
  accountDisplay.style.alignItems = 'center';
  accountDisplay.style.gap = '12px';
  accountDisplay.style.cursor = 'pointer';

  const avatar = document.createElement('img');
  avatar.className = 'account-avatar';
  avatar.src = '';
  avatar.alt = 'avatar';
  avatar.style.width = '48px';
  avatar.style.height = '48px';
  avatar.style.borderRadius = '50%';
  avatar.style.objectFit = 'cover';
  accountDisplay.appendChild(avatar);

  const meta = document.createElement('div');
  meta.style.display = 'flex';
  meta.style.flexDirection = 'column';
  meta.style.lineHeight = '1.1';
  const metaName = document.createElement('div');
  metaName.className = 'account-name';
  metaName.style.fontWeight = '700';
  metaName.style.color = '#111827';
  const metaEmail = document.createElement('div');
  metaEmail.className = 'account-email';
  metaEmail.style.fontSize = '0.9rem';
  metaEmail.style.color = '#6b7280';
  meta.appendChild(metaName);
  meta.appendChild(metaEmail);
  accountDisplay.appendChild(meta);

  // clicking the account display will re-open selection / or call callback
  accountDisplay.addEventListener('click', () => {
    if (accountInter && typeof accountInter.onAccountClick === 'function') {
      accountInter.onAccountClick(loadLastAccount());
    } else {
      googleSignIn({ buttonId: buttonId, prompt: 'select_account' }).catch(()=>{});
    }
  });

  card.appendChild(accountDisplay);

  const accountInfo = document.createElement('div');
  accountInfo.className = 'account-inter-info';
  accountInfo.textContent = 'Please sign in with Google to continue.';
  accountInfo.style.marginTop = '12px';
  accountInfo.style.fontSize = '0.95rem';
  accountInfo.style.lineHeight = '1.6';
  accountInfo.style.color = '#6b7280';
  card.appendChild(accountInfo);

  const signOutBtn = document.createElement('button');
  signOutBtn.type = 'button';
  signOutBtn.className = 'account-signout-btn';
  signOutBtn.textContent = 'Sign out';
  signOutBtn.style.marginTop = '12px';
  signOutBtn.style.padding = '8px 12px';
  signOutBtn.style.border = 'none';
  signOutBtn.style.borderRadius = '6px';
  signOutBtn.style.background = '#ef4444';
  signOutBtn.style.color = '#fff';
  signOutBtn.style.cursor = 'pointer';
  signOutBtn.style.display = 'none';
  signOutBtn.addEventListener('click', () => {
    SignOut();
  });
  card.appendChild(signOutBtn);

  parent.appendChild(card);
  return { card, button: buttonWrapper, accountInfo, signOutBtn, accountDisplay };
}

function ensureSignInButton(buttonId, parent = document.body) {
  const parentElement = parent instanceof HTMLElement ? parent : document.body;
  return createLoginCard(parentElement, buttonId).button;
}

function googleSignIn(options = {}) {
  const {
    buttonId = 'googleSignInButton',
    scope = 'openid email profile',
    onSuccess = null,
    onError = null,
    prompt = 'select_account',
    usePopup = true,
  } = options;

  return new Promise((resolve, reject) => {
    if (!clientId) {
      const message = 'Google clientId is required for sign-in.';
      if (typeof onError === 'function') onError(new Error(message));
      reject(new Error(message));
      return;
    }

    const scriptId = 'google-gsi-script';
    const initializeGoogle = () => {
      if (!window.google || !window.google.accounts || !window.google.accounts.id) {
        const message = 'Google Identity Services failed to load.';
        if (typeof onError === 'function') onError(new Error(message));
        reject(new Error(message));
        return;
      }

      const google = window.google.accounts.id;

      google.initialize({
        client_id: clientId,
        callback: (response) => {
          const userInfo = parseGoogleJwt(response.credential);

          const payload = {
            id: userInfo ? userInfo.sub : null,
            name: userInfo ? userInfo.name : null,
            email: userInfo ? userInfo.email : null,
            picture: userInfo ? userInfo.picture : null,
            token: response.credential,
            accessToken: response.access_token || null,
          };

          // store payload and persist minimal account info
          lastPayload = payload;
          saveLastAccount(payload);
          // update full account UI
          updateAccountUI(payload);

          if (typeof onSuccess === 'function') {
            onSuccess(payload, response);
          }

          resolve(payload);
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });

      const signInButton = document.getElementById(buttonId) || ensureSignInButton(buttonId);
      if (signInButton && usePopup) {
        google.renderButton(signInButton, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          text: 'signin_with',
          shape: 'pill',
          logo_alignment: 'left',
          width: '100%',
        });
      }

      google.prompt((notification) => {
        if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
          if (typeof onError === 'function') {
            onError(new Error('Google sign-in was skipped or not displayed.'));
          }
          reject(new Error('Google sign-in was skipped or not displayed.'));
        }
      });
    };

    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initializeGoogle;
      script.onerror = () => {
        const message = 'Unable to load Google sign-in script.';
        if (typeof onError === 'function') onError(new Error(message));
        reject(new Error(message));
      };
      document.head.appendChild(script);
      return;
    }

    initializeGoogle();
  });
}

function AppendAccountInter(Parent) {
  let parentElement = null;
  if (typeof Parent === 'string') {
    parentElement = document.getElementById(Parent) || document.querySelector(Parent);
  } else if (Parent instanceof HTMLElement) {
    parentElement = Parent;
  }
  if (!parentElement) {
    parentElement = document.body;
  }

  accountInter = createLoginCard(parentElement, 'googleSignInButton');

  // if there's a saved account from previous session, restore UI
  const saved = loadLastAccount();
  if (saved) {
    // make sure accountInter references are available
    setTimeout(() => updateAccountUI(saved), 0);
  }

  googleSignIn({
    buttonId: 'googleSignInButton',
    onSuccess: (payload) => {
      // handled by googleSignIn's success path (updateAccountUI/saveLastAccount)
    },
    onError: (error) => {
      if (accountInter && accountInter.accountInfo) {
        accountInter.accountInfo.textContent = `Login failed: ${error.message}`;
      }
    },
  }).catch(() => {
    // onError already updates the UI.
  });

  return accountInter;
}

function SignOut() {
  // clear stored payload
  const payload = lastPayload;
  lastPayload = null;

  // disable Google's auto-select so next load won't auto sign-in
  try {
    if (window.google && window.google.accounts && typeof window.google.accounts.id.disableAutoSelect === 'function') {
      window.google.accounts.id.disableAutoSelect();
    }
  } catch (e) {
    console.warn('disableAutoSelect failed', e);
  }

  // attempt to revoke token if present
  if (payload && payload.token) {
    try {
      fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(payload.token), {
        method: 'POST',
        headers: { 'Content-type': 'application/x-www-form-urlencoded' },
      }).catch(() => {});
    } catch (e) {
      // ignore
    }
  }

  // update UI
  if (accountInter) {
    try {
      if (accountInter.accountInfo) accountInter.accountInfo.textContent = 'Signed out.';
      if (accountInter.signOutBtn) accountInter.signOutBtn.style.display = 'none';
      if (accountInter.accountDisplay) accountInter.accountDisplay.style.display = 'none';
      clearLastAccount();
    } catch (e) {}
  }
}

window.SignOut = SignOut;

window.googleSignIn = googleSignIn;
window.AppendAccountInter = AppendAccountInter;

if (typeof module !== 'undefined') {
  module.exports = { googleSignIn, parseGoogleJwt, AppendAccountInter };
}
