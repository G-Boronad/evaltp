import './styles/main.css';

import { getPrivacyConfig } from './config/privacy.js';
import {
  getActiveEvaluation,
  getEvaluationById,
  initLocalState,
  isColleagueMode,
  isPocketBaseMode,
  loadSharedEvaluationsFromPb,
  loadTeacherEvaluationsFromPb,
  onPersistenceEvent,
  resetEvaluationsState,
  setActiveEvaluation,
  state,
} from './core/state.js';
import { clearSensitiveBrowserData } from './core/storage.js';
import { getSubgroupKey } from './models/student.js';
import {
  fetchSharedEvaluation,
  isTeacherAuthenticated,
  isValidRecordId,
  logoutTeacher,
  resetPocketBaseUrlPreference,
  submitColleagueEvaluationInPb,
  submitColleagueEvaluationLocally,
} from './services/pocketbase.js';
import { initAuthView, renderAuthView } from './components/auth-view.js';
import { initBilanModal, openBilanModal } from './components/bilan-modal.js';
import { initDashboard, renderDashboard } from './components/dashboard.js';
import { initEvaluationView, renderEvaluationView } from './components/evaluation-view.js';
import { initExportModal, openExportModal } from './components/export-modal.js';
import { initPrivacyModal, openPrivacyModal } from './components/privacy-modal.js';
import { initSettingsModal, openSettingsModal } from './components/settings-modal.js';
import { initShareModal, openShareModal } from './components/share-modal.js';
import { initStudentModal, openStudentModal } from './components/student-modal.js';
import { initSubgroupModal, openSubgroupModal } from './components/subgroup-modal.js';
import { initConfirmModal, initInfoModal, showToast } from './components/ui-helpers.js';
import { initWizardModal, openWizardModal } from './components/wizard-modal.js';
import { deepClone, escapeHtml } from './utils/helpers.js';

// Sauvegarde en mémoire de l'espace enseignant lorsqu'il ouvre une évaluation partagée ou un aperçu collègue
let teacherContextSnapshot = null;
let inactivityTimerId = null;
let lastActivityTs = 0;

function getEvalParamFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('eval');
  if (!raw) return null;
  const trimmed = raw.trim();
  return isValidRecordId(trimmed) ? trimmed : '__INVALID__';
}

function clearEvalParamFromUrl() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('eval')) {
      url.searchParams.delete('eval');
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore history API errors
  }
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

    document.getElementById('evaluationView')?.classList.remove('hidden');
    const exitPreviewBtn = document.getElementById('btnExitColleaguePreview');
    if (exitPreviewBtn) {
      exitPreviewBtn.classList.toggle('hidden', !teacherContextSnapshot);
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
  clearEvalParamFromUrl();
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

function saveTeacherContextIfNeeded() {
  if (teacherContextSnapshot || state.appMode !== 'teacher') return;
  teacherContextSnapshot = {
    backendMode: state.backendMode,
    currentUser: state.currentUser,
    evaluations: state.evaluations,
    sharedEvaluations: state.sharedEvaluations,
    activeEvalId: state.activeEvalId,
  };
}

function applyLocalShareFilter(ev) {
  const copy = deepClone(ev);
  const groups = Array.isArray(copy.sharedGroups) ? copy.sharedGroups.filter(Boolean) : [];
  if (groups.length > 0) {
    const allowed = new Set(groups);
    copy.students = copy.students.filter((s) => allowed.has(s.group));
    const allowedSg = new Set(copy.students.map((s) => getSubgroupKey(s)));
    for (const k of Object.keys(copy.subgroupNotes || {})) {
      if (!allowedSg.has(k)) delete copy.subgroupNotes[k];
    }
    for (const k of Object.keys(copy.subgroupMalus || {})) {
      if (!allowedSg.has(k)) delete copy.subgroupMalus[k];
    }
  }
  if (copy.shareHideExisting) {
    copy.students = copy.students.map((s) => ({
      ...s,
      grades: {},
      note: '',
      malus: 0,
      malusComment: '',
      absent: false,
      absentDate: '',
    }));
    copy.subgroupNotes = {};
    copy.subgroupMalus = {};
  }
  return copy;
}

async function openSharedEvaluation(evalId) {
  if (!isTeacherAuthenticated()) {
    state.pendingSharedEvalId = isValidRecordId(evalId) ? evalId : null;
    state.appMode = 'auth';
    state.backendMode = 'pocketbase';
    renderApp();
    return;
  }

  saveTeacherContextIfNeeded();
  state.appMode = 'colleague';
  state.backendMode = 'pocketbase';
  state.sharedEvalId = evalId;
  state.colleagueSubmitted = false;
  state.colleagueName = state.currentUser?.name || state.currentUser?.email || '';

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
    state.colleagueBaseline = deepClone(sharedEv);
    state.evaluations = [sharedEv];
    setActiveEvaluation(sharedEv.id);
    renderApp();
  } catch (err) {
    hideAllMainViews();
    const errEl = document.getElementById('sharedErrorMessage');
    if (errEl) {
      errEl.textContent =
        err.message ||
        "Cette évaluation est introuvable ou vous n'êtes pas invité à y accéder.";
    }
    document.getElementById('sharedErrorView')?.classList.remove('hidden');
  }
}

async function startColleaguePreviewFromTeacher(evalId) {
  const ev = getEvaluationById(evalId);
  if (!ev) return;

  if (isPocketBaseMode() && ev.pbSynced) {
    await openSharedEvaluation(ev.id);
    return;
  }

  saveTeacherContextIfNeeded();
  const filtered = applyLocalShareFilter(ev);
  state.appMode = 'colleague';
  state.sharedEvalId = ev.id;
  state.colleagueSubmitted = false;
  state.colleagueName = state.currentUser?.name || '';
  state.colleagueBaseline = deepClone(filtered);
  state.evaluations = [deepClone(filtered)];
  setActiveEvaluation(ev.id);
  renderApp();
}

function exitColleaguePreview() {
  clearEvalParamFromUrl();
  if (!teacherContextSnapshot) {
    if (isTeacherAuthenticated()) {
      state.appMode = 'teacher';
      state.backendMode = 'pocketbase';
      state.sharedEvalId = null;
      state.activeEvalId = null;
      renderApp();
    } else {
      state.appMode = 'auth';
      state.backendMode = 'pocketbase';
      renderApp();
    }
    return;
  }

  state.appMode = 'teacher';
  state.backendMode = teacherContextSnapshot.backendMode;
  state.currentUser = teacherContextSnapshot.currentUser;
  state.evaluations = teacherContextSnapshot.evaluations;
  state.sharedEvaluations = teacherContextSnapshot.sharedEvaluations || [];
  state.activeEvalId = teacherContextSnapshot.activeEvalId;
  state.sharedEvalId = null;
  state.colleagueSubmitted = false;
  state.colleagueBaseline = null;
  teacherContextSnapshot = null;
  renderApp();

  if (isPocketBaseMode() && isTeacherAuthenticated()) {
    void Promise.all([loadTeacherEvaluationsFromPb(), loadSharedEvaluationsFromPb()]).then(() => {
      if (state.appMode === 'teacher') renderApp();
    });
  }
}

async function enterTeacherPocketBaseMode(teacher) {
  state.backendMode = 'pocketbase';
  state.appMode = 'teacher';
  state.currentUser = teacher;
  teacherContextSnapshot = null;
  resetEvaluationsState();
  scheduleInactivityLogout();

  try {
    await Promise.all([loadTeacherEvaluationsFromPb(), loadSharedEvaluationsFromPb()]);
    const pendingId = state.pendingSharedEvalId;
    state.pendingSharedEvalId = null;

    if (pendingId && pendingId !== '__INVALID__') {
      await openSharedEvaluation(pendingId);
      return;
    }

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
  state.pendingSharedEvalId = null;
  teacherContextSnapshot = null;
  clearEvalParamFromUrl();
  clearInactivityTimer();
  initLocalState();
  renderApp();
  showToast('Mode local activé (sauvegarde navigateur).', 'info');
}

function handleLogout({ reason = 'manual' } = {}) {
  clearInactivityTimer();
  const wasConnected = isPocketBaseMode() && Boolean(state.currentUser);
  if (wasConnected) {
    logoutTeacher();
  }
  clearSensitiveBrowserData({ includeLocalEvaluations: false });
  state.currentUser = null;
  state.backendMode = 'pocketbase';
  state.appMode = 'auth';
  state.sharedEvalId = null;
  state.pendingSharedEvalId = null;
  state.colleagueBaseline = null;
  teacherContextSnapshot = null;
  clearEvalParamFromUrl();
  resetEvaluationsState();
  renderApp();

  if (reason === 'inactivity') {
    showToast('Session fermée automatiquement après inactivité (sécurité RGPD).', 'info');
  } else if (wasConnected) {
    showToast('Déconnecté et caches temporaires nettoyés.', 'info');
  } else {
    showToast(
      'Mode local quitté. Sur un poste partagé, pensez à effacer les données locales depuis « Confidentialité & RGPD ».',
      'info'
    );
  }
}

function clearInactivityTimer() {
  if (inactivityTimerId !== null) {
    clearTimeout(inactivityTimerId);
    inactivityTimerId = null;
  }
}

function scheduleInactivityLogout() {
  clearInactivityTimer();
  if (!isPocketBaseMode() || !isTeacherAuthenticated()) return;
  const timeoutMin = getPrivacyConfig().inactivityTimeoutMin;
  if (!timeoutMin || timeoutMin <= 0) return;
  inactivityTimerId = setTimeout(() => {
    if (isPocketBaseMode() && isTeacherAuthenticated()) {
      handleLogout({ reason: 'inactivity' });
    }
  }, timeoutMin * 60 * 1000);
}

function setupInactivityTracking() {
  const onActivity = () => {
    const now = Date.now();
    if (now - lastActivityTs < 10000) return;
    lastActivityTs = now;
    scheduleInactivityLogout();
  };
  for (const evt of ['pointerdown', 'keydown', 'touchstart', 'scroll', 'mousemove']) {
    window.addEventListener(evt, onActivity, { passive: true });
  }
}

async function handleSubmitColleagueEvaluation() {
  const ev = getActiveEvaluation();
  if (!ev || !isColleagueMode()) return;

  const nameInput = document.getElementById('colleagueNameInput');
  const submitBtn = document.getElementById('btnSubmitColleague');
  const evaluatorName = (
    nameInput?.value ||
    state.colleagueName ||
    state.currentUser?.name ||
    state.currentUser?.email ||
    ''
  ).trim();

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
  document.getElementById('btnLogout')?.addEventListener('click', () => handleLogout());
  document.getElementById('btnExitColleaguePreview')?.addEventListener('click', exitColleaguePreview);
  document.getElementById('btnSharedErrorBack')?.addEventListener('click', exitColleaguePreview);
  document
    .getElementById('btnOpenPrivacyFromSharedError')
    ?.addEventListener('click', openPrivacyModal);

  document.getElementById('btnRetrySharedEval')?.addEventListener('click', () => {
    const evalId = state.sharedEvalId || getEvalParamFromUrl();
    if (evalId) {
      void openSharedEvaluation(evalId);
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
  setupInactivityTracking();
  initConfirmModal();
  initInfoModal();
  initPrivacyModal({
    onLocalPurged: () => {
      if (!isPocketBaseMode() && state.appMode === 'teacher') {
        resetEvaluationsState();
        renderApp();
      } else if (state.appMode === 'auth') {
        resetPocketBaseUrlPreference();
        renderAuthView();
      }
    },
    onAccountDeleted: () => {
      clearInactivityTimer();
      state.currentUser = null;
      state.backendMode = 'pocketbase';
      state.appMode = 'auth';
      state.sharedEvalId = null;
      state.pendingSharedEvalId = null;
      teacherContextSnapshot = null;
      clearEvalParamFromUrl();
      resetEvaluationsState();
      renderApp();
    },
    onProfileUpdated: (updatedTeacher) => {
      state.currentUser = updatedTeacher;
      if (teacherContextSnapshot) {
        teacherContextSnapshot.currentUser = updatedTeacher;
      }
      if (isColleagueMode()) {
        state.colleagueName = updatedTeacher.name || updatedTeacher.email || '';
      }
      renderHeader();
    },
  });

  initAuthView({
    onAuthenticated: enterTeacherPocketBaseMode,
    onLocalMode: enterTeacherLocalMode,
  });

  initDashboard({
    onOpenEvaluation: openEvaluation,
    onOpenSharedEvaluation: (evalId) => void openSharedEvaluation(evalId),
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
    onPreviewColleague: (evalId) => void startColleaguePreviewFromTeacher(evalId),
  });

  initWizardModal({
    onCreated: (newEvalId) => openEvaluation(newEvalId),
  });

  initStudentModal({ onClose: renderApp });
  initSubgroupModal({ onClose: renderApp });
  initSettingsModal({ onSaved: renderApp });
  initBilanModal();
  initExportModal();

  // Par sécurité RGPD, l'accès à une évaluation partagée (?eval=ID) exige désormais une connexion.
  const sharedEvalParam = getEvalParamFromUrl();
  if (sharedEvalParam) {
    state.pendingSharedEvalId = sharedEvalParam;
  }
  state.appMode = 'auth';
  state.backendMode = 'pocketbase';
  renderApp();
}

bootstrap();
