'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Download,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  FolderUp,
  HardDrive,
  HelpCircle,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import {
  MAX_PROJECT_MATERIAL_QUOTA_BYTES,
  MAX_SINGLE_MATERIAL_FILE_BYTES,
  PROJECT_MATERIAL_CATEGORIES,
  type ProjectMaterial,
  type ProjectMaterialCategory,
  type ProjectMaterialQuota,
} from '@/types/shared';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function getFileIcon(mimeType: string, fileName: string) {
  const lowerName = fileName.toLowerCase();
  if (mimeType.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lowerName)) {
    return <ImageIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
  }
  if (
    mimeType === 'application/pdf' ||
    lowerName.endsWith('.pdf')
  ) {
    return <FileText className="h-4 w-4 text-rose-600 dark:text-rose-400" />;
  }
  if (
    mimeType.includes('spreadsheetml') ||
    mimeType.includes('excel') ||
    lowerName.endsWith('.xlsx')
  ) {
    return <FileSpreadsheet className="h-4 w-4 text-green-600 dark:text-green-400" />;
  }
  if (
    mimeType.includes('wordprocessingml') ||
    mimeType.includes('word') ||
    lowerName.endsWith('.docx')
  ) {
    return <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" />;
  }
  return <File className="h-4 w-4 text-muted-foreground" />;
}

export default function MaterialsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: projectId } = use(params);

  const [loading, setLoading] = useState(true);
  const [materials, setMaterials] = useState<ProjectMaterial[]>([]);
  const [quota, setQuota] = useState<ProjectMaterialQuota>({
    usedBytes: 0,
    maxBytes: MAX_PROJECT_MATERIAL_QUOTA_BYTES,
    fileCount: 0,
  });
  const [canUpload, setCanUpload] = useState(false);
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(null);

  // 筛选与搜索
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // 上传相关
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    currentFileName: string;
  } | null>(null);

  // 文件夹导入暂存弹窗
  const [stagedFiles, setStagedFiles] = useState<
    Array<{
      file: globalThis.File;
      selected: boolean;
      category: ProjectMaterialCategory;
      remark: string;
      oversized: boolean;
    }>
  >([]);
  const [showFolderModal, setShowFolderModal] = useState(false);

  // 预览弹窗
  const [previewMaterial, setPreviewMaterial] = useState<ProjectMaterial | null>(null);

  // 退役确认弹窗
  const [retireTarget, setRetireTarget] = useState<ProjectMaterial | null>(null);
  const [retiring, setRetiring] = useState(false);

  // 编辑分类/备注弹窗
  const [editingMaterial, setEditingMaterial] = useState<ProjectMaterial | null>(null);
  const [editCategory, setEditCategory] = useState<ProjectMaterialCategory>('other');
  const [editRemark, setEditRemark] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const fetchMaterials = async () => {
    try {
      setLoading(true);
      const res = await apiGet<{
        materials: ProjectMaterial[];
        quota: ProjectMaterialQuota;
        canUpload: boolean;
        readOnlyReason: string | null;
      }>(`/api/projects/${projectId}/materials`);
      if (res.ok) {
        setMaterials(res.data.materials);
        setQuota(res.data.quota);
        setCanUpload(res.data.canUpload);
        setReadOnlyReason(res.data.readOnlyReason);
      } else {
        toast.error(res.error || '获取项目资料库失败');
      }
    } catch {
      toast.error('加载项目资料库失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMaterials();
  }, [projectId]);

  // 过滤后的资料列表
  const filteredMaterials = useMemo(() => {
    return materials.filter((m) => {
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchName = m.fileName.toLowerCase().includes(query);
        const matchRemark = (m.remark || '').toLowerCase().includes(query);
        if (!matchName && !matchRemark) return false;
      }
      if (categoryFilter !== 'all' && m.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'all' && m.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [materials, searchQuery, categoryFilter, statusFilter]);

  // 上传单个或多个文件
  const executeUploadFiles = async (
    filesToUpload: Array<{
      file: globalThis.File;
      category: ProjectMaterialCategory;
      remark: string;
    }>
  ) => {
    if (filesToUpload.length === 0) return;
    setUploading(true);
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < filesToUpload.length; i++) {
      const item = filesToUpload[i];
      setUploadProgress({
        current: i + 1,
        total: filesToUpload.length,
        currentFileName: item.file.name,
      });

      try {
        const formData = new FormData();
        formData.append('file', item.file);
        formData.append('category', item.category);
        if (item.remark) {
          formData.append('remark', item.remark);
        }

        const res = await fetch(`/api/projects/${projectId}/materials`, {
          method: 'POST',
          body: formData,
        });

        const data = await res.json();
        if (res.ok && data.material) {
          successCount++;
        } else {
          failCount++;
          toast.error(`${item.file.name} 上传失败: ${data.error || '未知错误'}`);
        }
      } catch (err) {
        failCount++;
        toast.error(`${item.file.name} 上传异常`);
      }
    }

    setUploading(false);
    setUploadProgress(null);

    if (successCount > 0) {
      toast.success(`成功上传 ${successCount} 个文件${failCount > 0 ? `，${failCount} 个失败` : ''}`);
    }
    await fetchMaterials();
  };

  // 处理多选/拖拽文件
  const handleDirectFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const list: globalThis.File[] = Array.from(fileList);
    
    // 检查容量
    const items = list.map((f) => {
      // 简单猜测分类
      let cat: ProjectMaterialCategory = 'other';
      const name = f.name.toLowerCase();
      if (/权属|房本|产证|土地证|不动产/.test(name)) cat = 'ownership';
      else if (/合同|委托|协议/.test(name)) cat = 'contract';
      else if (/查勘|勘查|现场|照片|照片/i.test(name)) cat = 'survey';
      else if (/市场|案例|比准|挂牌/i.test(name)) cat = 'market';
      else if (/测算|底稿|计算|表格/i.test(name)) cat = 'calculation';

      return {
        file: f,
        category: cat,
        remark: '',
      };
    });

    executeUploadFiles(items);
  };

  // 处理文件夹导入
  const handleFolderSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const list: globalThis.File[] = Array.from(fileList);

    const staged = list.map((f) => {
      const oversized = f.size > MAX_SINGLE_MATERIAL_FILE_BYTES;
      let cat: ProjectMaterialCategory = 'other';
      const name = f.name.toLowerCase();
      if (/权属|房本|产证|土地证|不动产/.test(name)) cat = 'ownership';
      else if (/合同|委托|协议/.test(name)) cat = 'contract';
      else if (/查勘|勘查|现场|照片/i.test(name)) cat = 'survey';
      else if (/市场|案例|比准|挂牌/i.test(name)) cat = 'market';
      else if (/测算|底稿|计算|表格/i.test(name)) cat = 'calculation';

      return {
        file: f,
        selected: !oversized,
        category: cat,
        remark: '',
        oversized,
      };
    });

    setStagedFiles(staged);
    setShowFolderModal(true);
  };

  // 确认退役
  const handleConfirmRetire = async () => {
    if (!retireTarget) return;
    try {
      setRetiring(true);
      const res = await apiPost<{ success: boolean; material: ProjectMaterial }>(
        `/api/projects/${projectId}/materials/${retireTarget.id}/retire`,
        {}
      );
      if (res.ok) {
        toast.success('资料已标记为退役');
        setRetireTarget(null);
        await fetchMaterials();
      } else {
        toast.error(res.error || '退役操作失败');
      }
    } catch {
      toast.error('退役请求发生错误');
    } finally {
      setRetiring(false);
    }
  };

  // 保存分类或备注修改
  const handleSaveEdit = async () => {
    if (!editingMaterial) return;
    try {
      setSavingEdit(true);
      const res = await apiPatch<{ success: boolean; material: ProjectMaterial }>(
        `/api/projects/${projectId}/materials/${editingMaterial.id}`,
        {
          category: editCategory,
          remark: editRemark,
        }
      );
      if (res.ok) {
        toast.success('资料信息已更新');
        setEditingMaterial(null);
        await fetchMaterials();
      } else {
        toast.error(res.error || '更新失败');
      }
    } catch {
      toast.error('更新请求失败');
    } finally {
      setSavingEdit(false);
    }
  };

  // 拖拽事件监听
  const [isDragOver, setIsDragOver] = useState(false);

  const quotaPercent = Math.min(100, Math.round((quota.usedBytes / quota.maxBytes) * 100));

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 md:p-6">
      {/* 隐藏的 File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png,.webp"
        onChange={(e) => {
          handleDirectFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-expect-error webkitdirectory is standard in browsers
        webkitdirectory=""
        directory=""
        multiple
        className="hidden"
        onChange={(e) => {
          handleFolderSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* 顶部容量与引导看板 */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <HardDrive className="h-4 w-4 text-primary" />
                  项目资料库配额看板
                </CardTitle>
                <CardDescription className="text-xs">
                  全生命周期存储占用（包含退役凭证），单项目上限 50 MB，单文件上限 20 MB
                </CardDescription>
              </div>
              <Badge variant={quotaPercent > 90 ? 'destructive' : 'secondary'} className="text-xs font-mono">
                {formatBytes(quota.usedBytes)} / {formatBytes(quota.maxBytes)} ({quotaPercent}%)
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <Progress value={quotaPercent} className="h-2" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>共计存储凭据 {quota.fileCount} 份</span>
              <span>
                剩余可用容量：{formatBytes(Math.max(0, quota.maxBytes - quota.usedBytes))}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-muted/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-sm font-medium">
              <Info className="h-4 w-4 text-blue-500" />
              原始凭证归档指引
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            项目资料库用于存放核心证据袋（房本、委托合同、查勘表等）。
            现场照片建议精选 <strong>4~8 张核心部位照片</strong> 上传，无需上传全部原图。
          </CardContent>
        </Card>
      </div>

      {/* 只读锁定提示 */}
      {!canUpload && readOnlyReason && (
        <Alert variant="destructive" className="bg-destructive/10 border-destructive/20 text-destructive">
          <Lock className="h-4 w-4" />
          <AlertTitle className="text-sm font-medium">资料库已锁定（只读）</AlertTitle>
          <AlertDescription className="text-xs mt-1">
            {readOnlyReason}。当前仅允许查阅与下载凭据，严禁上传新文件或退役现有凭据。
          </AlertDescription>
        </Alert>
      )}

      {/* 拖拽上传区域 / 操作栏 */}
      {canUpload && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files) {
              handleDirectFilesSelected(e.dataTransfer.files);
            }
          }}
          className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
            isDragOver
              ? 'border-primary bg-primary/5'
              : 'border-muted-foreground/25 hover:border-primary/50'
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <Upload className="h-5 w-5 text-muted-foreground" />
          </div>
          <h3 className="mt-2 text-sm font-medium">
            拖拽文件到此处，或点击按钮快速上传凭据
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            支持 PDF、Word (.docx)、Excel (.xlsx)、图片 (JPG, PNG, WEBP)，单文件不超 20MB
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="h-8 gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              选择文件上传
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => folderInputRef.current?.click()}
              disabled={uploading}
              className="h-8 gap-1.5 text-xs"
            >
              <FolderUp className="h-3.5 w-3.5" />
              导入本地文件夹
            </Button>
          </div>

          {uploading && uploadProgress && (
            <div className="mt-4 w-full max-w-xs space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span className="truncate">{uploadProgress.currentFileName}</span>
                <span>
                  {uploadProgress.current}/{uploadProgress.total}
                </span>
              </div>
              <Progress
                value={(uploadProgress.current / uploadProgress.total) * 100}
                className="h-1.5"
              />
            </div>
          )}
        </div>
      )}

      {/* 资料列表卡片 */}
      <Card className="flex flex-1 flex-col">
        <CardHeader className="border-b p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">证据资料清单</CardTitle>
              <Badge variant="outline" className="text-xs">
                {filteredMaterials.length} 份
              </Badge>
            </div>

            {/* 筛选与搜索控件 */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-48">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="搜索文件名/备注..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="h-8 w-28 text-xs">
                  <SelectValue placeholder="分类筛选" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分类</SelectItem>
                  {Object.entries(PROJECT_MATERIAL_CATEGORIES).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-8 w-24 text-xs">
                  <SelectValue placeholder="状态筛选" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="ready">现役</SelectItem>
                  <SelectItem value="retired">已退役</SelectItem>
                </SelectContent>
              </Select>

              <Button
                variant="ghost"
                size="icon"
                onClick={fetchMaterials}
                className="h-8 w-8 text-muted-foreground"
                title="刷新"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardHeader>

        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="flex h-48 items-center justify-center text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="ml-2 text-xs">正在载入资料库清单...</span>
            </div>
          ) : filteredMaterials.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-muted-foreground">
              <File className="h-8 w-8 stroke-1" />
              <p className="mt-2 text-xs">
                {materials.length === 0 ? '暂未上传任何项目资料' : '未匹配到符合条件的资料'}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <TableHead className="w-[300px]">文件名</TableHead>
                  <TableHead className="w-[100px]">分类</TableHead>
                  <TableHead className="w-[90px]">大小</TableHead>
                  <TableHead className="w-[140px]">上传时间</TableHead>
                  <TableHead className="w-[80px]">状态</TableHead>
                  <TableHead>备注</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMaterials.map((m) => {
                  const isRetired = m.status === 'retired';
                  return (
                    <TableRow
                      key={m.id}
                      className={`text-xs ${
                        isRetired ? 'opacity-60 bg-muted/20 text-muted-foreground' : ''
                      }`}
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {getFileIcon(m.mimeType, m.fileName)}
                          <span
                            className="max-w-[260px] truncate"
                            title={m.fileName}
                          >
                            {m.fileName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className="font-normal text-[11px]"
                        >
                          {PROJECT_MATERIAL_CATEGORIES[m.category] || m.category}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-muted-foreground">
                        {formatBytes(m.sizeBytes)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {m.createdAt ? m.createdAt.slice(0, 16) : '-'}
                      </TableCell>
                      <TableCell>
                        {isRetired ? (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            已退役
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 text-[10px]">
                            现役
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[160px] truncate text-muted-foreground" title={m.remark || ''}>
                        {m.remark || '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* 预览 */}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="预览"
                            onClick={() => setPreviewMaterial(m)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>

                          {/* 下载 */}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="下载"
                            asChild
                          >
                            <a
                              href={`/api/projects/${projectId}/materials/${m.id}/download`}
                              download={m.fileName}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </Button>

                          {/* 修改分类/备注（仅现役且可编辑时） */}
                          {canUpload && !isRetired && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="编辑信息"
                              onClick={() => {
                                setEditingMaterial(m);
                                setEditCategory(m.category);
                                setEditRemark(m.remark || '');
                              }}
                            >
                              <Tag className="h-3.5 w-3.5" />
                            </Button>
                          )}

                          {/* 退役（仅现役且可编辑时） */}
                          {canUpload && !isRetired && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:text-destructive"
                              title="标记退役"
                              onClick={() => setRetireTarget(m)}
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </Card>

      {/* 文件夹批量导入暂存弹窗 */}
      <Dialog open={showFolderModal} onOpenChange={setShowFolderModal}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-base">批量导入本地资料文件夹</DialogTitle>
            <DialogDescription className="text-xs">
              已扫描到 {stagedFiles.length} 个文件。请勾选需归档的凭证，并核对分类。
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-auto border rounded-md p-2">
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <TableHead className="w-10">选择</TableHead>
                  <TableHead>文件名</TableHead>
                  <TableHead className="w-24">大小</TableHead>
                  <TableHead className="w-32">分类</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stagedFiles.map((item, idx) => (
                  <TableRow
                    key={idx}
                    className={`text-xs ${item.oversized ? 'opacity-50' : ''}`}
                  >
                    <TableCell>
                      <Checkbox
                        checked={item.selected}
                        disabled={item.oversized}
                        onCheckedChange={(c) => {
                          const copy = [...stagedFiles];
                          copy[idx].selected = !!c;
                          setStagedFiles(copy);
                        }}
                      />
                    </TableCell>
                    <TableCell className="font-medium max-w-[200px] truncate" title={item.file.name}>
                      {item.file.name}
                      {item.oversized && (
                        <span className="ml-2 text-[10px] text-destructive">
                          (超过20MB)
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {formatBytes(item.file.size)}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={item.category}
                        onValueChange={(val: ProjectMaterialCategory) => {
                          const copy = [...stagedFiles];
                          copy[idx].category = val;
                          setStagedFiles(copy);
                        }}
                      >
                        <SelectTrigger className="h-7 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(PROJECT_MATERIAL_CATEGORIES).map(([k, v]) => (
                            <SelectItem key={k} value={k}>
                              {v}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFolderModal(false)}
              className="text-xs"
            >
              取消
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const toUpload = stagedFiles
                  .filter((s) => s.selected && !s.oversized)
                  .map((s) => ({
                    file: s.file,
                    category: s.category,
                    remark: s.remark,
                  }));
                setShowFolderModal(false);
                executeUploadFiles(toUpload);
              }}
              className="text-xs"
            >
              开始导入 (
              {stagedFiles.filter((s) => s.selected && !s.oversized).length} 个文件)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 预览弹窗 */}
      <Dialog
        open={!!previewMaterial}
        onOpenChange={(open) => {
          if (!open) setPreviewMaterial(null);
        }}
      >
        <DialogContent className="max-w-4xl h-[85vh] flex flex-col p-4">
          <DialogHeader className="pb-2 border-b">
            <div className="flex items-center justify-between pr-6">
              <DialogTitle className="text-sm font-semibold truncate max-w-[500px]">
                预览：{previewMaterial?.fileName}
              </DialogTitle>
              {previewMaterial && (
                <Button variant="outline" size="sm" asChild className="h-7 text-xs gap-1">
                  <a
                    href={`/api/projects/${projectId}/materials/${previewMaterial.id}/download`}
                    download={previewMaterial.fileName}
                  >
                    <Download className="h-3 w-3" />
                    下载文件
                  </a>
                </Button>
              )}
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-hidden flex items-center justify-center bg-muted/20 rounded p-2">
            {previewMaterial && (
              <>
                {previewMaterial.mimeType.startsWith('image/') ||
                /\.(jpg|jpeg|png|webp)$/i.test(previewMaterial.fileName) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/projects/${projectId}/materials/${previewMaterial.id}/preview`}
                    alt={previewMaterial.fileName}
                    className="max-h-full max-w-full object-contain rounded"
                  />
                ) : previewMaterial.mimeType === 'application/pdf' ||
                  previewMaterial.fileName.toLowerCase().endsWith('.pdf') ? (
                  <iframe
                    src={`/api/projects/${projectId}/materials/${previewMaterial.id}/preview`}
                    className="w-full h-full border-0 rounded"
                    title={previewMaterial.fileName}
                  />
                ) : (
                  <div className="text-center p-8 space-y-3">
                    <File className="h-12 w-12 text-muted-foreground mx-auto stroke-1" />
                    <div className="text-sm font-medium">该文件格式暂不支持浏览器内直接渲染</div>
                    <p className="text-xs text-muted-foreground">
                      Office 文档（.docx / .xlsx）请下载后使用本地软件查阅。
                    </p>
                    <Button size="sm" asChild className="text-xs">
                      <a
                        href={`/api/projects/${projectId}/materials/${previewMaterial.id}/download`}
                        download={previewMaterial.fileName}
                      >
                        立即下载 ({formatBytes(previewMaterial.sizeBytes)})
                      </a>
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 退役确认弹窗 */}
      <Dialog
        open={!!retireTarget}
        onOpenChange={(open) => {
          if (!open) setRetireTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2 text-destructive">
              <Archive className="h-5 w-5" />
              标记资料退役确认
            </DialogTitle>
            <DialogDescription className="text-xs pt-2 leading-relaxed">
              确定要将 <strong>{retireTarget?.fileName}</strong> 标记为退役状态吗？
              <br />
              <br />
              <strong>注意：</strong>
              退役后的资料后续报告审核流程不再读取，但作为历史凭证在磁盘上<strong>严格保留并继续计入项目存储配额</strong>。
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 sm:gap-0 mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRetireTarget(null)}
              disabled={retiring}
              className="text-xs"
            >
              取消
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleConfirmRetire}
              disabled={retiring}
              className="text-xs"
            >
              {retiring ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
              确认退役
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑分类/备注弹窗 */}
      <Dialog
        open={!!editingMaterial}
        onOpenChange={(open) => {
          if (!open) setEditingMaterial(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">修改凭据分类与备注</DialogTitle>
            <DialogDescription className="text-xs truncate">
              {editingMaterial?.fileName}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">凭据分类</Label>
              <Select
                value={editCategory}
                onValueChange={(val: ProjectMaterialCategory) => setEditCategory(val)}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PROJECT_MATERIAL_CATEGORIES).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">凭据说明 / 备注</Label>
              <Textarea
                rows={3}
                placeholder="填写该凭据的补充说明（如：不动产权证第 1~3 页）"
                value={editRemark}
                onChange={(e) => setEditRemark(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingMaterial(null)}
              disabled={savingEdit}
              className="text-xs"
            >
              取消
            </Button>
            <Button
              size="sm"
              onClick={handleSaveEdit}
              disabled={savingEdit}
              className="text-xs"
            >
              {savingEdit ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
              保存更新
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
