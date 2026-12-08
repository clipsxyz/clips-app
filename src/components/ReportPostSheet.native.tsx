import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import {
    getReportReasonOptions,
    reportComment,
    reportPost,
    reportStory,
    type ReportPostReason,
} from '../api/reports';
import {
    UCL_CANVAS_NAVY,
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
} from '../theme/gazetteerAmbientNative';
import {
    closeReportPost,
    reportTargetKind,
    subscribeReportPost,
    type ReportPostRequest,
} from '../utils/reportPostSession';
import {
    currentFollowUp,
    goBackInReport,
    initialReportDraft,
    pickReportChoice,
    pickReportReason,
    reportAuthorLabel,
    reportDetailsText,
    reportSafetyNote,
    reportSummaryRows,
    type ReportDraft,
} from '../utils/reportPostFlow';

type ActionKey = 'hide' | 'mute' | 'block';

/**
 * RN Modal (not gorhom) so report always stacks above other sheets/modals —
 * comments use an RN Modal, and gorhom mounts under that window.
 */
function ReportPostSheet({
    request,
    onClose,
}: {
    request: ReportPostRequest;
    onClose: () => void;
}) {
    const insets = useSafeAreaInsets();
    const [draft, setDraft] = useState<ReportDraft>(initialReportDraft);
    const [note, setNote] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [doneActions, setDoneActions] = useState<ActionKey[]>([]);
    const [actionError, setActionError] = useState<string | null>(null);

    useEffect(() => {
        setDraft(initialReportDraft);
        setNote('');
        setSubmitting(false);
        setError(null);
        setDoneActions([]);
        setActionError(null);
    }, [request.id]);

    const follow = currentFollowUp(draft);
    const safety = reportSafetyNote(draft);
    const author = reportAuthorLabel(request.authorHandle);
    const kind = reportTargetKind(request);
    const noun = kind === 'comment' ? 'comment' : kind === 'story' ? 'Short' : 'post';
    const showBack = draft.phase === 'follow' || draft.phase === 'summary';

    const submit = async () => {
        if (!draft.reason || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            const details = reportDetailsText(draft.answers, note);
            if (kind === 'comment' && request.commentId) {
                await reportComment(request.commentId, draft.reason, details, draft.answers);
            } else if (kind === 'story') {
                await reportStory(request.postId, draft.reason, details, draft.answers);
            } else {
                await reportPost(request.postId, draft.reason, details, draft.answers);
            }
            setDraft((prev) => ({ ...prev, phase: 'done' }));
        } catch {
            setError('Could not send the report. Try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const runAction = async (key: ActionKey) => {
        if (doneActions.includes(key)) return;
        setActionError(null);
        try {
            if (key === 'hide') await request.onHide?.();
            if (key === 'mute') await request.onMute?.();
            if (key === 'block') await request.onBlock?.();
            setDoneActions((prev) => [...prev, key]);
        } catch {
            setActionError('That did not work. Try again.');
        }
    };

    return (
        <Modal
            visible
            transparent
            animationType="slide"
            statusBarTranslucent
            presentationStyle="overFullScreen"
            hardwareAccelerated
            onRequestClose={onClose}
        >
            <View style={styles.overlay}>
                <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Dismiss report" />
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.sheetWrap}
                >
                    <View
                        style={[
                            styles.sheet,
                            { paddingBottom: Math.max(insets.bottom, 16) },
                        ]}
                    >
                        <View style={styles.handleWrap}>
                            <View style={styles.handle} />
                        </View>
                        <View style={styles.header}>
                            {showBack ? (
                                <Pressable
                                    style={styles.iconBtn}
                                    onPress={() => setDraft((prev) => goBackInReport(prev))}
                                    accessibilityRole="button"
                                    accessibilityLabel="Back"
                                >
                                    <Icon name="chevron-back" size={22} color={UCL_TEXT_PRIMARY} />
                                </Pressable>
                            ) : (
                                <View style={styles.iconBtn} />
                            )}
                            <Text style={styles.title} numberOfLines={1}>
                                {draft.phase === 'done' ? 'Report sent' : `Report ${noun}`}
                            </Text>
                            <Pressable
                                style={styles.iconBtn}
                                onPress={onClose}
                                accessibilityRole="button"
                                accessibilityLabel="Close"
                            >
                                <Icon name="close" size={22} color={UCL_TEXT_PRIMARY} />
                            </Pressable>
                        </View>

                        <ScrollView
                            contentContainerStyle={styles.scroll}
                            keyboardShouldPersistTaps="handled"
                            bounces={false}
                        >
                            {draft.phase === 'reason' ? (
                                <>
                                    <Text style={styles.question}>Why are you reporting this {noun}?</Text>
                                    {getReportReasonOptions().map((option) => (
                                        <ChoiceRow
                                            key={option.id}
                                            label={option.label}
                                            onPress={() =>
                                                setDraft(pickReportReason(option.id as ReportPostReason))
                                            }
                                        />
                                    ))}
                                </>
                            ) : null}

                            {draft.phase === 'follow' && follow ? (
                                <>
                                    <Text style={styles.question}>{follow.question}</Text>
                                    {follow.choices.map((choice) => (
                                        <ChoiceRow
                                            key={choice.id}
                                            label={choice.label}
                                            onPress={() => setDraft((prev) => pickReportChoice(prev, choice))}
                                        />
                                    ))}
                                </>
                            ) : null}

                            {draft.phase === 'summary' ? (
                                <>
                                    <Text style={styles.question}>Review your report</Text>
                                    {reportSummaryRows(draft).map((line) => (
                                        <Text key={line} style={styles.summaryLine}>
                                            {line}
                                        </Text>
                                    ))}
                                    {safety ? <Text style={styles.safety}>{safety}</Text> : null}
                                    <Text style={styles.noteLabel}>Add a note</Text>
                                    <TextInput
                                        style={styles.note}
                                        value={note}
                                        onChangeText={setNote}
                                        placeholder="Optional"
                                        placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                        maxLength={300}
                                        multiline
                                        editable={!submitting}
                                    />
                                    {error ? <Text style={styles.error}>{error}</Text> : null}
                                    <Pressable
                                        style={[styles.submit, submitting && styles.submitDisabled]}
                                        onPress={() => void submit()}
                                        disabled={submitting}
                                    >
                                        {submitting ? (
                                            <ActivityIndicator color="#000000" />
                                        ) : (
                                            <Text style={styles.submitText}>Submit</Text>
                                        )}
                                    </Pressable>
                                </>
                            ) : null}

                            {draft.phase === 'done' ? (
                                <>
                                    <Text style={styles.thanks}>
                                        Thanks for reporting. We will review this {noun}. {author} is not told
                                        who reported it.
                                    </Text>
                                    {safety ? <Text style={styles.safety}>{safety}</Text> : null}
                                    <Text style={styles.question}>
                                        {kind === 'comment'
                                            ? 'While you wait, you can mute or block this account.'
                                            : 'While you wait, you can hide it from your feed.'}
                                    </Text>
                                    {request.onHide ? (
                                        <ChoiceRow
                                            label={
                                                doneActions.includes('hide')
                                                    ? kind === 'comment'
                                                        ? 'Comment hidden'
                                                        : 'Post hidden'
                                                    : kind === 'comment'
                                                      ? 'Hide comment'
                                                      : 'Hide post'
                                            }
                                            onPress={() => void runAction('hide')}
                                        />
                                    ) : null}
                                    {request.onMute ? (
                                        <ChoiceRow
                                            label={
                                                doneActions.includes('mute')
                                                    ? `Muted ${author}`
                                                    : `Mute ${author}`
                                            }
                                            onPress={() => void runAction('mute')}
                                        />
                                    ) : null}
                                    {request.onBlock ? (
                                        <ChoiceRow
                                            label={
                                                doneActions.includes('block')
                                                    ? `Blocked ${author}`
                                                    : `Block ${author}`
                                            }
                                            danger
                                            onPress={() => void runAction('block')}
                                        />
                                    ) : null}
                                    {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
                                    <Pressable style={styles.submit} onPress={onClose}>
                                        <Text style={styles.submitText}>Done</Text>
                                    </Pressable>
                                </>
                            ) : null}
                        </ScrollView>
                    </View>
                </KeyboardAvoidingView>
            </View>
        </Modal>
    );
}

function ChoiceRow({
    label,
    onPress,
    danger,
}: {
    label: string;
    onPress: () => void;
    danger?: boolean;
}) {
    return (
        <Pressable style={styles.choice} onPress={onPress}>
            <Text style={[styles.choiceText, danger && styles.choiceDanger]}>{label}</Text>
            <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
        </Pressable>
    );
}

export default function ReportPostSheetHost() {
    const [request, setRequest] = useState<ReportPostRequest | null>(null);

    useEffect(() => subscribeReportPost(setRequest), []);

    if (!request) return null;

    return (
        <ReportPostSheet
            request={request}
            onClose={() => {
                closeReportPost(request.id);
                setRequest(null);
            }}
        />
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.6)',
    },
    sheetWrap: {
        maxHeight: '88%',
    },
    sheet: {
        backgroundColor: UCL_CANVAS_NAVY,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.08)',
        maxHeight: '100%',
    },
    handleWrap: {
        alignItems: 'center',
        paddingTop: 10,
        paddingBottom: 4,
    },
    handle: {
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.3)',
    },
    scroll: {
        paddingHorizontal: 16,
        paddingBottom: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 8,
        paddingBottom: 8,
    },
    iconBtn: {
        width: 36,
        height: 36,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        flex: 1,
        textAlign: 'center',
        color: UCL_TEXT_PRIMARY,
        fontSize: 18,
        fontWeight: '600',
    },
    question: {
        color: UCL_TEXT_PRIMARY,
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 12,
    },
    choice: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.12)',
    },
    choiceText: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: 16,
        marginRight: 12,
    },
    choiceDanger: {
        color: '#FCA5A5',
    },
    summaryLine: {
        color: '#E2E8F0',
        fontSize: 15,
        marginBottom: 8,
    },
    safety: {
        color: '#FDE68A',
        fontSize: 13,
        lineHeight: 18,
        marginTop: 4,
        marginBottom: 12,
    },
    noteLabel: {
        color: '#E2E8F0',
        fontSize: 11,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        marginTop: 8,
        marginBottom: 6,
    },
    note: {
        minHeight: 72,
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        borderRadius: 10,
        color: UCL_TEXT_PRIMARY,
        fontSize: 15,
        paddingHorizontal: 12,
        paddingVertical: 12,
        textAlignVertical: 'top',
    },
    error: {
        color: '#FCA5A5',
        fontSize: 13,
        marginTop: 10,
    },
    submit: {
        marginTop: 16,
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    submitDisabled: {
        opacity: 0.6,
    },
    submitText: {
        color: UCL_CANVAS_NAVY,
        fontSize: 15,
        fontWeight: '700',
    },
    thanks: {
        color: '#E2E8F0',
        fontSize: 15,
        lineHeight: 21,
        marginBottom: 16,
    },
});
