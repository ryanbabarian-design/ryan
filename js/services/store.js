import { legacyScoreDecision, validateLegacyScoreInput, hasLegacyScore } from "../review/legacy-score-policy.js?v=2.9.5";
import { paidLegacyDecision, validatePaidLegacyInput, preservedPaidLegacyFields } from "../review/paid-legacy-policy.js?v=2.9.4";
import { reviewAwardPreview } from "../review/award-policy.js?v=2.9.1";
import { thirdReviewDecision, validateThirdReview, buildLocalReviewContext } from "../review/third-review-policy.js?v=2.9.3";
import { createOperationsRepository } from "../operations/operations-store.js?v=2.7.1";
import { ONE_OFF_NUMBER, validateOneOffEvaluation } from "../oneoff/q26043-core.js?v=2.8.0";
import { validateAdminScoreCorrection, ADMIN_EVAL_KEYS } from "../admin/score-correction-core.js?v=2.8.1";
import { SEED_EMPLOYEES, SEED_PROPOSALS } from "../data/seed.js";
import { collectProposalImagePaths, isEmployeeEditable, nextProposalNo, normalizeImplementationDetails, resolveApprovalPermission, sha256 } from "../core.js?v=2.9.5";
import { mergeRetainedWithUploaded } from "../image-manager.js?v=2.3.11";
import { mergeEmployeeRoster, normalizeEmployeeImportRows } from "../employee-sync.js?v=2.3.11";
import { fetchAllPages } from "../reports/report-source.js?v=2.9.6";
import { uploadProposalImages } from "../reliability/image-upload.js?v=2.9.17";

// V2.7.4: content-only corrections are separate from review/PIN APIs.
const ADMIN_SCORE_HISTORY_V281_KEY = "proposal-system:v281:score-history";
const Q26043_OVERRIDE_KEY = "proposal-system:v280:q26043:override";
const ADMIN_CONTENT_FIELDS = ["title", "current_problem", "improvement_plan", "expected_effect", "cost_amount", "proposer_effect_amount"];
const ADMIN_CONTENT_HISTORY_KEY = "proposal-system:v274:content-history";
function validateAdminContentPatch(patch, reason) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("수정 내용을 확인하세요.");
  if (Object.keys(patch).some(key => !ADMIN_CONTENT_FIELDS.includes(key))) throw new Error("수정할 수 없는 항목이 포함되어 있습니다.");
  const normalized = {};
  for (const key of ADMIN_CONTENT_FIELDS) {
    if (!Object.hasOwn(patch, key)) throw new Error("수정 내용 항목이 누락되었습니다. 화면을 다시 여세요.");
    if (key.endsWith("_amount")) {
      if (typeof patch[key] !== "number" || !Number.isSafeInteger(patch[key]) || patch[key] < 0) throw new Error("금액은 0 이상의 정수로 입력하세요.");
      normalized[key] = patch[key];
    } else {
      if (typeof patch[key] !== "string" || !patch[key].trim()) throw new Error("제안명·문제점·개선방안·기대효과를 입력하세요.");
      const limit = key === "title" ? 120 : 200000;
      if (patch[key].length > limit) throw new Error(`입력 내용이 너무 깁니다. ${key === "title" ? "제안명은 120자" : "본문은 200,000자"} 이내로 입력하세요.`);
      normalized[key] = key === "title" ? patch[key].trim() : patch[key];
    }
  }
  const normalizedReason = String(reason || "").trim();
  if (normalizedReason.length < 5 || normalizedReason.length > 1000) throw new Error("수정 사유는 5~1,000자로 입력하세요.");
  return { patch: normalized, reason: normalizedReason };
}
function contentSnapshot(row) { return Object.fromEntries(ADMIN_CONTENT_FIELDS.map(key => [key, row[key] ?? (key.endsWith("_amount") ? 0 : "")])); }
function safeAdminContentRow(row) { const result = clone(row); delete result.edit_pin_hash; delete result.reviewer_id; return result; }

// Direct CEO review matches the signed-in assignment to the record's assigned_user_id.
const OWN_APPROVAL_COLUMNS = "id,step_id,user_id,email,display_name,department,active";

const PROPOSAL_KEY = "proposal-system:v1:proposals";
const EMPLOYEE_KEY = "proposal-system:v1:employees";
const ADMIN_KEY = "proposal-system:v1:admin";
const GOAL_KEY = "proposal-system:v2:department-goals";
const STATUS_HISTORY_KEY = "proposal-system:v2:status-history";
const APPROVAL_STEPS_KEY = "proposal-system:v2:approval-steps";
const APPROVAL_RECORDS_KEY = "proposal-system:v2:approval-records";
const AUDIT_KEY = "proposal-system:v2:audit-logs";
const APPROVAL_ASSIGNMENTS_KEY = "proposal-system:v21:approval-assignments";
const NOTIFICATION_LOG_KEY = "proposal-system:v23:notification-logs";
const APPROVAL_DEPARTMENTS_V2313 = [
  "소재개발연구소", "미래사업기획 TF팀", "경영기획실", "경영지원실",
  "인사안전팀", "자재팀", "생산지원실", "플랜트사업실", "생산관리팀",
  "공무팀", "품질관리팀", "압연팀", "압출인발팀", "가공팀", "플랜트사업팀", "영업실",
];

const DEFAULT_APPROVAL_STEPS = [
  { id: 1, step_order: 1, role_name: "담당", description: "제안 제출 시 제안자 자동작성", auto_author: true, active: true },
  { id: 2, step_order: 2, role_name: "부서장", description: "해당 부서 검토 및 승인", auto_author: false, active: true },
  { id: 3, step_order: 3, role_name: "해당부서 임원", description: "해당 부서 담당 임원 검토 및 승인", auto_author: false, active: true },
  { id: 5, step_order: 4, role_name: "대표이사", description: "최종 승인", auto_author: false, active: true },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeProposal(row) {
  return {
    legacy_result_revision: 0,
    legacy_result_corrected_at: null,
    admin_content_revision: 0,
    admin_content_updated_at: null,
    before_images: [],
    after_images: [],
    score: null,
    award_amount: 0,
    effect_amount: 0,
    proposer_effect_amount: 0,
    cost_amount: 0,
    first_evaluation: {},
    first_evaluation_total: null,
    first_evaluation_completed_at: null,
    legacy_first_evaluation_exempt: false,
    team_leader_evaluation: {},
    team_leader_evaluation_total: null,
    team_leader_evaluation_completed_at: null,
    team_leader_evaluation_by_name: null,
    second_evaluation: {},
    second_evaluation_total: null,
    second_evaluation_completed_at: null,
    second_evaluation_by_name: null,
    ceo_submission_status: "미상신",
    locked: false,
    review_result: "미심사",
    status: "접수",
    implementation_status: "미실시",
    payment_status: "미지급",
    approval_required: false,
    ...row,
    before_images: asArray(row.before_images),
    after_images: asArray(row.after_images),
  };
}

async function filesToDataUrls(files) {
  return Promise.all(
    Array.from(files ?? []).map(
      (file) =>
        new Promise((resolve, reject) => {
          if (file.size > 5 * 1024 * 1024) {
            reject(new Error(`${file.name}: 파일당 5MB 이하만 등록할 수 있습니다.`));
            return;
          }
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              url: reader.result,
              name: file.name,
              type: file.type,
            });
          reader.onerror = () => reject(new Error(`${file.name} 파일을 읽지 못했습니다.`));
          reader.readAsDataURL(file);
        }),
    ),
  );
}


export async function deleteProposalAndImages(client, storageBucket, id) {
  const { data: proposal, error: readError } = await client
    .from("proposals")
    .select("before_images,after_images")
    .eq("id", id)
    .single();
  if (readError) throw readError;
  if (!proposal) throw new Error("삭제할 제안을 찾지 못했습니다.");

  const imagePaths = collectProposalImagePaths(proposal, storageBucket);
  if (imagePaths.length) {
    const { error: storageError } = await client.storage
      .from(storageBucket)
      .remove(imagePaths);
    if (storageError) throw storageError;
  }

  const { error: deleteError } = await client
    .from("proposals")
    .delete()
    .eq("id", id);
  if (deleteError) throw deleteError;

  return { deletedImageCount: imagePaths.length };
}

class DemoStore {
  constructor(config) {
    this.config = config;
    if (!localStorage.getItem(PROPOSAL_KEY)) {
      localStorage.setItem(PROPOSAL_KEY, JSON.stringify(SEED_PROPOSALS));
    }
    if (!localStorage.getItem(EMPLOYEE_KEY)) {
      localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(SEED_EMPLOYEES));
    }
    if (!localStorage.getItem(GOAL_KEY)) localStorage.setItem(GOAL_KEY, "[]");
    if (!localStorage.getItem(STATUS_HISTORY_KEY)) localStorage.setItem(STATUS_HISTORY_KEY, "[]");
    if (!localStorage.getItem(APPROVAL_STEPS_KEY)) localStorage.setItem(APPROVAL_STEPS_KEY, JSON.stringify(DEFAULT_APPROVAL_STEPS));
    if (!localStorage.getItem(APPROVAL_RECORDS_KEY)) localStorage.setItem(APPROVAL_RECORDS_KEY, "[]");
    if (!localStorage.getItem(AUDIT_KEY)) localStorage.setItem(AUDIT_KEY, "[]");
    if (!localStorage.getItem(APPROVAL_ASSIGNMENTS_KEY)) localStorage.setItem(APPROVAL_ASSIGNMENTS_KEY, "[]");
    if (!localStorage.getItem(NOTIFICATION_LOG_KEY)) localStorage.setItem(NOTIFICATION_LOG_KEY, "[]");
  }

  get mode() {
    return "demo";
  }

  async getProposals() {
    const rows = JSON.parse(localStorage.getItem(PROPOSAL_KEY) || "[]");
    return rows.map(normalizeProposal);
  }

  async getEmployees() {
    return JSON.parse(localStorage.getItem(EMPLOYEE_KEY) || "[]")
      .filter((employee) => employee.active !== false)
      .sort((a, b) => `${a.department}${a.name}`.localeCompare(`${b.department}${b.name}`, "ko"));
  }

  async getApprovalDepartments() {
    return [...APPROVAL_DEPARTMENTS_V2313];
  }

  async createProposal(payload, beforeFiles, afterFiles) {
    await this.operations.assertNewProposalAllowed();
    const proposals = await this.getProposals();
    const pinHash = await sha256(payload.edit_pin);
    const [beforeImages, afterImages] = await Promise.all([
      filesToDataUrls(beforeFiles),
      filesToDataUrls(afterFiles),
    ]);
    const now = new Date().toISOString();
    const implementation = normalizeImplementationDetails(
      payload.implementation_status,
      payload.implemented_date,
    );

    const proposal = normalizeProposal({
      ...payload,
      ...implementation,
      id: crypto.randomUUID(),
      proposal_no: nextProposalNo(proposals),
      received_date: todayIso(),
      before_images: beforeImages,
      after_images: afterImages,
      edit_pin_hash: pinHash,
      status: "접수",
      review_result: "미심사",
      payment_status: "미지급",
      locked: false,
      approval_required: true,
      created_at: now,
      updated_at: now,
    });

    delete proposal.edit_pin;
    // Attachment processing may outlive a pause action. Re-check before committing demo data.
    await this.operations.assertNewProposalAllowed();
    proposals.unshift(proposal);
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    const history = JSON.parse(localStorage.getItem(STATUS_HISTORY_KEY) || "[]");
    history.push({ id: Date.now(), proposal_id: proposal.id, proposal_no: proposal.proposal_no, stage: "접수", detail: "신규 제안 접수", actor_name: proposal.proposer_name, happened_at: now });
    history.push({ id: `${Date.now()}-author`, proposal_id: proposal.id, proposal_no: proposal.proposal_no, stage: "담당 작성완료", detail: "제안 제출 시 자동작성", actor_name: proposal.proposer_name, happened_at: now });
    localStorage.setItem(STATUS_HISTORY_KEY, JSON.stringify(history));
    const steps = await this.getApprovalSteps();
    const records = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    for (const step of steps) {
      const autoAuthor = step.auto_author === true;
      records.push({
        id: `${proposal.id}-${step.id}`, proposal_id: proposal.id, step_id: step.id,
        status: autoAuthor ? "승인" : "대기",
        assigned_name: autoAuthor ? proposal.proposer_name : null,
        approver_name: autoAuthor ? proposal.proposer_name : null,
        comment: autoAuthor ? "제안 제출 시 자동작성" : null,
        acted_at: autoAuthor ? now : null, actionable_at: !autoAuthor && Number(step.step_order) === 2 ? now : null, created_at: now, updated_at: now,
      });
    }
    localStorage.setItem(APPROVAL_RECORDS_KEY, JSON.stringify(records));
    return proposal;
  }

  async updateProposalWithPin(proposalNo, pin, patch, beforeFiles, afterFiles) {
    const proposals = await this.getProposals();
    const index = proposals.findIndex((item) => item.proposal_no === proposalNo);
    if (index < 0) throw new Error("접수번호를 찾지 못했습니다.");

    const current = proposals[index];
    const steps = await this.getApprovalSteps(true);
    const allApprovalRecords = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    const proposalApprovalRecords = allApprovalRecords.filter((row) => row.proposal_id === current.id);
    const stepMap = new Map(steps.map((step) => [String(step.id), step]));
    const rejectedRecords = proposalApprovalRecords
      .map((record) => ({ record, step: stepMap.get(String(record.step_id)) }))
      .filter(({ record, step }) => step?.auto_author !== true && record?.status === "반려")
      .sort((a,b)=>Number(a.step?.step_order||999)-Number(b.step?.step_order||999));
    const rejectedInfo = rejectedRecords[0] || null;
    if (!isEmployeeEditable(current) && !rejectedInfo) {
      throw new Error("관리자가 심사를 시작하여 제안자 수정이 잠겼습니다.");
    }

    const pinHash = await sha256(pin);
    if (!current.edit_pin_hash || pinHash !== current.edit_pin_hash) {
      throw new Error("수정번호가 일치하지 않습니다.");
    }

    const [newBefore, newAfter] = await Promise.all([
      filesToDataUrls(beforeFiles),
      filesToDataUrls(afterFiles),
    ]);

    const retainedBefore = Array.isArray(patch.before_images)
      ? patch.before_images
      : current.before_images;
    const retainedAfter = Array.isArray(patch.after_images)
      ? patch.after_images
      : current.after_images;
    const implementation = normalizeImplementationDetails(
      patch.implementation_status ?? current.implementation_status,
      patch.implemented_date ?? current.implemented_date,
    );

    const now = new Date().toISOString();
    const resetPatch = rejectedInfo ? {
      status: "접수", review_result: "미심사", locked: false,
      ceo_submission_status: "미상신", score: null, award_grade: null, award_amount: 0,
    } : {};
    if (rejectedInfo && rejectedInfo.step?.role_name === "부서장") {
      Object.assign(resetPatch, {
        team_leader_evaluation: {}, team_leader_evaluation_total: null, team_leader_evaluation_completed_at: null, team_leader_evaluation_by_name: null,
        second_evaluation: {}, second_evaluation_total: null, second_evaluation_completed_at: null, second_evaluation_by_name: null,
      });
    }
    proposals[index] = normalizeProposal({
      ...current,
      ...patch,
      ...implementation,
      ...resetPatch,
      before_images: mergeRetainedWithUploaded(retainedBefore, newBefore),
      after_images: mergeRetainedWithUploaded(retainedAfter, newAfter),
      updated_at: now,
    });
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    if (rejectedInfo) {
      const rejectOrder = Number(rejectedInfo.step?.step_order || 999);
      for (const entry of allApprovalRecords) {
        if (entry.proposal_id !== current.id) continue;
        const step = stepMap.get(String(entry.step_id));
        if (!step || step.auto_author === true || Number(step.step_order) < rejectOrder) continue;
        Object.assign(entry, { status: "대기", comment: null, approver_name: null, acted_at: null, updated_at: now, actionable_at: Number(step.step_order) === rejectOrder ? now : null });
      }
      localStorage.setItem(APPROVAL_RECORDS_KEY, JSON.stringify(allApprovalRecords));
      const history = JSON.parse(localStorage.getItem(STATUS_HISTORY_KEY) || "[]");
      history.push({ id:`${Date.now()}-resubmit`, proposal_id:current.id, proposal_no:current.proposal_no, stage:"재상신", detail:`${rejectedInfo.step?.role_name || "결재"} 반려 후 제안자가 수정·보완하여 재상신`, actor_name:current.proposer_name, happened_at:now });
      localStorage.setItem(STATUS_HISTORY_KEY, JSON.stringify(history));
    }
    return proposals[index];
  }

  async loginAdmin(email, password) {
    if (
      email !== this.config.demoAdminEmail ||
      password !== this.config.demoAdminPassword
    ) {
      throw new Error("관리자/결재자 이메일 또는 비밀번호가 올바르지 않습니다.");
    }
    sessionStorage.setItem(ADMIN_KEY, email);
    const assignments = (await this.getApproverAssignments()).filter((row) => row.email === email && row.active !== false);
    return { email, displayName: "데모 관리자", isSystemAdmin: true, assignments };
  }

  async logoutAdmin() {
    sessionStorage.removeItem(ADMIN_KEY);
  }

  async getAdminSession() {
    const email = sessionStorage.getItem(ADMIN_KEY);
    if (!email) return null;
    const assignments = (await this.getApproverAssignments()).filter((row) => row.email === email && row.active !== false);
    return { email, displayName: "데모 관리자", isSystemAdmin: true, assignments };
  }

  async changeOwnPassword() {
    throw new Error("데모 모드에서는 비밀번호를 변경할 수 없습니다.");
  }

  async getAdminScoreStatus(id) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 평가점수를 확인할 수 있습니다.");
    const proposal = (await this.getProposals()).find(row => row.id === id);
    if (!proposal) throw new Error("제안서를 찾지 못했습니다.");
    const steps = await this.getApprovalSteps(true);
    const approvals = await this.getApprovalRecords(id);
    const executiveApproved = approvals.some(r => r.status === "승인" && steps.some(step =>
      String(step.id) === String(r.step_id) && step.role_name === "해당부서 임원"));
    const history = JSON.parse(localStorage.getItem(ADMIN_SCORE_HISTORY_V281_KEY) || "[]")
      .filter(row => row.proposal_id === id).slice(-20).reverse();
    return { id:proposal.id, proposal_no:proposal.proposal_no, title:proposal.title,
      updated_at:proposal.updated_at, first_evaluation:proposal.first_evaluation,
      first_total:proposal.first_evaluation_total, team_evaluation:proposal.team_leader_evaluation,
      team_total:proposal.team_leader_evaluation_total, third_total:proposal.second_evaluation_total,
      review_result:proposal.review_result, status:proposal.status,
      ceo_submission_status:proposal.ceo_submission_status,
      legacy_first_exempt:proposal.legacy_first_evaluation_exempt,
      executive_approved:executiveApproved, history };
  }

  async saveAdminScoreCorrection(id, first, team, reason, expectedUpdatedAt) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 평가점수를 보완할 수 있습니다.");
    const checked=validateAdminScoreCorrection(first,team,reason);
    const proposals=await this.getProposals();
    const idx=proposals.findIndex(row => row.id===id);
    if (idx < 0) throw new Error("제안서를 찾지 못했습니다.");
    const previous=proposals[idx];
    if ((previous.updated_at??null)!==(expectedUpdatedAt??null)) throw new Error("다른 사용자가 먼저 수정했습니다. 다시 조회하세요.");
    if (previous.first_evaluation_total===checked.firstTotal && previous.team_leader_evaluation_total===checked.teamTotal &&
      previous.legacy_first_evaluation_exempt===false &&
      ADMIN_EVAL_KEYS.every(key => Number(previous.first_evaluation?.[key])===first[key] && Number(previous.team_leader_evaluation?.[key])===team[key]))
      throw new Error("변경된 점수가 없습니다.");
    const now=new Date(Math.max(Date.now(),Date.parse(previous.updated_at||'')+1||0)).toISOString();
    const next={...previous,first_evaluation:{...first},first_evaluation_total:checked.firstTotal,
      first_evaluation_completed_at:previous.first_evaluation_completed_at||now,
      legacy_first_evaluation_exempt:false,team_leader_evaluation:{...team},
      team_leader_evaluation_total:checked.teamTotal,team_leader_evaluation_completed_at:now,
      team_leader_evaluation_by_name:`관리자 보완 · ${admin.displayName||'시스템 관리자'}`,updated_at:now};
    const history=JSON.parse(localStorage.getItem(ADMIN_SCORE_HISTORY_V281_KEY)||"[]");
    const record={proposal_id:id,proposal_no:previous.proposal_no,actor_name:admin.displayName||'관리자',
      reason:checked.reason, corrected_at:now,
      before_scores:{first:previous.first_evaluation,first_total:previous.first_evaluation_total,
        team:previous.team_leader_evaluation,team_total:previous.team_leader_evaluation_total},
      after_scores:{first,first_total:checked.firstTotal,team,team_total:checked.teamTotal}};
    history.push(record);
    proposals[idx]=next;
    const oldData=localStorage.getItem(PROPOSAL_KEY);
    const oldHistory=localStorage.getItem(ADMIN_SCORE_HISTORY_V281_KEY);
    try {localStorage.setItem(PROPOSAL_KEY,JSON.stringify(proposals));
      localStorage.setItem(ADMIN_SCORE_HISTORY_V281_KEY,JSON.stringify(history));}
    catch(error){localStorage.setItem(PROPOSAL_KEY,oldData);
      if(oldHistory===null)localStorage.removeItem(ADMIN_SCORE_HISTORY_V281_KEY);
      else localStorage.setItem(ADMIN_SCORE_HISTORY_V281_KEY,oldHistory);throw error;}
    return {saved:true,proposal_id:id,proposal_no:previous.proposal_no,
      first_total:checked.firstTotal,team_total:checked.teamTotal,updated_at:now};
  }

  async getQ26043ExceptionStatus() {
    const admin=await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 확인할 수 있습니다.");
    const proposal=(await this.getProposals()).find(p=>p.proposal_no===ONE_OFF_NUMBER);
    if (!proposal) throw new Error("Q26-043 제안을 찾지 못했습니다.");
    const audit=JSON.parse(localStorage.getItem(Q26043_OVERRIDE_KEY)||"null");
    return {id:proposal.id,proposal_no:proposal.proposal_no,title:proposal.title,updated_at:proposal.updated_at,
      already_saved:audit?.proposal_id===proposal.id,saved_at:audit?.corrected_at||null,
      first_evaluation:proposal.first_evaluation||{},first_total:proposal.first_evaluation_total,
      team_evaluation:proposal.team_leader_evaluation||{},team_total:proposal.team_leader_evaluation_total,
      third_total:proposal.second_evaluation_total,review_result:proposal.review_result,
      ceo_submission_status:proposal.ceo_submission_status};
  }

  async saveQ26043Exception(first, team, reason, expectedUpdatedAt) {
    const admin=await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자 전용 기능입니다.");
    const checked=validateOneOffEvaluation(first,team,reason);
    const proposals=await this.getProposals();
    const index=proposals.findIndex(p=>p.proposal_no===ONE_OFF_NUMBER);
    if (index<0) throw new Error("Q26-043 제안을 찾지 못했습니다.");
    const old=proposals[index];
    if (localStorage.getItem(Q26043_OVERRIDE_KEY)) throw new Error("이미 Q26-043 일회성 보완이 완료되었습니다.");
    if ((old.updated_at??null)!==(expectedUpdatedAt??null)) throw new Error("다른 수정이 있습니다. 다시 조회해 주세요.");
    const now=new Date(Math.max(Date.now(),(Date.parse(old.updated_at)||0)+1)).toISOString();
    const next={...old,first_evaluation:{...first},first_evaluation_total:checked.firstTotal,
      first_evaluation_completed_at:old.first_evaluation_completed_at||now,
      legacy_first_evaluation_exempt:false,team_leader_evaluation:{...team},
      team_leader_evaluation_total:checked.teamTotal,
      team_leader_evaluation_completed_at:old.team_leader_evaluation_completed_at||now,
      team_leader_evaluation_by_name:old.team_leader_evaluation_by_name||"관리자 보완 입력",updated_at:now};
    const audit={proposal_id:old.id,actor_name:admin.displayName,reason:checked.reason,corrected_at:now,
      before_scores:{first:old.first_evaluation,first_total:old.first_evaluation_total,team:old.team_leader_evaluation,team_total:old.team_leader_evaluation_total},
      after_scores:{first,first_total:checked.firstTotal,team,team_total:checked.teamTotal}};
    const original=localStorage.getItem(PROPOSAL_KEY);
    proposals[index]=next;
    try {localStorage.setItem(PROPOSAL_KEY,JSON.stringify(proposals));localStorage.setItem(Q26043_OVERRIDE_KEY,JSON.stringify(audit));}
    catch(error) {localStorage.setItem(PROPOSAL_KEY,original);localStorage.removeItem(Q26043_OVERRIDE_KEY);throw error;}
    return {saved:true,proposal_no:ONE_OFF_NUMBER,first_total:checked.firstTotal,team_total:checked.teamTotal,updated_at:now};
  }

  async getAdminContent(id) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 내용을 수정할 수 있습니다.");
    const row = (await this.getProposals()).find(row => row.id === id);
    if (!row) throw new Error("제안을 찾지 못했습니다.");
    return safeAdminContentRow(row);
  }

  async getAdminContentHistory(id) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 수정 이력을 볼 수 있습니다.");
    return JSON.parse(localStorage.getItem(ADMIN_CONTENT_HISTORY_KEY) || "[]").filter(row => row.proposal_id === id).slice(-50).reverse();
  }

  async adminUpdateContent(id, patch, reason, expectedUpdatedAt) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 내용을 수정할 수 있습니다.");
    const input = validateAdminContentPatch(patch, reason);
    const rows = await this.getProposals();
    const index = rows.findIndex(row => row.id === id);
    if (index < 0) throw new Error("제안을 찾지 못했습니다.");
    const before = rows[index];
    if ((before.updated_at ?? null) !== (expectedUpdatedAt ?? null)) throw new Error("다른 사용자가 제안을 변경했습니다. 작성 내용을 복사한 뒤 화면을 다시 열어 확인하세요.");
    const beforeContent = contentSnapshot(before);
    if (ADMIN_CONTENT_FIELDS.every(key => beforeContent[key] === input.patch[key])) throw new Error("변경된 내용이 없습니다.");
    const now = new Date(Math.max(Date.now(), (Date.parse(before.updated_at) || 0) + 1)).toISOString();
    const revision = Number(before.admin_content_revision || 0) + 1;
    const history = { id: crypto.randomUUID(), proposal_id:id, proposal_no:before.proposal_no, reason:input.reason,
      actor_name:admin.displayName || admin.email, created_at:now, revision,
      before_content:beforeContent, after_content:input.patch, original_status:before.status, original_review_result:before.review_result };
    rows[index] = { ...before, ...input.patch, updated_at:now, admin_content_revision:revision, admin_content_updated_at:now };
    const logs = JSON.parse(localStorage.getItem(ADMIN_CONTENT_HISTORY_KEY) || "[]");
    logs.push(history);
    const original = localStorage.getItem(PROPOSAL_KEY);
    try { localStorage.setItem(PROPOSAL_KEY, JSON.stringify(rows)); localStorage.setItem(ADMIN_CONTENT_HISTORY_KEY, JSON.stringify(logs)); }
    catch (error) { localStorage.setItem(PROPOSAL_KEY, original); throw error; }
    return { proposal:safeAdminContentRow(rows[index]), history_id:history.id };
  }

  async adminUpdateProposal(id, patch) {
    const admin = await this.getAdminSession();
    if (!admin) throw new Error("관리자 로그인이 필요합니다.");
    const proposals = await this.getProposals();
    const index = proposals.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("제안을 찾지 못했습니다.");
    const before = clone(proposals[index]);
    const now = new Date().toISOString();

    proposals[index] = normalizeProposal({
      ...proposals[index],
      ...patch,
      locked: ["심사중", "심사완료"].includes(patch.status ?? proposals[index].status),
      updated_at: now,
    });
    const after = proposals[index];
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));

    const tracked = ["status","review_result","implementing_department","implementation_status","implemented_date","score","award_grade","award_amount","payment_status","effect_amount","review_comment"];
    const audits = JSON.parse(localStorage.getItem(AUDIT_KEY) || "[]");
    for (const field of tracked) {
      if (JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null)) {
        audits.push({ id: `${Date.now()}-${field}`, proposal_id: id, proposal_no: after.proposal_no, action: "UPDATE", field_name: field, old_value: before[field] ?? null, new_value: after[field] ?? null, actor_name: admin.displayName || admin.email, created_at: now });
      }
    }
    localStorage.setItem(AUDIT_KEY, JSON.stringify(audits));

    const history = JSON.parse(localStorage.getItem(STATUS_HISTORY_KEY) || "[]");
    if (before.status !== after.status && after.status === "심사중") history.push({ proposal_id:id, proposal_no:after.proposal_no, stage:"심사중", detail:"관리자 심사 시작", actor_name:admin.displayName||admin.email, happened_at:now });
    if (before.review_result !== after.review_result && after.review_result !== "미심사") history.push({ proposal_id:id, proposal_no:after.proposal_no, stage:after.review_result, detail:after.review_comment||"심사결과 등록", actor_name:admin.displayName||admin.email, happened_at:now });
    if (before.implementation_status !== after.implementation_status && after.implementation_status === "진행중") history.push({ proposal_id:id, proposal_no:after.proposal_no, stage:"시행중", detail:"시행 진행", actor_name:admin.displayName||admin.email, happened_at:now });
    if (before.implementation_status !== after.implementation_status && after.implementation_status === "완료") history.push({ proposal_id:id, proposal_no:after.proposal_no, stage:"실시완료", detail:"실시 완료", actor_name:admin.displayName||admin.email, happened_at:after.implemented_date || now });
    if (before.payment_status !== after.payment_status && after.payment_status === "완료") history.push({ proposal_id:id, proposal_no:after.proposal_no, stage:"포상지급", detail:"포상금 지급 완료", actor_name:admin.displayName||admin.email, happened_at:now });
    localStorage.setItem(STATUS_HISTORY_KEY, JSON.stringify(history));
    return after;
  }

  async saveFirstEvaluation(id, evaluation) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 1차 평가를 저장할 수 있습니다.");
    const proposals = await this.getProposals();
    const index = proposals.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("제안을 찾지 못했습니다.");
    const proposal = proposals[index];
    if (proposal.review_result !== "미심사" || proposal.second_evaluation_total != null || ["상신완료","승인완료"].includes(proposal.ceo_submission_status)) {
      throw new Error("심사대기 중인 제안만 1차 평가를 수정할 수 있습니다.");
    }
    const e = evaluation || {};
    const keys = ["originality","effort","feasibility","applicability","continuity","tangible_effect"];
    for (const key of keys) { const v=Number(e[key]); if (!Number.isInteger(v) || v<1 || v>10) throw new Error("평가점수는 각 항목 1~10점으로 입력하세요."); }
    const total = Number(e.originality)*2 + Number(e.effort)*2 + Number(e.feasibility) + Number(e.applicability) + Number(e.continuity) + Number(e.tangible_effect)*3;
    if (total < 50) throw new Error(`1차 평가 총점이 ${total}점입니다. 1차 평가는 50점 이상만 저장할 수 있습니다.`);
    proposals[index] = normalizeProposal({ ...proposal, first_evaluation:e, first_evaluation_total:total, first_evaluation_completed_at:new Date().toISOString(), updated_at:new Date().toISOString() });
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    return proposals[index];
  }

  async saveTeamLeaderEvaluation(id, evaluation) {
    const admin = await this.getAdminSession();
    if (!admin) throw new Error("로그인이 필요합니다.");
    const proposals = await this.getProposals();
    const index = proposals.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("제안을 찾지 못했습니다.");
    const e = evaluation || {};
    const keys = ["originality","effort","feasibility","applicability","continuity","tangible_effect"];
    for (const key of keys) { const v=Number(e[key]); if (!Number.isInteger(v) || v<1 || v>10) throw new Error("평가점수는 각 항목 1~10점으로 입력하세요."); }
    const total = Number(e.originality)*2 + Number(e.effort)*2 + Number(e.feasibility) + Number(e.applicability) + Number(e.continuity) + Number(e.tangible_effect)*3;
    const patch = { team_leader_evaluation:e, team_leader_evaluation_total:total, team_leader_evaluation_completed_at:new Date().toISOString(), team_leader_evaluation_by_name:admin.displayName||admin.email, updated_at:new Date().toISOString() };
    if (total < 50) Object.assign(patch,{ review_result:"미채택", status:"심사완료", score:total, award_grade:"", award_amount:0, locked:true });
    else Object.assign(patch,{ review_result:"미심사", status:"심사중", score:null, award_grade:"", award_amount:0, locked:true });
    proposals[index] = normalizeProposal({ ...proposals[index], ...patch });
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    return proposals[index];
  }

  async getLegacyScoreStatus(id) {
    const admin=await this.getAdminSession();
    if(admin?.isSystemAdmin!==true)throw new Error("시스템 관리자 전용입니다.");
    const proposal=(await this.getProposals()).find(p=>p.id===id);
    if(!proposal)throw new Error("제안을 찾지 못했습니다.");
    const context=await this.getReviewApprovalContext(id);
    const decision=legacyScoreDecision(proposal,context,true);
    const history=JSON.parse(localStorage.getItem("proposal-system:v295:legacy-score-history")||"[]").filter(h=>h.proposal_id===id).reverse();
    return {proposal,context,...decision,history};
  }
  async saveLegacyScore(id,input) {
    const c=validateLegacyScoreInput(input),info=await this.getLegacyScoreStatus(id);
    if(!info.allowed)throw new Error(info.reason);
    const p=info.proposal;if(Date.parse(p.updated_at)!==Date.parse(c.expectedUpdatedAt))throw new Error("자료가 변경되었습니다. 다시 조회하세요.");
    const admin=await this.getAdminSession(),rows=await this.getProposals();
    const now=new Date(Math.max(Date.now(),Date.parse(p.updated_at)+1)).toISOString();
    const saved={...p,score:c.score,review_result:c.result,status:"심사완료",locked:true,award_grade:c.award.grade||null,award_amount:c.award.amount,
      legacy_score_revision:Number(p.legacy_score_revision||0)+1,legacy_score_registered_at:now,legacy_score_basis:c.basis,
      legacy_score_recorded_by_name:admin.displayName||admin.email||"관리자",updated_at:now};
    const history=JSON.parse(localStorage.getItem("proposal-system:v295:legacy-score-history")||"[]");
    history.push({id:crypto.randomUUID(),proposal_id:id,revision:saved.legacy_score_revision,before_score:p.score,after_score:c.score,after_result:c.result,
      basis:c.basis,reason:c.reason,actor_name:saved.legacy_score_recorded_by_name,created_at:now});
    localStorage.setItem(PROPOSAL_KEY,JSON.stringify(rows.map(x=>x.id===id?saved:x)));
    localStorage.setItem("proposal-system:v295:legacy-score-history",JSON.stringify(history));
    return {proposal:saved};

  }

  async getPaidLegacyStatus(id) {
    const admin=await this.getAdminSession();
    if(admin?.isSystemAdmin!==true)throw new Error("시스템 관리자 전용 기능입니다.");
    const proposal=(await this.getProposals()).find(p=>p.id===id);
    if(!proposal)throw new Error("제안을 찾지 못했습니다.");
    const context=await this.getReviewApprovalContext(id);
    const decision=paidLegacyDecision(proposal,context,true);
    const history=JSON.parse(localStorage.getItem("proposal-system:v294:paid-legacy-history")||"[]").filter(h=>h.proposal_id===id).reverse().slice(0,50);
    return {proposal:safeAdminContentRow(proposal),context,...decision,history};
  }

  async savePaidLegacyResult(id,input) {
    const checked=validatePaidLegacyInput(input);
    const status=await this.getPaidLegacyStatus(id);
    if(!status.allowed)throw new Error(status.reason);
    const proposals=await this.getProposals(),index=proposals.findIndex(p=>p.id===id),original=proposals[index];
    if(original.updated_at!==checked.expectedUpdatedAt)throw new Error("다른 사용자가 변경했습니다. 다시 조회하세요.");
    if(original.review_result===checked.review_result && (original.review_comment||"")===checked.review_comment)throw new Error("변경된 결과나 의견이 없습니다.");
    const at=new Date(Math.max(Date.now(),Date.parse(original.updated_at)+1)).toISOString();
    const saved=normalizeProposal({...original,review_result:checked.review_result,review_comment:checked.review_comment,
      legacy_result_revision:Number(original.legacy_result_revision||0)+1,legacy_result_corrected_at:at,updated_at:at});
    if(!preservedPaidLegacyFields(original,saved))throw new Error("지급·점수 보존 검증 실패로 정정을 취소했습니다.");
    const admin=await this.getAdminSession();
    const history=JSON.parse(localStorage.getItem("proposal-system:v294:paid-legacy-history")||"[]");
    const entry={id:crypto.randomUUID(),proposal_id:id,revision:saved.legacy_result_revision,before_result:original.review_result,after_result:saved.review_result,
      before_comment:original.review_comment||"",after_comment:saved.review_comment,paid_amount:original.award_amount,
      payment_status:original.payment_status,reason:checked.reason,actor_name:admin.displayName||admin.email,created_at:at};
    history.push(entry);proposals[index]=saved;
    localStorage.setItem("proposal-system:v294:paid-legacy-history",JSON.stringify(history));
    localStorage.setItem(PROPOSAL_KEY,JSON.stringify(proposals));
    return {proposal:safeAdminContentRow(saved),history_id:entry.id};
  }

  async saveSecondEvaluation(id, evaluation, reviewPatch, options = {}) {
    const admin = await this.getAdminSession();
    const proposals = await this.getProposals();
    const index = proposals.findIndex(item => item.id === id);
    const original = proposals[index];
    const context = await this.getReviewApprovalContext(id);
    const records = context.records;
    const decision = thirdReviewDecision(original, context.steps, records, admin?.isSystemAdmin === true, options.mode||"score", context);
    if (!decision.allowed) throw new Error(decision.reason);
    if (original.updated_at !== options.expectedUpdatedAt) throw new Error("다른 사용자가 변경했습니다. 화면을 다시 열어 확인하세요.");
    const checked = validateThirdReview(evaluation, reviewPatch, {...options,proposal:original});
    const allowed = ["review_result","implementing_department","implementation_status","implemented_date","payment_status","effect_amount","review_comment"];
    if (Object.keys(reviewPatch).some(k=>!allowed.includes(k))) throw new Error("수정할 수 없는 심사 항목입니다.");
    const saved = normalizeProposal({...original,...reviewPatch,
      third_review_mode:checked.mode,second_evaluation:checked.mode==="outcome"?original.second_evaluation:evaluation,second_evaluation_total:checked.mode==="outcome"?original.second_evaluation_total:checked.total,second_evaluation_completed_at:new Date().toISOString(),
      second_evaluation_by_name:admin.displayName||admin.email,score:checked.total,status:"심사완료",
      award_grade:checked.award.grade,award_amount:checked.award.amount,locked:true,updated_at:new Date().toISOString()});
    proposals[index]=saved;
    const logs=JSON.parse(localStorage.getItem("proposal-system:v287:review-history")||"[]");
    logs.push({proposal_id:id,action:decision.editing?"3차 심사 수정":"3차 심사",reason:checked.reason,
      before:{evaluation:original.second_evaluation,total:original.second_evaluation_total,result:original.review_result,award:original.award_amount},
      after:{evaluation:saved.second_evaluation,total:saved.second_evaluation_total,result:saved.review_result,award:saved.award_amount},
      actor:admin.displayName||admin.email,at:saved.updated_at});
    localStorage.setItem("proposal-system:v287:review-history",JSON.stringify(logs));
    localStorage.setItem(PROPOSAL_KEY,JSON.stringify(proposals));
    return saved;
  }

  async deleteProposalWithPin(proposalNo, pin) {
    const proposals = await this.getProposals();
    const target = proposals.find((item) => item.proposal_no === proposalNo);
    if (!target) throw new Error("삭제할 제안을 찾지 못했습니다.");
    if (!isEmployeeEditable(target) || target.status !== "접수" || target.review_result !== "미심사") {
      throw new Error("결재 또는 심사가 시작된 제안은 삭제할 수 없습니다.");
    }
    const steps = await this.getApprovalSteps();
    const stepMap = new Map(steps.map((step) => [String(step.id), step]));
    const records = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    const acted = records.some((row) => row.proposal_id === target.id && stepMap.get(String(row.step_id))?.auto_author !== true && (row.acted_at || (row.status && row.status !== "대기")));
    if (acted) throw new Error("결재가 시작된 제안은 삭제할 수 없습니다.");
    const pinHash = await sha256(pin);
    if (!target.edit_pin_hash || pinHash !== target.edit_pin_hash) throw new Error("수정번호가 일치하지 않습니다.");
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals.filter((item) => item.id !== target.id)));
    localStorage.setItem(APPROVAL_RECORDS_KEY, JSON.stringify(records.filter((row) => row.proposal_id !== target.id)));
    const history = JSON.parse(localStorage.getItem(STATUS_HISTORY_KEY) || "[]").filter((row) => row.proposal_id !== target.id);
    localStorage.setItem(STATUS_HISTORY_KEY, JSON.stringify(history));
    return { proposal_no: proposalNo };
  }

  async deleteProposal(id) {
    const admin = await this.getAdminSession();
    if (!admin) throw new Error("관리자 로그인이 필요합니다.");
    const proposals = await this.getProposals();
    const target = proposals.find((item) => item.id === id);
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals.filter((item) => item.id !== id)));
    if (target) {
      const audits = JSON.parse(localStorage.getItem(AUDIT_KEY) || "[]");
      audits.push({ id: Date.now(), proposal_id:id, proposal_no:target.proposal_no, action:"DELETE", field_name:"__deleted__", old_value:target, new_value:null, actor_name:admin.displayName||admin.email, created_at:new Date().toISOString() });
      localStorage.setItem(AUDIT_KEY, JSON.stringify(audits));
    }
  }

  async importEmployees(rows) {
    if (!(await this.getAdminSession())) throw new Error("관리자 로그인이 필요합니다.");
    const current = JSON.parse(localStorage.getItem(EMPLOYEE_KEY) || "[]");
    const normalized = normalizeEmployeeImportRows(rows);
    const saved = mergeEmployeeRoster(current, normalized);
    localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(saved));
    return {
      uploaded_count: normalized.length,
      active_count: saved.filter((row) => row.active !== false).length,
      deactivated_count: saved.filter((row) => row.active === false).length,
      inserted_count: Math.max(0, saved.length - current.length),
      updated_count: normalized.length,
    };
  }

  async getLatestAiAnalysis(proposalId) {
    const rows = JSON.parse(localStorage.getItem("proposal-system:v24:ai-analyses") || "[]");
    return rows.filter((row) => row.proposal_id === proposalId && row.analysis_status === "completed").sort((a,b) => String(b.completed_at).localeCompare(String(a.completed_at)))[0] || null;
  }

  async runAiEffectAnalysis(proposalId) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 AI 효과분석을 실행할 수 있습니다.");
    const proposal = (await this.getProposals()).find((row) => row.id === proposalId);
    if (!proposal) throw new Error("제안을 찾지 못했습니다.");
    const rows = JSON.parse(localStorage.getItem("proposal-system:v24:ai-analyses") || "[]");
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(), proposal_id: proposalId, proposal_no: proposal.proposal_no,
      analysis_status: "completed", model_name: "demo-ai", requested_by_name: admin.displayName,
      requested_at: now, completed_at: now, ai_effect_amount: null, confidence: "낮음", source_changed: false,
      result: { effect_types:["기타"], summary:"데모 모드 AI 분석 예시입니다.", amount_calculable:false,
        calculation_basis:[], quantitative_effects:[], qualitative_effects:[proposal.expected_effect || "기대효과 확인 필요"],
        before_photo_findings:[], after_photo_findings:[], additional_info_needed:["실제 Supabase 모드에서 OpenAI 분석을 실행하세요."], confidence:"낮음", cautions:["데모 결과는 실제 AI 호출 결과가 아닙니다."] }
    };
    rows.push(row); localStorage.setItem("proposal-system:v24:ai-analyses", JSON.stringify(rows)); return row;
  }

  async getAiAnalysisSummaries(ids = []) {
    const selected = new Set(ids.map(String));
    const rows = JSON.parse(localStorage.getItem("proposal-system:v24:ai-analyses") || "[]").filter((row) => selected.has(String(row.proposal_id)) && row.analysis_status === "completed");
    const latest = new Map(); for (const row of rows.sort((a,b)=>String(a.completed_at).localeCompare(String(b.completed_at)))) latest.set(String(row.proposal_id), row);
    return [...latest.values()].map((row) => ({ proposal_id:row.proposal_id, ai_effect_amount:row.ai_effect_amount, confidence:row.confidence, effect_types:row.result?.effect_types || [] }));
  }

  async getStatusHistory(proposalId) {
    return JSON.parse(localStorage.getItem(STATUS_HISTORY_KEY) || "[]")
      .filter((row) => row.proposal_id === proposalId)
      .sort((a, b) => String(a.happened_at).localeCompare(String(b.happened_at)));
  }

  async getWorkflowSummaries(ids) {
    const selected=new Set(ids),steps=await this.getApprovalSteps(),rows=await this.getProposals();
    const allRecords=JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY)||"[]");
    return rows.filter(p=>selected.has(p.id)).map(p=>{
      const records=allRecords.filter(r=>r.proposal_id===p.id).map(r=>({...r,role_name:steps.find(s=>String(s.id)===String(r.step_id))?.role_name||'',step_order:steps.find(s=>String(s.id)===String(r.step_id))?.step_order}));
      const pending=records.filter(r=>r.status==='대기'&&r.actionable_at).sort((a,b)=>a.step_order-b.step_order)[0];
      const ceo=records.find(r=>r.role_name==='대표이사');
      let stage_key='check',current_stage='저장된 데모 기록 확인',next_action='실제 연결에서 현재 담당자와 처리 가능 여부 확인';
      if(p.payment_status==='완료'){stage_key='paid';current_stage='지급 완료';}
      else if(ceo?.status==='승인'){stage_key='approved';current_stage='대표이사 승인 완료';}
      else if(records.some(r=>r.status==='반려')){stage_key='rejected';current_stage='반려·보완';}
      else if(p.ceo_submission_status==='상신완료'&&ceo?.status==='대기'){stage_key='ceo';current_stage='대표이사 결재 대기';}
      else if(pending){current_stage=`${pending.role_name} 결재 대기`;stage_key=pending.role_name==='부서장'?'team':'executive';}
      else if(p.second_evaluation_completed_at||p.legacy_score_registered_at){stage_key='submission';current_stage='심사결과 저장됨';}
      return {proposal_id:p.id,stage_key,current_stage,current_role:pending?.role_name||null,assignee_name:pending?.assigned_name||null,
        actionable_at:pending?.actionable_at||null,pending_days:pending?.actionable_at?Math.max(0,Math.floor((Date.now()-Date.parse(pending.actionable_at))/86400000)):null,
        next_action,legacy_direct:p.legacy_ceo_direct===true,records};
    });
  }

  async getProposalHistory(id,{limit=50,cursor=null}={}) {
    if(!(await this.getAdminSession())?.isSystemAdmin)throw new Error('시스템 관리자만 조회할 수 있습니다.');
    const rows=(await this.getStatusHistory(id)).map(r=>({...r,id:`status:${r.id}`,category:'status'})).reverse();
    const start=cursor==null?0:rows.findIndex(r=>r.id===cursor)+1;
    if(cursor!=null&&start===0)throw new Error('이력 조회 위치를 확인하지 못했습니다. 다시 조회하세요.');
    const items=rows.slice(start,start+Math.min(100,Math.max(1,limit)));
    return {items,next_cursor:start+items.length<rows.length?items.at(-1).id:null};
  }

  async approveTeamEvaluation() {
    throw new Error('평가·승인 동시 저장은 실제 서버 연결에서 지원합니다. 현재는 데모 모드입니다.');
  }

  async recallCeoSubmissions() {
    throw new Error('상신 회수는 실제 서버 연결에서 지원합니다. 현재는 데모 모드입니다.');
  }

  async getDepartmentGoals(year = "") {
    const rows = JSON.parse(localStorage.getItem(GOAL_KEY) || "[]");
    return year && year !== "all" ? rows.filter((row) => String(row.year) === String(year)) : rows;
  }

  async saveDepartmentGoal(goal) {
    if (!(await this.getAdminSession())) throw new Error("관리자 로그인이 필요합니다.");
    const rows = JSON.parse(localStorage.getItem(GOAL_KEY) || "[]");
    const normalized = { ...goal, year: Number(goal.year), annual_goal: Math.max(0, Number(goal.annual_goal || 0)) };
    const index = rows.findIndex((row) => Number(row.year) === normalized.year && row.department === normalized.department);
    if (index >= 0) rows[index] = { ...rows[index], ...normalized, updated_at: new Date().toISOString() };
    else rows.push({ id: Date.now(), ...normalized, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    localStorage.setItem(GOAL_KEY, JSON.stringify(rows));
    return normalized;
  }

  async getApproverAssignments(includeInactive = true) {
    const rows = JSON.parse(localStorage.getItem(APPROVAL_ASSIGNMENTS_KEY) || "[]");
    return rows.filter((row) => includeInactive || row.active !== false);
  }

  async linkApproverAccount({ email, display_name, step_id, department = "" }) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 결재자를 연결할 수 있습니다.");
    const step = (await this.getApprovalSteps(true)).find((row) => String(row.id) === String(step_id));
    if (step?.auto_author) throw new Error("담당 자동작성 단계는 결재자 계정 연결이 필요하지 않습니다.");
    const rows = JSON.parse(localStorage.getItem(APPROVAL_ASSIGNMENTS_KEY) || "[]");
    const scope = String(department || "").trim();
    const index = rows.findIndex((row) => String(row.step_id) === String(step_id) && String(row.department || "") === scope);
    const next = {
      id: index >= 0 ? rows[index].id : Date.now(), step_id: Number(step_id), user_id: `demo:${email}`,
      email: String(email || "").trim().toLowerCase(), display_name: String(display_name || "").trim(),
      department: scope || null, active: true, updated_at: new Date().toISOString(),
    };
    if (index >= 0) rows[index] = { ...rows[index], ...next }; else rows.push({ ...next, created_at: new Date().toISOString() });
    localStorage.setItem(APPROVAL_ASSIGNMENTS_KEY, JSON.stringify(rows));
    return next;
  }

  async deleteApproverAssignment(id) {
    const admin = await this.getAdminSession();
    if (!admin?.isSystemAdmin) throw new Error("시스템 관리자만 결재자 배정을 해제할 수 있습니다.");
    const rows = JSON.parse(localStorage.getItem(APPROVAL_ASSIGNMENTS_KEY) || "[]");
    localStorage.setItem(APPROVAL_ASSIGNMENTS_KEY, JSON.stringify(rows.filter((row) => String(row.id) !== String(id))));
  }

  async getMyApprovalInbox() {
    const session = await this.getAdminSession();
    if (!session) throw new Error("로그인이 필요합니다.");
    const proposals = await this.getProposals();
    const steps = await this.getApprovalSteps();
    const allRecords = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    const assignments = session.assignments || [];
    const result = [];
    for (const proposal of proposals) {
      const records = allRecords.filter((row) => row.proposal_id === proposal.id);
      const permission = resolveApprovalPermission(proposal, steps, records, assignments);
      if (!permission.assigned) continue;
      if (permission.step?.role_name === "대표이사" && proposal.ceo_submission_status !== "상신완료") continue;
      result.push({
        proposal_id: proposal.id, proposal_no: proposal.proposal_no, title: proposal.title, department: proposal.department,
        proposer_name: proposal.proposer_name, received_date: proposal.received_date, step_id: permission.step.id,
        step_order: permission.step.step_order, role_name: permission.step.role_name, approval_status: permission.record?.status || "대기",
        can_act: permission.canAct, block_reason: permission.reason,
        actionable_at: permission.record?.actionable_at || null,
        pending_days: permission.record?.actionable_at ? Math.max(0, Math.floor((Date.now() - new Date(permission.record.actionable_at).getTime()) / 86400000)) : 0,
        overdue_level: permission.record?.actionable_at ? (Math.floor((Date.now() - new Date(permission.record.actionable_at).getTime()) / 86400000) >= 7 ? 7 : Math.floor((Date.now() - new Date(permission.record.actionable_at).getTime()) / 86400000) >= 3 ? 3 : Math.floor((Date.now() - new Date(permission.record.actionable_at).getTime()) / 86400000) >= 1 ? 1 : 0) : 0,
      });
    }
    return result;
  }

  async getApprovalSteps(includeInactive = false) {
    const rows = JSON.parse(localStorage.getItem(APPROVAL_STEPS_KEY) || "[]");
    return rows.filter((row) => includeInactive || row.active !== false).sort((a, b) => a.step_order - b.step_order);
  }

  async saveApprovalStep(step) {
    if (!(await this.getAdminSession())) throw new Error("관리자 로그인이 필요합니다.");
    const rows = JSON.parse(localStorage.getItem(APPROVAL_STEPS_KEY) || "[]");
    const normalized = { ...step, step_order: Number(step.step_order), active: step.active !== false };
    const index = rows.findIndex((row) => String(row.id) === String(normalized.id) || Number(row.step_order) === normalized.step_order);
    if (index >= 0) rows[index] = { ...rows[index], ...normalized };
    else rows.push({ ...normalized, id: Date.now() });
    localStorage.setItem(APPROVAL_STEPS_KEY, JSON.stringify(rows));
    return normalized;
  }

  async getReviewApprovalContext(proposalId) {
    const admin=await this.getAdminSession();
    if(admin?.isSystemAdmin!==true)throw new Error('시스템 관리자만 결재검증 자료를 조회할 수 있습니다.');
    const p=(await this.getProposals()).find(row=>String(row.id)===String(proposalId));
    if(!p)throw new Error('제안을 찾지 못했습니다.');
    return buildLocalReviewContext(p,await this.getApprovalSteps(true),await this.getApprovalRecords(proposalId));
  }

  async getApprovalRecords(proposalId) {
    return JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]").filter((row) => row.proposal_id === proposalId);
  }

  async actApproval(proposalId, stepId, status, comment = "") {
    const session = await this.getAdminSession();
    if (!session) throw new Error("로그인이 필요합니다.");
    const proposals = await this.getProposals();
    const proposal = proposals.find((row) => row.id === proposalId);
    if (!proposal) throw new Error("제안을 찾지 못했습니다.");
    const steps = await this.getApprovalSteps();
    const rows = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    let row = rows.find((item) => item.proposal_id === proposalId && String(item.step_id) === String(stepId));
    if (!row) { row = { id: Date.now(), proposal_id: proposalId, step_id: Number(stepId), status: "대기" }; rows.push(row); }
    const proposalRecords = rows.filter((item) => item.proposal_id === proposalId);
    const permission = resolveApprovalPermission(proposal, steps, proposalRecords, session.assignments || []);
    if (!permission.canAct || String(permission.step?.id) !== String(stepId)) throw new Error(permission.reason || "본인 결재단계만 처리할 수 있습니다.");
    if(!["승인","반려"].includes(status))throw new Error("승인 또는 반려를 선택하세요.");
    if(proposal.legacy_ceo_direct&&status==="반려"&&String(comment).trim().length<2)throw new Error("반려 사유를 입력하세요.");
    const now = new Date().toISOString();
    Object.assign(row, { status, comment, approved_by:permission.assignment.user_id, actionable_at:null, assigned_name: permission.assignment.display_name, approver_name: permission.assignment.display_name, acted_at: now, updated_at: now });
    if (permission.step?.role_name === "대표이사") {
      proposal.ceo_submission_status = status === "승인" ? "승인완료" : "반려";
      localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    } else if (status === "승인") {
      const nextStep = steps.filter((step) => step.active !== false && step.auto_author !== true && Number(step.step_order) > Number(permission.step.step_order)).sort((a,b)=>Number(a.step_order)-Number(b.step_order))[0];
      const nextRecord = nextStep ? rows.find((item) => item.proposal_id === proposalId && String(item.step_id) === String(nextStep.id)) : null;
      if (nextRecord && nextRecord.status === "대기" && nextStep?.role_name !== "대표이사" && !nextRecord.actionable_at) nextRecord.actionable_at = now;
    }
    localStorage.setItem(APPROVAL_RECORDS_KEY, JSON.stringify(rows));
    return row;
  }

  async getCeoSubmissionCandidates() {
    const session = await this.getAdminSession();
    if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 조회할 수 있습니다.");
    const proposals = await this.getProposals();
    const steps = await this.getApprovalSteps();
    const records = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    const execStep = steps.find((step) => step.role_name === "해당부서 임원");
    const ceoStep = steps.find((step) => step.role_name === "대표이사");
    return proposals.filter((proposal) => {
      const exec = records.find((r) => r.proposal_id === proposal.id && String(r.step_id) === String(execStep?.id));
      const ceo = records.find((r) => r.proposal_id === proposal.id && String(r.step_id) === String(ceoStep?.id));
      if(hasLegacyScore(proposal) && legacyScoreDecision(proposal,buildLocalReviewContext(proposal,steps,records.filter(r=>r.proposal_id===proposal.id)),true).allowed && proposal.status==="심사완료")return true;
      return !!proposal.second_evaluation_completed_at && proposal.payment_status!=="완료" && !records.some(r=>r.proposal_id===proposal.id&&r.status==="반려") && proposal.approval_required === true && proposal.status === "심사완료" && proposal.review_result !== "미심사"
        && proposal.ceo_submission_status !== "상신완료" && proposal.ceo_submission_status !== "승인완료"
        && exec?.status === "승인" && ceo?.status === "대기";
    }).map((proposal) => ({
      proposal_id: proposal.id, proposal_no: proposal.proposal_no, title: proposal.title, proposer_name: proposal.proposer_name,
      department: proposal.department, received_date: proposal.received_date, review_result: proposal.review_result, score: proposal.score,
      award_amount: proposal.award_amount, proposer_effect_amount: proposal.proposer_effect_amount, effect_amount: proposal.effect_amount,
      legacy_direct:hasLegacyScore(proposal)&&proposal.approval_required===false, updated_at:proposal.updated_at,
      executive_approved_at: records.find((r) => r.proposal_id === proposal.id && String(r.step_id) === String(execStep?.id))?.acted_at || null,
    }));
  }

  async submitProposalsToCeo(ids = [], expected = {}) {
    const session = await this.getAdminSession();
    if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 대표이사 일괄상신을 할 수 있습니다.");
    const selected = [...new Set(ids.filter(Boolean))];
    if (!selected.length) throw new Error("상신할 제안을 선택하세요.");
    const candidates = await this.getCeoSubmissionCandidates();
    if (selected.some((id) => !candidates.some((row) => row.proposal_id === id))) throw new Error("상신 조건을 충족하지 않는 제안이 있습니다.");
    const proposals = await this.getProposals();
    for(const p of proposals.filter(row=>selected.includes(row.id))) {
      if(hasLegacyScore(p) && (!expected[p.id]||Date.parse(expected[p.id])!==Date.parse(p.updated_at)))throw new Error("상신 목록이 변경되었습니다. 다시 조회하세요.");
      const preview=reviewAwardPreview(p,"score",p.review_result,hasLegacyScore(p)?p.score:p.second_evaluation_total);
      const ordinary=hasLegacyScore(p)?preview:reviewAwardPreview(p,p.third_review_mode||"score",p.review_result,p.second_evaluation_total);
      if(!ordinary.ready||Number(p.award_amount)!==ordinary.award.amount)throw new Error(`${p.proposal_no}: 저장 포상금과 기준금액이 다릅니다. 3차 화면에서 확인 후 다시 저장하세요.`);
    }
    const records = JSON.parse(localStorage.getItem(APPROVAL_RECORDS_KEY) || "[]");
    const steps = await this.getApprovalSteps();
    const ceoStep = steps.find((step) => step.role_name === "대표이사");
    const assignments = await this.getApproverAssignments(false);
    const ceoAssignment = assignments.find((a) => String(a.step_id) === String(ceoStep?.id) && !a.department);
    if (!ceoAssignment?.user_id || !ceoAssignment?.email) throw new Error("대표이사 결재자 계정이 지정되지 않았습니다.");
    const batchId = crypto.randomUUID();
    const now = new Date().toISOString();
    for (const proposal of proposals) {
      if (!selected.includes(proposal.id)) continue;
      Object.assign(proposal, { ceo_submission_status: "상신완료", ceo_submitted_at: now, ceo_submitted_by_name: session.displayName || session.email, ceo_batch_id: batchId });
      if(hasLegacyScore(proposal))proposal.legacy_ceo_direct=true;
      let rec = records.find((r) => r.proposal_id === proposal.id && String(r.step_id) === String(ceoStep?.id));
      if(!rec && hasLegacyScore(proposal)){rec={id:crypto.randomUUID(),proposal_id:proposal.id,step_id:ceoStep.id,status:"대기",created_at:now};records.push(rec);}
      if (rec) Object.assign(rec, { assigned_name: ceoAssignment.display_name, assigned_user_id: ceoAssignment.user_id, actionable_at: now, updated_at: now });
    }
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposals));
    localStorage.setItem(APPROVAL_RECORDS_KEY, JSON.stringify(records));
    return { batch_id: batchId, submitted_count: selected.length };
  }

  async batchApproveCeo(ids = []) {
    const selected = [...new Set(ids.filter(Boolean))];
    if (!selected.length) throw new Error("승인할 제안을 선택하세요.");
    const rows = await this.getMyApprovalInbox();
    const targets = rows.filter((row) => selected.includes(row.proposal_id) && row.role_name === "대표이사" && row.can_act);
    for (const row of targets) await this.actApproval(row.proposal_id, row.step_id, "승인", "대표이사 일괄승인");
    return { approved_count: targets.length };
  }

  async getApprovalOverdueSummary() {
    const rows = await this.getMyApprovalInbox();
    const actionable = rows.filter((row) => row.can_act && row.approval_status === "대기");
    return { pending_total: actionable.length, overdue_1: actionable.filter(r=>Number(r.pending_days)>=1).length, overdue_3: actionable.filter(r=>Number(r.pending_days)>=3).length, overdue_7: actionable.filter(r=>Number(r.pending_days)>=7).length };
  }

  async getNotificationLogs(limit = 100) {
    return JSON.parse(localStorage.getItem(NOTIFICATION_LOG_KEY) || "[]").slice(-limit).reverse();
  }

  async retryNotification(id) {
    const rows = JSON.parse(localStorage.getItem(NOTIFICATION_LOG_KEY) || "[]");
    const row = rows.find((item) => String(item.id) === String(id));
    if (row) Object.assign(row, { status: "pending", last_error: null, available_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    localStorage.setItem(NOTIFICATION_LOG_KEY, JSON.stringify(rows));
    return row;
  }

  async getAuditLogs(limit = 200, proposalId = "") {
    const rows = JSON.parse(localStorage.getItem(AUDIT_KEY) || "[]");
    return rows.filter((row) => !proposalId || row.proposal_id === proposalId).slice(-limit).reverse();
  }

  async resetDemo() {
    localStorage.setItem(PROPOSAL_KEY, JSON.stringify(SEED_PROPOSALS));
    localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(SEED_EMPLOYEES));
    localStorage.setItem(GOAL_KEY, "[]");
    localStorage.setItem(STATUS_HISTORY_KEY, "[]");
    localStorage.setItem(APPROVAL_STEPS_KEY, JSON.stringify(DEFAULT_APPROVAL_STEPS));
    localStorage.setItem(APPROVAL_RECORDS_KEY, "[]");
    localStorage.setItem(AUDIT_KEY, "[]");
    localStorage.setItem(APPROVAL_ASSIGNMENTS_KEY, "[]");
    localStorage.setItem(NOTIFICATION_LOG_KEY, "[]");
    sessionStorage.removeItem(ADMIN_KEY);
  }
}

class SupabaseStore {
  constructor(config) {
    this.config = config;
    if (!window.supabase?.createClient) {
      throw new Error("Supabase 라이브러리를 불러오지 못했습니다.");
    }
    this.client = window.supabase.createClient(
      config.supabaseUrl,
      config.supabaseAnonKey,
    );
  }

  get mode() {
    return "supabase";
  }

  async getProposals() {
    const data=await fetchAllPages((from,to)=>this.client.rpc("get_public_proposals_v258",{}, {count:"exact"}).range(from,to));
    return data.map(normalizeProposal);
  }

  async getEmployees() {
    const { data, error } = await this.client
      .from("employees")
      .select("id,name,department,employee_no,active")
      .eq("active", true)
      .order("department")
      .order("name");
    if (error) throw error;
    return data || [];
  }

  async getApprovalDepartments() {
    const { data, error } = await this.client.rpc("list_approval_departments_v2313");
    if (error) throw error;
    return (data || []).map((row) => String(row.name || "").trim()).filter(Boolean);
  }

  async uploadImages(files, section) {
    const uploaded = [];
    const submissionId = crypto.randomUUID();

    for (const [index, file] of Array.from(files ?? []).entries()) {
      if (file.size > 5 * 1024 * 1024) {
        throw new Error(`${file.name}: 파일당 5MB 이하만 등록할 수 있습니다.`);
      }
      const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const path = `submissions/${submissionId}/${section}-${index + 1}.${extension}`;
      const { error } = await this.client.storage
        .from(this.config.storageBucket)
        .upload(path, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type,
        });
      if (error) throw error;
      const { data } = this.client.storage
        .from(this.config.storageBucket)
        .getPublicUrl(path);
      uploaded.push({ url: data.publicUrl, name: file.name, path });
    }

    return uploaded;
  }

  async createProposal(payload, beforeFiles, afterFiles, {requestId=crypto.randomUUID()}={}) {
    const implementation = normalizeImplementationDetails(
      payload.implementation_status,
      payload.implemented_date,
    );
    const [beforeImages, afterImages] = await Promise.all([
      uploadProposalImages(this.client,this.config.storageBucket,beforeFiles,"before",{requestId}),
      uploadProposalImages(this.client,this.config.storageBucket,afterFiles,"after",{requestId}),
    ]);

    const body = { ...payload, ...implementation, before_images: beforeImages, after_images: afterImages };
    delete body.edit_pin;

    const { data, error } = await this.client.rpc("v2917_create_proposal", {
      p_request_id: requestId,
      p_payload: body,
      p_edit_pin: payload.edit_pin,
    });
    if (error) throw error;
    if(!data?.proposal?.id||!data.proposal.proposal_no)throw new Error("접수번호를 확인하지 못했습니다. 같은 작성 내용으로 다시 확인하세요.");
    return data.proposal;
  }

  async updateProposalWithPin(proposalNo, pin, patch, beforeFiles, afterFiles, {expectedUpdatedAt}={}) {
    const implementation = normalizeImplementationDetails(
      patch.implementation_status,
      patch.implemented_date,
    );
    const [beforeImages, afterImages] = await Promise.all([
      beforeFiles?.length ? this.uploadImages(beforeFiles, "before-edit") : [],
      afterFiles?.length ? this.uploadImages(afterFiles, "after-edit") : [],
    ]);

    const payload = { ...patch, ...implementation };
    if (Array.isArray(patch.before_images) || beforeImages.length) {
      payload.before_images = mergeRetainedWithUploaded(patch.before_images, beforeImages);
    }
    if (Array.isArray(patch.after_images) || afterImages.length) {
      payload.after_images = mergeRetainedWithUploaded(patch.after_images, afterImages);
    }

    const { data, error } = await this.client.rpc("v2917_edit_proposal", {
      p_proposal_no: proposalNo,
      p_edit_pin: pin,
      p_payload: payload,
      p_expected_updated_at: expectedUpdatedAt,
    });
    if (error) throw error;
    if(!data?.proposal_no)throw new Error("수정 저장 결과를 확인하지 못했습니다. 제안을 다시 조회하세요.");
    return data;
  }

  async cleanupRemovedImages() {
    const { data: queued, error: queueError } = await this.client
      .from("proposal_image_cleanup")
      .select("id,image_path")
      .order("id")
      .limit(100);

    if (queueError) {
      if (queueError.code === "42P01") return 0;
      throw queueError;
    }
    if (!queued?.length) return 0;

    const paths = queued.map((row) => row.image_path).filter(Boolean);
    if (paths.length) {
      const { error: storageError } = await this.client.storage
        .from(this.config.storageBucket)
        .remove(paths);
      if (storageError) throw storageError;
    }

    const { error: deleteError } = await this.client
      .from("proposal_image_cleanup")
      .delete()
      .in("id", queued.map((row) => row.id));
    if (deleteError) throw deleteError;
    return paths.length;
  }

  async loginAdmin(email, password) {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;

    const [{ data: admin, error: adminError }, { data: assignments, error: assignmentError }] = await Promise.all([
      this.client.from("admins").select("user_id,display_name").eq("user_id", data.user.id).maybeSingle(),
      this.client.from("approval_assignments").select(OWN_APPROVAL_COLUMNS).eq("user_id", data.user.id).eq("active", true),
    ]);
    if (adminError) throw adminError;
    if (assignmentError && !admin) {
      await this.client.auth.signOut();
      throw new Error("V2.1 전자결재 SQL을 먼저 적용하거나 결재자 계정을 연결하세요.");
    }
    if (!admin && !(assignments || []).length) {
      await this.client.auth.signOut();
      throw new Error("관리자 또는 결재자 권한이 없는 계정입니다.");
    }
    if (admin) {
      try { await this.cleanupRemovedImages(); } catch (cleanupError) { console.warn("삭제 예약 사진 정리에 실패했습니다.", cleanupError); }
    }
    return {
      email: data.user.email, displayName: admin?.display_name || assignments?.[0]?.display_name || data.user.email,
      isSystemAdmin: Boolean(admin), assignments: assignments || [],
    };
  }

  async logoutAdmin() {
    const { error } = await this.client.auth.signOut();
    if (error) throw error;
  }

  async getAdminSession() {
    const { data } = await this.client.auth.getSession();
    if (!data.session) return null;
    const user = data.session.user;
    const [{ data: admin }, { data: assignments, error: assignmentError }] = await Promise.all([
      this.client.from("admins").select("display_name").eq("user_id", user.id).maybeSingle(),
      this.client.from("approval_assignments").select(OWN_APPROVAL_COLUMNS).eq("user_id", user.id).eq("active", true),
    ]);
    if (!admin && assignmentError) return null;
    if (!admin && !(assignments || []).length) return null;
    return {
      email: user.email, displayName: admin?.display_name || assignments?.[0]?.display_name || user.email,
      isSystemAdmin: Boolean(admin), assignments: assignments || [],
    };
  }

  async changeOwnPassword(currentPassword, newPassword) {
    const { data: sessionData } = await this.client.auth.getSession();
    const email = sessionData.session?.user?.email;
    if (!email) throw new Error("로그인 세션이 없습니다. 다시 로그인해 주세요.");

    const { error: verifyError } = await this.client.auth.signInWithPassword({ email, password: currentPassword });
    if (verifyError) throw new Error("현재 비밀번호가 올바르지 않습니다.");

    const { error } = await this.client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return true;
  }

  async getAdminScoreStatus(id) {
    const {data,error}=await this.client.rpc("v281_admin_score_status",{p_proposal_id:id});
    if(error) throw error;
    if (!data || data.id!==id) throw new Error("점수 조회 결과가 일치하지 않습니다.");
    return data;
  }

  async saveAdminScoreCorrection(id, first, team, reason, expectedUpdatedAt) {
    const checked=validateAdminScoreCorrection(first,team,reason);
    const {data,error}=await this.client.rpc("v281_admin_score_save",{
      p_proposal_id:id,p_first:first,p_team:team,p_reason:checked.reason,
      p_expected_updated_at:expectedUpdatedAt??null,
    });
    if(error) throw error;
    if(!data?.saved || data.proposal_id!==id || Number(data.first_total)!==checked.firstTotal ||
        Number(data.team_total)!==checked.teamTotal)
      throw new Error("서버 점수 저장 응답이 일치하지 않습니다. 중복 저장하지 말고 확인해 주세요.");
    return data;
  }

  async getQ26043ExceptionStatus() {
    const {data,error}=await this.client.rpc("v280_q26043_status");
    if (error) throw error;
    if (!data || data.proposal_no!==ONE_OFF_NUMBER) throw new Error("Q26-043 조회 결과가 올바르지 않습니다.");
    return data;
  }

  async saveQ26043Exception(first, team, reason, expectedUpdatedAt) {
    const checked=validateOneOffEvaluation(first,team,reason);
    const {data,error}=await this.client.rpc("v280_q26043_save",{
      p_first:first,p_team:team,p_reason:checked.reason,p_expected_updated_at:expectedUpdatedAt??null,
    });
    if (error) throw error;
    if (!data?.saved || data.proposal_no!==ONE_OFF_NUMBER ||
        Number(data.first_total)!==checked.firstTotal || Number(data.team_total)!==checked.teamTotal)
      throw new Error("저장 응답을 확인하지 못했습니다. 중복 저장하지 말고 재조회하세요.");
    return data;
  }

  async getLegacyScoreStatus(id) {
    const {data,error}=await this.client.rpc("v295_get_legacy_score_status",{p_proposal_id:id});
    if(error)throw error;if(!data?.proposal||typeof data.allowed!=="boolean")throw new Error("기존 심사점수 조회 응답을 확인하지 못했습니다.");return data;
  }
  async saveLegacyScore(id,input,committee=null) {
    const c=validateLegacyScoreInput(input);
    const {data,error}=committee?await this.client.rpc("v2922_save_review_with_committee",{p_proposal_id:id,p_kind:"legacy",p_review_input:{score:c.score,result:c.result,basis:c.basis,reason:c.reason,expected_updated_at:c.expectedUpdatedAt},p_member_ids:committee.memberIds,p_expected_revision:committee.revision,p_expected_review_token:committee.reviewToken}):await this.client.rpc("v295_save_legacy_score",{p_proposal_id:id,p_score:c.score,p_result:c.result,p_basis:c.basis,p_reason:c.reason,p_expected_updated_at:c.expectedUpdatedAt});
    if(!error&&committee&&(data?.committee?.state!=="confirmed"||data?.committee?.revision!==committee.revision+1))throw new Error("저장 결과를 재조회하세요. 중복 저장하지 마세요.");
    if(error)throw error;if(!data?.proposal)throw new Error("기존 심사점수 저장 결과를 확인하지 못했습니다.");return data;
  }

  async getPaidLegacyStatus(id) {
    const {data,error}=await this.client.rpc("v294_get_paid_legacy_status",{p_proposal_id:id});
    if(error)throw new Error(`과거 결과 정정 정보를 불러오지 못했습니다. V2.9.4 SQL 적용 상태를 확인하세요. ${error.message||error}`);
    if(!data?.proposal || data.proposal.id!==id || typeof data.allowed!=="boolean" || !Array.isArray(data.history))throw new Error("정정 정보 응답을 확인하지 못했습니다.");
    return {...data,proposal:normalizeProposal(data.proposal)};
  }

  async savePaidLegacyResult(id,input) {
    const checked=validatePaidLegacyInput(input);
    const {data,error}=await this.client.rpc("v294_save_paid_legacy_result",{
      p_proposal_id:id,p_result:checked.review_result,p_comment:checked.review_comment,p_reason:checked.reason,
      p_expected_updated_at:checked.expectedUpdatedAt,p_preserve_payment:checked.preservePayment});
    if(error)throw error;
    if(!data?.proposal || data.proposal.id!==id || data.history_id==null || data.proposal.review_result!==checked.review_result || data.proposal.payment_status!=="완료")
      throw new Error("저장 응답을 확인하지 못했습니다. 반복 저장하지 말고 다시 조회하세요.");
    return {...data,proposal:normalizeProposal(data.proposal)};
  }

  async getAdminContent(id) {
    const { data, error } = await this.client.rpc("v274_get_admin_content", { p_proposal_id:id });
    if (error) throw error;
    if (!data?.id) throw new Error("제안 내용을 불러오지 못했습니다.");
    return normalizeProposal(data);
  }

  async getAdminContentHistory(id) {
    const { data, error } = await this.client.rpc("v274_get_admin_content_history", { p_proposal_id:id });
    if (error) throw error;
    return data || [];
  }

  async adminUpdateContent(id, patch, reason, expectedUpdatedAt) {
    const input = validateAdminContentPatch(patch, reason);
    const { data, error } = await this.client.rpc("v274_admin_update_proposal_content", {
      p_proposal_id:id, p_patch:input.patch, p_reason:input.reason, p_expected_updated_at:expectedUpdatedAt ?? null,
    });
    if (error) throw error;
    if (!data?.proposal?.id || !data?.history_id) throw new Error("저장 응답을 확인하지 못했습니다. 중복 저장하지 말고 다시 조회하세요.");
    return { ...data, proposal:normalizeProposal(data.proposal) };
  }

  async adminUpdateProposal(id, patch) {
    const { data, error } = await this.client.rpc("admin_update_proposal_review_v2316", {
      p_proposal_id: id,
      p_patch: patch,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error("심사 저장 결과를 확인하지 못했습니다.");
    return normalizeProposal(row);
  }

  async saveFirstEvaluation(id, evaluation) {
    const { data, error } = await this.client.rpc("admin_save_first_evaluation_v251", {
      p_proposal_id: id,
      p_evaluation: evaluation,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error("1차 평가 저장 결과를 확인하지 못했습니다.");
    return normalizeProposal(row);
  }

  async saveTeamLeaderEvaluation(id, evaluation) {
    const { data, error } = await this.client.rpc("save_team_leader_evaluation_v258", {
      p_proposal_id: id,
      p_evaluation: evaluation,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error("2차 팀장평가 저장 결과를 확인하지 못했습니다.");
    return normalizeProposal(row);
  }

  async saveSecondEvaluation(id, evaluation, reviewPatch, options = {}) {
    validateThirdReview(evaluation, reviewPatch, options);
    const committee=options.committee;
    const { data, error } = committee?await this.client.rpc("v2922_save_review_with_committee",{p_proposal_id:id,p_kind:"third",p_review_input:{mode:options.mode||"score",evaluation,patch:reviewPatch,expected_updated_at:options.expectedUpdatedAt,reason:options.reason},p_member_ids:committee.memberIds,p_expected_revision:committee.revision,p_expected_review_token:committee.reviewToken}):await this.client.rpc("v291_save_third_review", {
      p_mode:options.mode||"score",
      p_proposal_id:id,p_evaluation:evaluation,p_review_patch:reviewPatch,
      p_expected_updated_at:options.expectedUpdatedAt,p_reason:options.reason,
    });
    if (error) throw error;
    if(committee&&(data?.committee?.state!=="confirmed"||data?.committee?.revision!==committee.revision+1))throw new Error("심사·위원 저장 결과를 재조회하세요. 중복 저장하지 마세요.");
    if (!data?.proposal) throw new Error("3차 평가 저장 응답을 확인하지 못했습니다. 다시 저장하지 말고 재조회하세요.");
    return normalizeProposal(data.proposal);
  }

  async deleteProposalWithPin(proposalNo, pin) {
    const { data, error } = await this.client.rpc("delete_proposal_with_pin_v256", {
      p_proposal_no: proposalNo,
      p_edit_pin: pin,
    });
    if (error) throw error;
    const result = Array.isArray(data) ? (data[0] || {}) : (data || {});
    const imagePaths = collectProposalImagePaths({
      before_images: Array.isArray(result.before_images) ? result.before_images : [],
      after_images: Array.isArray(result.after_images) ? result.after_images : [],
    }, this.config.storageBucket);
    if (imagePaths.length) {
      const { error: storageError } = await this.client.storage.from(this.config.storageBucket).remove(imagePaths);
      if (storageError) console.warn("삭제된 제안의 첨부사진 정리에 실패했습니다.", storageError);
    }
    return result;
  }

  async deleteProposal(id) {
    return deleteProposalAndImages(
      this.client,
      this.config.storageBucket,
      id,
    );
  }

  async getLatestAiAnalysis(proposalId) {
    const { data, error } = await this.client.rpc("get_latest_proposal_ai_analysis_v24", { p_proposal_id: proposalId });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || null) : (data || null);
  }

  async runAiEffectAnalysis(proposalId) {
    const session = await this.getAdminSession();
    if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 AI 효과분석을 실행할 수 있습니다.");
    const { data, error } = await this.client.functions.invoke("analyze-proposal-effect", { body: { proposal_id: proposalId } });
    if (error) {
      let detail = "";
      try { detail = (await error.context?.json())?.error || ""; } catch (_) { /* 응답 본문이 JSON이 아닐 수 있음 */ }
      throw new Error(detail || error.message || "AI 효과분석 호출에 실패했습니다.");
    }
    if (data?.error) throw new Error(data.error);
    return data?.analysis || data;
  }

  async getAiAnalysisSummaries(ids = []) {
    const proposalIds = [...new Set(ids.filter(Boolean))];
    if (!proposalIds.length) return [];
    const { data, error } = await this.client.rpc("list_proposal_ai_analysis_summaries_v24", { p_proposal_ids: proposalIds });
    if (error) throw error;
    return data || [];
  }

  async importEmployees(rows) {
    const normalized = normalizeEmployeeImportRows(rows);
    const { data, error } = await this.client.rpc("sync_employees_admin_v2311", {
      p_rows: normalized,
    });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }

  async getStatusHistory(proposalId) {
    const { data, error } = await this.client
      .from("proposal_status_history")
      .select("id,proposal_id,proposal_no,stage,detail,actor_name,happened_at")
      .eq("proposal_id", proposalId)
      .order("happened_at", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async getDepartmentGoals(year = "") {
    let query = this.client.from("department_goals").select("id,year,department,annual_goal,note,created_at,updated_at").order("year", { ascending: false }).order("department");
    if (year && year !== "all") query = query.eq("year", Number(year));
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async saveDepartmentGoal(goal) {
    const { data: sessionData } = await this.client.auth.getSession();
    const payload = {
      year: Number(goal.year), department: goal.department,
      annual_goal: Math.max(0, Number(goal.annual_goal || 0)),
      note: goal.note || null, created_by: sessionData.session?.user?.id || null,
    };
    const { data, error } = await this.client.from("department_goals")
      .upsert(payload, { onConflict: "year,department" }).select("id,year,department,annual_goal,note,created_at,updated_at").single();
    if (error) throw error;
    return data;
  }

  async getApproverAssignments(includeInactive = false) {
    if (!includeInactive) {
      const { data: rpcData, error: rpcError } = await this.client.rpc("list_approver_assignments_admin_v2311");
      if (!rpcError) return rpcData || [];
    }

    let query = this.client.from("approval_assignments")
      .select("id,step_id,user_id,email,display_name,department,active,created_at,updated_at")
      .order("updated_at", { ascending: false })
      .order("created_at", { ascending: false });
    if (!includeInactive) query = query.eq("active", true);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async linkApproverAccount({ email, display_name, step_id, department = "" }) {
    const session = await this.getAdminSession();
    if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 결재자를 연결할 수 있습니다.");
    const step = (await this.getApprovalSteps(true)).find((row) => String(row.id) === String(step_id));
    if (step?.auto_author) throw new Error("담당 자동작성 단계는 결재자 계정 연결이 필요하지 않습니다.");
    const { data, error } = await this.client.rpc("link_approver_by_email", {
      p_email: String(email || "").trim(), p_display_name: String(display_name || "").trim(),
      p_step_id: Number(step_id), p_department: String(department || "").trim() || null,
    });
    if (error) throw error;
    return data;
  }

  async deleteApproverAssignment(id) {
    const session = await this.getAdminSession();
    if (!session?.isSystemAdmin) throw new Error("시스템 관리자만 결재자 배정을 해제할 수 있습니다.");
    const { error } = await this.client.from("approval_assignments").delete().eq("id", id);
    if (error) throw error;
  }

  async getV272ApprovalHistory() {
    const { data, error } = await this.client.rpc("v272_my_approval_history");
    if (error) throw error;
    return data || [];
  }
  async saveV272ApprovedEvaluation(id, evaluation) {
    const { data, error } = await this.client.rpc("v272_save_approved_team_evaluation", { p_proposal_id:id, p_evaluation:evaluation });
    if (error) throw error;
    return data;
  }
  async resetV272Pin(id, pin) {
    const { data, error } = await this.client.rpc("v272_admin_reset_edit_pin", { p_proposal_id:id, p_new_pin:pin });
    if (error) throw error;
    return data;
  }

  async getMyApprovalInbox() {
    const { data, error } = await this.client.rpc("v295_get_my_approval_inbox");
    if (error) throw error;
    return data || [];
  }

  async getCeoSubmissionCandidates() {
    const { data, error } = await this.client.rpc("v295_list_ceo_submission_candidates");
    if (error) throw error;
    return data || [];
  }

  async submitProposalsToCeo(ids = [], expected = {}) {
    const { data, error } = await this.client.rpc("v295_submit_proposals_to_ceo", { p_proposal_ids: [...new Set(ids.filter(Boolean))], p_expected:expected });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }

  async batchApproveCeo(ids = []) {
    const { data, error } = await this.client.rpc("v295_batch_approve_ceo", { p_proposal_ids: [...new Set(ids.filter(Boolean))] });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }

  async getApprovalOverdueSummary() {
    const { data, error } = await this.client.rpc("get_approval_overdue_summary");
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }

  async getNotificationLogs(limit = 100) {
    const { data, error } = await this.client.from("proposal_notification_queue")
      .select("id,proposal_id,step_id,recipient_email,recipient_name,notification_type,status,attempts,available_at,sent_at,last_error,created_at,updated_at,digest_items,digest_sent_items,proposals(proposal_no,title),approval_steps(role_name)")
      .order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  }

  async retryNotification(id) {
    const { data, error } = await this.client.rpc("retry_proposal_notification", { p_notification_id: Number(id) });
    if (error) throw error;
    return data;
  }

  async getApprovalSteps(includeInactive = false) {
    let query = this.client.from("approval_steps").select("*").order("step_order");
    if (!includeInactive) query = query.eq("active", true);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async saveApprovalStep(step) {
    const payload = {
      ...(step.id ? { id: step.id } : {}),
      step_order: Number(step.step_order), role_name: step.role_name,
      description: step.description || null, active: step.active !== false,
    };
    const { data, error } = await this.client.from("approval_steps").upsert(payload).select().single();
    if (error) throw error;
    return data;
  }

  async getReviewApprovalContext(proposalId) {
    const {data,error}=await this.client.rpc("v293_get_review_context",{p_proposal_id:proposalId});
    if(error)throw new Error(`관리자 결재검증을 불러오지 못했습니다. V2.9.3 SQL 적용 상태를 확인하세요. ${error.message||error}`);
    if(!data || data.source!=="v293" || String(data.proposal_id)!==String(proposalId) ||
       !Array.isArray(data.records) || !Array.isArray(data.steps) || typeof data.legacy_eligible!=="boolean") {
      throw new Error("서버 결재검증 응답이 올바르지 않습니다. 공개 조회 결과로 대신 저장하지 않습니다.");
    }
    return data;
  }

  async getApprovalRecords(proposalId) {
    const { data, error } = await this.client.rpc("v295_approval_progress", {
      p_proposal_id: proposalId,
    });
    if (error) throw error;
    return data || [];
  }

  async actApproval(proposalId, stepId, status, comment = "") {
    const { data, error } = await this.client.rpc("v295_act_approval", {
      p_proposal_id: proposalId, p_step_id: Number(stepId), p_status: status, p_comment: comment || null,
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async approveTeamEvaluation(proposalId,stepId,evaluation,comment,expectedUpdatedAt) {
    const {data,error}=await this.client.rpc("v2917_approve_team",{p_proposal_id:proposalId,p_step_id:Number(stepId),p_evaluation:evaluation,p_comment:comment||null,p_expected_updated_at:expectedUpdatedAt});
    if(error)throw error;
    if(data?.proposal_id!==proposalId||data?.status!=="승인")throw new Error("팀장 평가와 승인 저장 결과를 확인하지 못했습니다. 다시 조회하세요.");
    return data;
  }

  async recallCeoSubmissions(ids,reason,expected) {
    const {data,error}=await this.client.rpc("v2917_recall_ceo",{p_proposal_ids:[...new Set(ids)],p_reason:String(reason||"").trim(),p_expected:expected});
    if(error)throw error;
    if(!Number.isInteger(data?.recalled_count)||!Array.isArray(data?.proposal_ids))throw new Error("상신 회수 결과를 확인하지 못했습니다. 다시 조회하세요.");
    return data;
  }

  async getWorkflowSummaries(ids) {
    const unique=[...new Set(ids.filter(Boolean))];if(!unique.length)return [];
    const result=[];
    for(let i=0;i<unique.length;i+=100){
      const {data,error}=await this.client.rpc("v2917_workflow_summary",{p_proposal_ids:unique.slice(i,i+100)});
      if(error)throw error;
      if(!Array.isArray(data))throw new Error("담당자·진행현황 응답을 확인하지 못했습니다.");
      result.push(...data);
    }
    return result;
  }

  async getProposalHistory(id,{limit=50,cursor=null}={}) {
    const {data,error}=await this.client.rpc("v2917_proposal_history",{p_proposal_id:id,p_limit:limit,p_cursor:cursor});
    if(error)throw error;
    if(!Array.isArray(data?.items))throw new Error("변경이력을 확인하지 못했습니다.");
    return data;
  }

  async getAuditLogs(limit = 200, proposalId = "") {
    let query = this.client.from("proposal_audit_logs").select("*").order("created_at", { ascending: false }).limit(limit);
    if (proposalId) query = query.eq("proposal_id", proposalId);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }
}

export function createStore(config = window.APP_CONFIG) {
  const hasRealConfig =
    config &&
    !config.demoMode &&
    config.supabaseUrl &&
    !config.supabaseUrl.includes("YOUR_PROJECT_REF") &&
    config.supabaseAnonKey &&
    !config.supabaseAnonKey.includes("YOUR_");

  const store = hasRealConfig ? new SupabaseStore(config) : new DemoStore(config);
  store.operations = createOperationsRepository({ mode: store.mode, client: store.client, getAdmin: () => store.getAdminSession() });
  return store;
}
