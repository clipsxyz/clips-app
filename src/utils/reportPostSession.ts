export type ReportTargetKind = 'post' | 'comment';

export type ReportPostRequest = {
    id: number;
    /** Defaults to post when omitted (existing call sites). */
    kind?: ReportTargetKind;
    postId: string;
    commentId?: string;
    authorHandle?: string;
    onHide?: () => void | Promise<void>;
    onMute?: () => void | Promise<void>;
    onBlock?: () => void | Promise<void>;
};

type Listener = (request: ReportPostRequest | null) => void;

let nextId = 1;
let pending: ReportPostRequest | null = null;
const listeners = new Set<Listener>();

export function reportTargetKind(request: ReportPostRequest): ReportTargetKind {
    return request.kind === 'comment' ? 'comment' : 'post';
}

export function subscribeReportPost(listener: Listener): () => void {
    listeners.add(listener);
    if (pending) listener(pending);
    return () => {
        listeners.delete(listener);
    };
}

export function openReportPost(request: Omit<ReportPostRequest, 'id'>): void {
    pending = { ...request, kind: request.kind ?? 'post', id: nextId++ };
    listeners.forEach((listener) => listener(pending));
}

export function openReportComment(
    request: Omit<ReportPostRequest, 'id' | 'kind'> & { commentId: string },
): void {
    openReportPost({
        ...request,
        kind: 'comment',
        commentId: request.commentId,
        postId: request.postId || '',
    });
}

export function closeReportPost(id: number): void {
    if (pending?.id !== id) return;
    pending = null;
    listeners.forEach((listener) => listener(null));
}
