import {
  COMPETENCY_SCOPES,
  DEFAULT_MAX_SCORE,
  EVALUATION_MODES,
  FIXED_SCALE,
  MIN_COMPETENCY_COEF,
} from '../core/constants.js';
import { getActiveEvaluation, isColleagueMode, touchEvaluation } from '../core/state.js';
import { cloneCompetency, createCompetency } from '../models/competency.js';
import { cleanupRemovedCompetencyGrades } from '../models/evaluation.js';
import { sanitizePositiveNumber } from '../utils/validation.js';
import { renderCompetenciesConfigList, showToast } from './ui-helpers.js';

let settingsDraft = null;
let onSavedCallback = null;

function renderDraftCompetencies(readOnly = isColleagueMode()) {
  if (!settingsDraft) return;
  renderCompetenciesConfigList(
    document.getElementById('setCompetenciesList'),
    settingsDraft.competencies,
    settingsDraft.mode === EVALUATION_MODES.SUBGROUP,
    document.getElementById('setSplitSummary'),
    { editable: !readOnly, readOnly }
  );
}

export function openSettingsModal() {
  const ev = getActiveEvaluation();
  if (!ev) return;

  const readOnly = isColleagueMode();

  settingsDraft = {
    title: ev.title,
    mode: ev.mode,
    maxScore: ev.settings.maxScore,
    competencies: ev.competencies.map(cloneCompetency),
  };

  const titleInput = document.getElementById('setTitleInput');
  const maxScoreInput = document.getElementById('setMaxScore');
  const readOnlyBanner = document.getElementById('settingsReadOnlyBanner');
  const compSubtitle = document.getElementById('setCompetenciesSubtitle');
  const addCompBtn = document.getElementById('btnAddSettingCompetency');
  const saveBtn = document.getElementById('btnSaveSettings');
  const cancelBtn = document.getElementById('btnCancelSettings');

  if (titleInput) {
    titleInput.value = settingsDraft.title;
    titleInput.disabled = readOnly;
    titleInput.readOnly = readOnly;
  }

  if (maxScoreInput) {
    maxScoreInput.value = settingsDraft.maxScore;
    maxScoreInput.disabled = readOnly;
    maxScoreInput.readOnly = readOnly;
  }

  readOnlyBanner?.classList.toggle('hidden', !readOnly);
  addCompBtn?.classList.toggle('hidden', readOnly);
  saveBtn?.classList.toggle('hidden', readOnly);

  if (cancelBtn) {
    cancelBtn.textContent = readOnly ? 'Fermer' : 'Annuler';
  }

  if (compSubtitle) {
    compSubtitle.textContent = readOnly
      ? 'Consultation des compétences, coefficients et pondérations de la grille.'
      : "Modifiez l'intitulé, le coefficient ou ajoutez de nouvelles compétences.";
  }

  renderDraftCompetencies(readOnly);

  document.getElementById('settingsModal')?.classList.remove('hidden');
}

export function closeSettingsModal() {
  document.getElementById('settingsModal')?.classList.add('hidden');
  settingsDraft = null;
}

function saveSettingsFromModal() {
  if (isColleagueMode()) return;
  const ev = getActiveEvaluation();
  if (!ev || !settingsDraft) return;

  const titleInput = document.getElementById('setTitleInput');
  const maxScoreInput = document.getElementById('setMaxScore');

  ev.title = titleInput.value.trim() || ev.title;
  ev.competencies = settingsDraft.competencies.map((c, idx) => ({
    ...c,
    name: String(c.name || '').trim() || `Compétence ${idx + 1}`,
  }));

  cleanupRemovedCompetencyGrades(ev);

  ev.settings.maxScore = sanitizePositiveNumber(maxScoreInput.value, DEFAULT_MAX_SCORE);
  ev.settings.scale = { ...FIXED_SCALE };

  touchEvaluation(ev, true);
  closeSettingsModal();
  if (typeof onSavedCallback === 'function') onSavedCallback();
  showToast('Paramètres enregistrés.', 'success');
}

export function initSettingsModal({ onSaved }) {
  onSavedCallback = onSaved;

  document.getElementById('btnCloseSettings')?.addEventListener('click', closeSettingsModal);
  document.getElementById('btnCancelSettings')?.addEventListener('click', closeSettingsModal);
  document.getElementById('btnSaveSettings')?.addEventListener('click', saveSettingsFromModal);

  document.getElementById('btnAddSettingCompetency')?.addEventListener('click', () => {
    if (isColleagueMode() || !settingsDraft) return;
    const nextNum = settingsDraft.competencies.length + 1;
    settingsDraft.competencies.push(
      createCompetency(
        {
          name: `Nouvelle compétence ${nextNum}`,
          coef: 1,
          scope: COMPETENCY_SCOPES.INDIVIDUAL,
        },
        settingsDraft.mode
      )
    );
    renderDraftCompetencies(false);

    const inputs = document
      .getElementById('setCompetenciesList')
      ?.querySelectorAll('[data-comp-name-idx]');
    const lastInput = inputs?.[inputs.length - 1];
    if (lastInput) {
      lastInput.focus();
      lastInput.select();
    }
  });

  const listEl = document.getElementById('setCompetenciesList');
  listEl?.addEventListener('input', (e) => {
    if (isColleagueMode() || !settingsDraft) return;
    const nameInp = e.target.closest('[data-comp-name-idx]');
    if (nameInp) {
      const idx = Number(nameInp.dataset.compNameIdx);
      if (settingsDraft.competencies[idx]) {
        settingsDraft.competencies[idx].name = nameInp.value;
      }
    }
  });

  listEl?.addEventListener('click', (e) => {
    if (isColleagueMode() || !settingsDraft) return;

    const delBtn = e.target.closest('[data-comp-del-idx]');
    if (delBtn) {
      if (settingsDraft.competencies.length <= 1) return;
      const idx = Number(delBtn.dataset.compDelIdx);
      settingsDraft.competencies.splice(idx, 1);
      renderDraftCompetencies();
      return;
    }

    const coefBtn = e.target.closest('[data-comp-coef-idx]');
    if (coefBtn) {
      const idx = Number(coefBtn.dataset.compCoefIdx);
      const delta = Number(coefBtn.dataset.compCoefDelta);
      const comp = settingsDraft.competencies[idx];
      if (comp) {
        comp.coef = Math.max(MIN_COMPETENCY_COEF, (Number(comp.coef) || 1) + delta);
        renderDraftCompetencies();
      }
      return;
    }

    const scopeBtn = e.target.closest('[data-comp-scope-idx]');
    if (scopeBtn) {
      const idx = Number(scopeBtn.dataset.compScopeIdx);
      const val = scopeBtn.dataset.compScopeVal;
      const comp = settingsDraft.competencies[idx];
      if (comp) {
        comp.scope = val;
        renderDraftCompetencies();
      }
    }
  });
}
