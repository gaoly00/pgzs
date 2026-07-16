'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useSmartValStore } from '@/store';
import { Loader2 } from 'lucide-react';

export default function NewProjectPage() {
  const router = useRouter();
  const createProjectViaAPI = useSmartValStore((s) => s.createProjectViaAPI);
  const created = useRef(false);

  useEffect(() => {
    if (created.current) return;
    created.current = true;

    (async () => {
      try {
        const id = await createProjectViaAPI({
          name: '新项目',
          projectNumber: '',
          projectType: 'market-value',
          valuationMethods: [],
        });
        router.replace(`/projects/${id}/basic-info`);
      } catch {
        router.replace('/projects');
      }
    })();
  }, []);

  return (
    <div className="flex items-center justify-center h-full text-muted-foreground gap-2">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在创建项目…
    </div>
  );
}
