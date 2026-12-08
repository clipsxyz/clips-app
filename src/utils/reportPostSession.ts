export type ReportTargetKind = 'post' | 'comment' | 'story';

export type ReportPostRequest = {
    id: number;
    /** Defaults to post when omitted (existing call sites). */
    kind?: ReportTargetKind;
    /** Post id, or story id when `kind` is `story`. */
    postId: string;
    commentId?: string;
    authorHandle?: string;
    onHide?: () => void | Promise<void>;
    onMute?: () => void | Promise<void>;
    onBlock?: () => void | Promise<void>;
    /** Called when the report sheet is dismissed (after report or cancel). */
    onDismiss?: () => void;
};

type Listener = (request: ReportPostRequest | null) => void;

let nextId = 1;
let pending: ReportPostRequest | null = null;
const listeners = new Set<Listener>();

export function reportTargetKind(request: ReportPostRequest): ReportTargetKind {
    if (request.kind === 'comment') return 'comment';
    if (request.kind === 'story') return 'story';
    return 'post';
}

export function openReportStory(
    request: Omit<ReportPostRequest, 'id' | 'kind'> & { postId: string },
): void {
    openReportPost({
        ...request,
        kind: 'story',
        postId: request.postId,
    });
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
    const dismiss = pending.onDismiss;
    pending = null;
    listeners.forEach((listener) => listener(null));
    dismiss?.();
}
