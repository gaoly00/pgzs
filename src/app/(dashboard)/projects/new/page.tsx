'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, FilePlus2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { RequireRole } from '@/components/auth/require-role';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Checkbox } from '@/components/ui/checkbox';
import { apiGet } from '@/lib/api-client';
import {
  isSolutionContractV2,
  METHOD_LABELS,
  parseSolutionContract,
  type MethodKey,
} from '@/lib/solution-contract';
import type { ProjectValuationType } from '@/types';
import type { SolutionVersion } from '@/types/institution-workflow';
import { useSmartValStore } from '@/store';

function NewProjectForm() {
  const router = useRouter();
  const createProject = useSmartValStore((state) => state.createProjectViaAPI);
  const [solutions, setSolutions] = useState<SolutionVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);

  const [name, setName] = useState('');
  const [projectNumber, setProjectNumber] = useState('');
  const [projectType, setProjectType] = useState<ProjectValuationType>('market-value');
  const [solutionVersionId, setSolutionVersionId] = useState('');
  const [selectedMethods, setSelectedMethods] = useState<MethodKey[]>([]);

  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    apiGet<{ solutions: SolutionVersion[] }>('/api/institution/solutions?status=published').then((result) => {
      if (result.ok) {
        setSolutions(result.data.solutions);
        setSolutionVersionId(result.data.solutions[0]?.id ?? '');
      } else {
        toast.error('读取机构方案失败', { description: result.error });
      }
      setLoading(false);
    });
  }, []);

  const selectedSolution = useMemo(
    () => solutions.find((solution) => solution.id === solutionVersionId) ?? null,
    [solutionVersionId, solutions],
  );
  const solutionContract = useMemo(
    () => parseSolutionContract(selectedSolution?.contract),
    [selectedSolution],
  );
  const usesMethodProfiles = isSolutionContractV2(solutionContract);

  useEffect(() => {
    setSelectedMethods([]);
  }, [solutionVersionId]);

  const toggleMethod = (method: MethodKey, checked: boolean) => {
    setSelectedMethods((current) => {
      if (!checked) return current.filter((item) => item !== method);
      if (current.includes(method) || current.length >= 2) return current;
      return [...current, method];
    });
  };

  const firstStepComplete = useMemo(() => Boolean(
    name.trim()
    && projectNumber.trim()
    && solutionVersionId
    && (!usesMethodProfiles || (
      selectedMethods.length >= 1
      && selectedMethods.length <= 2
    )),
  ), [name, projectNumber, selectedMethods.length, solutionVersionId, usesMethodProfiles]);

  const submit = async () => {
    if (!firstStepComplete || !clientName.trim() || saving) return;
    setSaving(true);
    try {
      const id = await createProject({
        name: name.trim(),
        projectNumber: projectNumber.trim(),
        projectType,
        valuationMethods: usesMethodProfiles ? selectedMethods : [],
        solutionVersionId,
        selectedMethods: usesMethodProfiles ? selectedMethods : undefined,
        basicInfo: {
          clientInfo: {
            clientName: clientName.trim(),
            clientContact: clientContact.trim(),
            clientPhone: clientPhone.trim(),
            clientAddress: clientAddress.trim(),
          },
          notes: notes.trim(),
        },
      });
      toast.success('项目已创建，Excel 与 Word 副本已初始化');
      router.replace(`/projects/${id}/calculation`);
    } catch (error) {
      toast.error('创建项目失败', {
        description: error instanceof Error ? error.message : undefined,
      });
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-muted/30 p-6">
      <Card className="w-full max-w-3xl">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle>新建估价项目</CardTitle>
              <CardDescription className="mt-1">
                创建前一次填写完整项目资料，完成后直接进入综合测算。
              </CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-xs">
              <span className={step === 1 ? 'font-medium text-primary' : 'text-muted-foreground'}>1 项目资料</span>
              <span className="text-muted-foreground">→</span>
              <span className={step === 2 ? 'font-medium text-primary' : 'text-muted-foreground'}>2 委托信息</span>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {step === 1 ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-2">
                  <Label>
                    项目名称 *
                    <span className="ml-2 text-xs font-normal text-muted-foreground">（该信息会自动链接到合同当中）</span>
                  </Label>
                  <Input value={name} onChange={(event) => setName(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>项目编号 *</Label>
                  <Input value={projectNumber} onChange={(event) => setProjectNumber(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>业务类型 *</Label>
                  <Select value={projectType} onValueChange={(value) => setProjectType(value as ProjectValuationType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="market-value">市场价值评估</SelectItem>
                      <SelectItem value="rent-evaluation">租金评估</SelectItem>
                      <SelectItem value="land-value-added-tax">土地增值税课税评估</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>机构方案版本 *</Label>
                  {loading ? (
                    <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />正在加载…
                    </div>
                  ) : (
                    <select
                      className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                      value={solutionVersionId}
                      onChange={(event) => setSolutionVersionId(event.target.value)}
                    >
                      {solutions.map((solution) => (
                        <option key={solution.id} value={solution.id}>
                          {solution.name} · 版本 {solution.versionNumber}
                        </option>
                      ))}
                    </select>
                  )}
                  {!loading && solutions.length === 0 && (
                    <p className="text-xs text-destructive">没有已发布方案，请先到“系统管理 → 机构方案”发布一个版本。</p>
                  )}
                </div>
                {usesMethodProfiles && (
                  <div className="col-span-2 space-y-3">
                    <Label>采用估价方法 *</Label>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {solutionContract.supportedMethods.map((method) => (
                        <label key={method} className="flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
                          <Checkbox
                            checked={selectedMethods.includes(method)}
                            disabled={!selectedMethods.includes(method) && selectedMethods.length >= 2}
                            onCheckedChange={(checked) => toggleMethod(method, checked === true)}
                          />
                          {METHOD_LABELS[method]}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <Button className="w-full" onClick={() => setStep(2)} disabled={!firstStepComplete || loading}>
                下一步：填写委托信息<ChevronRight className="ml-2 h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 text-xs text-muted-foreground">
                  项目创建时填写，后续发生变更可在项目资料中修改。该模块信息会自动链接到合同当中。
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>委托人名称 / 姓名 *</Label>
                  <Input value={clientName} onChange={(event) => setClientName(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>联系人</Label>
                  <Input value={clientContact} onChange={(event) => setClientContact(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>联系电话</Label>
                  <Input value={clientPhone} onChange={(event) => setClientPhone(event.target.value)} />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>委托人通讯地址</Label>
                  <Input value={clientAddress} onChange={(event) => setClientAddress(event.target.value)} />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>项目备注</Label>
                  <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} />
                </div>
              </div>
              <div className="flex gap-3">
                <Button className="flex-1" variant="outline" onClick={() => setStep(1)} disabled={saving}>
                  <ChevronLeft className="mr-2 h-4 w-4" />返回修改项目资料
                </Button>
                <Button className="flex-1" onClick={submit} disabled={saving || !clientName.trim()}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FilePlus2 className="mr-2 h-4 w-4" />}
                  创建并进入综合测算
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function NewProjectPage() {
  return (
    <RequireRole allowedRoles={['admin', 'manager', 'valuer']}>
      <NewProjectForm />
    </RequireRole>
  );
}
