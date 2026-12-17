import { COMPETENCY_SCOPES, EVALUATION_MODES } from '../core/constants.js';
import { createCompetency } from '../models/competency.js';
import { createStudent } from '../models/student.js';
import { normalizeHeader } from '../utils/helpers.js';
import { isValidGrade } from '../utils/validation.js';

export function detectColumns(headers) {
  let groupIdx = -1;
  let subgroupIdx = -1;
  let numberIdx = -1;
  let nameIdx = -1;
  let firstNameIdx = -1;

  const normHeaders = headers.map(normalizeHeader);

  // 1. Groupe & Sous-groupe
  normHeaders.forEach((h, i) => {
    if (!h) return;
    if (
      subgroupIdx === -1 &&
      (h.includes('sous groupe') ||
        h.includes('sousgroupe') ||
        h === 'binome' ||
        h === 'trinome' ||
        h === 'equipe' ||
        h === 'subgroup')
    ) {
      subgroupIdx = i;
    } else if (
      groupIdx === -1 &&
      (h === 'groupe' ||
        h === 'groupe tp' ||
        h === 'groupe de tp' ||
        h === 'td' ||
        h === 'tp' ||
        h === 'group')
    ) {
      groupIdx = i;
    }
  });

  // 2. Numéro d'étudiant local (avant Nom pour éviter confusion avec "étudiant").
  // L'INE (identifiant national) est volontairement exclu de la détection automatique (RGPD).
  normHeaders.forEach((h, i) => {
    if (i === groupIdx || i === subgroupIdx || !h) return;
    if (
      numberIdx === -1 &&
      !h.split(' ').includes('ine') &&
      (h.includes('numero') ||
        h.includes('num ') ||
        h === 'num' ||
        h === 'n' ||
        h === 'id' ||
        h.includes('matricule') ||
        h.includes('code etudiant'))
    ) {
      numberIdx = i;
    }
  });

  // 3. Nom (et éventuel Prénom)
  normHeaders.forEach((h, i) => {
    if (i === groupIdx || i === subgroupIdx || i === numberIdx || !h) return;
    if (
      nameIdx === -1 &&
      (h === 'nom' ||
        h === 'noms' ||
        h === 'nom complet' ||
        h === 'nom et prenom' ||
        h === 'eleve' ||
        h === 'etudiant' ||
        h === 'name' ||
        h.startsWith('nom '))
    ) {
      nameIdx = i;
    } else if (firstNameIdx === -1 && (h === 'prenom' || h === 'prenoms' || h === 'firstname')) {
      firstNameIdx = i;
    }
  });

  // Colonnes de données personnelles / sensibles fréquentes dans les exports ENT à ignorer (Art. 5.1.c)
  const ignoredPersonalPatterns = [
    'ine',
    'email',
    'e mail',
    'mail',
    'courriel',
    'date de naissance',
    'naissance',
    'ddn',
    'lieu de naissance',
    'telephone',
    'tel',
    'portable',
    'mobile',
    'adresse',
    'code postal',
    'ville',
    'sexe',
    'genre',
    'civilite',
    'nationalite',
    'boursier',
    'bourse',
    'handicap',
    'amenagement',
    'tiers temps',
    'sante',
    'medical',
    'nss',
    'securite sociale',
  ];

  const isIgnoredPersonalHeader = (norm) => {
    const padded = ` ${norm} `;
    return ignoredPersonalPatterns.some((pat) => padded.includes(` ${pat} `));
  };

  // Repli si ni Nom ni Numéro d'étudiant n'ont été trouvés explicitement
  if (nameIdx === -1 && numberIdx === -1) {
    for (let i = 0; i < headers.length; i++) {
      if (
        i !== groupIdx &&
        i !== subgroupIdx &&
        String(headers[i] || '').trim() &&
        !isIgnoredPersonalHeader(normHeaders[i])
      ) {
        nameIdx = i;
        break;
      }
    }
  }

  // Colonnes ignorées lors d'un réimport d'un fichier déjà exporté
  const ignoredPatterns = [
    'note finale',
    'note',
    'statut',
    'date d absence',
    'date absence',
    'remarque',
    'remarque collective',
    'remarque individuelle',
    'bonus',
    'malus',
    'motif',
    'competences evaluees',
  ];

  const competencyCols = [];
  const ignoredPersonalCols = [];
  headers.forEach((rawH, i) => {
    if (
      i === groupIdx ||
      i === subgroupIdx ||
      i === numberIdx ||
      i === nameIdx ||
      i === firstNameIdx
    ) {
      return;
    }
    const clean = String(rawH || '').trim();
    if (!clean) return;
    const norm = normHeaders[i];
    if (isIgnoredPersonalHeader(norm)) {
      ignoredPersonalCols.push(clean);
      return;
    }
    if (
      ignoredPatterns.some(
        (pat) => norm === pat || norm.startsWith('bonus malus') || norm.startsWith('motif bonus')
      )
    ) {
      return;
    }
    competencyCols.push({ index: i, name: clean });
  });

  return {
    groupIdx,
    subgroupIdx,
    numberIdx,
    nameIdx,
    firstNameIdx,
    competencyCols,
    ignoredPersonalCols,
  };
}

export function parseRowsIntoEvaluationDraft(rows, fileName, preferredMode = EVALUATION_MODES.INDIVIDUAL) {
  if (!Array.isArray(rows) || rows.length < 2) {
    throw new Error('Le fichier semble vide ou ne contient pas de lignes d’étudiants.');
  }

  const headers = rows[0].map((cell) => String(cell ?? '').trim());
  const cols = detectColumns(headers);

  if (cols.nameIdx === -1 && cols.numberIdx === -1) {
    throw new Error(
      'Impossible de détecter une colonne "Nom" ou "Numéro d’étudiant" dans le fichier.'
    );
  }
  if (cols.competencyCols.length === 0) {
    throw new Error('Aucune colonne de compétence détectée après les colonnes d’identification.');
  }

  const hasSubgroupCol = cols.subgroupIdx !== -1;
  const detectedMode = hasSubgroupCol ? EVALUATION_MODES.SUBGROUP : preferredMode;

  const competencies = cols.competencyCols.map((c, idx) =>
    createCompetency(
      {
        name: c.name,
        coef: 1,
        scope:
          detectedMode === EVALUATION_MODES.SUBGROUP && idx === 0
            ? COMPETENCY_SCOPES.COLLECTIVE
            : COMPETENCY_SCOPES.INDIVIDUAL,
      },
      detectedMode
    )
  );

  const students = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const rawName = cols.nameIdx !== -1 ? String(row[cols.nameIdx] ?? '').trim() : '';
    const rawFirstName = cols.firstNameIdx !== -1 ? String(row[cols.firstNameIdx] ?? '').trim() : '';
    const numberVal = cols.numberIdx !== -1 ? String(row[cols.numberIdx] ?? '').trim() : '';
    const fullName =
      rawFirstName && rawName
        ? `${rawName.toUpperCase()} ${rawFirstName}`
        : rawName || rawFirstName;
    if (!fullName && !numberVal) continue;

    const groupVal = cols.groupIdx !== -1 ? String(row[cols.groupIdx] ?? '').trim() : '';
    const subgroupVal = cols.subgroupIdx !== -1 ? String(row[cols.subgroupIdx] ?? '').trim() : '';

    const grades = {};
    cols.competencyCols.forEach((cCol, idx) => {
      const cellVal = String(row[cCol.index] ?? '').trim().toUpperCase();
      if (isValidGrade(cellVal)) {
        grades[competencies[idx].id] = cellVal;
      }
    });

    students.push(
      createStudent({
        group: groupVal || 'Groupe principal',
        subgroup: subgroupVal,
        studentNumber: numberVal,
        name: fullName,
        grades,
      })
    );
  }

  if (students.length === 0) {
    throw new Error('Aucun étudiant valide trouvé dans le fichier.');
  }

  const suggestedTitle =
    String(fileName || '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Évaluation TP';

  return {
    mode: detectedMode,
    competencies,
    students,
    rawFileName: fileName,
    suggestedTitle,
    ignoredPersonalCols: cols.ignoredPersonalCols,
  };
}

export async function readSpreadsheetFile(file, preferredMode = EVALUATION_MODES.INDIVIDUAL) {
  if (!file) {
    throw new Error('Aucun fichier sélectionné.');
  }

  const XLSX = await import('xlsx');

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
        resolve(parseRowsIntoEvaluationDraft(rows, file.name, preferredMode));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Erreur lors de la lecture du fichier.'));
      }
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsArrayBuffer(file);
  });
}

export async function downloadTemplateWorkbook(mode) {
  const XLSX = await import('xlsx');
  const isSubgroup = mode === EVALUATION_MODES.SUBGROUP;
  const rows = isSubgroup
    ? [
        [
          'Groupe de TP',
          'Sous-groupe',
          "Numéro d'étudiant",
          'Nom',
          'Préparation & Protocole',
          'Manipulation & Sécurité',
          'Analyse des résultats',
          'Compte-rendu',
        ],
        ['TP1', 'GB3A_1', '2240101', 'MARTIN Léa', '', '', '', ''],
        ['TP1', 'GB3A_1', '2240102', 'BERNARD Lucas', '', '', '', ''],
        ['TP1', 'GB3A_1', '2240103', 'DUBOIS Chloé', '', '', '', ''],
        ['TP1', 'GB3A_2', '2240104', 'THOMAS Nathan', '', '', '', ''],
        ['TP1', 'GB3A_2', '2240105', 'PETIT Manon', '', '', '', ''],
        ['TP1', 'GB3A_2', '2240106', 'ROBERT Hugo', '', '', '', ''],
      ]
    : [
        [
          'Groupe de TP',
          "Numéro d'étudiant",
          'Nom',
          'Préparation & Protocole',
          'Manipulation & Sécurité',
          'Analyse des résultats',
          'Compte-rendu',
        ],
        ['Groupe A', '2240101', 'MARTIN Léa', '', '', '', ''],
        ['Groupe A', '2240102', 'BERNARD Lucas', '', '', '', ''],
        ['Groupe B', '2240103', 'DUBOIS Chloé', '', '', '', ''],
        ['Groupe B', '2240104', 'THOMAS Nathan', '', '', '', ''],
      ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Étudiants');
  XLSX.writeFile(
    wb,
    isSubgroup ? 'Modele_EvalTP_SousGroupes.xlsx' : 'Modele_EvalTP_Individuel.xlsx'
  );
}
