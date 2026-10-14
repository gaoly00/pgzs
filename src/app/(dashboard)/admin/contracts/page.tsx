'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft,
  FileText,
  Hash,
  Plus,
  Trash2,
  Edit,
  Upload,
  Download,
  CheckCircle2,
  Info,
  Layers,
} from 'lucide-react';
import { apiGet, apiPost, apiPostForm } from '@/lib/api-client';

interface ContractTemplate {
  id: string;
  name: string;
  category: string;
  description?: string;
  contentTemplate: string;
  filePath?: string;
  fileName?: string;
  fileSize?: number;
  isDefault: boolean;
  numberPrefix?: string;
  dateFormat?: string;
  seqDigits?: number;
  resetCycle?: 'year' | 'month' | 'never';
  currentSeq?: number;
}

export default function AdminContractsPage() {
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [canManage, setCanManage] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ContractTemplate | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    setLoadError('');
    const res = await apiGet<{ templates: ContractTemplate[]; canManage: boolean }>('/api/admin/contracts');
    if (res.ok) {
      setTemplates(res.data.templates || []);
      setCanManage(Boolean(res.data.canManage));
    } else {
      setLoadError(res.error || '合同模板加载失败');
    }
    setLoading(false);
  };

  const getPreviewNumber = (tpl: Partial<ContractTemplate>) => {
    const prefix = tpl.numberPrefix || 'HT';
    const dateFormat = tpl.dateFormat || 'YYYYMM';
    const digits = tpl.seqDigits || 3;
    const seqStr = '0'.repeat(Math.max(0, digits - 1)) + '1';

    if (dateFormat === 'YYYYMM') return `${prefix}-202603-${seqStr}`;
    if (dateFormat === 'YYYY') return `${prefix}-2026-${seqStr}`;
    if (dateFormat === 'YYYYMMDD') return `${prefix}-20260308-${seqStr}`;
    return `${prefix}-${seqStr}`;
  };

  const handleSaveTemplate = async () => {
    if (!editingTemplate || !editingTemplate.name.trim()) {
      alert('请输入模板名称');
      return;
    }

    setUploading(true);
    try {
      if (selectedFile) {
        const formData = new FormData();
        if (editingTemplate.id) formData.append('id', editingTemplate.id);
        formData.append('name', editingTemplate.name);
        formData.append('category', editingTemplate.category || 'business');
        if (editingTemplate.description) formData.append('description', editingTemplate.description);
        formData.append('isDefault', String(editingTemplate.isDefault));
        formData.append('numberPrefix', editingTemplate.numberPrefix || 'HT');
        formData.append('dateFormat', editingTemplate.dateFormat || 'YYYYMM');
        formData.append('seqDigits', String(editingTemplate.seqDigits || 3));
        formData.append('resetCycle', editingTemplate.resetCycle || 'month');
        formData.append('contentTemplate', editingTemplate.contentTemplate || '');
        formData.append('file', selectedFile);

        const uploadRes = await apiPostForm<{ warning?: string }>('/api/admin/contracts/templates/upload', formData);
        if (!uploadRes.ok) {
          throw new Error(uploadRes.error || '上传模板失败');
        }
        if (uploadRes.data.warning) {
          alert(uploadRes.data.warning);
        }
      } else {
        const res = await apiPost('/api/admin/contracts', {
          action: 'save_template',
          id: editingTemplate.id,
          name: editingTemplate.name,
          category: editingTemplate.category || 'business',
          description: editingTemplate.description,
          contentTemplate: editingTemplate.contentTemplate,
          isDefault: editingTemplate.isDefault,
          numberPrefix: editingTemplate.numberPrefix || 'HT',
          dateFormat: editingTemplate.dateFormat || 'YYYYMM',
          seqDigits: editingTemplate.seqDigits || 3,
          resetCycle: editingTemplate.resetCycle || 'month',
        });
        if (!res.ok) {
          throw new Error(res.error || '保存失败');
        }
      }

      setShowModal(false);
      setEditingTemplate(null);
      setSelectedFile(null);
      loadData();
    } catch (err: any) {
      alert(err.message || '保存失败');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!confirm('确定删除该合同模板及其发号规则吗？')) return;
    const res = await apiPost('/api/admin/contracts', { action: 'delete_template', id });
    if (res.ok) {
      loadData();
    } else {
      alert(res.error || '删除失败');
    }
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="container max-w-5xl py-8 space-y-6">
      {/* 头部导航 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/admin">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" />
              返回系统管理
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">合同模板与成套编号规则</h1>
            <p className="text-sm text-muted-foreground">
              为不同类型合同配置专属的标准 Word 模板及独立的发号规则
            </p>
          </div>
        </div>

        {canManage && <Button
          onClick={() => {
            setEditingTemplate({
              id: '',
              name: '房地产评估业务委托合同',
              category: 'business',
              description: '适用于普通抵押/转让/清算评估业务的标准格式合同',
              contentTemplate: '',
              isDefault: templates.length === 0,
              numberPrefix: 'HT-PG',
              dateFormat: 'YYYYMM',
              seqDigits: 3,
              resetCycle: 'month',
            });
            setSelectedFile(null);
            setShowModal(true);
          }}
        >
          <Plus className="h-4 w-4 mr-1" />
          新建合同模板方案
        </Button>}
      </div>

      {/* 模板列表 */}
      <div className="space-y-4">
        {loading ? (
          <div className="text-center py-12 text-sm text-muted-foreground">加载中...</div>
        ) : loadError ? (
          <div className="text-center py-12 text-sm text-destructive">{loadError}</div>
        ) : templates.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center space-y-3">
              <Layers className="h-10 w-10 text-muted-foreground/60" />
              <div className="space-y-1">
                <p className="text-base font-medium">暂无合同模板方案</p>
                <p className="text-sm text-muted-foreground">
                  点击上方“新建合同模板方案”，为您的机构上传 Word 模板并绑定专属发号规则
                </p>
              </div>
              {canManage && <Button
                size="sm"
                onClick={() => {
                  setEditingTemplate({
                    id: '',
                    name: '房地产评估业务委托合同',
                    category: 'business',
                    description: '适用于普通抵押/转让/清算评估业务的标准格式合同',
                    contentTemplate: '',
                    isDefault: true,
                    numberPrefix: 'HT-PG',
                    dateFormat: 'YYYYMM',
                    seqDigits: 3,
                    resetCycle: 'month',
                  });
                  setSelectedFile(null);
                  setShowModal(true);
                }}
              >
                <Plus className="h-4 w-4 mr-1" />
                立即新建
              </Button>}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {templates.map((tpl) => (
              <Card key={tpl.id} className="overflow-hidden hover:border-primary/50 transition-colors">
                <CardContent className="p-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    {/* 左侧模板与规则详情 */}
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-base">{tpl.name}</span>
                        {tpl.isDefault && (
                          <Badge variant="secondary" className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200">
                            默认模板
                          </Badge>
                        )}
                        {tpl.fileName ? (
                          <Badge variant="outline" className="text-xs text-blue-600 border-blue-200 bg-blue-50 flex items-center gap-1">
                            <FileText className="h-3 w-3" />
                            Word 模板 (.docx)
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs text-muted-foreground">
                            纯文本模板
                          </Badge>
                        )}
                      </div>

                      <p className="text-xs text-muted-foreground">{tpl.description || '暂无描述'}</p>

                      {/* 专属编号规则预览卡 */}
                      <div className="flex items-center gap-3 pt-1 text-xs">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-muted/60 text-muted-foreground border">
                          <Hash className="h-3.5 w-3.5 text-primary" />
                          <span>发号示例：</span>
                          <span className="font-mono font-semibold text-primary">{getPreviewNumber(tpl)}</span>
                        </div>
                        {tpl.fileName && (
                          <span className="text-muted-foreground font-mono">
                            附件: {tpl.fileName} ({formatFileSize(tpl.fileSize)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 右侧操作按钮 */}
                    <div className="flex items-center gap-2 self-end md:self-center">
                      {tpl.filePath && (
                        <a
                          href={`/api/admin/contracts/templates/${tpl.id}/download`}
                          download
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button variant="outline" size="sm">
                            <Download className="h-3.5 w-3.5 mr-1" />
                            下载 Word
                          </Button>
                        </a>
                      )}
                      {canManage && <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingTemplate(tpl);
                          setSelectedFile(null);
                          setShowModal(true);
                        }}
                      >
                        <Edit className="h-3.5 w-3.5 mr-1" />
                        编辑
                      </Button>}
                      {canManage && <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* 新建/编辑成套模板弹窗 */}
      {showModal && editingTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-background rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="p-5 border-b flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">{editingTemplate.id ? '编辑合同模板方案' : '新建合同模板方案'}</h2>
                <p className="text-xs text-muted-foreground">设置模板基本信息、专属编号发号规则与标准 Word 文件</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowModal(false)}>✕</Button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {/* 1. 基本信息 */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                  <FileText className="h-4 w-4 text-primary" />
                  1. 模板基本信息
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">模板名称 *</label>
                    <Input
                      value={editingTemplate.name}
                      onChange={(e) => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                      placeholder="例如: 房地产抵押评估委托合同"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">模板说明</label>
                    <Input
                      value={editingTemplate.description || ''}
                      onChange={(e) => setEditingTemplate({ ...editingTemplate, description: e.target.value })}
                      placeholder="简要说明适用场景"
                    />
                  </div>
                </div>
              </div>

              {/* 2. 专属编号规则 */}
              <div className="space-y-3 p-4 rounded-lg bg-muted/30 border">
                <h3 className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                  <Hash className="h-4 w-4 text-primary" />
                  2. 该模板专属合同编号生成规则
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">编号前缀代码</label>
                    <Input
                      value={editingTemplate.numberPrefix || 'HT'}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          numberPrefix: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="如: HT-PG, HT-ZX"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">日期格式</label>
                    <select
                      className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                      value={editingTemplate.dateFormat || 'YYYYMM'}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          dateFormat: e.target.value,
                        })
                      }
                    >
                      <option value="YYYYMM">YYYYMM (年月, 如 202603)</option>
                      <option value="YYYY">YYYY (仅年份, 如 2026)</option>
                      <option value="YYYYMMDD">YYYYMMDD (年月日, 如 20260308)</option>
                      <option value="NONE">不加日期</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">流水号位数</label>
                    <Input
                      type="number"
                      min={2}
                      max={6}
                      value={editingTemplate.seqDigits || 3}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          seqDigits: Number(e.target.value) || 3,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="p-3 bg-background rounded border text-xs flex items-center justify-between">
                  <span className="text-muted-foreground">实时编号生成预览：</span>
                  <span className="font-mono font-bold text-sm text-primary">
                    {getPreviewNumber(editingTemplate)}
                  </span>
                </div>
              </div>

              {/* 3. Word 模板文件上传 */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                    <Upload className="h-4 w-4 text-primary" />
                    3. 标准 Word 模板附件 (.docx)
                  </h3>
                  <span className="text-xs text-muted-foreground">文件限 15MB 内</span>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="file"
                    ref={fileInputRef}
                    accept=".docx"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        const file = e.target.files[0];
                        if (!file.name.toLowerCase().endsWith('.docx') || file.size > 15 * 1024 * 1024) {
                          alert(file.size > 15 * 1024 * 1024 ? '模板文件大小不能超过 15MB' : '合同模板必须是 .docx 格式文件');
                          e.target.value = '';
                          setSelectedFile(null);
                          return;
                        }
                        setSelectedFile(file);
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5 mr-1" />
                    {selectedFile ? '更换文件' : editingTemplate.fileName ? '更换 Word 文件' : '上传 Word 模板'}
                  </Button>

                  {selectedFile ? (
                    <span className="text-xs font-mono text-blue-600 font-medium truncate max-w-xs">
                      已选: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                    </span>
                  ) : editingTemplate.fileName ? (
                    <span className="text-xs font-mono text-muted-foreground truncate max-w-xs">
                      已有文件: {editingTemplate.fileName} ({formatFileSize(editingTemplate.fileSize)})
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">未选择任何 Word 模板文件</span>
                  )}
                </div>

                {/* 占位符速查 */}
                <div className="text-xs text-muted-foreground bg-muted/40 p-3 rounded-lg space-y-2 border">
                  <div className="font-medium text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Info className="h-3.5 w-3.5 text-primary" />
                      支持在 Word 模板中直接输入的中文占位符：
                    </span>
                    <span className="text-[11px] text-emerald-600 font-medium">系统自动按项目替换</span>
                  </div>
                  <div className="font-mono text-[11px] grid grid-cols-2 gap-2 pt-1">
                    <div className="bg-background/90 p-2 rounded border space-y-0.5">
                      <div className="text-foreground font-semibold">【委托方信息】</div>
                      <div>• <code>{'{委托人名称/姓名}'}</code> / <code>{'{clientName}'}</code></div>
                      <div>• <code>{'{委托联系人}'}</code> / <code>{'{clientContact}'}</code></div>
                      <div>• <code>{'{联系电话}'}</code> / <code>{'{clientPhone}'}</code></div>
                      <div>• <code>{'{通讯地址}'}</code> / <code>{'{clientAddress}'}</code></div>
                    </div>
                    <div className="bg-background/90 p-2 rounded border space-y-0.5">
                      <div className="text-foreground font-semibold">【项目信息】</div>
                      <div>• <code>{'{项目名称}'}</code> / <code>{'{projectName}'}</code></div>
                      <div>• <code>{'{项目编号}'}</code> / <code>{'{projectNumber}'}</code></div>
                      <div>• <code>{'{业务类型}'}</code> / <code>{'{projectType}'}</code></div>
                      <div>• <code>{'{评估目的}'}</code> / <code>{'{valuationPurpose}'}</code></div>
                    </div>
                    <div className="bg-background/90 p-2 rounded border space-y-0.5">
                      <div className="text-foreground font-semibold">【商务合同】</div>
                      <div>• <code>{'{合同编号}'}</code> / <code>{'{contractNumber}'}</code></div>
                      <div>• <code>{'{合同金额}'}</code> / <code>{'{contractAmount}'}</code></div>
                    </div>
                    <div className="bg-background/90 p-2 rounded border space-y-0.5">
                      <div className="text-foreground font-semibold">【机构/签署】</div>
                      <div>• <code>{'{机构名称}'}</code> / <code>{'{institutionName}'}</code></div>
                      <div>• <code>{'{签约日期}'}</code> / <code>{'{signDate}'}</code></div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. 备用纯文本 */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">备用纯文本格式（可选，若不上传 Word 则生效）</label>
                <Textarea
                  rows={4}
                  className="font-mono text-xs leading-relaxed"
                  value={editingTemplate.contentTemplate || ''}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, contentTemplate: e.target.value })}
                  placeholder="可输入备用纯文本合同内容..."
                />
              </div>

              {/* 5. 默认开关 */}
              <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editingTemplate.isDefault}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, isDefault: e.target.checked })}
                  className="rounded border-input text-primary"
                />
                设为新建项目时推荐的默认模板方案
              </label>
            </div>

            <div className="p-4 border-t flex justify-end gap-2 bg-muted/20">
              <Button variant="outline" onClick={() => setShowModal(false)}>取消</Button>
              <Button onClick={handleSaveTemplate} disabled={uploading}>
                {uploading ? '上传保存中...' : '保存模板方案'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
