import { ALL_GROUPS_FILTER, GRADES } from '../core/constants.js';
import { getActiveEvaluation, getEvaluationById, state } from '../core/state.js';
import { computeCompetencyDistribution, getDistinctGroups } from '../services/statistics.js';
import { formatScoreFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';

let targetEvalId = null;

function getTargetEvaluation() {
  return (targetEvalId ? getEvaluationById(targetEvalId) : null) || getActiveEvaluation();
}

export function renderBilanContent() {
  const ev = getTargetEvaluation();
  if (!ev) return;

  const groupFilterEl = document.getElementById('bilanGroupFilter');
  const contentEl = document.getElementById('bilanContent');
  const groupVal = groupFilterEl?.value || ALL_GROUPS_FILTER;
  const dist = computeCompetencyDistribution(ev, groupVal);

  const barColors = {
    A: 'bg-emerald-600',
    B: 'bg-green-600',
    C: 'bg-amber-500',
    D: 'bg-orange-600',
    E: 'bg-rose-600',
  };

  contentEl.innerHTML = dist
    .map((item) => {
      const segments =
        item.evaluatedCount > 0
          ? GRADES.map((g) =>
              item.pcts[g] > 0
                ? `<div class="${barColors[g]} h-full transition-all" style="width: ${item.pcts[g]}%" title="${g}: ${item.pcts[g]}%"></div>`
                : ''
            ).join('')
          : '';

      const pills = GRADES.map(
        (g) => `
          <div class="flex flex-col items-center p-2 rounded-xl bg-slate-50 border border-slate-200/80">
            <span class="text-xs font-extrabold text-slate-700">${g}</span>
            <span class="text-sm font-extrabold text-slate-900 mt-0.5">${item.pcts[g]}%</span>
            <span class="text-[10px] text-slate-400">${item.counts[g]} él.</span>
          </div>
        `
      ).join('');

      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="font-extrabold text-sm text-slate-900">${escapeHtml(item.comp.name)}</h3>
              <p class="text-[11px] text-slate-500">
                ${item.evaluatedCount} / ${item.totalStudents} présents évalués${item.absentCount > 0 ? ` (${item.absentCount} abs.)` : ''} • Coeff ${formatScoreFr(item.comp.coef)}
              </p>
            </div>
          </div>

          <div class="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex">
            ${segments}
          </div>

          <div class="grid grid-cols-5 gap-1.5">
            ${pills}
          </div>
        </div>
      `;
    })
    .join('');
}

export function openBilanModal(evalId) {
  targetEvalId = evalId || state.activeEvalId;
  const ev = getTargetEvaluation();
  if (!ev) return;

  document.getElementById('bilanSubtitle').textContent = ev.title;
  const groups = getDistinctGroups(ev);
  document.getElementById('bilanGroupFilter').innerHTML =
    `<option value="${ALL_GROUPS_FILTER}">Tous les groupes (${ev.students.length} étudiants)</option>` +
    groups.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');

  renderBilanContent();
  document.getElementById('bilanModal')?.classList.remove('hidden');
}

export function closeBilanModal() {
  document.getElementById('bilanModal')?.classList.add('hidden');
  targetEvalId = null;
}

export function initBilanModal() {
  document.getElementById('btnCloseBilan')?.addEventListener('click', closeBilanModal);
  document.getElementById('bilanGroupFilter')?.addEventListener('change', renderBilanContent);
}
