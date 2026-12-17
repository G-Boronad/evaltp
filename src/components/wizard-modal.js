import {
  DEFAULT_MAX_SCORE,
  EVALUATION_MODES,
  FIXED_SCALE,
  MIN_COMPETENCY_COEF,
} from '../core/constants.js';
import { prependEvaluations } from '../core/state.js';
import { createEvaluation } from '../models/evaluation.js';
import { downloadTemplateWorkbook, readSpreadsheetFile } from '../services/import.js';
import { sanitizePositiveNumber } from '../utils/validation.js';
import { renderCompetenciesConfigList, showToast } from './ui-helpers.js';

let wizardDraft = {
  mode: EVALUATION_MODES.INDIVIDUAL,
  competencies: [],
  students: [],
  rawFileName: '',
};

let onCreatedCallback = null;

function updateWizardModeButtons() {
  const isSg = wizardDraft.mode === EVALUATION_MODES.SUBGROUP;
  const btnIndiv = document.getElementById('btnWizModeIndiv');
  const btnSubgroup = document.getElementById('btnWizModeSubgroup');
  const hint = document.getElementById('wizTemplateHint');

  if (!isSg) {
    btnIndiv.className = 'p-3.5 rounded-2xl border-2 border-teal-600 bg-teal-50/60 text-left transition';
    btnIndiv.querySelector('span.rounded-full').className = 'w-2.5 h-2.5 rounded-full bg-teal-600';
    btnSubgroup.className =
      'p-3.5 rounded-2xl border-2 border-slate-200 bg-white hover:border-slate-300 text-left transition';
    btnSubgroup.querySelector('span.rounded-full').className = 'w-2.5 h-2.5 rounded-full bg-slate-300';
    hint.textContent =
      "Colonnes attendues : Groupe | Numéro d'étudiant et/ou Nom | Compétence 1 | Compétence 2...";
  } else {
    btnSubgroup.className =
      'p-3.5 rounded-2xl border-2 border-indigo-600 bg-indigo-50/60 text-left transition';
    btnSubgroup.querySelector('span.rounded-full').className = 'w-2.5 h-2.5 rounded-full bg-indigo-600';
    btnIndiv.className =
      'p-3.5 rounded-2xl border-2 border-slate-200 bg-white hover:border-slate-300 text-left transition';
    btnIndiv.querySelector('span.rounded-full').className = 'w-2.5 h-2.5 rounded-full bg-slate-300';
    hint.textContent =
      "Colonnes attendues : Groupe | Sous-groupe | Numéro d'étudiant et/ou Nom | Compétence 1...";
  }
}

function goToWizardStep1() {
  document.getElementById('wizardStep2')?.classList.add('hidden');
  document.getElementById('wizardStep1')?.classList.remove('hidden');
  document.getElementById('btnWizBack')?.classList.add('hidden');
  document.getElementById('btnWizCreate')?.classList.add('hidden');
  document.getElementById('wizardStepBadge').textContent = 'Étape 1 / 2';
  document.getElementById('wizardTitle').textContent = 'Nouvelle évaluation de TP';
}

function goToWizardStep2() {
  document.getElementById('wizardStep1')?.classList.add('hidden');
  document.getElementById('wizardStep2')?.classList.remove('hidden');
  document.getElementById('btnWizBack')?.classList.remove('hidden');
  document.getElementById('btnWizCreate')?.classList.remove('hidden');
  document.getElementById('wizardStepBadge').textContent = 'Étape 2 / 2';
  document.getElementById('wizardTitle').textContent = 'Paramétrage des coefficients';

  renderCompetenciesConfigList(
    document.getElementById('wizCompetenciesList'),
    wizardDraft.competencies,
    wizardDraft.mode === EVALUATION_MODES.SUBGROUP,
    document.getElementById('wizSplitSummary')
  );
}

export function openWizardModal() {
  wizardDraft = {
    mode: EVALUATION_MODES.INDIVIDUAL,
    competencies: [],
    students: [],
    rawFileName: '',
  };

  document.getElementById('wizTitleInput').value = '';
  document.getElementById('wizFileInput').value = '';
  document.getElementById('wizParseFeedback').classList.add('hidden');
  document.getElementById('wizMaxScore').value = String(DEFAULT_MAX_SCORE);

  updateWizardModeButtons();
  goToWizardStep1();

  document.getElementById('wizardModal')?.classList.remove('hidden');
}

export function closeWizardModal() {
  document.getElementById('wizardModal')?.classList.add('hidden');
}

async function createEvaluationFromWizard() {
  const btnCreate = document.getElementById('btnWizCreate');
  const title = document.getElementById('wizTitleInput').value.trim() || 'Évaluation TP';
  const maxScore = sanitizePositiveNumber(
    document.getElementById('wizMaxScore').value,
    DEFAULT_MAX_SCORE
  );

  const newEval = createEvaluation({
    title,
    mode: wizardDraft.mode,
    competencies: wizardDraft.competencies,
    students: wizardDraft.students,
    subgroupNotes: {},
    subgroupMalus: {},
    settings: {
      maxScore,
      scale: { ...FIXED_SCALE },
    },
  });

  if (btnCreate) {
    btnCreate.disabled = true;
    btnCreate.textContent = 'Création...';
  }
  try {
    await prependEvaluations([newEval]);
    closeWizardModal();
    if (typeof onCreatedCallback === 'function') onCreatedCallback(newEval.id);
    showToast('Évaluation créée et prête !', 'success');
  } catch (err) {
    showToast(err.message || "Impossible d'enregistrer l'évaluation.", 'error');
  } finally {
    if (btnCreate) {
      btnCreate.disabled = false;
      btnCreate.textContent = "Démarrer l'évaluation";
    }
  }
}

export function initWizardModal({ onCreated }) {
  onCreatedCallback = onCreated;

  document.getElementById('btnCloseWizard')?.addEventListener('click', closeWizardModal);

  document.getElementById('btnWizModeIndiv')?.addEventListener('click', () => {
    wizardDraft.mode = EVALUATION_MODES.INDIVIDUAL;
    updateWizardModeButtons();
  });

  document.getElementById('btnWizModeSubgroup')?.addEventListener('click', () => {
    wizardDraft.mode = EVALUATION_MODES.SUBGROUP;
    updateWizardModeButtons();
  });

  document.getElementById('btnDownloadTemplate')?.addEventListener('click', async () => {
    try {
      await downloadTemplateWorkbook(wizardDraft.mode);
    } catch (err) {
      showToast(err.message || 'Impossible de générer le modèle Excel.', 'error');
    }
  });

  document.getElementById('wizFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const feedbackEl = document.getElementById('wizParseFeedback');
    const titleInput = document.getElementById('wizTitleInput');

    try {
      const parsed = await readSpreadsheetFile(file, wizardDraft.mode);
      wizardDraft.mode = parsed.mode;
      wizardDraft.competencies = parsed.competencies;
      wizardDraft.students = parsed.students;
      wizardDraft.rawFileName = parsed.rawFileName;

      if (!titleInput.value.trim()) {
        titleInput.value = parsed.suggestedTitle;
      }

      updateWizardModeButtons();
      const ignored = Array.isArray(parsed.ignoredPersonalCols) ? parsed.ignoredPersonalCols : [];
      feedbackEl.className =
        'rounded-2xl p-3.5 text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200';
      feedbackEl.textContent =
        `Fichier analysé : ${parsed.students.length} étudiant(s) et ${parsed.competencies.length} compétence(s) détecté(s).` +
        (ignored.length > 0
          ? ` Colonnes personnelles ignorées (RGPD) : ${ignored.join(', ')}.`
          : '');
      feedbackEl.classList.remove('hidden');
      if (ignored.length > 0) {
        showToast(
          `${ignored.length} colonne(s) personnelle(s) ignorée(s) (RGPD) : ${ignored.join(', ')}.`,
          'info'
        );
      }

      goToWizardStep2();
    } catch (err) {
      feedbackEl.className =
        'rounded-2xl p-3.5 text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200';
      feedbackEl.textContent = err.message || 'Erreur lors de la lecture du fichier.';
      feedbackEl.classList.remove('hidden');
    }
  });

  document.getElementById('btnWizBack')?.addEventListener('click', goToWizardStep1);
  document.getElementById('btnWizCreate')?.addEventListener('click', createEvaluationFromWizard);

  document.getElementById('wizCompetenciesList')?.addEventListener('click', (e) => {
    const coefBtn = e.target.closest('[data-comp-coef-idx]');
    if (coefBtn) {
      const idx = Number(coefBtn.dataset.compCoefIdx);
      const delta = Number(coefBtn.dataset.compCoefDelta);
      const comp = wizardDraft.competencies[idx];
      if (comp) {
        comp.coef = Math.max(MIN_COMPETENCY_COEF, (Number(comp.coef) || 1) + delta);
        renderCompetenciesConfigList(
          document.getElementById('wizCompetenciesList'),
          wizardDraft.competencies,
          wizardDraft.mode === EVALUATION_MODES.SUBGROUP,
          document.getElementById('wizSplitSummary')
        );
      }
      return;
    }

    const scopeBtn = e.target.closest('[data-comp-scope-idx]');
    if (scopeBtn) {
      const idx = Number(scopeBtn.dataset.compScopeIdx);
      const val = scopeBtn.dataset.compScopeVal;
      const comp = wizardDraft.competencies[idx];
      if (comp) {
        comp.scope = val;
        renderCompetenciesConfigList(
          document.getElementById('wizCompetenciesList'),
          wizardDraft.competencies,
          wizardDraft.mode === EVALUATION_MODES.SUBGROUP,
          document.getElementById('wizSplitSummary')
        );
      }
    }
  });
}
