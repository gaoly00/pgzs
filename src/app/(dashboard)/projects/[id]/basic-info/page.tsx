'use client';

import { useState, useMemo, use, useRef, useCallback } from 'react';
import { useSmartValStore } from '@/store';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import type { BasicInfo } from '@/types';
import {
  ProjectValuationType,
  ValuationMethodKey,
  VALUATION_METHODS_CONFIG,
} from '@/types';

// ── Options ──────────────────────────────────────────────
const PURPOSE_PREDEFINED = ['市场价值', '课税', '租金', '抵押', '司法'] as const;
const PURPOSE_OPTIONS = [...PURPOSE_PREDEFINED, '其他'] as const;
// ── Tiny field ───────────────────────────────────────────
function Field({ label, htmlFor, children, className = '' }: { label: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`}>
      <label htmlFor={htmlFor} className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function inputCl(base = '') {
  return `w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none transition-all focus:border-primary/50 focus:ring-2 focus:ring-primary/10 placeholder:text-muted-foreground ${base}`;
}

function underlineCl(base = '') {
  return `w-full border-b border-border bg-transparent py-2 text-sm text-foreground outline-none transition-all focus:border-primary placeholder:text-muted-foreground ${base}`;
}

// ── Page ──────────────────────────────────────────────────
export default function BasicInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const project = useSmartValStore((s) => s.projects.find((p) => p.id === id));
  const updateProject = useSmartValStore((s) => s.updateProject);
  const updateValuationMethods = useSmartValStore((s) => s.updateValuationMethods);
  const updateBasicInfo = useSmartValStore((s) => s.updateBasicInfo);
  const syncProjectToServer = useSmartValStore((s) => s.syncProjectToServer);

  const [projectName, setProjectName] = useState(project?.name || '');
  const [projectNumber, setProjectNumber] = useState(project?.projectNumber || '');
  const [projectType, setProjectType] = useState<ProjectValuationType>(project?.projectType || 'real-estate');
  const [valuationMethods, setValuationMethods] = useState<ValuationMethodKey[]>(project?.valuationMethods || []);
  const [valuationDate, setValuationDate] = useState(project?.valuationDate || new Date().toISOString().split('T')[0]);

  const [form, setForm] = useState<BasicInfo>(() => project?.basicInfo || {});
  const [isSaving, setIsSaving] = useState(false);

  // ── 撤销栈 ──
  type Snapshot = {
    projectName: string; projectNumber: string; projectType: ProjectValuationType;
    valuationDate: string; valuationMethods: ValuationMethodKey[]; form: BasicInfo;
  };
  const undoStack = useRef<Snapshot[]>([]);
  const [undoCount, setUndoCount] = useState(0);

  const pushSnapshot = useCallback(() => {
    undoStack.current.push({
      projectName, projectNumber, projectType, valuationDate, valuationMethods,
      form: JSON.parse(JSON.stringify(form)),
    });
    if (undoStack.current.length > 50) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  }, [projectName, projectNumber, projectType, valuationDate, valuationMethods, form]);

  const undo = useCallback(() => {
    const snap = undoStack.current.pop();
    if (!snap) return;
    setProjectName(snap.projectName);
    setProjectNumber(snap.projectNumber);
    setProjectType(snap.projectType);
    setValuationDate(snap.valuationDate);
    setValuationMethods(snap.valuationMethods);
    setForm(snap.form);
    setUndoCount(undoStack.current.length);
  }, []);

  const discardAll = useCallback(() => {
    if (!project) return;
    setProjectName(project.name || '');
    setProjectNumber(project.projectNumber || '');
    setProjectType(project.projectType || 'real-estate');
    setValuationDate(project.valuationDate || new Date().toISOString().split('T')[0]);
    setValuationMethods(project.valuationMethods || []);
    setForm(project.basicInfo || {});
    undoStack.current = [];
    setUndoCount(0);
  }, [project]);

  const isDirty = useMemo(() => {
    if (!project) return false;
    return (
      projectName !== (project.name || '') || projectNumber !== (project.projectNumber || '') ||
      projectType !== project.projectType || valuationDate !== (project.valuationDate || '') ||
      JSON.stringify(valuationMethods) !== JSON.stringify(project.valuationMethods || []) ||
      JSON.stringify(form) !== JSON.stringify(project.basicInfo || {})
    );
  }, [project, projectName, projectNumber, projectType, valuationDate, valuationMethods, form]);

  const certType = form.certificate?.certType;
  const isSeparate = certType === 'separate';
  const purposeOther = !!form.valuationPurpose && !(PURPOSE_PREDEFINED as readonly string[]).includes(form.valuationPurpose);
  const availMethods = VALUATION_METHODS_CONFIG[projectType];

  const up = useCallback((patch: Partial<BasicInfo>) => {
    pushSnapshot(); setForm((p) => ({ ...p, ...patch }));
  }, [pushSnapshot]);
  const upClient = useCallback((patch: Partial<NonNullable<BasicInfo['clientInfo']>>) => {
    pushSnapshot(); setForm((p) => ({ ...p, clientInfo: { ...p.clientInfo, ...patch } }));
  }, [pushSnapshot]);
  const upCert = useCallback((patch: Partial<NonNullable<BasicInfo['certificate']>>) => {
    pushSnapshot(); setForm((p) => ({ ...p, certificate: { ...p.certificate, ...patch } }));
  }, [pushSnapshot]);

  // ── 自定义字段 ──
  const getExtras = (sectionKey: string): Record<string, string> =>
    form.sectionExtras?.[sectionKey] || {};

  const setExtras = (sectionKey: string, extras: Record<string, string>) => {
    pushSnapshot();
    setForm((p) => ({ ...p, sectionExtras: { ...p.sectionExtras, [sectionKey]: extras } }));
  };

  const addExtraField = (sectionKey: string) => {
    const extras = { ...getExtras(sectionKey) };
    let n = 1;
    while (extras[`新字段${n}`] !== undefined) n++;
    extras[`新字段${n}`] = '';
    setExtras(sectionKey, extras);
  };

  const updateExtraKey = (sectionKey: string, oldKey: string, newKey: string) => {
    const extras = { ...getExtras(sectionKey) };
    if (oldKey === newKey) return;
    const value = extras[oldKey] || '';
    delete extras[oldKey];
    extras[newKey] = value;
    setExtras(sectionKey, extras);
  };

  const updateExtraValue = (sectionKey: string, key: string, value: string) => {
    const extras = { ...getExtras(sectionKey) };
    extras[key] = value;
    setExtras(sectionKey, extras);
  };

  const deleteExtraField = (sectionKey: string, key: string) => {
    const extras = { ...getExtras(sectionKey) };
    delete extras[key];
    setExtras(sectionKey, extras);
  };

  // ── 自定义字段组件 ──
  function SectionExtras({ sectionKey }: { sectionKey: string }) {
    const extras = getExtras(sectionKey);
    const entries = Object.entries(extras);

    return (
      <div className="pt-4 mt-4 border-t border-slate-100/50">
        {entries.length > 0 && (
          <div className="grid grid-cols-2 gap-4 mb-4">
            {entries.map(([key, value]) => (
              <div key={key} className="flex items-center gap-2">
                <input
                  value={key}
                  onChange={(e) => updateExtraKey(sectionKey, key, e.target.value)}
                  placeholder="字段名"
                  className="w-1/3 rounded-lg border border-border/60 bg-slate-50/50 px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-slate-400"
                />
                <input
                  value={value}
                  onChange={(e) => updateExtraValue(sectionKey, key, e.target.value)}
                  placeholder="字段值"
                  className="flex-1 rounded-lg border border-border/60 bg-slate-50/50 px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-slate-400"
                />
                <button
                  type="button"
                  onClick={() => deleteExtraField(sectionKey, key)}
                  className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-slate-300 hover:text-red-400 hover:bg-red-50 transition-all text-xs"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => addExtraField(sectionKey)}
          className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors"
        >
          <span className="text-base leading-none">+</span> 添加字段
        </button>
      </div>
    );
  }

  const handleTypeChange = (t: ProjectValuationType) => {
    pushSnapshot();
    setProjectType(t);
    setValuationMethods(VALUATION_METHODS_CONFIG[t].map((m) => m.key));
  };
  const toggleMethod = (k: ValuationMethodKey) => {
    pushSnapshot();
    setValuationMethods((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const handleSave = async () => {
    if (!project || isSaving) return;
    setIsSaving(true);
    try {
      updateProject(id, { name: projectName.trim() || '新项目', projectNumber, projectType, valuationDate });
      updateValuationMethods(id, valuationMethods);
      updateBasicInfo(id, form);
      await syncProjectToServer(id);
      undoStack.current = [];
      setUndoCount(0);
      toast.success('基础信息已保存');
    } catch {
      toast.error('保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  if (!project) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        项目未找到
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto bg-background font-sans text-foreground antialiased">

      {/* ── Sticky Header ── */}
      <header className="sticky top-0 z-50 w-full border-b border-border bg-card/90 backdrop-blur-md px-6 py-3">
        <div className="flex w-full items-center justify-end gap-3">
          {undoCount > 0 && (
            <button
              onClick={undo}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-muted-foreground hover:bg-muted transition-all"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
              撤销
            </button>
          )}
          {isDirty && (
            <button
              onClick={discardAll}
              className="rounded-lg px-4 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/5 transition-all"
            >
              放弃修改
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={!isDirty || isSaving}
            className={`rounded-lg px-6 py-1.5 text-xs font-medium text-white shadow-sm transition-all active:scale-95 ${
              isDirty && !isSaving
                ? 'bg-primary hover:bg-primary/90'
                : 'bg-muted text-muted-foreground cursor-not-allowed shadow-none'
            }`}
          >
            {isSaving ? '保存中…' : '保存所有修改'}
          </button>
        </div>
      </header>

      {/* ── Body ── */}
      <div className="px-8 py-5 space-y-8">

        {/* ====== Section 1: 项目信息 ====== */}
        <section className="bg-card rounded-xl border border-border/60 overflow-hidden">
          <div className="p-5 space-y-6">
            <h2 className="text-base font-semibold text-foreground">项目信息</h2>
            <p className="text-xs text-muted-foreground -mt-4">设定项目的基本属性，系统将根据此信息自动适配计算模型。</p>

          <div className="grid grid-cols-2 gap-8">
            <div className="col-span-2 space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">项目全称</label>
              <Input value={projectName} onChange={(e) => { pushSnapshot(); setProjectName(e.target.value); }} placeholder="输入项目全称，例如：XX市XX路抵押评估项目" className={inputCl()} />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">项目编号</label>
              <Input value={projectNumber} onChange={(e) => { pushSnapshot(); setProjectNumber(e.target.value); }} placeholder="2026-VJ-001" className={inputCl('shadow-none')} />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">业务类型</label>
              <Select value={projectType} onValueChange={(v) => handleTypeChange(v as ProjectValuationType)}>
                <SelectTrigger className={inputCl('shadow-none')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="real-estate">房地产项目</SelectItem>
                  <SelectItem value="land">土地项目</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">价值时点</label>
              <Input type="date" value={valuationDate} onChange={(e) => { pushSnapshot(); setValuationDate(e.target.value); }} className={inputCl('shadow-none')} />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">估价目的</label>
              <Select value={purposeOther ? '其他' : (form.valuationPurpose || '')} onValueChange={(v) => up({ valuationPurpose: v })}>
                <SelectTrigger className={inputCl('shadow-none')}>
                  <SelectValue placeholder="选择估价目的" />
                </SelectTrigger>
                <SelectContent>
                  {PURPOSE_OPTIONS.map((o) => (<SelectItem key={o} value={o}>{o}</SelectItem>))}
                </SelectContent>
              </Select>
              {purposeOther && (
                <Input value={form.valuationPurpose || ''} onChange={(e) => up({ valuationPurpose: e.target.value })} placeholder="请输入自定义估价目的" className={inputCl('shadow-none mt-2')} />
              )}
            </div>
            <div className="col-span-2 space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">估价方法</label>
              <div className="flex flex-wrap gap-2">
                {availMethods.map((m) => {
                  const active = valuationMethods.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => toggleMethod(m.key)}
                      className={`rounded-lg px-4 py-1.5 text-xs font-bold transition-all ${
                        active
                          ? 'bg-slate-900 text-white shadow-md'
                          : 'border border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <SectionExtras sectionKey="project" />
          </div>
        </section>

        {/* ====== Section 2: 委托人信息 ====== */}
        <section className="bg-card rounded-xl border border-border/60 overflow-hidden">
          <div className="p-5 space-y-6">
            <h2 className="text-base font-semibold text-foreground">委托人信息</h2>
            <p className="text-xs text-muted-foreground -mt-4">填写委托方基本信息，用于报告抬头与联系方式。</p>
          <div className="grid grid-cols-2 gap-8">
            <div className="col-span-2 space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">名称 / 姓名</label>
              <Input value={form.clientInfo?.clientName || ''} onChange={(e) => upClient({ clientName: e.target.value })} placeholder="委托单位全称或个人姓名" className={inputCl()} />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">联系人</label>
              <Input value={form.clientInfo?.clientContact || ''} onChange={(e) => upClient({ clientContact: e.target.value })} placeholder="联系人姓名" className={inputCl('shadow-none')} />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">联系电话</label>
              <Input type="tel" value={form.clientInfo?.clientPhone || ''} onChange={(e) => upClient({ clientPhone: e.target.value })} placeholder="联系电话" className={inputCl('shadow-none')} />
            </div>
            <div className="col-span-2 space-y-2">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">通讯地址</label>
              <Input value={form.clientInfo?.clientAddress || ''} onChange={(e) => upClient({ clientAddress: e.target.value })} placeholder="委托人通讯地址" className={inputCl('shadow-none')} />
            </div>
          </div>
          <SectionExtras sectionKey="client" />
          </div>
        </section>

        {/* ====== Section 3: 估价对象信息 ====== */}
        <section className="bg-card rounded-xl border border-border/60 overflow-hidden">
          <div className="p-5 space-y-6">
            <h2 className="text-base font-semibold text-foreground">估价对象信息</h2>
            <p className="text-xs text-muted-foreground -mt-4">记录估价对象的实物状况与区位特征，是估价计算的基础数据。</p>
          {/* 权属证书信息 */}
          <div>
            <div className="mb-8">
              <h3 className="text-lg font-black tracking-tighter">权属证书信息</h3>
              <p className="mt-1 text-xs text-muted-foreground">证书类型决定下方填写字段，切换时已填内容不会丢失。</p>
            </div>

            {/* 证书类型 — 第一个表单字段 */}
            <div className="max-w-xs mb-8">
              <label className="block text-xs font-black uppercase tracking-[0.2em] text-muted-foreground mb-2">证书类型</label>
              <Select value={certType || 'unified'} onValueChange={(v) => upCert({ certType: v as 'unified' | 'separate' })}>
                <SelectTrigger className={inputCl('shadow-none')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unified">不动产权证</SelectItem>
                  <SelectItem value="separate">房产证 + 土地证</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ========== 不动产权证 ========== */}
            {!isSeparate && (
              <div className="grid grid-cols-2 gap-x-8 gap-y-10">
                <Field label="不动产权证号" htmlFor="cno">
                  <Input id="cno" value={form.certificate?.certNo || ''} onChange={(e) => upCert({ certNo: e.target.value })} placeholder="不动产权证编号" className={underlineCl()} />
                </Field>
                <Field label="权利人" htmlFor="ow">
                  <Input id="ow" value={form.certificate?.owner || ''} onChange={(e) => upCert({ owner: e.target.value })} placeholder="权利人姓名或名称" className={underlineCl()} />
                </Field>
                <Field label="共有情况" htmlFor="co">
                  <Input id="co" value={form.certificate?.coOwnership || ''} onChange={(e) => upCert({ coOwnership: e.target.value })} placeholder="如：单独所有、共同共有" className={underlineCl()} />
                </Field>
                <Field label="权利类型" htmlFor="rt">
                  <Input id="rt" value={form.certificate?.rightType || ''} onChange={(e) => upCert({ rightType: e.target.value })} placeholder="如：国有建设用地使用权/房屋所有权" className={underlineCl()} />
                </Field>
                <Field label="权利性质" htmlFor="rn">
                  <Input id="rn" value={form.certificate?.rightNature || ''} onChange={(e) => upCert({ rightNature: e.target.value })} placeholder="如：出让、划拨" className={underlineCl()} />
                </Field>
                <Field label="用途" htmlFor="usg">
                  <Input id="usg" value={form.certificate?.usage || ''} onChange={(e) => upCert({ usage: e.target.value })} placeholder="证载用途" className={underlineCl()} />
                </Field>
                <div className="col-span-2">
                  <Field label="坐落" htmlFor="loc">
                    <Input id="loc" value={form.certificate?.location || ''} onChange={(e) => upCert({ location: e.target.value })} placeholder="不动产坐落位置" className={underlineCl()} />
                  </Field>
                </div>
                <Field label="建筑面积 (m²)" htmlFor="ba">
                  <Input id="ba" type="number" value={form.certificate?.buildingArea ?? ''} onChange={(e) => upCert({ buildingArea: e.target.value ? Number(e.target.value) : null })} placeholder="建筑面积" className={underlineCl()} />
                </Field>
                <Field label="土地面积 (m²)" htmlFor="la2">
                  <Input id="la2" type="number" value={form.certificate?.landArea ?? ''} onChange={(e) => upCert({ landArea: e.target.value ? Number(e.target.value) : null })} placeholder="土地面积" className={underlineCl()} />
                </Field>
                <Field label="土地使用权起始日期" htmlFor="us">
                  <Input id="us" type="date" value={form.certificate?.usageStartDate || ''} onChange={(e) => upCert({ usageStartDate: e.target.value })} className={underlineCl()} />
                </Field>
                <Field label="土地使用权终止日期" htmlFor="ue">
                  <Input id="ue" type="date" value={form.certificate?.usageEndDate || ''} onChange={(e) => upCert({ usageEndDate: e.target.value })} className={underlineCl()} />
                </Field>
                <Field label="剩余年限">
                  <div className="flex items-center gap-2 border-b border-slate-100 py-2">
                    <span className="text-sm font-black text-foreground">
                      {(() => {
                        const end = form.certificate?.usageEndDate;
                        if (!end) return '—';
                        const years = (new Date(end).getTime() - Date.now()) / (365.25 * 24 * 60 * 60 * 1000);
                        return years > 0 ? years.toFixed(1) : '0.0';
                      })()}
                    </span>
                    <span className="text-xs font-bold text-muted-foreground uppercase">Years</span>
                  </div>
                </Field>
                <Field label="登记日期" htmlFor="rd">
                  <Input id="rd" type="date" value={form.certificate?.registrationDate || ''} onChange={(e) => upCert({ registrationDate: e.target.value })} className={underlineCl()} />
                </Field>
              </div>
            )}

            {/* ========== 房产证 + 土地证 ========== */}
            {isSeparate && (
              <>
                {/* 房产证信息 */}
                <div className="mb-10">
                  <p className="text-sm font-black tracking-tighter text-slate-700 mb-6">房产证信息</p>
                  <div className="grid grid-cols-2 gap-x-8 gap-y-10">
                    <Field label="房产证号" htmlFor="hcn">
                      <Input id="hcn" value={form.certificate?.houseCertNo || ''} onChange={(e) => upCert({ houseCertNo: e.target.value })} placeholder="房产证编号" className={underlineCl()} />
                    </Field>
                    <Field label="房屋所有权人" htmlFor="ho">
                      <Input id="ho" value={form.certificate?.houseOwner || ''} onChange={(e) => upCert({ houseOwner: e.target.value })} placeholder="房屋所有权人" className={underlineCl()} />
                    </Field>
                    <Field label="共有情况" htmlFor="hco">
                      <Input id="hco" value={form.certificate?.houseCoOwnership || ''} onChange={(e) => upCert({ houseCoOwnership: e.target.value })} placeholder="如：单独所有、共同共有" className={underlineCl()} />
                    </Field>
                    <Field label="规划用途" htmlFor="hpu">
                      <Input id="hpu" value={form.certificate?.plannedUse || ''} onChange={(e) => upCert({ plannedUse: e.target.value })} placeholder="规划用途" className={underlineCl()} />
                    </Field>
                    <div className="col-span-2">
                      <Field label="房屋坐落" htmlFor="hloc">
                        <Input id="hloc" value={form.certificate?.houseLocation || ''} onChange={(e) => upCert({ houseLocation: e.target.value })} placeholder="房屋坐落位置" className={underlineCl()} />
                      </Field>
                    </div>
                    <Field label="建筑面积 (m²)" htmlFor="hba">
                      <Input id="hba" type="number" value={form.certificate?.buildingArea ?? ''} onChange={(e) => upCert({ buildingArea: e.target.value ? Number(e.target.value) : null })} placeholder="建筑面积" className={underlineCl()} />
                    </Field>
                    <Field label="套内面积 (m²)" htmlFor="ia">
                      <Input id="ia" type="number" value={form.certificate?.interiorArea ?? ''} onChange={(e) => upCert({ interiorArea: e.target.value ? Number(e.target.value) : null })} placeholder="套内建筑面积" className={underlineCl()} />
                    </Field>
                    <Field label="登记日期" htmlFor="hrd">
                      <Input id="hrd" type="date" value={form.certificate?.houseRegDate || ''} onChange={(e) => upCert({ houseRegDate: e.target.value })} className={underlineCl()} />
                    </Field>
                  </div>
                </div>

                {/* 土地证信息 */}
                <div className="pt-8 border-t border-slate-100">
                  <p className="text-sm font-black tracking-tighter text-slate-700 mb-6">土地证信息</p>
                  <div className="grid grid-cols-2 gap-x-8 gap-y-10">
                    <Field label="土地证号" htmlFor="lcn">
                      <Input id="lcn" value={form.certificate?.landCertNo || ''} onChange={(e) => upCert({ landCertNo: e.target.value })} placeholder="土地证编号" className={underlineCl()} />
                    </Field>
                    <Field label="土地使用权人" htmlFor="lo">
                      <Input id="lo" value={form.certificate?.landOwner || ''} onChange={(e) => upCert({ landOwner: e.target.value })} placeholder="土地使用权人" className={underlineCl()} />
                    </Field>
                    <div className="col-span-2">
                      <Field label="坐落" htmlFor="lloc">
                        <Input id="lloc" value={form.certificate?.landLocation || ''} onChange={(e) => upCert({ landLocation: e.target.value })} placeholder="土地坐落位置" className={underlineCl()} />
                      </Field>
                    </div>
                    <Field label="地号 / 宗地号" htmlFor="lpn">
                      <Input id="lpn" value={form.certificate?.landParcelNo || ''} onChange={(e) => upCert({ landParcelNo: e.target.value })} placeholder="地号" className={underlineCl()} />
                    </Field>
                    <Field label="图号" htmlFor="msn">
                      <Input id="msn" value={form.certificate?.mapSheetNo || ''} onChange={(e) => upCert({ mapSheetNo: e.target.value })} placeholder="图号" className={underlineCl()} />
                    </Field>
                    <Field label="地类 / 用途" htmlFor="lut">
                      <Input id="lut" value={form.certificate?.landUseType || ''} onChange={(e) => upCert({ landUseType: e.target.value })} placeholder="地类 / 用途" className={underlineCl()} />
                    </Field>
                    <Field label="使用权类型" htmlFor="lurt">
                      <Input id="lurt" value={form.certificate?.landUseRightType || ''} onChange={(e) => upCert({ landUseRightType: e.target.value })} placeholder="出让 / 划拨" className={underlineCl()} />
                    </Field>
                    <Field label="使用权面积 (m²)" htmlFor="lua">
                      <Input id="lua" type="number" value={form.certificate?.landUseArea ?? ''} onChange={(e) => upCert({ landUseArea: e.target.value ? Number(e.target.value) : null })} placeholder="使用权面积" className={underlineCl()} />
                    </Field>
                    <Field label="终止日期" htmlFor="led">
                      <Input id="led" type="date" value={form.certificate?.landEndDate || ''} onChange={(e) => upCert({ landEndDate: e.target.value })} className={underlineCl()} />
                    </Field>
                    <Field label="登记日期" htmlFor="lrd">
                      <Input id="lrd" type="date" value={form.certificate?.landRegDate || ''} onChange={(e) => upCert({ landRegDate: e.target.value })} className={underlineCl()} />
                    </Field>
                  </div>
                </div>
              </>
            )}

            {/* 他项权利说明 — 两种证书通用 */}
            <div className="mt-10 pt-8 border-t border-slate-100">
              <Field label="他项权利说明" htmlFor="en">
                <Input id="en" value={form.certificate?.encumbranceNote || ''} onChange={(e) => upCert({ encumbranceNote: e.target.value })} placeholder="如抵押权、地役权、居住权、查封等情况" className={underlineCl()} />
              </Field>
            </div>
          </div>
          <SectionExtras sectionKey="subject" />
          </div>
        </section>

        {/* ====== Section 4: 备注事项 ====== */}
        <section className="bg-card rounded-xl border border-border/60 overflow-hidden">
          <div className="p-5 space-y-6">
            <h2 className="text-base font-semibold text-foreground">备注事项</h2>
          <Textarea
            value={form.notes || ''}
            onChange={(e) => up({ notes: e.target.value })}
            rows={4}
            placeholder="在此输入需要补充说明的内容..."
            className="w-full rounded-2xl border border-border/60 bg-slate-50/30 p-6 text-sm font-medium text-slate-700 outline-none transition-all focus:bg-card focus:ring-4 focus:ring-slate-900/5 resize-none"
          />
          <SectionExtras sectionKey="notes" />
          </div>
        </section>

      </div>
    </div>
  );
}
