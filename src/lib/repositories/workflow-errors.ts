export class RepositoryNotFoundError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RepositoryNotFoundError';
    }
}

export class RepositoryConflictError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RepositoryConflictError';
    }
}

export class ImmutableVersionError extends RepositoryConflictError {
    constructor(message = '已发布或已停用的版本不可修改') {
        super(message);
        this.name = 'ImmutableVersionError';
    }
}

export class RepositoryValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RepositoryValidationError';
    }
}
