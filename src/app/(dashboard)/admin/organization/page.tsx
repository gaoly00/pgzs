'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { RequireRole, useCurrentUser } from '@/components/auth/require-role';
import { Button } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';

type BusinessRole = 'valuer' | 'reviewer' | 'final_reviewer' | 'institution_viewer' | 'finance';

type OrganizationUnit = {
  id: string;
  name: string;
  parentId: string | null;
  managerUserId: string | null;
};

type OrganizationMember = {
  id: string;
  username: string;
  displayName: string;
  organizationUnitId: string;
  businessRoles: BusinessRole[];
};

const ROLE_LABELS: Record<BusinessRole, string> = {
  valuer: '作业人',
  reviewer: '复审人员',
  final_reviewer: '终审人员',
  institution_viewer: '机构查看者',
  finance: '财务人员',
};

const DISPLAY_NAME_REGEX = /^[\u4e00-\u9fa5a-zA-Z0-9\s·\-_]+$/;

function OrganizationManagementContent() {
  const { user: currentUser } = useCurrentUser();
  const [units, setUnits] = useState<OrganizationUnit[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [loading, setLoading] = useState(true);

  // 筛选与选择
  const [selectedUnitId, setSelectedUnitId] = useState<string>('all');
  const [searchKeyword, setSearchKeyword] = useState('');

  // 对话框状态
  const [createUnitOpen, setCreateUnitOpen] = useState(false);
  const [createMemberOpen, setCreateMemberOpen] = useState(false);
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [transferAdminOpen, setTransferAdminOpen] = useState(false);
  const [targetMember, setTargetMember] = useState<OrganizationMember | null>(null);

  // 表单状态：新建部门
  const [unitName, setUnitName] = useState('');
  const [unitParentId, setUnitParentId] = useState('none');
  const [unitManagerUserId, setUnitManagerUserId] = useState('none');
  const [creatingUnit, setCreatingUnit] = useState(false);

  // 表单状态：新建成员
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newUnitId, setNewUnitId] = useState('');
  const [newRoles, setNewRoles] = useState<BusinessRole[]>(['valuer']);
  const [creatingMember, setCreatingMember] = useState(false);

  // 表单状态：重置密码
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [resettingPassword, setResettingPassword] = useState(false);

  // 表单状态：转让管理员
  const [transferConfirmText, setTransferConfirmText] = useState('');
  const [transferringAdmin, setTransferringAdmin] = useState(false);

  // 单行保存 loading 标记
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [savingUnitId, setSavingUnitId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiGet<{ units: OrganizationUnit[]; members: OrganizationMember[] }>(
      '/api/admin/organization',
    );
    setLoading(false);
    if (!result.ok) {
      toast.error('加载组织信息失败', { description: result.error });
      return;
    }
    setUnits(result.data.units);
    setMembers(result.data.members);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 新建部门
  const createUnit = async () => {
    setCreatingUnit(true);
    const result = await apiPost('/api/admin/organization', {
      action: 'create_unit',
      name: unitName,
      parentId: unitParentId === 'none' ? null : unitParentId,
      managerUserId: unitManagerUserId === 'none' ? null : unitManagerUserId,
    });
    setCreatingUnit(false);
    if (!result.ok) {
      toast.error('创建部门失败', { description: result.error });
      return;
    }
    toast.success('部门创建成功');
    setCreateUnitOpen(false);
    setUnitName('');
    setUnitParentId('none');
    setUnitManagerUserId('none');
    await load();
  };

  // 保存部门变更
  const updateUnit = async (
    unit: OrganizationUnit,
    nextName: string,
    nextParentId: string | null,
    nextManagerUserId: string | null,
  ) => {
    setSavingUnitId(unit.id);
    const result = await apiPatch('/api/admin/organization', {
      action: 'update_unit',
      unitId: unit.id,
      name: nextName,
      parentId: nextParentId,
      managerUserId: nextManagerUserId,
    });
    setSavingUnitId(null);
    if (!result.ok) {
      toast.error('保存部门信息失败', { description: result.error });
      return;
    }
    toast.success('部门信息已更新');
    await load();
  };

  // 新建成员
  const createMember = async () => {
    const trimmedDisplay = newDisplayName.trim();
    if (!trimmedDisplay) {
      toast.error('请输入成员姓名');
      return;
    }
    if (!DISPLAY_NAME_REGEX.test(trimmedDisplay)) {
      toast.error('姓名仅允许中文、英文字母、数字、空格、间隔点和连字符');
      return;
    }
    if (!newUsername.trim()) {
      toast.error('请输入用户名');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('初始密码至少需要 6 个字符');
      return;
    }

    setCreatingMember(true);
    const result = await apiPost('/api/admin/organization', {
      action: 'create_member',
      username: newUsername.trim(),
      displayName: trimmedDisplay,
      password: newPassword,
      organizationUnitId: newUnitId || (units[0]?.id ?? ''),
      businessRoles: newRoles,
    });
    setCreatingMember(false);
    if (!result.ok) {
      toast.error('新建成员失败', { description: result.error });
      return;
    }
    toast.success('成员创建成功');
    setCreateMemberOpen(false);
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    setNewRoles(['valuer']);
    await load();
  };

  // 保存成员变更
  const updateMember = async (
    member: OrganizationMember,
    organizationUnitId: string,
    businessRoles: BusinessRole[],
  ) => {
    setSavingMemberId(member.id);
    const result = await apiPatch('/api/admin/organization', {
      action: 'update_member',
      userId: member.id,
      organizationUnitId,
      businessRoles,
    });
    setSavingMemberId(null);
    if (!result.ok) {
      toast.error('保存成员信息失败', { description: result.error });
      return;
    }
    toast.success('成员信息已保存');
    await load();
  };

  // 提交重置密码
  const submitResetPassword = async () => {
    if (!targetMember) return;
    if (newResetPassword.length < 6) {
      toast.error('新密码至少需要 6 个字符');
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      toast.error('两次输入的密码不一致');
      return;
    }

    setResettingPassword(true);
    const result = await apiPost('/api/admin/organization', {
      action: 'reset_password',
      targetUserId: targetMember.id,
      newPassword: newResetPassword,
    });
    setResettingPassword(false);
    if (!result.ok) {
      toast.error('重置密码失败', { description: result.error });
      return;
    }
    toast.success(`已重置用户 ${targetMember.username} 的密码`);
    setResetPasswordOpen(false);
    setTargetMember(null);
    setNewResetPassword('');
    setConfirmResetPassword('');
  };

  // 提交转让管理员
  const submitTransferAdmin = async () => {
    if (!targetMember) return;
    if (transferConfirmText !== targetMember.username) {
      toast.error(`请输入 "${targetMember.username}" 确认转让`);
      return;
    }

    setTransferringAdmin(true);
    const result = await apiPost('/api/admin/organization', {
      action: 'transfer_admin',
      targetUserId: targetMember.id,
    });
    setTransferringAdmin(false);
    if (!result.ok) {
      toast.error('管理员转让失败', { description: result.error });
      return;
    }
    toast.success(`管理员已成功转让给 ${targetMember.username}`);
    setTransferAdminOpen(false);
    setTargetMember(null);
    setTransferConfirmText('');
    await load();
  };

  // 筛选成员列表
  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      const matchUnit = selectedUnitId === 'all' || m.organizationUnitId === selectedUnitId;
      const matchKw =
        !searchKeyword.trim() ||
        m.displayName.toLowerCase().includes(searchKeyword.toLowerCase()) ||
        m.username.toLowerCase().includes(searchKeyword.toLowerCase());
      return matchUnit && matchKw;
    });
  }, [members, selectedUnitId, searchKeyword]);

  if (loading) {
    return (
      <div className="flex min-h-80 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        正在加载组织与人员数据...
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-6">
      {/* 头部导航与操作栏 */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" className="mt-0.5">
            <Link href="/admin">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <Building2 className="h-5 w-5 text-primary" />
              组织与人员
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              一站式管理机构部门层级、成员账号、业务岗位角色分配与账号安全维护。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" onClick={() => setCreateUnitOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            新建部门
          </Button>
          <Button onClick={() => setCreateMemberOpen(true)}>
            <UserPlus className="mr-1.5 h-4 w-4" />
            新建成员
          </Button>
        </div>
      </header>

      {/* 部门架构管理卡片 */}
      <section className="rounded-lg border bg-card p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2 font-medium">
            <Building2 className="h-4 w-4 text-primary" />
            <span>部门架构设置</span>
            <Badge variant="secondary" className="text-xs font-normal">
              共 {units.length} 个部门
            </Badge>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">部门名称</th>
                <th className="px-4 py-2.5 font-medium">上级部门</th>
                <th className="px-4 py-2.5 font-medium">部门负责人</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {units.map((unit) => (
                <OrganizationUnitRow
                  key={unit.id}
                  unit={unit}
                  units={units}
                  members={members}
                  saving={savingUnitId === unit.id}
                  onSave={updateUnit}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 成员列表与角色权限配置 */}
      <section className="rounded-lg border bg-card p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b pb-3">
          <div className="flex items-center gap-2 font-medium">
            <Users className="h-4 w-4 text-primary" />
            <span>成员归属与身份配置</span>
            <Badge variant="secondary" className="text-xs font-normal">
              {filteredMembers.length} / {members.length} 人
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* 部门筛选 */}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>部门筛选:</span>
              <Select value={selectedUnitId} onValueChange={setSelectedUnitId}>
                <SelectTrigger className="h-8 w-36 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部部门</SelectItem>
                  {units.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* 搜索框 */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="搜索姓名或账号..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                className="h-8 w-44 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">成员信息</th>
                <th className="px-4 py-3 font-medium">主部门</th>
                <th className="px-4 py-3 font-medium">业务身份角色</th>
                <th className="px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredMembers.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  units={units}
                  isSelf={currentUser?.userId === member.id}
                  saving={savingMemberId === member.id}
                  onSave={updateMember}
                  onResetPassword={(m) => {
                    setTargetMember(m);
                    setNewResetPassword('');
                    setConfirmResetPassword('');
                    setResetPasswordOpen(true);
                  }}
                  onTransferAdmin={(m) => {
                    setTargetMember(m);
                    setTransferConfirmText('');
                    setTransferAdminOpen(true);
                  }}
                />
              ))}
              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                    未找到匹配的成员记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 对话框：新建部门 */}
      <Dialog open={createUnitOpen} onOpenChange={setCreateUnitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建部门</DialogTitle>
            <DialogDescription>
              设置部门名称、层级归属及负责人（部门负责人可查看该部门及下属部门的项目）。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="organization-unit-name">部门名称</Label>
              <Input
                id="organization-unit-name"
                placeholder="例如：华北项目一部"
                value={unitName}
                onChange={(event) => setUnitName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>上级部门</Label>
              <Select value={unitParentId} onValueChange={setUnitParentId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">无上级部门（一级部门）</SelectItem>
                  {units.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>部门负责人</Label>
              <Select value={unitManagerUserId} onValueChange={setUnitManagerUserId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">暂不指定</SelectItem>
                  {members.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.displayName}（{member.username}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateUnitOpen(false)}>
              取消
            </Button>
            <Button
              disabled={creatingUnit || !unitName.trim()}
              onClick={() => void createUnit()}
            >
              {creatingUnit && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 对话框：新建成员 */}
      <Dialog open={createMemberOpen} onOpenChange={setCreateMemberOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新建机构成员</DialogTitle>
            <DialogDescription>
              录入成员姓名、登录账号、初始密码，并直接配置其归属部门与业务岗位。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="member-display-name">真实姓名</Label>
                <Input
                  id="member-display-name"
                  placeholder="例如：张三"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="member-username">登录用户名</Label>
                <Input
                  id="member-username"
                  placeholder="例如：zhangsan"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-password">初始密码</Label>
              <Input
                id="member-password"
                type="password"
                placeholder="至少 6 位字符"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>归属部门</Label>
              <Select
                value={newUnitId || units[0]?.id || ''}
                onValueChange={setNewUnitId}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {units.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>业务身份（可多选）</Label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(Object.keys(ROLE_LABELS) as BusinessRole[]).map((role) => {
                  const selected = newRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() =>
                        setNewRoles((cur) =>
                          selected
                            ? cur.filter((r) => r !== role)
                            : [...cur, role],
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10 text-primary font-medium'
                          : 'border-muted-foreground/30 text-muted-foreground hover:border-foreground/40'
                      }`}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateMemberOpen(false)}>
              取消
            </Button>
            <Button
              disabled={
                creatingMember ||
                !newDisplayName.trim() ||
                !newUsername.trim() ||
                newPassword.length < 6
              }
              onClick={() => void createMember()}
            >
              {creatingMember && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              创建成员
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 对话框：重置密码 */}
      <Dialog open={resetPasswordOpen} onOpenChange={setResetPasswordOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重置 {targetMember?.displayName} 的登录密码</DialogTitle>
            <DialogDescription>
              账号：{targetMember?.username}。重置后该成员需使用新密码登录系统。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-new-password">新密码</Label>
              <Input
                id="reset-new-password"
                type="password"
                placeholder="至少 6 位字符"
                value={newResetPassword}
                onChange={(e) => setNewResetPassword(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-confirm-password">确认新密码</Label>
              <Input
                id="reset-confirm-password"
                type="password"
                placeholder="再次输入新密码"
                value={confirmResetPassword}
                onChange={(e) => setConfirmResetPassword(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetPasswordOpen(false)}>
              取消
            </Button>
            <Button
              disabled={resettingPassword || newResetPassword.length < 6}
              onClick={() => void submitResetPassword()}
            >
              {resettingPassword && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              确认重置
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 对话框：转让管理员 */}
      <Dialog open={transferAdminOpen} onOpenChange={setTransferAdminOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              转让机构管理员身份
            </DialogTitle>
            <DialogDescription>
              你正在将本机构的【机构管理员】权限转让给{' '}
              <strong>
                {targetMember?.displayName}（{targetMember?.username}）
              </strong>
              。转让后你将降级为终审负责人（Manager），无法撤销。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="transfer-confirm-input">
                请输入目标账号 <strong>{targetMember?.username}</strong> 以确认转让：
              </Label>
              <Input
                id="transfer-confirm-input"
                placeholder={targetMember?.username}
                value={transferConfirmText}
                onChange={(e) => setTransferConfirmText(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferAdminOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={
                transferringAdmin ||
                transferConfirmText !== targetMember?.username
              }
              onClick={() => void submitTransferAdmin()}
            >
              {transferringAdmin && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              确认转让
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MemberRow({
  member,
  units,
  isSelf,
  saving,
  onSave,
  onResetPassword,
  onTransferAdmin,
}: {
  member: OrganizationMember;
  units: OrganizationUnit[];
  isSelf: boolean;
  saving: boolean;
  onSave: (
    member: OrganizationMember,
    unitId: string,
    roles: BusinessRole[],
  ) => Promise<void>;
  onResetPassword: (member: OrganizationMember) => void;
  onTransferAdmin: (member: OrganizationMember) => void;
}) {
  const [organizationUnitId, setOrganizationUnitId] = useState(member.organizationUnitId);
  const [roles, setRoles] = useState<BusinessRole[]>(member.businessRoles);

  useEffect(() => {
    setOrganizationUnitId(member.organizationUnitId);
    setRoles(member.businessRoles);
  }, [member]);

  const toggleRole = (role: BusinessRole) =>
    setRoles((current) =>
      current.includes(role)
        ? current.filter((item) => item !== role)
        : [...current, role],
    );

  const isDirty =
    organizationUnitId !== member.organizationUnitId ||
    roles.length !== member.businessRoles.length ||
    roles.some((r) => !member.businessRoles.includes(r));

  return (
    <tr className="hover:bg-muted/20 transition-colors">
      {/* 姓名与账号 */}
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <div>
            <p className="font-medium text-foreground flex items-center gap-1.5">
              {member.displayName}
              {isSelf && (
                <Badge variant="outline" className="text-[10px] py-0 px-1 font-normal text-muted-foreground">
                  当前账号
                </Badge>
              )}
            </p>
            <p className="text-xs text-muted-foreground">账号: {member.username}</p>
          </div>
        </div>
      </td>

      {/* 所属部门 */}
      <td className="px-4 py-3">
        <Select
          value={organizationUnitId}
          onValueChange={setOrganizationUnitId}
        >
          <SelectTrigger className="h-8 w-44 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {units.map((unit) => (
              <SelectItem key={unit.id} value={unit.id} className="text-xs">
                {unit.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>

      {/* 业务身份 */}
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(ROLE_LABELS) as BusinessRole[]).map((role) => {
            const active = roles.includes(role);
            return (
              <button
                key={role}
                type="button"
                onClick={() => toggleRole(role)}
                className={`rounded-md border px-2 py-0.5 text-xs transition-colors ${
                  active
                    ? 'border-primary bg-primary/10 text-primary font-medium'
                    : 'border-muted-foreground/30 text-muted-foreground hover:border-foreground/40'
                }`}
              >
                {ROLE_LABELS[role]}
              </button>
            );
          })}
        </div>
      </td>

      {/* 操作按钮 */}
      <td className="px-4 py-3 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant={isDirty ? 'default' : 'outline'}
            className="h-8 text-xs"
            disabled={saving || !isDirty}
            onClick={() => void onSave(member, organizationUnitId, roles)}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <>
                <Save className="mr-1 h-3.5 w-3.5" />
                保存
              </>
            )}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
            title={`重置 ${member.username} 的密码`}
            onClick={() => onResetPassword(member)}
          >
            <KeyRound className="h-3.5 w-3.5" />
          </Button>

          {!isSelf && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
              title={`将管理员身份转让给 ${member.username}`}
              onClick={() => onTransferAdmin(member)}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function OrganizationUnitRow({
  unit,
  units,
  members,
  saving,
  onSave,
}: {
  unit: OrganizationUnit;
  units: OrganizationUnit[];
  members: OrganizationMember[];
  saving: boolean;
  onSave: (
    unit: OrganizationUnit,
    name: string,
    parentId: string | null,
    managerUserId: string | null,
  ) => Promise<void>;
}) {
  const [name, setName] = useState(unit.name);
  const [parentId, setParentId] = useState(unit.parentId ?? 'none');
  const [managerUserId, setManagerUserId] = useState(unit.managerUserId ?? 'none');
  const isDefault = unit.id.startsWith('default:');

  useEffect(() => {
    setName(unit.name);
    setParentId(unit.parentId ?? 'none');
    setManagerUserId(unit.managerUserId ?? 'none');
  }, [unit]);

  if (isDefault) {
    return (
      <tr className="bg-muted/10">
        <td className="px-4 py-2.5 font-medium text-muted-foreground flex items-center gap-2">
          {unit.name}
          <Badge variant="outline" className="text-[10px] py-0 font-normal">
            系统预设
          </Badge>
        </td>
        <td className="px-4 py-2.5 text-muted-foreground text-xs">-</td>
        <td className="px-4 py-2.5 text-muted-foreground text-xs">-</td>
      </tr>
    );
  }

  const isDirty =
    name !== unit.name ||
    (parentId === 'none' ? null : parentId) !== unit.parentId ||
    (managerUserId === 'none' ? null : managerUserId) !== unit.managerUserId;

  return (
    <tr className="hover:bg-muted/20 transition-colors">
      <td className="px-4 py-2.5">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-8 w-44 text-xs"
        />
      </td>
      <td className="px-4 py-2.5">
        <Select value={parentId} onValueChange={setParentId}>
          <SelectTrigger className="h-8 w-40 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none" className="text-xs">
              无上级部门
            </SelectItem>
            {units
              .filter((candidate) => candidate.id !== unit.id)
              .map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id} className="text-xs">
                  {candidate.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </td>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Select value={managerUserId} onValueChange={setManagerUserId}>
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none" className="text-xs">
                暂不指定
              </SelectItem>
              {members.map((member) => (
                <SelectItem key={member.id} value={member.id} className="text-xs">
                  {member.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant={isDirty ? 'default' : 'ghost'}
            className="h-8 w-8 p-0"
            disabled={saving || !isDirty || !name.trim()}
            onClick={() =>
              void onSave(
                unit,
                name,
                parentId === 'none' ? null : parentId,
                managerUserId === 'none' ? null : managerUserId,
              )
            }
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      </td>
    </tr>
  );
}

export default function OrganizationManagementPage() {
  return (
    <RequireRole allowedRoles={['admin']}>
      <OrganizationManagementContent />
    </RequireRole>
  );
}