import {
  getEvaluationById,
  isPocketBaseMode,
  setEvaluationShareActive,
  touchEvaluation,
} from '../core/state.js';
import {
  deleteLocalSubmission,
  deleteSubmissionInPb,
  fetchLocalSubmissions,
  fetchSubmissionsInPb,
  mergeSubmissionIntoEvaluation,
} from '../services/pocketbase.js';
import { formatDateFr, formatScoreFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';
import { openConfirm, showToast } from './ui-helpers.js';

let shareEvalId = null;
let loadedSubmissions = [];
let onMergedCallback = null;
let onPreviewColleagueCallback = null;

function buildShareUrl(evalId) {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?eval=${encodeURIComponent(evalId)}`;
}

function renderSubmissionsList(ev) {
  const listEl = document.getElementById('shareSubmissionsList');
  if (!listEl) return;

  if (!loadedSubmissions.length) {
    listEl.innerHTML = `
      <div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 text-center text-xs text-slate-500">
        Aucune évaluation soumise par un collègue pour le moment.
      </div>
    `;
    return;
  }

  listEl.innerHTML = loadedSubmissions
    .map((sub) => {
      const studentsArr = Array.isArray(sub.answers?.students) ? sub.answers.students : [];
      const gradedCount = studentsArr.length;
      const absentCount = studentsArr.filter((s) => s && s.absent).length;
      const avgText =
        typeof sub.score === 'number' && sub.score > 0
          ? `${formatScoreFr(sub.score)}/${ev.settings.maxScore}`
          : '—';

      return `
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0 space-y-0.5">
            <div class="font-extrabold text-sm text-slate-900 truncate">
              ${escapeHtml(sub.candidate_name || 'Collègue')}
            </div>
            <div class="text-[11px] text-slate-500">
              ${formatDateFr(sub.created || sub.answers?.submittedAt)} • ${gradedCount} étudiant(s) saisi(s)${absentCount > 0 ? ` (${absentCount} abs.)` : ''} • Moy. ${avgText}
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-merge-sub="${escapeHtml(sub.id)}"
              class="px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition"
            >
              Fusionner
            </button>
            <button
              type="button"
              data-del-sub="${escapeHtml(sub.id)}"
              title="Supprimer cette soumission"
              class="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
              </svg>
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

async function loadSubmissionsForCurrentEval() {
  const ev = getEvaluationById(shareEvalId);
  const listEl = document.getElementById('shareSubmissionsList');
  if (!ev || !listEl) return;

  listEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">Chargement des évaluations reçues...</p>`;

  try {
    if (isPocketBaseMode()) {
      loadedSubmissions = ev.pbSynced ? await fetchSubmissionsInPb(ev.id) : [];
    } else {
      loadedSubmissions = fetchLocalSubmissions(ev.id);
    }
    renderSubmissionsList(ev);
  } catch (err) {
    listEl.innerHTML = `<p class="text-xs text-rose-600 text-center py-2">${escapeHtml(err.message || 'Erreur de chargement.')}</p>`;
  }
}

function renderShareLinkUI(ev) {
  const toggleBtn = document.getElementById('shareActiveToggle');
  const knob = document.getElementById('shareActiveKnob');
  const statusBadge = document.getElementById('shareStatusBadge');
  const localNotice = document.getElementById('shareLocalNotice');
  const linkSection = document.getElementById('shareLinkSection');
  const urlInput = document.getElementById('shareUrlInput');
  const copyBtn = document.getElementById('btnCopyShareUrl');
  const previewBtn = document.getElementById('btnPreviewColleague');
  const subtitle = document.getElementById('shareModalSubtitle');

  const active = Boolean(ev.isActive);

  if (subtitle) subtitle.textContent = ev.title;
  if (urlInput) urlInput.value = buildShareUrl(ev.id);

  if (localNotice) {
    localNotice.classList.toggle('hidden', isPocketBaseMode());
  }

  if (toggleBtn) {
    toggleBtn.setAttribute('aria-checked', String(active));
    toggleBtn.classList.toggle('bg-teal-600', active);
    toggleBtn.classList.toggle('bg-slate-300', !active);
  }

  if (knob) {
    knob.classList.toggle('translate-x-6', active);
    knob.classList.toggle('translate-x-1', !active);
  }

  if (statusBadge) {
    statusBadge.textContent = active ? 'Actif' : 'Désactivé';
    statusBadge.className = active
      ? 'text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200';
  }

  if (copyBtn) copyBtn.disabled = !active;
  if (previewBtn) previewBtn.disabled = !active;

  if (linkSection) {
    linkSection.classList.toggle('opacity-50', !active);
  }
}

export async function openShareModal(evalId) {
  const ev = getEvaluationById(evalId);
  if (!ev) return;

  shareEvalId = ev.id;
  loadedSubmissions = [];
  renderShareLinkUI(ev);
  document.getElementById('shareModal')?.classList.remove('hidden');
  await loadSubmissionsForCurrentEval();
}

export function closeShareModal() {
  document.getElementById('shareModal')?.classList.add('hidden');
  shareEvalId = null;
  loadedSubmissions = [];
}

export function initShareModal({ onMerged, onPreviewColleague }) {
  onMergedCallback = onMerged;
  onPreviewColleagueCallback = onPreviewColleague;

  document.getElementById('btnCloseShare')?.addEventListener('click', closeShareModal);

  document.getElementById('shareActiveToggle')?.addEventListener('click', async () => {
    const toggleBtn = document.getElementById('shareActiveToggle');
    const ev = getEvaluationById(shareEvalId);
    if (!ev || !toggleBtn || toggleBtn.disabled) return;

    const nextActive = !Boolean(ev.isActive);
    toggleBtn.disabled = true;
    try {
      await setEvaluationShareActive(ev.id, nextActive);
      shareEvalId = ev.id;
      renderShareLinkUI(ev);
      if (typeof onMergedCallback === 'function') onMergedCallback();
      showToast(
        nextActive
          ? 'Lien de partage activé ! Vos collègues peuvent maintenant évaluer.'
          : 'Lien de partage désactivé.',
        nextActive ? 'success' : 'info'
      );
    } catch (err) {
      renderShareLinkUI(ev);
      showToast(err.message || 'Impossible de modifier le partage.', 'error');
    } finally {
      toggleBtn.disabled = false;
    }
  });

  document.getElementById('btnCopyShareUrl')?.addEventListener('click', async () => {
    const input = document.getElementById('shareUrlInput');
    const url = input?.value;
    if (!url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        input.select();
        document.execCommand('copy');
      }
      showToast('Lien de partage copié dans le presse-papiers !', 'success');
    } catch {
      showToast('Sélectionnez et copiez le lien manuellement.', 'info');
    }
  });

  document.getElementById('btnPreviewColleague')?.addEventListener('click', () => {
    const ev = getEvaluationById(shareEvalId);
    if (!ev || !ev.isActive) return;
    closeShareModal();
    if (typeof onPreviewColleagueCallback === 'function') {
      onPreviewColleagueCallback(ev.id);
    }
  });

  document.getElementById('btnRefreshSubmissions')?.addEventListener('click', () => {
    void loadSubmissionsForCurrentEval();
  });

  document.getElementById('shareSubmissionsList')?.addEventListener('click', (e) => {
    const mergeBtn = e.target.closest('[data-merge-sub]');
    if (mergeBtn) {
      const ev = getEvaluationById(shareEvalId);
      const sub = loadedSubmissions.find((s) => s.id === mergeBtn.dataset.mergeSub);
      if (!ev || !sub) return;

      openConfirm(
        'Fusionner cette évaluation ?',
        `Les notes, absences, bonus/malus et remarques saisis par « ${sub.candidate_name || 'Collègue'} » seront appliqués aux étudiants concernés sans modifier vos paramètres.`,
        () => {
          const { updatedStudents } = mergeSubmissionIntoEvaluation(ev, sub);
          touchEvaluation(ev, true);
          if (typeof onMergedCallback === 'function') onMergedCallback();
          showToast(
            `${updatedStudents} étudiant(s) mis à jour depuis l'évaluation de ${sub.candidate_name || 'Collègue'}.`,
            'success'
          );
        },
        'Fusionner'
      );
      return;
    }

    const delBtn = e.target.closest('[data-del-sub]');
    if (delBtn) {
      const sub = loadedSubmissions.find((s) => s.id === delBtn.dataset.delSub);
      if (!sub) return;
      openConfirm(
        'Supprimer cette soumission ?',
        `Supprimer les évaluations envoyées par « ${sub.candidate_name || 'Collègue'} » ?`,
        async () => {
          try {
            if (isPocketBaseMode()) {
              await deleteSubmissionInPb(sub.id);
            } else {
              deleteLocalSubmission(shareEvalId, sub.id);
            }
            loadedSubmissions = loadedSubmissions.filter((s) => s.id !== sub.id);
            const ev = getEvaluationById(shareEvalId);
            if (ev) renderSubmissionsList(ev);
            showToast('Soumission supprimée.', 'info');
          } catch (err) {
            showToast(err.message || 'Erreur lors de la suppression.', 'error');
          }
        },
        'Supprimer'
      );
    }
  });
}
