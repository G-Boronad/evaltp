import { GRADES } from '../core/constants.js';
import { getActiveEvaluation, isColleagueMode, state, touchEvaluation } from '../core/state.js';
import {
  hasStudentEvaluationData,
  markStudentAbsent,
  markStudentPresent,
} from '../models/student.js';
import { computeStudentScore } from '../services/scoring.js';
import { filterStudents } from '../services/statistics.js';
import { formatDateDayFr, formatIsoDateDay, formatScoreFr } from '../utils/formatting.js';
import { escapeHtml, roundToHalf } from '../utils/helpers.js';
import { sanitizeIsoDate } from '../utils/validation.js';
import { openConfirm, renderMalusPill, showToast, updateSwitchVisual } from './ui-helpers.js';

let currentStudentId = null;
let onCloseCallback = null;
let stuMalusOpen = false;
let stuManageOpen = false;

function hasStudentMalusData(stu) {
  if (!stu || stu.absent) return false;
  return (Number(stu.malus) || 0) !== 0 || Boolean(String(stu.malusComment || '').trim());
}

function renderStuMalusToggleUI(stu) {
  const toggleEl = document.getElementById('stuMalusToggle');
  const knobEl = document.getElementById('stuMalusToggleKnob');
  const bodyEl = document.getElementById('stuMalusBody');
  const badgeEl = document.getElementById('stuMalusSummaryBadge');

  updateSwitchVisual(toggleEl, knobEl, stuMalusOpen, 'bg-teal-600');
  bodyEl?.classList.toggle('hidden', !stuMalusOpen);

  if (badgeEl) {
    const pts = Number(stu?.malus) || 0;
    if (pts !== 0) {
      badgeEl.innerHTML = renderMalusPill(pts);
    } else if (String(stu?.malusComment || '').trim()) {
      badgeEl.innerHTML = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">Motif saisi</span>`;
    } else {
      badgeEl.innerHTML = '';
    }
  }
}

function getFilteredList(ev) {
  return filterStudents(ev, {
    selectedGroup: state.selectedGroup,
    searchQuery: state.searchQuery,
  });
}

export function renderStudentModal() {
  const ev = getActiveEvaluation();
  if (!ev) return;

  const filtered = getFilteredList(ev);
  const idx = filtered.findIndex((s) => s.id === currentStudentId);
  const stu = idx !== -1 ? filtered[idx] : ev.students.find((s) => s.id === currentStudentId);
  if (!stu) return;

  document.getElementById('stuModalGroup').textContent = stu.group;
  document.getElementById('stuModalNumber').textContent = stu.studentNumber
    ? `N° ${stu.studentNumber}`
    : '';
  document.getElementById('stuModalName').textContent = stu.name;

  const scoreEl = document.getElementById('stuModalScore');
  const absenceBox = document.getElementById('stuModalAbsenceBox');
  const absentBadge = document.getElementById('stuModalAbsentBadge');
  const absenceHint = document.getElementById('stuModalAbsenceHint');
  const btnDeclareAbsent = document.getElementById('btnStuDeclareAbsent');
  const btnMarkPresent = document.getElementById('btnStuMarkPresent');
  const absentDateWrap = document.getElementById('stuModalAbsentDateWrap');
  const absentDateInput = document.getElementById('stuModalAbsentDate');
  const evalFields = document.getElementById('stuModalEvalFields');

  if (stu.absent) {
    const dateFr = formatDateDayFr(stu.absentDate);
    scoreEl.textContent = 'ABS';
    scoreEl.className = 'text-lg sm:text-xl font-extrabold text-rose-600';

    if (absenceBox) {
      absenceBox.className = 'bg-rose-50/80 rounded-2xl border border-rose-200 p-3.5 space-y-2.5';
    }
    absentBadge?.classList.remove('hidden');
    if (absenceHint) {
      absenceHint.textContent = dateFr
        ? `Absence enregistrée le ${dateFr} — évaluation annulée.`
        : 'Absence enregistrée — évaluation annulée.';
      absenceHint.className = 'text-[11px] font-semibold text-rose-700 mt-0.5';
    }
    btnDeclareAbsent?.classList.add('hidden');
    btnMarkPresent?.classList.remove('hidden');
    absentDateWrap?.classList.remove('hidden');
    if (absentDateInput) {
      absentDateInput.value = stu.absentDate || formatIsoDateDay();
    }
    evalFields?.classList.add('hidden');
  } else {
    const score = computeStudentScore(ev, stu);
    scoreEl.textContent =
      score !== null ? `${formatScoreFr(score)} / ${ev.settings.maxScore}` : '—';
    scoreEl.className = 'text-lg sm:text-xl font-extrabold text-teal-700';

    if (absenceBox) {
      absenceBox.className = 'bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5';
    }
    absentBadge?.classList.add('hidden');
    if (absenceHint) {
      absenceHint.textContent = "Déclarer l'étudiant absent annule son évaluation.";
      absenceHint.className = 'text-[11px] text-slate-500 mt-0.5';
    }
    btnDeclareAbsent?.classList.remove('hidden');
    btnMarkPresent?.classList.add('hidden');
    absentDateWrap?.classList.add('hidden');
    evalFields?.classList.remove('hidden');
  }

  document.getElementById('stuModalCompetencies').innerHTML = ev.competencies
    .map((comp) => {
      const current = stu.grades[comp.id] || '';
      const buttons = GRADES.map(
        (g) => `
          <button
            type="button"
            data-stu-grade-comp="${escapeHtml(comp.id)}"
            data-stu-grade-val="${g}"
            class="grade-btn grade-${g} ${current === g ? 'selected' : ''} h-12 rounded-xl border font-extrabold text-base flex items-center justify-center"
          >
            ${g}
          </button>
        `
      ).join('');

      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <span class="font-bold text-sm text-slate-900 leading-snug">${escapeHtml(comp.name)}</span>
            <span class="text-[11px] font-bold text-slate-400 shrink-0">Coeff ${formatScoreFr(comp.coef)}</span>
          </div>
          <div class="grid grid-cols-5 gap-2">
            ${buttons}
          </div>
        </div>
      `;
    })
    .join('');

  document.getElementById('stuModalMalusInput').value = Number(stu.malus) || 0;
  document.getElementById('stuModalMalusComment').value = stu.malusComment || '';
  document.getElementById('stuModalNote').value = stu.note || '';
  renderStuMalusToggleUI(stu);

  const manageWrap = document.getElementById('stuModalGdprManageWrap');
  const managePanel = document.getElementById('stuModalManagePanel');
  const canManage = !isColleagueMode();
  if (manageWrap) {
    manageWrap.classList.toggle('hidden', !canManage);
  }
  if (managePanel) {
    managePanel.classList.toggle('hidden', !canManage || !stuManageOpen);
  }
  if (canManage) {
    const nameInp = document.getElementById('stuEditName');
    const numInp = document.getElementById('stuEditNumber');
    const grpInp = document.getElementById('stuEditGroup');
    const sgInp = document.getElementById('stuEditSubgroup');
    if (nameInp) nameInp.value = stu.name || '';
    if (numInp) numInp.value = stu.studentNumber || '';
    if (grpInp) grpInp.value = stu.group || '';
    if (sgInp) sgInp.value = stu.subgroup || '';
  }

  const btnPrev = document.getElementById('btnPrevStudent');
  const btnNext = document.getElementById('btnNextStudent');
  const posEl = document.getElementById('stuModalPosition');

  if (idx !== -1) {
    posEl.textContent = `${idx + 1} / ${filtered.length}`;
    btnPrev.disabled = idx === 0;
    btnNext.disabled = idx === filtered.length - 1;
    btnPrev.classList.toggle('opacity-40', idx === 0);
    btnNext.classList.toggle('opacity-40', idx === filtered.length - 1);
  } else {
    posEl.textContent = '';
  }
}

export function openStudentModal(studentId) {
  const ev = getActiveEvaluation();
  if (!ev) return;
  currentStudentId = studentId;
  const stu = ev.students.find((s) => s.id === studentId);
  stuMalusOpen = hasStudentMalusData(stu);
  stuManageOpen = false;
  renderStudentModal();
  document.getElementById('studentModal')?.classList.remove('hidden');
}

export function closeStudentModal() {
  document.getElementById('studentModal')?.classList.add('hidden');
  currentStudentId = null;
  if (typeof onCloseCallback === 'function') onCloseCallback();
}

export function initStudentModal({ onClose }) {
  onCloseCallback = onClose;

  document.getElementById('btnCloseStudentModal')?.addEventListener('click', closeStudentModal);

  document.getElementById('btnStuDeclareAbsent')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu) return;

    const applyAbsent = () => {
      markStudentAbsent(stu, formatIsoDateDay());
      touchEvaluation(ev, true);
      renderStudentModal();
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
  });

  document.getElementById('btnStuMarkPresent')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu) return;
    markStudentPresent(stu);
    touchEvaluation(ev, true);
    renderStudentModal();
    showToast(`${stu.name} rétabli(e) présent(e).`, 'success');
  });

  document.getElementById('stuModalAbsentDate')?.addEventListener('change', (e) => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || !stu.absent) return;
    const valid = sanitizeIsoDate(e.target.value);
    stu.absentDate = valid || formatIsoDateDay();
    e.target.value = stu.absentDate;
    touchEvaluation(ev, true);
    renderStudentModal();
  });

  document.getElementById('stuModalCompetencies')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stu-grade-comp]');
    if (!btn) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;

    const compId = btn.dataset.stuGradeComp;
    const val = btn.dataset.stuGradeVal;
    if (stu.grades[compId] === val) {
      delete stu.grades[compId];
    } else {
      stu.grades[compId] = val;
    }
    touchEvaluation(ev);
    renderStudentModal();
  });

  document.getElementById('stuMalusToggle')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;
    stuMalusOpen = !stuMalusOpen;
    renderStuMalusToggleUI(stu);
  });

  document.getElementById('btnStuMalusMinus')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;
    stu.malus = roundToHalf((Number(stu.malus) || 0) - 0.5);
    touchEvaluation(ev);
    renderStudentModal();
  });

  document.getElementById('btnStuMalusPlus')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;
    stu.malus = roundToHalf((Number(stu.malus) || 0) + 0.5);
    touchEvaluation(ev);
    renderStudentModal();
  });

  document.getElementById('stuModalMalusInput')?.addEventListener('input', (e) => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;
    stu.malus = Number(e.target.value) || 0;
    touchEvaluation(ev);
    const score = computeStudentScore(ev, stu);
    document.getElementById('stuModalScore').textContent =
      score !== null ? `${formatScoreFr(score)} / ${ev.settings.maxScore}` : '—';
    renderStuMalusToggleUI(stu);
  });

  document.getElementById('stuModalMalusComment')?.addEventListener('input', (e) => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu || stu.absent) return;
    stu.malusComment = e.target.value;
    touchEvaluation(ev);
    renderStuMalusToggleUI(stu);
  });

  document.getElementById('stuModalNote')?.addEventListener('input', (e) => {
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!stu) return;
    stu.note = e.target.value;
    touchEvaluation(ev);
  });

  document.getElementById('btnToggleStuManage')?.addEventListener('click', () => {
    if (isColleagueMode()) return;
    stuManageOpen = !stuManageOpen;
    document.getElementById('stuModalManagePanel')?.classList.toggle('hidden', !stuManageOpen);
  });

  document.getElementById('btnSaveStuIdentity')?.addEventListener('click', () => {
    if (isColleagueMode()) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!ev || !stu) return;

    const nextName = String(document.getElementById('stuEditName')?.value || '').trim();
    const nextNumber = String(document.getElementById('stuEditNumber')?.value || '').trim();
    const nextGroup = String(document.getElementById('stuEditGroup')?.value || '').trim();
    const nextSubgroup = String(document.getElementById('stuEditSubgroup')?.value || '').trim();

    if (!nextName && !nextNumber) {
      showToast('Indiquez au moins un nom ou un numéro d’étudiant.', 'error');
      return;
    }

    stu.name = nextName || `Étudiant n° ${nextNumber}`;
    stu.studentNumber = nextNumber;
    stu.group = nextGroup || 'Groupe principal';
    stu.subgroup = nextSubgroup;
    touchEvaluation(ev, true);
    renderStudentModal();
    showToast("Fiche d'identité de l'étudiant rectifiée.", 'success');
  });

  document.getElementById('btnDeleteStu')?.addEventListener('click', () => {
    if (isColleagueMode()) return;
    const ev = getActiveEvaluation();
    const stu = ev?.students.find((s) => s.id === currentStudentId);
    if (!ev || !stu) return;

    openConfirm(
      'Supprimer définitivement cet étudiant ?',
      `L'étudiant « ${stu.name} » ainsi que ses notes, bonus/malus, remarques et absences seront retirés de cette évaluation. (Pensez aussi à supprimer d'éventuelles soumissions collègues non fusionnées le concernant.)`,
      () => {
        ev.students = ev.students.filter((s) => s.id !== stu.id);
        touchEvaluation(ev, true);
        stuManageOpen = false;
        closeStudentModal();
        showToast('Étudiant supprimé de cette évaluation.', 'info');
      },
      'Supprimer cet étudiant',
      {
        requireCheck: true,
        checkLabel: 'Je confirme la suppression définitive de cet étudiant (RGPD Art. 17).',
      }
    );
  });

  document.getElementById('btnPrevStudent')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev) return;
    const filtered = getFilteredList(ev);
    const idx = filtered.findIndex((s) => s.id === currentStudentId);
    if (idx > 0) {
      currentStudentId = filtered[idx - 1].id;
      stuMalusOpen = hasStudentMalusData(filtered[idx - 1]);
      stuManageOpen = false;
      renderStudentModal();
    }
  });

  document.getElementById('btnNextStudent')?.addEventListener('click', () => {
    const ev = getActiveEvaluation();
    if (!ev) return;
    const filtered = getFilteredList(ev);
    const idx = filtered.findIndex((s) => s.id === currentStudentId);
    if (idx !== -1 && idx < filtered.length - 1) {
      currentStudentId = filtered[idx + 1].id;
      stuMalusOpen = hasStudentMalusData(filtered[idx + 1]);
      stuManageOpen = false;
      renderStudentModal();
    }
  });
}
