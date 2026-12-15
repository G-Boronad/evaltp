import { isPocketBaseMode, state } from '../core/state.js';
import { clearSensitiveBrowserData } from '../core/storage.js';
import { downloadBackupJson } from '../services/backup.js';
import { deleteCurrentTeacherAccount } from '../services/pocketbase.js';
import { openConfirm, showToast } from './ui-helpers.js';

let onLocalPurgedCallback = null;
let onAccountDeletedCallback = null;

export function openPrivacyModal() {
  const accountSection = document.getElementById('privacyAccountSection');
  const accountEmailEl = document.getElementById('privacyAccountEmail');
  const exportBtn = document.getElementById('btnPrivacyExportAll');

  const isConnectedTeacher =
    state.appMode === 'teacher' && isPocketBaseMode() && Boolean(state.currentUser);

  if (accountSection) {
    accountSection.classList.toggle('hidden', !isConnectedTeacher);
  }
  if (accountEmailEl && isConnectedTeacher) {
    accountEmailEl.textContent = state.currentUser.email || state.currentUser.name || '';
  }
  if (exportBtn) {
    exportBtn.classList.toggle('hidden', state.appMode !== 'teacher');
  }

  document.getElementById('privacyModal')?.classList.remove('hidden');
}

export function closePrivacyModal() {
  document.getElementById('privacyModal')?.classList.add('hidden');
}

export function initPrivacyModal({ onLocalPurged, onAccountDeleted }) {
  onLocalPurgedCallback = onLocalPurged;
  onAccountDeletedCallback = onAccountDeleted;

  document.getElementById('btnClosePrivacy')?.addEventListener('click', closePrivacyModal);
  document.getElementById('btnClosePrivacyBottom')?.addEventListener('click', closePrivacyModal);

  document.getElementById('btnPrivacyExportAll')?.addEventListener('click', () => {
    const result = downloadBackupJson(state.evaluations);
    if (!result.ok) {
      showToast(result.error, 'info');
    } else {
      showToast('Export complet (.json) téléchargé.', 'success');
    }
  });

  document.getElementById('btnPurgeLocalData')?.addEventListener('click', () => {
    openConfirm(
      'Effacer toutes les données locales du navigateur ?',
      'Toutes les évaluations stockées en mode local, les soumissions locales et les instantanés temporaires de ce navigateur seront définitivement supprimés (vos données enregistrées sur un serveur distant ne sont pas affectées).',
      () => {
        clearSensitiveBrowserData({ includeLocalEvaluations: true });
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

  document.getElementById('btnDeleteMyAccount')?.addEventListener('click', () => {
    const teacher = state.currentUser;
    if (!teacher) return;

    openConfirm(
      'Supprimer définitivement mon compte enseignant ?',
      'Cette action supprime votre compte enseignant sur le serveur ainsi que l’ensemble de vos évaluations et soumissions associées, et efface les caches locaux de ce navigateur.',
      async () => {
        try {
          await deleteCurrentTeacherAccount();
          clearSensitiveBrowserData({ includeLocalEvaluations: false });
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
          `Évaluations synchronisées : ${state.evaluations.length}`,
          'Conseil : téléchargez un export .json avant suppression si vous souhaitez archiver vos grilles.',
        ],
        requireCheck: true,
        checkLabel: 'Je confirme vouloir supprimer définitivement mon compte et toutes mes données serveur.',
      }
    );
  });
}
