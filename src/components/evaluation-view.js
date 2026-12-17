import {
  ALL_GROUPS_FILTER,
  DISPLAY_MODES,
  EVALUATION_MODES,
  GRADES,
} from '../core/constants.js';
import { getActiveEvaluation, isColleagueMode, state, touchEvaluation } from '../core/state.js';
import {
  computeStudentScore,
  countStudentEvaluated,
  getScopeSplit,
  isStudentComplete,
} from '../services/scoring.js';
import {
  buildSubgroupsList,
  computeEvaluationStats,
  filterStudents,
  getDistinctGroups,
} from '../services/statistics.js';
import { formatDateDayFr, formatScoreFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';
import { isValidGrade } from '../utils/validation.js';
import { openPrivacyModal } from './privacy-modal.js';
import { renderMalusPill } from './ui-helpers.js';

function renderIndividualStudentsList(container, ev, students) {
  if (students.length === 0) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Aucun étudiant ne correspond aux filtres sélectionnés.
      </div>
    `;
    return;
  }

  container.innerHTML = students
    .map((stu) => {
      const isAbsent = Boolean(stu.absent);
      const doneCount = countStudentEvaluated(ev, stu);
      const totalComps = ev.competencies.length;
      const score = computeStudentScore(ev, stu);
      const isDone = score !== null;

      if (isAbsent) {
        const absDateLabel = stu.absentDate ? ` le ${formatDateDayFr(stu.absentDate)}` : '';
        return `
          <button
            type="button"
            data-open-student="${escapeHtml(stu.id)}"
            class="w-full text-left bg-rose-50/40 hover:bg-rose-50/80 rounded-2xl border border-rose-200/90 shadow-2xs p-4 transition flex items-center justify-between gap-3"
          >
            <div class="min-w-0 space-y-1.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(stu.group)}</span>
                ${stu.studentNumber ? `<span class="text-[11px] font-medium text-slate-400">N° ${escapeHtml(stu.studentNumber)}</span>` : ''}
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200">Absent${escapeHtml(absDateLabel)}</span>
                ${stu.note ? `<span class="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md font-semibold">Remarque</span>` : ''}
              </div>
              <div class="font-extrabold text-rose-900/80 line-through text-base truncate">${escapeHtml(stu.name)}</div>
              <div class="text-xs font-semibold text-rose-700 pt-0.5">
                Évaluation annulée
              </div>
            </div>

            <div class="text-right shrink-0 flex items-center gap-2.5">
              <div>
                <div class="text-[10px] font-bold uppercase tracking-wider text-rose-400">Statut</div>
                <div class="text-base sm:text-lg font-extrabold text-rose-600">ABS</div>
              </div>
              <svg class="w-5 h-5 text-rose-300" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </div>
          </button>
        `;
      }

      const miniBadges = ev.competencies
        .map((c) => {
          const g = stu.grades[c.id];
          if (!isValidGrade(g)) {
            return `<span class="w-6 h-6 rounded-md bg-slate-100 text-slate-400 text-[11px] font-bold flex items-center justify-center">·</span>`;
          }
          return `<span class="w-6 h-6 rounded-md grade-${g} selected text-[11px] font-extrabold flex items-center justify-center">${g}</span>`;
        })
        .join('');

      return `
        <button
          type="button"
          data-open-student="${escapeHtml(stu.id)}"
          class="w-full text-left bg-white hover:bg-teal-50/30 rounded-2xl border ${
            isDone ? 'border-emerald-200/90' : 'border-slate-200/90'
          } shadow-2xs p-4 transition flex items-center justify-between gap-3"
        >
          <div class="min-w-0 space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(stu.group)}</span>
              ${stu.studentNumber ? `<span class="text-[11px] font-medium text-slate-400">N° ${escapeHtml(stu.studentNumber)}</span>` : ''}
              ${renderMalusPill(stu.malus)}
              ${stu.note ? `<span class="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md font-semibold">Remarque</span>` : ''}
            </div>
            <div class="font-extrabold text-slate-900 text-base truncate">${escapeHtml(stu.name)}</div>
            <div class="flex flex-wrap items-center gap-1 pt-0.5">
              ${miniBadges}
              <span class="text-[11px] font-semibold text-slate-400 ml-1">${doneCount}/${totalComps}</span>
            </div>
          </div>

          <div class="text-right shrink-0 flex items-center gap-2.5">
            <div>
              <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Note</div>
              <div class="text-base sm:text-lg font-extrabold ${isDone ? 'text-teal-700' : 'text-slate-300'}">
                ${isDone ? `${formatScoreFr(score)}/${ev.settings.maxScore}` : '—'}
              </div>
            </div>
            <svg class="w-5 h-5 text-slate-300" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
          </div>
        </button>
      `;
    })
    .join('');
}

function renderByCompetencyList(container, activeCompetencySelect, ev, students) {
  if (!ev.competencies.length) return;
  if (state.selectedCompetencyIdx >= ev.competencies.length) {
    state.selectedCompetencyIdx = 0;
  }

  const presentStudents = students.filter((s) => !s.absent);
  activeCompetencySelect.innerHTML = ev.competencies
    .map((comp, idx) => {
      const doneCount = presentStudents.filter((s) => isValidGrade(s.grades[comp.id])).length;
      const check = presentStudents.length > 0 && doneCount === presentStudents.length ? ' ✓' : '';
      return `<option value="${idx}" ${idx === state.selectedCompetencyIdx ? 'selected' : ''}>${idx + 1}. ${escapeHtml(comp.name)} (${doneCount}/${presentStudents.length})${check}</option>`;
    })
    .join('');

  const activeComp = ev.competencies[state.selectedCompetencyIdx];

  if (students.length === 0) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Aucun étudiant ne correspond aux filtres sélectionnés.
      </div>
    `;
    return;
  }

  container.innerHTML = students
    .map((stu) => {
      if (stu.absent) {
        const absDateLabel = stu.absentDate ? ` le ${formatDateDayFr(stu.absentDate)}` : '';
        return `
          <div class="bg-rose-50/40 rounded-2xl border border-rose-200/90 shadow-2xs p-3.5 sm:p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(stu.group)}</span>
                  ${stu.studentNumber ? `<span class="text-[11px] text-slate-400">N° ${escapeHtml(stu.studentNumber)}</span>` : ''}
                  <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200">Absent${escapeHtml(absDateLabel)}</span>
                </div>
                <div class="font-extrabold text-rose-900/80 line-through text-sm sm:text-base truncate mt-0.5">${escapeHtml(stu.name)}</div>
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <span class="text-xs font-extrabold text-rose-600">ABS</span>
                <button
                  type="button"
                  data-open-student="${escapeHtml(stu.id)}"
                  title="Ouvrir la fiche complète de l'étudiant"
                  class="p-2 rounded-xl bg-rose-100/70 hover:bg-rose-200/70 text-rose-700 transition"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              </div>
            </div>

            <div class="rounded-xl bg-rose-100/70 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800">
              Absent(e)${escapeHtml(absDateLabel)} — Évaluation annulée
            </div>
          </div>
        `;
      }

      const currentGrade = stu.grades[activeComp.id] || '';
      const score = computeStudentScore(ev, stu);

      const gradeButtons = GRADES.map(
        (g) => `
          <button
            type="button"
            data-quick-grade-stu="${escapeHtml(stu.id)}"
            data-quick-grade-comp="${escapeHtml(activeComp.id)}"
            data-quick-grade-val="${g}"
            class="grade-btn grade-${g} ${currentGrade === g ? 'selected' : ''} h-11 rounded-xl border font-extrabold text-sm flex items-center justify-center"
          >
            ${g}
          </button>
        `
      ).join('');

      return `
        <div class="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-3.5 sm:p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(stu.group)}</span>
                ${stu.studentNumber ? `<span class="text-[11px] text-slate-400">N° ${escapeHtml(stu.studentNumber)}</span>` : ''}
              </div>
              <div class="font-extrabold text-slate-900 text-sm sm:text-base truncate mt-0.5">${escapeHtml(stu.name)}</div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <span class="text-xs font-extrabold ${score !== null ? 'text-teal-700' : 'text-slate-300'}">
                ${score !== null ? `${formatScoreFr(score)}/${ev.settings.maxScore}` : '—'}
              </span>
              <button
                type="button"
                data-open-student="${escapeHtml(stu.id)}"
                title="Ouvrir la fiche complète de l'étudiant"
                class="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                  <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-5 gap-1.5">
            ${gradeButtons}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSubgroupsCards(container, ev, filteredStudents) {
  const subgroups = buildSubgroupsList(filteredStudents);
  if (subgroups.length === 0) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Aucun sous-groupe ne correspond aux filtres sélectionnés.
      </div>
    `;
    return;
  }

  container.innerHTML = subgroups
    .map((sg) => {
      const presentMembers = sg.members.filter((m) => !m.absent);
      const allDone =
        presentMembers.length > 0 && presentMembers.every((m) => isStudentComplete(ev, m));
      const colMalus = ev.subgroupMalus?.[sg.key]?.points || 0;

      const membersHtml = sg.members
        .map((m) => {
          if (m.absent) {
            const absDateLabel = m.absentDate ? ` le ${formatDateDayFr(m.absentDate)}` : '';
            return `
              <div class="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-rose-50/70 border border-rose-200/80">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="font-semibold text-rose-900/80 line-through truncate">${escapeHtml(m.name)}</span>
                  <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200 shrink-0">Absent${escapeHtml(absDateLabel)}</span>
                </div>
                <span class="font-extrabold shrink-0 ml-2 text-rose-600">ABS</span>
              </div>
            `;
          }
          const sc = computeStudentScore(ev, m);
          return `
            <div class="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="font-semibold text-slate-800 truncate">${escapeHtml(m.name)}</span>
                ${renderMalusPill(m.malus)}
              </div>
              <span class="font-extrabold shrink-0 ml-2 ${sc !== null ? 'text-teal-700' : 'text-slate-300'}">
                ${sc !== null ? `${formatScoreFr(sc)}/${ev.settings.maxScore}` : '—'}
              </span>
            </div>
          `;
        })
        .join('');

      return `
        <button
          type="button"
          data-open-subgroup="${escapeHtml(sg.key)}"
          class="w-full text-left bg-white hover:bg-indigo-50/20 rounded-2xl border ${
            allDone ? 'border-emerald-200/90' : 'border-slate-200/90'
          } shadow-2xs p-4 transition space-y-3"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(sg.group)}</span>
              <span class="font-extrabold text-base sm:text-lg text-slate-900">${escapeHtml(sg.label)}</span>
              <span class="text-xs font-medium text-slate-500">(${sg.members.length} étudiants)</span>
              ${renderMalusPill(colMalus)}
            </div>
            <svg class="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
          </div>

          <div class="space-y-1">
            ${membersHtml}
          </div>
        </button>
      `;
    })
    .join('');
}

export function renderEvaluationView(ev) {
  const isSg = ev.mode === EVALUATION_MODES.SUBGROUP;
  const colleague = isColleagueMode();
  const stats = computeEvaluationStats(ev);

  const evalModeBadge = document.getElementById('evalModeBadge');
  const evalScopeSplitBadge = document.getElementById('evalScopeSplitBadge');
  const evalSharedActiveBadge = document.getElementById('evalSharedActiveBadge');
  const evalTitleHeading = document.getElementById('evalTitleHeading');
  const evalStatsLine = document.getElementById('evalStatsLine');
  const evalProgressBar = document.getElementById('evalProgressBar');
  const groupFilterSelect = document.getElementById('groupFilterSelect');
  const indivViewToggleWrap = document.getElementById('indivViewToggleWrap');
  const btnModeByStudent = document.getElementById('btnModeByStudent');
  const btnModeByCompetency = document.getElementById('btnModeByCompetency');
  const competencySelectorBar = document.getElementById('competencySelectorBar');
  const activeCompetencySelect = document.getElementById('activeCompetencySelect');
  const evaluationItemsList = document.getElementById('evaluationItemsList');

  const colleagueBanner = document.getElementById('colleagueBanner');
  const colleagueConfirmCard = document.getElementById('colleagueConfirmCard');
  const colleagueNameInput = document.getElementById('colleagueNameInput');
  const colleagueOwnerMeta = document.getElementById('colleagueOwnerMeta');
  const btnOpenSettings = document.getElementById('btnOpenSettings');
  const btnOpenShare = document.getElementById('btnOpenShare');
  const btnOpenExport = document.getElementById('btnOpenExport');

  if (colleague) {
    colleagueBanner?.classList.remove('hidden');
    btnOpenSettings?.classList.remove('hidden');
    btnOpenShare?.classList.add('hidden');
    btnOpenExport?.classList.add('hidden');
    evalSharedActiveBadge?.classList.add('hidden');
    if (colleagueOwnerMeta) {
      const metaBits = [];
      if (ev.ownerName) metaBits.push(`Par ${ev.ownerName}`);
      if (Array.isArray(ev.sharedGroups) && ev.sharedGroups.length > 0) {
        metaBits.push(`Groupes : ${ev.sharedGroups.join(', ')}`);
      }
      if (ev.shareHideExisting) metaBits.push('Grille vierge (notes existantes masquées)');
      colleagueOwnerMeta.textContent = metaBits.join(' • ');
    }
    if (colleagueNameInput && colleagueNameInput.value !== state.colleagueName) {
      colleagueNameInput.value = state.colleagueName;
    }
    if (colleagueConfirmCard) {
      colleagueConfirmCard.classList.toggle('hidden', !state.colleagueSubmitted);
    }
  } else {
    colleagueBanner?.classList.add('hidden');
    btnOpenSettings?.classList.remove('hidden');
    btnOpenShare?.classList.remove('hidden');
    btnOpenExport?.classList.remove('hidden');
    if (evalSharedActiveBadge) {
      evalSharedActiveBadge.classList.toggle('hidden', !ev.isActive);
    }
  }

  evalTitleHeading.textContent = ev.title;
  const absentPart =
    stats.absentCount > 0
      ? ` • ${stats.absentCount} absent${stats.absentCount > 1 ? 's' : ''}`
      : '';
  evalStatsLine.textContent = `${stats.completed} / ${stats.total} évalués${absentPart} • Moyenne : ${
    stats.avg !== null ? `${formatScoreFr(stats.avg)}/${ev.settings.maxScore}` : '—'
  }`;
  evalProgressBar.style.width = `${stats.pct}%`;

  if (isSg) {
    evalModeBadge.textContent = 'Par sous-groupes';
    evalModeBadge.className =
      'text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200';
    const split = getScopeSplit(ev.competencies);
    evalScopeSplitBadge.textContent = `Collectif ${split.collectivePct}% • Individuel ${split.individualPct}%`;
    evalScopeSplitBadge.classList.remove('hidden');
    indivViewToggleWrap.classList.add('hidden');
    competencySelectorBar.classList.add('hidden');
  } else {
    evalModeBadge.textContent = 'Individuelle';
    evalModeBadge.className =
      'text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200';
    evalScopeSplitBadge.classList.add('hidden');
    indivViewToggleWrap.classList.remove('hidden');

    if (state.indivDisplayMode === DISPLAY_MODES.STUDENT) {
      btnModeByStudent.className =
        'px-3 py-1.5 rounded-lg text-xs font-bold transition bg-white text-teal-700 shadow-2xs';
      btnModeByCompetency.className =
        'px-3 py-1.5 rounded-lg text-xs font-bold transition text-slate-600 hover:text-slate-900';
      competencySelectorBar.classList.add('hidden');
    } else {
      btnModeByCompetency.className =
        'px-3 py-1.5 rounded-lg text-xs font-bold transition bg-white text-teal-700 shadow-2xs';
      btnModeByStudent.className =
        'px-3 py-1.5 rounded-lg text-xs font-bold transition text-slate-600 hover:text-slate-900';
      competencySelectorBar.classList.remove('hidden');
    }
  }

  const groups = getDistinctGroups(ev);
  if (state.selectedGroup !== ALL_GROUPS_FILTER && !groups.includes(state.selectedGroup)) {
    state.selectedGroup = ALL_GROUPS_FILTER;
  }

  let groupOptionsHtml = `<option value="${ALL_GROUPS_FILTER}" ${
    state.selectedGroup === ALL_GROUPS_FILTER ? 'selected' : ''
  }>Tous les groupes (${stats.completed}/${stats.total}${stats.absentCount > 0 ? ` • ${stats.absentCount} abs.` : ''})</option>`;

  for (const g of groups) {
    const gStudents = ev.students.filter((s) => s.group === g);
    const gPresent = gStudents.filter((s) => !s.absent);
    const gAbs = gStudents.length - gPresent.length;
    const gDone = gPresent.filter((s) => isStudentComplete(ev, s)).length;
    groupOptionsHtml += `<option value="${escapeHtml(g)}" ${
      state.selectedGroup === g ? 'selected' : ''
    }>${escapeHtml(g)} (${gDone}/${gPresent.length}${gAbs > 0 ? ` • ${gAbs} abs.` : ''})</option>`;
  }
  groupFilterSelect.innerHTML = groupOptionsHtml;

  const filteredStudents = filterStudents(ev, {
    selectedGroup: state.selectedGroup,
    searchQuery: state.searchQuery,
  });

  if (isSg) {
    renderSubgroupsCards(evaluationItemsList, ev, filteredStudents);
  } else if (state.indivDisplayMode === DISPLAY_MODES.COMPETENCY) {
    renderByCompetencyList(evaluationItemsList, activeCompetencySelect, ev, filteredStudents);
  } else {
    renderIndividualStudentsList(evaluationItemsList, ev, filteredStudents);
  }
}

export function initEvaluationView({
  onOpenStudent,
  onOpenSubgroup,
  onOpenShare,
  onOpenBilan,
  onOpenSettings,
  onOpenExport,
  onSubmitColleague,
}) {
  document.getElementById('btnOpenShare')?.addEventListener('click', () => {
    if (isColleagueMode()) return;
    onOpenShare(state.activeEvalId);
  });
  document.getElementById('btnOpenBilan')?.addEventListener('click', () => {
    onOpenBilan(state.activeEvalId);
  });
  document.getElementById('btnOpenSettings')?.addEventListener('click', () => {
    onOpenSettings();
  });
  document.getElementById('btnOpenExport')?.addEventListener('click', () => {
    if (isColleagueMode()) return;
    onOpenExport(state.activeEvalId);
  });
  document.getElementById('btnOpenPrivacyFromColleague')?.addEventListener('click', openPrivacyModal);
  document.getElementById('btnOpenPrivacyFromEval')?.addEventListener('click', openPrivacyModal);
  document.getElementById('colleagueNameInput')?.addEventListener('input', (e) => {
    state.colleagueName = e.target.value;
  });
  document.getElementById('btnSubmitColleague')?.addEventListener('click', () => {
    if (typeof onSubmitColleague === 'function') onSubmitColleague();
  });

  document.getElementById('groupFilterSelect')?.addEventListener('change', (e) => {
    state.selectedGroup = e.target.value;
    const ev = getActiveEvaluation();
    if (ev) renderEvaluationView(ev);
  });

  document.getElementById('searchStudentInput')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    const ev = getActiveEvaluation();
    if (ev) renderEvaluationView(ev);
  });

  document.getElementById('btnModeByStudent')?.addEventListener('click', () => {
    state.indivDisplayMode = DISPLAY_MODES.STUDENT;
    const ev = getActiveEvaluation();
    if (ev) renderEvaluationView(ev);
  });

  document.getElementById('btnModeByCompetency')?.addEventListener('click', () => {
    state.indivDisplayMode = DISPLAY_MODES.COMPETENCY;
    const ev = getActiveEvaluation();
    if (ev) renderEvaluationView(ev);
  });

  document.getElementById('activeCompetencySelect')?.addEventListener('change', (e) => {
    state.selectedCompetencyIdx = Number(e.target.value) || 0;
    const ev = getActiveEvaluation();
    if (ev) renderEvaluationView(ev);
  });

  document.getElementById('btnPrevCompetency')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev || !ev.competencies.length) return;
    state.selectedCompetencyIdx =
      (state.selectedCompetencyIdx - 1 + ev.competencies.length) % ev.competencies.length;
    renderEvaluationView(ev);
  });

  document.getElementById('btnNextCompetency')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev || !ev.competencies.length) return;
    state.selectedCompetencyIdx = (state.selectedCompetencyIdx + 1) % ev.competencies.length;
    renderEvaluationView(ev);
  });

  document.getElementById('evaluationItemsList')?.addEventListener('click', (e) => {
    const quickBtn = e.target.closest('[data-quick-grade-stu]');
    if (quickBtn) {
      const ev = getActiveEvaluation();
      if (!ev) return;
      const stu = ev.students.find((s) => s.id === quickBtn.dataset.quickGradeStu);
      const compId = quickBtn.dataset.quickGradeComp;
      const val = quickBtn.dataset.quickGradeVal;
      if (stu && !stu.absent && compId) {
        if (stu.grades[compId] === val) {
          delete stu.grades[compId];
        } else {
          stu.grades[compId] = val;
        }
        touchEvaluation(ev);
        renderEvaluationView(ev);
      }
      return;
    }

    const stuBtn = e.target.closest('[data-open-student]');
    if (stuBtn) {
      onOpenStudent(stuBtn.dataset.openStudent);
      return;
    }

    const sgBtn = e.target.closest('[data-open-subgroup]');
    if (sgBtn) {
      onOpenSubgroup(sgBtn.dataset.openSubgroup);
    }
  });
}
