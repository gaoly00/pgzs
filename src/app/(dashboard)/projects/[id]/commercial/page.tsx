'use client';

import { use, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Loader2,
  Plus,
  Save,
  Send,
  Upload,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';

type ContributionRole = 'business_development' | 'site_inspection' | 'report_author' | 'report_reviewer' | 'other';
type PaymentStatus = 'pending' | 'confirmed' | 'rejected';

type CommercialSummary = {
  card: {
    contractNumber: string;
    pricingSource: string;
    expectedAmountCents: number;
    dueDate: string | null;
  } | null;
  payments: Array<{
    id: string;
    amountCents: number;
    receivedAt: string;
    referenceNumber: string;
    note: string;
    status: PaymentStatus;
    confirmedBy: string | null;
    confirmedAt: string | null;
    rejectedBy: string | null;
    rejectedAt: string | null;
    rejectionReason: string | null;
    createdBy: string;
    creatorDisplayName?: string;
    voidedAt: string | null;
    voidReason: string | null;
  }>;
  confirmedReceivedCents: number;
  pendingReceivedCents: number;
  outstandingCents: number;
  paymentRatioBps: number;
  isSettled: boolean;
  issuanceReady: boolean;
  splits: Array<{
    id: string;
    userId: string;
    userDisplayName: string;
    contributionRole: ContributionRole;
    ratioBps: number;
    fullAmountCents: number;
    releasedAmountCents: number;
  }>;
  members: Array<{ id: string; displayName: string }>;
  permissions: {
    canManageTerms: boolean;
    canClaimPayment: boolean;
    canManagePayments: boolean;
    canManageSplits: boolean;
    canExportMonthly: boolean;
  };
};

const ROLE_LABELS: Record<ContributionRole, string> = {
  business_development: '业务拓展',
  site_inspection: '现场查勘',
  report_author: '报告撰写',
  report_reviewer: '报告审核',
  other: '其他',
};

function yuan(cents: number): string {
  return (cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function centsFromYuan(value: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export default function ProjectCommercialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = use(params);
  const [summary, setSummary] = useState<CommercialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCard, setSavingCard] = useState(false);
  const [savingSplits, setSavingSplits] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [savingClaim, setSavingClaim] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectPaymentId, setRejectPaymentId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [savingReject, setSavingReject] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidPaymentId, setVoidPaymentId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [savingVoid, setSavingVoid] = useState(false);
  const [contractNumber, setContractNumber] = useState('');
  const [expectedAmount, setExpectedAmount] = useState('');
  const [splitDrafts, setSplitDrafts] = useState<Array<{ userId: string; contributionRole: ContributionRole; ratioBps: number }>>([]);
  const [claimAmount, setClaimAmount] = useState('');
  const [receivedAt, setReceivedAt] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [claimNote, setClaimNote] = useState('');
  const [month, setMonth] = useState(currentMonth());

  // 合同全流程状态
  const [contractData, setContractData] = useState<any>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [projectBasic, setProjectBasic] = useState<any>(null);
  const [contractDialogOpen, setContractDialogOpen] = useState(false);
  const [contractDraftTitle, setContractDraftTitle] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [contractDraftAmount, setContractDraftAmount] = useState('');
  const [contractDraftContent, setContractDraftContent] = useState('');
  const [savingContract, setSavingContract] = useState(false);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [approveComment, setApproveComment] = useState('');
  const [rejectContractOpen, setRejectContractOpen] = useState(false);
  const [rejectContractComment, setRejectContractComment] = useState('');
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveFileName, setArchiveFileName] = useState('');
  const [archiveSignedAt, setArchiveSignedAt] = useState(new Date().toISOString().slice(0, 10));

  const loadContract = useCallback(async () => {
    const res = await apiGet<any>(`/api/projects/${projectId}/contract`, { cache: 'no-store' });
    if (res.ok) {
      setContractData(res.data.contract);
      setTemplates(res.data.templates || []);
      setProjectBasic(res.data.projectBasic || null);
    }
  }, [projectId]);

  const applySummary = useCallback((data: CommercialSummary) => {
    setSummary(data);
    setContractNumber(data.card?.contractNumber ?? '');
    setExpectedAmount(data.card ? String(data.card.expectedAmountCents / 100) : '');
    setSplitDrafts(data.splits.map((split) => ({
      userId: split.userId,
      contributionRole: split.contributionRole,
      ratioBps: split.ratioBps,
    })));
  }, []);

  const load = useCallback(async () => {
    const result = await apiGet<CommercialSummary>(`/api/projects/${projectId}/commercial`, { cache: 'no-store' });
    if (!result.ok) {
      toast.error('加载项目商务信息失败', { description: result.error });
      return;
    }
    applySummary(result.data);
  }, [applySummary, projectId]);

  useEffect(() => {
    let active = true;
    void apiGet<CommercialSummary>(`/api/projects/${projectId}/commercial`, { cache: 'no-store' }).then((result) => {
      if (!active) return;
      setLoading(false);
      if (!result.ok) {
        toast.error('加载项目商务信息失败', { description: result.error });
        return;
      }
      applySummary(result.data);
    });
    void loadContract();
    return () => { active = false; };
  }, [applySummary, loadContract, projectId]);

  const totalSplitBps = useMemo(() => splitDrafts.reduce((sum, split) => sum + split.ratioBps, 0), [splitDrafts]);
  const canSaveCard = centsFromYuan(expectedAmount) !== null;

  const saveCard = async () => {
    const expectedAmountCents = centsFromYuan(expectedAmount);
    if (expectedAmountCents === null) return toast.error('请填写正确的合同应收金额');
    setSavingCard(true);
    const result = await apiPatch<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      action: 'configure_card',
      contractNumber,
      expectedAmountCents,
    });
    setSavingCard(false);
    if (!result.ok) return toast.error('保存商务卡失败', { description: result.error });
    toast.success('合同商务信息已保存');
    setSummary(result.data.summary);
    await load();
  };

  const saveSplits = async () => {
    if (totalSplitBps > 10000) return toast.error('个人提成比例合计不能超过 100%');
    setSavingSplits(true);
    const result = await apiPatch<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      action: 'set_splits',
      splits: splitDrafts,
    });
    setSavingSplits(false);
    if (!result.ok) return toast.error('保存提成分配失败', { description: result.error });
    toast.success('提成分配已保存');
    setSummary(result.data.summary);
    await load();
  };

  const submitClaim = async () => {
    const amountCents = centsFromYuan(claimAmount);
    if (!amountCents) return toast.error('请填写正确的认领金额');
    setSavingClaim(true);
    const result = await apiPost<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      amountCents,
      receivedAt,
      referenceNumber,
      note: claimNote,
    });
    setSavingClaim(false);
    if (!result.ok) return toast.error('提交认领失败', { description: result.error });
    toast.success('认领信息已提交，等待财务确认入账');
    setClaimOpen(false);
    setClaimAmount('');
    setReferenceNumber('');
    setClaimNote('');
    setSummary(result.data.summary);
    await load();
  };

  const confirmPayment = async (paymentId: string) => {
    const result = await apiPatch<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      action: 'confirm_payment',
      paymentId,
    });
    if (!result.ok) return toast.error('确认入账失败', { description: result.error });
    toast.success('已确认入账，提成额度已同步释放');
    setSummary(result.data.summary);
    await load();
  };

  const submitReject = async () => {
    if (!rejectPaymentId || !rejectReason.trim()) return toast.error('请填写驳回原因');
    setSavingReject(true);
    const result = await apiPatch<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      action: 'reject_payment',
      paymentId: rejectPaymentId,
      reason: rejectReason.trim(),
    });
    setSavingReject(false);
    if (!result.ok) return toast.error('驳回失败', { description: result.error });
    toast.success('已驳回该笔认领');
    setRejectOpen(false);
    setRejectPaymentId(null);
    setRejectReason('');
    setSummary(result.data.summary);
    await load();
  };

  const submitVoid = async () => {
    if (!voidPaymentId || !voidReason.trim()) return toast.error('请填写作废原因');
    setSavingVoid(true);
    const result = await apiPatch<{ summary: CommercialSummary }>(`/api/projects/${projectId}/commercial`, {
      action: 'void_payment',
      paymentId: voidPaymentId,
      reason: voidReason.trim(),
    });
    setSavingVoid(false);
    if (!result.ok) return toast.error('作废失败', { description: result.error });
    toast.success('收款已作废，回款和提成额度已重新计算');
    setVoidOpen(false);
    setVoidPaymentId(null);
    setVoidReason('');
    setSummary(result.data.summary);
    await load();
  };

  const openDraftDialog = (templateId?: string) => {
    const tpl = templates.find((t) => t.id === (templateId || selectedTemplateId)) || templates[0];
    if (tpl) {
      setSelectedTemplateId(tpl.id);
      setContractDraftTitle(tpl.title);
      // 变量自动替换
      let content = tpl.content;
      if (projectBasic) {
        content = content
          .replace(/{{clientName}}/g, projectBasic.clientName || '（未设置）')
          .replace(/{{projectName}}/g, projectBasic.projectName || '（未设置）')
          .replace(/{{valuationPurpose}}/g, projectBasic.valuationPurpose || '（未设置）')
          .replace(/{{targetAddress}}/g, projectBasic.targetAddress || '（未设置）');
      }
      setContractDraftContent(content);
    }
    setContractDraftAmount(contractData?.amountCents ? String(contractData.amountCents / 100) : (summary?.card ? String(summary.card.expectedAmountCents / 100) : ''));
    setContractDialogOpen(true);
  };

  const handleTemplateChange = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      setContractDraftTitle(tpl.title);
      let content = tpl.content;
      if (projectBasic) {
        content = content
          .replace(/{{clientName}}/g, projectBasic.clientName || '（未设置）')
          .replace(/{{projectName}}/g, projectBasic.projectName || '（未设置）')
          .replace(/{{valuationPurpose}}/g, projectBasic.valuationPurpose || '（未设置）')
          .replace(/{{targetAddress}}/g, projectBasic.targetAddress || '（未设置）');
      }
      setContractDraftContent(content);
    }
  };

  const saveContractDraft = async () => {
    const amountCents = centsFromYuan(contractDraftAmount);
    if (amountCents === null) return toast.error('请填写正确的合同金额');
    setSavingContract(true);
    const res = await apiPost<any>(`/api/projects/${projectId}/contract`, {
      action: 'draft',
      templateId: selectedTemplateId || undefined,
      title: contractDraftTitle || '业务委托合同',
      amountCents,
      content: contractDraftContent,
    });
    setSavingContract(false);
    if (!res.ok) return toast.error('保存合同草稿失败', { description: res.error });
    toast.success('合同草稿已保存并自动同步到商务信息');
    setContractDialogOpen(false);
    await loadContract();
    await load();
  };

  const submitContractForApproval = async () => {
    if (!confirm('确认将合同提交给公司领导/财务签批？')) return;
    const res = await apiPost<any>(`/api/projects/${projectId}/contract`, { action: 'submit_approval' });
    if (!res.ok) return toast.error('提交审批失败', { description: res.error });
    toast.success('合同已提交签批');
    await loadContract();
  };

  const approveContract = async () => {
    const res = await apiPost<any>(`/api/projects/${projectId}/contract`, {
      action: 'approve',
      comment: approveComment || '同意',
    });
    if (!res.ok) return toast.error('审批失败', { description: res.error });
    toast.success('合同审批通过，已正式分配正式合同编号！');
    setApproveDialogOpen(false);
    setApproveComment('');
    await loadContract();
    await load();
  };

  const rejectContract = async () => {
    if (!rejectContractComment.trim()) return toast.error('请填写驳回说明');
    const res = await apiPost<any>(`/api/projects/${projectId}/contract`, {
      action: 'reject',
      comment: rejectContractComment.trim(),
    });
    if (!res.ok) return toast.error('驳回失败', { description: res.error });
    toast.success('合同已驳回修改');
    setRejectContractOpen(false);
    setRejectContractComment('');
    await loadContract();
  };

  const archiveContract = async () => {
    if (!archiveFileName.trim()) return toast.error('请填写盖章归档件文件名或凭据说明');
    const res = await apiPost<any>(`/api/projects/${projectId}/contract`, {
      action: 'archive',
      archivedFile: archiveFileName.trim(),
      signedAt: archiveSignedAt,
    });
    if (!res.ok) return toast.error('归档失败', { description: res.error });
    toast.success('合同已完成双方盖章归档生效！');
    setArchiveDialogOpen(false);
    setArchiveFileName('');
    await loadContract();
  };

  if (loading) return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在加载商务信息...</div>;
  if (!summary) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">无法读取项目商务信息。</div>;

  return (
    <div className="h-full overflow-auto bg-muted/30 p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold"><CircleDollarSign className="h-5 w-5 text-primary" />商务收款</h1>
            <p className="mt-1 text-sm text-muted-foreground">维护合同应收金额，填报认领到账流水，查看按回款比例动态释放的提成。</p>
          </div>
          {summary.permissions.canExportMonthly && (
            <div className="flex items-center gap-2">
              <Input className="w-32" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
              <Button asChild variant="outline">
                <a href={`/api/finance/export-monthly?month=${encodeURIComponent(month)}`}><Download className="mr-2 h-4 w-4" />导出月度明细</a>
              </Button>
            </div>
          )}
        </header>

        {/* 顶部指标看板 */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">合同应收</p>
              <p className="mt-1 text-2xl font-semibold">{summary.card ? `￥${yuan(summary.card.expectedAmountCents)}` : '-'}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">已确认到账</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-600 dark:text-emerald-400">￥{yuan(summary.confirmedReceivedCents)}</p>
              {summary.pendingReceivedCents > 0 && (
                <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">（另有 ￥{yuan(summary.pendingReceivedCents)} 待财务确认）</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">收款比例</p>
              <div className="mt-1 flex items-baseline gap-2">
                <p className="text-2xl font-semibold">{(summary.paymentRatioBps / 100).toFixed(1)}%</p>
                {summary.outstandingCents > 0 && (
                  <span className="text-xs text-muted-foreground">待回款 ￥{yuan(summary.outstandingCents)}</span>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 核心业务板块：项目委托合同与商务基准（智能二合一卡片） */}
        <Card className="border-primary/20 shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                <CardTitle className="text-base">项目委托合同与商务基准</CardTitle>
                {contractData ? (
                  contractData.status === 'draft' ? (
                    <Badge variant="outline" className="text-muted-foreground">草稿 (预留号: {contractData.contractNumber})</Badge>
                  ) : contractData.status === 'approving' ? (
                    <Badge className="bg-amber-500 hover:bg-amber-600 text-white">审核中</Badge>
                  ) : contractData.status === 'approved' ? (
                    <Badge className="bg-blue-600 hover:bg-blue-700 text-white">已签批·待归档</Badge>
                  ) : (
                    <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white">已归档生效</Badge>
                  )
                ) : (
                  <Badge variant="outline" className="text-muted-foreground">未创建合同</Badge>
                )}
              </div>
              <CardDescription className="mt-1">
                {contractData
                  ? '该合同已作为本项目回款统计、开票与提成分配的唯一基准数据源。'
                  : '支持根据项目基础资料自动带入生成合同、内部签批、自动编号、以及双方盖章件归档。'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {!contractData ? (
                summary?.permissions.canManageTerms && (
                  <Button onClick={() => openDraftDialog()}>
                    <Plus className="mr-2 h-4 w-4" />起草业务合同
                  </Button>
                )
              ) : (
                <>
                  {contractData.status === 'draft' && summary?.permissions.canManageTerms && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => openDraftDialog(contractData.templateId)}>
                        修改草稿
                      </Button>
                      <Button size="sm" onClick={() => void submitContractForApproval()}>
                        <Send className="mr-2 h-3.5 w-3.5" />提交公司签批
                      </Button>
                    </>
                  )}
                  {contractData.status === 'approving' && (summary?.permissions.canManagePayments || summary?.permissions.canManageSplits) && (
                    <>
                      <Button variant="outline" size="sm" className="text-destructive border-destructive/30" onClick={() => setRejectContractOpen(true)}>
                        <XCircle className="mr-1.5 h-3.5 w-3.5" />驳回
                      </Button>
                      <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => setApproveDialogOpen(true)}>
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />同意签批
                      </Button>
                    </>
                  )}
                  {contractData.status === 'approved' && summary?.permissions.canManageTerms && (
                    <Button size="sm" onClick={() => setArchiveDialogOpen(true)}>
                      <Upload className="mr-2 h-3.5 w-3.5" />上传盖章件归档
                    </Button>
                  )}
                  {contractData.status === 'archived' && (
                    <Badge variant="outline" className="text-emerald-600 border-emerald-500/30 gap-1 py-1 px-2.5">
                      <FileCheck2 className="h-4 w-4" /> 双方盖章件已归档
                    </Badge>
                  )}
                </>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {contractData ? (
              <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <span className="text-muted-foreground text-xs block mb-1">合同名称</span>
                    <span className="font-medium text-foreground">{contractData.title}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground text-xs block mb-1">合同正式编号</span>
                    <span className="font-mono font-medium text-foreground">
                      {contractData.contractNumber || '（审批通过后自动分配）'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground text-xs block mb-1">合同约定应收金额</span>
                    <span className="font-semibold text-lg text-primary">￥{yuan(contractData.amountCents)}</span>
                  </div>
                </div>
                {contractData.status === 'archived' && (
                  <div className="border-t pt-3 mt-3 flex flex-wrap items-center justify-between text-xs text-muted-foreground gap-2">
                    <div>
                      <span>签署日期：{contractData.signedAt || '-'}</span>
                      <span className="ml-4">归档件：{contractData.archivedFile || '已归档'}</span>
                    </div>
                    <span className="text-emerald-600 font-medium flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      已锁定为本项目商务应收基准
                    </span>
                  </div>
                )}
                {contractData.approverName && (
                  <div className="border-t pt-2 mt-2 text-xs text-muted-foreground">
                    审批记录：{contractData.approverName} 于 {new Date(contractData.approvedAt).toLocaleString('zh-CN')} 审批通过（意见：{contractData.approvalComment || '同意'}）
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center text-sm text-muted-foreground bg-muted/20 rounded-lg border border-dashed">
                <FileText className="h-10 w-10 stroke-1 text-muted-foreground/40 mb-3" />
                <p className="font-medium text-foreground">该项目尚未起草业务合同</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-md">
                  {summary.permissions.canManageTerms
                    ? '点击右上角“起草业务合同”，系统将自动提取委托方、项目名称等信息，生成合同草稿并设定应收金额。'
                    : '项目作业人或财务人员可起草业务合同并设定应收金额基准。'}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 收款记录与认领明细 */}
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle className="text-base">收款认领与入账记录</CardTitle>
              <CardDescription>作业人填报群内流水认领，财务人员核对后确认入账。</CardDescription>
            </div>
            {summary.permissions.canClaimPayment && (
              <Button onClick={() => setClaimOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />认领登记收款
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {summary.payments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">尚未认领或登记收款。</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-muted-foreground">
                    <tr>
                      <th className="py-2 font-medium">到账日期</th>
                      <th className="py-2 font-medium">金额</th>
                      <th className="py-2 font-medium">付款方 / 银行流水</th>
                      <th className="py-2 font-medium">认领人 / 说明</th>
                      <th className="py-2 font-medium">状态</th>
                      {summary.permissions.canManagePayments && <th className="py-2 font-medium text-right">财务操作</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {summary.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="py-3">{payment.receivedAt}</td>
                        <td className="py-3 font-medium">￥{yuan(payment.amountCents)}</td>
                        <td className="py-3">{payment.referenceNumber || '-'}</td>
                        <td className="py-3">
                          <div className="flex flex-col">
                            <span>{payment.creatorDisplayName || '-'}</span>
                            {payment.note && <span className="text-xs text-muted-foreground">{payment.note}</span>}
                          </div>
                        </td>
                        <td className="py-3">
                          {payment.voidedAt ? (
                            <Badge variant="outline">已作废</Badge>
                          ) : payment.status === 'confirmed' ? (
                            <Badge className="bg-emerald-600 text-white dark:bg-emerald-500">
                              <CheckCircle2 className="mr-1 h-3 w-3" />已入账
                            </Badge>
                          ) : payment.status === 'rejected' ? (
                            <Badge variant="destructive" title={payment.rejectionReason || ''}>
                              <XCircle className="mr-1 h-3 w-3" />已驳回
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <Clock className="mr-1 h-3 w-3" />待财务确认
                            </Badge>
                          )}
                          {payment.status === 'rejected' && payment.rejectionReason && (
                            <p className="mt-1 text-xs text-destructive">理由: {payment.rejectionReason}</p>
                          )}
                        </td>
                        {summary.permissions.canManagePayments && (
                          <td className="py-3 text-right">
                            {!payment.voidedAt && payment.status === 'pending' && (
                              <div className="flex justify-end gap-1.5">
                                <Button size="sm" variant="default" onClick={() => void confirmPayment(payment.id)}>
                                  确认入账
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setRejectPaymentId(payment.id);
                                    setRejectReason('');
                                    setRejectOpen(true);
                                  }}
                                >
                                  驳回
                                </Button>
                              </div>
                            )}
                            {!payment.voidedAt && payment.status === 'confirmed' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-destructive border-destructive/30"
                                onClick={() => {
                                  setVoidPaymentId(payment.id);
                                  setVoidReason('');
                                  setVoidOpen(true);
                                }}
                              >
                                作废
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 业绩提成分配（财务/领导维护，作业人只读） */}
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle className="text-base">业绩提成分配</CardTitle>
              <CardDescription>
                由财务或管理层设定提成比例；可结算额度按已确认回款（{(summary.paymentRatioBps / 100).toFixed(1)}%）动态释放。
              </CardDescription>
            </div>
            <Badge variant="secondary">已分配 {(totalSplitBps / 100).toFixed(2)}%</Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.permissions.canManageSplits ? (
              // 财务/管理层编辑模式
              <div className="space-y-3">
                {splitDrafts.map((split, index) => (
                  <div
                    className="grid gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px_auto]"
                    key={`${split.userId}-${split.contributionRole}-${index}`}
                  >
                    <Select
                      value={split.userId}
                      onValueChange={(userId) =>
                        setSplitDrafts((current) =>
                          current.map((item, itemIndex) => (itemIndex === index ? { ...item, userId } : item))
                        )
                      }
                    >
                      <SelectTrigger aria-label={`第 ${index + 1} 条分配的收益人`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {summary.members.map((member) => (
                          <SelectItem key={member.id} value={member.id}>
                            {member.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={split.contributionRole}
                      onValueChange={(contributionRole) =>
                        setSplitDrafts((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, contributionRole: contributionRole as ContributionRole } : item
                          )
                        )
                      }
                    >
                      <SelectTrigger aria-label={`第 ${index + 1} 条分配的贡献岗位`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(ROLE_LABELS).map(([key, label]) => (
                          <SelectItem key={key} value={key}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      aria-label={`第 ${index + 1} 条分配的比例`}
                      type="number"
                      min="0.01"
                      max="100"
                      step="0.01"
                      value={(split.ratioBps / 100).toFixed(2)}
                      onChange={(event) => {
                        const ratioBps = Math.round(Number(event.target.value) * 100);
                        setSplitDrafts((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, ratioBps: Number.isFinite(ratioBps) ? ratioBps : 0 } : item
                          )
                        );
                      }}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`删除第 ${index + 1} 条分配`}
                      onClick={() => setSplitDrafts((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      ×
                    </Button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setSplitDrafts((current) => [
                        ...current,
                        { userId: summary.members[0]?.id ?? '', contributionRole: 'report_author', ratioBps: 0 },
                      ])
                    }
                  >
                    <Plus className="mr-2 h-4 w-4" />添加提成分配
                  </Button>
                  <Button
                    onClick={() => void saveSplits()}
                    disabled={savingSplits || totalSplitBps > 10000 || splitDrafts.some((split) => !split.userId || split.ratioBps <= 0)}
                  >
                    {savingSplits ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    保存提成分配
                  </Button>
                </div>
              </div>
            ) : null}

            {/* 提成结果展示卡片 */}
            {summary.splits.length > 0 ? (
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                {summary.splits.map((split) => (
                  <div key={split.id} className="flex flex-col justify-between rounded-md bg-muted/50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{split.userDisplayName}</span>
                      <Badge variant="outline">{ROLE_LABELS[split.contributionRole]} · {(split.ratioBps / 100).toFixed(1)}%</Badge>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between text-xs">
                      <span className="text-muted-foreground">全额提成: ￥{yuan(split.fullAmountCents)}</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        当前可结算: ￥{yuan(split.releasedAmountCents)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">尚未设置提成分配比例。</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 认领收款弹窗 */}
      <Dialog open={claimOpen} onOpenChange={setClaimOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>认领到账流水</DialogTitle>
            <DialogDescription>根据群内银行水单填报认领信息，提交后由财务核对入账。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="commercial-claim-amount">认领金额（元）</Label>
              <Input
                id="commercial-claim-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={claimAmount}
                onChange={(event) => setClaimAmount(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commercial-received-at">到账日期</Label>
              <Input
                id="commercial-received-at"
                type="date"
                value={receivedAt}
                onChange={(event) => setReceivedAt(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commercial-reference-number">付款方 / 银行流水号</Label>
              <Input
                id="commercial-reference-number"
                placeholder="例如：万科发展有限公司 或 工行流水987654"
                value={referenceNumber}
                onChange={(event) => setReferenceNumber(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commercial-claim-note">认领说明 / 备注</Label>
              <Textarea
                id="commercial-claim-note"
                placeholder="例如：万科翡翠四季首期评估款"
                value={claimNote}
                onChange={(event) => setClaimNote(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClaimOpen(false)}>取消</Button>
            <Button disabled={savingClaim} onClick={() => void submitClaim()}>
              {savingClaim ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Banknote className="mr-2 h-4 w-4" />}
              提交认领
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 财务驳回认领弹窗 */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>驳回认领申请</DialogTitle>
            <DialogDescription>请填写驳回原因，方便作业人知晓并重新核实。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reject-reason">驳回原因</Label>
              <Textarea
                id="reject-reason"
                placeholder="例如：经核对水单，该笔款项属于其他项目"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>取消</Button>
            <Button variant="destructive" disabled={savingReject || !rejectReason.trim()} onClick={() => void submitReject()}>
              {savingReject ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : '确认驳回'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>作废已确认收款</DialogTitle>
            <DialogDescription>作废后将从已确认回款、提成可结算额度和正式出具校验中扣除。</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-reason">作废原因</Label>
            <Textarea
              id="void-reason"
              placeholder="例如：银行流水误归属到本项目"
              value={voidReason}
              onChange={(event) => setVoidReason(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidOpen(false)}>取消</Button>
            <Button variant="destructive" disabled={savingVoid || !voidReason.trim()} onClick={() => void submitVoid()}>
              {savingVoid ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : '确认作废'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 起草/修改合同弹窗 */}
      <Dialog open={contractDialogOpen} onOpenChange={setContractDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>起草业务委托合同</DialogTitle>
            <DialogDescription>选择合同模板，系统将自动关联带入委托人与项目资料，生成合同草稿。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
            {templates.length > 0 && (
              <div className="space-y-2">
                <Label>选择合同模板</Label>
                <Select value={selectedTemplateId} onValueChange={(val) => handleTemplateChange(val)}>
                  <SelectTrigger>
                    <SelectValue placeholder="请选择模板" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>合同名称</Label>
                <Input value={contractDraftTitle} onChange={(e) => setContractDraftTitle(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>合同约定金额（元）</Label>
                <Input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={contractDraftAmount}
                  onChange={(e) => setContractDraftAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>合同主要条款与内容（已自动带入项目资料）</Label>
              <Textarea
                rows={8}
                className="font-mono text-xs"
                value={contractDraftContent}
                onChange={(e) => setContractDraftContent(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setContractDialogOpen(false)}>取消</Button>
            <Button disabled={savingContract} onClick={() => void saveContractDraft()}>
              {savingContract ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              保存合同草稿
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 签批通过弹窗 */}
      <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>合同审批签批</DialogTitle>
            <DialogDescription>确认同意签批后，系统将正式为该合同分配正式合同编号。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>审批意见</Label>
              <Input
                placeholder="例如：同意签批"
                value={approveComment}
                onChange={(e) => setApproveComment(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveDialogOpen(false)}>取消</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => void approveContract()}>
              <CheckCircle2 className="mr-2 h-4 w-4" />
              同意签批
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 驳回合同弹窗 */}
      <Dialog open={rejectContractOpen} onOpenChange={setRejectContractOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>驳回合同签批</DialogTitle>
            <DialogDescription>请填写驳回原因，退回给作业人修改草稿。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>驳回原因</Label>
              <Textarea
                placeholder="例如：收费金额不符合机构定价标准，请重新协商"
                value={rejectContractComment}
                onChange={(e) => setRejectContractComment(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectContractOpen(false)}>取消</Button>
            <Button variant="destructive" onClick={() => void rejectContract()}>
              确认驳回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 盖章归档弹窗 */}
      <Dialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>上传双方盖章归档件</DialogTitle>
            <DialogDescription>双方签字盖章完成后，在此登记归档，合同正式生效并锁定商务金额。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>盖章归档件文件名 / 扫描件说明</Label>
              <Input
                placeholder="例如：万科翡翠四季业务委托合同_双方盖章扫描件.pdf"
                value={archiveFileName}
                onChange={(e) => setArchiveFileName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>合同签署日期</Label>
              <Input
                type="date"
                value={archiveSignedAt}
                onChange={(e) => setArchiveSignedAt(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveDialogOpen(false)}>取消</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => void archiveContract()}>
              <FileCheck2 className="mr-2 h-4 w-4" />
              确认归档生效
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
