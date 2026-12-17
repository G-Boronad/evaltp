import { ALL_GROUPS_FILTER, COMPETENCY_SCOPES, EVALUATION_MODES } from '../core/constants.js';
import { getSubgroupKey } from '../models/student.js';
import { formatDateDayFr, formatScoreFr, formatSignedPointsFr } from '../utils/formatting.js';
import { pdfSafeText, sanitizeFilename } from '../utils/helpers.js';
import { computeStudentScore } from './scoring.js';
import { computeCompetencyDistribution } from './statistics.js';

export function buildExportRows(ev) {
  const isSg = ev.mode === EVALUATION_MODES.SUBGROUP;
  const header = ['Groupe de TP'];
  if (isSg) header.push('Sous-groupe');
  header.push("Numéro d'étudiant", 'Nom', 'Statut', "Date d'absence");
  ev.competencies.forEach((c) => header.push(c.name));

  if (isSg) {
    header.push(
      'Bonus/Malus collectif (pts)',
      'Motif Bonus/Malus collectif',
      'Remarque collective',
      'Bonus/Malus individuel (pts)',
      'Motif Bonus/Malus individuel',
      'Remarque individuelle'
    );
  } else {
    header.push('Bonus/Malus (pts)', 'Motif Bonus/Malus', 'Remarque');
  }
  header.push(`Note finale (/${ev.settings.maxScore})`);

  const rows = [header];

  for (const stu of ev.students) {
    const isAbsent = Boolean(stu.absent);
    const row = [stu.group];
    if (isSg) row.push(stu.subgroup || '');
    row.push(
      stu.studentNumber || '',
      stu.name,
      isAbsent ? 'Absent' : 'Présent',
      isAbsent ? formatDateDayFr(stu.absentDate) : ''
    );

    for (const comp of ev.competencies) {
      row.push(isAbsent ? '' : stu.grades[comp.id] || '');
    }

    if (isSg) {
      if (isAbsent) {
        row.push('', '', '', '', '', stu.note || '');
      } else {
        const sgKey = getSubgroupKey(stu);
        const colM = ev.subgroupMalus?.[sgKey] || { points: 0, comment: '' };
        row.push(
          Number(colM.points) || 0,
          colM.comment || '',
          ev.subgroupNotes?.[sgKey] || '',
          Number(stu.malus) || 0,
          stu.malusComment || '',
          stu.note || ''
        );
      }
    } else if (isAbsent) {
      row.push('', '', stu.note || '');
    } else {
      row.push(Number(stu.malus) || 0, stu.malusComment || '', stu.note || '');
    }

    if (isAbsent) {
      row.push('ABS');
    } else {
      const score = computeStudentScore(ev, stu);
      row.push(score !== null ? score : '');
    }
    rows.push(row);
  }

  return rows;
}

export function buildSummarySheetRows(ev) {
  const dist = computeCompetencyDistribution(ev, ALL_GROUPS_FILTER);
  const totalCoef = ev.competencies.reduce((acc, c) => acc + (Number(c.coef) || 0), 0);
  const isSg = ev.mode === EVALUATION_MODES.SUBGROUP;

  const absentCount = ev.students.filter((s) => s.absent).length;
  const rows = [
    ['Titre de l’évaluation', ev.title],
    ['Note maximale', ev.settings.maxScore],
    ...(absentCount > 0 ? [['Étudiants absents', absentCount]] : []),
    [
      'Échelle',
      'A=4 (Très bonne maîtrise), B=3 (Bonne maîtrise), C=2 (En cours), D=1 (Insuffisante), E=0 (Non traitée/Aucune)',
    ],
    [],
    [
      'Compétence',
      ...(isSg ? ['Partie'] : []),
      'Coefficient',
      'Poids (%)',
      'Évalués',
      'A (%)',
      'B (%)',
      'C (%)',
      'D (%)',
      'E (%)',
    ],
  ];

  for (const item of dist) {
    const weightPct =
      totalCoef > 0 ? Math.round(((Number(item.comp.coef) || 0) / totalCoef) * 100) : 0;
    rows.push([
      item.comp.name,
      ...(isSg
        ? [item.comp.scope === COMPETENCY_SCOPES.COLLECTIVE ? 'Collective' : 'Individuelle']
        : []),
      Number(item.comp.coef) || 1,
      weightPct,
      `${item.evaluatedCount}/${item.totalStudents}`,
      item.pcts.A,
      item.pcts.B,
      item.pcts.C,
      item.pcts.D,
      item.pcts.E,
    ]);
  }

  return rows;
}

function sanitizeSpreadsheetCell(value) {
  if (typeof value !== 'string') return value;
  // Neutralise l'injection de formules (=, +, -, @, tabulation, retour chariot) dans Excel/LibreOffice
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function sanitizeRowsForSpreadsheet(rows) {
  return rows.map((row) => row.map(sanitizeSpreadsheetCell));
}

export async function exportEvaluationToXlsx(ev) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Onglet 1 : Notes & évaluations
  const rows1 = sanitizeRowsForSpreadsheet(buildExportRows(ev));
  const ws1 = XLSX.utils.aoa_to_sheet(rows1);
  XLSX.utils.book_append_sheet(wb, ws1, 'Évaluations');

  // Onglet 2 : Barème & Bilan (pourcentages A à E par compétence)
  const rows2 = sanitizeRowsForSpreadsheet(buildSummarySheetRows(ev));
  const ws2 = XLSX.utils.aoa_to_sheet(rows2);
  XLSX.utils.book_append_sheet(wb, ws2, 'Barème & Bilan');

  XLSX.writeFile(wb, `${sanitizeFilename(ev.title)}.xlsx`);
}

export function exportEvaluationToCsv(ev) {
  const rows = sanitizeRowsForSpreadsheet(buildExportRows(ev));
  const csvLines = rows.map((row) =>
    row
      .map((cell) => {
        const str = String(cell ?? '');
        if (str.includes(';') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      })
      .join(';')
  );

  const bom = '\uFEFF';
  const blob = new Blob([bom + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFilename(ev.title)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportEvaluationToPdf(
  ev,
  { groupFilter = ALL_GROUPS_FILTER, identityMode = 'name' } = {}
) {
  const targetStudents =
    groupFilter === ALL_GROUPS_FILTER
      ? ev.students
      : ev.students.filter((s) => s.group === groupFilter);

  if (targetStudents.length === 0) {
    return { ok: false, error: 'Aucun étudiant à exporter pour ce groupe.' };
  }

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 15;
  const contentW = pageW - margin * 2;
  const isSg = ev.mode === EVALUATION_MODES.SUBGROUP;
  const totalCoef = ev.competencies.reduce((acc, c) => acc + (Number(c.coef) || 0), 0);

  const gradeColors = {
    A: { bg: [5, 150, 105], fg: [255, 255, 255] },
    B: { bg: [22, 163, 74], fg: [255, 255, 255] },
    C: { bg: [217, 119, 6], fg: [255, 255, 255] },
    D: { bg: [234, 88, 12], fg: [255, 255, 255] },
    E: { bg: [225, 29, 72], fg: [255, 255, 255] },
  };

  targetStudents.forEach((stu, pageIdx) => {
    if (pageIdx > 0) doc.addPage();
    let y = margin;

    // Bandeau supérieur
    doc.setFillColor(15, 118, 110);
    doc.roundedRect(margin, y, contentW, 22, 3, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    const titleLines = doc.splitTextToSize(pdfSafeText(ev.title), contentW - 52);
    doc.text(titleLines[0] || 'Evaluation TP', margin + 5, y + 9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(204, 251, 241);
    doc.text(
      pdfSafeText(`Fiche individuelle d'évaluation • ${new Date().toLocaleDateString('fr-FR')}`),
      margin + 5,
      y + 16.5
    );

    // Encadré Note finale
    const score = computeStudentScore(ev, stu);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(pageW - margin - 42, y + 3, 38, 16, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('NOTE FINALE', pageW - margin - 23, y + 8, { align: 'center' });

    doc.setFontSize(12);
    if (stu.absent) {
      doc.setTextColor(225, 29, 72);
      doc.text('ABSENT', pageW - margin - 23, y + 15.5, { align: 'center' });
    } else if (score !== null) {
      doc.setTextColor(15, 118, 110);
      doc.text(pdfSafeText(`${formatScoreFr(score)} / ${ev.settings.maxScore}`), pageW - margin - 23, y + 15.5, {
        align: 'center',
      });
    } else {
      doc.setTextColor(148, 163, 184);
      doc.text('Non finalisée', pageW - margin - 23, y + 15.5, { align: 'center' });
    }

    y += 28;

    // Cartouche identité étudiant
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, 18, 3, 3, 'FD');

    let primaryIdText = stu.name;
    let secondaryIdText = '';
    if (identityMode === 'number') {
      primaryIdText = stu.studentNumber
        ? `Étudiant n° ${stu.studentNumber}`
        : 'Étudiant (numéro non renseigné)';
    } else if (identityMode === 'both') {
      primaryIdText = stu.name;
      secondaryIdText = stu.studentNumber ? `N° étudiant : ${stu.studentNumber}` : '';
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(primaryIdText), margin + 5, y + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    const metaParts = [`Groupe : ${stu.group}`];
    if (isSg && stu.subgroup) metaParts.push(`Sous-groupe : ${stu.subgroup}`);
    if (secondaryIdText) metaParts.push(secondaryIdText);
    doc.text(pdfSafeText(metaParts.join('   •   ')), margin + 5, y + 14);

    y += 24;

    const bottomLimit = pageH - 16;
    const sgKey = getSubgroupKey(stu);

    const drawCompSection = (sectionTitle, comps) => {
      if (!comps.length) return;
      if (sectionTitle) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(67, 56, 202);
        doc.text(pdfSafeText(sectionTitle), margin, y);
        y += 4;
      }

      // En-tête du tableau
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y, contentW, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Compétence', margin + 3, y + 5.2);
      doc.text('Coeff / Poids', pageW - margin - 46, y + 5.2, { align: 'center' });
      doc.text('Niveau', pageW - margin - 13, y + 5.2, { align: 'center' });
      y += 7.5;

      for (const comp of comps) {
        if (y >= bottomLimit - 12) break;
        const compLines = doc.splitTextToSize(pdfSafeText(comp.name), contentW - 68);
        const rowH = Math.max(9.5, compLines.length * 4.5 + 4);

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(margin, y + rowH, pageW - margin, y + rowH);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 41, 59);
        doc.text(compLines, margin + 3, y + 5.8);

        const weightPct =
          totalCoef > 0 ? Math.round(((Number(comp.coef) || 0) / totalCoef) * 100) : 0;
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(pdfSafeText(`${formatScoreFr(comp.coef)} (${weightPct}%)`), pageW - margin - 46, y + 5.8, {
          align: 'center',
        });

        const letter = stu.grades[comp.id];
        if (letter && gradeColors[letter]) {
          const col = gradeColors[letter];
          doc.setFillColor(...col.bg);
          doc.roundedRect(pageW - margin - 19, y + (rowH - 6.5) / 2, 12, 6.5, 1.5, 1.5, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(...col.fg);
          doc.text(letter, pageW - margin - 13, y + (rowH - 6.5) / 2 + 4.7, { align: 'center' });
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(148, 163, 184);
          doc.text('—', pageW - margin - 13, y + 5.8, { align: 'center' });
        }

        y += rowH;
      }
      y += 4;
    };

    const drawAdjustmentBox = (baseLabel, ptsRaw, commentRaw, defaultBonusText, defaultMalusText) => {
      const pts = Number(ptsRaw) || 0;
      const com = (commentRaw || '').trim();
      if (pts === 0 && !com) return;
      if (y >= bottomLimit - 16) return;

      const isBonus = pts > 0;
      const suffix =
        pts !== 0 ? ` (${formatSignedPointsFr(pts)} pt${Math.abs(pts) > 1 ? 's' : ''})` : '';
      const defaultText = isBonus
        ? defaultBonusText
        : pts < 0
          ? defaultMalusText
          : 'Ajustement de points.';
      const text = com || defaultText;

      const lines = doc.splitTextToSize(pdfSafeText(text), contentW - 10);
      const maxLines = Math.max(1, Math.floor((bottomLimit - y - 10) / 4.6));
      const clipped = lines.slice(0, maxLines);
      const boxH = 10 + clipped.length * 4.6;

      if (isBonus) {
        doc.setFillColor(236, 253, 245);
        doc.setDrawColor(110, 231, 183);
      } else {
        doc.setFillColor(255, 241, 242);
        doc.setDrawColor(253, 164, 175);
      }
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      if (isBonus) {
        doc.setTextColor(4, 120, 87);
      } else {
        doc.setTextColor(190, 18, 60);
      }
      doc.text(pdfSafeText(`${baseLabel}${suffix}`), margin + 5, y + 6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text(clipped, margin + 5, y + 11.5);

      y += boxH + 4;
    };

    const drawRemarkBox = (label, rawText) => {
      const text = (rawText || '').trim();
      if (!text) return;
      if (y >= bottomLimit - 16) return;

      const lines = doc.splitTextToSize(pdfSafeText(text), contentW - 10);
      const maxLines = Math.max(1, Math.floor((bottomLimit - y - 10) / 4.6));
      const clipped = lines.slice(0, maxLines);
      const boxH = 10 + clipped.length * 4.6;

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(pdfSafeText(label), margin + 5, y + 6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text(clipped, margin + 5, y + 11.5);

      y += boxH + 4;
    };

    if (stu.absent) {
      const absDateText = stu.absentDate ? ` le ${formatDateDayFr(stu.absentDate)}` : '';
      const absBody = `Étudiant(e) déclaré(e) absent(e)${absDateText}. L'évaluation est annulée et aucune note n'a été attribuée.`;
      const absLines = doc.splitTextToSize(pdfSafeText(absBody), contentW - 10);
      const boxH = 12 + absLines.length * 4.8;

      doc.setFillColor(255, 241, 242);
      doc.setDrawColor(253, 164, 175);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(190, 18, 60);
      doc.text(pdfSafeText('Absence constatée — Évaluation annulée'), margin + 5, y + 7);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(136, 19, 55);
      doc.text(absLines, margin + 5, y + 13);

      y += boxH + 5;
      drawRemarkBox(isSg ? 'Remarque individuelle' : 'Remarque', stu.note || '');
      return;
    }

    if (isSg) {
      drawCompSection(
        'PARTIE COLLECTIVE',
        ev.competencies.filter((c) => c.scope === COMPETENCY_SCOPES.COLLECTIVE)
      );
      const colMalus = (ev.subgroupMalus && ev.subgroupMalus[sgKey]) || { points: 0, comment: '' };
      drawAdjustmentBox(
        'Bonus / Malus collectif',
        colMalus.points,
        colMalus.comment,
        'Points ajoutés sur la partie collective.',
        'Points retirés sur la partie collective.'
      );
      drawRemarkBox('Remarque collective', (ev.subgroupNotes && ev.subgroupNotes[sgKey]) || '');

      y += 2;
      drawCompSection(
        'PARTIE INDIVIDUELLE',
        ev.competencies.filter((c) => c.scope !== COMPETENCY_SCOPES.COLLECTIVE)
      );
      drawAdjustmentBox(
        'Bonus / Malus individuel',
        stu.malus,
        stu.malusComment,
        'Points ajoutés sur la note individuelle.',
        'Points retirés sur la note individuelle.'
      );
      drawRemarkBox('Remarque individuelle', stu.note || '');
    } else {
      drawCompSection('', ev.competencies);
      drawAdjustmentBox(
        'Bonus / Malus',
        stu.malus,
        stu.malusComment,
        'Points ajoutés sur la note finale.',
        'Points retirés sur la note finale.'
      );
      drawRemarkBox('Remarque', stu.note || '');
    }
  });

  doc.save(`${sanitizeFilename(ev.title)}_Fiches_Individuelles.pdf`);
  return { ok: true };
}
