import { getPrivacyConfig } from '../config/privacy.js';
import { isPocketBaseMode, state } from '../core/state.js';
import { clearSensitiveBrowserData } from '../core/storage.js';
import { downloadBackupJson } from '../services/backup.js';
import {
  changeTeacherPassword,
  deleteCurrentTeacherAccount,
  fetchAllTeacherSubmissions,
  updateTeacherProfile,
} from '../services/pocketbase.js';
import { openConfirm, showToast } from './ui-helpers.js';

let onLocalPurgedCallback = null;
let onAccountDeletedCallback = null;
let onProfileUpdatedCallback = null;

function renderPrivacyMentions() {
  const cfg = getPrivacyConfig();

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };

  setText('privControllerName', cfg.controllerName);
  const addrWrap = document.getElementById('privControllerAddressWrap');
  if (addrWrap) {
    addrWrap.classList.toggle('hidden', !cfg.controllerAddress);
  }
  setText('privControllerAddress', cfg.controllerAddress);

  const dpoRow = document.getElementById('privDpoRow');
  if (dpoRow) {
    dpoRow.classList.toggle('hidden', !cfg.dpoEmail);
  }
  setText('privDpoEmail', cfg.dpoEmail);

  setText('privLegalBasis', cfg.legalBasis);
  setText('privHostingLocation', cfg.hostingLocation);
  setText('privRetentionPeriod', cfg.retentionPeriod);
}

export function openPrivacyModal() {
  renderPrivacyMentions();

  const accountSection = document.getElementById('privacyAccountSection');
  const accountEmailEl = document.getElementById('privacyAccountEmail');
  const profileNameInput = document.getElementById('profileNameInput');
  const pwdForm = document.getElementById('passwordChangeForm');
  const exportBtn = document.getElementById('btnPrivacyExportAll');

  const isConnectedUser = isPocketBaseMode() && Boolean(state.currentUser);

  if (accountSection) {
    accountSection.classList.toggle('hidden', !isConnectedUser);
  }
  if (accountEmailEl && isConnectedUser) {
    accountEmailEl.textContent = state.currentUser.email || state.currentUser.name || '';
  }
  if (profileNameInput && isConnectedUser) {
    profileNameInput.value = state.currentUser.name || '';
  }
  if (pwdForm) {
    pwdForm.classList.add('hidden');
    pwdForm.reset();
  }
  if (exportBtn) {
    exportBtn.classList.toggle('hidden', state.appMode === 'auth');
  }

  document.getElementById('privacyModal')?.classList.remove('hidden');
}

export function closePrivacyModal() {
  document.getElementById('privacyModal')?.classList.add('hidden');
}

export function initPrivacyModal({ onLocalPurged, onAccountDeleted, onProfileUpdated }) {
  onLocalPurgedCallback = onLocalPurged;
  onAccountDeletedCallback = onAccountDeleted;
  onProfileUpdatedCallback = onProfileUpdated;

  document.getElementById('btnClosePrivacy')?.addEventListener('click', closePrivacyModal);
  document.getElementById('btnClosePrivacyBottom')?.addEventListener('click', closePrivacyModal);

  document.getElementById('btnPrivacyExportAll')?.addEventListener('click', async () => {
    const isConnected = isPocketBaseMode() && Boolean(state.currentUser);
    const btn = document.getElementById('btnPrivacyExportAll');
    if (btn) btn.disabled = true;
    try {
      let submissions = null;
      if (isConnected) {
        submissions = await fetchAllTeacherSubmissions();
      }
      const result = downloadBackupJson(state.appMode === 'teacher' ? state.evaluations : [], {
        teacher: isConnected ? state.currentUser : null,
        submissions,
        filenamePrefix: 'EvalTP_Export_RGPD',
      });
      if (!result.ok) {
        showToast(result.error, 'info');
      } else {
        showToast('Export RGPD complet (.json) téléchargé.', 'success');
      }
    } catch (err) {
      showToast(err.message || "Erreur lors de l'export RGPD.", 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btnPurgeLocalData')?.addEventListener('click', () => {
    openConfirm(
      'Effacer toutes les données locales du navigateur ?',
      'Toutes les évaluations stockées en mode local, les soumissions locales, les instantanés temporaires et la préférence de serveur de ce navigateur seront définitivement supprimés (vos données enregistrées sur un serveur distant ne sont pas affectées).',
      () => {
        clearSensitiveBrowserData({
          includeLocalEvaluations: true,
          includePreferences: true,
        });
        closePrivacyModal();
        if (typeof onLocalPurgedCallback === 'function') {
          onLocalPurgedCallback();
        }
        showToast('Toutes les données locales de ce navigateur ont été effacées.', 'info');
      },
      'Effacer les données locales',
      {
        requireCheck: true,
        checkLabel: 'Je confirme vouloir effacer toutes les données stockées dans ce navigateur.',
      }
    );
  });

  document.getElementById('profileUpdateForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('profileNameInput');
    const btn = document.getElementById('btnSaveProfile');
    if (!input) return;
    if (btn) btn.disabled = true;
    try {
      const updated = await updateTeacherProfile({ name: input.value });
      if (updated && typeof onProfileUpdatedCallback === 'function') {
        onProfileUpdatedCallback(updated);
      }
      showToast('Votre nom de profil a été mis à jour.', 'success');
    } catch (err) {
      showToast(err.message || 'Impossible de mettre à jour le profil.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btnTogglePasswordForm')?.addEventListener('click', () => {
    document.getElementById('passwordChangeForm')?.classList.toggle('hidden');
  });

  document.getElementById('passwordChangeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const oldPassword = document.getElementById('pwdOldInput')?.value || '';
    const password = document.getElementById('pwdNewInput')?.value || '';
    const passwordConfirm = document.getElementById('pwdNewConfirmInput')?.value || '';
    const btn = document.getElementById('btnSavePassword');
    if (btn) btn.disabled = true;
    try {
      await changeTeacherPassword({ oldPassword, password, passwordConfirm });
      form.reset();
      form.classList.add('hidden');
      showToast('Votre mot de passe a été modifié.', 'success');
    } catch (err) {
      showToast(err.message || 'Impossible de modifier le mot de passe.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btnDeleteMyAccount')?.addEventListener('click', () => {
    const teacher = state.currentUser;
    if (!teacher) return;

    openConfirm(
      'Supprimer définitivement mon compte enseignant ?',
      'Cette action supprime votre compte enseignant sur le serveur ainsi que l’ensemble de vos évaluations et soumissions associées, et efface les caches locaux de ce navigateur.',
      async () => {
        try {
          await deleteCurrentTeacherAccount();
          clearSensitiveBrowserData({
            includeLocalEvaluations: false,
            includePreferences: true,
          });
          closePrivacyModal();
          if (typeof onAccountDeletedCallback === 'function') {
            onAccountDeletedCallback();
          }
          showToast('Votre compte enseignant et vos données serveur ont été supprimés.', 'info');
        } catch (err) {
          showToast(err.message || 'Impossible de supprimer votre compte.', 'error');
        }
      },
      'Supprimer mon compte',
      {
        details: [
          `Compte : ${teacher.name || 'Enseignant'} (${teacher.email || ''})`,
          `Évaluations synchronisées : ${state.appMode === 'teacher' ? state.evaluations.length : 'toutes'}`,
          'Conseil : téléchargez un export .json avant suppression si vous souhaitez archiver vos grilles.',
        ],
        requireCheck: true,
        checkLabel: 'Je confirme vouloir supprimer définitivement mon compte et toutes mes données serveur.',
      }
    );
  });
}
