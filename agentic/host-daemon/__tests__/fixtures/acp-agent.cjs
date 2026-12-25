// The smallest ACP agent that misbehaves: node acp-agent.cjs <behaviour> <file> [message]
//   stubborn  runs a command that writes to <file>, and ignores cancel and SIGTERM
//   dying     writes <message> to stderr and exits on its first prompt; answers once <file> exists
//   mute      never answers
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const readline = require('node:readline');

const [behaviour, file, message] = process.argv.slice(2);
const send = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`);

if (behaviour === 'stubborn') {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 10_000);
}

const answers = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: {} }),
  'session/new': () => ({ sessionId: `session-${process.pid}` }),
  'session/prompt': ({ sessionId }) => {
    if (behaviour === 'stubborn') {
      spawn('sh', ['-c', 'while :; do echo tick >> "$0"; sleep 0.05; done', file], { stdio: 'ignore' });
      return undefined;
    }
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, '');
      fs.writeSync(2, message);
      process.exit(1);
    }
    send({
      method: 'session/update',
      params: {
        sessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
      },
    });
    return { stopReason: 'end_turn' };
  },
};

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || behaviour === 'mute') return;
  if (!answers[method]) return send({ id, error: { code: -32601, message: 'unknown' } });
  const result = answers[method](params);
  if (result) send({ id, result });
});
