"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Download,
  FileArchive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { useCurrentUser } from "@/components/auth/require-role";
import {
  ProjectSolutionGate,
  type BindingResponse,
} from "@/components/workspace/project-solution-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiGet, apiPatch, apiPost } from "@/lib/api-client";
import { METHOD_LABELS } from "@/lib/solution-contract";
import { ProjectAiReview } from "@/components/ai-review/project-ai-review";
import type {
  ProjectSolutionBinding,
  ProjectWorkflowState,
  ReviewReturnArtifact,
  SubmissionPackage,
  SubmissionStage,
  WorkflowAssignee,
  WorkflowEvent,
} from "@/types/institution-workflow";

type SubmissionView = SubmissionPackage & {
  actorUsername: string | null;
  actorDisplayName: string | null;
  assigneeUsername: string | null;
  assigneeDisplayName: string | null;
};

type ReviewReturnView = ReviewReturnArtifact & {
  sourceSequence: number | null;
  reviewerUsername: string | null;
  reviewerDisplayName: string | null;
  integrity: { ok: boolean; errors: string[] };
};

type WorkflowEventView = WorkflowEvent & {
  actorUsername: string | null;
  actorDisplayName: string | null;
};

type ReviewWorkingView = {
  submissionPackageId: string;
  calculationHash: string;
  reportHash: string;
  calculationChanged: boolean;
  reportChanged: boolean;
};

interface WorkflowResponse {
  binding: ProjectSolutionBinding | null;
  isProjectOwner: boolean;
  currentHashes: { calculation?: string; report?: string } | null;
  approvalValid: boolean;
  submissions: SubmissionView[];
  reviewWorking: ReviewWorkingView | null;
  reviewReturns: ReviewReturnView[];
  events: WorkflowEventView[];
}

function formatUserIdentity(
  displayName: string | null,
  username: string | null,
  fallback: string,
) {
  const preferredName = displayName?.trim() || username?.trim();
  if (!preferredName) return fallback;
  return username && preferredName !== username ? `${preferredName}（${username}）` : preferredName;
}

type WorkflowAction =
  | "submit_review"
  | "submit_final"
  | "approve"
  | "return"
  | "issue"
  | "invalidate";

const STATE_LABEL: Record<ProjectWorkflowState, string> = {
  working: "作业中",
  review_pending: "等待复审",
  review_returned: "复审退回",
  final_pending: "等待终审",
  final_returned: "终审退回",
  approved: "终审通过",
  issued: "已正式出具",
  invalidated: "审批已失效",
};
const STAGE_LABEL: Record<SubmissionStage, string> = {
  review: "复审",
  final_review: "终审",
  issuance: "正式出具",
};
const STATUS_LABEL: Record<SubmissionPackage["status"], string> = {
  submitted: "已提交",
  returned: "已退回",
  approved: "已通过",
  issued: "已出具",
  invalidated: "已失效",
};
const EVENT_LABEL: Record<string, string> = {
  submission_created: "生成提交版本",
  submission_assigned: "指定审核负责人",
  submission_reassigned: "更换审核负责人",
  submit_review: "提交复审",
  submit_final: "提交终审",
  approve_submission: "审核版本已通过",
  approve: "审核通过",
  return_submission: "审核版本已退回",
  return: "退回修改",
  issue_submission: "出具版本已完成",
  issue: "正式出具",
  invalidate_submission: "审批版本已失效",
  invalidate: "审批失效",
  file_changed_after_approval: "文件修改，审批失效",
  review_issue_created: "记录审核意见",
  review_issue_resolved: "审核意见已处理",
  review_submitted: "提交审核",
  review_approved: "审核通过",
};

function getWorkflowEventLabel(eventType: string): string {
  return EVENT_LABEL[eventType] ?? "流程状态更新";
}

function getWorkflowTransitionLabel(eventType: string, value: string): string {
  const workflowState = STATE_LABEL[value as ProjectWorkflowState];
  const submissionStatus = STATUS_LABEL[value as SubmissionPackage["status"]];
  return eventType.endsWith("_submission")
    ? (submissionStatus ?? workflowState ?? "状态已更新")
    : (workflowState ?? submissionStatus ?? "状态已更新");
}

function getWorkflowEventComment(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const comment = (details as { comment?: unknown }).comment;
  return typeof comment === "string" && comment.trim() ? comment.trim() : null;
}

export default function ReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { user } = useCurrentUser();
  const [bindingResponse, setBindingResponse] =
    useState<BindingResponse | null>(null);
  const [workflow, setWorkflow] = useState<WorkflowResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [invalidateConfirmationOpen, setInvalidateConfirmationOpen] = useState(false);
  const [assignmentAction, setAssignmentAction] = useState<
    "submit_review" | "submit_final" | "approve_review" | "assign_existing" | null
  >(null);
  const [assignees, setAssignees] = useState<WorkflowAssignee[]>([]);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [loadingAssignees, setLoadingAssignees] = useState(false);
  const loadRequestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setLoadError(null);
    const result = await apiGet<WorkflowResponse>(
      `/api/projects/${id}/workflow`,
    );
    if (requestId !== loadRequestRef.current) return;
    setLoading(false);
    if (!result.ok) {
      setLoadError(result.error);
      toast.error("加载审核版本失败", { description: result.error });
      return;
    }
    setWorkflow(result.data);
  }, [id]);

  const handleReady = useCallback(
    (value: BindingResponse) => setBindingResponse(value),
    [],
  );
  useEffect(() => {
    if (bindingResponse) void load();
  }, [bindingResponse, load]);

  const state = workflow?.binding?.workflowState ?? "working";
  const pendingSubmission = workflow?.submissions.find((item) => item.status === "submitted") ?? null;
  const pendingMatchesCurrent = Boolean(
    pendingSubmission
      && workflow?.currentHashes?.calculation === pendingSubmission.calculationHash
      && workflow?.currentHashes?.report === pendingSubmission.reportHash,
  );
  const reviewWorking = workflow?.reviewWorking ?? null;
  const pendingReviewChanged = Boolean(
    reviewWorking
      && reviewWorking.submissionPackageId === pendingSubmission?.id
      && (reviewWorking.calculationChanged || reviewWorking.reportChanged),
  );
  const approvedReview = workflow?.submissions.find(
    (item) => item.stage === "review" && item.status === "approved",
  );
  const latestFinalSubmission = workflow?.submissions.find(
    (item) => item.stage === "final_review",
  );
  const approvedReviewMatchesCurrent = Boolean(
    approvedReview &&
      workflow?.currentHashes?.calculation === approvedReview.calculationHash &&
      workflow?.currentHashes?.report === approvedReview.reportHash,
  );
  const canReview = Boolean(user?.businessRoles?.includes("reviewer") || user?.role === "reviewer");
  const canFinalReview = Boolean(user?.businessRoles?.includes("final_reviewer") || user?.role === "manager");
  const canOperate = Boolean(
    workflow?.isProjectOwner
    && (user?.businessRoles?.includes("valuer") || user?.role === "valuer" || user?.role === "admin"),
  );
  const isAssignedReviewer = pendingSubmission?.assigneeId === user?.userId;
  const isApprovedReviewAssignee = approvedReview?.assigneeId === user?.userId;
  const canEditPendingReview = Boolean(
    pendingSubmission
      && isAssignedReviewer
      && ((state === "review_pending" && pendingSubmission.stage === "review" && canReview)
        || (state === "final_pending" && pendingSubmission.stage === "final_review" && canFinalReview)),
  );
  const canManageAssignment = Boolean(
    pendingSubmission &&
      (user?.role === "admin" ||
        (!pendingSubmission.assigneeId && pendingSubmission.actorId === user?.userId)),
  );

  const actions = useMemo(() => {
    const result: Array<{
      action: WorkflowAction;
      label: string;
      variant?: "default" | "outline" | "destructive";
      disabled?: boolean;
    }> = [];
    if (
      canOperate &&
      (state === "working" || state === "review_returned" || state === "invalidated") &&
      !approvedReviewMatchesCurrent
    )
      result.push({ action: "submit_review", label: "提交复审" });
    if (
      (state === "working" && approvedReviewMatchesCurrent && isApprovedReviewAssignee) ||
      (state === "final_returned" && workflow?.isProjectOwner)
    )
      result.push({ action: "submit_final", label: "提交终审" });
    if (
      isAssignedReviewer &&
      ((canReview && state === "review_pending") ||
        (canFinalReview && state === "final_pending"))
    ) {
      result.push({
        action: "return",
        label: "退回修改",
        variant: "destructive",
      });
      result.push({
        action: "approve",
        label: state === "review_pending" ? "复审通过" : "终审通过",
        disabled: !pendingMatchesCurrent || pendingReviewChanged,
      });
    }
    if (workflow?.isProjectOwner && state === "approved")
      result.push({ action: "issue", label: "正式出具" });
    if (canFinalReview && (state === "approved" || state === "issued"))
      result.push({
        action: "invalidate",
        label: "标记审批失效",
        variant: "outline",
      });
    return result;
  }, [
    approvedReviewMatchesCurrent,
    canFinalReview,
    canOperate,
    canReview,
    isApprovedReviewAssignee,
    isAssignedReviewer,
    pendingMatchesCurrent,
    pendingReviewChanged,
    state,
    workflow?.isProjectOwner,
  ]);

  const workflowCommentPlaceholder = actions.some((item) => item.action.startsWith("submit"))
    ? "提交说明（选填）"
    : actions.some((item) => item.action === "return")
      ? "审核说明（选填）"
      : actions.some((item) => item.action === "issue")
        ? "出具说明（选填）"
        : actions.some((item) => item.action === "invalidate")
          ? "失效说明（选填）"
          : null;

  const runAction = async (action: WorkflowAction, assigneeId?: string) => {
    setBusy(true);
    if (action === "issue") {
      try {
        const response = await fetch(`/api/projects/${id}/workflow/actions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, comment: comment.trim() || undefined }),
        });
        if (response.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          toast.error("正式出具失败", { description: body.error || `请求失败 (${response.status})` });
          return;
        }
        const blob = await response.blob();
        const disposition = response.headers.get("content-disposition") ?? "";
        const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
        const fileName = encodedName
          ? decodeURIComponent(encodedName)
          : "正式出具文件.zip";
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
        setComment("");
        toast.success("正式出具完成，文件已开始下载");
        await load();
      } catch (error) {
        toast.error("正式出具失败", {
          description: error instanceof Error ? error.message : "网络错误",
        });
      } finally {
        setBusy(false);
      }
      return;
    }
    const result = await apiPost<{
      binding: ProjectSolutionBinding;
      submission?: SubmissionPackage;
    }>(`/api/projects/${id}/workflow/actions`, {
      action,
      submissionPackageId: action === "approve" || action === "return" ? pendingSubmission?.id : undefined,
      comment: comment.trim() || undefined,
      assigneeId,
    });
    setBusy(false);
    if (!result.ok)
      return toast.error("审核操作失败", { description: result.error });
    setComment("");
    toast.success("审核状态已更新");
    await load();
  };

  const openAssignment = async (
    action: "submit_review" | "submit_final" | "approve_review" | "assign_existing",
  ) => {
    const stage = action === "submit_review"
      ? "review"
      : action === "submit_final" || action === "approve_review"
        ? "final_review"
        : pendingSubmission?.stage;
    if (stage !== "review" && stage !== "final_review") return;
    setAssignmentAction(action);
    setSelectedAssigneeId(
      action === "assign_existing"
        ? (pendingSubmission?.assigneeId ?? "")
        : stage === "final_review"
          ? (latestFinalSubmission?.assigneeId ?? "")
          : "",
    );
    setLoadingAssignees(true);
    const result = await apiGet<{ assignees: WorkflowAssignee[] }>(
      `/api/workflow/assignees?projectId=${encodeURIComponent(id)}&stage=${stage}`,
    );
    setLoadingAssignees(false);
    if (!result.ok) {
      setAssignmentAction(null);
      return toast.error("加载审核人员失败", { description: result.error });
    }
    setAssignees(result.data.assignees);
  };

  const confirmAssignment = async () => {
    if (!assignmentAction || !selectedAssigneeId) return;
    if (assignmentAction === "assign_existing") {
      if (!pendingSubmission) return;
      setBusy(true);
      const result = await apiPatch<{ submission: SubmissionPackage }>(
        `/api/projects/${id}/workflow/assignment`,
        {
          submissionPackageId: pendingSubmission.id,
          assigneeId: selectedAssigneeId,
        },
      );
      setBusy(false);
      if (!result.ok) {
        return toast.error("指定审核人员失败", { description: result.error });
      }
      toast.success("审核负责人已更新");
      setAssignmentAction(null);
      await load();
      return;
    }
    const action = assignmentAction === "approve_review" ? "approve" : assignmentAction;
    setAssignmentAction(null);
    await runAction(action, selectedAssigneeId);
  };

  if (!bindingResponse)
    return <ProjectSolutionGate projectId={id} onReady={handleReady} />;
  if (loading && !workflow)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        正在加载审核版本…
      </div>
    );
  if (loadError && !workflow)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader><CardTitle>无法加载审核流程</CardTitle><CardDescription>{loadError}</CardDescription></CardHeader>
          <CardContent><Button onClick={load} variant="outline"><RefreshCw className="mr-2 h-4 w-4" />重试</Button></CardContent>
        </Card>
      </div>
    );

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">审核版本</h1>
          <p className="text-sm text-muted-foreground">
            每次正式提交都冻结当时的 Excel、Word、方案、内容与检查结果。
          </p>
        </div>
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw
            className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}
          />
          刷新
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {loadError && <div className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">刷新失败，当前显示的是上次成功读取的状态：{loadError}</div>}
          <ProjectAiReview
            projectId={id}
            enabled={Boolean(canOperate && ["working", "review_returned", "invalidated"].includes(state))}
          />
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5" />
                  当前流程
                </CardTitle>
                <CardDescription>
                  <span className="block">审批只对页面显示的文件指纹有效。</span>
                  {canEditPendingReview && (
                    <span className="mt-1 block">
                      请在顶部“综合测算”和“估价报告”中全屏审核；提交原版保持冻结。Word 或 Excel 有修改时必须退回。
                    </span>
                  )}
                </CardDescription>
              </div>
              <Badge>{STATE_LABEL[state]}</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              {workflow?.binding?.methodSelection.length ? (
                <div className="rounded-lg border p-3 text-sm">
                  <p>
                    <span className="text-muted-foreground">采用方法：</span>
                    {workflow.binding.methodSelection.map((method) => METHOD_LABELS[method]).join("、")}
                  </p>
                  {workflow.binding.methodReason && (
                    <p className="mt-1 text-muted-foreground">单方法理由：{workflow.binding.methodReason}</p>
                  )}
                </div>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">
                    calculation.xlsx
                  </p>
                  <p className="mt-1 break-all font-mono text-xs">
                    {workflow?.currentHashes?.calculation ?? "暂无文件指纹"}
                  </p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">report.docx</p>
                  <p className="mt-1 break-all font-mono text-xs">
                    {workflow?.currentHashes?.report ?? "暂无文件指纹"}
                  </p>
                </div>
              </div>
              {(state === "approved" || state === "issued") && (
                <div
                  className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${workflow?.approvalValid ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}
                >
                  {workflow?.approvalValid ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  {workflow?.approvalValid
                    ? "当前文件与终审通过版本一致"
                    : "文件已变化，原审批不再有效"}
                </div>
              )}
              {workflowCommentPlaceholder && (
                <Textarea
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder={workflowCommentPlaceholder}
                />
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {actions.map((item) => (
                  <Button
                    key={item.action}
                    variant={item.variant}
                    disabled={busy || item.disabled}
                    onClick={() => item.action === "submit_review" || item.action === "submit_final"
                      ? void openAssignment(item.action)
                      : item.action === "invalidate"
                        ? setInvalidateConfirmationOpen(true)
                      : item.action === "approve" && state === "review_pending"
                        ? void openAssignment("approve_review")
                        : void runAction(item.action)}
                  >
                    {item.action.startsWith("submit") ? (
                      <Send className="mr-2 h-4 w-4" />
                    ) : item.action === "issue" ? (
                      <Download className="mr-2 h-4 w-4" />
                    ) : item.action === "return" ? (
                      <RotateCcw className="mr-2 h-4 w-4" />
                    ) : (
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                    )}
                    {item.label}
                  </Button>
                ))}
                {canManageAssignment && pendingSubmission && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void openAssignment("assign_existing")}
                  >
                    {pendingSubmission.assigneeId ? "改派审核人" : `指定${STAGE_LABEL[pendingSubmission.stage]}人`}
                  </Button>
                )}
                {actions.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    当前角色在此状态下没有待执行操作。
                  </p>
                )}
                {actions.some((item) => item.action === "approve" && item.disabled) && (
                  <p className="w-full text-right text-xs text-amber-700">
                    {pendingReviewChanged
                      ? "审核副本已修改，必须退回作业人员确认后重新提交。"
                      : "当前工作文件与提交包不一致，不能通过审核。"}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileArchive className="h-5 w-5" />
                不可变提交包
              </CardTitle>
              <CardDescription>
                复审、终审和出具版本按序号留存，不随项目当前文件变化。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {workflow?.submissions.map((item) => (
                <div key={item.id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        第 {item.sequence} 版 · {STAGE_LABEL[item.stage]}
                      </span>
                      <Badge variant="secondary">
                        {STATUS_LABEL[item.status]}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {new Date(item.createdAt).toLocaleString("zh-CN")}
                      </span>
                      <Button asChild size="sm" variant="outline">
                        <a href={`/api/projects/${id}/workflow/submissions/${item.id}/download`}>
                          <Download className="h-4 w-4" />
                          下载本版文件
                        </a>
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                    <p>Excel：{item.calculationHash.slice(0, 16)}…</p>
                    <p>Word：{item.reportHash.slice(0, 16)}…</p>
                    <p>方案版本：{item.solutionVersionId.slice(0, 12)}…</p>
                    {item.methodSelection.length > 0 && (
                      <p>采用方法：{item.methodSelection.map((method) => METHOD_LABELS[method]).join("、")}</p>
                    )}
                    <p>提交角色：{item.actorRole}</p>
                    <p>
                      提交人：{formatUserIdentity(
                        item.actorDisplayName,
                        item.actorUsername,
                        item.actorId,
                      )}
                    </p>
                    {item.stage !== "issuance" && (
                      <p className={item.assigneeId ? "" : "text-warning"}>
                        审核负责人：{item.assigneeId
                          ? formatUserIdentity(
                            item.assigneeDisplayName,
                            item.assigneeUsername,
                            item.assigneeId,
                          )
                          : "尚未指定"}
                      </p>
                    )}
                  </div>
                  {(() => {
                    const reviewReturn = workflow?.reviewReturns.find((artifact) => (
                      artifact.sourceSubmissionPackageId === item.id
                      && (
                        artifact.reviewedCalculationHash !== item.calculationHash
                        || artifact.reviewedReportHash !== item.reportHash
                      )
                    ));
                    if (!reviewReturn) return null;
                    return (
                      <div className="mt-3">
                        <Button asChild size="sm" variant="outline" disabled={!reviewReturn.integrity.ok}>
                          <a href={`/api/projects/${id}/workflow/review-returns/${reviewReturn.id}/download`}>
                            <Download className="h-4 w-4" />下载审核修改稿
                          </a>
                        </Button>
                      </div>
                    );
                  })()}
                </div>
              ))}
              {!workflow?.submissions.length && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  尚未形成正式提交包。
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock3 className="h-5 w-5" />
                流程记录
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {workflow?.events.slice(0, 12).map((event) => {
                const eventComment = getWorkflowEventComment(event.details);
                return (
                  <div key={event.id} className="border-l-2 pl-3">
                    <p className="text-sm font-medium">{getWorkflowEventLabel(event.eventType)}</p>
                    <p className="text-xs text-muted-foreground">
                      {event.fromState
                        ? `${getWorkflowTransitionLabel(event.eventType, event.fromState)} → `
                        : ""}
                      {event.toState
                        ? getWorkflowTransitionLabel(event.eventType, event.toState)
                        : ""}{" "}
                      · {new Date(event.createdAt).toLocaleString("zh-CN")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      操作人：{formatUserIdentity(
                        event.actorDisplayName,
                        event.actorUsername,
                        event.actorId,
                      )}
                    </p>
                    {eventComment && (
                      <p className="mt-1 whitespace-pre-wrap text-xs">说明：{eventComment}</p>
                    )}
                  </div>
                );
              })}
              {!workflow?.events.length && (
                <p className="text-sm text-muted-foreground">暂无流程记录。</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <Dialog
        open={assignmentAction !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setAssignmentAction(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {assignmentAction === "assign_existing"
                ? "指定审核负责人"
                : assignmentAction === "approve_review"
                  ? "选择终审人"
                  : "选择提交对象"}
            </DialogTitle>
            <DialogDescription>
              {assignmentAction === "approve_review"
                ? "复审通过后将直接形成终审版本并提交给所选终审人。"
                : assignmentAction === "submit_review" || (assignmentAction === "assign_existing" && pendingSubmission?.stage === "review")
                  ? "请选择一名本机构复审人。提交后，只有该复审人可以审核、通过或退回。"
                  : "请选择一名本机构终审人。提交后，只有该终审人可以审核、通过或退回。"}
            </DialogDescription>
          </DialogHeader>
          {loadingAssignees ? (
            <div className="flex h-20 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />正在加载人员...
            </div>
          ) : assignees.length > 0 ? (
            <Select value={selectedAssigneeId} onValueChange={setSelectedAssigneeId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="请选择审核人员" />
              </SelectTrigger>
              <SelectContent>
                {assignees.map((assignee) => (
                  <SelectItem key={assignee.id} value={assignee.id}>
                    {formatUserIdentity(assignee.displayName, assignee.username, assignee.id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div className="rounded-md border border-warning/40 bg-warning-soft p-3 text-sm text-warning">
              本机构尚未设置符合条件的审核人员，请先由管理员在用户管理中设置角色。
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignmentAction(null)} disabled={busy}>
              取消
            </Button>
            <Button
              onClick={() => void confirmAssignment()}
              disabled={busy || loadingAssignees || !selectedAssigneeId}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {assignmentAction === "assign_existing"
                ? "确认指定"
                : assignmentAction === "approve_review"
                  ? "确认通过并提交终审"
                  : "确认提交"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={invalidateConfirmationOpen}
        onOpenChange={(open) => {
          if (!busy) setInvalidateConfirmationOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认标记审批失效？</DialogTitle>
            <DialogDescription>
              当前已审核通过或已正式出具的版本将被标记为失效，项目会返回作业人继续修改。修改后需重新提交复审和终审。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setInvalidateConfirmationOpen(false)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setInvalidateConfirmationOpen(false);
                void runAction("invalidate");
              }}
              disabled={busy}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              确认退回修改
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
