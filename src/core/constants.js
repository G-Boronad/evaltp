export const APP_NAME = 'EvalTP';

/**
 * Version du schéma des données persistées et sauvegardées en JSON.
 * Permet d'assurer des migrations propres lors des évolutions futures.
 */
export const SCHEMA_VERSION = 1;

/**
 * Clé localStorage conservée pour assurer la compatibilité avec les données
 * existantes dans le navigateur des utilisateurs.
 */
export const STORAGE_KEY = 'evaltp_state_v3';

export const GRADES = ['A', 'B', 'C', 'D', 'E'];

export const FIXED_SCALE = Object.freeze({
  A: 4,
  B: 3,
  C: 2,
  D: 1,
  E: 0,
});

export const MAX_GRADE_VALUE = 4;
export const DEFAULT_MAX_SCORE = 20;
export const MIN_COMPETENCY_COEF = 0.5;

export const EVALUATION_MODES = Object.freeze({
  INDIVIDUAL: 'individual',
  SUBGROUP: 'subgroup',
});

export const COMPETENCY_SCOPES = Object.freeze({
  COLLECTIVE: 'collective',
  INDIVIDUAL: 'individual',
});

export const DISPLAY_MODES = Object.freeze({
  STUDENT: 'student',
  COMPETENCY: 'competency',
});

export const ALL_GROUPS_FILTER = '__ALL__';
