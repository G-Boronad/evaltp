import { COMPETENCY_SCOPES, EVALUATION_MODES } from '../core/constants.js';
import { generateId } from '../utils/helpers.js';
import { sanitizePositiveNumber } from '../utils/validation.js';

export function createCompetency({ id, name, coef = 1, scope = COMPETENCY_SCOPES.INDIVIDUAL } = {}, mode = EVALUATION_MODES.INDIVIDUAL) {
  return {
    id: id || generateId('comp'),
    name: String(name || 'Nouvelle compétence'),
    coef: sanitizePositiveNumber(coef, 1),
    scope:
      mode === EVALUATION_MODES.SUBGROUP && scope === COMPETENCY_SCOPES.COLLECTIVE
        ? COMPETENCY_SCOPES.COLLECTIVE
        : COMPETENCY_SCOPES.INDIVIDUAL,
  };
}

export function normalizeCompetency(raw, index = 0, mode = EVALUATION_MODES.INDIVIDUAL) {
  const item = raw || {};
  return createCompetency(
    {
      id: item.id,
      name: String(item.name || `Compétence ${index + 1}`),
      coef: item.coef,
      scope: item.scope,
    },
    mode
  );
}

export function cloneCompetency(comp) {
  return {
    id: comp.id,
    name: comp.name,
    coef: comp.coef,
    scope: comp.scope,
  };
}
