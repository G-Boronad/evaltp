import { ALL_GROUPS_FILTER } from '../core/constants.js';
import { getActiveEvaluation, getEvaluationById, state } from '../core/state.js';
import {
  exportEvaluationToCsv,
  exportEvaluationToPdf,
  exportEvaluationToXlsx,
} from '../services/export.js';
import { computeEvaluationStats, getDistinctGroups } from '../services/statistics.js';
import { formatScoreFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';
import { showToast } from './ui-helpers.js';

let targetEvalId = null;

function getTargetEvaluation() {
  return (targetEvalId ? getEvaluationById(targetEvalId) : null) || getActiveEvaluation();
}

export function openExportModal(evalId) {
  targetEvalId = evalId || state.activeEvalId;
  const ev = getTargetEvaluation();
  if (!ev) return;

  const stats = computeEvaluationStats(ev);
  document.getElementById('exportSummaryBox').innerHTML = `
    <div class="font-extrabold text-slate-900">${escapeHtml(ev.title)}</div>
    <div>Étudiants évalués : <strong>${stats.completed} / ${stats.total}</strong> (${stats.pct}%)</div>
    ${stats.absentCount > 0 ? `<div>Étudiants absents : <strong class="text-rose-700">${stats.absentCount}</strong></div>` : ''}
    <div>Moyenne des évalués : <strong>${
      stats.avg !== null ? `${formatScoreFr(stats.avg)} / ${ev.settings.maxScore}` : '—'
    }</strong></div>
  `;

  const groups = getDistinctGroups(ev);
  document.getElementById('pdfGroupFilterSelect').innerHTML =
    `<option value="${ALL_GROUPS_FILTER}">Tous les groupes (${ev.students.length})</option>` +
    groups.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');

  document.getElementById('exportModal')?.classList.remove('hidden');
}

export function closeExportModal() {
  document.getElementById('exportModal')?.classList.add('hidden');
  targetEvalId = null;
}

export function initExportModal() {
  document.getElementById('btnCloseExport')?.addEventListener('click', closeExportModal);

  document.getElementById('btnExportXlsx')?.addEventListener('click', async () => {
    const ev = getTargetEvaluation();
    if (!ev) return;
    try {
      await exportEvaluationToXlsx(ev);
      showToast('Fichier Excel (.xlsx) téléchargé.', 'success');
    } catch (err) {
      showToast(err.message || "Erreur lors de l'export Excel.", 'error');
    }
  });

  document.getElementById('btnExportCsv')?.addEventListener('click', () => {
    const ev = getTargetEvaluation();
    if (!ev) return;
    exportEvaluationToCsv(ev);
    showToast('Fichier CSV (.csv) téléchargé.', 'success');
  });

  document.getElementById('btnExportPdf')?.addEventListener('click', async () => {
    const ev = getTargetEvaluation();
    if (!ev) return;
    const groupFilter =
      document.getElementById('pdfGroupFilterSelect')?.value || ALL_GROUPS_FILTER;
    const identityMode = document.getElementById('pdfIdentityModeSelect')?.value || 'name';

    try {
      const result = await exportEvaluationToPdf(ev, { groupFilter, identityMode });
      if (!result.ok) {
        showToast(result.error, 'error');
      } else {
        showToast('Fiches individuelles PDF générées !', 'success');
      }
    } catch (err) {
      showToast(err.message || 'Erreur lors de la génération des fiches PDF.', 'error');
    }
  });
}
