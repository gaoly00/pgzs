import '@tiptap/core';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        livePlaceholder: {
            livePHResolve: (vals?: Record<string, string | number | null>) => ReturnType;
        };
    }
}
