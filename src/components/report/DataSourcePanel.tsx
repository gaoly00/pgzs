'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { toast } from 'sonner';
import type { SharedProject } from '@/types/shared';
import { buildReportData, type ReportFieldMeta, type ReportFlatValue } from '@/lib/report-data';

interface DataItem {
  key: string;
  label: string;
  value: string;
  isBlock?: boolean;
  source?: ReportFieldMeta['source'];
}

interface DataGroup {
  name: string;
  items: DataItem[];
}

interface Props {
  project: SharedProject;
}

const GROUP_ORDER = ['基础信息', '成本法', '收益法', '比较法', '估价结论', '其他字段'];

function formatValue(value: ReportFlatValue | undefined, field: ReportFieldMeta): string {
  if (value === undefined || value === null || value === '') return '—';
  if (field.displayType === 'text' || field.displayType === 'date') return String(value);
  if (typeof value !== 'number') return String(value);

  if (field.displayType === 'amount') return `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 元`;
  if (field.displayType === 'area') return `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ㎡`;
  if (field.displayType === 'percent') {
    const percent = Math.abs(value) <= 1 ? value * 100 : value;
    return `${percent.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`;
  }
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

function getGroupName(field: ReportFieldMeta): string {
  if (field.group === '基础信息') return '基础信息';
  if (field.group === '估价结论') return '估价结论';
  if (field.group === '比较法核心' || field.group === '比较法详细') return '比较法';
  if (field.key.startsWith('成本法')) return '成本法';
  if (field.key.startsWith('收益法')) return '收益法';
  return '其他字段';
}

function buildGroups(project: SharedProject): DataGroup[] {
  const reportData = buildReportData(project);
  const grouped = new Map<string, DataItem[]>();

  reportData.fields.forEach((field) => {
    const isBlock = field.kind === 'table';
    const groupName = getGroupName(field);
    const list = grouped.get(groupName) ?? [];

    list.push({
      key: field.key,
      label: field.label,
      value: isBlock ? `表格：${reportData.tables[field.key]?.rows.length ?? 0} 行` : formatValue(reportData.flat[field.key], field),
      isBlock,
      source: field.source,
    });

    grouped.set(groupName, list);
  });

  return GROUP_ORDER
    .map((name) => ({ name, items: grouped.get(name) ?? [] }))
    .filter((group) => group.items.length > 0);
}

function sourcePath(source: ReportFieldMeta['source']): string {
  if (!source) return '';
  return [source.sourcePath, source.sourceKey, source.transform].filter(Boolean).join(' · ');
}

export function DataSourcePanel({ project }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const allGroups = useMemo(() => buildGroups(project), [project]);

  const groups = useMemo(() => {
    if (!search.trim()) return allGroups;
    const q = search.trim().toLowerCase();
    return allGroups.map((group) => ({
      ...group,
      items: group.items.filter((item) => (
        item.label.toLowerCase().includes(q)
        || item.key.toLowerCase().includes(q)
        || item.value.toLowerCase().includes(q)
        || item.source?.page.toLowerCase().includes(q)
        || item.source?.module.toLowerCase().includes(q)
        || sourcePath(item.source).toLowerCase().includes(q)
      )),
    })).filter((group) => group.items.length > 0);
  }, [allGroups, search]);

  const copyPlaceholder = (key: string) => {
    navigator.clipboard.writeText(`{{${key}}}`)
      .then(() => {
        setCopied(key);
        window.setTimeout(() => setCopied(null), 1500);
        toast.success('已复制占位符');
      })
      .catch(() => toast.error('复制失败'));
  };

  const toggleExpand = (name: string) => {
    setExpanded((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const hasData = allGroups.length > 0;

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b px-4 py-3">
        <div className="mb-1 flex items-center gap-2">
          <Copy className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-700">数据源</h3>
        </div>
        <p className="text-xs text-muted-foreground">使用 Copy 按钮复制占位符</p>
      </div>

      {!hasData ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <div className="text-center">
            <p className="text-xs text-slate-400">尚无测算数据。</p>
            <p className="mt-1 text-[10px] text-slate-400">请在各估价方法页面保存测算结果。</p>
          </div>
        </div>
      ) : (
        <>
          <div className="shrink-0 border-b px-3 py-2">
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索字段、数值或来源..."
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs outline-none transition-colors focus:border-blue-400 focus:bg-white"
            />
          </div>

          <div className="flex-1 overflow-y-auto">
            {groups.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-xs text-slate-400">无匹配结果</p>
                <p className="mt-1 text-[10px] text-slate-400">换个关键词试试</p>
              </div>
            ) : (
              groups.map((group) => {
                const isExpanded = search.trim() ? true : expanded[group.name] === true;
                return (
                  <div key={group.name} className="border-b border-slate-100 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(group.name)}
                      className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left transition-colors hover:bg-slate-50"
                    >
                      {isExpanded ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                      <span className="text-sm font-semibold text-slate-600">{group.name}</span>
                      <span className="ml-auto text-xs text-slate-400">{group.items.length} 项</span>
                    </button>

                    {isExpanded && (
                      <div className="pb-1">
                        {group.items.map((item) => {
                          const path = sourcePath(item.source);
                          return (
                            <div
                              key={item.key}
                              className="group flex items-start justify-between px-4 py-2 transition-colors hover:bg-blue-50/50"
                            >
                              <div className="mr-2 min-w-0 flex-1">
                                <p className="truncate text-xs font-medium text-slate-700">{item.label}</p>
                                <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.value}</p>
                                {item.source && (
                                  <div className="mt-1 space-y-0.5">
                                    <p className="truncate text-[10px] text-slate-400">
                                      来源：{item.source.page} / {item.source.module}
                                    </p>
                                    {path && <p className="truncate font-mono text-[10px] text-slate-300">{path}</p>}
                                  </div>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={(event) => { event.stopPropagation(); copyPlaceholder(item.key); }}
                                  className="rounded p-1 text-slate-400 transition-colors hover:bg-blue-100 hover:text-blue-600"
                                  title="复制占位符"
                                >
                                  {copied === item.key ? <span className="text-[9px] text-emerald-500">✓</span> : <Copy className="h-3 w-3" />}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="shrink-0 border-t bg-slate-50 px-4 py-2.5">
            <p className="text-[10px] text-muted-foreground">字段行不显示占位符；Copy 按钮复制占位符。</p>
          </div>
        </>
      )}
    </div>
  );
}
