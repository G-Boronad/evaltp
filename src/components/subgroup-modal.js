import { COMPETENCY_SCOPES, GRADES } from '../core/constants.js';
import { getActiveEvaluation, state, touchEvaluation } from '../core/state.js';
import {
  getSubgroupKey,
  hasStudentEvaluationData,
  markStudentAbsent,
  markStudentPresent,
} from '../models/student.js';
import { computeStudentScore } from '../services/scoring.js';
import { buildSubgroupsList, filterStudents } from '../services/statistics.js';
import { formatDateDayFr, formatIsoDateDay, formatScoreFr } from '../utils/formatting.js';
import { escapeHtml, roundToHalf } from '../utils/helpers.js';
import { sanitizeIsoDate } from '../utils/validation.js';
import { openConfirm, renderMalusPill, showToast, updateSwitchVisual } from './ui-helpers.js';

let currentSubgroupKey = null;
let onCloseCallback = null;
let sgColMalusOpen = false;
let sgIndivMalusOpen = false;

function hasSgColMalusData(ev, sgKey) {
  const entry = ev?.subgroupMalus?.[sgKey];
  if (!entry) return false;
  return (Number(entry.points) || 0) !== 0 || Boolean(String(entry.comment || '').trim());
}

function countSgIndivMalusActive(sg) {
  if (!sg) return 0;
  return sg.members.filter(
    (m) =>
      !m.absent &&
      ((Number(m.malus) || 0) !== 0 || Boolean(String(m.malusComment || '').trim()))
  ).length;
}

function syncSubgroupMalusDefaults(ev, sgKey) {
  const sg = buildSubgroupsList(ev?.students || []).find((g) => g.key === sgKey);
  sgColMalusOpen = hasSgColMalusData(ev, sgKey);
  sgIndivMalusOpen = countSgIndivMalusActive(sg) > 0;
}

function renderSgColMalusToggleUI(ev, sgKey) {
  const toggleEl = document.getElementById('sgColMalusToggle');
  const knobEl = document.getElementById('sgColMalusToggleKnob');
  const bodyEl = document.getElementById('sgColMalusBody');
  const badgeEl = document.getElementById('sgColMalusSummaryBadge');

  updateSwitchVisual(toggleEl, knobEl, sgColMalusOpen, 'bg-indigo-600');
  bodyEl?.classList.toggle('hidden', !sgColMalusOpen);

  if (badgeEl) {
    const entry = ev?.subgroupMalus?.[sgKey] || { points: 0, comment: '' };
    const pts = Number(entry.points) || 0;
    if (pts !== 0) {
      badgeEl.innerHTML = renderMalusPill(pts);
    } else if (String(entry.comment || '').trim()) {
      badgeEl.innerHTML = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">Motif saisi</span>`;
    } else {
      badgeEl.innerHTML = '';
    }
  }
}

function renderSgIndivMalusToggleUI(sg) {
  const toggleEl = document.getElementById('sgIndivMalusToggle');
  const knobEl = document.getElementById('sgIndivMalusToggleKnob');
  const listEl = document.getElementById('sgModalIndivMalusList');
  const badgeEl = document.getElementById('sgIndivMalusSummaryBadge');

  updateSwitchVisual(toggleEl, knobEl, sgIndivMalusOpen, 'bg-teal-600');
  listEl?.classList.toggle('hidden', !sgIndivMalusOpen);

  if (badgeEl) {
    const activeCount = countSgIndivMalusActive(sg);
    badgeEl.innerHTML =
      activeCount > 0
        ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">${activeCount} actif${activeCount > 1 ? 's' : ''}</span>`
        : '';
  }
}

function getSubgroupsContext(ev) {
  const filtered = filterStudents(ev, {
    selectedGroup: state.selectedGroup,
    searchQuery: state.searchQuery,
  });
  const allSubgroups = buildSubgroupsList(filtered.length ? filtered : ev.students);
  const sgIdx = allSubgroups.findIndex((g) => g.key === currentSubgroupKey);
  const sg =
    sgIdx !== -1
      ? allSubgroups[sgIdx]
      : buildSubgroupsList(ev.students).find((g) => g.key === currentSubgroupKey);
  return { allSubgroups, sgIdx, sg };
}

function renderMembersBar(ev, sg) {
  const membersBar = document.getElementById('sgModalMembersBar');
  if (!membersBar || !sg) return;

  membersBar.innerHTML = sg.members
    .map((m) => {
      if (m.absent) {
        return `
          <div class="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs">
            <span class="font-bold text-rose-900 line-through">${escapeHtml(m.name)}</span>
            <span class="font-extrabold text-rose-600">ABS</span>
          </div>
        `;
      }
      const sc = computeStudentScore(ev, m);
      return `
        <div class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-800">${escapeHtml(m.name)}</span>
          <span class="font-extrabold ${sc !== null ? 'text-teal-700' : 'text-slate-300'}">
            ${sc !== null ? `${formatScoreFr(sc)}/${ev.settings.maxScore}` : '—'}
          </span>
        </div>
      `;
    })
    .join('');
}

export function renderSubgroupModal() {
  const ev = getActiveEvaluation();
  if (!ev) return;

  const { allSubgroups, sgIdx, sg } = getSubgroupsContext(ev);
  if (!sg) return;

  const presentMembers = sg.members.filter((m) => !m.absent);

  document.getElementById('sgModalGroupBadge').textContent = sg.group;
  document.getElementById('sgModalCountBadge').textContent = `${sg.members.length} étudiant(s)`;
  document.getElementById('sgModalTitle').textContent = sg.label;

  renderMembersBar(ev, sg);

  // Présence / Absence des membres du sous-groupe
  const absenceListEl = document.getElementById('sgModalAbsenceList');
  if (absenceListEl) {
    absenceListEl.innerHTML = sg.members
      .map((m) => {
        if (m.absent) {
          return `
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50/80 border border-rose-200 text-xs">
              <div class="flex items-center gap-2 min-w-0">
                <span class="font-bold text-rose-900 truncate">${escapeHtml(m.name)}</span>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">Absent(e)</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <label class="text-[11px] font-semibold text-rose-700">Le</label>
                <input
                  type="date"
                  data-sg-absent-date="${escapeHtml(m.id)}"
                  value="${escapeHtml(m.absentDate || formatIsoDateDay())}"
                  class="px-2 py-1 rounded-lg bg-white border border-rose-200 text-xs font-bold text-slate-900"
                />
                <button
                  type="button"
                  data-sg-mark-present="${escapeHtml(m.id)}"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 transition"
                >
                  Rétablir
                </button>
              </div>
            </div>
          `;
        }
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
            <span class="font-bold text-slate-800 truncate">${escapeHtml(m.name)}</span>
            <button
              type="button"
              data-sg-declare-absent="${escapeHtml(m.id)}"
              class="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition shrink-0"
            >
              Déclarer absent(e)
            </button>
          </div>
        `;
      })
      .join('');
  }

  // Panneau réorganisation des étudiants
  document.getElementById('sgReorderList').innerHTML = sg.members
    .map(
      (m, i) => `
        <div class="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-amber-200/80 text-xs">
          <span class="font-bold text-slate-800">${i + 1}. ${escapeHtml(m.name)}</span>
          <div class="flex items-center gap-1">
            <button
              type="button"
              data-sg-move-stu="${escapeHtml(m.id)}"
              data-sg-move-dir="-1"
              ${i === 0 ? 'disabled' : ''}
              class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-30 font-bold"
            >
              &uarr;
            </button>
            <button
              type="button"
              data-sg-move-stu="${escapeHtml(m.id)}"
              data-sg-move-dir="1"
              ${i === sg.members.length - 1 ? 'disabled' : ''}
              class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-30 font-bold"
            >
              &darr;
            </button>
          </div>
        </div>
      `
    )
    .join('');

  // 1. Compétences collectives
  const colComps = ev.competencies.filter((c) => c.scope === COMPETENCY_SCOPES.COLLECTIVE);
  const colListEl = document.getElementById('sgModalCollectiveList');
  if (colComps.length === 0) {
    colListEl.innerHTML = `<p class="text-xs text-slate-400 italic">Aucune compétence collective paramétrée.</p>`;
  } else if (presentMembers.length === 0) {
    colListEl.innerHTML = `<p class="text-xs text-rose-600 font-semibold bg-rose-50 border border-rose-200 rounded-2xl p-3">Tous les membres du sous-groupe sont déclarés absents.</p>`;
  } else {
    colListEl.innerHTML = colComps
      .map((comp) => {
        const current = presentMembers[0]?.grades[comp.id] || '';
        const buttons = GRADES.map(
          (g) => `
            <button
              type="button"
              data-sg-col-comp="${escapeHtml(comp.id)}"
              data-sg-col-val="${g}"
              class="grade-btn grade-${g} ${current === g ? 'selected' : ''} h-11 rounded-xl border font-extrabold text-sm flex items-center justify-center"
            >
              ${g}
            </button>
          `
        ).join('');

        return `
          <div class="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <span class="font-bold text-sm text-slate-900">${escapeHtml(comp.name)}</span>
              <span class="text-[11px] font-bold text-indigo-600 shrink-0">Coeff ${formatScoreFr(comp.coef)}</span>
            </div>
            <div class="grid grid-cols-5 gap-1.5">
              ${buttons}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Bonus/malus collectif & remarque collective
  const colMalusObj = (ev.subgroupMalus && ev.subgroupMalus[sg.key]) || { points: 0, comment: '' };
  document.getElementById('sgColMalusInput').value = Number(colMalusObj.points) || 0;
  document.getElementById('sgColMalusComment').value = colMalusObj.comment || '';
  renderSgColMalusToggleUI(ev, sg.key);
  document.getElementById('sgModalNote').value = (ev.subgroupNotes && ev.subgroupNotes[sg.key]) || '';

  // 2. Compétences individuelles
  const indComps = ev.competencies.filter((c) => c.scope !== COMPETENCY_SCOPES.COLLECTIVE);
  const indListEl = document.getElementById('sgModalIndividualList');
  if (indComps.length === 0) {
    indListEl.innerHTML = `<p class="text-xs text-slate-400 italic">Aucune compétence individuelle paramétrée.</p>`;
  } else {
    indListEl.innerHTML = indComps
      .map((comp) => {
        const memberRows = sg.members
          .map((m) => {
            if (m.absent) {
              const dFr = formatDateDayFr(m.absentDate);
              return `
                <div class="pt-2 border-t border-slate-100 first:border-t-0 first:pt-0 space-y-1">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-bold text-rose-800 line-through">${escapeHtml(m.name)}</span>
                    <span class="text-[11px] font-bold text-rose-600">Absent(e)${dFr ? ` le ${escapeHtml(dFr)}` : ''} — annulé</span>
                  </div>
                </div>
              `;
            }

            const cur = m.grades[comp.id] || '';
            const btns = GRADES.map(
              (g) => `
                <button
                  type="button"
                  data-sg-ind-stu="${escapeHtml(m.id)}"
                  data-sg-ind-comp="${escapeHtml(comp.id)}"
                  data-sg-ind-val="${g}"
                  class="grade-btn grade-${g} ${cur === g ? 'selected' : ''} h-10 rounded-lg border font-extrabold text-xs sm:text-sm flex items-center justify-center"
                >
                  ${g}
                </button>
              `
            ).join('');

            return `
              <div class="pt-2 border-t border-slate-100 first:border-t-0 first:pt-0 space-y-1.5">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-bold text-slate-800">${escapeHtml(m.name)}</span>
                  ${m.studentNumber ? `<span class="text-slate-400">N° ${escapeHtml(m.studentNumber)}</span>` : ''}
                </div>
                <div class="grid grid-cols-5 gap-1.5">
                  ${btns}
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <span class="font-bold text-sm text-slate-900">${escapeHtml(comp.name)}</span>
              <span class="text-[11px] font-bold text-teal-600 shrink-0">Coeff ${formatScoreFr(comp.coef)}</span>
            </div>
            <div class="space-y-2.5">
              ${memberRows}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Remarques individuelles (placées avant les bonus/malus individuels)
  document.getElementById('sgModalIndivNotesList').innerHTML = sg.members
    .map(
      (m) => `
        <div class="space-y-1">
          <label class="block text-xs font-bold text-slate-700">
            ${escapeHtml(m.name)}
            ${m.absent ? `<span class="ml-1 text-[11px] font-bold text-rose-600">(Absent)</span>` : ''}
          </label>
          <input
            type="text"
            data-sg-ind-note-stu="${escapeHtml(m.id)}"
            value="${escapeHtml(m.note || '')}"
            placeholder="Remarque individuelle pour ${escapeHtml(m.name)}..."
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      `
    )
    .join('');

  // Bonus / Malus individuels
  document.getElementById('sgModalIndivMalusList').innerHTML = sg.members
    .map((m) => {
      if (m.absent) {
        const dFr = formatDateDayFr(m.absentDate);
        return `
          <div class="p-2.5 rounded-xl bg-rose-50/60 border border-rose-200/80 flex items-center justify-between text-xs">
            <span class="font-bold text-rose-900 line-through">${escapeHtml(m.name)}</span>
            <span class="font-semibold text-rose-600">Absent(e)${dFr ? ` le ${escapeHtml(dFr)}` : ''} — non évalué</span>
          </div>
        `;
      }
      return `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-slate-800">${escapeHtml(m.name)}</span>
            <div class="flex items-center gap-1.5">
              <button type="button" data-sg-ind-malus-btn="${escapeHtml(m.id)}" data-delta="-0.5" class="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold">−</button>
              <input
                type="number"
                step="0.5"
                data-sg-ind-malus-input="${escapeHtml(m.id)}"
                value="${Number(m.malus) || 0}"
                class="w-16 h-8 text-center rounded-lg bg-white border border-slate-200 font-extrabold text-xs sm:text-sm text-slate-900"
              />
              <button type="button" data-sg-ind-malus-btn="${escapeHtml(m.id)}" data-delta="0.5" class="w-8 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-extrabold">+</button>
            </div>
          </div>
          <input
            type="text"
            data-sg-ind-malus-comment="${escapeHtml(m.id)}"
            value="${escapeHtml(m.malusComment || '')}"
            placeholder="Motif bonus/malus individuel (optionnel)..."
            class="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      `;
    })
    .join('');
  renderSgIndivMalusToggleUI(sg);

  const btnPrev = document.getElementById('btnPrevSubgroup');
  const btnNext = document.getElementById('btnNextSubgroup');
  const posEl = document.getElementById('sgModalPosition');

  if (sgIdx !== -1) {
    posEl.textContent = `${sgIdx + 1} / ${allSubgroups.length}`;
    btnPrev.disabled = sgIdx === 0;
    btnNext.disabled = sgIdx === allSubgroups.length - 1;
    btnPrev.classList.toggle('opacity-40', sgIdx === 0);
    btnNext.classList.toggle('opacity-40', sgIdx === allSubgroups.length - 1);
  }
}

function moveSubgroupMember(studentId, delta) {
  const ev = getActiveEvaluation();
  if (!ev) return;

  const sgStudents = ev.students.filter((s) => getSubgroupKey(s) === currentSubgroupKey);
  const pos = sgStudents.findIndex((s) => s.id === studentId);
  const targetPos = pos + delta;
  if (pos === -1 || targetPos < 0 || targetPos >= sgStudents.length) return;

  const stuA = sgStudents[pos];
  const stuB = sgStudents[targetPos];
  const idxA = ev.students.findIndex((s) => s.id === stuA.id);
  const idxB = ev.students.findIndex((s) => s.id === stuB.id);
  if (idxA === -1 || idxB === -1) return;

  [ev.students[idxA], ev.students[idxB]] = [ev.students[idxB], ev.students[idxA]];
  touchEvaluation(ev);
  renderSubgroupModal();
}

export function openSubgroupModal(sgKey) {
  const ev = getActiveEvaluation();
  currentSubgroupKey = sgKey;
  syncSubgroupMalusDefaults(ev, sgKey);
  document.getElementById('sgReorderPanel')?.classList.add('hidden');
  renderSubgroupModal();
  document.getElementById('subgroupModal')?.classList.remove('hidden');
}

export function closeSubgroupModal() {
  document.getElementById('subgroupModal')?.classList.add('hidden');
  currentSubgroupKey = null;
  if (typeof onCloseCallback === 'function') onCloseCallback();
}

export function initSubgroupModal({ onClose }) {
  onCloseCallback = onClose;

  document.getElementById('btnCloseSubgroupModal')?.addEventListener('click', closeSubgroupModal);

  const absenceListEl = document.getElementById('sgModalAbsenceList');
  absenceListEl?.addEventListener('click', (e) => {
    const absBtn = e.target.closest('[data-sg-declare-absent]');
    if (absBtn) {
      const ev = getActiveEvaluation();
      const stu = ev?.students.find((s) => s.id === absBtn.dataset.sgDeclareAbsent);
      if (!stu) return;

      const applyAbsent = () => {
        markStudentAbsent(stu, formatIsoDateDay());
        touchEvaluation(ev, true);
        renderSubgroupModal();
        showToast(`${stu.name} déclaré(e) absent(e) — évaluation annulée.`, 'info');
      };

      if (hasStudentEvaluationData(stu)) {
        openConfirm(
          'Déclarer cet étudiant absent ?',
          `Les notes et bonus/malus déjà saisis pour ${stu.name} seront annulés.`,
          applyAbsent,
          'Déclarer absent'
        );
      } else {
        applyAbsent();
      }
      return;
    }

    const presBtn = e.target.closest('[data-sg-mark-present]');
    if (presBtn) {
      const ev = getActiveEvaluation();
      const stu = ev?.students.find((s) => s.id === presBtn.dataset.sgMarkPresent);
      if (!stu) return;
      markStudentPresent(stu);
      touchEvaluation(ev, true);
      renderSubgroupModal();
      showToast(`${stu.name} rétabli(e) présent(e).`, 'success');
    }
  });

  absenceListEl?.addEventListener('change', (e) => {
    const dateInp = e.target.closest('[data-sg-absent-date]');
    if (!dateInp) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === dateInp.dataset.sgAbsentDate);
    if (!stu || !stu.absent) return;
    stu.absentDate = sanitizeIsoDate(dateInp.value) || formatIsoDateDay();
    dateInp.value = stu.absentDate;
    touchEvaluation(ev, true);
    renderSubgroupModal();
  });

  document.getElementById('sgModalCollectiveList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sg-col-comp]');
    if (!btn) return;
    const ev = getActiveEvaluation();
    if (!ev) return;

    const compId = btn.dataset.sgColComp;
    const val = btn.dataset.sgColVal;
    const members = ev.students.filter(
      (s) => getSubgroupKey(s) === currentSubgroupKey && !s.absent
    );
    if (members.length === 0) return;

    const alreadySelected = members[0]?.grades[compId] === val;

    for (const m of members) {
      if (alreadySelected) {
        delete m.grades[compId];
      } else {
        m.grades[compId] = val;
      }
    }
    touchEvaluation(ev);
    renderSubgroupModal();
  });

  document.getElementById('sgModalIndividualList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sg-ind-stu]');
    if (!btn) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === btn.dataset.sgIndStu);
    if (!stu || stu.absent) return;

    const compId = btn.dataset.sgIndComp;
    const val = btn.dataset.sgIndVal;
    if (stu.grades[compId] === val) {
      delete stu.grades[compId];
    } else {
      stu.grades[compId] = val;
    }
    touchEvaluation(ev);
    renderSubgroupModal();
  });

  document.getElementById('sgColMalusToggle')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev || !currentSubgroupKey) return;
    sgColMalusOpen = !sgColMalusOpen;
    renderSgColMalusToggleUI(ev, currentSubgroupKey);
  });

  document.getElementById('sgIndivMalusToggle')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev || !currentSubgroupKey) return;
    sgIndivMalusOpen = !sgIndivMalusOpen;
    const { sg } = getSubgroupsContext(ev);
    renderSgIndivMalusToggleUI(sg);
  });

  const updateSgColMalus = (newPoints, rerender = true) => {
    const ev = getActiveEvaluation();
    if (!ev || !currentSubgroupKey) return;
    if (!ev.subgroupMalus) ev.subgroupMalus = {};
    if (!ev.subgroupMalus[currentSubgroupKey]) {
      ev.subgroupMalus[currentSubgroupKey] = { points: 0, comment: '' };
    }
    ev.subgroupMalus[currentSubgroupKey].points = newPoints;
    touchEvaluation(ev);
    if (rerender) {
      renderSubgroupModal();
    } else {
      const { sg } = getSubgroupsContext(ev);
      renderMembersBar(ev, sg);
      renderSgColMalusToggleUI(ev, currentSubgroupKey);
    }
  };

  document.getElementById('btnSgColMalusMinus')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const cur = Number(ev?.subgroupMalus?.[currentSubgroupKey]?.points) || 0;
    updateSgColMalus(roundToHalf(cur - 0.5), true);
  });

  document.getElementById('btnSgColMalusPlus')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const cur = Number(ev?.subgroupMalus?.[currentSubgroupKey]?.points) || 0;
    updateSgColMalus(roundToHalf(cur + 0.5), true);
  });

  document.getElementById('sgColMalusInput')?.addEventListener('input', (e) => {
    updateSgColMalus(Number(e.target.value) || 0, false);
  });

  document.getElementById('sgColMalusComment')?.addEventListener('input', (e) => {
    const ev = getActiveEvaluation();
    if (!ev || !currentSubgroupKey) return;
    if (!ev.subgroupMalus) ev.subgroupMalus = {};
    if (!ev.subgroupMalus[currentSubgroupKey]) {
      ev.subgroupMalus[currentSubgroupKey] = { points: 0, comment: '' };
    }
    ev.subgroupMalus[currentSubgroupKey].comment = e.target.value;
    touchEvaluation(ev);
    renderSgColMalusToggleUI(ev, currentSubgroupKey);
  });

  document.getElementById('sgModalNote')?.addEventListener('input', (e) => {
    const ev = getActiveEvaluation();
    if (!ev || !currentSubgroupKey) return;
    if (!ev.subgroupNotes) ev.subgroupNotes = {};
    ev.subgroupNotes[currentSubgroupKey] = e.target.value;
    touchEvaluation(ev);
  });

  document.getElementById('btnToggleSgReorder')?.addEventListener('click', () => {
    document.getElementById('sgReorderPanel')?.classList.toggle('hidden');
  });

  document.getElementById('btnCloseSgReorder')?.addEventListener('click', () => {
    document.getElementById('sgReorderPanel')?.classList.add('hidden');
  });

  document.getElementById('sgReorderList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sg-move-stu]');
    if (!btn) return;
    moveSubgroupMember(btn.dataset.sgMoveStu, Number(btn.dataset.sgMoveDir));
  });

  document.getElementById('sgModalIndivNotesList')?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-sg-ind-note-stu]');
    if (!inp) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === inp.dataset.sgIndNoteStu);
    if (!stu) return;
    stu.note = inp.value;
    touchEvaluation(ev);
  });

  document.getElementById('sgModalIndivMalusList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sg-ind-malus-btn]');
    if (!btn) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === btn.dataset.sgIndMalusBtn);
    if (!stu || stu.absent) return;
    stu.malus = roundToHalf((Number(stu.malus) || 0) + Number(btn.dataset.delta));
    touchEvaluation(ev);
    renderSubgroupModal();
  });

  document.getElementById('sgModalIndivMalusList')?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-sg-ind-malus-input]');
    if (inp) {
      const ev = getActiveEvaluation();
      const stu = ev?.students.find((s) => s.id === inp.dataset.sgIndMalusInput);
      if (!stu || stu.absent) return;
      stu.malus = Number(inp.value) || 0;
      touchEvaluation(ev);
      const { sg } = getSubgroupsContext(ev);
      renderMembersBar(ev, sg);
      renderSgIndivMalusToggleUI(sg);
      return;
    }

    const comInp = e.target.closest('[data-sg-ind-malus-comment]');
    if (comInp) {
      const ev = getActiveEvaluation();
      const stu = ev?.students.find((s) => s.id === comInp.dataset.sgIndMalusComment);
      if (!stu || stu.absent) return;
      stu.malusComment = comInp.value;
      touchEvaluation(ev);
      const { sg } = getSubgroupsContext(ev);
      renderSgIndivMalusToggleUI(sg);
    }
  });

  document.getElementById('btnPrevSubgroup')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev) return;
    const { allSubgroups, sgIdx } = getSubgroupsContext(ev);
    if (sgIdx > 0) {
      currentSubgroupKey = allSubgroups[sgIdx - 1].key;
      syncSubgroupMalusDefaults(ev, currentSubgroupKey);
      renderSubgroupModal();
    }
  });

  document.getElementById('btnNextSubgroup')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev) return;
    const { allSubgroups, sgIdx } = getSubgroupsContext(ev);
    if (sgIdx !== -1 && sgIdx < allSubgroups.length - 1) {
      currentSubgroupKey = allSubgroups[sgIdx + 1].key;
      syncSubgroupMalusDefaults(ev, currentSubgroupKey);
      renderSubgroupModal();
    }
  });
}
