import { ALL_GROUPS_FILTER, DISPLAY_MODES } from './constants.js';
import {
  clearEvaluationLocalCaches,
  loadPersistedState,
  savePersistedState,
} from './storage.js';
import {
  deleteEvaluationInPb,
  fetchOwnerEvaluations,
  fetchSharedEvaluationsList,
  saveEvaluationInPb,
  toggleEvaluationShareInPb,
} from '../services/pocketbase.js';

/**
 * État centralisé de l'application (modes Enseignant PocketBase, Local et Collègue partagé).
 */
export const state = {
  appMode: 'auth', // 'auth' | 'teacher' | 'colleague'
  backendMode: 'pocketbase', // 'pocketbase' | 'local'
  currentUser: null,
  sharedEvalId: null,
  pendingSharedEvalId: null,
  colleagueName: '',
  colleagueSubmitted: false,
  colleagueBaseline: null,

  evaluations: [],
  sharedEvaluations: [],
  activeEvalId: null,
  selectedGroup: ALL_GROUPS_FILTER,
  searchQuery: '',
  indivDisplayMode: DISPLAY_MODES.STUDENT,
  selectedCompetencyIdx: 0,
};

const persistenceListeners = new Set();
const pbSyncTimers = new Map();

export function onPersistenceEvent(listener) {
  persistenceListeners.add(listener);
  return () => persistenceListeners.delete(listener);
}

function notifyPersistence(result) {
  for (const listener of persistenceListeners) {
    listener(result);
  }
}

export function isColleagueMode() {
  return state.appMode === 'colleague';
}

export function isPocketBaseMode() {
  return state.backendMode === 'pocketbase';
}

export function initLocalState() {
  const loaded = loadPersistedState();
  state.evaluations = loaded.evaluations;
  state.sharedEvaluations = [];
  state.activeEvalId = loaded.activeEvalId;
  return state;
}

export function resetEvaluationsState() {
  for (const timer of pbSyncTimers.values()) {
    clearTimeout(timer);
  }
  pbSyncTimers.clear();
  state.evaluations = [];
  state.sharedEvaluations = [];
  state.activeEvalId = null;
  state.selectedGroup = ALL_GROUPS_FILTER;
  state.searchQuery = '';
  state.indivDisplayMode = DISPLAY_MODES.STUDENT;
  state.selectedCompetencyIdx = 0;
}

export async function loadTeacherEvaluationsFromPb() {
  const evals = await fetchOwnerEvaluations();
  state.evaluations = evals;
  if (state.activeEvalId && !evals.some((e) => e.id === state.activeEvalId)) {
    state.activeEvalId = null;
  }
  return evals;
}

export async function loadSharedEvaluationsFromPb() {
  try {
    const items = await fetchSharedEvaluationsList();
    state.sharedEvaluations = items;
    return items;
  } catch {
    state.sharedEvaluations = [];
    return [];
  }
}

export function persistState() {
  if (isColleagueMode()) {
    // En mode collègue, les modifications restent en brouillon local jusqu'à l'envoi de la soumission.
    notifyPersistence({ ok: true, mode: 'colleague-draft' });
    return { ok: true };
  }

  if (isPocketBaseMode()) {
    // La persistance individuelle par évaluation est gérée via PocketBase API.
    return { ok: true };
  }

  const result = savePersistedState({
    evaluations: state.evaluations,
    activeEvalId: state.activeEvalId,
  });
  notifyPersistence(result);
  return result;
}

export function scheduleEvaluationSync(ev, immediate = false) {
  if (!ev || isColleagueMode() || !isPocketBaseMode()) return;

  const key = ev.id;
  if (pbSyncTimers.has(key)) {
    clearTimeout(pbSyncTimers.get(key));
    pbSyncTimers.delete(key);
  }

  const runSync = async () => {
    pbSyncTimers.delete(key);
    notifyPersistence({ ok: true, saving: true });
    try {
      const oldId = ev.id;
      await saveEvaluationInPb(ev);
      if (state.activeEvalId === oldId && ev.id !== oldId) {
        state.activeEvalId = ev.id;
      }
      notifyPersistence({ ok: true, synced: true });
    } catch (err) {
      notifyPersistence({
        ok: false,
        error: err.message || 'Erreur de synchronisation PocketBase.',
      });
    }
  };

  if (immediate) {
    void runSync();
  } else {
    pbSyncTimers.set(key, setTimeout(runSync, 450));
  }
}

export function getActiveEvaluation() {
  return state.evaluations.find((e) => e.id === state.activeEvalId) || null;
}

export function getEvaluationById(evalId) {
  return state.evaluations.find((e) => e.id === evalId) || null;
}

export function touchEvaluation(ev, immediate = false) {
  if (!ev) return;
  ev.updatedAt = new Date().toISOString();
  if (isColleagueMode()) {
    state.colleagueSubmitted = false;
    notifyPersistence({ ok: true, mode: 'colleague-draft' });
    return;
  }
  if (isPocketBaseMode()) {
    scheduleEvaluationSync(ev, immediate);
  } else {
    persistState();
  }
}

export function setActiveEvaluation(evalId) {
  state.activeEvalId = evalId || null;
  if (evalId) {
    state.selectedGroup = ALL_GROUPS_FILTER;
    state.searchQuery = '';
    state.indivDisplayMode = DISPLAY_MODES.STUDENT;
    state.selectedCompetencyIdx = 0;
  }
  if (!isPocketBaseMode() && !isColleagueMode()) {
    persistState();
  }
}

export async function prependEvaluations(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  if (isPocketBaseMode() && !isColleagueMode()) {
    notifyPersistence({ ok: true, saving: true });
    const createdList = [];
    for (const ev of list) {
      await saveEvaluationInPb(ev);
      createdList.push(ev);
    }
    state.evaluations.unshift(...createdList);
    notifyPersistence({ ok: true, synced: true });
    return createdList;
  }

  state.evaluations.unshift(...list);
  persistState();
  return list;
}

export async function upsertEvaluations(incomingList) {
  if (!Array.isArray(incomingList) || incomingList.length === 0) return;

  if (isPocketBaseMode() && !isColleagueMode()) {
    notifyPersistence({ ok: true, saving: true });
    for (const incoming of incomingList) {
      const existingIdx = state.evaluations.findIndex((ev) => ev.id === incoming.id);
      if (existingIdx !== -1) {
        incoming.pbSynced = state.evaluations[existingIdx].pbSynced;
        await saveEvaluationInPb(incoming);
        state.evaluations[existingIdx] = incoming;
      } else {
        incoming.pbSynced = false;
        await saveEvaluationInPb(incoming);
        state.evaluations.unshift(incoming);
      }
    }
    notifyPersistence({ ok: true, synced: true });
    return;
  }

  for (const incoming of incomingList) {
    const existingIdx = state.evaluations.findIndex((ev) => ev.id === incoming.id);
    if (existingIdx !== -1) {
      state.evaluations[existingIdx] = incoming;
    } else {
      state.evaluations.unshift(incoming);
    }
  }
  persistState();
}

export async function setEvaluationShareActive(evalId, isActive) {
  const ev = getEvaluationById(evalId);
  if (!ev) return null;

  if (isPocketBaseMode() && !isColleagueMode()) {
    notifyPersistence({ ok: true, saving: true });
    await toggleEvaluationShareInPb(ev, isActive);
    notifyPersistence({ ok: true, synced: true });
    return ev;
  }

  ev.isActive = Boolean(isActive);
  ev.updatedAt = new Date().toISOString();
  persistState();
  return ev;
}

export async function deleteEvaluationById(evalId) {
  if (pbSyncTimers.has(evalId)) {
    clearTimeout(pbSyncTimers.get(evalId));
    pbSyncTimers.delete(evalId);
  }

  if (isPocketBaseMode() && !isColleagueMode()) {
    notifyPersistence({ ok: true, saving: true });
    await deleteEvaluationInPb(evalId);
    notifyPersistence({ ok: true, synced: true });
  }

  clearEvaluationLocalCaches(evalId);
  state.evaluations = state.evaluations.filter((ev) => ev.id !== evalId);
  if (state.activeEvalId === evalId) {
    state.activeEvalId = null;
  }
  if (!isPocketBaseMode()) {
    persistState();
  }
}
