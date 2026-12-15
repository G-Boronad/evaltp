import {
  checkPocketBaseHealth,
  getPocketBaseUrl,
  isInsecureRemoteHttpUrl,
  loginTeacher,
  registerTeacher,
  savePocketBaseUrlPreference,
} from '../services/pocketbase.js';
import { openPrivacyModal } from './privacy-modal.js';
import { showToast } from './ui-helpers.js';

let authTab = 'login';
let onAuthenticatedCallback = null;
let onLocalModeCallback = null;

function setAuthError(message) {
  const box = document.getElementById('authErrorBox');
  if (!box) return;
  if (!message) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = message;
  box.classList.remove('hidden');
}

function updateHttpWarning(url) {
  const warnBox = document.getElementById('pbHttpWarning');
  if (!warnBox) return;
  warnBox.classList.toggle('hidden', !isInsecureRemoteHttpUrl(url));
}

function updateAuthTabs() {
  const btnLogin = document.getElementById('btnAuthTabLogin');
  const btnRegister = document.getElementById('btnAuthTabRegister');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');

  setAuthError('');

  if (authTab === 'login') {
    btnLogin.className = 'py-2 rounded-xl text-xs sm:text-sm font-bold bg-white text-teal-700 shadow-2xs transition';
    btnRegister.className = 'py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-900 transition';
    loginForm?.classList.remove('hidden');
    registerForm?.classList.add('hidden');
  } else {
    btnRegister.className = 'py-2 rounded-xl text-xs sm:text-sm font-bold bg-white text-teal-700 shadow-2xs transition';
    btnLogin.className = 'py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-900 transition';
    registerForm?.classList.remove('hidden');
    loginForm?.classList.add('hidden');
  }
}

export async function refreshPocketBaseHealthIndicator() {
  const dot = document.getElementById('pbHealthDot');
  const label = document.getElementById('pbHealthLabel');
  const urlInput = document.getElementById('pbServerUrlInput');
  const currentUrl = getPocketBaseUrl();

  if (urlInput && !urlInput.value) {
    urlInput.value = currentUrl;
  }
  updateHttpWarning(currentUrl);

  if (dot) dot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-pulse';
  if (label) label.textContent = `Vérification de ${currentUrl}...`;

  const res = await checkPocketBaseHealth(currentUrl);
  if (res.ok) {
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-emerald-500';
    if (label) label.textContent = `Connecté au serveur (${currentUrl})`;
  } else {
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-rose-400';
    if (label) label.textContent = `Serveur non détecté (${currentUrl})`;
  }
  return res.ok;
}

export function renderAuthView() {
  updateAuthTabs();
  const currentUrl = getPocketBaseUrl();
  const urlInput = document.getElementById('pbServerUrlInput');
  if (urlInput) {
    urlInput.value = currentUrl;
  }
  updateHttpWarning(currentUrl);
  void refreshPocketBaseHealthIndicator();
}

export function initAuthView({ onAuthenticated, onLocalMode }) {
  onAuthenticatedCallback = onAuthenticated;
  onLocalModeCallback = onLocalMode;

  document.getElementById('btnOpenPrivacyFromAuth')?.addEventListener('click', openPrivacyModal);
  document.getElementById('btnOpenPrivacyFromRegister')?.addEventListener('click', openPrivacyModal);

  document.getElementById('btnAuthTabLogin')?.addEventListener('click', () => {
    authTab = 'login';
    updateAuthTabs();
  });

  document.getElementById('btnAuthTabRegister')?.addEventListener('click', () => {
    authTab = 'register';
    updateAuthTabs();
  });

  document.getElementById('btnTogglePbConfig')?.addEventListener('click', () => {
    document.getElementById('pbConfigPanel')?.classList.toggle('hidden');
  });

  document.getElementById('btnSavePbUrl')?.addEventListener('click', async () => {
    const input = document.getElementById('pbServerUrlInput');
    setAuthError('');
    try {
      const savedUrl = savePocketBaseUrlPreference(input?.value || '');
      if (input) input.value = savedUrl;
      updateHttpWarning(savedUrl);
      const ok = await refreshPocketBaseHealthIndicator();
      if (ok) {
        showToast('Serveur connecté et enregistré !', 'success');
      } else {
        showToast('URL enregistrée, mais le serveur ne répond pas encore.', 'info');
      }
    } catch (err) {
      setAuthError(err.message || 'URL invalide.');
    }
  });

  document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const btn = document.getElementById('btnLoginSubmit');
    const email = document.getElementById('loginEmail')?.value || '';
    const password = document.getElementById('loginPassword')?.value || '';

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Connexion en cours...';
    }
    try {
      const teacher = await loginTeacher(email, password);
      document.getElementById('loginPassword').value = '';
      if (typeof onAuthenticatedCallback === 'function') {
        await onAuthenticatedCallback(teacher);
      }
    } catch (err) {
      setAuthError(err.message || 'Connexion impossible.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Se connecter';
      }
    }
  });

  document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const btn = document.getElementById('btnRegisterSubmit');
    const name = document.getElementById('regName')?.value || '';
    const email = document.getElementById('regEmail')?.value || '';
    const password = document.getElementById('regPassword')?.value || '';
    const passwordConfirm = document.getElementById('regPasswordConfirm')?.value || '';

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Création du compte...';
    }
    try {
      const teacher = await registerTeacher({ name, email, password, passwordConfirm });
      document.getElementById('regPassword').value = '';
      document.getElementById('regPasswordConfirm').value = '';
      showToast('Compte enseignant créé avec succès !', 'success');
      if (typeof onAuthenticatedCallback === 'function') {
        await onAuthenticatedCallback(teacher);
      }
    } catch (err) {
      setAuthError(err.message || 'Impossible de créer le compte.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Créer mon compte enseignant';
      }
    }
  });

  document.getElementById('btnUseLocalMode')?.addEventListener('click', () => {
    if (typeof onLocalModeCallback === 'function') {
      onLocalModeCallback();
    }
  });
}
