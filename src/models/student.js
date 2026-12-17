import { formatIsoDateDay } from '../utils/formatting.js';
import { generateId } from '../utils/helpers.js';
import { isValidGrade, sanitizeIsoDate, sanitizePoints } from '../utils/validation.js';

export function createStudent({
  id,
  group = 'Groupe principal',
  subgroup = '',
  studentNumber = '',
  name = '',
  grades = {},
  note = '',
  malus = 0,
  malusComment = '',
  absent = false,
  absentDate = '',
} = {}) {
  const isAbsent = Boolean(absent);
  const cleanAbsentDate = isAbsent ? sanitizeIsoDate(absentDate) || formatIsoDateDay() : '';
  const cleanNumber = String(studentNumber || '').trim();
  const cleanName =
    String(name || '').trim() ||
    (cleanNumber ? `Étudiant n° ${cleanNumber}` : 'Étudiant sans nom');

  const safeGrades = {};
  if (!isAbsent && grades && typeof grades === 'object') {
    for (const [compId, gradeVal] of Object.entries(grades)) {
      if (isValidGrade(gradeVal)) {
        safeGrades[compId] = gradeVal;
      }
    }
  }

  return {
    id: id || generateId('stu'),
    group: String(group || 'Groupe principal').trim() || 'Groupe principal',
    subgroup: String(subgroup || '').trim(),
    studentNumber: cleanNumber,
    name: cleanName,
    grades: safeGrades,
    note: String(note || ''),
    malus: isAbsent ? 0 : sanitizePoints(malus),
    malusComment: isAbsent ? '' : String(malusComment || ''),
    absent: isAbsent,
    absentDate: cleanAbsentDate,
  };
}

export function normalizeStudent(raw) {
  return createStudent(raw || {});
}

export function hasStudentEvaluationData(stu) {
  if (!stu) return false;
  const hasGrades = stu.grades && Object.keys(stu.grades).length > 0;
  const hasMalus = Number(stu.malus) !== 0 || Boolean(String(stu.malusComment || '').trim());
  return hasGrades || hasMalus;
}

export function markStudentAbsent(stu, dateStr = '') {
  if (!stu) return;
  stu.absent = true;
  stu.absentDate = sanitizeIsoDate(dateStr) || formatIsoDateDay();
  // Annule son évaluation (notes et bonus/malus)
  stu.grades = {};
  stu.malus = 0;
  stu.malusComment = '';
}

export function markStudentPresent(stu) {
  if (!stu) return;
  stu.absent = false;
  stu.absentDate = '';
}

export function getSubgroupKey(student) {
  const sg = (student?.subgroup || '').trim();
  return sg || `Sans_sous_groupe_${student?.group || 'G1'}`;
}
