import { NextResponse } from 'next/server';
import {
    RepositoryConflictError,
    RepositoryNotFoundError,
    RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';

export function workflowApiError(error: unknown): NextResponse {
    if (error instanceof RepositoryNotFoundError) {
        return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof RepositoryConflictError) {
        return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof RepositoryValidationError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        return NextResponse.json({ error: '版本号已存在' }, { status: 409 });
    }
    throw error;
}
