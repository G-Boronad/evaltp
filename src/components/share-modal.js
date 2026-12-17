import {
  getEvaluationById,
  isPocketBaseMode,
  setEvaluationShareActive,
  touchEvaluation,
} from '../core/state.js';
import { isEvaluationShareExpired } from '../models/evaluation.js';
import {
  addEvaluationCollaborator,
  analyzeSubmissionMerge,
  deleteLocalSubmission,
  deleteSubmissionInPb,
  fetchEvaluationCollaborators,
  fetchLocalSubmissions,
  fetchSubmissionsInPb,
  mergeSubmissionIntoEvaluation,
  removeEvaluationCollaborator,
  saveEvaluationInPb,
  updateEvaluationShareSettingsInPb,
} from '../services/pocketbase.js';
import { getDistinctGroups } from '../services/statistics.js';
import { formatDateFr, formatScoreFr } from '../utils/formatting.js';
import { deepClone, escapeHtml } from '../utils/helpers.js';
import { openConfirm, showToast } from './ui-helpers.js';

const MERGE_UNDO_STORAGE_KEY = 'evaltp_merge_undo_v1';
const MERGED_SUBMISSIONS_KEY = 'evaltp_merged_subs_v1';

let shareEvalId = null;
let loadedSubmissions = [];
let loadedCollaborators = [];
let onMergedCallback = null;
let onPreviewColleagueCallback = null;

// État de la modale d'aperçu / résolution de conflits avant fusion
let pendingMergeState = null;

/* ==================== PERSISTANCE SNAPSHOT PRÉ-FUSION & HISTORIQUE ==================== */

function readJsonMap(storage, storageKey) {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeJsonMap(storage, storageKey, map) {
  try {
    storage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore quota errors gracefully
  }
}

// Instantanés pré-fusion stockés uniquement en sessionStorage (effacés automatiquement à la fermeture/déconnexion)
function getMergeUndoEntry(evalId) {
  if (!evalId) return null;
  try {
    localStorage.removeItem(MERGE_UNDO_STORAGE_KEY);
  } catch {
    // Ignore legacy cleanup
  }
  const map = readJsonMap(sessionStorage, MERGE_UNDO_STORAGE_KEY);
  const entry = map[evalId];
  return entry && entry.snapshot && Array.isArray(entry.snapshot.students) ? entry : null;
}

function saveMergeUndoEntry(evalId, entry) {
  if (!evalId) return;
  try {
    localStorage.removeItem(MERGE_UNDO_STORAGE_KEY);
  } catch {
    // Ignore legacy cleanup
  }
  const map = readJsonMap(sessionStorage, MERGE_UNDO_STORAGE_KEY);
  map[evalId] = entry;
  writeJsonMap(sessionStorage, MERGE_UNDO_STORAGE_KEY, map);
}

function clearMergeUndoEntry(evalId) {
  if (!evalId) return;
  try {
    localStorage.removeItem(MERGE_UNDO_STORAGE_KEY);
  } catch {
    // Ignore
  }
  const map = readJsonMap(sessionStorage, MERGE_UNDO_STORAGE_KEY);
  if (evalId in map) {
    delete map[evalId];
    writeJsonMap(sessionStorage, MERGE_UNDO_STORAGE_KEY, map);
  }
}

function getMergedSubmissionsForEval(evalId) {
  if (!evalId) return {};
  const map = readJsonMap(sessionStorage, MERGED_SUBMISSIONS_KEY);
  const entry = map[evalId];
  return entry && typeof entry === 'object' ? entry : {};
}

function markSubmissionAsMerged(evalId, submissionId, meta) {
  if (!evalId || !submissionId) return;
  const map = readJsonMap(sessionStorage, MERGED_SUBMISSIONS_KEY);
  if (!map[evalId] || typeof map[evalId] !== 'object') {
    map[evalId] = {};
  }
  map[evalId][submissionId] = meta;
  writeJsonMap(sessionStorage, MERGED_SUBMISSIONS_KEY, map);
}

function unmarkSubmissionAsMerged(evalId, submissionId) {
  if (!evalId || !submissionId) return;
  const map = readJsonMap(sessionStorage, MERGED_SUBMISSIONS_KEY);
  if (map[evalId] && submissionId in map[evalId]) {
    delete map[evalId][submissionId];
    writeJsonMap(sessionStorage, MERGED_SUBMISSIONS_KEY, map);
  }
}

/* ==================== RENDU MODALE PARTAGE ==================== */

function buildShareUrl(evalId) {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?eval=${encodeURIComponent(evalId)}`;
}

function renderUndoBanner(ev) {
  const banner = document.getElementById('shareUndoBanner');
  const infoEl = document.getElementById('shareUndoInfo');
  if (!banner || !infoEl) return;

  const undoEntry = ev ? getMergeUndoEntry(ev.id) : null;
  if (!undoEntry) {
    banner.classList.add('hidden');
    infoEl.textContent = '';
    return;
  }

  const parts = [];
  if (undoEntry.updatedStudents > 0) {
    parts.push(`${undoEntry.updatedStudents} étudiant(s)`);
  }
  if (undoEntry.updatedSubgroups > 0) {
    parts.push(`${undoEntry.updatedSubgroups} sous-groupe(s)`);
  }
  const detailText = parts.length ? parts.join(' et ') : 'données mises à jour';

  infoEl.textContent = `Fusion de « ${undoEntry.colleagueName || 'Collègue'} » le ${formatDateFr(
    undoEntry.savedAt
  )} (${detailText}). Vous pouvez restaurer l'état exact d'avant cette fusion.`;
  banner.classList.remove('hidden');
}

function renderSubmissionsList(ev) {
  const listEl = document.getElementById('shareSubmissionsList');
  if (!listEl) return;

  renderUndoBanner(ev);

  if (!loadedSubmissions.length) {
    listEl.innerHTML = `
      <div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 text-center text-xs text-slate-500">
        Aucune évaluation soumise par un collègue pour le moment.
      </div>
    `;
    return;
  }

  const mergedMap = getMergedSubmissionsForEval(ev.id);

  listEl.innerHTML = loadedSubmissions
    .map((sub) => {
      const studentsArr = Array.isArray(sub.answers?.students) ? sub.answers.students : [];
      const gradedCount = studentsArr.length;
      const absentCount = studentsArr.filter((s) => s && s.absent).length;
      const avgText =
        typeof sub.score === 'number' && sub.score > 0
          ? `${formatScoreFr(sub.score)}/${ev.settings.maxScore}`
          : '—';
      const mergedInfo = mergedMap[sub.id];
      const deltaTag = sub.answers?.deltaOnly ? 'modifié(s)' : 'saisi(s)';

      return `
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-extrabold text-sm text-slate-900 truncate">
                ${escapeHtml(sub.candidate_name || 'Collègue')}
              </span>
              ${
                mergedInfo
                  ? `<span class="text-[11px] font-semibold text-emerald-700">&middot; Fusionnée le ${escapeHtml(
                      formatDateFr(mergedInfo.mergedAt)
                    )}</span>`
                  : ''
              }
            </div>
            <div class="text-[11px] text-slate-500">
              ${formatDateFr(sub.created || sub.answers?.submittedAt)} &bull; ${gradedCount} étudiant(s) ${deltaTag}${
                absentCount > 0 ? ` (${absentCount} abs.)` : ''
              } &bull; Moy. ${avgText}
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-merge-sub="${escapeHtml(sub.id)}"
              class="px-3 py-1.5 rounded-xl text-xs font-bold ${
                mergedInfo
                  ? 'bg-white hover:bg-teal-50 text-teal-700 border border-teal-200'
                  : 'bg-teal-600 hover:bg-teal-700 text-white'
              } transition"
            >
              ${mergedInfo ? 'Vérifier / Re-fusionner' : 'Vérifier & Fusionner'}
            </button>
            <button
              type="button"
              data-del-sub="${escapeHtml(sub.id)}"
              title="Supprimer cette soumission"
              class="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.108 48.108 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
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

  renderUndoBanner(ev);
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

function computeExpiryIsoFromPreset(preset) {
  const now = Date.now();
  const hoursByPreset = {
    '24h': 24,
    '72h': 72,
    '7d': 24 * 7,
    '30d': 24 * 30,
  };
  const hours = hoursByPreset[preset];
  if (!hours) return '';
  return new Date(now + hours * 3600 * 1000).toISOString();
}

function renderCollaboratorsList() {
  const listEl = document.getElementById('shareCollaboratorsList');
  if (!listEl) return;

  if (!loadedCollaborators.length) {
    listEl.innerHTML = `<p class="text-[11px] text-slate-500 italic">Aucun collègue invité pour le moment. Saisissez l'email d'un compte enseignant ci-dessus.</p>`;
    return;
  }

  listEl.innerHTML = loadedCollaborators
    .map(
      (col) => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
          <div class="min-w-0">
            <div class="font-bold text-slate-900 truncate">${escapeHtml(col.name || col.email)}</div>
            ${col.email && col.email !== col.name ? `<div class="text-[11px] text-slate-500 truncate">${escapeHtml(col.email)}</div>` : ''}
          </div>
          <button
            type="button"
            data-remove-collab="${escapeHtml(col.id)}"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition shrink-0"
          >
            Révoquer
          </button>
        </div>
      `
    )
    .join('');
}

async function loadCollaboratorsForCurrentEval() {
  const ev = getEvaluationById(shareEvalId);
  const listEl = document.getElementById('shareCollaboratorsList');
  if (!ev || !listEl) return;
  if (!isPocketBaseMode() || !ev.pbSynced) {
    loadedCollaborators = [];
    renderCollaboratorsList();
    return;
  }
  listEl.innerHTML = `<p class="text-[11px] text-slate-400">Chargement des collègues invités...</p>`;
  try {
    loadedCollaborators = await fetchEvaluationCollaborators(ev.id);
    ev.sharedWith = loadedCollaborators.map((c) => c.id);
    renderCollaboratorsList();
  } catch (err) {
    listEl.innerHTML = `<p class="text-[11px] text-rose-600">${escapeHtml(err.message || 'Erreur de chargement.')}</p>`;
  }
}

function renderShareGroupsList(ev) {
  const container = document.getElementById('shareGroupsList');
  if (!container) return;
  const groups = getDistinctGroups(ev);
  if (groups.length === 0) {
    container.innerHTML = `<span class="text-[11px] text-slate-400 italic">Aucun groupe défini.</span>`;
    return;
  }
  const selected = new Set(Array.isArray(ev.sharedGroups) ? ev.sharedGroups : []);
  container.innerHTML = groups
    .map((g) => {
      const checked = selected.has(g);
      return `
        <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer select-none transition ${
          checked
            ? 'bg-teal-50 border-teal-300 text-teal-900'
            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
        }">
          <input type="checkbox" data-share-group="${escapeHtml(g)}" ${checked ? 'checked' : ''} class="w-3.5 h-3.5 accent-teal-600" />
          <span>${escapeHtml(g)}</span>
        </label>
      `;
    })
    .join('');
}

async function syncShareSettings(ev) {
  if (isPocketBaseMode()) {
    await updateEvaluationShareSettingsInPb(ev);
  } else {
    touchEvaluation(ev, true);
  }
}

function renderShareLinkUI(ev) {
  const toggleBtn = document.getElementById('shareActiveToggle');
  const knob = document.getElementById('shareActiveKnob');
  const statusBadge = document.getElementById('shareStatusBadge');
  const localNotice = document.getElementById('shareLocalNotice');
  const collabWrap = document.getElementById('shareCollaboratorsWrap');
  const linkSection = document.getElementById('shareLinkSection');
  const urlInput = document.getElementById('shareUrlInput');
  const copyBtn = document.getElementById('btnCopyShareUrl');
  const previewBtn = document.getElementById('btnPreviewColleague');
  const subtitle = document.getElementById('shareModalSubtitle');
  const expiryStatus = document.getElementById('shareExpiryStatus');
  const hideExistingCheck = document.getElementById('shareHideExistingCheck');

  const isPb = isPocketBaseMode();
  const active = Boolean(ev.isActive);
  const expired = active && isEvaluationShareExpired(ev);
  const effectiveActive = active && !expired;

  if (subtitle) subtitle.textContent = ev.title;
  if (urlInput) urlInput.value = buildShareUrl(ev.id);

  if (localNotice) {
    localNotice.classList.toggle('hidden', isPb);
  }
  if (collabWrap) {
    collabWrap.classList.toggle('hidden', !isPb);
  }
  if (hideExistingCheck) {
    hideExistingCheck.checked = Boolean(ev.shareHideExisting);
  }
  renderShareGroupsList(ev);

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
    if (expired) {
      statusBadge.textContent = 'Expiré';
      statusBadge.className =
        'text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200';
    } else if (active) {
      statusBadge.textContent = 'Actif';
      statusBadge.className =
        'text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
    } else {
      statusBadge.textContent = 'Désactivé';
      statusBadge.className =
        'text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200';
    }
  }

  if (expiryStatus) {
    if (ev.shareExpiresAt) {
      const formatted = formatDateFr(ev.shareExpiresAt);
      if (expired) {
        expiryStatus.textContent = `Partage expiré le ${formatted} — choisissez une nouvelle durée pour le prolonger.`;
        expiryStatus.className = 'text-[11px] font-semibold text-amber-800';
      } else {
        expiryStatus.textContent = `Expire automatiquement le ${formatted} (vérifié côté serveur).`;
        expiryStatus.className = 'text-[11px] font-medium text-teal-700';
      }
    } else {
      expiryStatus.textContent = 'Aucune date d’expiration définie (pensez à désactiver après la séance).';
      expiryStatus.className = 'text-[11px] text-slate-500';
    }
  }

  if (copyBtn) copyBtn.disabled = !isPb || !effectiveActive;
  if (previewBtn) previewBtn.disabled = !effectiveActive;

  if (linkSection) {
    linkSection.classList.toggle('opacity-60', !active);
  }
}

/* ==================== MODALE APERÇU & RÉSOLUTION DE CONFLITS ==================== */

function closeMergePreviewModal() {
  document.getElementById('mergePreviewModal')?.classList.add('hidden');
  pendingMergeState = null;
}

function updateMergePreviewFooter() {
  if (!pendingMergeState) return;
  const { analysis, selectedStudentIds, selectedSubgroupKeys } = pendingMergeState;

  const totalSelected = selectedStudentIds.size + selectedSubgroupKeys.size;
  const conflictStudentIds = new Set(analysis.conflictStudents.map((item) => item.studentId));
  const conflictSgKeys = new Set(analysis.conflictSubgroups.map((item) => item.key));

  let overwrittenCount = 0;
  for (const id of selectedStudentIds) {
    if (conflictStudentIds.has(id)) overwrittenCount++;
  }
  for (const key of selectedSubgroupKeys) {
    if (conflictSgKeys.has(key)) overwrittenCount++;
  }

  const footerInfo = document.getElementById('mergePreviewFooterInfo');
  const applyBtn = document.getElementById('btnApplyMergePreview');

  if (footerInfo) {
    if (totalSelected === 0) {
      footerInfo.textContent = 'Aucun élément sélectionné.';
    } else if (overwrittenCount > 0) {
      footerInfo.innerHTML = `<span class="font-bold text-amber-800">${totalSelected} élément(s) sélectionné(s) dont ${overwrittenCount} écrasement(s)</span> &middot; Sauvegarde pré-fusion automatique`;
    } else {
      footerInfo.textContent = `${totalSelected} ajout(s) sans écrasement · Sauvegarde pré-fusion automatique`;
    }
  }

  if (applyBtn) {
    applyBtn.disabled = totalSelected === 0;
    if (overwrittenCount > 0) {
      applyBtn.textContent = `Appliquer (${overwrittenCount} écrasement${overwrittenCount > 1 ? 's' : ''})`;
      applyBtn.className =
        'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-amber-600 hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-xs transition';
    } else {
      applyBtn.textContent = `Appliquer la fusion (${totalSelected})`;
      applyBtn.className =
        'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-teal-600 hover:bg-teal-700 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-xs transition';
    }
  }
}

function renderMergeRowHtml({ type, key, title, meta, currentSummary, incomingSummary, diffs, isConflict, checked }) {
  const inputAttr =
    type === 'student'
      ? `data-merge-stu-check="${escapeHtml(key)}"`
      : `data-merge-sg-check="${escapeHtml(key)}"`;

  const rowBg = isConflict
    ? 'bg-white border-amber-200/90 hover:border-amber-300'
    : 'bg-white border-slate-200/90 hover:border-teal-300';

  const diffText = diffs.length ? diffs.join(' · ') : '';

  return `
    <label class="flex items-start gap-3 p-3 rounded-2xl border ${rowBg} cursor-pointer transition select-none">
      <input
        type="checkbox"
        ${inputAttr}
        ${checked ? 'checked' : ''}
        class="mt-0.5 w-4 h-4 rounded border-slate-300 ${
          isConflict ? 'accent-amber-600' : 'accent-teal-600'
        } cursor-pointer shrink-0"
      />
      <div class="min-w-0 flex-1 space-y-1.5">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <span class="font-bold text-xs sm:text-sm text-slate-900 truncate">${escapeHtml(title)}</span>
          ${meta ? `<span class="text-[11px] font-medium text-slate-500">${escapeHtml(meta)}</span>` : ''}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
          <div class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600">
            <span class="font-bold uppercase tracking-wider text-[10px] text-slate-400 block">Actuel</span>
            <span class="font-semibold text-slate-800">${escapeHtml(currentSummary)}</span>
          </div>
          <div class="px-2.5 py-1.5 rounded-xl ${
            isConflict
              ? 'bg-amber-50/70 border border-amber-200 text-amber-950'
              : 'bg-teal-50/70 border border-teal-200 text-teal-950'
          }">
            <span class="font-bold uppercase tracking-wider text-[10px] ${
              isConflict ? 'text-amber-700' : 'text-teal-700'
            } block">Après fusion</span>
            <span class="font-semibold">${escapeHtml(incomingSummary)}</span>
          </div>
        </div>
        ${
          diffText
            ? `<div class="text-[11px] ${isConflict ? 'text-amber-800' : 'text-slate-600'} font-medium leading-snug">${escapeHtml(
                diffText
              )}</div>`
            : ''
        }
      </div>
    </label>
  `;
}

function renderMergePreviewModal() {
  if (!pendingMergeState) return;
  const { submission, analysis, selectedStudentIds, selectedSubgroupKeys } = pendingMergeState;

  const subtitle = document.getElementById('mergePreviewSubtitle');
  const summaryEl = document.getElementById('mergePreviewSummary');
  const quickActions = document.getElementById('mergePreviewQuickActions');
  const contentEl = document.getElementById('mergePreviewContent');

  const colleagueName = submission.candidate_name || 'Collègue';
  const dateLabel = formatDateFr(submission.created || submission.answers?.submittedAt);
  if (subtitle) {
    subtitle.textContent = `Soumission de ${colleagueName}${dateLabel ? ` • ${dateLabel}` : ''}`;
  }

  const totalNew = analysis.newStudents.length + analysis.newSubgroups.length;
  const totalConflicts = analysis.conflictStudents.length + analysis.conflictSubgroups.length;
  const totalUnchanged = analysis.unchangedStudents.length + analysis.unchangedSubgroups.length;

  if (summaryEl) {
    const bits = [];
    bits.push(`<span class="text-teal-700 font-bold">${totalNew} nouvelle(s) saisie(s)</span>`);
    if (totalConflicts > 0) {
      bits.push(`<span class="text-amber-700 font-bold">${totalConflicts} conflit(s)</span>`);
    } else {
      bits.push(`<span class="text-slate-500">0 conflit</span>`);
    }
    if (totalUnchanged > 0) {
      bits.push(`<span class="text-slate-500">${totalUnchanged} déjà identique(s)</span>`);
    }
    summaryEl.innerHTML = bits.join(' &middot; ');
  }

  if (quickActions) {
    quickActions.classList.toggle('hidden', totalNew + totalConflicts === 0);
  }

  if (!contentEl) return;

  if (totalNew === 0 && totalConflicts === 0) {
    contentEl.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-1.5">
        <div class="text-sm font-extrabold text-slate-900">Aucune différence à appliquer</div>
        <p class="text-xs text-slate-600 leading-relaxed">
          Toutes les notes, absences et remarques transmises par <strong>${escapeHtml(colleagueName)}</strong> sont déjà présentes à l'identique dans votre évaluation.
        </p>
      </div>
    `;
    updateMergePreviewFooter();
    return;
  }

  const sections = [];

  if (totalConflicts > 0) {
    const conflictRows = [
      ...analysis.conflictStudents.map((item) =>
        renderMergeRowHtml({
          type: 'student',
          key: item.studentId,
          title: item.name,
          meta: [item.group, item.subgroup, item.studentNumber].filter(Boolean).join(' • '),
          currentSummary: item.currentSummary,
          incomingSummary: item.incomingSummary,
          diffs: item.diffs,
          isConflict: true,
          checked: selectedStudentIds.has(item.studentId),
        })
      ),
      ...analysis.conflictSubgroups.map((item) =>
        renderMergeRowHtml({
          type: 'subgroup',
          key: item.key,
          title: `Sous-groupe : ${item.label}`,
          meta: 'Notes / Bonus-Malus collectifs',
          currentSummary: item.currentSummary,
          incomingSummary: item.incomingSummary,
          diffs: item.diffs,
          isConflict: true,
          checked: selectedSubgroupKeys.has(item.key),
        })
      ),
    ].join('');

    sections.push(`
      <div class="rounded-2xl bg-amber-50/70 border border-amber-200 p-4 space-y-3">
        <div class="space-y-1">
          <h3 class="text-sm font-extrabold text-amber-950">
            Conflits détectés (${totalConflicts}) — décochés par défaut
          </h3>
          <p class="text-xs text-amber-900 leading-relaxed">
            Ces éléments possèdent déjà une évaluation différente dans votre grille. Cochez uniquement ceux que vous souhaitez volontairement remplacer.
          </p>
        </div>
        <div class="space-y-2">${conflictRows}</div>
      </div>
    `);
  }

  if (totalNew > 0) {
    const newRows = [
      ...analysis.newStudents.map((item) =>
        renderMergeRowHtml({
          type: 'student',
          key: item.studentId,
          title: item.name,
          meta: [item.group, item.subgroup, item.studentNumber].filter(Boolean).join(' • '),
          currentSummary: item.currentSummary,
          incomingSummary: item.incomingSummary,
          diffs: item.diffs,
          isConflict: false,
          checked: selectedStudentIds.has(item.studentId),
        })
      ),
      ...analysis.newSubgroups.map((item) =>
        renderMergeRowHtml({
          type: 'subgroup',
          key: item.key,
          title: `Sous-groupe : ${item.label}`,
          meta: 'Notes / Bonus-Malus collectifs',
          currentSummary: item.currentSummary,
          incomingSummary: item.incomingSummary,
          diffs: item.diffs,
          isConflict: false,
          checked: selectedSubgroupKeys.has(item.key),
        })
      ),
    ].join('');

    sections.push(`
      <div class="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        <div class="space-y-0.5">
          <h3 class="text-sm font-extrabold text-slate-900">
            Nouvelles saisies sans écrasement (${totalNew})
          </h3>
          <p class="text-xs text-slate-500">
            Ces éléments complètent uniquement des champs encore vides.
          </p>
        </div>
        <div class="space-y-2">${newRows}</div>
      </div>
    `);
  }

  contentEl.innerHTML = sections.join('');
  updateMergePreviewFooter();
}

function openMergePreviewForSubmission(ev, submission) {
  const analysis = analyzeSubmissionMerge(ev, submission);

  // Par défaut (mode sécurisé) : on coche uniquement les nouvelles saisies, JAMAIS les conflits
  const selectedStudentIds = new Set(analysis.newStudents.map((item) => item.studentId));
  const selectedSubgroupKeys = new Set(analysis.newSubgroups.map((item) => item.key));

  pendingMergeState = {
    evalId: ev.id,
    submission,
    analysis,
    selectedStudentIds,
    selectedSubgroupKeys,
  };

  renderMergePreviewModal();
  document.getElementById('mergePreviewModal')?.classList.remove('hidden');
}

function applyPendingMerge() {
  if (!pendingMergeState) return;
  const { evalId, submission, selectedStudentIds, selectedSubgroupKeys } = pendingMergeState;
  const ev = getEvaluationById(evalId);
  if (!ev) {
    closeMergePreviewModal();
    return;
  }

  if (selectedStudentIds.size === 0 && selectedSubgroupKeys.size === 0) {
    showToast('Sélectionnez au moins un élément à fusionner.', 'info');
    return;
  }

  // 1. Enregistrement automatique d'un instantané pré-fusion pour permettre l'annulation en 1 clic
  const preMergeSnapshot = {
    students: deepClone(ev.students),
    subgroupNotes: deepClone(ev.subgroupNotes || {}),
    subgroupMalus: deepClone(ev.subgroupMalus || {}),
  };

  // 2. Fusion sélective uniquement des éléments validés par l'enseignant
  const { updatedStudents, updatedSubgroups } = mergeSubmissionIntoEvaluation(ev, submission, {
    selectedStudentIds,
    selectedSubgroupKeys,
  });

  if (updatedStudents === 0 && updatedSubgroups === 0) {
    closeMergePreviewModal();
    showToast('Aucune modification appliquée.', 'info');
    return;
  }

  const nowIso = new Date().toISOString();
  saveMergeUndoEntry(ev.id, {
    savedAt: nowIso,
    submissionId: submission.id,
    colleagueName: submission.candidate_name || 'Collègue',
    updatedStudents,
    updatedSubgroups,
    snapshot: preMergeSnapshot,
  });

  markSubmissionAsMerged(ev.id, submission.id, {
    mergedAt: nowIso,
    updatedStudents,
    updatedSubgroups,
  });

  touchEvaluation(ev, true);
  closeMergePreviewModal();
  renderSubmissionsList(ev);
  if (typeof onMergedCallback === 'function') onMergedCallback();

  const summaryBits = [];
  if (updatedStudents > 0) summaryBits.push(`${updatedStudents} étudiant(s)`);
  if (updatedSubgroups > 0) summaryBits.push(`${updatedSubgroups} sous-groupe(s)`);
  showToast(
    `Fusion appliquée (${summaryBits.join(' et ')}) depuis ${submission.candidate_name || 'Collègue'}. Annulation disponible dans Partager.`,
    'success'
  );

  // Minimisation RGPD (Art. 5.1.e) : proposer la suppression de la soumission une fois fusionnée
  openConfirm(
    'Supprimer la soumission fusionnée ?',
    `Les notes de « ${submission.candidate_name || 'Collègue'} » ont été intégrées dans votre évaluation. Par minimisation RGPD, souhaitez-vous supprimer cette soumission désormais ? (Vous conserverez l'annulation de la fusion pendant cette session.)`,
    async () => {
      try {
        if (isPocketBaseMode()) {
          await deleteSubmissionInPb(submission.id);
        } else {
          deleteLocalSubmission(ev.id, submission.id);
        }
        loadedSubmissions = loadedSubmissions.filter((s) => s.id !== submission.id);
        renderSubmissionsList(ev);
        showToast('Soumission supprimée.', 'info');
      } catch (err) {
        showToast(err.message || 'Impossible de supprimer cette soumission.', 'error');
      }
    },
    'Supprimer la soumission'
  );
}

function handleUndoLastMerge() {
  const ev = getEvaluationById(shareEvalId);
  if (!ev) return;
  const undoEntry = getMergeUndoEntry(ev.id);
  if (!undoEntry) return;

  openConfirm(
    'Annuler la dernière fusion ?',
    `Les notes, absences, bonus/malus et remarques seront restaurés à leur état exact avant la fusion de « ${
      undoEntry.colleagueName || 'Collègue'
    } » (${formatDateFr(undoEntry.savedAt)}).`,
    () => {
      ev.students = deepClone(undoEntry.snapshot.students);
      ev.subgroupNotes = deepClone(undoEntry.snapshot.subgroupNotes || {});
      ev.subgroupMalus = deepClone(undoEntry.snapshot.subgroupMalus || {});
      clearMergeUndoEntry(ev.id);
      if (undoEntry.submissionId) {
        unmarkSubmissionAsMerged(ev.id, undoEntry.submissionId);
      }
      touchEvaluation(ev, true);
      renderSubmissionsList(ev);
      if (typeof onMergedCallback === 'function') onMergedCallback();
      showToast("Dernière fusion annulée : l'état précédent a été restauré.", 'info');
    },
    'Restaurer avant fusion'
  );
}

/* ==================== API PUBLIQUE ==================== */

export async function openShareModal(evalId) {
  const ev = getEvaluationById(evalId);
  if (!ev) return;

  shareEvalId = ev.id;
  loadedSubmissions = [];
  loadedCollaborators = [];
  renderShareLinkUI(ev);
  renderUndoBanner(ev);
  document.getElementById('shareModal')?.classList.remove('hidden');
  await Promise.all([loadCollaboratorsForCurrentEval(), loadSubmissionsForCurrentEval()]);
  renderShareLinkUI(ev);
}

export function closeShareModal() {
  closeMergePreviewModal();
  document.getElementById('shareModal')?.classList.add('hidden');
  shareEvalId = null;
  loadedSubmissions = [];
  loadedCollaborators = [];
}

export function initShareModal({ onMerged, onPreviewColleague }) {
  onMergedCallback = onMerged;
  onPreviewColleagueCallback = onPreviewColleague;

  document.getElementById('btnCloseShare')?.addEventListener('click', closeShareModal);
  document.getElementById('btnUndoLastMerge')?.addEventListener('click', handleUndoLastMerge);

  // Contrôles de la modale d'aperçu avant fusion
  document.getElementById('btnCloseMergePreview')?.addEventListener('click', closeMergePreviewModal);
  document.getElementById('btnCancelMergePreview')?.addEventListener('click', closeMergePreviewModal);
  document.getElementById('btnApplyMergePreview')?.addEventListener('click', applyPendingMerge);

  document.getElementById('btnMergeModeSafe')?.addEventListener('click', () => {
    if (!pendingMergeState) return;
    pendingMergeState.selectedStudentIds = new Set(
      pendingMergeState.analysis.newStudents.map((item) => item.studentId)
    );
    pendingMergeState.selectedSubgroupKeys = new Set(
      pendingMergeState.analysis.newSubgroups.map((item) => item.key)
    );
    renderMergePreviewModal();
  });

  document.getElementById('btnMergeModeAll')?.addEventListener('click', () => {
    if (!pendingMergeState) return;
    pendingMergeState.selectedStudentIds = new Set([
      ...pendingMergeState.analysis.newStudents.map((item) => item.studentId),
      ...pendingMergeState.analysis.conflictStudents.map((item) => item.studentId),
    ]);
    pendingMergeState.selectedSubgroupKeys = new Set([
      ...pendingMergeState.analysis.newSubgroups.map((item) => item.key),
      ...pendingMergeState.analysis.conflictSubgroups.map((item) => item.key),
    ]);
    renderMergePreviewModal();
  });

  document.getElementById('mergePreviewContent')?.addEventListener('change', (e) => {
    if (!pendingMergeState) return;
    const stuCb = e.target.closest('[data-merge-stu-check]');
    if (stuCb) {
      const id = stuCb.dataset.mergeStuCheck;
      if (stuCb.checked) pendingMergeState.selectedStudentIds.add(id);
      else pendingMergeState.selectedStudentIds.delete(id);
      updateMergePreviewFooter();
      return;
    }
    const sgCb = e.target.closest('[data-merge-sg-check]');
    if (sgCb) {
      const key = sgCb.dataset.mergeSgCheck;
      if (sgCb.checked) pendingMergeState.selectedSubgroupKeys.add(key);
      else pendingMergeState.selectedSubgroupKeys.delete(key);
      updateMergePreviewFooter();
    }
  });

  document.getElementById('shareActiveToggle')?.addEventListener('click', async () => {
    const toggleBtn = document.getElementById('shareActiveToggle');
    const ev = getEvaluationById(shareEvalId);
    if (!ev || !toggleBtn || toggleBtn.disabled) return;

    const nextActive = !Boolean(ev.isActive);
    if (nextActive && (!ev.shareExpiresAt || isEvaluationShareExpired(ev))) {
      // Par défaut RGPD : expiration automatique à 7 jours lors de l'activation du partage
      ev.shareExpiresAt = computeExpiryIsoFromPreset('7d');
    }

    toggleBtn.disabled = true;
    try {
      await setEvaluationShareActive(ev.id, nextActive);
      shareEvalId = ev.id;
      renderShareLinkUI(ev);
      if (typeof onMergedCallback === 'function') onMergedCallback();
      showToast(
        nextActive
          ? 'Partage activé (validité par défaut : 7 jours, réservé aux collègues invités).'
          : 'Partage désactivé.',
        nextActive ? 'success' : 'info'
      );
    } catch (err) {
      renderShareLinkUI(ev);
      showToast(err.message || 'Impossible de modifier le partage.', 'error');
    } finally {
      toggleBtn.disabled = false;
    }
  });

  document.getElementById('shareInviteForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ev = getEvaluationById(shareEvalId);
    const input = document.getElementById('shareInviteEmailInput');
    const btn = document.getElementById('btnInviteColleague');
    if (!ev || !input || !isPocketBaseMode()) return;

    const email = String(input.value || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      showToast('Veuillez saisir une adresse email valide.', 'error');
      return;
    }

    if (btn) btn.disabled = true;
    try {
      if (!ev.pbSynced) {
        await saveEvaluationInPb(ev);
        shareEvalId = ev.id;
      }
      const res = await addEvaluationCollaborator(ev.id, email);
      loadedCollaborators = Array.isArray(res?.items) ? res.items : [];
      ev.sharedWith = loadedCollaborators.map((c) => c.id);
      input.value = '';
      renderCollaboratorsList();
      renderShareLinkUI(ev);
      if (typeof onMergedCallback === 'function') onMergedCallback();
      showToast(`Accès accordé à ${res?.added?.name || email}.`, 'success');
    } catch (err) {
      showToast(err.message || "Impossible d'inviter ce collègue.", 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('shareCollaboratorsList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-collab]');
    if (!btn || !isPocketBaseMode()) return;
    const ev = getEvaluationById(shareEvalId);
    const userId = btn.dataset.removeCollab;
    const col = loadedCollaborators.find((c) => c.id === userId);
    if (!ev || !userId) return;

    openConfirm(
      "Révoquer l'accès de ce collègue ?",
      `« ${col?.name || col?.email || 'Ce collègue'} » ne pourra plus accéder à cette évaluation ni soumettre de notes.`,
      async () => {
        try {
          const res = await removeEvaluationCollaborator(ev.id, userId);
          loadedCollaborators = Array.isArray(res?.items) ? res.items : [];
          ev.sharedWith = loadedCollaborators.map((c) => c.id);
          renderCollaboratorsList();
          renderShareLinkUI(ev);
          if (typeof onMergedCallback === 'function') onMergedCallback();
          showToast('Accès révoqué.', 'info');
        } catch (err) {
          showToast(err.message || "Impossible de révoquer l'accès.", 'error');
        }
      },
      'Révoquer'
    );
  });

  document.getElementById('shareHideExistingCheck')?.addEventListener('change', async (e) => {
    const ev = getEvaluationById(shareEvalId);
    if (!ev) return;
    ev.shareHideExisting = Boolean(e.target.checked);
    try {
      await syncShareSettings(ev);
      showToast(
        ev.shareHideExisting
          ? 'Les notes et remarques existantes seront masquées aux collègues.'
          : 'Les notes existantes seront visibles par les collègues invités.',
        'info'
      );
    } catch (err) {
      ev.shareHideExisting = !ev.shareHideExisting;
      e.target.checked = ev.shareHideExisting;
      showToast(err.message || 'Impossible de mettre à jour cette option.', 'error');
    }
  });

  document.getElementById('shareGroupsList')?.addEventListener('change', async () => {
    const ev = getEvaluationById(shareEvalId);
    const container = document.getElementById('shareGroupsList');
    if (!ev || !container) return;
    const checked = Array.from(container.querySelectorAll('input[data-share-group]:checked')).map(
      (inp) => inp.dataset.shareGroup
    );
    const prev = [...(ev.sharedGroups || [])];
    ev.sharedGroups = checked;
    renderShareGroupsList(ev);
    try {
      await syncShareSettings(ev);
      showToast(
        checked.length > 0
          ? `Partage limité aux groupes : ${checked.join(', ')}.`
          : 'Tous les groupes sont accessibles aux collègues invités.',
        'info'
      );
    } catch (err) {
      ev.sharedGroups = prev;
      renderShareGroupsList(ev);
      showToast(err.message || 'Impossible de mettre à jour les groupes.', 'error');
    }
  });

  document.getElementById('btnApplyShareExpiry')?.addEventListener('click', async () => {
    const ev = getEvaluationById(shareEvalId);
    const select = document.getElementById('shareExpirySelect');
    if (!ev || !select) return;
    const preset = select.value;
    ev.shareExpiresAt = computeExpiryIsoFromPreset(preset);
    try {
      await syncShareSettings(ev);
      renderShareLinkUI(ev);
      if (typeof onMergedCallback === 'function') onMergedCallback();
      showToast(
        ev.shareExpiresAt
          ? `Expiration du partage fixée au ${formatDateFr(ev.shareExpiresAt)}.`
          : 'Date d’expiration retirée.',
        'success'
      );
    } catch (err) {
      showToast(err.message || "Impossible de mettre à jour l'expiration.", 'error');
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
      openMergePreviewForSubmission(ev, sub);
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
