import { buildCeoRows, filterCeoRows, ceoSelection, assertCeoUnchanged, ceoConfirmation } from "./admin/ceo-inbox-core.js?v=2.9.7";
import { renderCeoInbox } from "./admin/ceo-inbox-ui.js?v=2.9.30";
import { fetchAllPages } from "./reports/report-source.js?v=2.9.6";
import { mountLegacyScoreEditor } from "./review/legacy-score-ui.js?v=2.9.22";
import { getScoreCommittee, committeeConfirmation } from "./review/committee-ui.js?v=2.9.22";
import { hasLegacyScore } from "./review/legacy-score-policy.js?v=2.9.5";
import { mountPaidLegacyEditor } from "./review/paid-legacy-ui.js?v=2.9.4";
import { reviewAwardPreview } from "./review/award-policy.js?v=2.9.1";
import { createAdminWorkspace } from "./admin/workspace-ui.js?v=2.9.8";
import { readWorkspaceFilters, proposalYear, currentKoreaYear, workspaceRoute, scopeSubmissionCandidates } from "./admin/workspace-core.js?v=2.9.5";
import { thirdReviewDecision, hasThirdReview, isLegacyCountCandidate, validateThirdReview, isLegacyOutcomeReview } from "./review/third-review-policy.js?v=2.9.3";
import { mountEmployeePicker } from "./ui/employee-picker.js?v=2.7.7";
import { ONE_OFF_NUMBER, validateOneOffEvaluation } from "./oneoff/q26043-core.js?v=2.8.0";
import { validateAdminScoreCorrection, adminScoreFlowLabel } from "./admin/score-correction-core.js?v=2.8.7";
import { createQuestionSearch } from "./search/question-ui.js?v=2.9.6";
import { createOperationsUI } from "./operations/operations-ui.js?v=2.9.17";
import { createPerformancePage } from './reports/performance-ui.js?v=2.9.17';
import { buildPersonPerformance } from './reports/person-report.js?v=2.9.23';
import { rankProposalScores, proposalRankLabel } from './reports/proposal-score-rank.js?v=2.9.24';
import { loadQuestionData } from './search/question-source.js?v=2.9.6';
import { mountProposalDraft, localUnsubmittedDrafts } from './editor/proposal-draft.js?v=2.9.25';
import { createSubmissionGate, isCurrentDetail } from './reliability/submission.js?v=2.9.17';
import { createWorkflowProgress } from './ui/workflow-progress.js?v=2.9.19';
import {isBelowStandardClosed,isProcessingProposal,processingGroup,processingLabel,PROCESSING_LABELS} from './review/pending-policy.js?v=2.9.20';
import { createProposalHistory } from './admin/proposal-history.js?v=2.9.17';
import { createCeoRecall } from './admin/ceo-recall.js?v=2.9.17';
import { installEvaluationGuide } from './ui/evaluation-guide.js?v=2.9.15';
import { dashboardTopPeople } from "./reports/dashboard-top-person.js?v=2.9.6";
import {
  calculateAward,
  currentYearProposalCount,
  dashboardBreakdown,
  dashboardDepartmentMonthly,
  normalizeDepartmentName,
  dashboardHighlights,
  dashboardMetrics,
  departmentGoalProgress,
  effectAnalysis,
  findSimilarProposals,
  operationalMetrics,
  topProposals,
  filterProposals,
  selectThirdReviewReady,
  formatCurrency,
  formatDate,
  IMPLEMENTATION_STATUSES,
  normalizeImplementationDetails,
  PAYMENT_STATUSES,
  REVIEW_RESULTS,
  resolveApprovalPermission,
  toProposalCsv,
  WORKFLOW_STATUSES,
} from "./core.js?v=2.9.15";
import { createStore } from "./services/store.js?v=2.9.30";
import {
  appendImageFiles,
  createImageSelection,
  getNewFiles,
  getRetainedImages,
  MAX_IMAGES_PER_SECTION,
  removeSelectedImage,
  totalSelectedImages,
} from "./image-manager.js?v=2.3.11";

let ceoReviewRows = [];
const FIRST_EVALUATION_MIN_PASS = 50;

const RICH_TEXT_ALLOWED_TAGS = new Set(["P","DIV","BR","STRONG","B","EM","I","U","UL","OL","LI","TABLE","THEAD","TBODY","TFOOT","TR","TD","TH","CAPTION","SPAN"]);
const RICH_TEXT_DROP_TAGS = new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","FORM","INPUT","BUTTON","SELECT","TEXTAREA","SVG","MATH"]);
const RICH_TEXT_ALLOWED_STYLES = new Set(["font-size","text-align","line-height","padding","width","min-width","height","background-color","margin-left","margin-right"]);

function sanitizeRichStyle(value = "") {
  const safe = [];
  String(value || "").split(";").forEach((part) => {
    const idx = part.indexOf(":");
    if (idx < 0) return;
    const prop = part.slice(0, idx).trim().toLowerCase();
    let val = part.slice(idx + 1).trim();
    if (!RICH_TEXT_ALLOWED_STYLES.has(prop)) return;
    if (/url\s*\(|expression\s*\(|javascript:/i.test(val)) return;
    if (prop === "font-size" && !/^(?:[8-9]|1[0-9]|2[0-9]|3[0-6])px$/.test(val)) return;
    if (prop === "text-align" && !/^(left|center|right|justify)$/.test(val)) return;
    if (prop === "line-height" && !/^(1|1\.[0-9]|2(?:\.0)?)$/.test(val)) return;
    if (prop === "padding" && !/^(?:[0-9]|1[0-9]|2[0-4])px$/.test(val)) return;
    if (["width","min-width","height"].includes(prop) && !/^(?:[2-9][0-9]|[1-9][0-9]{2}|1[0-2][0-9]{2})px$/.test(val) && !(prop === "width" && /^(?:auto|[1-9][0-9]?%|100%)$/.test(val))) return;
    if (["margin-left","margin-right"].includes(prop) && !/^(?:auto|0|(?:[0-9]|[1-9][0-9]|[1-4][0-9]{2})px)$/.test(val)) return;
    if (prop === "background-color" && !/^(#[0-9a-f]{3,8}|rgb\([^)]{1,40}\)|rgba\([^)]{1,50}\)|transparent)$/i.test(val)) return;
    safe.push(`${prop}:${val}`);
  });
  return safe.join(";");
}

function sanitizeRichTextHtml(value = "") {
  const source = String(value ?? "");
  if (!source.trim()) return "";
  if (!/<[a-z][\s\S]*>/i.test(source)) {
    return source.split(/\n{2,}/).map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`).join("");
  }
  const template = document.createElement("template");
  template.innerHTML = source;
  const cleanNode = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toUpperCase();
        if (RICH_TEXT_DROP_TAGS.has(tag)) {
          child.remove();
          continue;
        }
        if (!RICH_TEXT_ALLOWED_TAGS.has(tag)) {
          const frag = document.createDocumentFragment();
          while (child.firstChild) frag.appendChild(child.firstChild);
          child.replaceWith(frag);
          cleanNode(node);
          continue;
        }
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          const allowedCellAttr = ["colspan", "rowspan", "scope"].includes(name) && ["TD","TH"].includes(tag);
          const allowedStyle = name === "style" && ["P","DIV","SPAN","LI","TABLE","TR","TD","TH"].includes(tag);
          if (allowedStyle) {
            const cleaned = sanitizeRichStyle(attr.value);
            if (cleaned) child.setAttribute("style", cleaned); else child.removeAttribute("style");
          } else if (!allowedCellAttr) child.removeAttribute(attr.name);
        }
        cleanNode(child);
      } else if (child.nodeType !== Node.TEXT_NODE) {
        child.remove();
      }
    }
  };
  cleanNode(template.content);
  return template.innerHTML;
}

function richTextPlainText(value = "") {
  const div = document.createElement("div");
  div.innerHTML = sanitizeRichTextHtml(value);
  return (div.textContent || "").replace(/\u00a0/g, " ").trim();
}

function renderRichText(value = "") {
  const html = sanitizeRichTextHtml(value);
  return `<div class="rich-text-display">${html || '<p class="rich-text-empty">-</p>'}</div>`;
}

// V2.6.7: compact, task-based editor menus. Values stay in the existing HTML fields.
function parseTableDimensions(rowsValue, colsValue) {
  const valid = (value) => (typeof value === "string" || typeof value === "number") && String(value).trim() !== "" && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 20;
  if (!valid(rowsValue) || !valid(colsValue)) throw new Error("행과 열은 각각 1~20 사이의 정수로 입력하세요.");
  return { rows: Number(rowsValue), cols: Number(colsValue) };
}

function richIcon(name) {
  const paths = {
    text: '<path d="M4 5h16M12 5v14M8 19h8"/>',
    paragraph: '<path d="M4 5h16M4 10h12M4 15h16M4 20h9"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/>',
    expand: '<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
  };
  return `<svg class="rich-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.table}</svg>`;
}

function richMenuToggle(id, kind, label, icon = kind, hidden = false) {
  return `<button type="button" class="rich-menu-trigger" data-rich-menu-toggle="${kind}" data-rich-target="${id}" aria-haspopup="dialog" aria-expanded="false" aria-controls="${id}-${kind}-menu" ${hidden ? "hidden" : ""}>${richIcon(icon)}<span>${label}</span>${richIcon("chevron")}</button>`;
}

function richMenuHeading(title, subtitle = "") {
  return `<div class="rich-menu-heading"><div><strong>${title}</strong>${subtitle ? `<small>${subtitle}</small>` : ""}</div><button type="button" class="rich-menu-close" data-rich-menu-close aria-label="편집 메뉴 닫기">×</button></div>`;
}

function tablePickerMarkup(id) {
  const safeId = escapeHtml(id);
  return `<button type="button" class="rich-menu-trigger" data-rich-menu-toggle="insert" data-rich-table-picker-toggle data-rich-target="${safeId}" aria-haspopup="dialog" aria-expanded="false" aria-controls="${safeId}-table-picker"><svg class="rich-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/></svg><span>표 삽입</span><span class="rich-caret" aria-hidden="true">▾</span></button>
    <div id="${safeId}-table-picker" class="rich-popover rich-table-picker" data-rich-popover data-rich-table-picker data-rich-target="${safeId}" role="dialog" aria-label="표 삽입 설정" hidden>
      <div class="rich-menu-heading"><div><strong>표 삽입</strong><small>격자에서 원하는 크기를 골라 클릭하세요.</small></div><button type="button" class="rich-menu-close" data-rich-menu-close aria-label="표 삽입 닫기" disabled>×</button></div>
      <div class="rich-grid-caption"><strong data-rich-table-preview aria-live="polite">3행 × 3열</strong><span>최대 20행 × 20열</span></div>
      <div class="rich-picker-grid" role="group" aria-label="빠른 크기 선택. 방향키로 이동하고 Enter로 삽입">
        ${Array.from({ length: 8 }, (_, r) => Array.from({ length: 10 }, (_, c) => `<button type="button" class="rich-picker-cell" data-rich-table-cell data-row="${r + 1}" data-col="${c + 1}" tabindex="${r === 2 && c === 2 ? "0" : "-1"}" aria-label="${r + 1}행 ${c + 1}열 표 삽입" disabled></button>`).join("")).join("")}
      </div>
      <div class="rich-menu-section"><h4>크기 직접 입력</h4><div class="rich-size-fields">
        <label>행 <span class="rich-unit-input"><input type="number" data-rich-table-size="rows" min="1" max="20" step="1" value="3" inputmode="numeric" aria-label="표 행 수" disabled><span>행</span></span></label>
        <span class="rich-size-times" aria-hidden="true">×</span>
        <label>열 <span class="rich-unit-input"><input type="number" data-rich-table-size="cols" min="1" max="20" step="1" value="3" inputmode="numeric" aria-label="표 열 수" disabled><span>열</span></span></label>
      </div><p class="rich-menu-error" data-rich-table-error role="status" hidden></p></div>
      <button type="button" class="rich-menu-primary" data-rich-table-confirm disabled>3행 × 3열 표 삽입</button>
    </div>`;
}

function richEditorMarkup({ id, name, value = "", placeholder = "" }) {
  const safe = sanitizeRichTextHtml(value);
  const title = ({current_problem:"현재 문제점", improvement_plan:"개선방안", expected_effect:"기대효과"})[name] || "본문";
  const cmd = (command, text, shortcut = "") => `<button type="button" class="rich-menu-option" data-rich-command="${command}" data-rich-target="${id}" aria-label="${text.replace(/<[^>]+>/g, "")}" title="${shortcut || text.replace(/<[^>]+>/g, "")}" disabled>${text}</button>`;
  const action = (actionName, label, dangerous = false) => `<button type="button" class="rich-menu-option${dangerous ? " is-danger" : ""}" data-rich-table-action="${actionName}" data-rich-target="${id}" disabled>${label}</button>`;
  return `<div class="rich-editor-shell" data-rich-shell="${id}">
      <div class="rich-expanded-heading"><strong>${title} 편집</strong><span>내용은 작성란에 반영됩니다. 완료 후 제안서를 저장하세요.</span></div>
      <div class="rich-editor-toolbar" role="toolbar" aria-label="${title} 편집 도구" data-rich-toolbar-for="${id}">
        <div class="rich-primary-tools">
          ${richMenuToggle(id, "text", "글자")}
          ${richMenuToggle(id, "paragraph", "문단")}
          ${tablePickerMarkup(id)}
          ${richMenuToggle(id, "table", "표 편집", "table", true)}
        </div>
        <button type="button" class="rich-expand-button" data-rich-expand="${id}" aria-pressed="false" title="넓은 화면에서 편집">${richIcon("expand")}<span>크게 보기</span></button>
        <div id="${id}-text-menu" class="rich-popover" data-rich-popover data-rich-target="${id}" role="dialog" aria-label="글자 서식" hidden>
          ${richMenuHeading("글자 서식", "선택한 글자에 적용합니다.")}
          <div class="rich-menu-section"><label class="rich-setting-row">글자 크기<select data-rich-format="font-size" data-rich-target="${id}" aria-label="글자 크기" disabled><option value="">크기 선택</option>${[10,12,14,16,18,20,24,28,32].map(n=>`<option value="${n}">${n}px</option>`).join("")}</select></label></div>
          <div class="rich-menu-section"><h4>글자 강조</h4><div class="rich-options three">${cmd("bold", "<b>굵게</b>", "Ctrl+B")}${cmd("italic", "<i>기울임</i>", "Ctrl+I")}${cmd("underline", "<u>밑줄</u>", "Ctrl+U")}</div></div>
          <p class="rich-menu-note">글자를 드래그해 선택한 뒤 서식을 바꾸세요.<br>글자 크기는 선택이 없으면 현재 문단에 적용됩니다.</p>
        </div>
        <div id="${id}-paragraph-menu" class="rich-popover" data-rich-popover data-rich-target="${id}" role="dialog" aria-label="문단 정렬과 간격" hidden>
          ${richMenuHeading("문단", "커서가 있는 문단 또는 선택한 문단에 적용")}
          <div class="rich-menu-section"><h4>글자 정렬</h4><div class="rich-options three">${cmd("justifyLeft", "왼쪽")}${cmd("justifyCenter", "가운데")}${cmd("justifyRight", "오른쪽")}</div></div>
          <div class="rich-menu-section"><label class="rich-setting-row">줄 간격<select data-rich-format="line-height" data-rich-target="${id}" aria-label="줄 간격" disabled><option value="">간격 선택</option>${[1,1.2,1.4,1.6,1.8,2].map(n=>`<option value="${n}">${Math.round(n*100)}%</option>`).join("")}</select></label></div>
          <div class="rich-menu-section"><h4>목록</h4><div class="rich-options two">${cmd("insertUnorderedList", "• 글머리 목록")}${cmd("insertOrderedList", "1. 번호 목록")}</div></div>
        </div>
        <div id="${id}-table-menu" class="rich-popover rich-table-menu" data-rich-popover data-rich-target="${id}" role="dialog" aria-label="표 편집" hidden>
          ${richMenuHeading("표 편집", "표 안의 셀을 클릭하면 이 메뉴가 나타납니다.")}
          <div class="rich-cell-context" data-rich-cell-context>표 안의 셀을 선택하세요.</div>
          <div class="rich-menu-section"><h4>행·열 추가 및 삭제</h4><div class="rich-options two">${action("row-add", "아래 행 추가")}${action("col-add", "오른쪽 열 추가")}${action("row-delete", "선택 행 삭제", true)}${action("col-delete", "선택 열 삭제", true)}</div></div>
          <div class="rich-menu-section"><h4>선택한 열 이동</h4><div class="rich-options two">${action("col-move-left", "← 왼쪽으로 이동")}${action("col-move-right", "오른쪽으로 이동 →")}</div></div>
          <div class="rich-menu-section"><h4>크기와 여백</h4>
            <label class="rich-setting-row">선택한 열 너비<span class="rich-step-controls">${action("col-narrow", "− 좁게")}${action("col-wide", "+ 넓게")}</span></label>
            <label class="rich-setting-row">선택한 행 높이<select data-rich-table-format="row-height" data-rich-target="${id}" aria-label="선택한 행 높이" disabled><option value="auto">자동</option>${[28,36,44,56,72].map(n=>`<option value="${n}">${n}px</option>`).join("")}</select></label>
            <label class="rich-setting-row">표 전체 셀 여백<select data-rich-table-format="padding" data-rich-target="${id}" aria-label="표 전체 셀 여백" disabled><option value="">현재 설정</option><option value="4">좁게 · 4px</option><option value="8">보통 · 8px</option><option value="12">넓게 · 12px</option><option value="16">아주 넓게 · 16px</option></select></label>
          </div>
          <div class="rich-menu-section"><h4>표 전체 배치</h4>
            <label class="rich-setting-row">표 너비<select data-rich-table-format="table-width" data-rich-target="${id}" aria-label="표 너비" disabled><option value="100%">본문 전체 · 100%</option><option value="80%">본문의 80%</option><option value="60%">본문의 60%</option><option value="auto">내용에 맞춤</option></select></label>
            <label class="rich-setting-row">표 위치<select data-rich-table-format="table-align" data-rich-target="${id}" aria-label="표 위치" disabled><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select></label>
            <p class="rich-menu-note">표 너비가 본문보다 작을 때 좌우 이동이 보입니다.</p>
          </div>
        </div>
      </div>
      <div id="${id}" class="rich-text-editor" contenteditable="true" tabindex="0" role="textbox" aria-label="${title}" aria-multiline="true" data-rich-field="${name}" data-placeholder="${escapeHtml(placeholder)}">${safe}</div>
      <div class="rich-editor-footer"><span data-rich-context>본문 편집</span><span>Excel 표 붙여넣기 · Ctrl+V</span></div>
      <textarea name="${name}" class="rich-text-storage" hidden>${escapeHtml(safe)}</textarea>
    </div>`;
}

function syncRichEditor(editor) {
  if (!editor) return;
  const form = editor.closest("form");
  const name = editor.dataset.richField;
  const storage = form?.querySelector(`textarea.rich-text-storage[name="${name}"]`);
  if (!storage) return;
  storage.value = sanitizeRichTextHtml(editor.innerHTML);
}

function syncAllRichEditors(form) {
  $$(".rich-text-editor", form).forEach(syncRichEditor);
}

const richSelectionRanges = new WeakMap();
let activeRichPopover = null;
let expandedRichEditor = null;

function focusRichControl(element) {
  if (!element) return;
  // Cancel a pending smooth focus/scroll animation before opening a fixed menu.
  const x = window.scrollX, y = window.scrollY;
  window.scrollTo({ left:x, top:y, behavior:"instant" });
  element.focus({ preventScroll:true });
  window.scrollTo({ left:x, top:y, behavior:"instant" });
}

function rememberRichSelection(editor) {
  const selection = window.getSelection();
  if (!editor || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (editor.contains(range.commonAncestorContainer)) richSelectionRanges.set(editor, range.cloneRange());
}

function restoreRichSelection(editor) {
  if (!editor) return false;
  let range = richSelectionRanges.get(editor);
  if (!range || !editor.contains(range.commonAncestorContainer)) {
    range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
  }
  focusRichControl(editor);
  const selection = window.getSelection();
  selection.removeAllRanges(); selection.addRange(range);
  return true;
}

function closestRichCell(editor) {
  if (!editor) return null;
  const selection = window.getSelection();
  let node = selection?.anchorNode;
  if (!node || !editor.contains(node)) node = richSelectionRanges.get(editor)?.startContainer;
  if (node?.nodeType === Node.TEXT_NODE) node = node.parentElement;
  const cell = node?.closest?.("td,th");
  return cell && editor.contains(cell) ? cell : null;
}

function updateRichContext(editor) {
  if (!editor?.isConnected) return;
  const shell = editor.closest(".rich-editor-shell");
  const cell = closestRichCell(editor);
  const toggle = shell?.querySelector('[data-rich-menu-toggle="table"]');
  if (toggle) toggle.hidden = !cell;
  const context = cell ? `표 ${cell.parentElement.rowIndex + 1}행 · ${cell.cellIndex + 1}열 선택` : "본문 편집";
  const footer = shell?.querySelector("[data-rich-context]"); if (footer) footer.textContent = context;
  const tableContext = shell?.querySelector("[data-rich-cell-context]"); if (tableContext) tableContext.textContent = context;
  shell?.querySelectorAll("[data-rich-command]").forEach(button => {
    let pressed = false;
    try { pressed = document.queryCommandState(button.dataset.richCommand); } catch { /* Unsupported command state is not a write failure. */ }
    button.classList.toggle("is-active", pressed); button.setAttribute("aria-pressed", String(pressed));
  });
}

function closeRichPopover(returnFocus = false) {
  if (!activeRichPopover) return;
  const { panel, trigger } = activeRichPopover;
  panel.hidden = true;
  panel.querySelectorAll("input,select,button").forEach(control => { control.disabled = true; });
  trigger.setAttribute("aria-expanded", "false");
  activeRichPopover = null;
  if (returnFocus && trigger.isConnected) focusRichControl(trigger);
}

function positionRichPopover() {
  if (!activeRichPopover) return;
  const { panel, trigger } = activeRichPopover;
  if (!trigger.isConnected || trigger.hidden) { closeRichPopover(); return; }
  const rect = trigger.getBoundingClientRect();
  const viewport = window.innerWidth;
  const width = Math.min(panel.classList.contains("rich-table-menu") ? 340 : 316, viewport - 16);
  panel.style.width = `${width}px`;
  panel.style.left = `${Math.max(8, Math.min(rect.left, viewport - width - 8))}px`;
  panel.style.top = `${rect.bottom + 8}px`;
  panel.style.maxHeight = `${Math.max(100, window.innerHeight - rect.bottom - 20)}px`;
}

function paintTablePicker(panel, rows, cols) {
  panel.querySelector("[data-rich-table-preview]").textContent = `${rows}행 × ${cols}열`;
  panel.querySelectorAll("[data-rich-table-cell]").forEach(cell => {
    const selected = Number(cell.dataset.row) <= rows && Number(cell.dataset.col) <= cols;
    cell.classList.toggle("is-selected", selected);
  });
}

function validateTablePicker(panel) {
  const error = panel.querySelector("[data-rich-table-error]");
  const confirm = panel.querySelector("[data-rich-table-confirm]");
  try {
    const size = parseTableDimensions(panel.querySelector('[data-rich-table-size="rows"]').value, panel.querySelector('[data-rich-table-size="cols"]').value);
    paintTablePicker(panel, size.rows, size.cols);
    error.hidden = true; error.textContent = "";
    confirm.disabled = false; confirm.textContent = `${size.rows}행 × ${size.cols}열 표 삽입`;
    return size;
  } catch (err) {
    error.hidden = false; error.textContent = err.message;
    confirm.disabled = true; confirm.textContent = "표 삽입";
    return null;
  }
}

function openRichPopover(trigger) {
  const editor = document.getElementById(trigger.dataset.richTarget);
  if (!editor || trigger.hidden) return;
  if (activeRichPopover?.trigger === trigger) { closeRichPopover(true); return; }
  rememberRichSelection(editor);
  closeRichPopover();
  const panel = document.getElementById(trigger.getAttribute("aria-controls"));
  if (!panel) return;
  // Keep the picker below its trigger even when opening close to the viewport bottom.
  if (window.innerHeight - trigger.getBoundingClientRect().bottom < 300) trigger.scrollIntoView({ block: "center", behavior: "instant" });
  panel.hidden = false;
  panel.querySelectorAll("input,select,button").forEach(control => { control.disabled = false; });
  activeRichPopover = { editor, panel, trigger };
  trigger.setAttribute("aria-expanded", "true");
  if (panel.hasAttribute("data-rich-table-picker")) validateTablePicker(panel);
  const cell = closestRichCell(editor);
  if (cell && panel.id.endsWith("-table-menu")) {
    const table = cell.closest("table");
    panel.querySelector('[data-rich-table-format="row-height"]').value = parseInt(cell.parentElement.style.height, 10) || "auto";
    panel.querySelector('[data-rich-table-format="padding"]').value = parseInt(cell.style.padding, 10) || "";
    panel.querySelector('[data-rich-table-format="table-width"]').value = table.style.width || "100%";
    panel.querySelector('[data-rich-table-format="table-align"]').value = table.style.marginLeft === "auto" ? (table.style.marginRight === "auto" ? "center" : "right") : "left";
  }
  positionRichPopover();
  const initial = panel.querySelector('[data-rich-table-cell][tabindex="0"]') || panel.querySelector('select,input,button:not([data-rich-menu-close])');
  focusRichControl(initial);
}

function insertHtmlAtCursor(html) { document.execCommand("insertHTML", false, html); }
function tsvToTableHtml(text) {
  const rows = String(text || "").replace(/\r/g, "").split("\n").filter((row) => row.length);
  if (!rows.length || !rows.some((row) => row.includes("\t"))) return "";
  return `<table><tbody>${rows.map((row) => `<tr>${row.split("\t").map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table><p><br></p>`;
}
function buildTableHtml(rows, cols) {
  const size = parseTableDimensions(rows, cols);
  const headerNames = ["구분", "내용", "비고"];
  const header = `<tr>${Array.from({ length: size.cols }, (_, index) => `<th>${escapeHtml(headerNames[index] || `열 ${index + 1}`)}</th>`).join("")}</tr>`;
  const body = Array.from({ length: size.rows - 1 }, () => `<tr>${Array.from({ length: size.cols }, () => '<td><br></td>').join("")}</tr>`).join("");
  return `<table><tbody>${header}${body}</tbody></table><p><br></p>`;
}
function insertChosenTable(editor, rows, cols) {
  const size = parseTableDimensions(rows, cols);
  closeRichPopover(); restoreRichSelection(editor);
  insertHtmlAtCursor(buildTableHtml(size.rows, size.cols));
  rememberRichSelection(editor); syncRichEditor(editor); updateRichContext(editor);
  showToast(`${size.rows}행 × ${size.cols}열 표를 삽입했습니다.`);
}

function selectedRichTextNodes(editor, range) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.length || !range.intersectsNode(node)) continue;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.data.length;
    if (end > start) nodes.push({ node, start, end });
  }
  return nodes;
}

function applyStyleToSelection(editor, property, value) {
  restoreRichSelection(editor);
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  const nearestBlock = (node) => {
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const block = element?.closest?.("p,li,td,th,div");
    return block && block !== editor && editor.contains(block) ? block : null;
  };
  if (property !== "fontSize" || range.collapsed) {
    const nodes = range.collapsed ? [] : selectedRichTextNodes(editor, range);
    let blocks = [...new Set(nodes.map(({ node }) => nearestBlock(node)).filter(Boolean))];
    if (!blocks.length) blocks = [nearestBlock(range.startContainer)].filter(Boolean);
    if (!blocks.length) {
      // Never style only the contenteditable root: it is not part of saved HTML.
      const block = document.createElement("div");
      while (editor.firstChild) block.appendChild(editor.firstChild);
      if (!block.firstChild) block.innerHTML = "<br>";
      editor.appendChild(block); blocks = [block];
      const caret = document.createRange(); caret.selectNodeContents(block); caret.collapse(false);
      selection.removeAllRanges(); selection.addRange(caret);
    }
    blocks.forEach(block => { block.style[property] = value; });
  } else {
    // Format text leaves, not a whole HTML range that may include table boundaries.
    const nodes = selectedRichTextNodes(editor, range);
    const spans = [];
    nodes.forEach(({ node, start, end }) => {
      const part = document.createRange(); part.setStart(node, start); part.setEnd(node, end);
      const span = document.createElement("span"); span.style[property] = value;
      part.surroundContents(span); spans.push(span);
    });
    if (spans.length) {
      const updated = document.createRange(); updated.setStartBefore(spans[0]); updated.setEndAfter(spans[spans.length - 1]);
      selection.removeAllRanges(); selection.addRange(updated);
    }
  }
  rememberRichSelection(editor); syncRichEditor(editor); updateRichContext(editor);
}

function focusRichCell(editor, cell) {
  if (!cell || !editor.contains(cell)) return;
  focusRichControl(editor);
  const range = document.createRange(); range.selectNodeContents(cell); range.collapse(true);
  const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  rememberRichSelection(editor);
}

function applyRichTableAction(editor, action) {
  restoreRichSelection(editor);
  const cell = closestRichCell(editor); if (!cell) throw new Error("먼저 수정할 표 셀을 클릭하세요.");
  const row = cell.parentElement; const table = cell.closest("table"); const cellIndex = cell.cellIndex;
  if ([...table.querySelectorAll("td,th")].some(c => c.colSpan > 1 || c.rowSpan > 1)) throw new Error("병합된 셀이 있는 표는 행·열 변경을 지원하지 않습니다. 원본에서 병합을 해제한 후 붙여넣어 주세요. 글자와 여백은 그대로 편집할 수 있습니다.");
  let nextCell = cell;
  if (action === "row-add") {
    const clone = row.cloneNode(true); Array.from(clone.cells).forEach(c => { c.innerHTML = "<br>"; }); row.after(clone);
  } else if (action === "row-delete") {
    if (table.rows.length <= 1) throw new Error("마지막 행은 삭제할 수 없습니다.");
    const nextRow = table.rows[row.rowIndex + 1] || table.rows[row.rowIndex - 1];
    nextCell = nextRow.cells[Math.min(cellIndex, nextRow.cells.length - 1)]; row.remove();
  } else if (action === "col-add") {
    Array.from(table.rows).forEach(r => {
      const ref = r.cells[cellIndex]; const n = document.createElement(ref?.tagName === "TH" ? "th" : "td");
      n.innerHTML = "<br>"; if (ref) ref.after(n); else r.appendChild(n);
    });
  } else if (action === "col-delete") {
    if (row.cells.length <= 1) throw new Error("마지막 열은 삭제할 수 없습니다.");
    nextCell = row.cells[cellIndex + 1] || row.cells[cellIndex - 1];
    Array.from(table.rows).forEach(r => r.cells[cellIndex]?.remove());
  } else if (action === "col-move-left" || action === "col-move-right") {
    const direction = action === "col-move-left" ? -1 : 1;
    const targetIndex = cellIndex + direction;
    if (targetIndex < 0 || targetIndex >= row.cells.length) throw new Error(direction < 0 ? "이미 가장 왼쪽 열입니다." : "이미 가장 오른쪽 열입니다.");
    Array.from(table.rows).forEach(r => {
      const moving = r.cells[cellIndex]; const target = r.cells[targetIndex];
      if (moving && target) r.insertBefore(moving, direction < 0 ? target : target.nextSibling);
    });
  } else if (action === "col-wide" || action === "col-narrow") {
    const current = Math.max(60, parseInt(cell.style.width || getComputedStyle(cell).width, 10) || 120);
    const next = Math.min(1200, Math.max(60, current + (action === "col-wide" ? 30 : -30)));
    Array.from(table.rows).forEach(r => { if (r.cells[cellIndex]) { r.cells[cellIndex].style.width = `${next}px`; r.cells[cellIndex].style.minWidth = `${next}px`; } });
  }
  focusRichCell(editor, nextCell); syncRichEditor(editor); updateRichContext(editor);
}

function applyRichTableFormat(editor, type, rawValue) {
  restoreRichSelection(editor);
  const cell = closestRichCell(editor); if (!cell) throw new Error("먼저 수정할 표 셀을 클릭하세요.");
  const table = cell.closest("table");
  if (type === "padding" && [4,8,12,16].includes(Number(rawValue))) table.querySelectorAll("th,td").forEach(c => { c.style.padding = `${Number(rawValue)}px`; });
  if (type === "row-height") {
    if (rawValue === "auto") cell.parentElement.style.removeProperty("height");
    else if ([28,36,44,56,72].includes(Number(rawValue))) cell.parentElement.style.height = `${Number(rawValue)}px`;
  }
  if (type === "table-width" && ["100%", "80%", "60%", "auto"].includes(rawValue)) table.style.width = rawValue;
  if (type === "table-align") {
    if (rawValue === "left") { table.style.marginLeft = "0"; table.style.marginRight = "auto"; }
    if (rawValue === "center") { table.style.marginLeft = "auto"; table.style.marginRight = "auto"; }
    if (rawValue === "right") { table.style.marginLeft = "auto"; table.style.marginRight = "0"; }
  }
  rememberRichSelection(editor); syncRichEditor(editor); updateRichContext(editor);
}

function toggleRichExpanded(editor) {
  closeRichPopover();
  const shell = editor?.closest(".rich-editor-shell"); if (!shell) return;
  if (expandedRichEditor?.editor === editor) { closeRichExpanded(); return; }
  if (expandedRichEditor) closeRichExpanded();
  rememberRichSelection(editor);
  const placeholder = document.createElement("div");
  placeholder.style.height = `${shell.getBoundingClientRect().height}px`;
  shell.before(placeholder);
  const backdrop = document.createElement("div"); backdrop.className = "rich-focus-backdrop"; backdrop.setAttribute("aria-hidden", "true");
  document.body.appendChild(backdrop);
  expandedRichEditor = { editor, shell, placeholder, backdrop, scrollX:window.scrollX, scrollY:window.scrollY };
  document.body.classList.add("rich-focus-mode"); shell.classList.add("is-expanded");
  shell.setAttribute("role", "dialog"); shell.setAttribute("aria-modal", "true"); shell.setAttribute("aria-label", `${editor.getAttribute("aria-label")} 크게 편집`);
  const button = shell.querySelector("[data-rich-expand]"); button.setAttribute("aria-pressed", "true"); button.querySelector("span").textContent = "편집 마치기";
  restoreRichSelection(editor);
}

function closeRichExpanded() {
  if (!expandedRichEditor) return;
  closeRichPopover();
  const { shell, placeholder, backdrop, editor, scrollX, scrollY } = expandedRichEditor;
  syncRichEditor(editor); shell.classList.remove("is-expanded"); shell.removeAttribute("role"); shell.removeAttribute("aria-modal"); shell.removeAttribute("aria-label");
  placeholder.remove(); backdrop.remove(); document.body.classList.remove("rich-focus-mode");
  const button = shell.querySelector("[data-rich-expand]"); button.setAttribute("aria-pressed", "false"); button.querySelector("span").textContent = "크게 보기";
  expandedRichEditor = null; window.scrollTo({left:scrollX,top:scrollY,behavior:"instant"}); focusRichControl(button);
}

function handleRichClick(event) {
  const toggle = event.target.closest?.("[data-rich-menu-toggle]");
  if (toggle) { event.preventDefault(); openRichPopover(toggle); return true; }
  const close = event.target.closest?.("[data-rich-menu-close]");
  if (close) { event.preventDefault(); closeRichPopover(true); return true; }
  const expand = event.target.closest?.("[data-rich-expand]");
  if (expand) { event.preventDefault(); toggleRichExpanded(document.getElementById(expand.dataset.richExpand)); return true; }
  const grid = event.target.closest?.("[data-rich-table-cell]");
  if (grid && activeRichPopover) { event.preventDefault(); insertChosenTable(activeRichPopover.editor, grid.dataset.row, grid.dataset.col); return true; }
  const confirm = event.target.closest?.("[data-rich-table-confirm]");
  if (confirm && activeRichPopover) {
    event.preventDefault(); const size = validateTablePicker(activeRichPopover.panel);
    if (size) insertChosenTable(activeRichPopover.editor, size.rows, size.cols);
    return true;
  }
  return false;
}

function requiresFirstEvaluationRewrite(proposal) {
  // V2.5.3: 1차 평가는 50점 미만이면 저장 자체를 차단하므로 제안자 재작성 상태를 만들지 않습니다.
  return false;
}
import { buildPrintModel, PRINT_APPROVAL_ROLES } from "./print.js?v=2.3.15";

const store = createStore();
const state = {
  proposals: [],
  employees: [],
  approvalDepartments: [],
  departmentGoals: [],
  approvalSteps: [],
  approverAssignments: [],
  approvalInbox: [],
  approvalOverdueSummary: {},
  admin: null,
  loading: true,
  error: "",
  lastSavedAssignmentId: null,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const main = $("#app");
const toast = $("#toast");
installEvaluationGuide({root:document});
const performancePage = createPerformancePage({root:main, store, navigate:go, notify:(message,error)=>showToast(message,error?"error":"success")});
const questionSearch = createQuestionSearch({root:main, store});
const adminWorkspace = createAdminWorkspace({
  root:main,store,getState:()=>state,navigate:go,nav:()=>adminNav("proposals"),
  notify:message=>showToast(message),
  onRead:(rows,steps)=>{
    const previous = new Map(state.proposals.map(p=>[String(p.id),p]));
    state.proposals = rows.map(p=>({...previous.get(String(p.id)),...p}));
    if (Array.isArray(steps)) state.approvalSteps = steps;
  },
});


const operationsUI = createOperationsUI({root:main, repository:store.operations, getAdmin:()=>state.admin, adminHeader:()=>adminPageHeader("접수·공지 관리", "신규 접수 상태와 직원 공지를 한곳에서 관리합니다.", "operations"), notify:(message,error)=>showToast(message,error?"error":"success")});
let proposalDraft=null,personSourcePromise=null,personSourceData=null,detailGeneration=0;
const workflowProgress=createWorkflowProgress({root:main,store,getProposals:allKnownProposals,getAdmin:()=>state.admin,navigate:go});
const proposalHistory=createProposalHistory({root:main,store,getAdmin:()=>state.admin,navigate:go,header:adminPageHeader});
const ceoRecall=createCeoRecall({root:main,store,loadProposals:readCeoSnapshot,getAdmin:()=>state.admin,navigate:go,header:adminPageHeader,onSaved:refreshData});
const submissionGate=createSubmissionGate();
const submissionReceipts=new Map();

let authorPicker = null;
let formImageSelections = null;
const filePreviewUrls = new WeakMap();

const EVALUATION_CRITERIA = [
  { key:"originality", no:1, label:"독  창  성", weight:2, rows:[
    ["1. 상당히 독창적이며 착상도 좋다","8~10"],
    ["2. 다소 창의적이며 착상도 좋다","5~7"],
    ["3. 주지의 방법으로서 모방적이다","1~4"],
  ]},
  { key:"effort", no:2, label:"노  력  도", weight:2, rows:[
    ["1. 현저한 노력이 있다","8~10"],
    ["2. 상당한 노력이 있다","6~7"],
    ["3. 약간의 노력이 있다","3~5"],
    ["4. 노력, 연구가 보이지 않는다","1~2"],
  ]},
  { key:"feasibility", no:3, label:"실현성", weight:1, rows:[
    ["1. 제안대로 실시해도 좋다","8~10"],
    ["2. 30% 정도의 수정이 필요하다","6~7"],
    ["3. 50% 정도의 수정이 필요하다","3~5"],
    ["4. 제안대로 실시해서는 안된다","1~2"],
  ]},
  { key:"applicability", no:4, label:"응용범위", weight:1, rows:[
    ["1. 공장 전체에 확대 적용 가능하다.","8~10"],
    ["2. 타 부서 설비에 적용 가능하다.","5~7"],
    ["3. 응용범위가 제한적이다.","1~4"],
  ]},
  { key:"continuity", no:5, label:"지  속  성", weight:1, rows:[
    ["1. 지속적으로 사용이 가능하다.","8~10"],
    ["2. 사용 빈도가 적다.","5~7"],
    ["3. 한시적이다.(단발성)","1~4"],
  ]},
  { key:"tangible_effect", no:6, label:"유형효과", weight:3, rows:[
    ["1. 획기적인 것(실시효과 500만원 이상)","8~10"],
    ["2. 현저한 것(실시효과 500만원 미만)","5~7"],
    ["3. 다소 향상이 되는 것(실시효과 100만원 미만)","1~4"],
  ]},
];

function ensureEvaluationStyles() {
  if (document.querySelector('style[data-evaluation-style]')) return;
  const style = document.createElement("style");
  style.dataset.evaluationStyle = "true";
  style.textContent = `
    .proposal-evaluation-wrap{margin-top:12px;border:1px solid #cfd5df;border-radius:14px;overflow:hidden;background:#fff;min-width:0}.proposal-evaluation-scroll{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
    .proposal-evaluation-title{padding:16px 18px;text-align:center;background:#f8fafc;border-bottom:1px solid #cfd5df}.proposal-evaluation-title h3{margin:0;font-size:22px;letter-spacing:.08em}.proposal-evaluation-title p{margin:6px 0 0;color:#667085;font-size:12px}
    .proposal-evaluation-table{width:100%;min-width:760px;border-collapse:collapse;font-size:13px}.proposal-evaluation-table th,.proposal-evaluation-table td{border:1px solid #cfd5df;padding:8px 9px;vertical-align:middle}.proposal-evaluation-table thead th{background:#eef2f6;color:#1d2939;text-align:center;font-weight:800}.proposal-evaluation-table td.eval-no{width:42px;text-align:center;font-weight:800}.proposal-evaluation-table td.eval-label{width:100px;text-align:center;font-weight:800;white-space:pre}.proposal-evaluation-table td.eval-range{width:68px;text-align:center;font-weight:700}.proposal-evaluation-table td.eval-weight{width:64px;text-align:center;font-weight:800}.proposal-evaluation-table td.eval-score{width:92px;text-align:center;background:#fffdf5}.proposal-evaluation-table input.eval-input{width:62px;text-align:center;font-size:16px;font-weight:800;padding:8px;border:1px solid #98a2b3;border-radius:8px}.proposal-evaluation-table .eval-readonly{font-size:17px;font-weight:900;color:#10213b}.proposal-evaluation-table tfoot td{background:#f8fafc;font-weight:900;text-align:center}.proposal-evaluation-table tfoot .eval-total{font-size:22px;color:#b42318}
    .evaluation-lock-note{margin:10px 0 0;padding:10px 12px;border-radius:9px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:12px}.evaluation-ready-note{background:#ecfdf3;border-color:#a6f4c5;color:#067647}.evaluation-compare{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}.evaluation-compare>div{border:1px solid #e4e7ec;border-radius:12px;padding:12px;background:#fff}.evaluation-compare small{display:block;color:#667085}.evaluation-compare strong{font-size:20px;color:#10213b}
    .admin-first-evaluation-section{margin:22px 0;padding:18px;border:1px solid #d0d5dd;border-radius:14px;background:#fbfcfe}.admin-first-evaluation-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px}.admin-first-evaluation-actions .evaluation-lock-note{flex:1;margin:0}.evaluation-admin-state{display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap}.evaluation-admin-state.pending{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa}.evaluation-admin-state.done{background:#ecfdf3;color:#067647;border:1px solid #a6f4c5}.first-eval-criteria{margin:10px 0 0;padding:11px 13px;border-radius:10px;font-size:13px;font-weight:800}.first-eval-criteria.neutral{background:#f8fafc;border:1px solid #d0d5dd;color:#475467}.first-eval-criteria.fail{background:#fef3f2;border:1px solid #fecdca;color:#b42318}.first-eval-criteria.pass{background:#ecfdf3;border:1px solid #a6f4c5;color:#067647}.proposer-delete-button{border-color:#fda29b!important;color:#b42318!important}
    fieldset.evaluation-fieldset{border:0;padding:0;margin:0;min-width:0}fieldset.evaluation-fieldset:disabled{opacity:.58}
    @media(max-width:760px){.proposal-evaluation-wrap{border-radius:10px}.proposal-evaluation-title{padding:13px 14px}.proposal-evaluation-title h3{font-size:18px}.proposal-evaluation-table{font-size:11px;min-width:720px}.proposal-evaluation-table th,.proposal-evaluation-table td{padding:6px 5px}.proposal-evaluation-table td.eval-label{width:74px}.evaluation-compare{grid-template-columns:1fr}}
  `;
  document.head.append(style);
}

function evaluationValue(values, key) {
  const n = Number(values?.[key]);
  return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : "";
}

function validateFirstSelfEvaluationValues(values = {}) {
  for (const item of EVALUATION_CRITERIA) {
    const value = Number(values?.[item.key]);
    if (!Number.isInteger(value) || value < 1 || value > 10) {
      throw new Error(`${item.label.replaceAll(" ", "")} 점수는 1~10점만 입력할 수 있습니다.`);
    }
  }
  const total = calculateEvaluationTotal(values);
  if (total < FIRST_EVALUATION_MIN_PASS) {
    throw new Error(`1차 자기평가 총점이 ${total}점입니다. 기준미달입니다. 50점 이상이어야 제안을 등록할 수 있습니다.`);
  }
  return total;
}

function calculateEvaluationTotal(values = {}) {
  return EVALUATION_CRITERIA.reduce((sum, item) => {
    const v = Number(values?.[item.key]);
    return sum + (Number.isFinite(v) ? v * item.weight : 0);
  }, 0);
}

function firstEvaluationCriteriaMarkup(values = {}, totalOverride = null) {
  const scores = EVALUATION_CRITERIA.map((item) => evaluationValue(values, item.key));
  const complete = scores.every((value) => value !== "");
  const total = totalOverride == null ? calculateEvaluationTotal(values) : Number(totalOverride);
  if (!complete && totalOverride == null) return `<div class="first-eval-criteria neutral" data-first-eval-criteria>1차 평가 통과기준은 50점 이상입니다.</div>`;
  if (Number(total) < FIRST_EVALUATION_MIN_PASS) return `<div class="first-eval-criteria fail" data-first-eval-criteria>현재 ${Number(total)}점 · 기준미달입니다. 1차 평가 통과기준은 50점 이상입니다.</div>`;
  return `<div class="first-eval-criteria pass" data-first-eval-criteria>현재 ${Number(total)}점 · 1차 평가 기준을 충족했습니다.</div>`;
}

function canProposerDeleteProposal(proposal, approvals = []) {
  if (!proposal || proposal.locked || proposal.status !== "접수" || proposal.review_result !== "미심사") return false;
  const stepMap = new Map((state.approvalSteps || []).map((step) => [String(step.id), step]));
  return !(approvals || []).some((record) => {
    const step = stepMap.get(String(record.step_id));
    if (step?.auto_author === true) return false;
    return record?.acted_at || (record?.status && record.status !== "대기");
  });
}

function rejectedApprovalInfo(approvals = []) {
  const stepMap = new Map((state.approvalSteps || []).map((step) => [String(step.id), step]));
  const rejected = (approvals || [])
    .map((record) => ({ record, step: stepMap.get(String(record.step_id)) }))
    .filter(({ record, step }) => step?.auto_author !== true && record?.status === "반려")
    .sort((a, b) => Number(a.step?.step_order || 999) - Number(b.step?.step_order || 999));
  return rejected[0] || null;
}

function renderEvaluationTable(prefix, values = {}, { readOnly = false, title = "제안 평가표", subtitle = "", savedTotal } = {}) {
  // Stored stages display the saved total; missing legacy item values are never invented.
  const total = readOnly && savedTotal !== undefined
    ? (savedTotal !== null && Number.isFinite(Number(savedTotal)) ? Number(savedTotal) : "-")
    : calculateEvaluationTotal(values);
  const body = EVALUATION_CRITERIA.map((item) => item.rows.map((row, index) => `
    <tr>
      ${index === 0 ? `<td class="eval-no" rowspan="${item.rows.length}">${item.no}</td><td class="eval-label" rowspan="${item.rows.length}">${escapeHtml(item.label)}</td>` : ""}
      <td>${escapeHtml(row[0])}</td>
      <td class="eval-range">${escapeHtml(row[1])}</td>
      ${index === 0 ? `<td class="eval-weight" rowspan="${item.rows.length}">${item.weight}</td><td class="eval-score" rowspan="${item.rows.length}">${readOnly ? `<span class="eval-readonly">${evaluationValue(values,item.key) || "-"}</span>` : `<input class="eval-input" type="number" min="1" max="10" step="1" name="${prefix}_eval_${item.key}" value="${evaluationValue(values,item.key)}" required aria-label="${escapeHtml(item.label)} 평가점수">`}</td>` : ""}
    </tr>`).join("")).join("");
  return `<div class="proposal-evaluation-wrap" data-evaluation-prefix="${escapeHtml(prefix)}">
    <div class="proposal-evaluation-title"><h3>${escapeHtml(title)}</h3>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}</div>
    <div class="proposal-evaluation-scroll"><table class="proposal-evaluation-table"><thead><tr><th colspan="2">구분</th><th>내용</th><th>배점</th><th>가중치</th><th>평가</th></tr></thead><tbody>${body}</tbody><tfoot><tr><td colspan="3">점수 합계</td><td>합계</td><td>10</td><td class="eval-total" data-eval-total="${escapeHtml(prefix)}">${total}</td></tr></tfoot></table></div>
  </div>`;
}

// Evaluation sections also live in a <div> inside the approval screen.
// Query within the supplied container; HTMLFormElement.elements is not available on a div.
function evaluationInputInScope(scope, prefix, key) {
  return scope?.querySelector(`[name="${prefix}_eval_${key}"]`) || null;
}

function collectEvaluationFromForm(form, prefix) {
  const result = {};
  for (const item of EVALUATION_CRITERIA) {
    const raw = evaluationInputInScope(form, prefix, item.key)?.value;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 10) throw new Error(`${item.label.replaceAll(" ","")} 점수를 1~10점으로 입력하세요.`);
    result[item.key] = value;
  }
  return result;
}

function updateEvaluationTotalFromForm(form, prefix) {
  if (!form) return;
  const values = {};
  for (const item of EVALUATION_CRITERIA) values[item.key] = Number(evaluationInputInScope(form, prefix, item.key)?.value || 0);
  const total = calculateEvaluationTotal(values);
  const target = form.querySelector(`[data-eval-total="${prefix}"]`);
  if (target) target.textContent = String(total);
  if (prefix === "team") {
    const inputs = EVALUATION_CRITERIA.map((item) => evaluationInputInScope(form, prefix, item.key));
    const isValid = (input) => !!input && input.value !== "" && Number.isInteger(Number(input.value)) && Number(input.value) >= 1 && Number(input.value) <= 10;
    const invalid = inputs.some((input) => input && (input.validity?.badInput || (input.value !== "" && !isValid(input))));
    const complete = inputs.every(isValid);
    if (invalid && target) target.textContent = "-";
    const guide = form.querySelector("#teamEvaluationGuide, [data-team-evaluation-guide]");
    if (guide) {
      guide.classList.toggle("evaluation-ready-note", complete && !invalid && total >= 50);
      guide.textContent = invalid
        ? "2차 팀장평가는 각 항목에 1~10점의 정수만 입력할 수 있습니다. 잘못된 점수를 수정하세요."
        : !complete
          ? `현재 입력 합계 ${total}점 · 6개 항목을 모두 1~10점으로 입력하세요. 아직 저장되지 않았습니다.`
          : total < 50
            ? `2차 팀장평가 ${total}점 · 승인 저장 시 기준미달(미채택) 처리됩니다.`
            : total < 65
              ? `2차 팀장평가 ${total}점 · 건수처리 후보입니다. 임원 승인 후 3차 심사에서 최종 결과를 결정합니다.`
              : `2차 팀장평가 ${total}점 · 승인 저장 시 임원 결재로 넘어가며, 임원 승인 후 3차 심사위원 평가를 진행합니다.`;
      if (form.id === "v272PriorEvaluation" && complete && !invalid) {
        const band = total < 50 ? "50점 미만 · 기준미달 구간" : total < 65 ? "50~64점 · 건수처리 후보 / 3차 심사 필요" : "65점 이상 · 3차 심사 대상 구간";
        guide.textContent = `2차 팀장평가 ${total}점 · ${band}입니다. 저장 시 기존 승인 기록은 유지됩니다. 후속 결재가 이미 승인된 경우 심사상태·결과는 자동 변경하지 않습니다.`;
      }
    }
  }
  if (prefix === "first") {
    const notice = form.querySelector(`[data-first-eval-criteria]`);
    if (notice) {
      const complete = EVALUATION_CRITERIA.every((item) => evaluationValue(values, item.key) !== "");
      notice.className = `first-eval-criteria ${!complete ? "neutral" : total < FIRST_EVALUATION_MIN_PASS ? "fail" : "pass"}`;
      notice.textContent = !complete
        ? "1차 평가 통과기준은 50점 이상입니다."
        : total < FIRST_EVALUATION_MIN_PASS
          ? `현재 ${total}점 · 기준미달입니다. 1차 평가 통과기준은 50점 이상입니다.`
          : `현재 ${total}점 · 1차 평가 기준을 충족했습니다.`;
    }
  }
}

function renderEvaluationComparison(proposal) {
  const values = [proposal.first_evaluation_total, proposal.team_leader_evaluation_total, proposal.second_evaluation_total];
  const labels = ["1차 본인평가", "2차 팀장평가", "3차 심사위원 평가"];
  return `<div class="evaluation-compare evaluation-flow-overview">${values.map((value, index) => {
    const saved = value != null && String(value).trim() !== "" && Number.isFinite(Number(value));
    const text = index===2 && (hasLegacyScore(proposal)||(proposal.approval_required===false&&proposal.score!=null&&!hasThirdReview(proposal)&&!Number(proposal.legacy_result_revision||0))) ? `기존 심사 ${Number(proposal.score)}점` : index === 2 && Number(proposal.legacy_result_revision || 0) > 0 ? "과거 결과 정정" : index === 2 && proposal.third_review_mode === "outcome" ? "결과심사 완료" : saved ? `${Number(value)}점` : index === 0 && proposal.legacy_first_evaluation_exempt === true ? "기존건 · 1차 면제" : "미평가";
    return `<div><small>${labels[index]}</small><strong>${escapeHtml(text)}</strong><span class="evaluation-record-label">${saved ? "저장된 점수" : "기록 상태"}</span></div>`;
  }).join("")}</div>`;
}

// V2.8.8: display all saved stages, in order. These sections never submit score inputs.
function renderStoredEvaluationStage(proposal, stage, { allowCorrection = false, prefix = "stored" } = {}) {
  const fields = {
    1: { title: "1차 본인평가", values: "first_evaluation", total: "first_evaluation_total", at: "first_evaluation_completed_at", hint: "기록된 본인평가를 확인하세요. 관리자 보완 내역은 별도 변경이력에서 확인할 수 있습니다." },
    2: { title: "2차 팀장평가", values: "team_leader_evaluation", total: "team_leader_evaluation_total", at: "team_leader_evaluation_completed_at", hint: "기록된 팀장평가를 확인하세요. 50~64점도 후보 분류이며 최종 결과는 3차 심사에서 결정합니다." },
    3: { title: "3차 심사위원 평가", values: "second_evaluation", total: "second_evaluation_total", at: "second_evaluation_completed_at", hint: "저장된 심사위원 평가입니다. 1·2차 점수와 합산하거나 평균하지 않습니다." },
  };
  if (stage===3 && (hasLegacyScore(proposal)||(proposal.approval_required===false&&proposal.score!=null&&!hasThirdReview(proposal)&&!Number(proposal.legacy_result_revision||0)))) return `<section class="review-stage-card" data-evaluation-stage="3"><h2>기존 심사 ${Number(proposal.score)}점</h2><p>과거 확정 총점입니다. 신규 1·2·3차 항목별 평가점수를 임의로 만들지 않습니다.</p><p>${escapeHtml(proposal.review_result)} · ${formatCurrency(proposal.award_amount)} · ${escapeHtml(proposal.payment_status)}</p><p>${hasLegacyScore(proposal)?'관리자가 원본 근거를 확인해 등록한 기록':'기존 이관 총점 · 관리자 확인 전'}</p></section>`;
  if (stage === 3 && Number(proposal?.legacy_result_revision || 0) > 0) {
    return `<section class="review-stage-card" data-evaluation-stage="3"><div class="review-stage-heading"><h2>과거 심사결과 정정</h2><strong>${escapeHtml(proposal.review_result)}</strong></div><p>기존 지급 완료액: <strong>${formatCurrency(proposal.award_amount)}</strong> · 지급상태 ${escapeHtml(proposal.payment_status)} 보존</p><p>관리자가 과거 결과·의견만 정정한 기록입니다. 신규 3차 점수심사나 재지급·환수·대표상신을 처리한 것이 아닙니다.</p><p>과거 최종 심사점수: ${proposal.score == null ? "기록 없음" : `${Number(proposal.score)}점 (보존)`}</p>${proposal.second_evaluation_total != null ? `<details><summary>기존 3차 ${Number(proposal.second_evaluation_total)}점 (보존)</summary>${renderEvaluationTable(`${prefix}-3-preserved`,proposal.second_evaluation||{},{readOnly:true,savedTotal:proposal.second_evaluation_total})}</details>` : ""}</section>`;
  }
  if (stage === 3 && proposal?.third_review_mode === "outcome") {
    return `<section class="review-stage-card" data-evaluation-stage="3"><div class="review-stage-heading"><h2>3차 심사위원 평가</h2><strong>결과심사 완료</strong></div><p>심사결과: <strong>${escapeHtml(proposal.review_result)}</strong> · 지급 예정액: <strong>${formatCurrency(proposal.award_amount)}</strong></p><p>점수를 임의로 입력하지 않고 결과와 사유를 심사했습니다. 지급완료와는 별도입니다.</p>${proposal.second_evaluation_total != null ? `<details><summary>이전 3차 점수 기록: ${Number(proposal.second_evaluation_total)}점 (유지)</summary>${renderEvaluationTable(`${prefix}-3-history`,proposal.second_evaluation||{},{readOnly:true,savedTotal:proposal.second_evaluation_total})}</details>` : ""}</section>`;
  }
  const f = fields[stage];
  if (!f) throw new Error("평가 단계를 확인하세요.");
  const raw = proposal?.[f.total];
  const saved = raw != null && String(raw).trim() !== "" && Number.isFinite(Number(raw));
  const total = saved ? Number(raw) : null;
  const originalValues = proposal?.[f.values] || {};
  const values = {};
  for (const item of EVALUATION_CRITERIA) {
    const value = originalValues[item.key];
    const number = Number(value);
    if (value != null && String(value).trim() !== "" && Number.isInteger(number) && number >= 1 && number <= 10) values[item.key] = number;
  }
  const count = Object.keys(values).length;
  const exempt = stage === 1 && total === null && count === 0 && proposal?.legacy_first_evaluation_exempt === true;
  const stamp = proposal?.[f.at];
  const parsedStamp = stamp ? new Date(stamp) : null;
  const stampLabel = parsedStamp && Number.isFinite(parsedStamp.getTime())
    ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsedStamp)
    : "";
  let note = "";
  if (count > 0 && count < EVALUATION_CRITERIA.length) note = "일부 항목별 점수가 누락되어 있습니다. 원기록 확인이 필요하며, 비어 있는 점수는 임의로 채우지 않습니다.";
  if (total === null && count > 0) note += " 총점이 저장되지 않아 미평가로 표시합니다. 기록을 확인하세요.";
  if (total !== null && count === EVALUATION_CRITERIA.length) {
    const computed = calculateEvaluationTotal(values);
    if (computed !== total) note = `항목 가중합계 ${computed}점과 저장 총점 ${total}점이 다릅니다. 원기록 확인이 필요합니다. 화면에서 점수를 자동 변경하지 않습니다.`;
  }
  const content = count > 0
    ? renderEvaluationTable(`${prefix}-${stage}`, values, { readOnly: true, title: f.title + " 평가표", subtitle: "기존 평가기록 · 읽기 전용", savedTotal: total })
    : `<div class="review-stage-empty">${exempt ? "기존건 · 1차 면제로 기록되어 있습니다. 임의의 평가점수를 표시하지 않습니다." : total !== null ? `저장된 총점은 ${total}점입니다. 항목별 평가자료가 없어 상세 점수는 표시하지 않습니다.` : "아직 평가자료가 없습니다. 미평가 상태이며 0점으로 집계하지 않습니다."}</div>`;
  return `<section class="review-stage-card" data-evaluation-stage="${stage}" aria-label="${f.title}">
    <div class="review-stage-heading"><div><span class="eyebrow">STEP 0${stage}</span><h2>${f.title}</h2><p>${f.hint}</p></div><strong class="review-stage-total">${total !== null ? `${total}점` : exempt ? "1차 면제" : "미평가"}</strong></div>
    ${stampLabel ? `<p class="review-stage-meta">기록일: ${escapeHtml(stampLabel)} (한국시간)</p>` : ""}
    ${note ? `<p class="review-stage-warning" role="status">${escapeHtml(note)}</p>` : ""}
    ${content}
    ${allowCorrection && stage < 3 ? `<div class="review-stage-footer"><span>이 화면에서는 기존 점수를 확인합니다.</span><button type="button" class="button button-small button-secondary" data-route="admin/score/${escapeHtml(proposal.id)}">1·2·3차 평가 수정</button></div>` : ""}
  </section>`;
}

function ensureImageEditorStyles() {
  if (document.querySelector('link[data-image-editor-style]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./css/image-editor.css?v=1.7";
  link.dataset.imageEditorStyle = "true";
  document.head.append(link);
}


function ensureAiEffectStyles() {
  if (document.querySelector('style[data-ai-effect-style]')) return;
  const style = document.createElement("style");
  style.dataset.aiEffectStyle = "true";
  style.textContent = `
    .ai-effect-card{margin-top:22px;padding:20px;border:1px solid #d0d5dd;border-radius:16px;background:linear-gradient(180deg,#fff 0%,#f8fafc 100%);box-shadow:0 8px 24px rgba(16,33,59,.06)}
    .ai-effect-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:14px}.ai-effect-head h2{margin:2px 0 4px}.ai-effect-head p{margin:0;color:#667085;font-size:13px}
    .ai-effect-disclaimer{padding:10px 12px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:12px;margin:12px 0 16px}
    .ai-effect-money-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}.ai-effect-money-grid>div{padding:13px;border-radius:12px;background:#fff;border:1px solid #e4e7ec}.ai-effect-money-grid small{display:block;color:#667085;margin-bottom:5px}.ai-effect-money-grid strong{font-size:17px;color:#10213b}
    .ai-effect-section{margin-top:14px}.ai-effect-section h3{font-size:13px;margin:0 0 6px;color:#344054}.ai-effect-section p{margin:0;white-space:pre-wrap}.ai-effect-list{margin:0;padding-left:18px}.ai-effect-meta{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;color:#667085;font-size:12px}.ai-effect-chip{display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:11px;font-weight:700}.ai-effect-changed{color:#b42318;font-weight:700}.ai-effect-loading{display:flex;gap:10px;align-items:center;color:#475467;padding:18px 0}
    .ceo-ai-summary{font-size:12px;line-height:1.45}.ceo-ai-summary strong{display:block;color:#10213b}.ceo-ai-summary span{display:block;color:#667085}
    @media(max-width:800px){.ai-effect-money-grid{grid-template-columns:1fr}.ai-effect-head{flex-direction:column}}
  `;
  document.head.append(style);
}

function aiList(items = []) {
  return Array.isArray(items) && items.length
    ? `<ul class="ai-effect-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<p>-</p>`;
}

function renderAiEffectAnalysis(proposal, analysis, canRun = false, targetId = "aiEffectAnalysisCard") {
  const result = analysis?.result || null;
  const amountText = result?.amount_calculable && analysis?.ai_effect_amount != null
    ? formatCurrency(analysis.ai_effect_amount)
    : "추가정보 필요";
  const buttonText = analysis ? "AI 재분석" : "AI 효과분석";
  if (!analysis || !result) {
    return `<section class="ai-effect-card" id="${escapeHtml(targetId)}" data-proposal-id="${escapeHtml(proposal.id)}">
      <div class="ai-effect-head"><div><span class="eyebrow">AI EFFECT ANALYSIS</span><h2>AI 효과분석 — 심사 참고용</h2><p>제안 텍스트와 개선 전/후 사진을 함께 분석합니다.</p></div>${canRun ? `<button class="button button-primary" type="button" data-action="run-ai-effect-analysis" data-id="${escapeHtml(proposal.id)}">${buttonText}</button>` : ""}</div>
      <div class="ai-effect-disclaimer">※ AI 분석은 심사 참고자료이며 최종 효과금액 및 심사결과는 심사위원이 결정합니다.</div>
      <p>아직 AI 효과분석을 실행하지 않았습니다.</p>
    </section>`;
  }
  const types = Array.isArray(result.effect_types) ? result.effect_types : [];
  return `<section class="ai-effect-card" id="${escapeHtml(targetId)}" data-proposal-id="${escapeHtml(proposal.id)}">
    <div class="ai-effect-head"><div><span class="eyebrow">AI EFFECT ANALYSIS</span><h2>AI 효과분석 — 심사 참고용</h2><p>${types.map((type) => `<span class="ai-effect-chip">${escapeHtml(type)}</span>`).join(" ")}</p></div>${canRun ? `<button class="button button-secondary" type="button" data-action="run-ai-effect-analysis" data-id="${escapeHtml(proposal.id)}">${buttonText}</button>` : ""}</div>
    <div class="ai-effect-disclaimer">※ AI 분석은 심사 참고자료이며 최종 효과금액 및 심사결과는 심사위원이 결정합니다.</div>
    ${analysis.source_changed ? `<p class="ai-effect-changed">제안 내용 또는 사진이 분석 후 변경되었습니다. AI 재분석을 권장합니다.</p>` : ""}
    <div class="ai-effect-money-grid"><div><small>제안자 예상 효과금액</small><strong>${formatCurrency(proposal.proposer_effect_amount)}</strong></div><div><small>AI 추정 효과금액</small><strong>${amountText}</strong></div><div><small>심사 최종 확정 효과금액</small><strong>${formatCurrency(proposal.effect_amount)}</strong></div></div>
    <div class="ai-effect-section"><h3>AI 요약</h3><p>${escapeHtml(result.summary || "-")}</p></div>
    <div class="ai-effect-section"><h3>산출근거</h3>${aiList(result.calculation_basis)}</div>
    <div class="ai-effect-section"><h3>정량효과</h3>${aiList(result.quantitative_effects)}</div>
    <div class="ai-effect-section"><h3>정성효과</h3>${aiList(result.qualitative_effects)}</div>
    <div class="ai-effect-section"><h3>개선 전 사진 분석</h3>${aiList(result.before_photo_findings)}</div>
    <div class="ai-effect-section"><h3>개선 후 사진 분석</h3>${aiList(result.after_photo_findings)}</div>
    <div class="ai-effect-section"><h3>추가 확인 필요사항</h3>${aiList(result.additional_info_needed)}</div>
    <div class="ai-effect-section"><h3>주의사항</h3>${aiList(result.cautions)}</div>
    <div class="ai-effect-meta"><span>신뢰도: <strong>${escapeHtml(analysis.confidence || result.confidence || "-")}</strong></span><span>모델: ${escapeHtml(analysis.model_name || "-")}</span><span>분석일시: ${analysis.completed_at ? escapeHtml(new Date(analysis.completed_at).toLocaleString("ko-KR")) : "-"}</span></div>
  </section>`;
}

async function hydrateAiEffectAnalysis(proposal, canRun = false, targetId = "aiEffectAnalysisCard") {
  const target = document.getElementById(targetId);
  if (!target) return;
  try {
    const analysis = await store.getLatestAiAnalysis(proposal.id);
    target.outerHTML = renderAiEffectAnalysis(proposal, analysis, canRun, targetId);
  } catch (error) {
    target.innerHTML = `<div class="ai-effect-head"><div><span class="eyebrow">AI EFFECT ANALYSIS</span><h2>AI 효과분석</h2></div></div><p>AI 분석 결과를 불러오지 못했습니다: ${escapeHtml(error.message)}</p>`;
  }
}

function initializeFormImageSelections(proposal) {
  formImageSelections = {
    before: createImageSelection(proposal?.before_images || []),
    after: createImageSelection(proposal?.after_images || []),
  };
}

function imageSectionLabel(section) {
  return section === "before" ? "개선 전" : "개선 후";
}

function filePreviewUrl(file) {
  if (!filePreviewUrls.has(file)) {
    filePreviewUrls.set(file, URL.createObjectURL(file));
  }
  return filePreviewUrls.get(file);
}

function renderFormImagePreview(section) {
  const selection = formImageSelections?.[section];
  const preview = $(`#${section}Preview`);
  const count = $(`#${section}ImageCount`);
  if (!selection || !preview) return;

  const existing = selection.existing.map((image, index) => `
    <div class="preview-item editable-preview-item">
      <img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.name || `${imageSectionLabel(section)} 사진`)}">
      <span>${escapeHtml(image.name || "등록된 사진")}</span>
      <em>기존</em>
      <button type="button" class="preview-remove" data-action="remove-form-image" data-section="${section}" data-kind="existing" data-index="${index}" aria-label="사진 삭제">×</button>
    </div>
  `);

  const added = selection.files.map((file, index) => `
    <div class="preview-item editable-preview-item">
      <img src="${escapeHtml(filePreviewUrl(file))}" alt="${escapeHtml(file.name)}">
      <span>${escapeHtml(file.name)}</span>
      <em class="new-image-tag">신규</em>
      <button type="button" class="preview-remove" data-action="remove-form-image" data-section="${section}" data-kind="new" data-index="${index}" aria-label="사진 삭제">×</button>
    </div>
  `);

  preview.innerHTML = [...existing, ...added].join("") || `
    <div class="image-preview-empty">
      <strong>등록된 사진 없음</strong>
      <span>위 영역을 눌러 사진을 추가하세요.</span>
    </div>
  `;

  if (count) {
    const total = totalSelectedImages(selection);
    count.textContent = `${total}/${MAX_IMAGES_PER_SECTION}장`;
    count.classList.toggle("limit", total >= MAX_IMAGES_PER_SECTION);
  }
}

function appendFormImages(section, files) {
  const current = formImageSelections?.[section] || createImageSelection([]);
  const result = appendImageFiles(current, files, MAX_IMAGES_PER_SECTION);
  formImageSelections[section] = result.selection;
  renderFormImagePreview(section);
  void proposalDraft?.flush();

  if (result.rejected.length) {
    showToast(`${imageSectionLabel(section)} 사진은 기존 사진과 합쳐 최대 ${MAX_IMAGES_PER_SECTION}장까지 등록할 수 있습니다.`, "error");
  } else if (result.duplicates.length) {
    showToast("이미 선택한 동일 사진은 중복으로 추가하지 않았습니다.", "error");
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function routeParts() {
  const hash = (location.hash || "#dashboard").slice(1).split("?")[0];
  return hash.split("/").filter(Boolean);
}

function go(path) {
  void proposalDraft?.flush();
  if (path === "admin" || path === "#admin") path = adminWorkspace.getReturnRoute();
  location.hash = path.startsWith("#") ? path : `#${path}`;
}

function showToast(message, type = "success") {
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.className = "toast";
  }, 3200);
}

function showError(error) {
  console.error(error);
  showToast(error?.message || String(error), "error");
}

function statusBadge(value) {
  const tone = {
    접수: "blue",
    심사중: "amber",
    심사완료: "green",
    미심사: "gray",
    채택: "green",
    미채택: "red",
    보류: "amber",
    중복제안: "purple",
    건수처리: "blue",
    미실시: "gray",
    진행중: "amber",
    완료: "green",
    미지급: "gray",
    예정: "amber",
    "발송 중": "amber",
    "발송 확인 필요": "amber",
  }[value] || "gray";
  return `<span class="badge badge-${tone}">${escapeHtml(value || "-")}</span>`;
}

function imageUrl(image) {
  return typeof image === "string" ? image : image?.url;
}

function renderImages(images, label) {
  if (!images?.length) {
    return `<div class="image-empty"><span>📷</span><p>${escapeHtml(label)} 미등록</p></div>`;
  }
  return `
    <div class="image-grid">
      ${images.map((image, index) => `
        <button class="image-button" data-action="open-image" data-url="${escapeHtml(imageUrl(image))}" aria-label="${escapeHtml(label)} ${index + 1} 확대">
          <img src="${escapeHtml(imageUrl(image))}" alt="${escapeHtml(label)} ${index + 1}">
        </button>
      `).join("")}
    </div>`;
}

function setActiveNav(route) {
  $$(".nav-link").forEach((button) => {
    button.classList.toggle("active", button.dataset.route === route);
  });
}

function actionableApprovalCount(rows = state.approvalInbox) {
  return (rows || []).filter((row) => row.can_act === true && row.approval_status === "대기").length;
}

function syncApprovalInboxBadge() {
  const count = actionableApprovalCount();
  const badge = $("#approvalInboxBadge");
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = count < 1;
  badge.setAttribute("aria-label", `내 결재 대기 ${count}건`);
}

function showApprovalLoginNotice() {
  // CEO inbox already displays pending totals. Do not cover the work list with a modal.
  if (currentUserHasApprovalRole("대표이사") || location.hash.startsWith("#admin/inbox")) return;
  const count = actionableApprovalCount();
  const dialog = $("#approvalNoticeDialog");
  const text = $("#approvalNoticeText");
  if (!dialog || count < 1) return;
  if (text) text.textContent = `현재 본인 결재 대기 ${count}건이 있습니다. 처리하지 않은 건은 내 결재함에 계속 표시됩니다.`;
  if (!dialog.open && typeof dialog.showModal === "function") dialog.showModal();
}

async function refreshData() {
  adminWorkspace.invalidate();
  personSourcePromise=null;personSourceData=null;
  workflowProgress.invalidate();
  let approvalStepsError=null;
  const [proposals, employees, approvalDepartments, departmentGoals, approvalSteps, admin, approverAssignments] = await Promise.all([
    store.getProposals(), store.getEmployees(), store.getApprovalDepartments().catch(() => []), store.getDepartmentGoals().catch(() => []), store.getApprovalSteps(true).catch(error => {approvalStepsError=error.message||String(error);return [];}), store.getAdminSession(), store.getApproverAssignments(false).catch(() => []),
  ]);
  state.proposals = proposals; state.employees = employees; state.approvalDepartments = approvalDepartments; state.departmentGoals = departmentGoals; state.approvalSteps = approvalSteps; state.admin = admin; state.approverAssignments = approverAssignments;
  state.approvalStepsError=approvalStepsError;
  state.approvalInbox = admin ? await store.getMyApprovalInbox().catch(() => []) : [];
  performancePage.invalidate();
  questionSearch.invalidate();
  state.approvalOverdueSummary = admin?.isSystemAdmin ? await store.getApprovalOverdueSummary().catch(() => ({})) : {};
  syncApprovalInboxBadge();
  await operationsUI.refresh();
}

async function init() {
  try {
    await refreshData();
  } catch (error) {
    state.error = error.message;
  } finally {
    state.loading = false;
    render();
  }
}

function render() {
  proposalDraft?.destroy();proposalDraft=null;
  detailGeneration++;
  workflowProgress.suspend();proposalHistory.suspend();ceoRecall.suspend();
  adminWorkspace.suspend();
  authorPicker?.destroy(); authorPicker = null;
  questionSearch.suspend();
  operationsUI.syncChrome();
  const [route = "dashboard"] = routeParts();
  document.body.classList.toggle("print-route", route === "print" || route === "report");
  document.body.classList.toggle("admin-route", route === "admin");
  setActiveNav(["detail", "edit", "print", "person"].includes(route) ? "list" : route === "report" ? "dashboard" : route);
  $("#modeBadge").textContent = store.mode === "demo" ? "데모 모드" : "Supabase 연결";
  $("#modeBadge").className = `mode-badge ${store.mode}`;
  syncApprovalInboxBadge();

  if (state.loading) {
    main.innerHTML = `<div class="loading-card"><div class="spinner"></div><p>제안 데이터를 불러오는 중입니다.</p></div>`;
    return;
  }
  if (state.error) {
    main.innerHTML = `<section class="empty-state"><h2>데이터 연결 오류</h2><p>${escapeHtml(state.error)}</p></section>`;
    return;
  }

  if (route === "notices") { void operationsUI.renderPublic(); }
  else if (route === "performance") performancePage.render();
  else if (route === "dashboard") renderDashboard();
  else if (route === "new") renderProposalForm();
  else if (route === "list") renderList();
  else if (route === "detail") renderDetail(routeParts()[1]);
  else if (route === "print") renderPrint(routeParts()[1]);
  else if (route === "edit") renderProposalForm(routeParts()[1]);
  else if (route === "person") renderProposerProfile(decodeURIComponent(routeParts()[1] || ""));
  else if (route === "receipt") renderSubmissionReceipt(decodeURIComponent(routeParts()[1] || ""));
  else if (route === "report") renderManagementReport();
  else if (route === "admin") renderAdmin(routeParts()[1], routeParts()[2]);
  else renderDashboard();
  workflowProgress.refresh();
}

function currentEvaluationStage(proposal) {
  if (isLegacyCountCandidate(proposal)) return `2차 ${Number(proposal.team_leader_evaluation_total)}점 · 건수처리 후보 · 3차 심사대기`;
  if (proposal.review_result !== "미심사") return proposal.review_result;
  if (proposal.second_evaluation_total != null) return `3차 평가 완료 · ${Number(proposal.second_evaluation_total)}점`;
  if (proposal.team_leader_evaluation_total != null) {
    const total = Number(proposal.team_leader_evaluation_total);
    if (total >= 65) return `2차 ${total}점 · 3차 심사대기`;
    if (total >= 50) return `2차 ${total}점 · 건수처리 후보 · 3차 심사대기`;
    return `2차 ${total}점 · 기준미달`;
  }
  if (proposal.first_evaluation_total != null) {
    const total = Number(proposal.first_evaluation_total);
    return total >= FIRST_EVALUATION_MIN_PASS ? `1차 ${total}점 · 2차 팀장평가 대기` : `1차 ${total}점 · 기준미달`;
  }
  if (proposal.legacy_first_evaluation_exempt === true) return "기존 심사대기 이관 · 2차 팀장평가 대기";
  return "1차 자기평가 보완 필요";
}

function personProposalRoute(proposal) {
  const q=new URLSearchParams({year:String(proposal.received_date||'').slice(0,4)||'all',proposal:proposal.proposal_no||''});
  return `person/${encodeURIComponent(proposal.proposer_name||'')}?${q}`;
}

function proposalCard(proposal) {
  return `
    <article class="proposal-card" data-processing-label="${escapeHtml(processingLabel(proposal))}">
      <div class="proposal-card-top">
        <div>
          <div class="proposal-meta">
            <strong>${escapeHtml(proposal.proposal_no)}</strong>
            <span>${escapeHtml(formatDate(proposal.received_date))}</span>
            <span>${escapeHtml(proposal.department)}</span>
          </div>
          <h3>${escapeHtml(proposal.title)}</h3>
        </div>
        ${statusBadge(proposal.review_result)}
      </div>
      <p class="proposal-summary">${escapeHtml(richTextPlainText(proposal.current_problem) || "상세내용 없음")}</p>
      <div data-workflow-proposal="${escapeHtml(proposal.id)}" data-workflow-compact></div>
      <div class="proposal-card-bottom">
        <button class="proposer proposer-link" data-route="${escapeHtml(personProposalRoute(proposal))}"><span class="avatar">${escapeHtml(proposal.proposer_name?.slice(0, 1) || "?")}</span>${escapeHtml(proposal.proposer_name)}</button>
        <div class="card-actions">
          ${proposal.review_result === "미심사" ? `<span class="evaluation-admin-state ${proposal.legacy_first_evaluation_exempt === true ? "done" : "pending"}">${escapeHtml(currentEvaluationStage(proposal))}</span>` : ""}
          ${statusBadge(proposal.implementation_status)}
          <button class="button button-ghost button-small" data-action="detail" data-no="${escapeHtml(proposal.proposal_no)}">상세보기</button>
        </div>
      </div>
    </article>`;
}

function getDashboardYearFromUrl() {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  return params.get("year") || "";
}

function getRankingMetricFromUrl() {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const metric = params.get("ranking") || "score";
  return ["score", "effect", "award"].includes(metric) ? metric : "score";
}

function getReportMonthFromUrl() {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const month = String(params.get("month") || "").trim();
  return /^(?:[1-9]|1[0-2])$/.test(month) ? month : "";
}

function analyticsRows(rows, emptyMessage) {
  if (!rows.length) {
    return `<div class="analytics-empty">${escapeHtml(emptyMessage)}</div>`;
  }
  const maxCount = Math.max(1, ...rows.map((row) => row.count));
  return rows.map((row) => {
    const width = row.count ? Math.max(7, Math.round((row.count / maxCount) * 100)) : 0;
    return `
      <article class="analytics-row">
        <div class="analytics-row-main">
          <div class="analytics-row-title">
            <strong>${escapeHtml(row.label)}</strong>
            <span>${row.count.toLocaleString("ko-KR")}건</span>
          </div>
          <div class="analytics-bar-track" aria-hidden="true">
            <span style="width:${width}%"></span>
          </div>
        </div>
        <dl class="analytics-amounts">
          <div><dt>예상 투입비용</dt><dd>${formatCurrency(row.costTotal)}</dd></div>
          <div><dt>포상금</dt><dd>${formatCurrency(row.awardTotal)}</dd></div>
          <div><dt>효과금액</dt><dd>${formatCurrency(row.effectTotal)}</dd></div>
        </dl>
      </article>`;
  }).join("");
}

function analyticsTable(rows, labelHeading) {
  if (!rows.length) {
    return `<div class="analytics-empty">집계할 데이터가 없습니다.</div>`;
  }
  return `
    <div class="analytics-table-wrap">
      <table class="analytics-table">
        <thead>
          <tr>
            <th>${escapeHtml(labelHeading)}</th>
            <th>제안건수</th>
            <th>예상 투입비용</th>
            <th>포상금</th>
            <th>효과금액</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td><strong>${escapeHtml(row.label)}</strong></td>
              <td>${row.count.toLocaleString("ko-KR")}건</td>
              <td>${formatCurrency(row.costTotal)}</td>
              <td>${formatCurrency(row.awardTotal)}</td>
              <td class="effect-money">${formatCurrency(row.effectTotal)}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

function departmentMonthlyTable(report) {
  if (!report.available) {
    return `<div class="department-month-empty">부서별 월 제안실적은 <strong>조회 연도</strong>를 선택하면 표시됩니다.</div>`;
  }
  if (!report.departments.length) {
    return `<div class="analytics-empty">선택한 연도에 부서별 제안자료가 없습니다.</div>`;
  }
  return `
    <div class="department-month-matrix-wrap">
      <table class="department-month-matrix">
        <thead>
          <tr><th>부서</th>${Array.from({ length: 12 }, (_, index) => `<th>${index + 1}월</th>`).join("")}<th>합계</th></tr>
        </thead>
        <tbody>
          ${report.departments.map((row) => `
            <tr>
              <td><strong>${escapeHtml(row.department)}</strong></td>
              ${row.months.map((count) => `<td class="${count ? "has-value" : ""}">${count.toLocaleString("ko-KR")}</td>`).join("")}
              <td class="department-month-total">${row.total.toLocaleString("ko-KR")}건</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

function renderDashboard() {
  const report = dashboardBreakdown(state.proposals, getDashboardYearFromUrl());
  const scopedProposals = filterProposals(state.proposals, { year: report.selectedYear });
  const metrics = dashboardMetrics(scopedProposals);
  const currentYear = String(new Date().getFullYear());
  const currentYearCount = currentYearProposalCount(state.proposals);
  const departmentMonthly = dashboardDepartmentMonthly(state.proposals, report.selectedYear);
  const highlights = dashboardHighlights(state.proposals, report.selectedYear);
  // V2.8.4: keep registration and confirmed adoption rankings separate.
  const staffLeaders = dashboardTopPeople(state.proposals, state.employees, report.selectedYear);
  highlights.topProposer = staffLeaders.topSubmitted;
  highlights.topAdopter = staffLeaders.topAdopted;
  const operations = operationalMetrics(scopedProposals);
  const goals = departmentGoalProgress(state.proposals, state.departmentGoals, report.selectedYear);
  const effects = effectAnalysis(scopedProposals);
  const rankingMetric = getRankingMetricFromUrl();
  const scoreRanks=rankingMetric==='score'?rankProposalScores(state.proposals,report.selectedYear):[];
  const top10 = rankingMetric==='score'?scoreRanks.slice(0,10).map(row=>row.proposal):topProposals(state.proposals, report.selectedYear, rankingMetric, 10);
  const recent = filterProposals(state.proposals).slice(0, 3);
  const selectedLabel = report.selectedYear === "all" ? "전체 연도" : `${report.selectedYear}년`;
  const dashboardYearParam = encodeURIComponent(report.selectedYear);
  const localDraftCount=localUnsubmittedDrafts().length;

  main.innerHTML = `
    ${questionSearch.markup()}
    <section class="hero brand-hero">
      <div class="hero-copy">
        <span class="eyebrow">HANA METAL IDEA HUB</span>
        <h1>작은 개선이<br><em>큰 변화를 만듭니다.</em></h1>
        <p>기존 제안을 검색하고, 개선 전·후 사진과 함께 새로운 아이디어를 바로 접수하세요.</p>
        <div class="hero-actions">
          <button class="button button-primary" data-route="new"><span aria-hidden="true">＋</span> 새 제안 작성</button>
          ${localDraftCount?`<button class="button button-secondary" data-route="new?resume=1">임시저장 이어쓰기 (${localDraftCount}건)</button>`:""}
          <button class="button button-secondary" data-action="focus-unified-search"><span aria-hidden="true">⌕</span> 통합 제안 검색</button>
        </div>
      </div>
      <div class="hero-panel brand-hero-panel" aria-hidden="true">
        <div class="hero-metal-lines"></div>
        <div class="hero-metal-symbol">H</div>
        <div class="hero-mini-card">
          <span>올해 누적 제안</span>
          <strong>${currentYearCount.toLocaleString("ko-KR")}건</strong>
          <small>${currentYear}년 접수 기준 · 전체 DB ${state.proposals.length.toLocaleString("ko-KR")}건</small>
        </div>
      </div>
    </section>

    ${operationsUI.dashboardMarkup()}
    <section class="dashboard-report-entry"><div><h2>직원별 올해 제안실적 · 관리부 제출</h2><p>월별 건수와 0건 직원을 확인하고, 보고용 엑셀 4개 시트를 한 번에 받으세요.</p></div><button class="button button-primary" data-route="performance?year=${currentYear}">개인별 실적 · 엑셀 다운로드 ›</button></section>
    <section class="metric-grid workflow-metric-grid" aria-label="제안 현황 요약">
      <button class="metric-card workflow-card total" data-route="list?year=${dashboardYearParam}&workflow=total">
        <span class="metric-icon" aria-hidden="true">♢</span>
        <div><small>전체 제안</small><strong>${metrics.total.toLocaleString("ko-KR")}</strong></div>
        <span class="metric-arrow">›</span>
      </button>
      <button class="metric-card workflow-card processing" data-route="list?year=${dashboardYearParam}&workflow=processing">
        <span class="metric-icon" aria-hidden="true">▤</span>
        <div><small>처리할 제안</small><strong>${scopedProposals.filter(isProcessingProposal).length.toLocaleString("ko-KR")}</strong></div>
        <span class="metric-arrow">›</span>
      </button>
      <button class="metric-card workflow-card pending" data-route="list?year=${dashboardYearParam}&workflow=pending">
        <span class="metric-icon" aria-hidden="true">◷</span>
        <div><small>심사 대기</small><strong>${metrics.pending.toLocaleString("ko-KR")}</strong></div>
        <span class="metric-arrow">›</span>
      </button>
      <button class="metric-card workflow-card adopted" data-route="list?year=${dashboardYearParam}&workflow=adopted">
        <span class="metric-icon" aria-hidden="true">✓</span>
        <div><small>채택</small><strong>${metrics.adopted.toLocaleString("ko-KR")}</strong></div>
        <span class="metric-arrow">›</span>
      </button>
      <button class="metric-card workflow-card completed" data-route="list?year=${dashboardYearParam}&workflow=completed">
        <span class="metric-icon" aria-hidden="true">⚑</span>
        <div><small>실시 완료</small><strong>${metrics.completed.toLocaleString("ko-KR")}</strong></div>
        <span class="metric-arrow">›</span>
      </button>
    </section>

    <section class="metric-grid operational-metric-grid" aria-label="운영관리 요약">
      <button class="metric-card operational-card danger" data-route="list?year=${dashboardYearParam}&workflow=overdue-review"><span class="metric-icon">!</span><div><small>장기 미심사</small><strong>${operations.overdueReview.toLocaleString("ko-KR")}건</strong><em>7일 이상</em></div></button>
      <button class="metric-card operational-card warning" data-route="list?year=${dashboardYearParam}&workflow=overdue-implementation"><span class="metric-icon">↻</span><div><small>시행 지연</small><strong>${operations.overdueImplementation.toLocaleString("ko-KR")}건</strong><em>채택 후 30일+</em></div></button>
      <div class="metric-card operational-card"><span class="metric-icon">＋</span><div><small>이번달 신규</small><strong>${operations.monthNew.toLocaleString("ko-KR")}건</strong><em>현재 월 접수</em></div></div>
      <div class="metric-card operational-card"><span class="metric-icon">₩</span><div><small>이번달 포상금</small><strong class="metric-money">${formatCurrency(operations.monthAward)}</strong><em>현재 월 제안 기준</em></div></div>
    </section>

    <section class="section dashboard-recent brand-recent">
      <div class="section-heading">
        <div><span class="eyebrow">RECENT IDEAS</span><h2>최근 접수된 제안</h2></div>
        <button class="button button-ghost" data-route="list">전체보기 ›</button>
      </div>
      ${recent.length
        ? `<div class="proposal-grid">${recent.map(proposalCard).join("")}</div>`
        : `<div class="analytics-empty">등록된 제안이 없습니다.</div>`}
    </section>

    <section class="analytics-dashboard" id="analytics">
      <div class="analytics-dashboard-head">
        <div>
          <span class="eyebrow">PERFORMANCE ANALYTICS</span>
          <h2>제안실적 종합 대시보드</h2>
          <p>제안건수·예상 투입비용·포상금·효과금액을 연도별, 월별, 부서별로 확인합니다.</p>
        </div>
        <div class="dashboard-controls">
          <button class="button button-ghost" data-route="report?year=${dashboardYearParam}">월간/연간 운영보고서</button>
          <label>조회 연도
            <select id="dashboardYearFilter">
              <option value="all" ${report.selectedYear === "all" ? "selected" : ""}>전체 연도</option>
              ${report.years.map((year) => `<option value="${year}" ${report.selectedYear === year ? "selected" : ""}>${year}년</option>`).join("")}
            </select>
          </label>
        </div>
      </div>

      <div class="dashboard-period-banner">
        <div><span>현재 조회</span><strong>${escapeHtml(selectedLabel)}</strong></div>
        <p>${report.selectedYear === "all" ? "등록된 전체 기간을 합산했습니다." : `${report.selectedYear}년 1월부터 12월까지의 실적입니다.`}</p>
      </div>

      <section class="metric-grid dashboard-money-grid" aria-label="선택 기간 금액 현황">
        <div class="metric-card analytics-kpi count"><span class="metric-icon">件</span><div><small>제안건수</small><strong>${report.totals.count.toLocaleString("ko-KR")}건</strong></div></div>
        <div class="metric-card analytics-kpi cost"><span class="metric-icon">₩</span><div><small>예상 투입비용</small><strong class="metric-money">${formatCurrency(report.totals.costTotal)}</strong></div></div>
        <div class="metric-card analytics-kpi award"><span class="metric-icon">賞</span><div><small>포상금</small><strong class="metric-money">${formatCurrency(report.totals.awardTotal)}</strong></div></div>
        <div class="metric-card analytics-kpi effect"><span class="metric-icon">↗</span><div><small>효과금액</small><strong class="metric-money">${formatCurrency(report.totals.effectTotal)}</strong></div></div>
      </section>

      <section class="v2-insight-grid">
        <article class="analytics-panel goal-panel">
          <div class="analytics-panel-head"><div><span class="eyebrow">GOAL</span><h2>부서 목표달성률</h2><p>연도별 목표 대비 실제 제안건수를 비교합니다.</p></div></div>
          ${report.selectedYear === "all" ? `<div class="analytics-empty">조회 연도를 선택하면 부서 목표달성률이 표시됩니다.</div>` : goals.length ? `
            <div class="goal-progress-list">${goals.map((row) => `
              <div class="goal-progress">
                <div><strong>${escapeHtml(row.department)}</strong><span>${row.actual}건 / 목표 ${row.goal}건</span><b>${row.rate.toLocaleString("ko-KR")}%</b></div>
                <div class="goal-progress-track"><span style="width:${Math.min(100, row.rate)}%"></span></div>
              </div>`).join("")}</div>` : `<div class="analytics-empty">등록된 부서 목표가 없습니다. 관리자에서 목표를 설정하세요.</div>`}
        </article>

        <article class="analytics-panel roi-panel">
          <div class="analytics-panel-head"><div><span class="eyebrow">VALUE</span><h2>제안 효과 분석</h2><p>투입비용과 포상금을 포함해 순효과와 ROI를 계산합니다.</p></div></div>
          <div class="roi-summary">
            <div><small>총 효과금액</small><strong>${formatCurrency(effects.effectTotal)}</strong></div>
            <div><small>총 투자비용</small><strong>${formatCurrency(effects.investment)}</strong></div>
            <div class="net"><small>순효과</small><strong>${formatCurrency(effects.netEffect)}</strong></div>
            <div class="roi"><small>ROI</small><strong>${effects.roi.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}%</strong></div>
          </div>
        </article>
      </section>

      <section class="analytics-panel top10-panel">
        <div class="analytics-panel-head"><div><span class="eyebrow">TOP 10</span><h2>우수제안 TOP 10</h2><p>${escapeHtml(selectedLabel)} · 개별 제안 기준 · 심사점수 동점은 공동순위로 표시합니다.</p></div><label>순위기준<select id="top10MetricFilter"><option value="score" ${rankingMetric === "score" ? "selected" : ""}>심사점수</option><option value="effect" ${rankingMetric === "effect" ? "selected" : ""}>효과금액</option><option value="award" ${rankingMetric === "award" ? "selected" : ""}>포상금</option></select></label></div>
        ${top10.length ? `<div class="top10-list">${top10.map((proposal, index) => `
          <button class="top10-row" data-action="detail" data-no="${escapeHtml(proposal.proposal_no)}">
            <b title="${rankingMetric==='score'?proposalRankLabel(scoreRanks[index]):(index+1)+'위'}" aria-label="${rankingMetric==='score'?proposalRankLabel(scoreRanks[index]):(index+1)+'위'}">${rankingMetric==='score'?scoreRanks[index].rank:index+1}</b><span><strong>${escapeHtml(proposal.title)}</strong><small>${escapeHtml(proposal.proposal_no)} · ${escapeHtml(proposal.proposer_name)} · ${escapeHtml(proposal.department)}${rankingMetric==='score'&&scoreRanks[index].tied?' · '+proposalRankLabel(scoreRanks[index]):''}</small></span><em>${rankingMetric === "effect" ? formatCurrency(proposal.effect_amount) : rankingMetric === "award" ? formatCurrency(proposal.award_amount) : `${Number(proposal.score || 0)}점`}</em>
          </button>`).join("")}</div>` : `<div class="analytics-empty">선택 기준에 해당하는 제안이 없습니다.</div>`}
      </section>

      <section class="analytics-layout">
        <article class="analytics-panel monthly-panel">
          <div class="analytics-panel-head">
            <div><span class="eyebrow">MONTHLY</span><h2>월별 제안실적</h2><p>월별 건수와 세 가지 금액을 함께 비교합니다.</p></div>
            <span class="analytics-count">${report.monthly.reduce((sum, row) => sum + row.count, 0).toLocaleString("ko-KR")}건</span>
          </div>
          <div class="analytics-list monthly-list">
            ${analyticsRows(report.monthly, "월별 집계자료가 없습니다.")}
          </div>
        </article>

        <div class="analytics-side-stack">
          <article class="analytics-panel department-panel">
            <div class="analytics-panel-head">
              <div><span class="eyebrow">DEPARTMENT</span><h2>부서별 제안실적</h2><p>제안건수가 많은 부서 순으로 표시합니다.</p></div>
              <span class="analytics-count">${report.departments.length.toLocaleString("ko-KR")}개 부서</span>
            </div>
            <div class="analytics-list department-list">
              ${analyticsRows(report.departments, "부서별 집계자료가 없습니다.")}
            </div>
          </article>

          <section class="dashboard-highlight-list" aria-label="우수 제안 하이라이트">
            <article class="dashboard-highlight-card top-proposer-card">
              <div class="highlight-card-icon" aria-hidden="true">★</div>
              <div class="highlight-card-body">
                <span class="eyebrow">MOST ADOPTED</span>
                <h2>최다채택</h2>
                ${highlights.topAdopter ? `
                  <div class="highlight-winner-row">
                    <div><strong>${escapeHtml(highlights.topAdopter.name)}</strong><span>${escapeHtml(highlights.topAdopter.department)}</span></div>
                    <b>${highlights.topAdopter.adoptedCount.toLocaleString("ko-KR")}건</b>
                  </div>
                  <dl class="highlight-stats"><div><dt>등록 제안</dt><dd>${highlights.topAdopter.count.toLocaleString("ko-KR")}건</dd></div><div><dt>채택률</dt><dd>${Math.round(highlights.topAdopter.adoptedCount/highlights.topAdopter.count*100)}%</dd></div></dl>
                  <button class="highlight-link" data-search="${escapeHtml(highlights.topAdopter.name)}">채택 1위 제안내역 보기 ›</button>
                ` : `<div class="highlight-empty">선택 기간에 최종 채택된 제안이 없습니다.</div>`}
                ${highlights.topProposer ? `<div class="highlight-subleader"><span>최다제안 · 등록건수 1위</span><strong>${escapeHtml(highlights.topProposer.name)} <b>${highlights.topProposer.count.toLocaleString("ko-KR")}건</b></strong></div>` : ''}
                <p class="highlight-rule">최다채택은 확정 채택건수 기준 · 동률 시 등록건수·점수합계 순</p>
              </div>
            </article>

            <article class="dashboard-highlight-card best-proposal-card">
              <div class="highlight-card-icon" aria-hidden="true">♛</div>
              <div class="highlight-card-body">
                <span class="eyebrow">BEST IDEA</span>
                <h2>최우수제안</h2>
                ${highlights.bestProposal ? `
                  <div class="best-proposal-title">
                    <span>${escapeHtml(highlights.bestProposal.proposal_no)}</span>
                    <strong>${escapeHtml(highlights.bestProposal.title)}</strong>
                    <small>${escapeHtml(highlights.bestProposal.proposer_name)} · ${escapeHtml(highlights.bestProposal.department)}</small>
                  </div>
                  <dl class="highlight-stats best-stats">
                    <div><dt>심사점수</dt><dd>${highlights.bestProposal.score.toLocaleString("ko-KR")}점</dd></div>
                    <div><dt>포상금</dt><dd>${formatCurrency(highlights.bestProposal.award_amount)}</dd></div>
                    <div><dt>효과금액</dt><dd>${formatCurrency(highlights.bestProposal.effect_amount)}</dd></div>
                  </dl>
                  <button class="highlight-link" data-action="detail" data-no="${escapeHtml(highlights.bestProposal.proposal_no)}">제안 상세보기 ›</button>
                ` : `
                  <div class="highlight-empty">심사점수가 입력된 제안이 없습니다.</div>
                `}
                <p class="highlight-rule">심사점수 기준 · 동률 시 효과금액과 포상금 순</p>
              </div>
            </article>
          </section>
        </div>
      </section>

      <section class="analytics-panel department-month-panel">
        <div class="analytics-panel-head">
          <div><span class="eyebrow">DEPARTMENT × MONTH</span><h2>부서별 월 제안실적</h2><p>${report.selectedYear === "all" ? "연도를 선택하면 부서별 1~12월 제안건수를 비교할 수 있습니다." : `${report.selectedYear}년 부서별 월 제안건수와 연간 합계를 비교합니다.`}</p></div>
          <span class="analytics-count">${report.selectedYear === "all" ? "연도 선택" : `${departmentMonthly.departments.length.toLocaleString("ko-KR")}개 부서`}</span>
        </div>
        ${departmentMonthlyTable(departmentMonthly)}
      </section>

      <section class="analytics-panel yearly-panel">
        <div class="analytics-panel-head">
          <div><span class="eyebrow">YEARLY</span><h2>연도별 종합현황</h2><p>전체 연도의 제안건수와 금액 합계를 비교합니다.</p></div>
        </div>
        ${analyticsTable(report.yearly, "연도")}
      </section>

      <section class="analytics-panel department-table-panel">
        <div class="analytics-panel-head">
          <div><span class="eyebrow">DETAIL TABLE</span><h2>${escapeHtml(selectedLabel)} 부서별 상세표</h2><p>표 형태로 정확한 건수와 금액을 확인합니다.</p></div>
        </div>
        ${analyticsTable(report.departments, "부서")}
      </section>
    </section>
  `;
  questionSearch.mount();
}

function getFiltersFromUrl() {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  return {
    query: params.get("q") || "",
    year: params.get("year") || "all",
    workflow: params.get("workflow") || "total",
    category: params.get("category") || "",
    department: params.get("department") ? normalizeDepartmentName(params.get("department")) : "",
    reviewResult: params.get("review") || "",
    implementationStatus: params.get("implementation") || "",
  };
}

let thirdReviewListRequestId = 0;

function renderListItems(proposals, {showProcessing=false}={}) {
  const groups=showProcessing?Object.entries(PROCESSING_LABELS).map(([key,label])=>({label,count:proposals.filter(p=>processingGroup(p)===key).length})).filter(x=>x.count>0):[];
  return `<div class="result-bar"><strong>${proposals.length}건</strong><span>검색 결과</span></div>
    ${showProcessing&&groups.length?`<p class="ws-processing-summary" role="status">${groups.map(x=>escapeHtml(x.label)+' '+x.count+'건').join(' · ')}</p>`:''}
    ${proposals.length
      ? `<div class="proposal-grid">${proposals.map(proposalCard).join("")}</div>`
      : `<div class="empty-state"><h2>검색 결과가 없습니다.</h2><p>현재 조건에 맞는 제안이 없습니다. 현황 또는 연도 조건을 확인하세요.</p></div>`}`;
}

async function hydrateThirdReviewList(candidates, requestId) {
  const target = () => {
    if (requestId !== thirdReviewListRequestId || getFiltersFromUrl().workflow !== "third-review" || routeParts()[0] !== "list") return null;
    return document.querySelector("#filteredProposalResults");
  };
  if (!candidates.length) {
    const node = target();
    if (node) node.innerHTML = renderListItems([]);
    return;
  }
  // Use the very same executive step/approval record that gates the 3rd evaluation form.
  const executiveStep = (state.approvalSteps || []).find(s => s.role_name === "해당부서 임원" && s.active !== false);
  if (!executiveStep) {
    const node = target();
    if (node) node.innerHTML = `<div class="empty-state"><h2>임원 결재단계를 확인하지 못했습니다.</h2><p>결재 설정 또는 조회 권한을 확인한 뒤 다시 조회하세요. 확인되지 않은 건을 임의로 3차 심사대기로 표시하지 않습니다.</p><button type="button" class="button button-secondary" data-action="retry-third-review">다시 확인</button></div>`;
    return;
  }
  try {
    const ready = await selectThirdReviewReady(candidates, state.approvalSteps, id => store.getApprovalRecords(id));
    const node = target();
    if (node) node.innerHTML = renderListItems(ready);
  } catch (error) {
    const node = target();
    if (node) node.innerHTML = `<div class="empty-state"><h2>3차 심사대기를 확인할 수 없습니다.</h2><p>임원 승인기록 조회가 실패해 결과 건수를 표시하지 않았습니다. 잠시 후 다시 조회하세요.</p><button type="button" class="button button-secondary" data-action="retry-third-review">다시 확인</button></div>`;
  }
}

function renderList() {
  const filters = getFiltersFromUrl();
  const proposals = filterProposals(state.proposals, filters);
  const departments = [...new Set(state.proposals.map((item) => normalizeDepartmentName(item.department)))].sort((a,b)=>a.localeCompare(b,"ko"));
  const years = dashboardBreakdown(state.proposals, "all").years;
  const workflowLabels = { total: "전체 제안", processing: "처리할 제안", "processing-legacy": "과거 심사결과 확인", "processing-reassessment": "재평가 대기", pending: "심사 대기", "third-review": "3차 심사대기 · 2차 50점 이상", "auto-count": "건수처리 후보 · 3차 미심사", "below-standard": "기준미달 · 50점 미만", "overdue-review": "장기 미심사", adopted: "채택", "overdue-implementation": "시행 지연", completed: "실시 완료" };
  const yearLabel = filters.year === "all" ? "전체 연도" : `${filters.year}년`;
  const workflowLabel = workflowLabels[filters.workflow] || "전체 제안";

  main.innerHTML = `
    <section class="page-header">
      <div><span class="eyebrow">PUBLIC DATABASE</span><h1>제안 접수현황</h1><p>제안명·문제점·개선방안·효과·제안자·부서를 통합 검색합니다.</p></div>
      <button class="button button-primary" data-route="new">새 제안 작성</button>
    </section>

    <div class="active-filter-summary">
      <span>현재 조회</span><strong>${escapeHtml(yearLabel)}</strong><i>·</i><strong>${escapeHtml(workflowLabel)}</strong>
    </div>

    <section class="filter-panel">
      <form id="filterForm">
        <div class="filter-search">
          <label for="listQuery">통합검색</label>
          <div class="search-input-wrap">
            <span>⌕</span>
            <input id="listQuery" name="query" value="${escapeHtml(filters.query)}" placeholder="제안번호, 제안명, 내용, 이름, 부서 검색">
          </div>
        </div>
        <div class="filter-grid">
          <label>조회연도
            <select name="year">
              <option value="all" ${filters.year === "all" ? "selected" : ""}>전체 연도</option>
              ${years.map((year) => `<option value="${year}" ${filters.year === year ? "selected" : ""}>${year}년</option>`).join("")}
            </select>
          </label>
          <label>현황
            <select name="workflow">
              <option value="total" ${filters.workflow === "total" ? "selected" : ""}>전체 제안</option>
              <option value="processing" ${filters.workflow === "processing" ? "selected" : ""}>처리할 제안 (전체 미처리)</option>
              <option value="pending" ${filters.workflow === "pending" ? "selected" : ""}>전체 심사대기</option>
              <option value="processing-legacy" ${filters.workflow === "processing-legacy" ? "selected" : ""}>과거 심사결과 확인</option>
              <option value="processing-reassessment" ${filters.workflow === "processing-reassessment" ? "selected" : ""}>재평가 대기</option>
              <option value="third-review" ${filters.workflow === "third-review" ? "selected" : ""}>3차 심사대기 (2차 50점 이상·임원 승인)</option>
              <option value="auto-count" ${filters.workflow === "auto-count" ? "selected" : ""}>건수처리 후보 · 3차 미심사 (2차 50~64점)</option>
              <option value="below-standard" ${filters.workflow === "below-standard" ? "selected" : ""}>기준미달 (2차 50점 미만)</option>
              <option value="overdue-review" ${filters.workflow === "overdue-review" ? "selected" : ""}>장기 미심사(7일+)</option>
              <option value="adopted" ${filters.workflow === "adopted" ? "selected" : ""}>채택</option>
              <option value="overdue-implementation" ${filters.workflow === "overdue-implementation" ? "selected" : ""}>시행 지연(30일+)</option>
              <option value="completed" ${filters.workflow === "completed" ? "selected" : ""}>실시 완료</option>
            </select>
          </label>
          <label>제안종류
            <select name="category">
              <option value="">전체</option>
              ${["개선", "안전"].map((v) => `<option ${filters.category === v ? "selected" : ""}>${v}</option>`).join("")}
            </select>
          </label>
          <label>부서
            <select name="department">
              <option value="">전체</option>
              ${departments.map((v) => `<option ${filters.department === v ? "selected" : ""}>${escapeHtml(v)}</option>`).join("")}
            </select>
          </label>
          <label>심사결과
            <select name="reviewResult">
              <option value="">전체</option>
              ${REVIEW_RESULTS.map((v) => `<option ${filters.reviewResult === v ? "selected" : ""}>${v}</option>`).join("")}
            </select>
          </label>
          <label>실시상태
            <select name="implementationStatus">
              <option value="">전체</option>
              ${IMPLEMENTATION_STATUSES.map((v) => `<option ${filters.implementationStatus === v ? "selected" : ""}>${v}</option>`).join("")}
            </select>
          </label>
        </div>
        <div class="filter-actions">
          <button class="button button-primary" type="submit">검색 적용</button>
          <button class="button button-ghost" type="button" data-action="clear-filter">초기화</button>
        </div>
      </form>
    </section>

    <section class="section" id="filteredProposalResults" aria-live="polite">
      ${filters.workflow === "third-review"
        ? `<div class="loading-card"><div class="spinner"></div><p>해당부서 임원 승인기록을 확인하고 있습니다. 확인된 3차 심사 대상만 표시합니다.</p></div>`
        : renderListItems(proposals,{showProcessing:filters.workflow.startsWith("processing")})}
    </section>
  `;
  const requestId = ++thirdReviewListRequestId;
  if (filters.workflow === "third-review") void hydrateThirdReviewList(proposals, requestId);
}

function employeeOptions(selectedName = "", selectedDepartment = "") {
  const matches = state.employees.filter(e => e.name === selectedName && e.department === selectedDepartment);
  const rows = state.employees.map((employee) => `
    <option value="${escapeHtml(employee.name)}" data-department="${escapeHtml(employee.department)}" data-employee-no="${escapeHtml(employee.employee_no || '')}" data-employee-id="${escapeHtml(employee.id || '')}" ${matches.length === 1 && employee.name === selectedName && employee.department === selectedDepartment ? "selected" : ""}>
      ${escapeHtml(employee.name)} · ${escapeHtml(employee.department)}${employee.employee_no ? ' · ' + escapeHtml(employee.employee_no) : ''}
    </option>
  `).join("");
  // Preserve an existing proposal's original author when the current active roster changed.
  const historical = selectedName && selectedDepartment && matches.length !== 1
    ? `<option selected value="${escapeHtml(selectedName)}" data-department="${escapeHtml(selectedDepartment)}" data-legacy="true">${escapeHtml(selectedName)} · ${escapeHtml(selectedDepartment)} (기존 제안자)</option>` : '';
  return rows + historical;
}

function renderSimilar(title, excludeNo = "") {
  if (!title?.trim()) return "";
  const form = $("#proposalForm");
  const draft = {
    title,
    current_problem: richTextPlainText(form?.elements?.current_problem?.value || ""),
    improvement_plan: richTextPlainText(form?.elements?.improvement_plan?.value || ""),
    expected_effect: richTextPlainText(form?.elements?.expected_effect?.value || ""),
  };
  const similar = findSimilarProposals(state.proposals, draft, { excludeProposalNo: excludeNo, limit: 5 });
  if (!similar.length) return `<p class="similar-empty">유사도가 높은 기존 제안이 없습니다.</p>`;
  return similar.map((proposal) => `
    <button type="button" class="similar-item" data-action="detail" data-no="${escapeHtml(proposal.proposal_no)}">
      <strong>${escapeHtml(proposal.title)}</strong>
      <span>${escapeHtml(proposal.proposal_no)} · ${escapeHtml(proposal.department)} · ${escapeHtml(proposal.proposer_name)} · <b>유사도 ${proposal.similarity}%</b></span>
    </button>
  `).join("");
}

function syncImplementationDateField() {
  const statusSelect = $("#implementationStatus");
  const dateInput = $("#implementedDateInput");
  const dateField = $("#implementedDateField");
  if (!statusSelect || !dateInput || !dateField) return;

  const isCompleted = statusSelect.value === "완료";
  dateInput.disabled = !isCompleted;
  dateInput.required = isCompleted;
  dateField.classList.toggle("is-disabled", !isCompleted);

  if (!isCompleted) {
    dateInput.value = "";
  }
}

function renderProposalForm(proposalNo = "") {
  proposalDraft?.destroy();proposalDraft=null;
  const proposal = proposalNo ? state.proposals.find((item) => item.proposal_no === proposalNo) : null;
  if (proposalNo && !proposal) {
    main.innerHTML = `<div class="empty-state"><h2>제안을 찾지 못했습니다.</h2><button class="button button-primary" data-route="list">목록으로</button></div>`;
    return;
  }

  const isEdit = Boolean(proposal);
  const recoveryOnly=!isEdit&&!operationsUI.canStartNew();
  initializeFormImageSelections(proposal);
  main.innerHTML = `
    <section class="page-header">
      <div>
        <span class="eyebrow">${isEdit ? "EDIT PROPOSAL" : "NEW PROPOSAL"}</span>
        <h1>${isEdit ? `${escapeHtml(proposal.proposal_no)} 제안 수정` : recoveryOnly ? "임시저장·접수 결과 확인" : "새 제안 작성"}</h1>
        <p>${isEdit ? "4자리 수정번호로 변경합니다. 결재 반려 건은 수정 저장과 동시에 해당 결재단계로 자동 재상신됩니다." : recoveryOnly ? "현재 신규 접수가 열려 있지 않습니다. 임시저장한 내용을 복원하거나, 앞서 제출한 제안의 접수 결과를 확인할 수 있습니다." : "제출 즉시 접수현황에 공개됩니다. 회사 기밀이나 개인정보는 입력하지 마세요."}</p>
      </div>
      <button class="button button-ghost" data-route="list">접수현황 보기</button>
    </section>

    <form id="proposalForm" class="proposal-form" data-edit="${isEdit ? "true" : "false"}" data-no="${escapeHtml(proposalNo)}">
      <input class="honeypot" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">

      ${isEdit ? `
        <section class="form-section form-section-pin">
          <div class="form-section-title"><span>🔐</span><div><h2>수정 확인</h2><p>제출할 때 설정한 4자리 수정번호를 입력하세요.</p></div></div>
          <label class="field compact">수정번호
            <input name="edit_pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" required placeholder="4자리 숫자">
          </label>
        </section>` : ""}

      <section class="form-section">
        <div class="form-section-title"><span>01</span><div><h2>제안자 정보</h2><p>이름을 검색해 직원을 선택하면 부서가 자동 입력됩니다.</p></div></div>
        <div class="form-grid three">
          <div class="field"><label for="employeeSearchInput">제안자 <b>*</b></label>
            <select id="employeeSelect" aria-label="제안자 선택" name="proposer_name" required>
              <option value="">직원 선택</option>
              ${employeeOptions(proposal?.proposer_name, proposal?.department)}
            </select>
          </div>
          <label class="field">부서
            <input id="departmentInput" name="department" value="${escapeHtml(proposal?.department || "")}" readonly required>
          </label>
          <label class="field">제안종류 <b>*</b>
            <select name="category" required>
              ${["개선", "안전"].map((v) => `<option ${proposal?.category === v ? "selected" : ""}>${v}</option>`).join("")}
            </select>
          </label>
        </div>
      </section>

      <section class="form-section">
        <div class="form-section-title"><span>02</span><div><h2>제안 핵심내용</h2><p>검색이 잘 되도록 설비·공정·문제점을 제목에 포함하세요.</p></div></div>
        <label class="field">제안명 <b>*</b>
          <input id="proposalTitle" name="title" value="${escapeHtml(proposal?.title || "")}" maxlength="120" required placeholder="예: 산처리 에어건 노즐 교체로 작업시간 단축">
        </label>
        <div class="similar-box">
          <div><strong>유사 제안 자동검색</strong><span>입력한 제목을 기준으로 기존 DB를 확인합니다.</span></div>
          <div id="similarResults">${renderSimilar(proposal?.title || "", proposalNo)}</div>
        </div>
      </section>

      <section class="form-section comparison-section">
        <div class="form-section-title"><span>03</span><div><h2>개선 전·후 비교</h2><p>현재 문제와 개선방안을 구체적으로 작성하고 사진을 첨부하세요.</p></div></div>
        <div class="comparison-grid">
          <div class="comparison-card before">
            <div class="comparison-label">BEFORE · 개선 전</div>
            <div class="field rich-field"><span class="rich-field-label">현재 문제점 <b>*</b></span>
              ${richEditorMarkup({ id:"currentProblemEditor", name:"current_problem", value:proposal?.current_problem || "", placeholder:"어떤 문제가 있고, 왜 불편하거나 위험한지 작성" })}
            </div>
            <label class="upload-box image-add-box">개선 전 사진 추가
              <input id="beforeImages" type="file" accept="image/jpeg,image/png,image/webp" multiple>
              <span>한 장씩 여러 번 추가하거나 여러 장을 한꺼번에 선택할 수 있습니다.</span>
              <small id="beforeImageCount" class="image-count">0/${MAX_IMAGES_PER_SECTION}장</small>
            </label>
            <div id="beforePreview" class="preview-grid editable-preview-grid"></div>
          </div>

          <div class="comparison-arrow">→</div>

          <div class="comparison-card after">
            <div class="comparison-label">AFTER · 개선 후</div>
            <div class="field rich-field"><span class="rich-field-label">개선방안 <b>*</b></span>
              ${richEditorMarkup({ id:"improvementPlanEditor", name:"improvement_plan", value:proposal?.improvement_plan || "", placeholder:"무엇을 어떻게 바꿀지 구체적으로 작성" })}
            </div>
            <label class="upload-box image-add-box">개선 후·참고 사진 추가
              <input id="afterImages" type="file" accept="image/jpeg,image/png,image/webp" multiple>
              <span>한 장씩 여러 번 추가할 수 있으며, 실시 전이면 도면·예시 사진도 가능합니다.</span>
              <small id="afterImageCount" class="image-count">0/${MAX_IMAGES_PER_SECTION}장</small>
            </label>
            <div id="afterPreview" class="preview-grid editable-preview-grid"></div>
          </div>
        </div>
      </section>

      <section class="form-section">
        <div class="form-section-title"><span>04</span><div><h2>효과 및 비용</h2><p>정량효과가 없더라도 안전·품질·작업성 개선 내용을 작성하세요.</p></div></div>
        <div class="field rich-field"><span class="rich-field-label">기대효과 <b>*</b></span>
          ${richEditorMarkup({ id:"expectedEffectEditor", name:"expected_effect", value:proposal?.expected_effect || "", placeholder:"예: 작업시간 1회당 10분 단축, 비산 위험 감소, 불량 방지" })}
        </div>
        <div class="form-grid two">
          <label class="field compact">예상 투입비용(원)
            <input name="cost_amount" type="number" min="0" step="1000" value="${Number(proposal?.cost_amount || 0)}">
          </label>
          <label class="field compact">제안자 예상 효과금액(원)
            <input name="proposer_effect_amount" type="number" min="0" step="1000" value="${Number(proposal?.proposer_effect_amount || 0)}" placeholder="예: 2920000">
            <small class="field-help">심사 시 관리자가 산정 근거를 확인하고 최종 효과금액을 확정합니다.</small>
          </label>
        </div>
      </section>

      <section class="form-section evaluation-section">
        <div class="form-section-title"><span>05</span><div><h2>1차 제안평가</h2><p>제안자가 엑셀 평가표와 동일한 기준으로 직접 평가합니다. 6개 항목을 모두 1~10점으로 입력하세요.</p></div></div>
        <button type="button" class="evaluation-guide-link" data-evaluation-guide-open aria-haspopup="dialog">평가 기준·절차 보기</button>
        ${renderEvaluationTable("first", proposal?.first_evaluation || {}, { title:"제안 평가표", subtitle:"1차 평가 · 제안자 자기평가" })}
        ${firstEvaluationCriteriaMarkup(proposal?.first_evaluation || {})}
        <div class="evaluation-lock-note evaluation-ready-note">작성자는 자기평가 점수를 입력하면서 50점 기준을 즉시 확인할 수 있습니다. 자기평가 총점이 50점 이상이어야 등록·수정할 수 있습니다.</div>
      </section>

      <section class="form-section implementation-section">
        <div class="form-section-title"><span>06</span><div><h2>제안 실시현황</h2><p>제안이 현재 어느 단계인지 선택하세요. 완료된 경우 실제 실시일을 입력합니다.</p></div></div>
        <div class="form-grid two implementation-grid">
          <label class="field">실시상태 <b>*</b>
            <select id="implementationStatus" name="implementation_status" required>
              ${IMPLEMENTATION_STATUSES.map((status) => `<option value="${status}" ${(proposal?.implementation_status || "미실시") === status ? "selected" : ""}>${status}</option>`).join("")}
            </select>
          </label>
          <label id="implementedDateField" class="field">실시일 <b>*</b>
            <input id="implementedDateInput" name="implemented_date" type="date" value="${escapeHtml(proposal?.implemented_date || "")}">
            <small class="field-help">‘완료’ 상태일 때만 실시일이 저장됩니다.</small>
          </label>
        </div>
      </section>

      ${!isEdit ? `
        <section class="form-section form-section-pin">
          <div class="form-section-title"><span>07</span><div><h2>수정번호 설정</h2><p>심사 시작 전 본인 제안을 수정할 때 사용합니다.</p></div></div>
          <label class="field compact">4자리 수정번호 <b>*</b>
            <input name="edit_pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" required placeholder="예: 1234">
          </label>
        </section>` : ""}

      <div class="form-submit-bar">
        <label class="check-label"><input type="checkbox" required> 입력 내용과 사진이 전체 공개되는 것에 동의합니다.</label>
        <div>
          <button type="button" class="button button-ghost" data-route="list">취소</button>
          <button type="submit" class="button button-primary">${isEdit ? "수정 저장" : "제안 제출"}</button>
        </div>
      </div>
    </form>
  `;
  authorPicker?.destroy();
  authorPicker = mountEmployeePicker($("#employeeSelect"));
  renderFormImagePreview("before");
  renderFormImagePreview("after");
  syncImplementationDateField();
  operationsUI.syncChrome();
  const form=$("#proposalForm");
  proposalDraft=mountProposalDraft(form,{
    key:isEdit?`edit:${proposalNo}`:'new',sourceUpdatedAt:proposal?.updated_at||null,
    recoveryOnly,preferSaved:!isEdit&&new URLSearchParams(location.hash.split('?')[1]||'').get('resume')==='1',
    onStateChange:()=>operationsUI.syncChrome(),
    onManualSave:({leave})=>{showToast('임시저장 완료 · 현재 브라우저에서 이어서 작성할 수 있습니다.');if(leave)go(isEdit?`detail/${encodeURIComponent(proposalNo)}`:'dashboard');},
    onManualSaveError:()=>showToast('임시저장을 완료하지 못했습니다. 작성 내용을 확인하세요.','error'),
    syncEditors:syncAllRichEditors,sanitizeHtml:sanitizeRichTextHtml,
    readImages:()=>formImageSelections,
    restoreImages:images=>{formImageSelections=images;renderFormImagePreview('before');renderFormImagePreview('after');},
    restoreEditors:restoredForm=>{
      $$('.rich-text-editor',restoredForm).forEach(editor=>{editor.innerHTML=sanitizeRichTextHtml(restoredForm.elements[editor.dataset.richField]?.value||'');});
      authorPicker?.destroy();authorPicker=mountEmployeePicker($('#employeeSelect'));
      syncImplementationDateField();updateEvaluationTotalFromForm(restoredForm,'first');
      const similar=$('#similarResults');if(similar)similar.innerHTML=renderSimilar(restoredForm.elements.title?.value||'',proposalNo);
    },
  });
}

function renderDetail(proposalNo) {
  const proposal = state.proposals.find((item) => item.proposal_no === proposalNo);
  if (!proposal) {
    main.innerHTML = `<div class="empty-state"><h2>제안을 찾지 못했습니다.</h2><button class="button button-primary" data-route="list">목록으로</button></div>`;
    return;
  }

  main.innerHTML = `
    <section class="detail-header" data-detail-proposal="${escapeHtml(proposal.proposal_no)}">
      <button class="back-link" data-route="list">← 접수현황</button>
      <div class="detail-title-row">
        <div>
          <div class="proposal-meta">
            <strong>${escapeHtml(proposal.proposal_no)}</strong>
            <span>${escapeHtml(formatDate(proposal.received_date))}</span>
            <span>${escapeHtml(proposal.category)}제안</span>
          </div>
          <h1>${escapeHtml(proposal.title)}</h1>
          <p><button class="detail-proposer-link" data-route="${escapeHtml(personProposalRoute(proposal))}"><strong>${escapeHtml(proposal.proposer_name)}</strong></button> · ${escapeHtml(proposal.department)}</p>
        </div>
        <div class="detail-actions">
          ${statusBadge(proposal.status)}
          ${statusBadge(proposal.review_result)}
          <button class="button button-ghost print-open-button" data-action="print-proposal" data-no="${escapeHtml(proposal.proposal_no)}">제안서 인쇄</button>
          ${!proposal.locked && proposal.status === "접수"
            ? `<button id="proposerEditButton" class="button button-secondary" data-route="edit/${escapeHtml(proposal.proposal_no)}">제안자 수정</button>
               <button id="proposerDeleteButton" class="button button-ghost proposer-delete-button" data-action="delete-own-proposal" data-no="${escapeHtml(proposal.proposal_no)}">제안자 삭제</button>`
            : ""}
          ${state.admin?.isSystemAdmin ? `${proposal.approval_required===false&&proposal.payment_status!=="완료"?`<button class="button button-primary" data-route="admin/legacy-score/${escapeHtml(proposal.id)}">기존 심사점수 등록·대표상신</button>`:""}
        <button class="button button-primary" data-route="admin/content/${escapeHtml(proposal.id)}">관리자 내용 수정</button>` : ""}
          ${state.admin?.isSystemAdmin ? `<button class="button button-secondary" data-route="admin/score/${escapeHtml(proposal.id)}">1·2·3차 평가 수정</button>` : ""}
          <button id="rejectedResubmitButton" hidden class="button button-secondary" data-route="edit/${escapeHtml(proposal.proposal_no)}">반려 수정·재상신</button>
        </div>
      </div>
    </section>

    ${contentCorrectionNotice(proposal)}
    <section class="detail-summary-grid">
      <div><small>심사결과</small>${statusBadge(proposal.review_result)}</div>
      <div><small>실시상태</small>${statusBadge(proposal.implementation_status)}</div>
      <div><small>점수</small><strong>${proposal.score ?? "-"}${proposal.score != null ? "점" : ""}</strong></div>
      <div><small>포상금</small><strong>${formatCurrency(proposal.award_amount)}</strong></div>
      <div><small>지급상태</small>${statusBadge(proposal.payment_status)}</div>
      <div><small>제안자 예상 효과금액</small><strong>${formatCurrency(proposal.proposer_effect_amount)}</strong></div>
      <div><small>심사 확정 효과금액</small><strong>${formatCurrency(proposal.effect_amount)}</strong></div>
    </section>

    <section class="detail-operation-card evaluation-summary-card evaluation-flow-detail">
      <div class="section-heading"><div><span class="eyebrow">EVALUATION</span><h2>1·2·3차 평가</h2><p>1차 본인평가 → 2차 팀장평가 → 3차 심사위원 평가 순서로 확인합니다. 2차 50점 이상은 임원 승인 후 3차 심사에서 최종 결과를 결정합니다.</p></div></div>
      ${renderEvaluationComparison(proposal)}
      ${renderStoredEvaluationStage(proposal, 1, { prefix: "detail" })}
      ${renderStoredEvaluationStage(proposal, 2, { prefix: "detail" })}
      ${renderStoredEvaluationStage(proposal, 3, { prefix: "detail" })}
    </section>

    <section class="detail-comparison">
      <article class="detail-column before">
        <div class="comparison-label">BEFORE · 개선 전</div>
        <h2>현재 문제점</h2>
        ${renderRichText(proposal.current_problem)}
        ${renderImages(proposal.before_images, "개선 전 사진")}
      </article>
      <article class="detail-column after">
        <div class="comparison-label">AFTER · 개선 후</div>
        <h2>개선방안</h2>
        ${renderRichText(proposal.improvement_plan)}
        ${renderImages(proposal.after_images, "개선 후 사진")}
      </article>
    </section>

    <section class="detail-effect">
      <div><span class="eyebrow">EXPECTED EFFECT</span><h2>기대효과</h2>${renderRichText(proposal.expected_effect)}</div>
      <div class="effect-cost">
        <small>예상 투입비용</small><strong>${formatCurrency(proposal.cost_amount)}</strong>
        <small>제안자 예상 효과금액</small><strong>${formatCurrency(proposal.proposer_effect_amount)}</strong>
      </div>
    </section>

    <div data-workflow-proposal="${escapeHtml(proposal.id)}"></div>
    <section class="detail-operations-grid">
      <article class="detail-operation-card timeline-card">
        <div class="section-heading"><div><span class="eyebrow">TIMELINE</span><h2>진행상태 타임라인</h2></div></div>
        <div id="timelineContent" class="proposal-timeline"><div class="analytics-empty">저장된 진행이력을 확인하고 있습니다.</div></div>
      </article>
      <article class="detail-operation-card proposer-performance-card">
        <div class="section-heading"><div><span class="eyebrow">PERSONAL</span><h2>개인 제안실적</h2></div><button class="button button-ghost button-small" data-route="${escapeHtml(personProposalRoute(proposal))}">전체보기</button></div>
        <div id="personMiniPerformance" class="personal-mini-grid"><span>개인 실적 확인 중…</span></div>
      </article>
    </section>

    <section class="detail-operation-card approval-progress-card">
      <div class="section-heading"><div><span class="eyebrow">APPROVAL</span><h2>전자결재 진행</h2></div></div>
      <div id="rejectionResubmitNotice"></div>
      <div id="approvalContent"><div class="analytics-empty">전자결재 기록을 확인하고 있습니다.</div></div>
    </section>

    <section class="review-box">
      <div>
        <span class="eyebrow">REVIEW</span>
        <h2>심사 및 실시정보</h2>
      </div>
      <dl>
        <div><dt>시행부서</dt><dd>${escapeHtml(proposal.implementing_department || "-")}</dd></div>
        <div><dt>실시일</dt><dd>${escapeHtml(formatDate(proposal.implemented_date))}</dd></div>
        <div><dt>심사의견</dt><dd>${escapeHtml(proposal.review_comment || "등록된 심사의견이 없습니다.")}</dd></div>
      </dl>
    </section>
  `;
  hydrateDetailOperations(proposal).catch((error) => console.warn("V2 상세정보를 불러오지 못했습니다.", error));
}

function renderTimelineRows(rows) {
  if (!rows?.length) return `<div class="analytics-empty">기록된 진행이력이 없습니다.</div>`;
  return rows.map((row, index) => `
    <div class="timeline-item ${index === rows.length - 1 ? "current" : ""}">
      <span class="timeline-dot"></span>
      <div><strong>${escapeHtml(row.stage || "-")}</strong><small>${escapeHtml(formatDate(String(row.happened_at || row.date || "").slice(0,10)))} · ${escapeHtml(row.actor_name || row.actor || "-")}</small><p>${escapeHtml(row.detail || "")}</p></div>
    </div>`).join("");
}

function renderApprovalProgress(steps, records, {error=null,belowStandard=false}={}) {
  if(error)return `<div class="workflow-error" role="alert">결재 단계 설정을 불러오지 못했습니다. <button class="button button-small" data-action="retry-approval-steps">다시 조회</button></div>`;
  if (!steps?.length) return `<div class="analytics-empty">전자결재 단계가 설정되지 않았습니다.</div>`;
  const activeSteps = steps.filter((step) => step.active !== false).sort((a,b)=>Number(a.step_order)-Number(b.step_order));
  const recordMap = new Map((records || []).map((row) => [String(row.step_id), row]));
  return `<div class="approval-progress">${activeSteps.map((step) => {
    const record = recordMap.get(String(step.id));
    const status = record?.status || "기록 없음";
    const isAutoAuthor = step.auto_author === true;
    const excluded=belowStandard && Number(step.step_order)>2 && status==="대기" && !record?.acted_at && !record?.approver_name;
    const statusLabel = excluded ? "대상 제외" : isAutoAuthor && status === "승인" ? "작성완료" : status;
    const signer = excluded ? "2차 기준미달로 종결" : record?.approver_name || record?.assigned_name || (record ? (isAutoAuthor ? "제안자 자동작성" : "결재자 미지정") : "확인 필요");
    return `<div class="approval-step ${status === "승인" ? "approved" : status === "반려" ? "rejected" : "pending"} ${isAutoAuthor ? "auto-author" : ""}"><span>${escapeHtml(String(step.step_order))}</span><div><strong>${escapeHtml(step.role_name)}${isAutoAuthor ? ' <em class="approval-auto-tag">자동작성</em>' : ""}</strong><small>${escapeHtml(statusLabel)} · ${escapeHtml(signer)}</small></div></div>`;
  }).join("")}</div>`;
}

function allKnownProposals() {
  const rows=new Map((personSourceData?.proposals||[]).map(row=>[String(row.id),row]));
  state.proposals.forEach(row=>rows.set(String(row.id),row));return [...rows.values()];
}

function loadPersonSource() {
  if(!personSourcePromise)personSourcePromise=loadQuestionData(store).then(source=>{personSourceData=source;return source;}).catch(error=>{personSourcePromise=null;throw error;});
  return personSourcePromise;
}

async function loadPersonPerformance(options) {
  const source=await loadPersonSource();
  let report=buildPersonPerformance(source.proposals,source.employees,options),amountsVerified=true;
  if(report.rows.length) {
    try {
      const summaries=await store.getWorkflowSummaries(report.rows.map(row=>row.id));
      const approvals=summaries.flatMap(row=>(row.records||[]).map(record=>({...record,proposal_id:row.proposal_id})));
      report=buildPersonPerformance(source.proposals,source.employees,{...options,approvals});
    } catch (_) { amountsVerified=false; }
  }
  return {report,source,amountsVerified};
}

async function hydratePersonMini(proposal,token) {
  try {
    const year=String(proposal.received_date||'').slice(0,4)||'all';
    const {report,source}=await loadPersonPerformance({name:proposal.proposer_name,year,proposalNo:proposal.proposal_no});
    const currentRank=rankProposalScores(source.proposals,year).find(row=>row.proposal.proposal_no===proposal.proposal_no);
    if(token!==detailGeneration||!isCurrentDetail(proposal.proposal_no,main))return;
    const target=$('#personMiniPerformance');if(!target)return;
    const perf=report.summary;
    const periodLabel=year==='all'?'전체 연도':escapeHtml(year)+'년';
    const currentSection=`<p class="personal-rank-heading">현재 제안 · ${escapeHtml(proposal.proposal_no)}</p><div class="current-proposal-score"><small>현재 제안 심사점수</small><strong>${currentRank?currentRank.score+'점':proposal.review_result!=='미심사'&&proposal.score!=null?escapeHtml(proposal.score)+'점':'—'}</strong></div><div class="current-proposal-score"><small>제안점수 순위</small><strong>${proposalRankLabel(currentRank)}</strong><small>${currentRank?'점수순위 대상 '+currentRank.total+'건 · '+periodLabel:'심사점수 순위 대상 없음'}</small></div><p class="personal-rank-heading">개인 누적 실적 · ${periodLabel}</p>`;
    target.innerHTML=currentSection+(perf?`<div><small>개인 제안건수</small><strong>${perf.total}건</strong></div><div><small>개인 제안건수 순위</small><strong>${perf.rank==null?'—':perf.rank+'위'}</strong></div><div><small>개인 누적 심사점수</small><strong>${perf.totalScore}점</strong></div><div><small>개인 누적점수 순위</small><strong>${perf.scoreRank==null?'—':perf.scoreRank+'위'}</strong></div><div><small>채택건수</small><strong>${perf.adopted}건</strong></div><div><small>채택률</small><strong>${perf.adoptionRate}%</strong></div><p class="personal-rank-note">제안점수 순위는 해당 제안 한 건의 심사점수 기준으로 우수제안 TOP 10과 동일합니다. 개인 누적점수 순위는 직원별 해당 연도 심사점수 합계 기준입니다. 동점은 공동순위입니다.</p>`:'<p>같은 이름의 직원이 있습니다. 전체보기에서 직원을 확인하세요.</p>');
  } catch(error) {
    if(token!==detailGeneration||!isCurrentDetail(proposal.proposal_no,main))return;
    const target=$('#personMiniPerformance');if(target)target.innerHTML=`<p>개인 실적 조회 실패 · ${escapeHtml(error.message)}</p><button class="button button-small" data-action="retry-detail" data-no="${escapeHtml(proposal.proposal_no)}">다시 조회</button>`;
  }
}

async function hydrateDetailOperations(proposal) {
  const token=++detailGeneration;
  void hydratePersonMini(proposal,token);
  const [historyResult,approvalResult]=await Promise.allSettled([store.getStatusHistory(proposal.id),store.getApprovalRecords(proposal.id)]);
  if(token!==detailGeneration||!isCurrentDetail(proposal.proposal_no,main))return;
  const retry=`<button class="button button-small" data-action="retry-detail" data-no="${escapeHtml(proposal.proposal_no)}">다시 조회</button>`;
  const timelineTarget=$('#timelineContent');
  if(timelineTarget)timelineTarget.innerHTML=historyResult.status==='fulfilled'?renderTimelineRows(historyResult.value):`<div role="alert">진행이력을 불러오지 못했습니다. ${retry}</div>`;
  const approvalTarget=$('#approvalContent'),deleteButton=$('#proposerDeleteButton'),normalEdit=$('#proposerEditButton'),resubmit=$('#rejectedResubmitButton'),notice=$('#rejectionResubmitNotice');
  if(approvalResult.status!=='fulfilled') {
    if(deleteButton)deleteButton.hidden=true;
    if(normalEdit)normalEdit.disabled=true;
    if(resubmit)resubmit.hidden=true;
    if(notice)notice.innerHTML='';
    if(approvalTarget)approvalTarget.innerHTML=`<div class="workflow-error" role="alert"><strong>결재 상태를 확인하지 못했습니다.</strong><p>조회가 완료되면 현재 단계와 수정 가능 여부를 표시합니다.</p>${retry}</div>`;
    return;
  }
  const approvals=approvalResult.value;
  if(deleteButton)deleteButton.hidden=!canProposerDeleteProposal(proposal,approvals);
  if(normalEdit)normalEdit.disabled=false;
  const rejection=rejectedApprovalInfo(approvals);
  if(rejection) {
    if(normalEdit)normalEdit.hidden=true;
    if(deleteButton)deleteButton.hidden=true;
    if(resubmit)resubmit.hidden=false;
    if(notice)notice.innerHTML=`<div class="first-eval-criteria fail"><strong>${escapeHtml(rejection.step?.role_name||'결재자')} 반려</strong> · ${escapeHtml(rejection.record?.comment||'반려사유 미입력')}<br><span>제안자가 내용을 수정해 저장하면 반려이력을 남기고 해당 결재단계로 재상신됩니다.</span></div>`;
  } else {
    if(resubmit)resubmit.hidden=true;
    if(notice)notice.innerHTML='';
  }
  if(approvalTarget)approvalTarget.innerHTML=(proposal.approval_required===true||proposal.legacy_ceo_direct===true)?renderApprovalProgress(proposal.legacy_ceo_direct===true?state.approvalSteps.filter(s=>s.role_name==='대표이사'):state.approvalSteps,approvals,{error:state.approvalStepsError,belowStandard:isBelowStandardClosed(proposal)}):'<div class="approval-not-required"><strong>기존 제안 · 전자결재 대상 아님</strong><p>저장된 심사·지급기록을 기준으로 표시합니다.</p></div>';
}

async function renderProposerProfile(name) {
  const requestedRoute=location.hash,q=new URLSearchParams(location.hash.split('?')[1]||'');
  const year=/^\d{4}$/.test(q.get('year')||'')?q.get('year'):'all';
  const options={name,year,identity:q.get('identity')||'',proposalNo:q.get('proposal')||'',department:q.get('department')||''};
  main.innerHTML='<section class="loading-card"><div class="spinner"></div><p>전체 접수자료와 직원명단을 기준으로 개인 실적을 확인합니다.</p></section>';
  try {
    const {report,source,amountsVerified}=await loadPersonPerformance(options);
    if(location.hash!==requestedRoute)return;
    const years=[...new Set([String(currentKoreaYear()),...source.proposals.map(p=>String(p.received_date||'').slice(0,4)).filter(y=>/^\d{4}$/.test(y))])].sort().reverse();
    const perf=report.summary;
    const choices=report.choices.map(person=>{const params=new URLSearchParams({year,identity:person.identity});return `<button class="button button-secondary" data-route="person/${encodeURIComponent(person.name)}?${escapeHtml(params.toString())}">${escapeHtml(person.name)} · ${escapeHtml(person.department)}${person.employeeNo?' · 사번 '+escapeHtml(person.employeeNo):person.employeeId?' · 직원 ID '+escapeHtml(person.employeeId):' · 명단 확인 필요'}</button>`;}).join('');
    main.innerHTML=`<section class="page-header"><div><span class="eyebrow">개인 제안실적</span><h1>${escapeHtml(report.name||name)} 개인 제안실적</h1><p>선택 접수연도의 전사 기준 · 제안건수는 접수건수, 개인 누적점수 순위는 직원별 저장된 심사점수 합계 기준(동점 공동순위)입니다.</p></div><button class="button button-ghost" data-route="list">접수현황</button></section>
      <section class="profile-toolbar"><label>조회연도<select id="personYearFilter" data-person="${escapeHtml(report.name||name)}" data-identity="${escapeHtml(report.identity||'')}"><option value="all" ${year==='all'?'selected':''}>전체 연도</option>${years.map(y=>`<option value="${y}" ${year===y?'selected':''}>${y}년</option>`).join('')}</select></label><span>${escapeHtml(report.department||'')}</span></section>
      ${report.ambiguous?`<section class="empty-state"><h2>직원을 선택해 주세요.</h2><p>같은 이름의 직원을 합산하지 않습니다. 부서·사번을 확인하세요.</p><div class="header-buttons">${choices}</div></section>`:perf?`<section class="metric-grid profile-metrics">${[['제안건수',perf.total+'건'],['제안건수 순위',perf.rank==null?'—':perf.rank+'위'],['누적 심사점수',perf.totalScore+'점'],['개인 누적점수 순위',perf.scoreRank==null?'—':perf.scoreRank+'위'],['채택건수',perf.adopted+'건'],['채택률',perf.adoptionRate+'%'],['심사 지급액',formatCurrency(perf.awardTotal)],['확정 효과금액',amountsVerified?formatCurrency(perf.effectTotal):'확인 필요']].map(([label,value])=>`<div class="metric-card"><div><small>${label}</small><strong>${value}</strong></div></div>`).join('')}</section>`:'<div class="analytics-empty">직원 또는 접수자료를 확인하지 못했습니다.</div>'}
      ${!amountsVerified?'<p class="workflow-error">결재내역 조회를 완료하지 못해 확정 효과금액을 표시하지 않았습니다. <button class="button button-small" data-action="refresh-person">다시 조회</button></p>':''}
      ${perf?`<section class="section"><div class="section-heading"><div><span class="eyebrow">제안내역</span><h2>${year==='all'?'전체 연도':year+'년'} · ${report.rows.length}건</h2></div></div>${report.rows.length?`<div class="proposal-grid">${report.rows.map(row=>proposalCard(row.proposal)).join('')}</div>`:'<div class="analytics-empty">선택 기간의 접수 건이 없습니다.</div>'}</section>`:''}`;
    workflowProgress.refresh();
  } catch(error) {
    if(location.hash!==requestedRoute)return;
    main.innerHTML=`<section class="empty-state"><h2>개인 실적을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p><button class="button button-primary" data-action="refresh-person">다시 조회</button></section>`;
  }
}

function renderPrintImages(images, label) {
  if (!images.length) {
    return `<div class="print-image-empty">${escapeHtml(label)} 미등록</div>`;
  }
  return `
    <div class="print-image-grid ${images.length === 1 ? "single" : ""}">
      ${images.map((url, index) => `
        <figure class="print-image-item">
          <img src="${escapeHtml(url)}" alt="${escapeHtml(label)} ${index + 1}">
          <figcaption>${escapeHtml(label)} ${index + 1}</figcaption>
        </figure>`).join("")}
    </div>`;
}

function renderPrint(proposalNo) {
  const proposal = state.proposals.find((item) => item.proposal_no === proposalNo);
  if (!proposal) {
    main.innerHTML = `<div class="empty-state"><h2>제안을 찾지 못했습니다.</h2><button class="button button-primary" data-route="list">목록으로</button></div>`;
    return;
  }

  const model = buildPrintModel(proposal);
  const printSteps = state.approvalSteps.filter((step) => step.active !== false).slice(0, 5);
  const printRoles = printSteps.length ? printSteps.map((step) => step.role_name) : PRINT_APPROVAL_ROLES;
  const approvalCells = printRoles.map((role) => `
    <th>${escapeHtml(role)}</th>`).join("");
  const approvalSignatures = printRoles.map((_, index) => `<td data-print-approval-index="${index}"></td>`).join("");
  const categoryMark = (checked) => `<span class="print-checkbox ${checked ? "checked" : ""}">${checked ? "✓" : ""}</span>`;
  // Excel/Google Sheets tables are stored as sanitized HTML; print them as a real table.
  const hasRichTable = [model.currentProblem, model.improvementPlan].some(value => /<table\b/i.test(sanitizeRichTextHtml(value)));

  main.innerHTML = `
    <section class="proposal-print-screen">
      <div class="print-toolbar">
        <div>
          <strong>${escapeHtml(model.proposalNo)} 제안서 인쇄</strong>
          <span>내용이 길거나 사진이 많으면 다음 페이지로 자연스럽게 이어집니다.</span>
        </div>
        <div class="print-toolbar-actions">
          <button class="button button-ghost" data-route="detail/${escapeHtml(model.proposalNo)}">상세화면</button>
          <button class="button button-primary" data-action="trigger-print">인쇄 / PDF 저장</button>
        </div>
      </div>

      <article class="proposal-print-document">
        <div class="print-form-reference">[별지 제 1 호] 제안서</div>
        <header class="print-document-header">
          <div class="print-logo-cell"><img src="./assets/hana-metal-logo.png" alt="HANA METAL"></div>
          <h1>제 안 서</h1>
          <table class="print-approval-table" aria-label="결재란">
            <tbody>
              <tr><td class="approval-side" rowspan="2">결<br>재</td>${approvalCells}</tr>
              <tr>${approvalSignatures}</tr>
            </tbody>
          </table>
        </header>

        <table class="print-info-table">
          <tbody>
            <tr><th>제 목</th><td colspan="3" class="print-title-cell">${escapeHtml(model.title)}</td></tr>
            <tr><th>제 안 일</th><td>${escapeHtml(model.proposalDate)}</td><th>접수번호</th><td>${escapeHtml(model.proposalNo)}</td></tr>
            <tr><th>제 안 자</th><td>${escapeHtml(model.proposerName)} (${escapeHtml(model.department)})</td><th>심사결과</th><td>${escapeHtml(model.reviewResult)}</td></tr>
            <tr><th>시행부서</th><td>${escapeHtml(model.implementingDepartment)}</td><th>제안점수</th><td>${escapeHtml(model.scoreText)}</td></tr>
            <tr><th>실시일/예정일</th><td>${escapeHtml(model.implementedDate)}</td><th>실시여부</th><td>${escapeHtml(model.implementationStatus)}</td></tr>
          </tbody>
        </table>

        <section class="print-category-section">
          <div class="print-category-label">제안<br>분류</div>
          <div class="print-category-content">
            <div class="print-category-line">
              <strong>${categoryMark(model.categoryImprovement)} 개선</strong>
              <span>1. 아이디어　2. 코스트　3. 에너지 절약　4. 품질　5. 관리　6. 작업　7. 기계　8. 공구　9. 환경　10. 설계　11. 인테리어　12. 서비스　13. 고객　14. 작품출원　15. 기타</span>
            </div>
            <div class="print-category-line">
              <strong>${categoryMark(model.categorySafety)} 안전</strong>
              <span>1. 안전</span>
            </div>
          </div>
        </section>

        <section class="print-comparison-section ${hasRichTable ? "has-rich-table" : ""}">
          <article class="print-comparison-column">
            <div class="print-section-label">현재의 방법(문제점)</div>
            <h2>개선 전</h2>
            <div class="print-long-text">${renderRichText(model.currentProblem)}</div>
            ${renderPrintImages(model.beforeImages, "개선 전 사진")}
          </article>
          <article class="print-comparison-column">
            <div class="print-section-label">개 선 책</div>
            <h2>개선 후</h2>
            <div class="print-long-text">${renderRichText(model.improvementPlan)}</div>
            ${renderPrintImages(model.afterImages, "개선 후 사진")}
          </article>
        </section>

        <section class="print-effect-section print-page-break-candidate">
          <div class="print-section-label">개선효과</div>
          <div class="print-long-text">${renderRichText(model.expectedEffect)}</div>
          <dl class="print-money-grid">
            <div><dt>예상 투입비용</dt><dd>${escapeHtml(model.costText)}</dd></div>
            <div><dt>제안자 예상 효과금액</dt><dd>${escapeHtml(model.proposerEffectText)}</dd></div>
            <div><dt>포상금</dt><dd>${escapeHtml(model.awardText)}</dd></div>
            <div><dt>심사 확정 효과금액</dt><dd>${escapeHtml(model.effectText)}</dd></div>
            <div><dt>지급상태</dt><dd>${escapeHtml(model.paymentStatus)}</dd></div>
          </dl>
        </section>

        <section class="print-review-section">
          <div class="print-section-label">심사평가 (검토 의견)</div>
          <div class="print-review-meta">
            <span>업무상태: <strong>${escapeHtml(model.workflowStatus)}</strong></span>
            <span>심사결과: <strong>${escapeHtml(model.reviewResult)}</strong></span>
            <span>실시상태: <strong>${escapeHtml(model.implementationStatus)}</strong></span>
          </div>
          <div class="print-long-text review-text">${escapeHtml(model.reviewComment)}</div>
        </section>

        <footer class="print-document-footer">
          <img src="./assets/hana-metal-logo.png" alt="HANA METAL">
          <span>${escapeHtml(model.proposalNo)}</span>
        </footer>
      </article>
    </section>`;
  hydratePrintApproval(proposal, printSteps).catch(() => {});
}

async function hydratePrintApproval(proposal, steps) {
  if (!steps?.length) return;
  const records = await store.getApprovalRecords(proposal.id).catch(() => []);
  const recordMap = new Map(records.map((row) => [String(row.step_id), row]));
  const finalStep = steps[steps.length - 1];
  const finalApproved = finalStep ? recordMap.get(String(finalStep.id))?.status === "승인" : false;
  steps.forEach((step, index) => {
    const cell = document.querySelector(`[data-print-approval-index="${index}"]`);
    if (!cell) return;
    const record = recordMap.get(String(step.id));
    const migratedFinalMissing = !record && finalApproved && step.auto_author !== true;
    if (migratedFinalMissing) {
      cell.innerHTML = `<strong>전환 전 완료</strong><small>소급결재 제외</small><em>V2.3.5 적용 전 최종승인</em>`;
    } else if (!record || record.status === "대기") {
      cell.innerHTML = step.auto_author === true
        ? `<span class="print-approval-pending">자동작성 대기</span>`
        : `<span class="print-approval-pending">대기</span>`;
    } else if (step.auto_author === true) {
      cell.innerHTML = `<strong>작성완료</strong><small>${escapeHtml(record.approver_name || proposal.proposer_name || "")}</small><em>전자작성 · ${escapeHtml(record.acted_at ? formatDate(String(record.acted_at).slice(0,10)) : formatDate(proposal.received_date))}</em>`;
    } else {
      cell.innerHTML = `<strong>${escapeHtml(record.status)}</strong><small>${escapeHtml(record.approver_name || "")}</small><em>${escapeHtml(record.acted_at ? formatDate(String(record.acted_at).slice(0,10)) : "")}</em>`;
    }
  });
}

function renderManagementReport() {
  const requested = getDashboardYearFromUrl();
  const annualReport = dashboardBreakdown(state.proposals, requested);
  const year = annualReport.selectedYear;
  const month = year === "all" ? "" : getReportMonthFromUrl();
  const scoped = filterProposals(state.proposals, { year, month });
  const scopedBreakdown = dashboardBreakdown(scoped, "all");
  const metrics = dashboardMetrics(scoped);
  const operations = operationalMetrics(scoped);
  const effects = effectAnalysis(scoped);
  const goals = departmentGoalProgress(state.proposals, state.departmentGoals, year);
  const top10 = topProposals(scoped, "all", "score", 10);
  const label = year === "all" ? "전체 연도" : month ? `${year}년 ${Number(month)}월` : `${year}년`;
  const monthlyRows = month
    ? annualReport.monthly.filter((row) => Number(row.key) === Number(month))
    : annualReport.monthly;
  const departmentRows = scopedBreakdown.departments;

  main.innerHTML = `
    <section class="proposal-print-screen management-report-screen">
      <div class="print-toolbar">
        <div><strong>월간/연간 운영보고서</strong><span>${escapeHtml(label)} 제안제도 운영실적</span></div>
        <div class="report-filter-controls">
          <label>조회연도<select id="reportYearFilter"><option value="all" ${year === "all" ? "selected" : ""}>전체 연도</option>${annualReport.years.map((y) => `<option value="${y}" ${year === y ? "selected" : ""}>${y}년</option>`).join("")}</select></label>
          <label>조회월<select id="reportMonthFilter" ${year === "all" ? "disabled" : ""}><option value="" ${!month ? "selected" : ""}>연간 전체</option>${Array.from({ length: 12 }, (_, index) => `<option value="${index + 1}" ${Number(month) === index + 1 ? "selected" : ""}>${index + 1}월</option>`).join("")}</select></label>
        </div>
        <div class="print-toolbar-actions">
          <button class="button button-ghost" data-route="dashboard?year=${encodeURIComponent(year)}">대시보드</button>
          <button class="button button-secondary" data-route="performance?year=${year === 'all' ? new Date().getFullYear() : encodeURIComponent(year)}">개인별 연간실적 · 엑셀</button>
          <button class="button button-ghost" data-action="export-report-csv" data-year="${escapeHtml(year)}" data-month="${escapeHtml(month)}">CSV 저장</button>
          <button class="button button-primary" data-action="trigger-print">인쇄 / PDF 저장</button>
        </div>
      </div>
      <article class="management-report-document">
        <header class="management-report-header"><img src="./assets/hana-metal-logo.png" alt="HANA METAL"><div><span>제안제도 운영보고</span><h1>${escapeHtml(label)} 제안관리 현황</h1><p>출력일 ${escapeHtml(new Date().toLocaleDateString("ko-KR"))}</p></div></header>
        <section class="report-kpi-grid">
          <div><small>전체 제안</small><strong>${metrics.total}건</strong></div><div><small>심사 대기</small><strong>${metrics.pending}건</strong></div><div><small>채택</small><strong>${metrics.adopted}건</strong></div><div><small>실시 완료</small><strong>${metrics.completed}건</strong></div>
          <div><small>장기 미심사</small><strong>${operations.overdueReview}건</strong></div><div><small>시행 지연</small><strong>${operations.overdueImplementation}건</strong></div><div><small>포상금</small><strong>${formatCurrency(scopedBreakdown.totals.awardTotal)}</strong></div><div><small>효과금액</small><strong>${formatCurrency(scopedBreakdown.totals.effectTotal)}</strong></div>
        </section>
        <section class="report-value-summary"><div><small>투입비용</small><strong>${formatCurrency(effects.costTotal)}</strong></div><div><small>포상금</small><strong>${formatCurrency(effects.awardTotal)}</strong></div><div><small>순효과</small><strong>${formatCurrency(effects.netEffect)}</strong></div><div><small>ROI</small><strong>${effects.roi.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}%</strong></div></section>
        <section class="report-section"><h2>${month ? `${Number(month)}월 제안실적` : "월별 제안실적"}</h2>${analyticsTable(monthlyRows, "월")}</section>
        <section class="report-section"><h2>부서별 제안실적</h2>${analyticsTable(departmentRows, "부서")}</section>
        <section class="report-section"><h2>부서 목표달성률</h2>${year === "all" ? `<p>연도 선택 시 목표달성률이 표시됩니다.</p>` : month ? `<p>부서 목표는 연간 목표입니다. 연간 전체를 선택하면 목표달성률을 확인할 수 있습니다.</p>` : goals.length ? `<table class="analytics-table"><thead><tr><th>부서</th><th>목표</th><th>실적</th><th>달성률</th></tr></thead><tbody>${goals.map(row=>`<tr><td>${escapeHtml(row.department)}</td><td>${row.goal}건</td><td>${row.actual}건</td><td>${row.rate}%</td></tr>`).join("")}</tbody></table>` : `<p>등록된 목표가 없습니다.</p>`}</section>
        <section class="report-section"><h2>우수제안 TOP 10</h2>${top10.length ? `<table class="analytics-table"><thead><tr><th>순위</th><th>접수번호</th><th>제안명</th><th>제안자</th><th>부서</th><th>점수</th><th>효과금액</th></tr></thead><tbody>${top10.map((proposal,index)=>`<tr><td>${index+1}</td><td>${escapeHtml(proposal.proposal_no)}</td><td>${escapeHtml(proposal.title)}</td><td>${escapeHtml(proposal.proposer_name)}</td><td>${escapeHtml(proposal.department)}</td><td>${Number(proposal.score||0)}점</td><td>${formatCurrency(proposal.effect_amount)}</td></tr>`).join("")}</tbody></table>` : `<p>점수 등록 제안이 없습니다.</p>`}</section>
      </article>
    </section>`;
}

function adminNav(active = "proposals") {
  if (!state.admin?.isSystemAdmin) {
    return `<nav class="admin-subnav"><button class="${active === "inbox" ? "active" : ""}" data-route="admin/inbox">내 결재함${actionableApprovalCount() ? ` <span class="approval-inbox-badge inline">${actionableApprovalCount()}</span>` : ""}</button></nav>`;
  }
  const year=readWorkspaceFilters(adminWorkspace.getReturnRoute()).year;
  const adminList=adminWorkspace.getReturnRoute();
  return `<nav class="admin-subnav admin-nav-v290" aria-label="관리자 업무 메뉴">
    <div class="aw-nav-main">
      <button class="${active === "proposals" ? "active" : ""}" data-route="${escapeHtml(adminList)}">제안 심사</button>
      <button class="${active === "inbox" ? "active" : ""}" data-route="admin/inbox">내 결재함${actionableApprovalCount() ? ` <span class="approval-inbox-badge inline">${actionableApprovalCount()}</span>` : ""}</button>
      <button class="${active === "ceo-submit" ? "active" : ""}" data-route="admin/ceo-submit?year=${escapeHtml(year)}">대표이사 상신</button>
      <button class="${active === "ceo-recall" ? "active" : ""}" data-route="admin/ceo-recall?year=${escapeHtml(year)}">상신 회수·재평가</button>
      <button class="${active === "operations" ? "active" : ""}" data-route="admin/operations">접수·공지</button>
    </div>
    <details class="${['goals','approvals','notifications','audit'].includes(active)?'is-active':''}"><summary>운영 설정</summary><div>
      <button data-route="${escapeHtml(adminList)}&amp;tools=employees">직원명단 관리</button>
      <button data-route="admin/goals">부서 목표관리</button>
      <button data-route="admin/approvals">전자결재 설정</button>
      <button data-route="admin/notifications">메일알림</button>
      <button data-route="admin/audit">관리자 변경이력</button>
      <button data-route="admin/password">비밀번호 변경</button>
    </div></details>
  </nav>`;
}

function adminPageHeader(title, description, active) {
  const accountLabel = state.admin?.isSystemAdmin ? "SYSTEM ADMIN" : "APPROVER";
  return `<section class="page-header"><div><span class="eyebrow">${accountLabel}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div><div class="header-buttons"><button class="button button-secondary" data-route="admin/password">비밀번호 변경</button><button class="button button-secondary" data-action="logout-admin">로그아웃</button></div></section>${adminNav(active)}`;
}

function renderPasswordChange() {
  const email = state.admin?.email || "";
  main.innerHTML = `${adminPageHeader("비밀번호 변경", "비밀번호 변경은 선택사항입니다. 변경하지 않아도 기존 비밀번호로 계속 이용할 수 있습니다.", "password")}
    <section class="admin-login-wrap">
      <form id="passwordChangeForm" class="admin-login">
        <span class="admin-lock">🔐</span>
        <span class="eyebrow">ACCOUNT SECURITY</span>
        <h1>내 비밀번호 변경</h1>
        <p>결재 아이디 <strong>${escapeHtml(email)}</strong></p>
        <label class="field">현재 비밀번호<input type="password" name="current_password" required autocomplete="current-password"></label>
        <label class="field">새 비밀번호<input type="password" name="new_password" required minlength="4" autocomplete="new-password" placeholder="4자 이상"></label>
        <label class="field">새 비밀번호 확인<input type="password" name="new_password_confirm" required minlength="4" autocomplete="new-password"></label>
        <button class="button button-primary button-wide" type="submit">비밀번호 변경</button>
        <small class="demo-help">변경을 원하지 않으면 이 메뉴를 사용하지 않아도 됩니다.</small>
      </form>
    </section>`;
}

function renderAdminGoals() {
  const years = dashboardBreakdown(state.proposals, "all").years;
  const selectedYear = getDashboardYearFromUrl() === "all" ? String(new Date().getFullYear()) : (getDashboardYearFromUrl() || years[0] || String(new Date().getFullYear()));
  const departments = [...(state.approvalDepartments || [])];
  const rows = state.departmentGoals.filter((row) => String(row.year) === String(selectedYear));
  main.innerHTML = `${adminPageHeader("부서 목표관리", "연도별 부서 제안 목표를 설정하고 대시보드 달성률에 반영합니다.", "goals")}
    <section class="admin-config-grid">
      <form id="departmentGoalForm" class="side-card admin-config-form">
        <span class="eyebrow">GOAL SETTING</span><h2>목표 등록·수정</h2>
        <label class="field">연도<input type="number" name="year" min="2000" max="2100" value="${escapeHtml(selectedYear)}" required></label>
        <label class="field">부서<select name="department" required><option value="">부서 선택</option>${departments.map(d=>`<option>${escapeHtml(d)}</option>`).join("")}</select></label>
        <label class="field">연간 목표건수<input type="number" name="annual_goal" min="0" value="0" required></label>
        <label class="field">비고<input name="note" maxlength="120" placeholder="예: 부서원 1인 2건"></label>
        <button class="button button-primary button-wide" type="submit">목표 저장</button>
      </form>
      <article class="analytics-panel admin-config-list"><div class="analytics-panel-head"><div><span class="eyebrow">${escapeHtml(selectedYear)}</span><h2>등록된 부서 목표</h2></div><label>조회연도<select id="adminGoalYearFilter">${years.map(y=>`<option value="${y}" ${String(y)===String(selectedYear)?"selected":""}>${y}년</option>`).join("")}</select></label></div>
        ${rows.length ? `<div class="goal-admin-list">${rows.map(row=>`<button type="button" class="goal-admin-row" data-action="edit-goal" data-year="${row.year}" data-department="${escapeHtml(row.department)}" data-goal="${row.annual_goal}" data-note="${escapeHtml(row.note||"")}"><strong>${escapeHtml(row.department)}</strong><span>${row.annual_goal}건</span><small>${escapeHtml(row.note||"")}</small></button>`).join("")}</div>` : `<div class="analytics-empty">해당 연도 목표가 없습니다.</div>`}
      </article>
    </section>`;
}

function renderAdminApprovals() {
  const steps = state.approvalSteps;
  const departments = [...(state.approvalDepartments || [])];
  const stepMap = new Map(steps.map((step) => [String(step.id), step]));
  const assignments = (state.approverAssignments || [])
    .filter((row) => row.active !== false && stepMap.get(String(row.step_id))?.active !== false)
    .sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));
  const manualSteps = steps.filter((step) => step.active !== false && step.auto_author !== true);
  main.innerHTML = `${adminPageHeader("전자결재 설정", "담당은 자동작성되고, 신규 제안만 부서장 → 해당부서 임원 → 대표이사 순서로 전자서명합니다.", "approvals")}
    <section class="approval-security-notice">
      <strong>V2.3.9 최종 결재방식</strong><span>① 담당: 제안 제출 즉시 자동작성 · ② 부서장/해당부서 임원: 제안 부서별 계정 연결 · ③ 대표이사: 전체 부서 공통 계정 연결 · ④ V2.3 적용 이후 신규 제안만 결재대상 · ⑤ 각 결재자는 본인 단계만 승인·반려</span>
    </section>
    <section class="admin-config-grid">
      <form id="approvalStepForm" class="side-card admin-config-form">
        <span class="eyebrow">APPROVAL FLOW</span><h2>전자서명 단계 등록·수정</h2>
        <p class="form-help">담당 자동작성 단계는 시스템 필수단계이므로 수정·삭제할 수 없습니다. 아래 입력폼은 부서장 이후의 실제 전자서명 단계 관리용입니다.</p>
        <input type="hidden" name="id">
        <label class="field">순서<input type="number" name="step_order" min="2" required></label>
        <label class="field">직책/단계명<input name="role_name" maxlength="50" required placeholder="예: 부서장"></label>
        <label class="field">설명<input name="description" maxlength="150" placeholder="확인내용"></label>
        <label class="check-label"><input type="checkbox" name="active" checked> 사용</label>
        <button class="button button-primary button-wide" type="submit">결재단계 저장</button>
      </form>
      <article class="analytics-panel admin-config-list"><div class="analytics-panel-head"><div><span class="eyebrow">WORKFLOW</span><h2>현재 결재선</h2></div></div>
        <div class="approval-admin-list">${steps.length ? steps.map(step=>step.auto_author === true
          ? `<div class="approval-admin-row approval-auto-row"><b>${step.step_order}</b><span><strong>${escapeHtml(step.role_name)}</strong><small>${escapeHtml(step.description||"제안 제출 시 자동작성")}</small></span><em class="approval-auto-badge">자동작성</em></div>`
          : `<button type="button" class="approval-admin-row" data-action="edit-approval-step" data-id="${step.id}" data-order="${step.step_order}" data-role="${escapeHtml(step.role_name)}" data-description="${escapeHtml(step.description||"")}" data-active="${step.active !== false}"><b>${step.step_order}</b><span><strong>${escapeHtml(step.role_name)}</strong><small>${escapeHtml(step.description||"")}</small></span>${statusBadge(step.active !== false ? "완료" : "미실시")}</button>`).join("") : `<div class="analytics-empty">등록된 결재단계가 없습니다.</div>`}</div>
      </article>
    </section>

    <section class="admin-config-grid approver-assignment-grid">
      <form id="approverAssignmentForm" class="side-card admin-config-form approver-assignment-form">
        <span class="eyebrow">SIGNER ACCOUNT</span><h2>실제 결재자 계정 연결</h2>
        <label class="field">결재자 이메일<input type="email" name="approver_email" required placeholder="Supabase Auth에 생성한 이메일"></label>
        <label class="field">결재자 이름<input name="display_name" maxlength="50" required placeholder="예: 홍길동"></label>
        <label class="field">본인 결재단계<select name="step_id" required><option value="">단계 선택</option>${manualSteps.map(step=>`<option value="${step.id}">${step.step_order}. ${escapeHtml(step.role_name)}</option>`).join("")}</select></label>
        <label class="field">적용부서<select name="department"><option value="">전체 부서</option>${departments.map(d=>`<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join("")}</select></label><small class="form-help">조직도 2026.07.01 기준 부서 마스터만 표시됩니다.</small>
        <small class="form-help">담당은 계정 연결 대상이 아닙니다. 부서장·해당부서 임원은 해당 부서를 지정하고, 대표이사는 전체 부서를 선택하세요.</small>
        <button class="button button-primary button-wide" type="submit">결재자 연결</button>
      </form>
      <article class="analytics-panel admin-config-list approver-assignment-list"><div class="analytics-panel-head"><div><span class="eyebrow">ASSIGNMENTS</span><h2>지정된 결재자</h2><small>활성 결재자 ${assignments.length}명 · 최근 저장 순</small></div></div>
        ${assignments.length ? `<div class="approver-assignment-rows">${assignments.map(row=>{const step=stepMap.get(String(row.step_id)); const recent=String(row.id)===String(state.lastSavedAssignmentId||""); return `<div class="approver-assignment-row" data-assignment-id="${row.id}"><div><strong>${escapeHtml(row.display_name)}${recent ? ` <small class="approval-auto-badge">최근 저장</small>` : ""}</strong><small>${escapeHtml(row.email)}</small></div><span>${escapeHtml(row.role_name||step?.role_name||"결재단계")}</span><em>${escapeHtml(row.department||"전체 부서")}</em><button type="button" class="button button-small button-danger" data-action="remove-approver-assignment" data-id="${row.id}">배정 해제</button></div>`;}).join("")}</div>` : `<div class="analytics-empty">아직 지정된 실제 결재자가 없습니다.</div>`}
      </article>
    </section>`;
}


function currentUserHasApprovalRole(roleName) {
  const stepIds = new Set(
    (state.approvalSteps || [])
      .filter((step) => step.active !== false && step.role_name === roleName)
      .map((step) => String(step.id)),
  );
  return (state.admin?.assignments || []).some((assignment) => assignment.active !== false && stepIds.has(String(assignment.step_id)));
}

function selectedCheckboxIds(selector) {
  return $$(selector).filter((box) => box.checked).map((box) => box.value).filter(Boolean);
}

function updateCeoBatchButton(kind) {
  const isSubmit = kind === "submit";
  const selector = isSubmit ? ".ceo-submit-checkbox" : ".ceo-approve-checkbox";
  const button = isSubmit ? $("#ceoSubmitSelectedButton") : $("#ceoBatchApproveButton");
  if (!button) return;
  const count = selectedCheckboxIds(selector).length;
  if(isSubmit){const summary=$("#ceoSubmissionSummary");if(summary)summary.textContent=ceoSelectedSummary();}
  if(!isSubmit){
    try {const chosen=ceoSelection(ceoReviewRows,selectedCheckboxIds(selector));
      const label=$("#ceoApprovalSelection");if(label)label.textContent=`선택 ${chosen.count}건 · ${Object.entries(chosen.results).map(([r,n])=>`${r} ${n}건`).join(" / ")} · 합계 ${formatCurrency(chosen.amount)}`;
    } catch(error){button.disabled=true;return;}
  }
  button.disabled = count === 0;
  button.textContent = isSubmit ? `선택 ${count}건 대표이사 상신` : `선택 ${count}건 일괄승인`;
}

function ceoSelectedSummary(){
  const boxes=$$(".ceo-submit-checkbox").filter(x=>x.checked);const counts={};let amount=0;
  for(const b of boxes){const r=b.dataset.result||"미확인";counts[r]=(counts[r]||0)+1;amount+=Number(b.dataset.award||0);}
  return `선택 ${boxes.length}건 · ${Object.entries(counts).map(([k,v])=>`${k} ${v}건`).join(" / ")} · 지급 예정액 합계 ${formatCurrency(amount)}`;
}

async function renderCeoSubmissionQueue() {
  if (!state.admin?.isSystemAdmin) { void renderApproverInbox(); return; }
  const requestedRoute=location.hash;
  const ceoFilters=readWorkspaceFilters(location.hash);
  const selectedYear=ceoFilters.year;
  const makeYearbar=(allRows=[])=>{
    const known=new Map(state.proposals.map(p=>[String(p.id),p]));
    const years=[...new Set([currentKoreaYear(),...state.proposals.map(proposalYear),...allRows.map(r=>proposalYear(r.received_date?r:known.get(String(r.proposal_id))))])].filter(y=>y!=="unknown").sort().reverse();
    return `<section class="aw-ceo-yearbar"><label>대표상신 대상 접수연도<select id="ceoQueueYear">${years.map(y=>`<option value="${escapeHtml(y)}" ${selectedYear===y?'selected':''}>${escapeHtml(y)}년</option>`).join('')}<option value="all" ${selectedYear==='all'?'selected':''}>전체 연도</option><option value="unknown" ${selectedYear==='unknown'?'selected':''}>접수일 미확인</option></select></label><p>선택한 접수연도의 건만 표시·선택합니다. 상신은 지급완료가 아닙니다.${[ceoFilters.q,ceoFilters.department,ceoFilters.result].some(Boolean)?`<br>추가조건: ${escapeHtml([ceoFilters.q,ceoFilters.department,ceoFilters.result].filter(Boolean).join(' · '))} <button class="button button-small button-ghost" data-route="admin/ceo-submit?year=${escapeHtml(selectedYear)}">추가조건 해제</button>`:''}</p></section>`;
  };
  let yearbar=makeYearbar();
  main.innerHTML = `${adminPageHeader("대표이사 일괄상신", "일반 심사완료 건과 관리자가 기존 총점을 확인한 미지급 과거 건을 함께 상신합니다.", "ceo-submit")}<div class="loading-card"><div class="spinner"></div><p>대표이사 상신대기 제안을 불러오는 중입니다.</p></div>`;
  try {
    const allRows = await store.getCeoSubmissionCandidates();
    if(location.hash!==requestedRoute||!state.admin?.isSystemAdmin)return;
    const rows=scopeSubmissionCandidates(allRows,state.proposals,ceoFilters);
    yearbar=makeYearbar(allRows);
    const aiSummaries = rows.length ? await store.getAiAnalysisSummaries(rows.map((row) => row.proposal_id)).catch(() => []) : [];
    const aiSummaryMap = new Map((aiSummaries || []).map((row) => [String(row.proposal_id), row]));
    if(location.hash!==requestedRoute||!state.admin?.isSystemAdmin)return;
    const content = rows.length ? `
      <section class="section">
        <div class="section-heading"><div><span class="eyebrow">CEO BATCH SUBMISSION</span><h2>${selectedYear==='all'?'전체 연도':selectedYear==='unknown'?'접수일 미확인':`${escapeHtml(selectedYear)}년`} 대표상신 대기 ${rows.length}건</h2><p>건수처리·미채택 0원도 함께 상신합니다. 체크한 제안만 대표이사 결재단계가 활성화되고 요약메일 1통이 발송됩니다.</p></div>
          <div class="header-buttons"><label class="check-label"><input type="checkbox" id="ceoSubmitAll"> 현재 목록 전체 선택</label><button id="ceoSubmitSelectedButton" class="button button-primary" data-action="submit-selected-to-ceo" disabled>선택 0건 대표이사 상신</button></div>
        </div>
        <p id="ceoSubmissionSummary" class="evaluation-lock-note">선택 0건 · 지급 예정액 합계 0원</p>
        <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>선택</th><th>접수번호</th><th>제안명</th><th>제안자</th><th>부서</th><th>심사결과</th><th>점수</th><th>포상금</th><th>제안자 예상 효과금액</th><th>심사 확정 효과금액</th><th>AI 참고</th><th>임원 승인일</th></tr></thead><tbody>
          ${rows.map((row) => `<tr><td><input class="ceo-submit-checkbox" type="checkbox" value="${escapeHtml(row.proposal_id)}" data-result="${escapeHtml(row.review_result)}" data-award="${Number(row.award_amount||0)}" data-updated-at="${escapeHtml(row.updated_at||'')}" aria-label="${escapeHtml(row.proposal_no)} 선택"></td><td><strong>${escapeHtml(row.proposal_no)}</strong></td><td>${escapeHtml(row.title)}</td><td>${escapeHtml(row.proposer_name)}</td><td>${escapeHtml(row.department)}</td><td>${statusBadge(row.review_result)}</td><td>${row.legacy_direct?"기존 심사 ":""}${row.score == null ? "-" : `${Number(row.score)}점`}</td><td>${formatCurrency(row.award_amount)}</td><td>${formatCurrency(row.proposer_effect_amount)}</td><td><strong>${formatCurrency(row.effect_amount)}</strong></td><td>${(() => { const ai = aiSummaryMap.get(String(row.proposal_id)); return ai ? `<div class="ceo-ai-summary"><strong>${escapeHtml((ai.effect_types || []).join(", ") || "AI 분석")}</strong><span>${ai.ai_effect_amount == null ? "추가정보 필요" : formatCurrency(ai.ai_effect_amount)} · 신뢰도 ${escapeHtml(ai.confidence || "-")}</span></div>` : `<span class="ceo-ai-summary">미분석</span>`; })()}</td><td>${row.legacy_direct?"과거 확정심사 · 관리자 확인 (임원 승인 신규 생성 안 함)":escapeHtml(row.executive_approved_at ? new Date(row.executive_approved_at).toLocaleString("ko-KR") : "-")}</td></tr>`).join("")}
        </tbody></table></div>
      </section>` : `<div class="empty-state"><h2>선택한 연도의 대표상신 대기 제안이 없습니다.</h2><p>해당부서 임원 승인 + 관리자 심사완료가 모두 끝난 제안이 이곳에 표시됩니다.</p></div>`;
    main.innerHTML = `${adminPageHeader("대표이사 일괄상신", "일반 심사완료 건과 관리자가 기존 총점을 확인한 미지급 과거 건을 함께 상신합니다.", "ceo-submit")}${yearbar}${content}`;
  } catch (error) {
    if(location.hash!==requestedRoute||!state.admin?.isSystemAdmin)return;
    main.innerHTML = `${adminPageHeader("대표이사 일괄상신", "V2.3.15 SQL 적용 후 사용할 수 있습니다.", "ceo-submit")}<div class="empty-state"><h2>상신대기 목록을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

async function readCeoSnapshot() {
  return store.mode === "demo" ? store.getProposals() : fetchAllPages((from,to) => store.client.rpc("get_public_proposals_v258", {}, {count:"exact"}).range(from,to));
}
async function renderCeoApprovalInbox() {
  const requestedRoute=location.hash;
  const q=new URLSearchParams(location.hash.split("?")[1]||"");
  const view=["pending","completed","rejected"].includes(q.get("view"))?q.get("view"):"pending";
  const year=/^\d{4}$/.test(q.get("year")||"")||["all","unknown"].includes(q.get("year"))?q.get("year"):String(currentKoreaYear());
  const filters={year,view,query:q.get("q")||"",department:q.get("department")||"",result:q.get("result")||""};
  ceoReviewRows=[];
  main.innerHTML=`${adminPageHeader("대표이사 결재", "심사결과·점수·지급액을 확인한 뒤 선택한 건만 승인합니다.", "inbox")}<div class="loading-card"><div class="spinner"></div><p>결재 목록과 최신 심사자료를 확인합니다.</p></div>`;
  try {
    const [inbox,proposals]=await Promise.all([store.getMyApprovalInbox(),readCeoSnapshot()]);
    let source=inbox,historyError=false;
    if(view!=="pending"){
      try {source=(await store.getV272ApprovalHistory()).filter(r=>r.role_name==="대표이사"&&r.approval_status===(view==="completed"?"승인":"반려"));}
      catch(error){historyError=true;source=[];}
    }
    if(location.hash!==requestedRoute||!state.admin||!currentUserHasApprovalRole("대표이사"))return;
    // Review the same proposal revision shown in the refreshed inbox.
    state.proposals=proposals;
    state.approvalInbox=inbox;
    syncApprovalInboxBadge();
    const all=buildCeoRows(source,proposals);
    ceoReviewRows=view==="pending"?filterCeoRows(all,filters):[];
    main.innerHTML=`${adminPageHeader("대표이사 결재", "상신된 심사결과 확인 → 선택 승인 → 실제 지급은 별도 처리", "inbox")}${renderCeoInbox(all,filters,{historyError})}`;
  }catch(error){if(location.hash===requestedRoute)main.innerHTML=`${adminPageHeader("대표이사 결재","자료 조회 실패 시 승인하지 않습니다.","inbox")}<section class="empty-state"><h2>최신 심사자료를 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p><button class="button button-primary" data-action="refresh-ceo-inbox">다시 조회</button></section>`;}
}

async function renderApproverInbox() {
  const isCeo = currentUserHasApprovalRole("대표이사");
  if (isCeo) return renderCeoApprovalInbox();
  main.innerHTML = `${adminPageHeader("내 결재함", isCeo ? "관리자가 일괄상신한 대표이사 결재건만 표시됩니다. 여러 건을 선택해 일괄승인할 수 있으며 반려는 건별로 처리합니다." : "본인 계정에 지정된 결재만 표시됩니다. 이전 단계가 승인되어야 다음 단계가 활성화됩니다.", "inbox")}<div class="loading-card"><div class="spinner"></div><p>결재함을 불러오는 중입니다.</p></div>`;
  try {
    const rows = await store.getMyApprovalInbox();
    let history = [];
    try { history = await store.getV272ApprovalHistory(); } catch (err) { console.warn("V2.7.2 SQL 확인 필요", err); }
    const selectedView = new URLSearchParams(location.hash.split("?")[1] || "").get("view") || "pending";
    const historyTabs = `<div class="header-buttons" style="margin-bottom:16px;flex-wrap:wrap">${[["pending","결재대기"],["evaluation","기존 승인건 평가 필요"],["completed","결재완료"],["rejected","반려·보완"]].map(([key,label])=>`<button class="button ${selectedView===key?'button-primary':'button-secondary'}" data-route="admin/inbox?view=${key}">${label}</button>`).join("")}</div>`;
    const filteredHistory = history.filter(r => selectedView === "evaluation" ? r.role_name === "부서장" && r.can_evaluate && r.team_total == null : selectedView === "completed" ? r.approval_status === "승인" : r.approval_status === "반려");
    const historyBody = filteredHistory.length ? `<div class="approver-inbox">${filteredHistory.map(r=>`<article class="approver-inbox-card"><div><span class="eyebrow">${escapeHtml(r.role_name)} · ${escapeHtml(r.department)}</span><h3>${escapeHtml(r.proposal_no)} · ${escapeHtml(r.title)}</h3><p>${escapeHtml(r.proposer_name)} · ${escapeHtml(r.acted_at ? new Date(r.acted_at).toLocaleString('ko-KR') : '-')}</p></div><div class="approver-inbox-state"><strong>${escapeHtml(r.approval_status)}</strong><small>2차평가 ${r.team_total == null ? '미입력' : r.team_total+'점'}</small><button class="button button-primary" data-route="admin/review/${escapeHtml(r.proposal_id)}">${r.can_evaluate && r.role_name==='부서장' ? '2차 평가 입력·수정' : '결재 내역 확인'}</button></div></article>`).join('')}</div>` : `<div class="empty-state"><h2>해당 내역이 없습니다.</h2></div>`;
    const batchToolbar = isCeo && rows.some((row) => row.can_act) ? `<div class="section-heading ceo-batch-toolbar"><div><span class="eyebrow">CEO BATCH APPROVAL</span><h2>대표이사 결재 대상</h2><p>승인할 건만 선택하세요. 반려는 각 제안의 결재 검토 화면에서 사유를 입력해 처리합니다.</p></div><div class="header-buttons"><label class="check-label"><input type="checkbox" id="ceoApproveAll"> 전체 선택</label><button id="ceoBatchApproveButton" class="button button-primary" data-action="batch-approve-ceo" disabled>선택 0건 일괄승인</button></div></div>` : `<div class="section-heading"><div><span class="eyebrow">MY APPROVALS</span><h2>결재 대상</h2></div></div>`;
    const body = rows.length ? `<div class="approver-inbox">${rows.map(row=>{ const days=Number(row.pending_days||0); const delay=days>=7?"장기 미결재":days>=3?"결재 지연":days>=1?"결재 필요":"신규 결재"; const checkbox=isCeo&&row.can_act?`<label class="check-label ceo-inbox-check"><input class="ceo-approve-checkbox" type="checkbox" value="${escapeHtml(row.proposal_id)}"> 선택</label>`:""; return `<article class="approver-inbox-card ${row.can_act ? "actionable" : "blocked"} overdue-${Number(row.overdue_level||0)}"><div>${checkbox}<span class="eyebrow">${escapeHtml(row.role_name)} · ${escapeHtml(row.department)}</span><h3>${escapeHtml(row.proposal_no)} · ${escapeHtml(row.title)}</h3><p>${escapeHtml(row.proposer_name)} · ${escapeHtml(formatDate(row.received_date))}</p></div><div class="approver-inbox-state"><span class="approval-delay-label">${escapeHtml(delay)}${row.can_act ? ` · ${days}일` : ""}</span>${statusBadge(row.approval_status)}<small>${escapeHtml(row.block_reason||"")}</small><button class="button ${row.can_act ? "button-primary" : "button-secondary"}" data-route="admin/review/${escapeHtml(row.proposal_id)}">${row.can_act ? "결재 검토" : "내용 보기"}</button></div></article>`;}).join("")}</div>` : `<div class="empty-state"><h2>현재 결재 대기 건이 없습니다.</h2><p>${isCeo ? "관리자가 심사완료 제안을 대표이사에게 일괄상신하면 이곳에 표시됩니다." : "V2.3 적용 이후 신규 제안 중 본인 순서가 된 건만 표시됩니다."}</p></div>`;
    main.innerHTML = `${adminPageHeader("내 결재함", isCeo ? "관리자가 일괄상신한 대표이사 결재건만 표시됩니다. 선택 일괄승인 또는 건별 검토가 가능합니다." : "본인 계정에 지정된 결재만 표시됩니다. 이전 단계가 승인되어야 다음 단계가 활성화됩니다.", "inbox")}<section class="section">${historyTabs}${selectedView === "pending" ? batchToolbar+body : historyBody}</section>`;
  } catch (error) {
    main.innerHTML = `${adminPageHeader("내 결재함", "V2.3.15 전자결재 SQL 적용 후 사용할 수 있습니다.", "inbox")}<div class="empty-state"><h2>결재함을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function renderApprovalAction(permission, proposalId) {
  if (!permission?.assigned) return `<div class="approval-permission blocked"><strong>서명 권한 없음</strong><p>${escapeHtml(permission?.reason || "이 제안에 지정된 본인 결재단계가 없습니다.")}</p></div>`;
  if (!permission.canAct) return `<div class="approval-permission waiting"><strong>본인 결재단계: ${escapeHtml(permission.step.role_name)}</strong><p>${escapeHtml(permission.reason)}</p></div>`;
  const isTeamLeader = permission.step?.role_name === "부서장";
  if (isTeamLeader) {
    return `<div id="approvalActionForm" data-proposal-id="${escapeHtml(proposalId)}" data-step-id="${permission.step.id}" data-role-name="${escapeHtml(permission.step.role_name)}" data-updated-at="${escapeHtml(state.proposals.find(p=>p.id===proposalId)?.updated_at||'')}" class="approval-action-form team-leader-action-form">
      <div class="approval-own-step"><small>본인 결재단계</small><strong>${permission.step.step_order}. ${escapeHtml(permission.step.role_name)}</strong><span>${escapeHtml(permission.assignment?.department || "전체 부서")}</span></div>
      <div class="team-leader-evaluation-box">
        <div class="team-leader-evaluation-head"><strong>2차 팀장평가</strong><p>50점 미만은 기준미달입니다. 50점 이상은 임원 승인 후 모두 3차 심사하며, 50~64점은 건수처리 후보입니다.</p></div>
        ${renderEvaluationTable("team", {}, { title:"제안 평가표", subtitle:"2차 평가 · 팀장평가" })}
        <div class="evaluation-lock-note" id="teamEvaluationGuide" role="status" aria-live="polite">팀장평가 점수를 입력한 뒤 승인 저장하세요.</div>
      </div>
      <div class="team-leader-action-controls">
        <label class="field">처리<select name="approval_status"><option value="승인">승인</option><option value="반려">반려</option></select></label>
        <label class="field approval-comment">의견<input name="comment" placeholder="결재의견"></label>
        <button class="button button-primary" type="button" data-action="save-approval-action">본인 전자서명 저장</button>
      </div>
    </div>`;
  }
  return `<div id="approvalActionForm" data-proposal-id="${escapeHtml(proposalId)}" data-step-id="${permission.step.id}" data-role-name="${escapeHtml(permission.step.role_name)}" data-updated-at="${escapeHtml(state.proposals.find(p=>p.id===proposalId)?.updated_at||'')}" class="approval-action-form secure-approval-action">
    <div class="approval-own-step"><small>본인 결재단계</small><strong>${permission.step.step_order}. ${escapeHtml(permission.step.role_name)}</strong><span>${escapeHtml(permission.assignment?.department || "전체 부서")}</span></div>
    <label class="field">처리<select name="approval_status"><option value="승인">승인</option><option value="반려">반려</option></select></label>
    <label class="field approval-comment">의견<input name="comment" placeholder="결재의견"></label>
    <button class="button button-primary" type="button" data-action="save-approval-action">본인 전자서명 저장</button>
  </div>`;
}

async function renderApproverReview(id) {
  const requestedRoute=location.hash;
  const proposal = state.proposals.find((item) => item.id === id);
  if (!proposal) { main.innerHTML = `<div class="empty-state"><h2>제안을 찾지 못했습니다.</h2><button class="button button-primary" data-route="admin/inbox">내 결재함${actionableApprovalCount() ? ` <span class="approval-inbox-badge inline">${actionableApprovalCount()}</span>` : ""}</button></div>`; return; }
  main.innerHTML=`${adminPageHeader("전자결재 검토","현재 결재 기록을 확인합니다.","inbox")}<div class="loading-card"><div class="spinner"></div><p>결재 기록을 불러오고 있습니다.</p></div>`;
  let records;
  try { records=await store.getApprovalRecords(proposal.id); }
  catch(error) {
    if(location.hash===requestedRoute)main.innerHTML=`${adminPageHeader("전자결재 검토","조회 완료 후 평가와 승인 기능을 표시합니다.","inbox")}<div class="empty-state" role="alert"><h2>결재 기록을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p><button class="button button-primary" data-action="retry-approver-review" data-id="${escapeHtml(id)}">다시 조회</button></div>`;
    return;
  }
  if(location.hash!==requestedRoute)return;
  const permission = resolveApprovalPermission(proposal, state.approvalSteps, records, state.admin?.assignments || []);
  const isTeamLeaderReview = permission?.step?.role_name === "부서장";
  let priorEvaluation = false;
  if (proposal.legacy_ceo_direct !== true) {
    try {
      const history = await store.getV272ApprovalHistory();
      priorEvaluation = history.some(r=>r.proposal_id===proposal.id && r.role_name==='부서장' && r.can_evaluate);
    } catch (_) { /* optional V2.7.2 schema not installed */ }
  }

  if(location.hash!==requestedRoute)return;

  main.innerHTML = `${adminPageHeader("전자결재 검토", "제안내용을 확인한 뒤 본인에게 지정된 단계만 승인 또는 반려할 수 있습니다.", "inbox")}
    <section class="approver-review-layout${(isTeamLeaderReview || priorEvaluation) ? " team-leader-review" : ""}">
      <article class="admin-review-preview approver-readonly-preview"><div class="review-preview-head"><div><strong>${escapeHtml(proposal.proposer_name)}</strong><span>${escapeHtml(proposal.department)} · ${escapeHtml(proposal.category)}제안</span></div>${statusBadge(proposal.review_result)}</div><h1>${escapeHtml(proposal.proposal_no)} · ${escapeHtml(proposal.title)}</h1>${hasLegacyScore(proposal)?`<div class="evaluation-lock-note"><strong>기존 심사 ${Number(proposal.score)}점 · ${escapeHtml(proposal.review_result)} · ${formatCurrency(proposal.award_amount)}</strong><br>과거 확정 총점 등록 후 대표이사에게 직접 상신된 건입니다. 부서장·임원 승인이나 항목별 점수를 새로 만들지 않았습니다.</div>`:""}${contentCorrectionNotice(proposal)}<h2>현재 문제점</h2>${renderRichText(proposal.current_problem)}<h2>개선방안</h2>${renderRichText(proposal.improvement_plan)}<h2>기대효과</h2>${renderRichText(proposal.expected_effect)}<div class="detail-summary-grid approver-review-metrics"><div><small>심사결과</small>${statusBadge(proposal.review_result)}</div><div><small>점수</small><strong>${proposal.score == null ? "-" : `${Number(proposal.score)}점`}</strong></div><div><small>포상금</small><strong>${formatCurrency(proposal.award_amount)}</strong></div><div><small>제안자 예상 효과금액</small><strong>${formatCurrency(proposal.proposer_effect_amount)}</strong></div><div><small>심사 확정 효과금액</small><strong>${formatCurrency(proposal.effect_amount)}</strong></div></div>${proposal.first_evaluation_total != null ? `<div class="section-heading"><div><span class="eyebrow">1ST EVALUATION</span><h2>1차 자기평가</h2><p>제안자가 제출 시 작성한 평가표입니다. 결재자는 점수를 변경하지 않고 참고만 합니다.</p></div></div>${renderEvaluationTable("approver-first", proposal.first_evaluation || {}, { readOnly:true, title:"제안 평가표", subtitle:"1차 평가 · 제안자 자기평가" })}` : (proposal.legacy_first_evaluation_exempt === true ? `<div class="analytics-empty"><strong>기존 심사대기 이관건</strong><br>1차 본인평가 면제 · 2차 팀장평가부터 현행 기준 적용</div>` : `<div class="analytics-empty">1차 평가자료가 없습니다.</div>`)}${proposal.team_leader_evaluation_total != null ? `<div class="section-heading"><div><span class="eyebrow">2ND EVALUATION</span><h2>2차 팀장평가</h2><p>팀장이 평가한 점수입니다.</p></div></div>${renderEvaluationTable("approver-team", proposal.team_leader_evaluation || {}, { readOnly:true, title:"제안 평가표", subtitle:"2차 평가 · 팀장평가" })}` : ""}${proposal.second_evaluation_total != null ? `<div class="section-heading"><div><span class="eyebrow">3RD EVALUATION</span><h2>3차 심사위원 평가</h2><p>심사위원회가 공동으로 확정한 최종 평가입니다.</p></div></div>${renderEvaluationTable("approver-second", proposal.second_evaluation || {}, { readOnly:true, title:"제안 평가표", subtitle:"3차 평가 · 심사위원회 공동평가" })}` : ""}<div class="admin-image-pair"><div><strong>개선 전</strong>${renderImages(proposal.before_images, "개선 전 사진")}</div><div><strong>개선 후</strong>${renderImages(proposal.after_images, "개선 후 사진")}</div></div>${renderAiEffectAnalysis(proposal, null, false, "approverAiEffectAnalysisCard")}</article>
      <aside class="approver-review-side"><section class="side-card"><span class="eyebrow">APPROVAL STATUS</span><h2>전자결재 진행</h2>${hasLegacyScore(proposal)?`<p>과거 심사 총점 확인 → 대표이사 최종결재</p>${renderApprovalProgress(state.approvalSteps.filter(s=>s.role_name==='대표이사'), records,{error:state.approvalStepsError,belowStandard:isBelowStandardClosed(proposal)})}`:renderApprovalProgress(state.approvalSteps, records,{error:state.approvalStepsError,belowStandard:isBelowStandardClosed(proposal)})}</section><section class="side-card"><span class="eyebrow">MY SIGNATURE</span><h2>본인 결재</h2>${renderApprovalAction(permission, proposal.id)}${priorEvaluation ? `<section class="team-leader-evaluation-box" id="v272PriorEvaluation" data-role-name="부서장" data-id="${escapeHtml(proposal.id)}"><h3>기존 승인건 · 2차 팀장평가 보완</h3><p>기존 결재는 유지됩니다. 3차 심사 완료건은 수정할 수 없습니다.</p>${renderEvaluationTable('team',proposal.team_leader_evaluation||{},{title:'2차 팀장평가',subtitle:'기존 승인자 평가'})}<div class="evaluation-lock-note" data-team-evaluation-guide role="status" aria-live="polite"></div><button type="button" class="button button-primary" data-action="v272-save-prior-evaluation" data-id="${escapeHtml(proposal.id)}">2차 평가점수 저장</button></section>` : ''}</section></aside>
    </section>`;
  if (proposal.legacy_ceo_direct === true) window.scrollTo({top:0,left:0,behavior:"instant"});
  // Historical-approval editor is separate from the regular approval form.
  if (priorEvaluation) updateEvaluationTotalFromForm($("#v272PriorEvaluation"), "team");
  await hydrateAiEffectAnalysis(proposal, false, "approverAiEffectAnalysisCard");
}

async function renderAdminNotifications() {
  if (!state.admin?.isSystemAdmin) { renderAdminInbox(); return; }
  main.innerHTML = `${adminPageHeader("메일알림", "결재 요청 이메일의 전송 성공·실패를 확인하고 실패 건을 재전송합니다.", "notifications")}<div class="loading-card"><div class="spinner"></div><p>메일 발송기록을 불러오는 중입니다.</p></div>`;
  try {
    const logs = await store.getNotificationLogs(150);
    const typeLabels = {new:"신규 결재 요청",reminder_1d:"1일 미결재 안내",reminder_3d:"3일 미결재 안내",reminder_7d:"7일 미결재 안내",admin_7d:"관리자 지연 안내",ceo_batch:"대표이사 일괄상신",ceo_reminder_7d:"대표이사 7일 미결재 · 묶음 1통"};
    const tableRows = logs.map(row => {
      const digest = row.notification_type === "ceo_reminder_7d";
      const members = row.status === "sent" ? row.digest_sent_items : row.digest_items;
      const count = Array.isArray(members) ? members.length : 0;
      const uncertain = row.status === "sending" && String(row.last_error||"").startsWith("발송 확인 필요:");
      const proposalLabel = digest ? `미결재 제안 ${count}건` : row.proposals?.proposal_no || "-";
      const proposalDetail = digest ? (row.status === "sent" ? "묶음메일 1통 발송" : row.status === "cancelled" ? "묶음메일 발송 취소" : uncertain ? "메일서버 발송결과 확인 필요" : "묶음메일 1통으로 처리") : row.proposals?.title || "";
      const obsolete = row.approval_steps?.role_name === "대표이사" && ["reminder_1d","reminder_3d","reminder_7d"].includes(row.notification_type);
      const stateLabel = uncertain ? "발송 확인 필요" : ({sent:"완료",failed:"보류",cancelled:"발송 취소",sending:"발송 중",pending:"발송 대기"}[row.status] || row.status);
      const retry = row.status === "failed" && !obsolete;
      return `<tr><td>${escapeHtml(new Date(row.created_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}))}</td><td>${escapeHtml(proposalLabel)}<br><small>${escapeHtml(proposalDetail)}</small></td><td>${escapeHtml(row.approval_steps?.role_name||"-")}</td><td>${escapeHtml(row.recipient_name||"")}<br><small>${escapeHtml(row.recipient_email||"")}</small></td><td>${escapeHtml(typeLabels[row.notification_type]||row.notification_type||"")}</td><td>${statusBadge(stateLabel)}<br><small>${escapeHtml(row.last_error||"")}</small></td><td>${retry ? `<button class="button button-small button-primary" data-action="retry-notification" data-id="${escapeHtml(String(row.id))}">재전송</button>` : "-"}</td></tr>`;
    }).join("");
    const rows = logs.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>일시</th><th>제안</th><th>단계</th><th>수신자</th><th>유형</th><th>상태</th><th>처리</th></tr></thead><tbody>${tableRows}</tbody></table></div>` : `<div class="empty-state"><h2>메일 발송기록이 없습니다.</h2><p>결재 알림이 생성되면 이곳에 기록됩니다.</p></div>`;
    main.innerHTML = `${adminPageHeader("메일알림", "대표이사 미결재 안내는 7일 경과 후 한 통으로 발송합니다. 이미 안내한 동일 대기 건은 다시 보내지 않습니다.", "notifications")}<section class="section"><div class="section-heading"><div><span class="eyebrow">EMAIL LOG</span><h2>최근 메일 처리기록 ${logs.length}건</h2><p>매일 오전 9시 대상 확인 · 최초 상신 요약메일은 상신 시 별도 발송</p></div></div>${rows}</section>`;
  } catch (error) {
    main.innerHTML = `${adminPageHeader("메일알림", "V2.3 SQL과 Edge Function 적용 후 사용할 수 있습니다.", "notifications")}<div class="empty-state"><h2>메일 발송기록을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

async function renderAdminAudit() {
  main.innerHTML = `${adminPageHeader("관리자 변경이력", "심사결과·점수·포상금·실시상태·삭제 등 관리자 변경사항을 확인합니다.", "audit")}<div class="loading-card"><div class="spinner"></div><p>변경이력을 불러오는 중입니다.</p></div>`;
  try {
    const logs = await store.getAuditLogs(300);
    const fieldLabels = { status:"업무상태", review_result:"심사결과", implementing_department:"시행부서", implementation_status:"실시상태", implemented_date:"실시일", score:"점수", award_grade:"포상등급", award_amount:"포상금", payment_status:"지급상태", effect_amount:"효과금액", review_comment:"심사의견", title:"제안명", current_problem:"현재 문제점", improvement_plan:"개선방안", expected_effect:"기대효과", cost_amount:"투입비용", __deleted__:"제안 삭제" };
    const content = logs.length ? `<div class="admin-table-wrap"><table class="admin-table audit-table"><thead><tr><th>일시</th><th>관리자</th><th>제안번호</th><th>항목</th><th>변경 전</th><th>변경 후</th></tr></thead><tbody>${logs.map(log=>`<tr><td>${escapeHtml(new Date(log.created_at).toLocaleString("ko-KR"))}</td><td>${escapeHtml(log.actor_name||"-")}</td><td>${escapeHtml(log.proposal_no)}</td><td><strong>${escapeHtml(fieldLabels[log.field_name]||log.field_name)}</strong></td><td>${escapeHtml(displayAuditValue(log.old_value))}</td><td>${escapeHtml(displayAuditValue(log.new_value))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="analytics-empty">변경이력이 없습니다.</div>`;
    main.innerHTML = `${adminPageHeader("관리자 변경이력", "심사결과·점수·포상금·실시상태·삭제 등 관리자 변경사항을 확인합니다.", "audit")}<section class="section"><div class="section-heading"><div><span class="eyebrow">AUDIT TRAIL</span><h2>최근 300건</h2></div></div>${content}</section>`;
  } catch (error) {
    main.innerHTML = `${adminPageHeader("관리자 변경이력", "Supabase V2 SQL 적용 후 사용할 수 있습니다.", "audit")}<div class="empty-state"><h2>변경이력을 불러오지 못했습니다.</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function displayAuditValue(value) {
  if (value == null) return "-";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    const rendered = JSON.stringify(value);
    return rendered.length > 120 ? `${rendered.slice(0,117)}...` : rendered;
  } catch { return String(value); }
}

function renderAdmin(action = "", id = "") {
  if (!state.admin) {
    main.innerHTML = `
      <section class="admin-login-wrap">
        <form id="adminLoginForm" class="admin-login">
          <span class="admin-lock">🔐</span>
          <span class="eyebrow">ADMIN · APPROVER</span>
          <h1>관리자·결재자 로그인</h1>
          <p>시스템 관리자는 설정/심사업무를, 지정 결재자는 본인 결재단계만 처리합니다.</p>
          <label class="field">이메일<input type="email" name="email" required autocomplete="username" value="${store.mode === "demo" ? "admin@demo.local" : ""}"></label>
          <label class="field">비밀번호<input type="password" name="password" required autocomplete="current-password" value="${store.mode === "demo" ? "admin1234" : ""}"></label>
          <button class="button button-primary button-wide" type="submit">로그인</button>
          ${store.mode === "demo" ? `<small class="demo-help">데모 계정: admin@demo.local / admin1234</small>` : ""}
        </form>
      </section>`;
    return;
  }

  if (action === "password") { renderPasswordChange(); return; }

  if (!state.admin.isSystemAdmin) {
    if (action === "review") { void renderApproverReview(id); return; }
    void renderApproverInbox();
    return;
  }

  if (action === "legacy-score") { void renderLegacyScoreEditor(id); return; }
  if (action === "paid-legacy") { void renderPaidLegacyEditor(id); return; }
  if (action === "score") { void renderAdminScoreCorrection(id); return; }
  if (action === "q26043") { void renderQ26043Exception(); return; }
  if (action === "operations") { void operationsUI.renderAdmin(); return; }
  if (action === "content") { void renderAdminContent(id); return; }
  if (action === "edit") { renderAdminEdit(id); return; }
  if (action === "review") { void renderApproverReview(id); return; }
  if (action === "inbox") { void renderApproverInbox(); return; }
  if (action === "ceo-submit") { void renderCeoSubmissionQueue(); return; }
  if (action === "ceo-recall") {
    const params=new URLSearchParams(location.hash.split('?')[1]||'');
    void ceoRecall.render({year:params.get('year')||String(currentKoreaYear()),proposalId:params.get('proposal')||''});return;
  }
  if (action === "history") {
    const proposal=allKnownProposals().find(p=>String(p.id)===String(id));
    if(!proposal){main.innerHTML=`${adminPageHeader('제안별 변경이력','제안번호와 저장기록을 확인합니다.','audit')}<section class="empty-state"><h2>제안정보를 불러오지 못했습니다.</h2><button class="button button-primary" data-action="refresh-history" data-id="${escapeHtml(id)}">다시 조회</button></section>`;return;}
    void proposalHistory.render(proposal);return;
  }
  if (action === "goals") { renderAdminGoals(); return; }
  if (action === "approvals") { renderAdminApprovals(); return; }
  if (action === "notifications") { void renderAdminNotifications(); return; }
  if (action === "audit") { void renderAdminAudit(); return; }

  void adminWorkspace.render();
}

// V2.7.4 — administrative text corrections, never review/approval changes.
const ADMIN_CONTENT_LABELS = { title:"제안명", current_problem:"현재 문제점", improvement_plan:"개선방안", expected_effect:"기대효과", cost_amount:"예상 투입비용", proposer_effect_amount:"제안자 예상 효과금액" };
function contentCorrectionNotice(proposal) {
  const revision = Number(proposal.admin_content_revision || 0);
  if (!revision) return "";
  const time = proposal.admin_content_updated_at ? new Date(proposal.admin_content_updated_at).toLocaleString("ko-KR") : "";
  return `<div class="evaluation-lock-note" data-content-correction-notice><strong>관리자 내용 수정 ${revision}회</strong> · ${escapeHtml(time)}<br>제안 본문이 수정되었습니다. 내용 수정은 기존 평가·결재를 다시 승인한 것이 아닙니다.</div>`;
}
function contentHistoryMarkup(logs) {
  if (!logs.length) return `<p class="field-help">관리자 내용 수정 이력이 없습니다. 이번 버전 적용 이후의 수정부터 기록됩니다.</p>`;
  return logs.map(log => {
    const keys = Object.keys(ADMIN_CONTENT_LABELS).filter(key => JSON.stringify(log.before_content?.[key]) !== JSON.stringify(log.after_content?.[key]));
    const value = (obj, key) => key.endsWith("_amount") ? `<p>${formatCurrency(obj?.[key])}</p>` : key === "title" ? `<p>${escapeHtml(obj?.[key] || "")}</p>` : renderRichText(obj?.[key] || "");
    return `<details class="form-section"><summary><strong>${Number(log.revision)}차 내용 수정</strong> · ${escapeHtml(log.actor_name)} · ${escapeHtml(new Date(log.created_at).toLocaleString("ko-KR"))}</summary>
      <p><strong>수정 사유:</strong> ${escapeHtml(log.reason)}</p>
      <p class="field-help">수정 당시: ${escapeHtml(log.original_status || "-")} / ${escapeHtml(log.original_review_result || "-")}. 해당 시점 평가·결재 기록은 유지했습니다.</p>
      ${keys.map(key => `<h3>${ADMIN_CONTENT_LABELS[key]}</h3><div class="comparison-grid"><div class="comparison-card before"><strong>수정 전</strong>${value(log.before_content,key)}</div><div class="comparison-arrow">→</div><div class="comparison-card after"><strong>수정 후</strong>${value(log.after_content,key)}</div></div>`).join("")}
    </details>`;
  }).join("");
}
async function renderAdminContent(id) {
  if (!state.admin?.isSystemAdmin) { main.innerHTML = `<div class="empty-state"><h2>시스템 관리자 전용 기능입니다.</h2></div>`; return; }
  const route = location.hash;
  main.innerHTML = `<div class="loading-card"><div class="spinner"></div><p>최신 제안 내용과 수정 이력을 불러옵니다.</p></div>`;
  try {
    const [proposal, logs] = await Promise.all([store.getAdminContent(id), store.getAdminContentHistory(id)]);
    if (location.hash !== route) return;
    state.proposals = state.proposals.map(row => row.id === id ? {...row,...proposal} : row);
    main.innerHTML = `
      <section class="page-header"><div><span class="eyebrow">ADMIN CONTENT EDIT</span><h1 style="color:#fff">${escapeHtml(proposal.proposal_no)} 관리자 내용 수정</h1><p style="color:#cbd5e1">수정번호 없이 본문을 정정합니다. 기존 접수·심사대기·승인완료 건에 적용됩니다.</p></div><button class="button button-ghost" data-route="admin/edit/${escapeHtml(id)}">평가·심사 화면으로</button></section>
      <form id="adminContentForm" class="proposal-form" data-id="${escapeHtml(id)}" data-expected-at="${escapeHtml(proposal.updated_at || "")}">
        <section class="form-section form-section-pin">
          <div class="form-section-title"><span>!</span><div><h2>내용만 수정 · 평가와 결재는 유지</h2><p>재상신·재승인·재심사 처리와는 별개입니다. 확정 실적이나 포상금도 바뀌지 않습니다.</p></div></div>
          <div class="evaluation-lock-note">${escapeHtml(proposal.proposer_name)} · ${escapeHtml(proposal.department)} · ${escapeHtml(proposal.category)}제안<br>현재 상태: ${escapeHtml(proposal.status)} / ${escapeHtml(proposal.review_result)}<br>작성자·부서·제안종류·사진·1/2/3차 점수·결재·포상정보는 이 화면에서 수정하지 않습니다.</div>
          <label class="field">수정 사유 <b>*</b><textarea name="admin_content_reason" rows="2" minlength="5" maxlength="1000" required placeholder="예: 누락된 개선방안 표와 기대효과 산출근거 보완"></textarea><small class="field-help">5~1,000자. 수정 전후 내용과 관리자·수정일시가 함께 기록됩니다.</small></label>
        </section>
        <section class="form-section"><div class="form-section-title"><span>01</span><div><h2>제안 핵심내용</h2><p>수정된 내용은 상세보기와 제안서 인쇄에도 반영됩니다.</p></div></div>
          <label class="field">제안명 <b>*</b><input name="title" maxlength="120" required value="${escapeHtml(proposal.title)}"></label>
        </section>
        <section class="form-section comparison-section"><div class="form-section-title"><span>02</span><div><h2>개선 전·후 비교</h2><p>글자·문단·표 편집과 크게 보기를 기존과 동일하게 사용할 수 있습니다.</p></div></div>
          <div class="comparison-grid"><div class="comparison-card before"><div class="comparison-label">BEFORE · 현재 문제점</div>${richEditorMarkup({id:"adminProblemEditor",name:"current_problem",value:proposal.current_problem})}</div><div class="comparison-arrow">→</div><div class="comparison-card after"><div class="comparison-label">AFTER · 개선방안</div>${richEditorMarkup({id:"adminPlanEditor",name:"improvement_plan",value:proposal.improvement_plan})}</div></div>
        </section>
        <section class="form-section"><div class="form-section-title"><span>03</span><div><h2>기대효과 및 예상금액</h2><p>제안자 예상금액만 정정합니다. 심사 확정 효과금액·포상금은 유지됩니다.</p></div></div>
          <div class="field rich-field"><span class="rich-field-label">기대효과 <b>*</b></span>${richEditorMarkup({id:"adminEffectEditor",name:"expected_effect",value:proposal.expected_effect})}</div>
          <div class="form-grid two"><label class="field">예상 투입비용(원)<input type="number" min="0" step="1" max="9007199254740991" name="cost_amount" required value="${Number(proposal.cost_amount || 0)}"></label><label class="field">제안자 예상 효과금액(원)<input type="number" min="0" step="1" max="9007199254740991" name="proposer_effect_amount" required value="${Number(proposal.proposer_effect_amount || 0)}"></label></div>
        </section>
        <div class="form-submit-bar"><label class="check-label"><input name="content_acknowledged" type="checkbox" required> 내용만 정정하며 기존 평가·결재를 재승인하지 않는다는 점을 확인했습니다.</label><div><button type="button" class="button button-ghost" data-route="admin/edit/${escapeHtml(id)}">취소</button><button type="submit" class="button button-primary">관리자 내용 수정 저장</button></div></div>
      </form>
      <section class="section"><div class="section-heading"><div><span class="eyebrow">CONTENT HISTORY · ADMIN ONLY</span><h2>내용 수정 이력</h2><p>최근 50건 · 수정 전후 내용과 사유를 확인하세요.</p></div></div>${contentHistoryMarkup(logs)}</section>`;
  } catch(error) {
    if (location.hash !== route) return;
    main.innerHTML = `<section class="empty-state"><h2>내용 수정 화면을 열지 못했습니다.</h2><p>${escapeHtml(error.message)}</p><p>V2.7.4 SQL 적용과 시스템 관리자 로그인을 확인하세요. 기존 제안은 변경되지 않았습니다.</p><button class="button button-ghost" data-route="admin/edit/${escapeHtml(id)}">돌아가기</button></section>`;
  }
}
async function handleAdminContentSubmit(form) {
  if (form.dataset.submitting === "true") return;
  const session = await store.getAdminSession();
  if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 내용을 수정할 수 있습니다. 다시 로그인하세요.");
  if (!form.elements.content_acknowledged.checked) throw new Error("기존 평가·결재 유지 안내에 체크하세요.");
  syncAllRichEditors(form);
  const data = new FormData(form);
  const patch = {};
  for (const key of Object.keys(ADMIN_CONTENT_LABELS)) {
    if (key.endsWith("_amount")) patch[key] = Number(data.get(key));
    else if (key === "title") patch[key] = String(data.get(key) || "").trim();
    else {
      patch[key] = sanitizeRichTextHtml(String(data.get(key) || ""));
      if (!richTextPlainText(patch[key]).trim()) throw new Error(`${ADMIN_CONTENT_LABELS[key]} 내용을 입력하세요.`);
    }
  }
  const reason = String(data.get("admin_content_reason") || "").trim();
  if (reason.length < 5 || reason.length > 1000) throw new Error("수정 사유는 5~1,000자로 입력하세요.");
  if (!confirm("제안 내용을 관리자 권한으로 수정하시겠습니까?\n수정 전후 내용과 사유가 기록됩니다. 평가점수·승인기록·포상금은 변경하지 않습니다.")) return;
  const button = form.querySelector('button[type="submit"]');
  form.dataset.submitting = "true";button.disabled = true;button.textContent = "내용 저장·확인 중…";
  let saved = false;
  try {
    const result = await store.adminUpdateContent(form.dataset.id, patch, reason, form.dataset.expectedAt || null);
    saved = true;
    const verified = await store.getAdminContent(form.dataset.id);
    if (Number(verified.admin_content_revision) !== Number(result.proposal.admin_content_revision)
        || Object.keys(patch).some(key => verified[key] !== patch[key])) {
      throw new Error("저장 후 조회 내용이 다릅니다. 다른 변경이 있었는지 확인하세요.");
    }
    state.proposals = state.proposals.map(row => row.id === verified.id ? {...row,...verified} : row);
    go(`detail/${verified.proposal_no}`);
    showToast("관리자 내용 수정 완료 · 저장 내용 확인 · 기존 평가·결재 유지");
  } catch(error) {
    if (saved) throw new Error(`저장 요청은 처리됐지만 확인을 마치지 못했습니다. 중복 저장하지 말고 상세화면을 다시 확인하세요. ${error.message}`);
    throw error;
  } finally {
    delete form.dataset.submitting;
    if (button.isConnected) {button.disabled=false;button.textContent="관리자 내용 수정 저장";}
  }
}

// V2.8.1: existing and new proposal scores may be corrected by a system administrator.
// These are explicitly labelled as administrator corrections, never as a fresh proposer/team signature.
async function renderAdminScoreCorrection(id, drafts = {}) {
  if (!state.admin?.isSystemAdmin) {
    main.innerHTML=`<section class="empty-state"><h2>시스템 관리자 전용입니다.</h2></section>`;
    return;
  }
  if (!id) { main.innerHTML=`<section class="empty-state"><h2>대상 제안번호를 확인하세요.</h2></section>`;return; }
  main.innerHTML=`<section class="loading-card"><div class="spinner"></div><p>1·2·3차 평가점수와 심사결과를 확인하는 중입니다.</p></section>`;
  try {
    const [info, proposal] = await Promise.all([store.getAdminScoreStatus(id), store.getAdminContent(id)]);
    if (!proposal || proposal.id !== id || (proposal.updated_at || null) !== (info.updated_at || null)) {
      throw new Error("조회 중 제안이 변경되었습니다. 최신 화면을 다시 열어 주세요.");
    }
    if (routeParts()[0]!=="admin" || routeParts()[1]!=="score" || routeParts()[2]!==id) return;
    state.proposals = state.proposals.map(row => row.id === id ? { ...row, ...proposal } : row);
    const history=Array.isArray(info.history)?info.history:[];
    const historyMarkup=history.length
      ? `<details class="admin-first-evaluation-section"><summary>관리자 평가 보완 이력 (${history.length}건 표시)</summary><div style="margin-top:12px">${history.map(h=>`<div class="evaluation-lock-note" style="margin:8px 0"><strong>${escapeHtml(h.actor_name||'관리자')}</strong> · ${escapeHtml(h.corrected_at?new Date(h.corrected_at).toLocaleString('ko-KR'):'')}<br>1차 ${h.before_scores?.first_total??'-'} → ${h.after_scores?.first_total??'-'}점 / 2차 ${h.before_scores?.team_total??'-'} → ${h.after_scores?.team_total??'-'}점<br>${escapeHtml(h.reason||'')}</div>`).join('')}</div></details>`
      : '<p class="field-help">이 제안에 등록된 관리자 평가 보완 이력은 아직 없습니다.</p>';
    main.innerHTML=`
      <div class="evaluation-correction-workspace" data-evaluation-editor>
      <section class="page-header review-flow-page-header"><div><button class="back-link" data-route="admin/edit/${escapeHtml(id)}">← 제안 내용·심사 보기</button><span class="eyebrow">EVALUATION EDITOR · 2.9.8</span><h1>${escapeHtml(info.proposal_no)} · 1·2·3차 평가 수정</h1><p>${escapeHtml(info.title || '')}</p></div><button class="button button-ghost" data-route="detail/${escapeHtml(info.proposal_no)}">제안 상세보기</button></section>
      <nav class="correction-stage-nav" aria-label="수정할 평가 단계">
        <button type="button" data-correction-jump="firstCorrectionStage">① 1차 본인평가</button>
        <button type="button" data-correction-jump="teamCorrectionStage">② 2차 팀장평가</button>
        <button type="button" class="primary-stage" data-correction-jump="thirdCorrectionStage">③ 3차 심사 수정</button>
      </nav>
      <section class="admin-review-preview correction-current-state">
        <h2>현재 저장된 평가·심사</h2>${renderEvaluationComparison(proposal)}
        <p class="field-help">1·2차 보완과 3차 심사는 아래의 각 저장 버튼으로 따로 저장합니다. 다른 단계의 입력 중 내용은 이 화면에서 유지되며, 저장 전에는 반영되지 않습니다.</p>
        <div class="evaluation-lock-note">1·2차 저장은 기존 3차 결과·포상금·결재를 유지합니다. 3차 저장은 기존 1·2차 점수·결재기록을 유지합니다. 대표이사 상신·승인·지급완료 건의 3차 수정은 기존 기준대로 보호됩니다.</div>
        ${info.legacy_first_exempt===true?'<p class="field-help">기존 1차 면제 건입니다. 실제 1차 점수를 보완해 저장하면 면제 표시가 해제됩니다.</p>':''}
      </section>
      <form id="v281ScoreForm" class="admin-review-form" data-id="${escapeHtml(id)}" data-expected-at="${escapeHtml(info.updated_at||'')}" style="display:block;margin:0 auto">
        <section id="firstCorrectionStage" class="admin-review-preview" style="margin-bottom:16px">
          <div class="section-heading"><div><span class="eyebrow">1ST EVALUATION</span><h2>1차 평가점수 보완</h2><p>각 항목 1~10점, 가중합계 50점 이상. 관리자 보완 기록으로 표시됩니다.</p></div></div>
          ${renderEvaluationTable('v281_first',info.first_evaluation||{},{title:'1차 평가표',subtitle:'기존 점수 확인 및 관리자 보완'})}
        </section>
        <section id="teamCorrectionStage" class="admin-review-preview" style="margin-bottom:16px">
          <div class="section-heading"><div><span class="eyebrow">2ND EVALUATION</span><h2>2차 팀장평가 점수 보완</h2><p>50점 미만 기준미달 / 50점 이상 임원 승인 후 3차 심사 / 50~64점은 건수처리 후보입니다.</p></div></div>
          ${renderEvaluationTable('v281_team',info.team_evaluation||{},{title:'2차 평가표',subtitle:'기존 점수 확인 및 관리자 보완'})}
        </section>
        <section class="admin-review-preview">
          <div id="v281ScoreTotals" class="evaluation-lock-note" role="status" aria-live="polite">두 평가표를 입력하세요.</div>
          <label class="field">보완 사유 (필수, 5자 이상)<textarea name="v281_reason" rows="3" minlength="5" maxlength="1000" required placeholder="예: 기존 제안의 1·2차 평가 누락 점수를 관리자 권한으로 보완"></textarea></label>
          <label class="check-label"><input type="checkbox" name="v281_confirm" required> 변경 전후 점수와 관리자 수정 이력을 기록하고 기존 결재·3차 결과·포상금은 유지하는 데 동의합니다.</label>
          <div class="form-submit-bar"><button type="button" class="button button-ghost" data-route="admin/edit/${escapeHtml(id)}">취소</button><button type="submit" class="button button-primary">1·2차 평가점수 보완 저장</button></div>
        </section>
      </form>
      <section class="admin-review-preview" style="margin:16px auto">${historyMarkup}</section>
      ${correctionThirdMarkup(proposal)}
      </div>`;
    restoreCorrectionDraft($("#v281ScoreForm"), drafts.firstDraft);
    restoreCorrectionDraft($("#adminReviewForm"), drafts.thirdDraft);
    updateAdminScorePreview();
    if ($("#adminReviewForm")) {
      refreshReviewAwardPreview($("#adminReviewForm"), proposal);
      await hydrateAdminApproval(proposal);
    }
    if (drafts.focus) jumpCorrectionStage(drafts.focus);
  } catch(error) {
    if (routeParts()[1]!=="score") return;
    main.innerHTML=`<section class="empty-state"><h2>1·2·3차 평가 수정 화면을 열 수 없습니다.</h2><p>${escapeHtml(error.message||String(error))}</p><p>위 오류를 확인한 뒤 다시 조회하세요. 제안의 기존 점수는 변경되지 않았습니다.</p><button class="button button-secondary" data-route="admin/edit/${escapeHtml(id)}">관리자 평가·심사</button></section>`;
  }
}

function updateAdminScorePreview() {
  const form=$("#v281ScoreForm");
  if(!form) return;
  for(const prefix of ['v281_first','v281_team']) updateEvaluationTotalFromForm(form,prefix);
  const area=$("#v281ScoreTotals",form);
  if(!area) return;
  try {
    const first=collectEvaluationFromForm(form,'v281_first');
    const team=collectEvaluationFromForm(form,'v281_team');
    const firstTotal=calculateEvaluationTotal(first),teamTotal=calculateEvaluationTotal(team);
    area.className=`first-eval-criteria ${firstTotal<50?'fail':'pass'}`;
    area.textContent=`1차 ${firstTotal}점 ${firstTotal<50?'· 기준미달':'· 통과'} / 2차 ${teamTotal}점 · ${adminScoreFlowLabel(teamTotal)}. 기존 결재·3차 결과·포상상태는 자동 변경되지 않습니다.`;
  } catch(_) {area.className='first-eval-criteria neutral';area.textContent='1차·2차 평가표의 각 6개 항목을 1~10점으로 모두 입력하세요.';}
}

async function submitAdminScoreCorrection(form) {
  if(form.dataset.submitting==='true' || form.closest('[data-evaluation-editor]')?.dataset.saving) return;
  if(!state.admin?.isSystemAdmin) throw new Error('시스템 관리자만 평가점수를 보완할 수 있습니다.');
  if(!form.elements.v281_confirm.checked) throw new Error('평가·결재 이력 유지 안내를 확인하세요.');
  const first=collectEvaluationFromForm(form,'v281_first');
  const team=collectEvaluationFromForm(form,'v281_team');
  const checked=validateAdminScoreCorrection(first,team,form.elements.v281_reason.value);
  const id=form.dataset.id;
  if(!confirm(`1차 ${checked.firstTotal}점 / 2차 ${checked.teamTotal}점을 관리자 보완기록으로 저장하시겠습니까?\n기존 승인·3차 평가·심사결과·포상은 바뀌지 않습니다.`)) return;
  const button=form.querySelector('button[type="submit"]');
  form.dataset.submitting='true';button.disabled=true;button.textContent='저장·재확인 중…';
  const editor = form.closest('[data-evaluation-editor]');
  if (editor) editor.dataset.saving = 'first-team';
  let saved=false;
  try {
    await store.saveAdminScoreCorrection(id,first,team,checked.reason,form.dataset.expectedAt||null);
    saved=true;
    const verified=await store.getAdminScoreStatus(id);
    if(Number(verified.first_total)!==checked.firstTotal || Number(verified.team_total)!==checked.teamTotal ||
      EVALUATION_CRITERIA.some(c=>Number(verified.first_evaluation?.[c.key])!==first[c.key] ||
        Number(verified.team_evaluation?.[c.key])!==team[c.key]))
      throw new Error('저장 후 점수 재조회가 일치하지 않습니다. 중복 저장하지 말고 관리자에게 확인하세요.');
    await refreshData();
    if (editor && form.isConnected) {
      await renderAdminScoreCorrection(id, { thirdDraft: captureCorrectionDraft($("#adminReviewForm")), focus: "thirdCorrectionStage" });
    } else if (!editor) go(`admin/edit/${id}`);
    showToast(`1·2차 평가 보완 저장 확인 · ${checked.firstTotal}점 / ${checked.teamTotal}점${checked.thirdEligible?' · 3차 심사 기준점수 충족':''}`);
  } catch(error) {
    if(saved) throw new Error(`저장 요청은 처리되었으나 확인을 마치지 못했습니다. 다시 저장하지 말고 화면을 새로 열어 확인하세요. ${error.message}`);
    throw error;
  } finally {delete form.dataset.submitting;if(editor)delete editor.dataset.saving;if(button.isConnected){button.disabled=false;button.textContent='1·2차 평가점수 보완 저장';}}
}

// One-time Q26-043 correction: dedicated administrator page, no change to standard scoring flows.
async function renderQ26043Exception() {
  if (!state.admin?.isSystemAdmin) {
    main.innerHTML = `<section class="empty-state"><h2>시스템 관리자 전용입니다.</h2></section>`;
    return;
  }
  main.innerHTML = `<section class="loading-card"><div class="spinner"></div><p>Q26-043 기존 점수와 저장 상태를 확인하는 중입니다.</p></section>`;
  try {
    const info = await store.getQ26043ExceptionStatus();
    if (routeParts()[0] !== "admin" || routeParts()[1] !== "q26043") return;
    if (info.proposal_no !== ONE_OFF_NUMBER) throw new Error("대상 제안번호가 일치하지 않습니다.");
    const disabled=Boolean(info.already_saved);
    const beforeTitle=info.first_total == null ? "미입력" : `${Number(info.first_total)}점`;
    const teamTitle=info.team_total == null ? "미입력" : `${Number(info.team_total)}점`;
    const thirdWarning=info.third_total == null ? "" : `<p><strong>주의:</strong> 이 건은 이미 3차 평가가 ${Number(info.third_total)}점으로 기록되어 있습니다. 1·2차 점수 보완은 기존 3차 결과를 변경하거나 재승인하지 않습니다.</p>`;
    main.innerHTML=`
      <section class="page-header"><div><button class="back-link" data-route="admin">← 관리자 목록</button><span class="eyebrow">Q26-043 · ONE-TIME CORRECTION</span><h1>1·2차 평가점수 한 번 보완</h1><p>${escapeHtml(info.title||"")} · 다른 제안은 수정할 수 없습니다.</p></div><div class="header-buttons"><button type="button" class="button button-ghost" data-route="detail/Q26-043">제안 상세보기</button></div></section>
      <section class="admin-review-preview" style="max-width:1000px;margin:0 auto 18px;">
        <h2>기존 평가 기록 확인</h2><p>1차: <strong>${escapeHtml(beforeTitle)}</strong>　·　2차: <strong>${escapeHtml(teamTitle)}</strong>　·　심사결과: ${escapeHtml(info.review_result||"-")}</p>
        ${disabled ? `<div class="evaluation-lock-note" role="status">Q26-043 한시 보완이 이미 완료되었습니다. 추가 저장은 잠겨 있습니다. ${info.saved_at ? `보완 시각: ${escapeHtml(new Date(info.saved_at).toLocaleString('ko-KR'))}` : ""}</div>` :
          `<div class="evaluation-lock-note"><strong>이번 보완은 Q26-043 한 건에 한 번만 적용됩니다.</strong><br>시스템 관리자 기록으로 남으며 제안자 자기평가·팀장평가를 대신 보완하는 작업입니다. 기존 결재·심사결과·3차 점수·포상금은 변경하지 않습니다.</div>`}
        ${thirdWarning}
      </section>
      ${disabled ? `<section class="admin-review-preview" style="max-width:1000px;margin:0 auto;">${renderEvaluationTable("q43_first",info.first_evaluation||{},{readOnly:true,title:"1차 보완 점수"})}${renderEvaluationTable("q43_team",info.team_evaluation||{},{readOnly:true,title:"2차 보완 점수"})}</section>` : `
      <form id="v280Form" class="admin-review-form" data-expected-at="${escapeHtml(info.updated_at||"")}" style="display:block;max-width:1000px;margin:0 auto;">
        <section class="admin-review-preview" style="margin-bottom:16px;">
          <div class="section-heading"><div><span class="eyebrow">1ST EVALUATION</span><h2>1차 · 제안자 자기평가 보완</h2><p>각 항목 1~10점, 가중합계 <strong>50점 이상</strong>이어야 저장됩니다.</p></div></div>
          ${renderEvaluationTable("oneoff_first",info.first_evaluation||{},{title:"1차 평가점수",subtitle:"관리자 보완 입력 · 원본 변경 이력 보존"})}
        </section>
        <section class="admin-review-preview" style="margin-bottom:16px;">
          <div class="section-heading"><div><span class="eyebrow">2ND EVALUATION</span><h2>2차 · 팀장평가 보완</h2><p>각 항목 1~10점, 50점 미만도 점수 자체는 기록됩니다. 기존 결재상태를 자동 변경하지 않습니다.</p></div></div>
          ${renderEvaluationTable("oneoff_team",info.team_evaluation||{},{title:"2차 평가점수",subtitle:"관리자 보완 입력 · 원본 변경 이력 보존"})}
        </section>
        <section class="admin-review-preview">
          <p id="q43Totals" role="status">두 평가표의 6개 항목을 모두 입력하세요.</p>
          <label class="field">보완 사유 (필수, 5자 이상)<textarea name="q43_reason" rows="3" minlength="5" maxlength="1000" required placeholder="예: 기존 접수 제안의 1·2차 누락 점수 관리자로 보완 입력"></textarea></label>
          <label class="check-label"><input type="checkbox" name="q43_confirm" required> 기존 결재·심사결과·포상은 유지하며 Q26-043만 한 번 보완하는 데 동의합니다.</label>
          <div class="form-submit-bar"><button type="button" class="button button-ghost" data-route="detail/Q26-043">취소</button><button type="submit" class="button button-primary">Q26-043 점수 한 번 저장</button></div>
        </section>
      </form>`}
    `;
    if (!disabled) updateQ26043Preview();
  } catch (error) {
    if (routeParts()[1] !== "q26043") return;
    main.innerHTML = `<section class="empty-state"><h2>점수 보완 화면을 열 수 없습니다.</h2><p>${escapeHtml(error.message||String(error))}</p><button type="button" class="button button-secondary" data-route="admin">관리자 목록</button></section>`;
  }
}

function updateQ26043Preview() {
  const form = $("#v280Form");
  if (!form) return;
  for (const prefix of ["oneoff_first","oneoff_team"]) updateEvaluationTotalFromForm(form,prefix);
  const totals = $("#q43Totals",form);
  if (!totals) return;
  try {
    const first=collectEvaluationFromForm(form,"oneoff_first");
    const team=collectEvaluationFromForm(form,"oneoff_team");
    const firstTotal=calculateEvaluationTotal(first), teamTotal=calculateEvaluationTotal(team);
    totals.textContent=`1차 ${firstTotal}점 ${firstTotal>=50?'· 기준 충족':'· 기준미달'} / 2차 ${teamTotal}점 ${teamTotal>=65?'· 3차 평가 대상 점수':teamTotal>=50?'· 건수처리 후보 / 3차 심사 필요':'· 기준미달 구간'} (기존 처리상태는 자동 변경되지 않습니다)`;
  } catch(_) { totals.textContent="1차·2차 각각 6개 항목을 모두 1~10점으로 입력하세요."; }
}

async function submitQ26043Exception(form) {
  if (form.dataset.submitting==="true") return;
  if (!state.admin?.isSystemAdmin) throw new Error("시스템 관리자 전용 기능입니다.");
  if (!form.elements.q43_confirm.checked) throw new Error("결재기록 유지 안내에 체크하세요.");
  const first=collectEvaluationFromForm(form,"oneoff_first");
  const team=collectEvaluationFromForm(form,"oneoff_team");
  const checked=validateOneOffEvaluation(first,team,form.elements.q43_reason.value);
  if (!confirm(`Q26-043 제안의 1차 ${checked.firstTotal}점, 2차 ${checked.teamTotal}점을 관리자로 보완하시겠습니까?\n한 번 저장하면 다시 잠기며 기존 결재·결과·포상은 그대로입니다.`)) return;
  const button=form.querySelector('button[type="submit"]');
  form.dataset.submitting="true";button.disabled=true;button.textContent="한 번 저장·검증 중…";
  let sent=false;
  try {
    const saved=await store.saveQ26043Exception(first,team,checked.reason,form.dataset.expectedAt||null);
    sent=true;
    const confirmed=await store.getQ26043ExceptionStatus();
    if (!confirmed.already_saved || Number(confirmed.first_total)!==checked.firstTotal ||
        Number(confirmed.team_total)!==checked.teamTotal ||
        EVALUATION_CRITERIA.some(c=>Number(confirmed.first_evaluation?.[c.key])!==first[c.key] || Number(confirmed.team_evaluation?.[c.key])!==team[c.key]))
      throw new Error("저장 후 점수가 일치하는지 확인하지 못했습니다. 중복 저장하지 말고 재조회하세요.");
    await refreshData();
    await renderQ26043Exception();
    showToast(`Q26-043 보완 완료 · 1차 ${checked.firstTotal}점 / 2차 ${checked.teamTotal}점`);
  } catch(error) {
    if (sent) throw new Error(`저장 요청 후 확인이 완료되지 않았습니다. 다시 저장하지 말고 화면을 새로고침해 확인하세요. ${error.message}`);
    throw error;
  } finally {delete form.dataset.submitting;if(button.isConnected){button.disabled=false;button.textContent="Q26-043 점수 한 번 저장";}}
}

async function renderLegacyScoreEditor(id) {
  await mountLegacyScoreEditor({root:main,id,store,systemAdmin:state.admin?.isSystemAdmin===true,navigate:go,notify:showToast,refresh:refreshData});
}

async function renderPaidLegacyEditor(id) {
  await mountPaidLegacyEditor({root:main,id,store,systemAdmin:state.admin?.isSystemAdmin===true,navigate:go,notify:showToast,refresh:refreshData});
}

// V2.9.8: one third-review form renderer for both review and score-correction routes.
function defaultThirdReviewMode(proposal) {
  if (proposal.approval_required === false) return "outcome";
  if (["score", "outcome"].includes(proposal.third_review_mode)) return proposal.third_review_mode;
  if (proposal.second_evaluation_total != null) return "score";
  return Number(proposal.team_leader_evaluation_total) >= 65 ? "score" : "outcome";
}

function renderThirdReviewFields(proposal, { correction = false } = {}) {
  return `      <section id="thirdCorrectionStage" class="admin-review-fields review-flow-third" data-evaluation-stage="3" aria-label="3차 심사위원 평가">
        <section class="second-evaluation-section">
          <div class="section-heading"><div><span class="eyebrow">STEP 03 · 3RD EVALUATION</span><h2>3차 심사위원 평가</h2><p>채택은 점수심사, 건수처리·미채택·보류·중복제안은 점수 없이 결과심사가 가능합니다. 전자결재 대상은 임원 승인이 필요합니다. 전자결재 제외 과거 건은 관리자 결과 정정이 가능하며, 상신·승인·지급 완료 보호는 유지합니다.</p></div></div>
          <div class="review-third-saved">저장된 3차 평가: <strong>${proposal.third_review_mode === "outcome" ? "결과심사 완료" : proposal.second_evaluation_total == null ? "미평가" : `${Number(proposal.second_evaluation_total)}점`}</strong> · 심사결과: <strong>${escapeHtml(proposal.review_result || "미심사")}</strong><span>${proposal.third_review_mode === "outcome" ? "결과심사로 저장된 건입니다. 3차 점수가 필요하면 아래에서 ‘점수심사’를 선택하세요. 기존 항목 점수가 없는 경우 직접 입력해야 합니다." : "아래 입력값은 3차 심사 저장 버튼을 눌러야 반영됩니다."}</span></div>
          <label class="field">심사방식
            <select name="review_mode" id="reviewMode"><option value="score" ${defaultThirdReviewMode(proposal) === "score" ? "selected" : ""}>점수심사 — 3차 점수 입력·수정</option><option value="outcome" ${defaultThirdReviewMode(proposal) === "outcome" ? "selected" : ""}>결과심사 — 결과만 수정 (점수 입력 없음)</option></select>
          </label>
          ${proposal.approval_required === false && proposal.payment_status !== "완료" ? `<aside class="legacy-adoption-path" aria-label="기존 심사 건 채택 변경 안내">
            <div><span class="legacy-adoption-kicker">기존 심사 건 · 채택 변경</span>
              <strong>‘채택’은 기존 확정 심사 총점 등록 화면에서 처리합니다.</strong>
              <p>이 건은 전자결재 제외 과거 제안입니다. 결과심사에서는 채택 점수·포상금을 확정할 수 없습니다. 실제 기존 평가표의 <b>확정 총점</b>과 근거를 확인한 뒤, 별도 등록 화면에서 ‘채택’을 저장하고 대표이사 상신 목록으로 이어가세요.</p>
              <p class="legacy-adoption-meta">현재 결과: <b>${escapeHtml(proposal.review_result || "미심사")}</b> · 저장된 기존 총점: <b>${proposal.score == null ? "미등록" : `${Number(proposal.score)}점 (원본 확인 필요)`}</b></p>
            </div>
            <button type="button" class="button button-primary" data-route="admin/legacy-score/${escapeHtml(proposal.id)}">기존 심사 채택 변경하기</button>
          </aside>` : ""}
          <p class="evaluation-lock-note legacy-adoption-alert" id="legacyAdoptionHint" role="status" hidden>기존 과거 제안의 ‘채택’은 이 3차 결과심사 저장 버튼으로 저장되지 않습니다. 위 ‘기존 심사 채택 변경하기’에서 실제 확정 총점·근거를 등록해 주세요.</p>
          <p class="evaluation-lock-note" id="outcomeReviewNotice" hidden>결과심사는 점수를 새로 넣지 않습니다. 기존 점수는 보존하며, 건수처리는 2차 점수 기준 50~59점 5,000원 · 60~65점 10,000원 / 미채택·보류·중복제안 0원을 지급 예정액으로 저장합니다.</p>
          <fieldset id="secondEvaluationFieldset" class="evaluation-fieldset" disabled>
            ${renderEvaluationTable("second", proposal.second_evaluation || {}, { title:"3차 심사위원 평가표", subtitle:"심사위원회 공동평가 · 입력 및 수정" })}
          </fieldset>
          <div id="secondEvaluationGateMessage" class="evaluation-lock-note">평가점수와 임원 승인기록을 확인하고 있습니다.</div>
        </section>
        <div class="form-grid two">
          <label class="field">업무상태
            <input type="text" value="${hasThirdReview(proposal) ? "심사완료" : (proposal.status === "심사중" ? "3차 평가대기" : escapeHtml(proposal.status))}" readonly>
            <small class="field-help">3차 심사위원 평가 완료 시 자동으로 ‘심사완료’ 처리됩니다.</small>
          </label>
          <label class="field">심사결과
            <select name="review_result">${REVIEW_RESULTS.map((v) => `<option ${proposal.review_result === v ? "selected" : ""}>${v}</option>`).join("")}</select>
          </label>
          <label class="field">시행부서
            <input name="implementing_department" value="${escapeHtml(proposal.implementing_department || "")}">
          </label>
          <label class="field">실시상태
            <select name="implementation_status">${IMPLEMENTATION_STATUSES.map((v) => `<option ${proposal.implementation_status === v ? "selected" : ""}>${v}</option>`).join("")}</select>
          </label>
          <label class="field">실시일
            <input type="date" name="implemented_date" value="${escapeHtml(proposal.implemented_date || "")}">
          </label>
          <label class="field">최종 심사점수
            <input type="text" name="score_display" value="${proposal.second_evaluation_total == null ? "3차 평가 후 자동계산" : `${Number(proposal.second_evaluation_total)}점`}" readonly>
            <small class="field-help">최종 점수는 3차 심사위원회 평가표의 가중치 환산 총점으로 자동 저장됩니다.</small>
          </label>
          <label class="field">지급상태
            <select name="payment_status">${PAYMENT_STATUSES.filter(v=>v!=="완료"||proposal.payment_status==="완료").map((v) => `<option ${proposal.payment_status === v ? "selected" : ""}>${v}</option>`).join("")}</select>
          </label>
          <label class="field">심사 확정 효과금액(원)
            <input type="number" min="0" step="1000" name="effect_amount" value="${Number(proposal.effect_amount || 0)}">
            <small class="field-help">제안자 예상 ${formatCurrency(proposal.proposer_effect_amount)} · 검토 후 최종 확정액을 입력하세요.</small>
          </label>
        </div>
        <label class="field">심사의견
          <textarea name="review_comment" rows="5">${escapeHtml(proposal.review_comment || "")}</textarea>
        </label>
        <label class="field">심사·수정 사유 (필수)
          <textarea name="review_reason" rows="2" minlength="5" maxlength="1000" required placeholder="예: 단순한 개선으로 판단하여 미채택으로 정정"></textarea>
          <small class="field-help">변경 전후 점수·결과·포상금과 관리자·시간이 기록됩니다. 1·2차 점수와 기존 전자서명은 바뀌지 않습니다.</small>
        </label>
        <div class="award-preview" id="awardPreview">
          <small>대표이사 승인 전 지급 예정액</small>
          <strong>산정기준 확인 중</strong>
          <small id="awardBasis" role="status" aria-live="polite"></small>
          <small>입력 중 계산액입니다. 저장 후 목록·대표상신에 반영됩니다.</small>
        </div>
        <section class="admin-approval-box">
          <div class="section-heading"><div><span class="eyebrow">APPROVAL</span><h2>전자결재 처리</h2></div></div>
          <div id="adminApprovalProgress"><div class="analytics-empty">결재 기록을 확인하고 있습니다.</div></div>
          <div id="adminApprovalAction"><div class="approval-permission blocked"><strong>서명권한 확인 중</strong><p>본인에게 지정된 결재단계를 확인하고 있습니다.</p></div></div>
        </section>
        <div class="admin-review-actions">
          ${correction ? '<span class="field-help">이 버튼은 3차만 저장합니다. 1·2차 점수는 유지됩니다.</span>' : `<button type="button" class="button button-danger" data-action="delete-proposal" data-id="${escapeHtml(proposal.id)}">제안 삭제</button>`}
          <div><button type="button" class="button button-ghost" data-route="admin">취소</button><button class="button button-primary" type="submit" disabled data-review-save>3차 심사 저장</button></div>
        </div>
      </section>`;
}

function correctionThirdMarkup(proposal) {
  if (proposal.approval_required === false && (proposal.payment_status === "완료" || hasLegacyScore(proposal))) {
    const paid = proposal.payment_status === "완료";
    return `<section id="thirdCorrectionStage" class="admin-review-preview correction-special-stage" data-evaluation-stage="3">
      <span class="eyebrow">STEP 03 · 3차 / 기존 심사</span><h2>${paid ? "지급완료 과거 건 · 결과 정정" : "기존 심사 총점 수정"}</h2>
      ${renderEvaluationComparison(proposal)}
      <p>${paid ? "이 건은 이미 지급완료되어 일반 3차 점수 수정이 잠겨 있습니다. 지급기록을 보존하는 전용 결과 정정 화면을 사용하세요." : "기존 심사 총점을 등록한 제안입니다. 없는 3차 항목 점수를 만들지 않고 전용 총점 화면에서 확인·수정합니다."}</p>
      <button type="button" class="button button-primary" data-route="admin/${paid ? "paid-legacy" : "legacy-score"}/${escapeHtml(proposal.id)}">${paid ? "과거 결과 정정 열기" : "기존 심사점수 수정 열기"}</button>
    </section>`;
  }
  return `<form id="adminReviewForm" class="admin-review-form review-flow-form" data-correction-page="true" data-id="${escapeHtml(proposal.id)}" data-expected-at="${escapeHtml(proposal.updated_at || '')}">${renderThirdReviewFields(proposal, { correction: true })}</form>`;
}

// Keep drafts only in memory, within this proposal's current editing session.
function captureCorrectionDraft(form) {
  if (!form || form.dataset.draftDirty !== "true") return null;
  return Array.from(form.elements).filter(el => el.name && !["submit", "button"].includes(el.type))
    .map(el => ({ name: el.name, value: el.value, checked: el.type === "checkbox" ? el.checked : null }));
}
function restoreCorrectionDraft(form, draft) {
  if (!form || !Array.isArray(draft)) return;
  for (const saved of draft) {
    const input = form.elements.namedItem(saved.name);
    if (!input || input.readOnly) continue;
    if (saved.checked !== null) input.checked = saved.checked;
    else input.value = saved.value;
  }
  form.dataset.draftDirty = "true";
}
function jumpCorrectionStage(stage) {
  const target = document.getElementById(stage);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true });
}

function renderAdminEdit(id) {
  const proposal = state.proposals.find((item) => item.id === id);
  if (hasLegacyScore(proposal) && proposal?.approval_required===false && proposal?.payment_status!=="완료") { void renderLegacyScoreEditor(id); return; }
  if (proposal?.approval_required === false && proposal?.payment_status === "완료") { void renderPaidLegacyEditor(id); return; }
  if (!proposal) {
    main.innerHTML = `<div class="empty-state"><h2>제안을 찾지 못했습니다.</h2><button class="button button-primary" data-route="admin">관리자 목록</button></div>`;
    return;
  }

  main.innerHTML = `
    <section class="page-header review-flow-page-header">
      <div><button class="back-link" data-route="admin">← 관리자 목록</button><span class="eyebrow">ADMIN REVIEW</span><h1>${escapeHtml(proposal.proposal_no)} 관리자 평가·심사</h1><p>${escapeHtml(proposal.title)}</p></div>
      <div class="header-buttons">
        ${proposal.approval_required===false&&proposal.payment_status!=="완료"?`<button class="button button-primary" data-route="admin/legacy-score/${escapeHtml(proposal.id)}">기존 심사점수 등록·대표상신</button>`:""}
        <button class="button button-primary" data-route="admin/content/${escapeHtml(proposal.id)}">관리자 내용 수정</button>
        <button class="button button-primary" data-route="admin/score/${escapeHtml(proposal.id)}">1·2·3차 평가 수정</button>
        <button class="button button-secondary" data-action="v272-reset-pin" data-id="${escapeHtml(proposal.id)}">수정번호 재설정</button>
        <button class="button button-ghost" data-action="print-proposal" data-no="${escapeHtml(proposal.proposal_no)}">제안서 인쇄</button>
        <button class="button button-ghost" data-route="detail/${escapeHtml(proposal.proposal_no)}">공개 상세보기</button>
      </div>
    </section>

    <form id="adminReviewForm" class="admin-review-form review-flow-form" data-id="${escapeHtml(proposal.id)}" data-expected-at="${escapeHtml(proposal.updated_at || '')}">
      <section class="review-flow-summary"><div class="section-heading"><div><span class="eyebrow">EVALUATION FLOW · 2.9.5</span><h2>1차 → 2차 → 3차 평가</h2><p>앞선 평가를 확인한 뒤 점수심사 또는 결과심사를 선택하세요. 기존 1·2차 점수와 결재기록은 유지됩니다.</p></div></div>${renderEvaluationComparison(proposal)}</section>
      <details class="review-content-box" open><summary>제안내용·사진 확인 <span>클릭하여 접기 / 펼치기</span></summary>
      <section class="admin-review-preview">
        <div class="review-preview-head">
          <div><strong>${escapeHtml(proposal.proposer_name)}</strong><span>${escapeHtml(proposal.department)} · ${escapeHtml(proposal.category)}제안</span></div>
          ${statusBadge(proposal.status)}
        </div>
        ${contentCorrectionNotice(proposal)}
        <h2>현재 문제점</h2>${renderRichText(proposal.current_problem)}
        <h2>개선방안</h2>${renderRichText(proposal.improvement_plan)}
        <h2>기대효과</h2>${renderRichText(proposal.expected_effect)}
        <div class="award-preview">
          <small>제안자 예상 효과금액</small>
          <strong>${formatCurrency(proposal.proposer_effect_amount)}</strong>
          <span>제안자가 작성한 원본 금액입니다. 심사 시 근거를 확인한 뒤 아래 3차 심사 영역에서 최종 금액을 확정하세요.</span>
        </div>
        <div class="admin-image-pair">
          <div><strong>개선 전</strong>${renderImages(proposal.before_images, "개선 전 사진")}</div>
          <div><strong>개선 후</strong>${renderImages(proposal.after_images, "개선 후 사진")}</div>
        </div>
        ${renderAiEffectAnalysis(proposal, null, true)}
      </section>
      </details>
      ${renderStoredEvaluationStage(proposal, 1, { allowCorrection: true, prefix: "admin" })}
      ${renderStoredEvaluationStage(proposal, 2, { allowCorrection: true, prefix: "admin" })}
      ${renderThirdReviewFields(proposal)}
    </form>
  `;
  refreshReviewAwardPreview($("#adminReviewForm"),proposal);
  hydrateAdminApproval(proposal).catch((error) => console.warn("전자결재 현황을 불러오지 못했습니다.", error));
  hydrateAiEffectAnalysis(proposal, true).catch((error) => console.warn("AI 효과분석을 불러오지 못했습니다.", error));
}

async function hydrateAdminApproval(proposal) {
  const form=$("#adminReviewForm");
  if (!form || form.dataset.id!==proposal.id) return;
  const gate=form.querySelector("#secondEvaluationGateMessage");
  const fieldset=form.querySelector("#secondEvaluationFieldset");
  const save=form.querySelector("[data-review-save]");
  let records,context;
  try { context=await store.getReviewApprovalContext(proposal.id); records=context.records; }
  catch(error){ if(!form.isConnected)return; gate.textContent=`결재기록 조회 실패: ${error.message||"다시 조회하세요."} 저장은 잠겨 있습니다.`; if(save)save.disabled=true;return; }
  if(!form.isConnected || $("#adminReviewForm")!==form)return;
  const target=form.querySelector("#adminApprovalProgress");
  const legacyExcluded=isLegacyOutcomeReview(proposal,records,context);
  if(target)target.innerHTML=legacyExcluded
    ? `<div class="evaluation-lock-note"><strong>전자결재 제외 과거 제안</strong><br>실제 진행된 결재는 없습니다. 자동작성 ${Number(context.auto_author_count)||0}건과 빈 대기 ${Number(context.empty_pending_count)||0}건은 삭제하지 않고 보존합니다. 임원 승인을 임의로 만들지 않습니다.</div>`
    : renderApprovalProgress(state.approvalSteps,records,{error:state.approvalStepsError,belowStandard:isBelowStandardClosed(proposal)});
  const actionTarget=form.querySelector("#adminApprovalAction");
  if(actionTarget){
    if(legacyExcluded)actionTarget.innerHTML=`<p class="field-help">관리자는 위 결과심사에서 사유를 남기고 심사완료로 저장할 수 있습니다. 이 작업은 대표이사 상신·승인이나 지급 처리가 아닙니다.</p>`;
    else {const permission=resolveApprovalPermission(proposal,state.approvalSteps,records,state.admin?.assignments||[]);actionTarget.innerHTML=renderApprovalAction(permission,proposal.id)+`<p class="field-help">전자결재 서명권한과 위의 3차 심사 저장권한은 별도입니다.</p>`;}
  }
  form._reviewRecords=records;
  form._reviewContext=context;
  applyReviewMode(form,proposal,records);

}

function applyReviewMode(form, proposal, records=form?._reviewRecords) {
  if(!form || !proposal)return;
  const mode=form.elements.review_mode?.value||"score";
  const outcome=mode==="outcome";
  const scoreOption=form.elements.review_mode?.querySelector('option[value="score"]');
  if(scoreOption)scoreOption.disabled=proposal.approval_required===false;
  const decision=thirdReviewDecision(proposal,state.approvalSteps,records,state.admin?.isSystemAdmin===true,mode,form._reviewContext);
  const fieldset=form.querySelector("#secondEvaluationFieldset");
  if(fieldset){fieldset.hidden=outcome;fieldset.disabled=outcome||!decision.allowed;}
  const notice=form.querySelector("#outcomeReviewNotice");if(notice)notice.hidden=!outcome;
  const select=form.elements.review_result;
  const isLegacy=proposal.approval_required===false;
  if(select){
    // Never silently change an existing saved result from 채택 to 미심사.
    // Legacy adoption is handled by the dedicated verified-total workflow.
    for(const option of select.options)option.disabled=outcome&&option.value==="채택"&&!isLegacy;
  }
  const needsDedicatedAdoption=outcome&&isLegacy&&select?.value==="채택";
  const hint=form.querySelector("#legacyAdoptionHint");if(hint)hint.hidden=!needsDedicatedAdoption;
  const gate=form.querySelector("#secondEvaluationGateMessage");if(gate){
    gate.textContent=needsDedicatedAdoption
      ? "기존 과거 건의 채택은 ‘기존 심사 채택 변경하기’에서 원본 확정 총점으로 처리하세요. 여기서 채택을 임의 저장하지 않습니다."
      : decision.reason;
    gate.classList.toggle("evaluation-ready-note",decision.allowed&&!needsDedicatedAdoption);
  }
  const save=form.querySelector("[data-review-save]");if(save){save.disabled=!decision.allowed||needsDedicatedAdoption;save.textContent=decision.editing?"3차 심사 수정 저장":"3차 심사 저장";}
  const total=outcome?null:updateEvaluationTotalFromForm(form,"second");
  const values={};for(const item of EVALUATION_CRITERIA)values[item.key]=Number(form.elements[`second_eval_${item.key}`]?.value||0);
  const score=outcome?null:calculateEvaluationTotal(values);
  if(form.elements.score_display)form.elements.score_display.value=outcome?"결과심사 · 점수 신규 입력 없음":`${score}점`;
  refreshReviewAwardPreview(form,proposal);
}

function refreshReviewAwardPreview(form,proposal) {
  if(!form || !proposal)return;
  const amount=form.querySelector("#awardPreview strong"),basis=form.querySelector("#awardBasis");
  if(!amount)return;
  if(["상신완료","승인완료"].includes(proposal.ceo_submission_status)||proposal.payment_status==="완료") {
    amount.textContent=formatCurrency(proposal.award_amount||0);
    if(basis)basis.textContent="이미 상신·승인·지급된 저장금액입니다. 자동 변경하지 않습니다.";
    return;
  }
  const mode=form.elements.review_mode?.value||"score";
  const values={};let complete=true;
  for(const item of EVALUATION_CRITERIA) {
    const raw=form.elements[`second_eval_${item.key}`]?.value;
    const n=Number(raw);if(raw==null||String(raw).trim()===""||!Number.isInteger(n)||n<1||n>10)complete=false;
    values[item.key]=n;
  }
  const total=mode==="score"&&complete?calculateEvaluationTotal(values):null;
  const preview=reviewAwardPreview(proposal,mode,form.elements.review_result?.value,total);
  amount.textContent=preview.ready?formatCurrency(preview.award.amount):"미확정";
  if(basis)basis.textContent=preview.message;
}

function buildProposalPayload(form) {
  syncAllRichEditors(form);
  const data = new FormData(form);
  const select = form.querySelector("#employeeSelect");
  const option = select?.selectedOptions?.[0];
  const employeeName = String(data.get("proposer_name") || "").trim();
  const employeeDepartment = String(option?.dataset?.department || "").trim();
  if (!employeeName || !employeeDepartment) {
    throw new Error("직원명단에서 제안자를 선택하세요.");
  }

  const implementation = normalizeImplementationDetails(
    data.get("implementation_status"),
    data.get("implemented_date"),
  );

  const currentProblem = String(data.get("current_problem") || "").trim();
  const improvementPlan = String(data.get("improvement_plan") || "").trim();
  const expectedEffect = String(data.get("expected_effect") || "").trim();
  if (!richTextPlainText(currentProblem)) throw new Error("현재 문제점을 입력하세요.");
  if (!richTextPlainText(improvementPlan)) throw new Error("개선방안을 입력하세요.");
  if (!richTextPlainText(expectedEffect)) throw new Error("기대효과를 입력하세요.");

  return {
    proposer_name: employeeName,
    department: employeeDepartment,
    category: data.get("category"),
    title: data.get("title")?.trim(),
    current_problem: sanitizeRichTextHtml(currentProblem),
    improvement_plan: sanitizeRichTextHtml(improvementPlan),
    expected_effect: sanitizeRichTextHtml(expectedEffect),
    cost_amount: Number(data.get("cost_amount") || 0),
    proposer_effect_amount: Number(data.get("proposer_effect_amount") || 0),
    first_evaluation: collectEvaluationFromForm(form, "first"),
    ...implementation,
    edit_pin: data.get("edit_pin"),
  };
}

async function handleProposalSubmit(form) {
  const running=submissionGate.state(form);if(running.promise)return running.promise;
  const draft=proposalDraft,knownReceipt=draft?.getReceipt();
  if(knownReceipt?.proposal_no){go(`receipt/${encodeURIComponent(knownReceipt.proposal_no)}`);return;}
  const requestId=draft?.getRequestId()||(form.dataset.requestId ||= crypto.randomUUID());
  const isEdit=form.dataset.edit==='true',button=form.querySelector('button[type="submit"]');
  const before=formImageSelections?.before||createImageSelection([]),after=formImageSelections?.after||createImageSelection([]);
  let refreshed=false;
  button.disabled=true;button.dataset.submitting='true';button.textContent=isEdit?'수정 저장 중…':'제출 중…';
  try {
    return await submissionGate.run(form,{
      requestId,
      save:async()=>{
        if(!isEdit){
          if(!draft?.ensureRequestDurable)throw new Error('작성 중인 제안의 저장 상태를 확인하지 못했습니다. 작성 화면을 다시 열어 주세요.');
          await draft.ensureRequestDurable();
          if(draft.getRequestId()!==requestId)throw new Error('작성 중인 제안이 변경되었습니다. 현재 내용을 확인한 뒤 다시 제출하세요.');
        }
        const data=new FormData(form);if(data.get('website'))throw new Error('입력 내용을 확인하세요.');
        const payload=buildProposalPayload(form);validateFirstSelfEvaluationValues(payload.first_evaluation);
        if(!/^\d{4}$/.test(payload.edit_pin))throw new Error('수정번호는 숫자 4자리로 입력하세요.');
        if(totalSelectedImages(before)>MAX_IMAGES_PER_SECTION||totalSelectedImages(after)>MAX_IMAGES_PER_SECTION)throw new Error(`사진은 개선 전·후 각각 최대 ${MAX_IMAGES_PER_SECTION}장까지 등록할 수 있습니다.`);
        if(isEdit){
          const current=state.proposals.find(p=>p.proposal_no===form.dataset.no);
          const patch={...payload,before_images:getRetainedImages(before),after_images:getRetainedImages(after)};delete patch.edit_pin;
          return store.updateProposalWithPin(form.dataset.no,payload.edit_pin,patch,getNewFiles(before),getNewFiles(after),{expectedUpdatedAt:draft?.getSourceUpdatedAt()||current?.updated_at});
        }
        if(!operationsUI.canStartNew()&&!draft.canRetrySubmission())throw new Error('신규 접수가 열려 있지 않습니다. 이미 제출한 제안의 결과 확인만 가능합니다.');
        const beforeFiles=getNewFiles(before),afterFiles=getNewFiles(after);
        await draft.prepareSubmission(payload,beforeFiles,afterFiles);
        return store.createProposal(payload,beforeFiles,afterFiles,{requestId});
      },
      onAccepted:async receipt=>{
        submissionReceipts.set(receipt.proposal_no,{...receipt,isEdit});
        await draft?.markSubmitted(receipt);
        showToast(`${receipt.proposal_no} · ${isEdit?'수정 저장':'접수'} 완료`);
      },
      refresh:async()=>{await refreshData();refreshed=true;},
      onRefreshError:error=>{
        const saved=submissionGate.state(form).receipt;
        if(saved)submissionReceipts.set(saved.proposal_no,{...saved,isEdit,refreshError:error.message||String(error)});
      },
      navigate:receipt=>{
        if(!form.isConnected)return;
        const path=refreshed&&state.proposals.some(p=>p.proposal_no===receipt.proposal_no)?'detail':'receipt';
        go(`${path}/${encodeURIComponent(receipt.proposal_no)}`);
      },
    });
  } finally {
    if(form.isConnected){
      const accepted=Boolean(submissionGate.state(form).receipt);
      delete button.dataset.submitting;button.disabled=accepted;
      button.textContent=accepted?(isEdit?'수정 완료':'접수 완료'):(isEdit?'수정 저장':'제안 제출');
    }
    if(!isEdit)try{await operationsUI.refresh();}catch(_){/* The saved receipt and current input remain authoritative. */}
  }
}

function renderSubmissionReceipt(proposalNo) {
  const receipt=submissionReceipts.get(proposalNo),known=receipt||state.proposals.find(p=>p.proposal_no===proposalNo);
  main.innerHTML=`<section class="empty-state submission-receipt" data-receipt-no="${escapeHtml(proposalNo)}"><span class="eyebrow">${known?'저장 완료':'접수번호 확인'}</span><h1>${escapeHtml(proposalNo)}</h1><h2>${known?(receipt?.isEdit?'수정 저장이 완료되었습니다.':'제안이 접수되었습니다.'):'접수번호로 저장 결과를 확인합니다.'}</h2><p>${known?'이 접수번호로 처리됐습니다. 새로 제출하지 않아도 됩니다.':'아래 버튼으로 접수내역을 조회하세요.'}</p>${receipt?.refreshError?'<p class="workflow-error">화면 조회를 완료하지 못했습니다. 접수는 완료되었으며 다시 조회할 수 있습니다.</p>':''}<div class="header-buttons"><button class="button button-primary" data-action="refresh-submitted-proposal" data-no="${escapeHtml(proposalNo)}">접수내역 확인</button><button class="button button-secondary" data-route="list">접수현황</button><button class="button button-ghost" data-route="new">새 제안 작성</button></div></section>`;
}

async function parseEmployeeFile(file) {
  if (!file) throw new Error("직원명단 파일을 선택하세요.");
  if (!window.XLSX) throw new Error("엑셀 읽기 라이브러리를 불러오지 못했습니다.");

  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  if (!rows.length) throw new Error("직원명단에서 데이터를 찾지 못했습니다.");

  const headers = Object.keys(rows[0]);
  const findHeader = (candidates) => headers.find((header) =>
    candidates.some((candidate) => String(header).replace(/\s/g, "").includes(candidate))
  );
  const nameHeader = findHeader(["성명", "이름", "직원명"]);
  const departmentHeader = findHeader(["부서", "소속", "소속부서", "팀"]);
  const noHeader = findHeader(["사번", "직번", "직원번호"]);

  if (!nameHeader || !departmentHeader) {
    throw new Error("‘성명/이름’ 열과 ‘부서/소속’ 열을 찾지 못했습니다.");
  }

  const employees = rows
    .map((row) => ({
      name: String(row[nameHeader]).trim(),
      department: String(row[departmentHeader]).trim(),
      employee_no: noHeader ? String(row[noHeader]).trim() : "",
      active: true,
    }))
    .filter((row) => row.name && row.department);

  if (!employees.length) throw new Error("등록 가능한 직원 행이 없습니다.");
  return employees;
}

function downloadCsv(year = "all", month = "") {
  const scoped = filterProposals(state.proposals, { year, month });
  const csv = toProposalCsv(scoped);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `제안접수현황_${year === "all" ? "전체" : year}${month ? `_${month}월` : ""}_${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

document.addEventListener("click", async (event) => {
  if (handleRichClick(event)) return;
  const richTableTool = event.target.closest?.("[data-rich-table-action]");
  if (richTableTool) {
    event.preventDefault();
    const editor = document.getElementById(richTableTool.dataset.richTarget); if (!editor) return;
    try { applyRichTableAction(editor, richTableTool.dataset.richTableAction); } catch (error) { showToast(error.message || "표 편집 중 오류가 발생했습니다.", true); }
    return;
  }
  const richTool = event.target.closest?.("[data-rich-command]");
  if (richTool) {
    event.preventDefault();
    const editor = document.getElementById(richTool.dataset.richTarget);
    if (!editor) return;
    const command = richTool.dataset.richCommand;
    const alignment = { justifyLeft:"left", justifyCenter:"center", justifyRight:"right" }[command];
    if (alignment) applyStyleToSelection(editor, "textAlign", alignment);
    else {
      restoreRichSelection(editor);
      document.execCommand("styleWithCSS", false, false);
      document.execCommand(command, false, null);
      rememberRichSelection(editor); syncRichEditor(editor); updateRichContext(editor);
    }
    return;
  }
  const routeButton = event.target.closest("[data-route]");
  if (routeButton) {
    go(routeButton.dataset.route);
    return;
  }

  const searchButton = event.target.closest("[data-search]");
  if (searchButton) {
    go(`list?q=${encodeURIComponent(searchButton.dataset.search)}`);
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;

  const { action } = actionButton.dataset;
  try {
    if (action === "retry-approval-steps") {
      const requestedRoute=location.hash;actionButton.disabled=true;
      try{await refreshData();if(location.hash===requestedRoute&&actionButton.isConnected)render();}
      finally{if(actionButton.isConnected)actionButton.disabled=false;}
    } else if (action === "retry-approver-review") {
      await renderApproverReview(actionButton.dataset.id);
    } else if (action === "retry-detail") {
      const proposal=state.proposals.find(p=>p.proposal_no===actionButton.dataset.no);
      if(proposal&&isCurrentDetail(proposal.proposal_no,main))await hydrateDetailOperations(proposal);
    } else if (action === "refresh-person") {
      personSourcePromise=null;personSourceData=null;
      await renderProposerProfile(decodeURIComponent(routeParts()[1]||''));
    } else if (action === "refresh-history") {
      const requestedRoute=location.hash;await refreshData();
      if(location.hash===requestedRoute&&actionButton.isConnected)renderAdmin('history',actionButton.dataset.id);
    } else if (action === "refresh-submitted-proposal") {
      const requestedRoute=location.hash;
      actionButton.disabled=true;
      try {
        await refreshData();
        if(location.hash!==requestedRoute||!actionButton.isConnected)return;
        if(!state.proposals.some(p=>p.proposal_no===actionButton.dataset.no))throw new Error('접수내역을 아직 확인하지 못했습니다. 잠시 후 같은 접수번호로 다시 조회하세요.');
        go(`detail/${encodeURIComponent(actionButton.dataset.no)}`);
      } finally {if(actionButton.isConnected)actionButton.disabled=false;}
    } else if (action === "focus-unified-search") {
      $("#questionSearch")?.scrollIntoView({block:"start", behavior:"smooth"});
      $("#questionSearchInput")?.focus({preventScroll:true});
    } else if (action === "remove-form-image") {
      const section = actionButton.dataset.section;
      const kind = actionButton.dataset.kind;
      const index = Number(actionButton.dataset.index);
      if (!formImageSelections?.[section]) return;
      formImageSelections[section] = removeSelectedImage(formImageSelections[section], kind, index);
      renderFormImagePreview(section);
      void proposalDraft?.flush();
    } else if (action === "detail") {
      go(`detail/${actionButton.dataset.no}`);
    } else if (action === "print-proposal") {
      const printUrl = `${location.href.split("#")[0]}#print/${encodeURIComponent(actionButton.dataset.no)}`;
      window.open(printUrl, "_blank", "noopener");
    } else if (action === "trigger-print") {
      window.print();
    } else if (action === "clear-filter") {
      go("list");
    } else if (action === "retry-third-review") {
      if (getFiltersFromUrl().workflow === "third-review") renderList();
    } else if (action === "open-image") {
      $("#lightboxImage").src = actionButton.dataset.url;
      $("#lightbox").showModal();
    } else if (action === "close-lightbox") {
      $("#lightbox").close();
    } else if (action === "logout-admin") {
      await store.logoutAdmin();
      adminWorkspace.resetSession();
      await refreshData();
      render();
      showToast("로그아웃되었습니다.");
    } else if (action === "refresh-ceo-inbox") {
      await renderApproverInbox();
    } else if (action === "export-csv") {
      downloadCsv();
    } else if (action === "export-report-csv") {
      downloadCsv(actionButton.dataset.year || "all", actionButton.dataset.month || "");
    } else if (action === "edit-goal") {
      const form = $("#departmentGoalForm");
      if (form) {
        form.elements.year.value = actionButton.dataset.year || "";
        form.elements.department.value = actionButton.dataset.department || "";
        form.elements.annual_goal.value = actionButton.dataset.goal || "0";
        form.elements.note.value = actionButton.dataset.note || "";
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else if (action === "edit-approval-step") {
      const form = $("#approvalStepForm");
      if (form) {
        form.elements.id.value = actionButton.dataset.id || "";
        form.elements.step_order.value = actionButton.dataset.order || "";
        form.elements.role_name.value = actionButton.dataset.role || "";
        form.elements.description.value = actionButton.dataset.description || "";
        form.elements.active.checked = actionButton.dataset.active !== "false";
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else if (action === "remove-approver-assignment") {
      if (!confirm("이 결재자 배정을 해제하시겠습니까?")) return;
      await store.deleteApproverAssignment(actionButton.dataset.id);
      await refreshData();
      renderAdmin("approvals");
      showToast("결재자 배정을 해제했습니다.");
    } else if (action === "close-approval-notice") {
      $("#approvalNoticeDialog")?.close();
    } else if (action === "open-approval-inbox") {
      $("#approvalNoticeDialog")?.close();
      go("admin/inbox");
    } else if (action === "retry-notification") {
      await store.retryNotification(actionButton.dataset.id);
      renderAdminNotifications();
      showToast("메일 재전송 대기열에 넣었습니다.");
    } else if (action === "run-ai-effect-analysis") {
      const proposal = state.proposals.find((row) => row.id === actionButton.dataset.id);
      if (!proposal) throw new Error("제안을 찾지 못했습니다.");
      const originalLabel = actionButton.textContent;
      actionButton.disabled = true;
      actionButton.textContent = "AI 분석 중...";
      const card = document.getElementById("aiEffectAnalysisCard");
      if (card) card.insertAdjacentHTML("beforeend", `<div class="ai-effect-loading"><div class="spinner"></div><span>제안 내용과 개선 전/후 사진을 분석 중입니다. 잠시 기다려 주세요.</span></div>`);
      try {
        await store.runAiEffectAnalysis(proposal.id);
        await hydrateAiEffectAnalysis(proposal, true);
        showToast("AI 효과분석을 완료했습니다. 심사 참고용으로 확인하세요.");
      } finally {
        if (actionButton.isConnected) {
          actionButton.disabled = false;
          actionButton.textContent = originalLabel;
          card?.querySelector(".ai-effect-loading")?.remove();
        }
      }
    } else if (action === "save-first-evaluation") {
      if (!state.admin?.isSystemAdmin) throw new Error("시스템 관리자만 1차 평가를 수정할 수 있습니다.");
      const form = $("#adminReviewForm");
      const fieldset = $("#firstEvaluationFieldset");
      if (!form || !fieldset || fieldset.disabled) throw new Error("현재 상태에서는 1차 평가를 수정할 수 없습니다.");
      const proposalId = actionButton.dataset.id || form.dataset.id;
      const firstEvaluation = collectEvaluationFromForm(form, "admin-first");
      actionButton.disabled = true;
      const originalLabel = actionButton.textContent;
      actionButton.textContent = "저장 중...";
      try {
        const firstTotal = calculateEvaluationTotal(firstEvaluation);
        if (firstTotal < FIRST_EVALUATION_MIN_PASS) {
          throw new Error(`1차 평가 총점이 ${firstTotal}점입니다. 1차 평가는 50점 이상만 저장할 수 있습니다.`);
        }
        await store.saveFirstEvaluation(proposalId, firstEvaluation);
        await refreshData();
        renderAdmin("edit", proposalId);
        showToast(`1차 평가 저장 완료 · ${firstTotal}점`);
      } finally {
        if (actionButton.isConnected) { actionButton.disabled = false; actionButton.textContent = originalLabel; }
      }
    } else if (action === "save-approval-action") {
      const box=$('#approvalActionForm');if(!box||actionButton.disabled)return;
      const stepId=box.dataset.stepId,approvalStatus=box.querySelector('[name="approval_status"]')?.value;
      const comment=box.querySelector('[name="comment"]')?.value?.trim()||'',roleName=box.dataset.roleName||'';
      actionButton.disabled=true;let accepted=false;
      try {
        if(roleName==='부서장'&&approvalStatus==='승인') {
          updateEvaluationTotalFromForm(box,'team');
          const evaluation=collectEvaluationFromForm(box,'team'),total=calculateEvaluationTotal(evaluation);
          const note=total<50?'기준미달':total<65?'건수처리 후보 · 3차 심사 필요':'3차 심사대상';
          await store.approveTeamEvaluation(box.dataset.proposalId,stepId,evaluation,`${comment}${comment?' · ':''}2차 팀장평가 ${total}점 ${note}`,box.dataset.updatedAt);
        } else await store.actApproval(box.dataset.proposalId,stepId,approvalStatus,comment);
        accepted=true;actionButton.textContent='저장 완료';showToast('평가·전자서명을 저장했습니다.');
        try {
          await refreshData();
          if(!box.isConnected)return;
          const proposal=state.proposals.find(p=>p.id===box.dataset.proposalId);
          if(routeParts()[1]==='review')await renderApproverReview(box.dataset.proposalId);
          else if(proposal)await hydrateAdminApproval(proposal);
        } catch(error) {
          if(box.isConnected)box.insertAdjacentHTML('beforeend','<p class="workflow-error" role="alert">저장은 완료됐습니다. 최신 화면 조회를 완료하지 못했으므로 내 결재함에서 다시 확인하세요. <button class="button button-small" data-route="admin/inbox">내 결재함</button></p>');
        }
      } finally {if(actionButton.isConnected&&!accepted)actionButton.disabled=false;}
    } else if (action === "import-employees") {
      const rows = await parseEmployeeFile($("#employeeFile").files[0]);
      const result = await store.importEmployees(rows);
      await refreshData();
      render();
      const activeCount = Number(result?.active_count ?? state.employees.length);
      const deactivatedCount = Number(result?.deactivated_count ?? 0);
      showToast(`직원명단 최신화 완료 · 활성 ${activeCount}명${deactivatedCount ? ` · 비활성 ${deactivatedCount}명` : ""}`);
    } else if (action === "v272-save-prior-evaluation") {
      const panel = $("#v272PriorEvaluation");
      if (!panel) throw new Error("평가 입력 영역을 찾지 못했습니다.");
      if (actionButton.disabled) return;
      updateEvaluationTotalFromForm(panel, "team");
      const evaluation = collectEvaluationFromForm(panel,"team");
      const total = calculateEvaluationTotal(evaluation);
      if (!confirm(`2차 평가 ${total}점을 저장하시겠습니까? 기존 승인 기록은 유지됩니다.`)) return;
      actionButton.disabled = true;
      const proposalId = actionButton.dataset.id;
      try {
        const savedTotal = await store.saveV272ApprovedEvaluation(proposalId, evaluation);
        if (savedTotal == null || Number(savedTotal) !== total) {
          throw new Error("서버 저장 결과의 합계를 확인하지 못했습니다. 성공 처리하지 않았으니 제안을 다시 조회해 주세요.");
        }
        await refreshData();
        const saved = state.proposals.find(item => item.id === proposalId);
        if (!saved || Number(saved.team_leader_evaluation_total) !== total ||
            EVALUATION_CRITERIA.some(item => Number(saved.team_leader_evaluation?.[item.key]) !== evaluation[item.key])) {
          throw new Error("저장 요청은 처리됐으나 재조회한 점수가 입력값과 다릅니다. 성공 처리하지 않았으니 관리자에게 확인해 주세요.");
        }
        await renderApproverReview(proposalId);
        showToast(`2차 평가 ${total}점 저장 완료`);
      } finally {
        actionButton.disabled = false;
      }
    } else if (action === "v272-reset-pin") {
      if (!state.admin?.isSystemAdmin) throw new Error("시스템 관리자만 수정번호를 재설정할 수 있습니다.");
      const pin = prompt("새로운 수정번호 숫자 4자리를 입력하세요. 기존 번호는 무효화됩니다.");
      if (pin == null) return;
      if (!/^\d{4}$/.test(pin)) throw new Error("숫자 4자리를 입력하세요.");
      if (!confirm("수정번호를 재설정하시겠습니까? 변경 이력이 남습니다.")) return;
      await store.resetV272Pin(actionButton.dataset.id,pin);
      showToast("수정번호를 재설정했습니다.");
    } else if (action === "delete-own-proposal") {
      const proposalNo = actionButton.dataset.no;
      const proposal = state.proposals.find((row) => row.proposal_no === proposalNo);
      if (!proposal) throw new Error("제안을 찾지 못했습니다.");
      const approvals = await store.getApprovalRecords(proposal.id).catch(() => []);
      if (!canProposerDeleteProposal(proposal, approvals)) throw new Error("실제 결재가 시작된 제안은 제안자가 삭제할 수 없습니다.");
      const pin = prompt("제안 삭제를 위해 4자리 수정번호를 입력하세요.");
      if (pin == null) return;
      if (!/^\d{4}$/.test(pin)) throw new Error("수정번호는 숫자 4자리로 입력하세요.");
      if (!confirm(`${proposalNo} 제안을 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.`)) return;
      await store.deleteProposalWithPin(proposalNo, pin);
      await refreshData();
      go("list");
      showToast("제안이 삭제되었습니다.");
    } else if (action === "delete-proposal") {
      if (!confirm("이 제안을 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.")) return;
      await store.deleteProposal(actionButton.dataset.id);
      await refreshData();
      go("admin");
      showToast("제안과 첨부 사진을 삭제했습니다.");
    } else if (action === "submit-selected-to-ceo") {
      const ids = selectedCheckboxIds(".ceo-submit-checkbox");
      if (!ids.length) throw new Error("대표이사에게 상신할 제안을 선택하세요.");
      if (!confirm(`${ceoSelectedSummary()}\n선택한 ${ids.length}건을 대표이사에게 일괄상신하시겠습니까?\n상신은 지급완료 처리가 아닙니다.`)) return;
      const expected=Object.fromEntries($$(".ceo-submit-checkbox").filter(b=>b.checked).map(b=>[b.value,b.dataset.updatedAt]));
      const result = await store.submitProposalsToCeo(ids,expected);
      await refreshData();
      await renderCeoSubmissionQueue();
      const count = Number(result?.submitted_count ?? result?.[0]?.submitted_count ?? ids.length);
      showToast(`대표이사 일괄상신 완료 · ${count}건`);
    } else if (action === "batch-approve-ceo") {
      const ids = selectedCheckboxIds(".ceo-approve-checkbox");
      if (!ids.length) throw new Error("승인할 제안을 선택하세요.");
      if(actionButton.dataset.busy==="true")return;
      actionButton.dataset.busy="true";actionButton.disabled=true;
      try {
        const [freshInbox,freshProposals]=await Promise.all([store.getMyApprovalInbox(),readCeoSnapshot()]);
        const checked=assertCeoUnchanged(ceoReviewRows,buildCeoRows(freshInbox,freshProposals),ids);
        if(!confirm(ceoConfirmation(checked)))return;
        const result = await store.batchApproveCeo(ids);
        const returned=result?.approved_count ?? result?.[0]?.approved_count;
        if(returned===undefined||Number(returned)!==ids.length)throw new Error("승인 응답 건수가 선택한 건수와 다릅니다. 결재함을 새로 조회해 확인하세요.");
        await refreshData();await renderApproverInbox();
        showToast(`대표이사 승인 완료 · ${Number(returned)}건 · 실제 지급은 별도 처리`);
      } catch(error) {await renderApproverInbox();throw error;}
      finally {if(actionButton.isConnected){delete actionButton.dataset.busy;updateCeoBatchButton("approve");}}
    } else if (action === "reset-demo") {
      if (!confirm("데모 데이터를 최초 상태로 되돌리시겠습니까?")) return;
      await store.resetDemo();
      await refreshData();
      render();
      showToast("데모 데이터를 초기화했습니다.");
    }
  } catch (error) {
    showError(error);
  }
});

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    if (event.target.id === "ceoInboxFilters") {
      const data=new FormData(event.target);const q=new URLSearchParams();
      for(const key of ["view","year","department","result","q"]){if(data.get(key))q.set(key,String(data.get(key)));}
      location.hash=`#admin/inbox?${q}`;
    } else if (event.target.id === "filterForm") {
      const data = new FormData(event.target);
      const params = new URLSearchParams();
      if (data.get("query")) params.set("q", data.get("query"));
      if (data.get("year")) params.set("year", data.get("year"));
      if (data.get("workflow")) params.set("workflow", data.get("workflow"));
      if (data.get("category")) params.set("category", data.get("category"));
      if (data.get("department")) params.set("department", data.get("department"));
      if (data.get("reviewResult")) params.set("review", data.get("reviewResult"));
      if (data.get("implementationStatus")) params.set("implementation", data.get("implementationStatus"));
      location.hash = `#list${params.toString() ? `?${params}` : ""}`;
      render();
    } else if (event.target.id === "v281ScoreForm") {
      await submitAdminScoreCorrection(event.target);
    } else if (event.target.id === "v280Form") {
      await submitQ26043Exception(event.target);
    } else if (event.target.id === "adminContentForm") {
      await handleAdminContentSubmit(event.target);
    } else if (event.target.id === "proposalForm") {
      await handleProposalSubmit(event.target);
    } else if (event.target.id === "adminLoginForm") {
      const data = new FormData(event.target);
      const loginRoute = routeParts();
      const account = await store.loginAdmin(data.get("email"), data.get("password"));
      await refreshData();
      const hasDirectReview = loginRoute[0] === "admin" && loginRoute[1] === "review" && loginRoute[2];
      if (!account?.isSystemAdmin && !hasDirectReview) location.hash = "#admin/inbox";
      render();
      showToast(account?.isSystemAdmin ? "시스템 관리자 로그인되었습니다." : "결재자 로그인되었습니다.");
      setTimeout(showApprovalLoginNotice, 120);
    } else if (event.target.id === "passwordChangeForm") {
      const data = new FormData(event.target);
      const currentPassword = String(data.get("current_password") || "");
      const newPassword = String(data.get("new_password") || "");
      const confirmPassword = String(data.get("new_password_confirm") || "");
      if (newPassword.length < 4) throw new Error("새 비밀번호는 4자 이상 입력하세요.");
      if (newPassword !== confirmPassword) throw new Error("새 비밀번호 확인이 일치하지 않습니다.");
      if (currentPassword === newPassword) throw new Error("현재 비밀번호와 다른 새 비밀번호를 입력하세요.");
      await store.changeOwnPassword(currentPassword, newPassword);
      event.target.reset();
      showToast("비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 사용하세요.");
    } else if (event.target.id === "departmentGoalForm") {
      const data = new FormData(event.target);
      await store.saveDepartmentGoal({ year: Number(data.get("year")), department: data.get("department"), annual_goal: Number(data.get("annual_goal") || 0), note: data.get("note")?.trim() });
      await refreshData();
      location.hash = `#admin/goals?year=${encodeURIComponent(String(data.get("year")))}`;
      render();
      showToast("부서 목표를 저장했습니다.");
    } else if (event.target.id === "approvalStepForm") {
      const data = new FormData(event.target);
      await store.saveApprovalStep({ id: data.get("id") || undefined, step_order: Number(data.get("step_order")), role_name: data.get("role_name")?.trim(), description: data.get("description")?.trim(), active: data.get("active") === "on" });
      await refreshData();
      renderAdmin("approvals");
      showToast("전자결재 단계를 저장했습니다.");
    } else if (event.target.id === "approverAssignmentForm") {
      const data = new FormData(event.target);
      const savedAssignment = await store.linkApproverAccount({
        email: data.get("approver_email"), display_name: data.get("display_name"),
        step_id: data.get("step_id"), department: data.get("department"),
      });
      const savedRow = Array.isArray(savedAssignment) ? savedAssignment[0] : savedAssignment;
      state.lastSavedAssignmentId = savedRow?.id || null;
      await refreshData();
      renderAdmin("approvals");
      showToast(`결재자 저장 완료: ${data.get("display_name")} · ${data.get("department") || "전체 부서"}`);
    } else if (event.target.id === "adminReviewForm") {
      const form=event.target;
      const editor = form.closest('[data-evaluation-editor]');
      if(form.dataset.submitting==="true" || form.dataset.checking==="true" || editor?.dataset.saving)return;
      form.dataset.checking="true";
      if(editor)editor.dataset.saving="third";
      try {
      const data=new FormData(form);
      const proposal=state.proposals.find(p=>p.id===form.dataset.id);
      if(!proposal)throw new Error("제안을 찾지 못했습니다.");
      const context=await store.getReviewApprovalContext(proposal.id);
      const records=context.records;
      const mode=data.get("review_mode")||"score";
      if(mode==="outcome" && proposal.approval_required===false && data.get("review_result")==="채택") {
        throw new Error("기존 과거 제안의 채택은 위 ‘기존 심사 채택 변경하기’에서 실제 확정 총점과 근거로 저장하세요. 3차 결과심사는 채택 저장용이 아닙니다.");
      }
      const decision=thirdReviewDecision(proposal,state.approvalSteps,records,state.admin?.isSystemAdmin===true,mode,context);
      if(!decision.allowed)throw new Error(decision.reason);
      const evaluation=mode==="outcome"?null:collectEvaluationFromForm(form,"second");
      const patch={review_result:data.get("review_result"),implementing_department:data.get("implementing_department")?.trim(),
        implementation_status:data.get("implementation_status"),implemented_date:data.get("implemented_date")||null,
        payment_status:data.get("payment_status"),effect_amount:Number(data.get("effect_amount")||0),review_comment:data.get("review_comment")?.trim()};
      const options={mode,proposal,expectedUpdatedAt:form.dataset.expectedAt,reason:String(data.get("review_reason")||"").trim()};
      const checked=validateThirdReview(evaluation,patch,options);
      const committee=getScoreCommittee(form);
      if(!confirm(`3차 ${mode==="outcome"?"결과심사":`${checked.total}점`} · ${patch.review_result} · 지급 예정액 ${formatCurrency(checked.award.amount)} (${checked.awardBasis}${checked.awardBasisScore==null?"":` ${checked.awardBasisScore}점`})으로 ${decision.editing?"수정":"저장"}하시겠습니까?\n1·2차 점수와 전자결재 기록은 유지됩니다.${committeeConfirmation(committee)}`))return;
      const button=form.querySelector("[data-review-save]");let saved=false;
      form.dataset.submitting="true";if(button)button.disabled=true;
      try {
        const row=await store.saveSecondEvaluation(proposal.id,evaluation,patch,{...options,committee});saved=true;
        if((mode==="score"&&Number(row.second_evaluation_total)!==checked.total)||row.third_review_mode!==mode||row.review_result!==patch.review_result||Number(row.award_amount)!==checked.award.amount)throw new Error("저장 응답이 입력한 결과와 다릅니다.");
        await refreshData();
        const confirmed=state.proposals.find(p=>p.id===proposal.id);
        if(!confirmed||(mode==="score"&&Number(confirmed.second_evaluation_total)!==checked.total)||confirmed.third_review_mode!==mode||!confirmed.second_evaluation_completed_at||confirmed.review_result!==patch.review_result||Number(confirmed.award_amount)!==checked.award.amount||(mode==="score"&&EVALUATION_CRITERIA.some(c=>Number(confirmed.second_evaluation?.[c.key])!==Number(evaluation[c.key]))))throw new Error("재조회 결과를 확인하지 못했습니다.");
        if (editor && form.isConnected) {
          await renderAdminScoreCorrection(proposal.id, { firstDraft: captureCorrectionDraft($("#v281ScoreForm")), focus: "thirdCorrectionStage" });
        } else if (!editor) go("admin");
        showToast(`3차 심사 ${decision.editing?"수정":"저장"} 완료 · ${mode==="outcome"?"결과심사":`${checked.total}점`} · ${patch.review_result}${committee?" · 심사위원 저장 완료":""}`);
      } catch(error) {if(saved)throw new Error(`저장 요청 후 확인하지 못했습니다. 다시 저장하지 말고 재조회하세요. ${error.message}`);throw error;}
      finally{delete form.dataset.submitting;if(button?.isConnected)button.disabled=false;}

      } finally { delete form.dataset.checking; if(editor)delete editor.dataset.saving; }
    }
  } catch (error) {
    showError(error);
  }
});

document.addEventListener("change", (event) => {
  if(event.target.name==="review_result") {
    const f=$("#adminReviewForm");const p=state.proposals.find(x=>x.id===f?.dataset.id);
    refreshReviewAwardPreview(f,p);
  }
  if(event.target.id === "ceoQueueYear") { go(`admin/ceo-submit?year=${encodeURIComponent(event.target.value)}`); return; }

  if(event.target.name==="review_mode" || (event.target.name==="review_result" && $("#adminReviewForm")?.elements?.review_mode?.value==="outcome")){
    const form=$("#adminReviewForm");const p=state.proposals.find(x=>x.id===form?.dataset.id);applyReviewMode(form,p);return;
  }

  if (event.target.matches?.("[data-ceo-filter]")) {event.target.closest("form").requestSubmit();return;}
  if (event.target.id === "ceoSubmitAll") {
    $$(".ceo-submit-checkbox").forEach((box) => { box.checked = event.target.checked; });
    updateCeoBatchButton("submit");
    return;
  }
  if (event.target.matches?.(".ceo-submit-checkbox")) {
    const boxes = $$(".ceo-submit-checkbox");
    const all = $("#ceoSubmitAll");
    if (all) all.checked = boxes.length > 0 && boxes.every((box) => box.checked);
    updateCeoBatchButton("submit");
    return;
  }
  if (event.target.id === "ceoApproveAll") {
    $$(".ceo-approve-checkbox").forEach((box) => { box.checked = event.target.checked; });
    updateCeoBatchButton("approve");
    return;
  }
  if (event.target.matches?.(".ceo-approve-checkbox")) {
    const boxes = $$(".ceo-approve-checkbox");
    const all = $("#ceoApproveAll");
    if (all) {all.checked = boxes.length > 0 && boxes.every((box) => box.checked);all.indeterminate=boxes.some(b=>b.checked)&&!all.checked;}
    updateCeoBatchButton("approve");
    return;
  }
  if (event.target.id === "dashboardYearFilter") {
    const year = event.target.value || "all";
    const ranking = getRankingMetricFromUrl();
    location.hash = `#dashboard?year=${encodeURIComponent(year)}&ranking=${encodeURIComponent(ranking)}`;
    render();
    return;
  }
  if (event.target.id === "top10MetricFilter") {
    const year = getDashboardYearFromUrl() || "all";
    location.hash = `#dashboard?year=${encodeURIComponent(year)}&ranking=${encodeURIComponent(event.target.value || "score")}`;
    render();
    return;
  }
  if (event.target.id === "reportYearFilter") {
    const year = event.target.value || "all";
    location.hash = `#report?year=${encodeURIComponent(year)}`;
    render();
    return;
  }
  if (event.target.id === "reportMonthFilter") {
    const year = getDashboardYearFromUrl() || "all";
    const month = event.target.value || "";
    location.hash = `#report?year=${encodeURIComponent(year)}${month ? `&month=${encodeURIComponent(month)}` : ""}`;
    render();
    return;
  }
  if (event.target.id === "adminGoalYearFilter") {
    location.hash = `#admin/goals?year=${encodeURIComponent(event.target.value)}`;
    render();
    return;
  }
  if (event.target.id === "personYearFilter") {
    const name = event.target.dataset.person || "";
    const params=new URLSearchParams(location.hash.split('?')[1]||'');
    params.set('year',event.target.value||'all');
    if(event.target.dataset.identity){params.set('identity',event.target.dataset.identity);params.delete('proposal');}
    location.hash = `#person/${encodeURIComponent(name)}?${params}`;
    render();
    return;
  }
  if (event.target.id === "employeeSelect") {
    const option = event.target.selectedOptions[0];
    $("#departmentInput").value = option?.dataset.department || "";
  }
  if (event.target.id === "implementationStatus") {
    syncImplementationDateField();
  }
  if (event.target.id === "beforeImages") {
    appendFormImages("before", event.target.files);
    event.target.value = "";
  }
  if (event.target.id === "afterImages") {
    appendFormImages("after", event.target.files);
    event.target.value = "";
  }
});


document.addEventListener("pointerdown", (event) => {
  const trigger = event.target.closest?.("[data-rich-menu-toggle],[data-rich-expand]");
  if (trigger) rememberRichSelection(document.getElementById(trigger.dataset.richTarget || trigger.dataset.richExpand));
  if (activeRichPopover && !activeRichPopover.panel.contains(event.target) && !activeRichPopover.trigger.contains(event.target)) closeRichPopover();
});

document.addEventListener("mousedown", event => {
  // Editing actions retain the caret; form inputs and menu triggers stay keyboard-focusable.
  if (event.target.closest?.("[data-rich-command],[data-rich-table-action]")) event.preventDefault();
});

document.addEventListener("selectionchange", () => {
  let node = window.getSelection()?.anchorNode;
  if (node?.nodeType === Node.TEXT_NODE) node = node.parentElement;
  const editor = node?.closest?.(".rich-text-editor");
  if (editor) { rememberRichSelection(editor); updateRichContext(editor); }
});

document.addEventListener("pointerover", event => {
  const cell = event.target.closest?.("[data-rich-table-cell]");
  if (!cell || !activeRichPopover) return;
  const panel = activeRichPopover.panel;
  panel.querySelector('[data-rich-table-size="rows"]').value = cell.dataset.row;
  panel.querySelector('[data-rich-table-size="cols"]').value = cell.dataset.col;
  validateTablePicker(panel);
});

document.addEventListener("input", event => {
  if (event.target.matches?.("[data-rich-table-size]") && activeRichPopover) validateTablePicker(activeRichPopover.panel);
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    if (activeRichPopover) { event.preventDefault(); event.stopPropagation(); closeRichPopover(true); return; }
    if (expandedRichEditor) { event.preventDefault(); closeRichExpanded(); return; }
  }
  const toggle = event.target.closest?.("[data-rich-menu-toggle]");
  if (toggle && event.key === "ArrowDown") { event.preventDefault(); openRichPopover(toggle); return; }
  const cell = event.target.closest?.("[data-rich-table-cell]");
  if (cell && activeRichPopover && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) {
    event.preventDefault();
    const row = Math.max(1, Math.min(8, Number(cell.dataset.row) + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0)));
    const col = Math.max(1, Math.min(10, Number(cell.dataset.col) + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0)));
    const panel = activeRichPopover.panel;
    panel.querySelectorAll("[data-rich-table-cell]").forEach(c => { c.tabIndex = -1; });
    const next = panel.querySelector(`[data-row="${row}"][data-col="${col}"]`); next.tabIndex = 0; focusRichControl(next);
    panel.querySelector('[data-rich-table-size="rows"]').value = row;
    panel.querySelector('[data-rich-table-size="cols"]').value = col; validateTablePicker(panel); return;
  }
  if (event.key === "Enter" && event.target.matches?.("[data-rich-table-size]")) {
    event.preventDefault(); const size = activeRichPopover && validateTablePicker(activeRichPopover.panel);
    if (size) insertChosenTable(activeRichPopover.editor, size.rows, size.cols);
    return;
  }
  if (event.key === "Tab") {
    const scope = activeRichPopover?.panel || expandedRichEditor?.shell;
    if (scope) {
      const focusable = [...scope.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[contenteditable="true"]')].filter(el => el.getClientRects().length && el.tabIndex !== -1);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
    }
  }
});
window.addEventListener("resize", positionRichPopover);
document.addEventListener("scroll", positionRichPopover, true);
window.addEventListener("hashchange", () => { closeRichPopover(); closeRichExpanded(); });

document.addEventListener("change", (event) => {
  const format = event.target.closest?.("[data-rich-format]");
  if (format) {
    const editor = document.getElementById(format.dataset.richTarget); if (!editor || !format.value) return;
    if (format.dataset.richFormat === "font-size") applyStyleToSelection(editor, "fontSize", `${format.value}px`);
    if (format.dataset.richFormat === "line-height") applyStyleToSelection(editor, "lineHeight", format.value);
    return;
  }
  const tableFormat = event.target.closest?.("[data-rich-table-format]");
  if (tableFormat) {
    const editor = document.getElementById(tableFormat.dataset.richTarget); if (!editor || !tableFormat.value) return;
    try { applyRichTableFormat(editor, tableFormat.dataset.richTableFormat, tableFormat.value); } catch (error) { showToast(error.message || "표 편집 중 오류가 발생했습니다.", true); }
  }
});

document.addEventListener("paste", (event) => {
  const editor = event.target.closest?.(".rich-text-editor");
  if (!editor) return;
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const html = clipboard.getData("text/html");
  const text = clipboard.getData("text/plain");
  const hasTable = /<table[\s>]/i.test(html);
  const tsvTable = !hasTable ? tsvToTableHtml(text) : "";
  if (!hasTable && !tsvTable) return;
  event.preventDefault();
  editor.focus();
  insertHtmlAtCursor(hasTable ? sanitizeRichTextHtml(html) : tsvTable);
  rememberRichSelection(editor); syncRichEditor(editor); updateRichContext(editor);
});

// Delegate to the dynamically rendered manager section on BOTH approval routes.
// input covers typing/spinners; change also covers committed edits/autofill.
function handleTeamEvaluationInput(event) {
  const input = event.target;
  if (!input.matches?.('input.eval-input[name^="team_eval_"]')) return;
  const scope = input.closest("#approvalActionForm, #v272PriorEvaluation");
  if (!scope || scope.dataset.roleName !== "부서장") return;
  const value = Number(input.value);
  input.setCustomValidity(input.value !== "" && (!Number.isInteger(value) || value < 1 || value > 10)
    ? "2차 팀장평가 점수는 각 항목 1~10점의 정수로 입력하세요." : "");
  updateEvaluationTotalFromForm(scope, "team");
}
document.addEventListener("input", event => {
  if (event.target.name?.startsWith("v281_first_eval_") || event.target.name?.startsWith("v281_team_eval_")) updateAdminScorePreview();
});
document.addEventListener("change", event => {
  if (event.target.name?.startsWith("v281_first_eval_") || event.target.name?.startsWith("v281_team_eval_")) updateAdminScorePreview();
});
document.addEventListener("input", event => {
  if (event.target.name?.startsWith("oneoff_first_eval_") || event.target.name?.startsWith("oneoff_team_eval_")) updateQ26043Preview();
});
document.addEventListener("change", event => {
  if (event.target.name?.startsWith("oneoff_first_eval_") || event.target.name?.startsWith("oneoff_team_eval_")) updateQ26043Preview();
});
document.addEventListener("input", handleTeamEvaluationInput);
document.addEventListener("change", handleTeamEvaluationInput);

document.addEventListener("input", (event) => {
  const richEditor = event.target.closest?.(".rich-text-editor");
  if (richEditor) {
    syncRichEditor(richEditor); updateRichContext(richEditor);
    const form = richEditor.closest("#proposalForm");
    if (form) {
      const title = form.querySelector("#proposalTitle")?.value || "";
      const box = $("#similarResults");
      if (box) box.innerHTML = renderSimilar(title, form.dataset.no || "");
    }
  }
  if (["proposalTitle", "currentProblem", "improvementPlan"].includes(event.target.id) || ["current_problem", "improvement_plan"].includes(event.target.name)) {
    const form = $("#proposalForm");
    if ($("#similarResults") && form) {
      $("#similarResults").innerHTML = renderSimilar(form.elements.title?.value || "", form.dataset.no || "");
    }
  }
  if (event.target.name?.startsWith("first_eval_")) {
    const value = Number(event.target.value);
    event.target.setCustomValidity(event.target.value !== "" && (!Number.isInteger(value) || value < 1 || value > 10) ? "자기평가 점수는 각 항목 1~10점만 입력할 수 있습니다." : "");
    updateEvaluationTotalFromForm($("#proposalForm"), "first");
  }
  if (event.target.name?.startsWith("second_eval_")) {
    const form = $("#adminReviewForm");
    updateEvaluationTotalFromForm(form, "second");
    if ($("#awardPreview")) {
      const proposal = state.proposals.find((p) => p.id === form?.dataset.id);
      const values = {}; EVALUATION_CRITERIA.forEach((item) => { values[item.key] = Number(form?.elements?.[`second_eval_${item.key}`]?.value || 0); });
      const total = calculateEvaluationTotal(values);
      refreshReviewAwardPreview(form,proposal);
      const scoreDisplay = form?.elements?.score_display; if (scoreDisplay) scoreDisplay.value = `${total}점`;
    }
  }
  if (event.target.name === "review_result" && $("#awardPreview")) {
    const form = $("#adminReviewForm");
    const proposal = state.proposals.find((p) => p.id === form?.dataset.id);
    const values = {}; EVALUATION_CRITERIA.forEach((item) => { values[item.key] = Number(form?.elements?.[`second_eval_${item.key}`]?.value || 0); });
    refreshReviewAwardPreview(form,proposal);
  }
});

document.addEventListener("click", event => {
  const button = event.target.closest?.("[data-correction-jump]");
  if (button) { event.preventDefault(); jumpCorrectionStage(button.dataset.correctionJump); }
});
for (const type of ["input", "change"]) document.addEventListener(type, event => {
  const form = event.target.closest?.("#v281ScoreForm, #adminReviewForm");
  if (form?.closest("[data-evaluation-editor]") && event.target.name) form.dataset.draftDirty = "true";
});

window.addEventListener("hashchange", render);
window.addEventListener("hashchange", () => { void operationsUI.refresh(); });
window.addEventListener("DOMContentLoaded", () => {
  ensureImageEditorStyles();
  ensureAiEffectStyles();
  ensureEvaluationStyles();
  init();
});
