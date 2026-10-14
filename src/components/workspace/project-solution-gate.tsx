'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, PackageCheck, RefreshCw, ShieldX } from 'lucide-react';
import { toast } from 'sonner';

import { useCurrentUser } from '@/components/auth/require-role';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiGet, apiPost } from '@/lib/api-client';
import {
  isSolutionContractV2,
  METHOD_LABELS,
  parseSolutionContract,
  type MethodKey,
} from '@/lib/solution-contract';
import type { ContentVersion, ProjectSolutionBinding, SolutionVersion } from '@/types/institution-workflow';

export interface BindingResponse {
  binding: ProjectSolutionBinding | null;
  solutionVersion: SolutionVersion | null;
  contentVersions: ContentVersion[];
  files?: { calculationHash?: string; reportHash?: string };
  isProjectOwner?: boolean;
  canEditProjectData?: boolean;
}

interface ProjectSolutionGateProps {
  projectId: string;
  onReady: (binding: BindingResponse) => void;
}

export function ProjectSolutionGate({ projectId, onReady }: ProjectSolutionGateProps) {
  const { user, loading: userLoading } = useCurrentUser();
  const [solutions, setSolutions] = useState<SolutionVersion[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedMethods, setSelectedMethods] = useState<MethodKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [binding, setBinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isProjectOwner, setIsProjectOwner] = useState(false);
  const hasValuerRole = user?.businessRoles?.includes('valuer')
    ?? (user?.role === 'valuer' || user?.role === 'admin');
  const canBind = hasValuerRole && isProjectOwner;
  const selectedSolution = solutions.find((solution) => solution.id === selectedId) ?? null;
  const solutionContract = parseSolutionContract(selectedSolution?.contract);
  const usesMethodProfiles = isSolutionContractV2(solutionContract);
  const methodSelectionComplete = !usesMethodProfiles || (
    selectedMethods.length >= 1
    && selectedMethods.length <= 2
  );

  const toggleMethod = (method: MethodKey, checked: boolean) => {
    setSelectedMethods((current) => {
      if (!checked) return current.filter((item) => item !== method);
      if (current.includes(method) || current.length >= 2) return current;
      return [...current, method];
    });
  };

  useEffect(() => {
    if (userLoading) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      const current = await apiGet<BindingResponse>(`/api/projects/${projectId}/solution-binding`);
      if (cancelled) return;
      if (!current.ok) {
        setError(current.error);
        setLoading(false);
        return;
      }
      setIsProjectOwner(current.data.isProjectOwner === true);
      if (current.data.binding) {
        onReady(current.data);
        setLoading(false);
        return;
      }
      if (!hasValuerRole || !current.data.isProjectOwner) {
        setLoading(false);
        return;
      }

      const available = await apiGet<{ solutions: SolutionVersion[] }>('/api/institution/solutions?status=published');
      if (cancelled) return;
      if (!available.ok) {
        setError(available.error);
      } else {
        setSolutions(available.data.solutions);
        setSelectedId((currentId) => currentId || available.data.solutions[0]?.id || '');
      }
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [hasValuerRole, onReady, projectId, reloadKey, userLoading]);

  const bind = async () => {
    if (!selectedId || !methodSelectionComplete) return;
    setBinding(true);
    const result = await apiPost<BindingResponse>(`/api/projects/${projectId}/solution-binding`, {
      solutionVersionId: selectedId,
      contentVersionIds: [],
      selectedMethods: usesMethodProfiles ? selectedMethods : undefined,
    });
    setBinding(false);
    if (!result.ok) return toast.error('初始化机构方案失败', { description: result.error });
    toast.success('项目方案已初始化', { description: '已生成独立的 Excel 和 Word 项目副本' });
    onReady(result.data);
  };

  if (loading || userLoading) return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />正在检查项目方案...</div>;

  if (error) return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-lg bg-destructive/10 text-destructive"><AlertTriangle className="h-5 w-5" /></div>
          <CardTitle>无法读取项目方案</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent><Button variant="outline" onClick={() => setReloadKey((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />重试</Button></CardContent>
      </Card>
    </div>
  );

  if (!canBind) return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ShieldX className="h-5 w-5" /></div>
          <CardTitle>项目尚未初始化</CardTitle>
          <CardDescription>当前账号只能查看或复核已初始化的项目。请由该项目的作业人员先绑定已发布方案。</CardDescription>
        </CardHeader>
      </Card>
    </div>
  );

  return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-lg bg-warning-soft text-warning"><AlertTriangle className="h-5 w-5" /></div>
          <CardTitle>此项目还没有绑定机构方案</CardTitle>
          <CardDescription>请选择一个已发布方案，系统会创建项目自己的 calculation.xlsx 和 report.docx。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {solutions.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">当前没有已发布方案。请先由机构管理员在“机构方案”中上传并发布 Excel 和 Word。</p>
          ) : (
            <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={selectedId} onChange={(event) => {
              setSelectedId(event.target.value);
              setSelectedMethods([]);
            }}>
              {solutions.map((solution) => <option key={solution.id} value={solution.id}>{solution.name} · 版本 {solution.versionNumber}</option>)}
            </select>
          )}
          {usesMethodProfiles && (
            <div className="space-y-3">
              <p className="text-sm font-medium">采用估价方法</p>
              <div className="grid gap-2 sm:grid-cols-3">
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
          <Button className="w-full" onClick={bind} disabled={!selectedId || binding || !methodSelectionComplete}>
            {binding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-2 h-4 w-4" />}
            选择方案并初始化项目
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
