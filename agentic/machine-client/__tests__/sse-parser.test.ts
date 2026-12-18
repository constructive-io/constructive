import { type HostEvent, SseStreamParser } from '../src';

describe('SseStreamParser', () => {
  test('parses chunked CRLF events, id cursors, gap/ping comments, and ignores malformed JSON', () => {
    const events: Array<{ event: HostEvent; id?: number }> = [];
    let gaps = 0;
    let pings = 0;

    const parser = new SseStreamParser({
      onEvent: (event, id) => events.push({ event, id }),
      onGap: () => {
        gaps++;
      },
      onPing: () => {
        pings++;
      }
    });

    const ev1: HostEvent = { seq: 5, ts: 100, payload: { kind: 'workspaces_changed' } };
    const ev2: HostEvent = { seq: 6, ts: 200, payload: { kind: 'chat_deleted', chatId: 'c-1' } };

    parser.feed(': ping\r\n: gap\r\nid: 5\r\ndata: ' + JSON.stringify(ev1).slice(0, 12));
    expect(events).toHaveLength(0);
    expect(pings).toBe(1);
    expect(gaps).toBe(1);

    parser.feed(JSON.stringify(ev1).slice(12) + '\r\n\r\n');
    expect(events).toEqual([{ event: ev1, id: 5 }]);

    // Malformed JSON is ignored without disrupting subsequent events
    parser.feed('id: 99\ndata: {not-valid-json\n\n');
    expect(events).toHaveLength(1);

    // Event without explicit id falls back to event.seq
    parser.feed(`data: ${JSON.stringify(ev2)}\n\n`);
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({ event: ev2, id: 6 });

    // reset() discards buffered partial data
    parser.feed('id: 7\ndata: {"partial":true');
    parser.reset();
    parser.feed('\n\n');
    expect(events).toHaveLength(2);
  });
});
