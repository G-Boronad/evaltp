import { EVALUATION_MODES } from '../core/constants.js';
import {
  deleteEvaluationById,
  getEvaluationById,
  isPocketBaseMode,
  prependEvaluations,
  state,
  upsertEvaluations,
} from '../core/state.js';
import { createDemoEvaluations, duplicateEvaluation, isEvaluationShareExpired } from '../models/evaluation.js';
import { downloadBackupJson, readBackupJsonFile } from '../services/backup.js';
import { computeEvaluationStats } from '../services/statistics.js';
import { formatDateFr, formatScoreFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';
import { openPrivacyModal } from './privacy-modal.js';
import { openConfirm, openInfoModal, showToast } from './ui-helpers.js';

export function renderDashboard() {
  const emptyDashboardBox = document.getElementById('emptyDashboardBox');
  const evaluationsGrid = document.getElementById('evaluationsGrid');
  const subtitle = document.getElementById('dashboardSubtitle');
  if (!emptyDashboardBox || !evaluationsGrid) return;

  if (subtitle) {
    subtitle.textContent = isPocketBaseMode()
      ? 'Vos évaluations sont synchronisées sur votre serveur PocketBase. Invitez des collègues par compte pour partager.'
      : 'Mode local actif : vos évaluations sont enregistrées dans le cache de ce navigateur.';
  }

  renderSharedWithMeSection();

  if (state.evaluations.length === 0) {
    emptyDashboardBox.classList.remove('hidden');
    evaluationsGrid.classList.add('hidden');
    evaluationsGrid.innerHTML = '';
    return;
  }

  emptyDashboardBox.classList.add('hidden');
  evaluationsGrid.classList.remove('hidden');

  evaluationsGrid.innerHTML = state.evaluations
    .map((ev) => {
      const stats = computeEvaluationStats(ev);
      const isSg = ev.mode === EVALUATION_MODES.SUBGROUP;
      const modeBadge = isSg
        ? `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Sous-groupes</span>`
        : `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">Individuelle</span>`;
      const shareExpired = ev.isActive && isEvaluationShareExpired(ev);
      const collabCount = Array.isArray(ev.sharedWith) ? ev.sharedWith.length : 0;
      const sharedBadge = ev.isActive
        ? shareExpired
          ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">Partage expiré</span>`
          : `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Partagé (${collabCount})</span>`
        : '';

      return `
        <article class="bg-white rounded-3xl border border-slate-200/90 hover:border-teal-400 shadow-xs hover:shadow-md transition p-5 flex flex-col justify-between gap-4">
          <div class="space-y-3 cursor-pointer" data-open-eval="${escapeHtml(ev.id)}">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap">
                ${modeBadge}
                ${sharedBadge}
              </div>
              <span class="text-[11px] text-slate-400 font-medium">${formatDateFr(ev.updatedAt)}</span>
            </div>

            <div>
              <h2 class="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">${escapeHtml(ev.title)}</h2>
              <p class="text-xs text-slate-500 mt-1">
                ${stats.completed} / ${stats.total} évalués${stats.absentCount > 0 ? ` • ${stats.absentCount} absent${stats.absentCount > 1 ? 's' : ''}` : ''} • ${ev.competencies.length} compétence(s) • Moyenne :
                <strong class="text-slate-800">${stats.avg !== null ? `${formatScoreFr(stats.avg)}/${ev.settings.maxScore}` : '—'}</strong>
              </p>
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-[11px] font-bold text-slate-500">
                <span>Avancement</span>
                <span>${stats.pct}%</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-gradient-to-r from-teal-500 to-emerald-500 rounded-full" style="width: ${stats.pct}%"></div>
              </div>
            </div>
          </div>

          <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <button
              type="button"
              data-open-eval="${escapeHtml(ev.id)}"
              class="px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition"
            >
              Ouvrir
            </button>

            <div class="flex items-center gap-1">
              <button
                type="button"
                data-share-eval="${escapeHtml(ev.id)}"
                title="Partager avec un collègue"
                class="p-2 rounded-xl ${
                  ev.isActive
                    ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                    : 'text-teal-700 hover:bg-teal-50'
                } transition text-xs font-bold"
              >
                Partager
              </button>
              <button
                type="button"
                data-bilan-eval="${escapeHtml(ev.id)}"
                title="Bilan par compétence"
                class="p-2 rounded-xl text-indigo-700 hover:bg-indigo-50 transition text-xs font-bold"
              >
                Bilan
              </button>
              <button
                type="button"
                data-export-eval="${escapeHtml(ev.id)}"
                title="Exporter"
                class="p-2 rounded-xl text-emerald-700 hover:bg-emerald-50 transition text-xs font-bold"
              >
                Exporter
              </button>
              <button
                type="button"
                data-dup-eval="${escapeHtml(ev.id)}"
                title="Dupliquer cette grille"
                class="p-2 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" />
                </svg>
              </button>
              <button
                type="button"
                data-del-eval="${escapeHtml(ev.id)}"
                title="Supprimer"
                class="p-2 rounded-xl text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                </svg>
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderSharedWithMeSection() {
  const section = document.getElementById('sharedWithMeSection');
  const grid = document.getElementById('sharedWithMeGrid');
  if (!section || !grid) return;

  const items = isPocketBaseMode() && Array.isArray(state.sharedEvaluations) ? state.sharedEvaluations : [];
  if (items.length === 0) {
    section.classList.add('hidden');
    grid.innerHTML = '';
    return;
  }

  section.classList.remove('hidden');
  grid.innerHTML = items
    .map((item) => {
      const isSg = item.mode === EVALUATION_MODES.SUBGROUP;
      const modeBadge = isSg
        ? `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Sous-groupes</span>`
        : `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">Individuelle</span>`;
      const groupsTag =
        Array.isArray(item.sharedGroups) && item.sharedGroups.length > 0
          ? ` • Groupes : ${escapeHtml(item.sharedGroups.join(', '))}`
          : '';
      const expTag = item.shareExpiresAt
        ? ` • Expire le ${escapeHtml(formatDateFr(item.shareExpiresAt))}`
        : '';

      return `
        <article class="bg-white rounded-3xl border border-teal-200/80 hover:border-teal-500 shadow-xs hover:shadow-md transition p-5 flex flex-col justify-between gap-4">
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap">
                ${modeBadge}
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Invité</span>
              </div>
              <span class="text-[11px] text-slate-400 font-medium">${escapeHtml(formatDateFr(item.updated))}</span>
            </div>
            <h3 class="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">${escapeHtml(item.title)}</h3>
            <p class="text-xs text-slate-500">
              Responsable : <strong class="text-slate-700">${escapeHtml(item.ownerName || 'Collègue')}</strong>
              • ${Number(item.studentCount) || 0} étudiant(s) • ${Number(item.competencyCount) || 0} compétence(s)${groupsTag}${expTag}
            </p>
          </div>
          <div class="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              data-open-shared-eval="${escapeHtml(item.id)}"
              class="px-4 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition"
            >
              Ouvrir pour évaluer
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

export function initDashboard({
  onOpenEvaluation,
  onOpenSharedEvaluation,
  onOpenShare,
  onOpenBilan,
  onOpenExport,
  onOpenWizard,
  onStateChanged,
}) {
  document.getElementById('btnOpenInfo')?.addEventListener('click', openInfoModal);
  document.getElementById('btnOpenPrivacy')?.addEventListener('click', openPrivacyModal);
  document.getElementById('btnEmptyNewEval')?.addEventListener('click', onOpenWizard);

  document.getElementById('sharedWithMeGrid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-shared-eval]');
    if (btn && typeof onOpenSharedEvaluation === 'function') {
      onOpenSharedEvaluation(btn.dataset.openSharedEval);
    }
  });

  document.getElementById('btnLoadDemo')?.addEventListener('click', async () => {
    try {
      await prependEvaluations(createDemoEvaluations());
      onStateChanged();
      showToast('2 évaluations exemples ajoutées !', 'success');
    } catch (err) {
      showToast(err.message || "Impossible d'ajouter les exemples.", 'error');
    }
  });

  document.getElementById('btnBackupJson')?.addEventListener('click', () => {
    const result = downloadBackupJson(state.evaluations);
    if (!result.ok) {
      showToast(result.error, 'info');
    } else {
      showToast('Fichier de sauvegarde .json téléchargé.', 'success');
    }
  });

  document.getElementById('inputRestoreJson')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { evaluations } = await readBackupJsonFile(file);
      await upsertEvaluations(evaluations);
      onStateChanged();
      showToast(`${evaluations.length} évaluation(s) restaurée(s) avec succès.`, 'success');
    } catch (err) {
      showToast(err.message || 'Impossible de lire ce fichier JSON.', 'error');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('evaluationsGrid')?.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-open-eval]');
    if (openBtn) {
      onOpenEvaluation(openBtn.dataset.openEval);
      return;
    }

    const shareBtn = e.target.closest('[data-share-eval]');
    if (shareBtn) {
      onOpenShare(shareBtn.dataset.shareEval);
      return;
    }

    const bilanBtn = e.target.closest('[data-bilan-eval]');
    if (bilanBtn) {
      onOpenBilan(bilanBtn.dataset.bilanEval);
      return;
    }

    const exportBtn = e.target.closest('[data-export-eval]');
    if (exportBtn) {
      onOpenExport(exportBtn.dataset.exportEval);
      return;
    }

    const dupBtn = e.target.closest('[data-dup-eval]');
    if (dupBtn) {
      const orig = getEvaluationById(dupBtn.dataset.dupEval);
      if (orig) {
        try {
          await prependEvaluations([duplicateEvaluation(orig)]);
          onStateChanged();
          showToast('Grille dupliquée (sans notes, remarques ni absences).', 'success');
        } catch (err) {
          showToast(err.message || 'Impossible de dupliquer.', 'error');
        }
      }
      return;
    }

    const delBtn = e.target.closest('[data-del-eval]');
    if (delBtn) {
      e.stopPropagation();
      const targetEv = getEvaluationById(delBtn.dataset.delEval);
      if (!targetEv) return;
      const stats = computeEvaluationStats(targetEv);
      const details = [
        `Évaluation : ${targetEv.title}`,
        `Étudiants : ${stats.totalAll} (${stats.completed} évalué${stats.completed > 1 ? 's' : ''}${
          stats.absentCount > 0
            ? `, ${stats.absentCount} absent${stats.absentCount > 1 ? 's' : ''}`
            : ''
        })`,
      ];
      if (targetEv.isActive) {
        details.push('Le lien de partage collègue actif sera immédiatement désactivé.');
      }

      openConfirm(
        'Supprimer définitivement cette évaluation ?',
        'Toutes les notes, compétences, bonus/malus et remarques associées seront définitivement supprimés.',
        async () => {
          try {
            await deleteEvaluationById(targetEv.id);
            onStateChanged();
            showToast('Évaluation supprimée.', 'info');
          } catch (err) {
            showToast(err.message || 'Impossible de supprimer cette évaluation.', 'error');
          }
        },
        'Supprimer définitivement',
        {
          details,
          requireCheck: true,
          checkLabel: 'Je confirme vouloir supprimer définitivement cette évaluation.',
        }
      );
    }
  });
}
