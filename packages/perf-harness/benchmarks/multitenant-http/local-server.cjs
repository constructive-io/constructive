// Resolve the server and its configuration from the checkout being measured.
const { Server } = require(process.cwd() + '/graphql/server/dist');
const { getEnvOptions } = require(process.cwd() + '/graphql/env/dist');
const server = new Server(getEnvOptions({ server: { host: '127.0.0.1', port: 0 } }));
server.addEventListener();
const listener = server.listen();
listener.once('listening', () => process.send(listener.address().port));
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await server.close({ closeCaches: true });
  process.exit(0);
}
process.once('message', stop);
process.once('disconnect', stop);
process.once('SIGTERM', stop);
