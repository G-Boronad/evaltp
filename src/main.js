import './styles/main.css';

import {
  getActiveEvaluation,
  getEvaluationById,
  initLocalState,
  isColleagueMode,
  isPocketBaseMode,
  loadTeacherEvaluationsFromPb,
  onPersistenceEvent,
  resetEvaluationsState,
  setActiveEvaluation,
  state,
} from './core/state.js';
import { clearSensitiveBrowserData } from './core/storage.js';
import { isEvaluationShareExpired } from './models/evaluation.js';
import {
  fetchSharedEvaluation,
  isValidRecordId,
  logoutTeacher,
  submitColleagueEvaluationInPb,
  submitColleagueEvaluationLocally,
} from './services/pocketbase.js';
import { initAuthView, renderAuthView } from './components/auth-view.js';
import { initBilanModal, openBilanModal } from './components/bilan-modal.js';
import { initDashboard, renderDashboard } from './components/dashboard.js';
import { initEvaluationView, renderEvaluationView } from './components/evaluation-view.js';
import { initExportModal, openExportModal } from './components/export-modal.js';
import { initPrivacyModal } from './components/privacy-modal.js';
import { initSettingsModal, openSettingsModal } from './components/settings-modal.js';
import { initShareModal, openShareModal } from './components/share-modal.js';
import { initStudentModal, openStudentModal } from './components/student-modal.js';
import { initSubgroupModal, openSubgroupModal } from './components/subgroup-modal.js';
import { initConfirmModal, initInfoModal, showToast } from './components/ui-helpers.js';
import { initWizardModal, openWizardModal } from './components/wizard-modal.js';
import { verifySharePin } from './utils/crypto.js';
import { deepClone, escapeHtml } from './utils/helpers.js';

// Sauvegarde temporaire utilisée uniquement quand l'enseignant clique sur "Tester l'aperçu collègue"
let teacherPreviewSnapshot = null;
// État en mémoire du déverrouillage par code d'accès collègue (jamais persisté)
let colleaguePinUnlocked = false;

function getEvalParamFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('eval');
  if (!raw) return null;
  const trimmed = raw.trim();
  return isValidRecordId(trimmed) ? trimmed : '__INVALID__';
}

function renderHeader() {
  const mainHeader = document.getElementById('mainHeader');
  const headerEvalSwitcherWrap = document.getElementById('headerEvalSwitcherWrap');
  const headerEvalSelect = document.getElementById('headerEvalSelect');
  const btnHeaderHome = document.getElementById('btnHeaderHome');
  const btnNewEvalTop = document.getElementById('btnNewEvalTop');
  const headerUserWrap = document.getElementById('headerUserWrap');
  const headerUserName = document.getElementById('headerUserName');
  const btnLogout = document.getElementById('btnLogout');
  const saveIndicatorText = document.getElementById('saveIndicatorText');

  // En mode Collègue (?eval=ID) ou sur l'écran d'authentification, on masque la barre de navigation
  if (state.appMode === 'colleague' || state.appMode === 'auth') {
    mainHeader?.classList.add('hidden');
    return;
  }

  mainHeader?.classList.remove('hidden');

  const hasEvals = state.evaluations.length > 0;
  const activeEv = getActiveEvaluation();

  if (saveIndicatorText) {
    saveIndicatorText.textContent = isPocketBaseMode() ? 'PocketBase' : 'Local';
  }

  if (hasEvals) {
    headerEvalSwitcherWrap?.classList.remove('hidden');
    if (headerEvalSelect) {
      headerEvalSelect.innerHTML =
        `<option value="__DASHBOARD__">Toutes mes évaluations (${state.evaluations.length})</option>` +
        state.evaluations
          .map(
            (ev) =>
              `<option value="${escapeHtml(ev.id)}" ${ev.id === state.activeEvalId ? 'selected' : ''}>${escapeHtml(ev.title)}</option>`
          )
          .join('');
    }
  } else {
    headerEvalSwitcherWrap?.classList.add('hidden');
  }

  if (activeEv) {
    btnHeaderHome?.classList.remove('hidden');
    btnNewEvalTop?.classList.remove('hidden');
  } else {
    btnHeaderHome?.classList.add('hidden');
    if (hasEvals) {
      btnNewEvalTop?.classList.remove('hidden');
    } else {
      btnNewEvalTop?.classList.add('hidden');
    }
  }

  headerUserWrap?.classList.remove('hidden');
  btnLogout?.classList.remove('hidden');
  if (isPocketBaseMode() && state.currentUser) {
    if (headerUserName) {
      headerUserName.textContent = state.currentUser.name || state.currentUser.email;
    }
    if (btnLogout) btnLogout.title = 'Se déconnecter';
  } else {
    if (headerUserName) {
      headerUserName.textContent = 'Mode local';
    }
    if (btnLogout) btnLogout.title = 'Quitter le mode local';
  }
}

function hideAllMainViews() {
  document.getElementById('authView')?.classList.add('hidden');
  document.getElementById('sharedLoadingView')?.classList.add('hidden');
  document.getElementById('sharedErrorView')?.classList.add('hidden');
  document.getElementById('sharedPinView')?.classList.add('hidden');
  document.getElementById('dashboardView')?.classList.add('hidden');
  document.getElementById('evaluationView')?.classList.add('hidden');
}

function renderApp() {
  renderHeader();
  hideAllMainViews();

  if (state.appMode === 'auth') {
    document.getElementById('authView')?.classList.remove('hidden');
    renderAuthView();
    return;
  }

  const activeEv = getActiveEvaluation();

  if (state.appMode === 'colleague') {
    if (!activeEv) {
      document.getElementById('sharedErrorView')?.classList.remove('hidden');
      return;
    }

    // Porte d'accès par code PIN avant tout affichage de noms ou de notes d'étudiants
    if (activeEv.settings?.sharePinHash && !colleaguePinUnlocked) {
      const pinTitle = document.getElementById('sharedPinEvalTitle');
      const pinErr = document.getElementById('sharedPinError');
      const pinInput = document.getElementById('sharedPinInput');
      const exitPinPreview = document.getElementById('btnExitPinPreview');
      if (pinTitle) pinTitle.textContent = activeEv.title || 'Évaluation partagée';
      if (pinErr) {
        pinErr.textContent = '';
        pinErr.classList.add('hidden');
      }
      if (pinInput) pinInput.value = '';
      if (exitPinPreview) {
        exitPinPreview.classList.toggle('hidden', !teacherPreviewSnapshot);
      }
      document.getElementById('sharedPinView')?.classList.remove('hidden');
      pinInput?.focus();
      return;
    }

    document.getElementById('evaluationView')?.classList.remove('hidden');
    const exitPreviewBtn = document.getElementById('btnExitColleaguePreview');
    if (exitPreviewBtn) {
      exitPreviewBtn.classList.toggle('hidden', !teacherPreviewSnapshot);
    }
    renderEvaluationView(activeEv);
    return;
  }

  // Mode Enseignant (Créateur / Admin)
  if (!activeEv) {
    document.getElementById('dashboardView')?.classList.remove('hidden');
    renderDashboard();
  } else {
    document.getElementById('evaluationView')?.classList.remove('hidden');
    renderEvaluationView(activeEv);
  }
}

function openDashboard() {
  if (isColleagueMode()) return;
  setActiveEvaluation(null);
  renderApp();
}

function openEvaluation(evalId) {
  const ev = getEvaluationById(evalId);
  if (!ev) return;
  setActiveEvaluation(ev.id);
  const searchInput = document.getElementById('searchStudentInput');
  if (searchInput) searchInput.value = '';
  renderApp();
}

async function enterTeacherPocketBaseMode(teacher) {
  state.backendMode = 'pocketbase';
  state.appMode = 'teacher';
  state.currentUser = teacher;
  resetEvaluationsState();

  try {
    await loadTeacherEvaluationsFromPb();
    renderApp();
    showToast(`Bienvenue, ${teacher.name || teacher.email} !`, 'success');
  } catch (err) {
    showToast(err.message || 'Erreur lors du chargement de vos évaluations.', 'error');
    renderApp();
  }
}

function enterTeacherLocalMode() {
  state.backendMode = 'local';
  state.appMode = 'teacher';
  state.currentUser = null;
  initLocalState();
  renderApp();
  showToast('Mode local activé (sauvegarde navigateur).', 'info');
}

function handleLogout() {
  const wasConnected = isPocketBaseMode() && Boolean(state.currentUser);
  if (wasConnected) {
    logoutTeacher();
  }
  // Nettoyage RGPD immédiat des instantanés temporaires et caches sensibles du navigateur
  clearSensitiveBrowserData({ includeLocalEvaluations: false });
  state.currentUser = null;
  state.backendMode = 'pocketbase';
  state.appMode = 'auth';
  colleaguePinUnlocked = false;
  resetEvaluationsState();
  renderApp();
  if (wasConnected) {
    showToast('Déconnecté et caches temporaires nettoyés.', 'info');
  } else {
    showToast(
      'Mode local quitté. Sur un poste partagé, pensez à effacer les données locales depuis « Confidentialité & RGPD ».',
      'info'
    );
  }
}

async function loadColleagueSharedEvaluation(evalId) {
  state.appMode = 'colleague';
  state.sharedEvalId = evalId;
  state.colleagueSubmitted = false;
  colleaguePinUnlocked = false;

  renderHeader();
  hideAllMainViews();

  if (!evalId || evalId === '__INVALID__') {
    const errEl = document.getElementById('sharedErrorMessage');
    if (errEl) {
      errEl.textContent = "L'identifiant d'évaluation présent dans le lien est invalide.";
    }
    document.getElementById('sharedErrorView')?.classList.remove('hidden');
    return;
  }

  document.getElementById('sharedLoadingView')?.classList.remove('hidden');

  try {
    const sharedEv = await fetchSharedEvaluation(evalId);
    state.backendMode = 'pocketbase';
    state.colleagueBaseline = deepClone(sharedEv);
    state.evaluations = [sharedEv];
    setActiveEvaluation(sharedEv.id);
    renderApp();
  } catch (pbErr) {
    // Fallback si l'évaluation est partagée en mode local sur le même navigateur
    const localLoaded = initLocalState();
    const localEv = localLoaded.evaluations.find((e) => e.id === evalId && e.isActive);
    if (localEv && !isEvaluationShareExpired(localEv)) {
      state.backendMode = 'local';
      state.colleagueBaseline = deepClone(localEv);
      state.evaluations = [deepClone(localEv)];
      setActiveEvaluation(localEv.id);
      renderApp();
      return;
    }

    hideAllMainViews();
    const errEl = document.getElementById('sharedErrorMessage');
    if (errEl) {
      errEl.textContent =
        localEv && isEvaluationShareExpired(localEv)
          ? "Ce lien de partage a expiré. Demandez à l'enseignant responsable de le prolonger."
          : pbErr.message ||
            "Cette évaluation est introuvable ou le partage a été désactivé par l'enseignant.";
    }
    document.getElementById('sharedErrorView')?.classList.remove('hidden');
  }
}

function startColleaguePreviewFromTeacher(evalId) {
  const ev = getEvaluationById(evalId);
  if (!ev) return;

  teacherPreviewSnapshot = {
    backendMode: state.backendMode,
    currentUser: state.currentUser,
    evaluations: state.evaluations,
    activeEvalId: state.activeEvalId,
  };

  state.appMode = 'colleague';
  state.sharedEvalId = ev.id;
  state.colleagueSubmitted = false;
  state.colleagueName = '';
  colleaguePinUnlocked = false;
  state.colleagueBaseline = deepClone(ev);
  state.evaluations = [deepClone(ev)];
  setActiveEvaluation(ev.id);
  renderApp();
}

function exitColleaguePreview() {
  if (!teacherPreviewSnapshot) return;
  state.appMode = 'teacher';
  state.backendMode = teacherPreviewSnapshot.backendMode;
  state.currentUser = teacherPreviewSnapshot.currentUser;
  state.evaluations = teacherPreviewSnapshot.evaluations;
  state.activeEvalId = teacherPreviewSnapshot.activeEvalId;
  state.sharedEvalId = null;
  state.colleagueSubmitted = false;
  colleaguePinUnlocked = false;
  state.colleagueBaseline = null;
  teacherPreviewSnapshot = null;
  renderApp();
}

async function handleSubmitColleagueEvaluation() {
  const ev = getActiveEvaluation();
  if (!ev || !isColleagueMode()) return;

  const nameInput = document.getElementById('colleagueNameInput');
  const submitBtn = document.getElementById('btnSubmitColleague');
  const evaluatorName = (nameInput?.value || state.colleagueName || '').trim();

  if (!evaluatorName) {
    showToast('Veuillez indiquer votre nom avant de soumettre.', 'error');
    nameInput?.focus();
    return;
  }

  state.colleagueName = evaluatorName;

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Envoi en cours...';
  }

  try {
    let submittedCount = 0;
    if (isPocketBaseMode() && ev.pbSynced) {
      const created = await submitColleagueEvaluationInPb(ev, evaluatorName, state.colleagueBaseline);
      submittedCount = Array.isArray(created?.answers?.students) ? created.answers.students.length : 0;
    } else {
      const created = submitColleagueEvaluationLocally(ev, evaluatorName, state.colleagueBaseline);
      submittedCount = Array.isArray(created?.answers?.students) ? created.answers.students.length : 0;
    }

    state.colleagueSubmitted = true;
    const confirmText = document.getElementById('colleagueConfirmText');
    if (confirmText) {
      const detail = submittedCount > 0 ? ` (${submittedCount} étudiant(s) modifié(s) transmis)` : '';
      confirmText.textContent = `Merci ${evaluatorName} ! Vos évaluations${detail} ont bien été envoyées à l'enseignant responsable.`;
    }
    renderEvaluationView(ev);
    showToast('Évaluations envoyées avec succès !', 'success');
  } catch (err) {
    showToast(err.message || "Erreur lors de l'envoi des évaluations.", 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
        </svg>
        Envoyer mes évaluations
      `;
    }
  }
}

function bindGlobalEvents() {
  document.getElementById('btnGoHome')?.addEventListener('click', openDashboard);
  document.getElementById('btnHeaderHome')?.addEventListener('click', openDashboard);
  document.getElementById('btnNewEvalTop')?.addEventListener('click', openWizardModal);
  document.getElementById('btnLogout')?.addEventListener('click', handleLogout);
  document.getElementById('btnExitColleaguePreview')?.addEventListener('click', exitColleaguePreview);
  document.getElementById('btnExitPinPreview')?.addEventListener('click', exitColleaguePreview);

  document.getElementById('sharedPinForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ev = getActiveEvaluation();
    const pinInput = document.getElementById('sharedPinInput');
    const pinErr = document.getElementById('sharedPinError');
    if (!ev || !pinInput) return;

    const ok = await verifySharePin(
      pinInput.value,
      ev.settings?.sharePinHash,
      ev.settings?.sharePinSalt
    );
    if (!ok) {
      if (pinErr) {
        pinErr.textContent = "Code d'accès incorrect. Vérifiez le code transmis par l'enseignant responsable.";
        pinErr.classList.remove('hidden');
      }
      pinInput.focus();
      pinInput.select();
      return;
    }

    colleaguePinUnlocked = true;
    pinInput.value = '';
    renderApp();
  });

  document.getElementById('btnRetrySharedEval')?.addEventListener('click', () => {
    const evalParam = getEvalParamFromUrl();
    if (evalParam) {
      void loadColleagueSharedEvaluation(evalParam);
    }
  });

  document.getElementById('headerEvalSelect')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === '__DASHBOARD__') {
      openDashboard();
    } else {
      openEvaluation(val);
    }
  });
}

function bootstrap() {
  onPersistenceEvent((result) => {
    const saveIndicator = document.getElementById('saveIndicator');
    const saveIndicatorText = document.getElementById('saveIndicatorText');
    if (!result.ok) {
      showToast(result.error || 'Erreur de sauvegarde.', 'error');
      return;
    }
    if (saveIndicator && saveIndicatorText) {
      if (result.saving) {
        saveIndicatorText.textContent = 'Synchronisation...';
        saveIndicator.classList.remove('opacity-40');
      } else {
        saveIndicatorText.textContent = isPocketBaseMode() ? 'PocketBase' : 'Local';
        saveIndicator.classList.remove('opacity-40');
        setTimeout(() => saveIndicator.classList.add('opacity-40'), 700);
      }
    }
  });

  bindGlobalEvents();
  initConfirmModal();
  initInfoModal();
  initPrivacyModal({
    onLocalPurged: () => {
      if (!isPocketBaseMode() && state.appMode === 'teacher') {
        resetEvaluationsState();
        renderApp();
      }
    },
    onAccountDeleted: () => {
      state.currentUser = null;
      state.backendMode = 'pocketbase';
      state.appMode = 'auth';
      colleaguePinUnlocked = false;
      resetEvaluationsState();
      renderApp();
    },
  });

  initAuthView({
    onAuthenticated: enterTeacherPocketBaseMode,
    onLocalMode: enterTeacherLocalMode,
  });

  initDashboard({
    onOpenEvaluation: openEvaluation,
    onOpenShare: openShareModal,
    onOpenBilan: openBilanModal,
    onOpenExport: openExportModal,
    onOpenWizard: openWizardModal,
    onStateChanged: renderApp,
  });

  initEvaluationView({
    onOpenStudent: openStudentModal,
    onOpenSubgroup: openSubgroupModal,
    onOpenShare: openShareModal,
    onOpenBilan: openBilanModal,
    onOpenSettings: openSettingsModal,
    onOpenExport: openExportModal,
    onSubmitColleague: handleSubmitColleagueEvaluation,
  });

  initShareModal({
    onMerged: renderApp,
    onPreviewColleague: startColleaguePreviewFromTeacher,
  });

  initWizardModal({
    onCreated: (newEvalId) => openEvaluation(newEvalId),
  });

  initStudentModal({ onClose: renderApp });
  initSubgroupModal({ onClose: renderApp });
  initSettingsModal({ onSaved: renderApp });
  initBilanModal();
  initExportModal();

  // Détection automatique du mode au chargement :
  // ?eval=ID_EVALUATION -> Mode Collègue / Évaluateur invité
  // Sans paramètre -> Mode Créateur / Enseignant (Authentification PocketBase)
  const sharedEvalParam = getEvalParamFromUrl();
  if (sharedEvalParam) {
    void loadColleagueSharedEvaluation(sharedEvalParam);
  } else {
    state.appMode = 'auth';
    state.backendMode = 'pocketbase';
    renderApp();
  }
}

bootstrap();
