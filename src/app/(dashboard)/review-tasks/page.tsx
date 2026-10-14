"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardCheck, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useCurrentUser } from "@/components/auth/require-role";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api-client";
import type { CompletedWorkflowReviewTask, WorkflowReviewTask } from "@/types/institution-workflow";

function formatUserIdentity(displayName: string | null, username: string | null, fallback: string) {
  const preferredName = displayName?.trim() || username?.trim();
  if (!preferredName) return fallback;
  return username && preferredName !== username ? `${preferredName}（${username}）` : preferredName;
}

function ReviewTaskTable({
  tasks,
  completed = false,
}: {
  tasks: WorkflowReviewTask[] | CompletedWorkflowReviewTask[];
  completed?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-md border bg-background">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">项目编号</th>
            <th className="px-4 py-3 font-medium">项目名称</th>
            <th className="px-4 py-3 font-medium">审核阶段</th>
            <th className="px-4 py-3 font-medium">提交人</th>
            <th className="px-4 py-3 font-medium">审核负责人</th>
            <th className="px-4 py-3 font-medium">{completed ? "完成时间" : "提交时间"}</th>
            {completed && <th className="px-4 py-3 font-medium">审核结果</th>}
            <th className="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {tasks.map((task) => (
            <tr key={task.submissionPackageId}>
              <td className="px-4 py-3 text-muted-foreground">{task.projectNumber || "-"}</td>
              <td className="px-4 py-3 font-medium">{task.projectName}</td>
              <td className="px-4 py-3">
                <Badge variant="secondary">{task.stage === "review" ? "复审" : "终审"}</Badge>
              </td>
              <td className="px-4 py-3">
                {formatUserIdentity(
                  task.submittedByDisplayName,
                  task.submittedByUsername,
                  task.submittedById,
                )}
              </td>
              <td className="px-4 py-3">
                {task.assigneeId
                  ? formatUserIdentity(
                    task.assigneeDisplayName,
                    task.assigneeUsername,
                    task.assigneeId,
                  )
                  : <span className="text-warning">尚未指定</span>}
              </td>
              <td className="px-4 py-3 text-muted-foreground">
                {new Date(completed ? (task as CompletedWorkflowReviewTask).completedAt : task.submittedAt).toLocaleString("zh-CN")}
              </td>
              {completed && (
                <td className="px-4 py-3">
                  <Badge variant={(task as CompletedWorkflowReviewTask).status === "approved" ? "default" : "secondary"}>
                    {(task as CompletedWorkflowReviewTask).status === "approved" ? "已通过" : "已退回"}
                  </Badge>
                </td>
              )}
              <td className="px-4 py-3 text-right">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/projects/${task.projectId}/review`}>
                    {completed ? "查看审核" : task.assigneeId ? "进入审核" : "指定人员"}
                  </Link>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {tasks.length === 0 && (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {completed ? "当前没有已完成的审核任务。" : "当前没有待审核任务。"}
        </div>
      )}
    </div>
  );
}

function ReviewTaskList() {
  const { user } = useCurrentUser();
  const [tasks, setTasks] = useState<WorkflowReviewTask[]>([]);
  const [completedTasks, setCompletedTasks] = useState<CompletedWorkflowReviewTask[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiGet<{
      tasks: WorkflowReviewTask[];
      completedTasks: CompletedWorkflowReviewTask[];
    }>("/api/workflow/tasks");
    setLoading(false);
    if (!result.ok) {
      return toast.error("加载审核任务失败", { description: result.error });
    }
    setTasks(result.data.tasks);
    setCompletedTasks(result.data.completedTasks);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-5 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ClipboardCheck className="h-5 w-5" />审核任务
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {user?.role === "admin"
              ? "查看本机构全部待审任务，并处理未分配或需要改派的任务。"
              : "这里只显示明确分配给您的待审项目。"}
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          刷新
        </Button>
      </div>

      {loading && tasks.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />正在加载审核任务...
        </div>
      ) : <ReviewTaskTable tasks={tasks} />}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">审核完成</h2>
        <ReviewTaskTable tasks={completedTasks} completed />
      </section>
    </div>
  );
}

export default function ReviewTasksPage() {
  return <ReviewTaskList />;
}
