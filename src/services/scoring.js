import {
  COMPETENCY_SCOPES,
  DEFAULT_MAX_SCORE,
  EVALUATION_MODES,
  FIXED_SCALE,
  MAX_GRADE_VALUE,
} from '../core/constants.js';
import { getSubgroupKey } from '../models/student.js';
import { roundToHalf } from '../utils/helpers.js';
import { isValidGrade } from '../utils/validation.js';

/**
 * Calcule la répartition en pourcentage entre part collective et part individuelle.
 */
export function getScopeSplit(competencies) {
  const total = competencies.reduce((acc, c) => acc + (Number(c.coef) || 0), 0);
  if (total <= 0) return { collectivePct: 0, individualPct: 100 };

  const col = competencies
    .filter((c) => c.scope === COMPETENCY_SCOPES.COLLECTIVE)
    .reduce((acc, c) => acc + (Number(c.coef) || 0), 0);

  const collectivePct = Math.round((col / total) * 100);
  return {
    collectivePct,
    individualPct: 100 - collectivePct,
  };
}

export function isStudentComplete(ev, stu) {
  if (!stu || stu.absent) return false;
  if (!ev.competencies.length) return false;
  return ev.competencies.every((c) => isValidGrade(stu.grades[c.id]));
}

export function countStudentEvaluated(ev, stu) {
  if (!stu || stu.absent) return 0;
  return ev.competencies.filter((c) => isValidGrade(stu.grades[c.id])).length;
}

/**
 * Calcule la note finale d'un étudiant (arrondie à 0,5 point),
 * indépendamment de toute représentation d'interface.
 * Retourne null tant que toutes les compétences ne sont pas évaluées ou si l'étudiant est absent.
 */
export function computeStudentScore(ev, stu) {
  if (!stu || stu.absent) return null;
  if (!isStudentComplete(ev, stu)) return null;

  const maxScore = Number(ev.settings?.maxScore) || DEFAULT_MAX_SCORE;
  let weightedSum = 0;
  let coefSum = 0;

  for (const comp of ev.competencies) {
    const coef = Number(comp.coef) || 0;
    if (coef <= 0) continue;
    const letter = stu.grades[comp.id];
    const val = FIXED_SCALE[letter] ?? 0;
    weightedSum += val * coef;
    coefSum += coef;
  }

  if (coefSum <= 0) return null;

  let rawScore = (weightedSum / (coefSum * MAX_GRADE_VALUE)) * maxScore;

  // Application Bonus / Malus
  const indivAdj = Number(stu.malus) || 0;
  let colAdj = 0;
  if (ev.mode === EVALUATION_MODES.SUBGROUP) {
    const sgKey = getSubgroupKey(stu);
    colAdj = Number(ev.subgroupMalus?.[sgKey]?.points) || 0;
  }

  rawScore = rawScore + indivAdj + colAdj;
  rawScore = Math.max(0, Math.min(maxScore, rawScore));

  return roundToHalf(rawScore);
}
