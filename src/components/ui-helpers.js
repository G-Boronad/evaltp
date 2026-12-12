import { COMPETENCY_SCOPES } from '../core/constants.js';
import { getScopeSplit } from '../services/scoring.js';
import { formatScoreFr, formatSignedPointsFr } from '../utils/formatting.js';
import { escapeHtml } from '../utils/helpers.js';

let confirmCallback = null;

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const colors = {
    success: 'bg-emerald-900 text-white border-emerald-700',
    error: 'bg-rose-900 text-white border-rose-700',
    info: 'bg-slate-900 text-white border-slate-700',
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto px-4 py-3 rounded-2xl border shadow-lg text-xs sm:text-sm font-semibold transition-all duration-300 ${
    colors[type] || colors.info
  }`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    setTimeout(() => toast.remove(), 280);
  }, 3200);
}

export function openConfirm(title, message, onOk, okLabel = 'Supprimer', options = {}) {
  const modal = document.getElementById('confirmModal');
  const titleEl = document.getElementById('confirmTitle');
  const msgEl = document.getElementById('confirmMessage');
  const detailsEl = document.getElementById('confirmDetailsBox');
  const checkWrap = document.getElementById('confirmCheckWrap');
  const checkbox = document.getElementById('confirmCheckbox');
  const checkLabelEl = document.getElementById('confirmCheckLabel');
  const cancelBtn = document.getElementById('btnConfirmCancel');
  const okBtn = document.getElementById('btnConfirmOk');
  if (!modal || !titleEl || !msgEl || !okBtn) return;

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = okLabel;

  const details = Array.isArray(options.details) ? options.details.filter(Boolean) : [];
  if (detailsEl) {
    detailsEl.textContent = '';
    if (details.length > 0) {
      for (const line of details) {
        const row = document.createElement('div');
        row.className = 'font-medium';
        row.textContent = String(line);
        detailsEl.appendChild(row);
      }
      detailsEl.classList.remove('hidden');
    } else {
      detailsEl.classList.add('hidden');
    }
  }

  const requireCheck = Boolean(options.requireCheck);
  if (checkWrap && checkbox) {
    checkbox.checked = false;
    if (requireCheck) {
      if (checkLabelEl) {
        checkLabelEl.textContent =
          options.checkLabel || 'Je confirme cette action irréversible.';
      }
      checkWrap.classList.remove('hidden');
      okBtn.disabled = true;
    } else {
      checkWrap.classList.add('hidden');
      okBtn.disabled = false;
    }
  } else {
    okBtn.disabled = false;
  }

  confirmCallback = onOk;
  modal.classList.remove('hidden');
  cancelBtn?.focus();
}

export function closeConfirm() {
  const modal = document.getElementById('confirmModal');
  const checkbox = document.getElementById('confirmCheckbox');
  const okBtn = document.getElementById('btnConfirmOk');
  if (modal) modal.classList.add('hidden');
  if (checkbox) checkbox.checked = false;
  if (okBtn) okBtn.disabled = false;
  confirmCallback = null;
}

export function initConfirmModal() {
  const modal = document.getElementById('confirmModal');
  const cancelBtn = document.getElementById('btnConfirmCancel');
  const okBtn = document.getElementById('btnConfirmOk');
  const checkbox = document.getElementById('confirmCheckbox');

  checkbox?.addEventListener('change', () => {
    if (okBtn) {
      okBtn.disabled = !checkbox.checked;
    }
  });

  cancelBtn?.addEventListener('click', closeConfirm);
  okBtn?.addEventListener('click', () => {
    if (okBtn.disabled) return;
    const fn = confirmCallback;
    closeConfirm();
    if (typeof fn === 'function') fn();
  });

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeConfirm();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      closeConfirm();
    }
  });
}

export function openInfoModal() {
  document.getElementById('infoModal')?.classList.remove('hidden');
}

export function closeInfoModal() {
  document.getElementById('infoModal')?.classList.add('hidden');
}

export function initInfoModal() {
  document.getElementById('btnCloseInfo')?.addEventListener('click', closeInfoModal);
  document.getElementById('btnCloseInfoBottom')?.addEventListener('click', closeInfoModal);
}

export function renderMalusPill(pts) {
  const n = Number(pts) || 0;
  if (n === 0) return '';
  if (n > 0) {
    return `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">${formatSignedPointsFr(n)} pt</span>`;
  }
  return `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">${formatSignedPointsFr(n)} pt</span>`;
}

export function updateSwitchVisual(toggleEl, knobEl, isOn, activeBgClass = 'bg-teal-600') {
  const active = Boolean(isOn);
  if (toggleEl) {
    toggleEl.setAttribute('aria-checked', String(active));
    toggleEl.classList.toggle(activeBgClass, active);
    toggleEl.classList.toggle('bg-slate-300', !active);
  }
  if (knobEl) {
    knobEl.classList.toggle('translate-x-6', active);
    knobEl.classList.toggle('translate-x-1', !active);
  }
}

export function renderCompetenciesConfigList(
  containerEl,
  competencies,
  isSubgroup,
  splitSummaryEl,
  options = {}
) {
  const readOnly = Boolean(options.readOnly);
  const editable = !readOnly && Boolean(options.editable);
  const totalCoef = competencies.reduce((acc, c) => acc + (Number(c.coef) || 0), 0);

  if (isSubgroup && splitSummaryEl) {
    const split = getScopeSplit(competencies);
    splitSummaryEl.textContent = `Collectif ${split.collectivePct}% • Individuel ${split.individualPct}%`;
    splitSummaryEl.classList.remove('hidden');
  } else if (splitSummaryEl) {
    splitSummaryEl.classList.add('hidden');
  }

  containerEl.innerHTML = competencies
    .map((comp, idx) => {
      const pct = totalCoef > 0 ? Math.round(((Number(comp.coef) || 0) / totalCoef) * 100) : 0;
      const isCollective = comp.scope === COMPETENCY_SCOPES.COLLECTIVE;
      const scopeToggle = isSubgroup
        ? readOnly
          ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
              isCollective
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-teal-50 text-teal-700 border-teal-200'
            }">${isCollective ? 'Collectif' : 'Individuel'}</span>`
          : `
          <div class="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              data-comp-scope-idx="${idx}"
              data-comp-scope-val="collective"
              class="px-2 py-1 rounded-md text-[11px] font-bold transition ${
                isCollective
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }"
            >
              Collectif
            </button>
            <button
              type="button"
              data-comp-scope-idx="${idx}"
              data-comp-scope-val="individual"
              class="px-2 py-1 rounded-md text-[11px] font-bold transition ${
                !isCollective
                  ? 'bg-teal-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }"
            >
              Individuel
            </button>
          </div>
        `
        : '';

      const nameBlock = editable
        ? `<input
            type="text"
            data-comp-name-idx="${idx}"
            value="${escapeHtml(comp.name)}"
            placeholder="Intitulé de la compétence..."
            class="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />`
        : `<div class="font-bold text-xs sm:text-sm text-slate-900 break-words">${escapeHtml(comp.name)}</div>`;

      const deleteBtn =
        editable && competencies.length > 1
          ? `<button
              type="button"
              data-comp-del-idx="${idx}"
              title="Supprimer cette compétence"
              class="w-8 h-8 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 flex items-center justify-center ml-1"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
              </svg>
            </button>`
          : '';

      const coefControls = readOnly
        ? `<div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
            <span class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-extrabold text-slate-800">
              Coeff ${formatScoreFr(comp.coef)}
            </span>
          </div>`
        : `<div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
            <span class="text-xs font-semibold text-slate-500 mr-1">Coeff</span>
            <button
              type="button"
              data-comp-coef-delta="-0.5"
              data-comp-coef-idx="${idx}"
              class="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-extrabold text-slate-700"
            >
              −
            </button>
            <span class="w-10 text-center font-extrabold text-sm text-slate-900">${formatScoreFr(comp.coef)}</span>
            <button
              type="button"
              data-comp-coef-delta="0.5"
              data-comp-coef-idx="${idx}"
              class="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-extrabold text-slate-700"
            >
              +
            </button>
            ${deleteBtn}
          </div>`;

      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="min-w-0 flex-1 space-y-1.5">
            ${nameBlock}
            <div class="flex flex-wrap items-center gap-2">
              ${scopeToggle}
              <span class="text-[11px] font-semibold text-slate-500">Poids : ${pct}%</span>
            </div>
          </div>

          ${coefControls}
        </div>
      `;
    })
    .join('');
}
