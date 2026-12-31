import { assertSpeakerDetails, piEntryToEvents, SPEAKER_TYPE, speakerMessage, speakerOf } from '../src';

const speaker = {
  agentId: 'agent-1',
  name: 'Reviewer',
  at: 1000,
  handoff: { from: 'Builder', message: 'check the migration', count: 1 }
};

const entry = (message: object) => ({
  type: 'custom_message',
  id: 'e1',
  parentId: null as string | null,
  timestamp: '2026-01-01T00:00:00.000Z',
  ...message
});

describe('speaker entries', () => {
  it('reads back the speaker pi saved', () => {
    const [event] = piEntryToEvents(entry(speakerMessage(speaker)));
    expect(event).toMatchObject({ kind: 'custom', customType: SPEAKER_TYPE, entryId: 'e1' });
    expect(speakerOf(event)).toEqual(speaker);
  });

  it('is no speaker for any other event', () => {
    const [event] = piEntryToEvents(entry({ customType: 'acme.note', content: 'x', display: true }));
    expect(speakerOf(event)).toBeNull();
  });

  it('refuses an entry that names nobody or half a handoff', () => {
    expect(() => assertSpeakerDetails({ agentId: 'a' })).toThrow(/no name/);
    expect(() => assertSpeakerDetails({ name: 'A' })).toThrow(/agentId/);
    expect(() => assertSpeakerDetails({ agentId: null, name: 'A' })).toThrow(/no time/);
    expect(() => assertSpeakerDetails({ agentId: null, name: 'A', at: 1, handoff: { from: 'B' } })).toThrow(/handoff/);
  });
});
