import { describe, expect, it } from 'vitest';
import {
    groupSenderColor,
    groupSenderLabel,
    isGroupCreatorOutgoingRunStart,
    isGroupSenderRunStart,
    isIncomingSenderRunEnd,
} from './groupThreadSender';

describe('group thread sender labels', () => {
    it('keeps one color for the same handle', () => {
        expect(groupSenderColor('Gavin@CA')).toBe(groupSenderColor('gavin@ca'));
        expect(groupSenderColor('Gavin@CA')).not.toBe(groupSenderColor('Trent66@Liverpool'));
    });

    it('shows the name only when a different person starts speaking', () => {
        expect(
            isGroupSenderRunStart({
                isGroup: true,
                isFromMe: false,
                senderHandle: 'Trent66@Liverpool',
                previous: { senderHandle: 'Gavin@CA', isFromMe: false },
            }),
        ).toBe(true);
        expect(
            isGroupSenderRunStart({
                isGroup: true,
                isFromMe: false,
                senderHandle: 'Trent66@Liverpool',
                previous: { senderHandle: 'Trent66@Liverpool', isFromMe: false },
            }),
        ).toBe(false);
        expect(
            isGroupSenderRunStart({
                isGroup: true,
                isFromMe: true,
                senderHandle: 'Gavin@CA',
                previous: null,
            }),
        ).toBe(false);
        expect(groupSenderLabel('Gavin@CA')).toBe('Gavin@CA');
    });

    it('shows the incoming avatar on the last bubble of a run', () => {
        expect(
            isIncomingSenderRunEnd({
                isFromMe: false,
                senderHandle: 'Calipe',
                next: null,
            }),
        ).toBe(true);
        expect(
            isIncomingSenderRunEnd({
                isFromMe: false,
                senderHandle: 'Calipe',
                next: { senderHandle: 'Calipe', isFromMe: false },
            }),
        ).toBe(false);
        expect(
            isIncomingSenderRunEnd({
                isFromMe: false,
                senderHandle: 'Calipe',
                next: { senderHandle: 'me', isFromMe: true },
            }),
        ).toBe(true);
        expect(
            isIncomingSenderRunEnd({
                isFromMe: true,
                senderHandle: 'me',
                next: null,
            }),
        ).toBe(false);
    });

    it('shows the Creator header on the first outgoing bubble of a run when the group creator posts', () => {
        expect(
            isGroupCreatorOutgoingRunStart({
                isGroup: true,
                isFromMe: true,
                isSenderCreator: true,
                senderHandle: 'Gavin@CA',
                previous: null,
            }),
        ).toBe(true);
        expect(
            isGroupCreatorOutgoingRunStart({
                isGroup: true,
                isFromMe: true,
                isSenderCreator: true,
                senderHandle: 'Gavin@CA',
                previous: { senderHandle: 'Gavin@CA', isFromMe: true },
            }),
        ).toBe(false);
        expect(
            isGroupCreatorOutgoingRunStart({
                isGroup: true,
                isFromMe: true,
                isSenderCreator: true,
                senderHandle: 'Gavin@CA',
                previous: { senderHandle: 'jojo@CountyDublin', isFromMe: false },
            }),
        ).toBe(true);
        expect(
            isGroupCreatorOutgoingRunStart({
                isGroup: true,
                isFromMe: true,
                isSenderCreator: false,
                senderHandle: 'jojo@CountyDublin',
                previous: null,
            }),
        ).toBe(false);
    });
});