'use client';

import { use, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Eye, Loader2, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiGet, apiPost } from '@/lib/api-client';
import {
  isSolutionContractV2,
  METHOD_LABELS,
  parseSolutionContract,
  type MethodKey,
} from '@/lib/solution-contract';
import { useSmartValStore } from '@/store';
import type { BindingResponse } from '@/components/workspace/project-solution-gate';
import type { ProjectValuationType } from '@/types';

export default function BasicInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const project = useSmartValStore((state) => state.projects.find((item) => item.id === id));
  const updateProject = useSmartValStore((state) => state.updateProject);
  const updateBasicInfo = useSmartValStore((state) => state.updateBasicInfo);
  const syncProjectToServer = useSmartValStore((state) => state.syncProjectToServer);

  const [name, setName] = useState(project?.name ?? '');
  const [projectNumber, setProjectNumber] = useState(project?.projectNumber ?? '');
  const [projectType, setProjectType] = useState<ProjectValuationType>(
    project?.projectType === 'real-estate' || project?.projectType === 'land'
      ? 'market-value'
      : project?.projectType ?? 'market-value',
  );
  const [clientName, setClientName] = useState(project?.basicInfo?.clientInfo?.clientName ?? '');
  const [clientContact, setClientContact] = useState(project?.basicInfo?.clientInfo?.clientContact ?? '');
  const [clientPhone, setClientPhone] = useState(project?.basicInfo?.clientInfo?.clientPhone ?? '');
  const [clientAddress, setClientAddress] = useState(project?.basicInfo?.clientInfo?.clientAddress ?? '');
  const [notes, setNotes] = useState(project?.basicInfo?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [bindingInfo, setBindingInfo] = useState<BindingResponse | null>(null);
  const [bindingLoading, setBindingLoading] = useState(true);
  const [methodDraft, setMethodDraft] = useState<MethodKey[]>([]);
  const [changingMethods, setChangingMethods] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBindingLoading(true);
    void apiGet<BindingResponse>(`/api/projects/${id}/solution-binding`).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setBindingInfo(result.data);
        setMethodDraft(result.data.binding?.methodSelection ?? []);
      }
      setBindingLoading(false);
    });
    return () => { cancelled = true; };
  }, [id]);

  const isOwner = bindingInfo?.isProjectOwner === true;
  const isWorkflowEditable = bindingInfo?.canEditProjectData === true;
  const isReadOnly = bindingLoading || !isWorkflowEditable;

  const solutionContract = parseSolutionContract(bindingInfo?.solutionVersion?.contract);
  const usesMethodProfiles = isSolutionContractV2(solutionContract);
  const currentMethods = bindingInfo?.binding?.methodSelection ?? [];
  const canChangeMethods = isOwner && isWorkflowEditable;
  const methodDirty = JSON.stringify(methodDraft) !== JSON.stringify(currentMethods);
  const methodSelectionComplete = methodDraft.length >= 1 && methodDraft.length <= 2;

  const toggleMethod = (method: MethodKey, checked: boolean) => {
    if (isReadOnly) return;
    setMethodDraft((current) => {
      if (!checked) return current.filter((item) => item !== method);
      if (current.includes(method) || current.length >= 2) return current;
      return [...current, method];
    });
  };

  const complete = Boolean(
    name.trim()
    && projectNumber.trim()
    && clientName.trim(),
  );

  const dirty = useMemo(() => {
    if (!project) return false;
    return name !== (project.name ?? '')
      || projectNumber !== (project.projectNumber ?? '')
      || projectType !== project.projectType
      || clientName !== (project.basicInfo?.clientInfo?.clientName ?? '')
      || clientContact !== (project.basicInfo?.clientInfo?.clientContact ?? '')
      || clientPhone !== (project.basicInfo?.clientInfo?.clientPhone ?? '')
      || clientAddress !== (project.basicInfo?.clientInfo?.clientAddress ?? '')
      || notes !== (project.basicInfo?.notes ?? '');
  }, [clientAddress, clientContact, clientName, clientPhone, name, notes, project, projectNumber, projectType]);

  const save = async () => {
    if (isReadOnly || !project || !complete || saving) return;
    setSaving(true);
    try {
      updateProject(id, {
        name: name.trim(),
        projectNumber: projectNumber.trim(),
        projectType,
      });
      updateBasicInfo(id, {
        ...project.basicInfo,
        clientInfo: {
          ...project.basicInfo?.clientInfo,
          clientName: clientName.trim(),
          clientContact: clientContact.trim(),
          clientPhone: clientPhone.trim(),
          clientAddress: clientAddress.trim(),
        },
        notes: notes.trim(),
      });
      await syncProjectToServer(id);
      toast.success('项目基础信息已保存');
    } catch {
      toast.error('保存项目基础信息失败');
    } finally {
      setSaving(false);
    }
  };

  const changeMethods = async () => {
    if (isReadOnly || !bindingInfo?.binding || !bindingInfo.solutionVersion || !methodDirty || !methodSelectionComplete || changingMethods) return;
    const confirmed = window.confirm(
      '确定修改本项目的估价方法吗？\n\n系统会保留当前 calculation.xlsx 的已填写内容，只调整方法开关和工作表显示状态；原测算表会自动备份到 Versions 目录。\n\n报告不会自动覆盖，修改后请到“估价报告”页重新套用模板或刷新报告。',
    );
    if (!confirmed) return;
    const toastId = toast.loading('正在调整项目估价方法，请稍等', {
      description: '系统正在保留现有测算内容，并调整方法开关和工作表显示。',
    });
    setChangingMethods(true);
    const result = await apiPost<BindingResponse>(`/api/projects/${id}/solution-binding`, {
      solutionVersionId: bindingInfo.binding.solutionVersionId,
      contentVersionIds: bindingInfo.binding.contentVersionIds,
      selectedMethods: methodDraft,
    });
    setChangingMethods(false);
    if (!result.ok) {
      toast.error('修改估价方法失败', { id: toastId, description: result.error });
      return;
    }
    toast.success('估价方法已修改', {
      id: toastId,
      description: '测算表内容已保留，方法开关和工作表显示已更新；报告请按需要重新套用模板。',
    });
    setBindingInfo(result.data);
    setMethodDraft(result.data.binding?.methodSelection ?? []);
    window.location.assign(`/projects/${id}/calculation`);
  };

  if (!project) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">项目未找到</div>;
  }

  return (
    <div className="h-full overflow-auto bg-muted/30 p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">项目基础信息</h1>
              {isReadOnly && (
                <Badge variant="secondary" className="gap-1 bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                  <Eye className="h-3.5 w-3.5" />
                  {!isOwner ? '只读监察模式' : '流程冻结中'}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              这里维护项目管理与委托基础信息；凭据与原始资料请在「资料库」中上传管理，专业测算数据在「综合测算」中维护。
            </p>
          </div>
          {!isReadOnly && (
            <Button onClick={save} disabled={!dirty || !complete || saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              保存修改
            </Button>
          )}
        </div>

        {isReadOnly && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {!isOwner
              ? '您当前以管理/监察身份查看此项目，所有信息处于只读保护状态（非项目负责人无法直接修改源数据）。'
              : '当前项目已提交审核或进入后续流程，基础信息已冻结。如需修改，请等待审核退回。'}
          </div>
        )}

        {!isReadOnly && !complete && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            项目名称、项目编号和委托人名称尚未填写完整，补充后才能保存。
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">项目基本信息</CardTitle>
            <CardDescription>用于项目识别、列表检索和报告文件命名。</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-2">
              <Label>
                项目名称 *
                <span className="ml-2 text-xs font-normal text-muted-foreground">（该信息会自动链接到合同当中）</span>
              </Label>
              <Input
                value={name}
                disabled={isReadOnly}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>项目编号 *</Label>
              <Input
                value={projectNumber}
                disabled={isReadOnly}
                onChange={(event) => setProjectNumber(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>业务类型 *</Label>
              <Select
                value={projectType}
                disabled={isReadOnly}
                onValueChange={(value) => setProjectType(value as ProjectValuationType)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="market-value">市场价值评估</SelectItem>
                  <SelectItem value="rent-evaluation">租金评估</SelectItem>
                  <SelectItem value="land-value-added-tax">土地增值税课税评估</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {usesMethodProfiles && bindingInfo?.binding && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">估价方法</CardTitle>
              <CardDescription>
                当前项目绑定方案：{bindingInfo.solutionVersion?.name ?? '未知方案'} · 版本 {bindingInfo.solutionVersion?.versionNumber ?? '-'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {bindingLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />正在读取估价方法...
                </div>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {solutionContract.supportedMethods.map((method) => (
                      <label key={method} className={`flex h-10 items-center gap-2 rounded-md border px-3 text-sm ${canChangeMethods ? '' : 'bg-muted/40 text-muted-foreground'}`}>
                        <Checkbox
                          checked={methodDraft.includes(method)}
                          disabled={!canChangeMethods || changingMethods || (!methodDraft.includes(method) && methodDraft.length >= 2)}
                          onCheckedChange={(checked) => toggleMethod(method, checked === true)}
                        />
                        {METHOD_LABELS[method]}
                      </label>
                    ))}
                  </div>
                  {canChangeMethods && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm text-muted-foreground">
                        修改后会保留当前 Excel 已填写内容，只调整方法开关和 Sheet 显隐；报告需要到“估价报告”页重新套用模板或刷新。
                      </p>
                      <Button onClick={changeMethods} disabled={!methodDirty || !methodSelectionComplete || changingMethods}>
                        {changingMethods ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                        应用方法调整
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">委托信息</CardTitle>
            <CardDescription>项目创建时填写，后续发生变更可在这里修改。该模块信息会自动链接到合同当中。</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-2">
              <Label>委托人名称 / 姓名 *</Label>
              <Input
                value={clientName}
                disabled={isReadOnly}
                onChange={(event) => setClientName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>联系人</Label>
              <Input
                value={clientContact}
                disabled={isReadOnly}
                onChange={(event) => setClientContact(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>联系电话</Label>
              <Input
                value={clientPhone}
                disabled={isReadOnly}
                onChange={(event) => setClientPhone(event.target.value)}
              />
            </div>
            <div className="col-span-2 space-y-2">
              <Label>委托人通讯地址</Label>
              <Input
                value={clientAddress}
                disabled={isReadOnly}
                onChange={(event) => setClientAddress(event.target.value)}
              />
            </div>
            <div className="col-span-2 space-y-2">
              <Label>项目备注</Label>
              <Textarea
                value={notes}
                disabled={isReadOnly}
                onChange={(event) => setNotes(event.target.value)}
                rows={4}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
