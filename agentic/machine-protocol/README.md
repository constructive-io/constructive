# @constructive-db/machine-protocol

The wire protocol of a machine that is reached through a relay. The host on the
machine dials out and keeps one WebSocket open; clients send HTTP requests and
open event streams at the relay, which passes them through that socket. This
package holds the paths, the headers, the frames, and the codec that refuses
malformed ones. It carries requests and knows nothing about what they ask for.

It has no dependencies, and its main entry runs in browsers as well as in Node.js.

## Paths

| Who | Path |
| --- | --- |
| Host | `TUNNEL_HOST_CONNECT_PATH`, with `HEADER_MACHINE_ID` and `HEADER_MACHINE_DATABASE` |
| Client request | `tunnelRpcPath(databaseId, machineId, routePath)` |
| Client event stream | `tunnelStreamPath(databaseId, machineId, { after, topic })` |
| Client status check | `tunnelStatusPath(databaseId, machineId)` |

A credential travels as a bearer token. A browser cannot set headers on a
WebSocket, so there it goes into the subprotocol list (`tunnelSubprotocols`),
which keeps it out of the URL. The ids in a path or a header say which machine is
meant; they grant nothing.

## Frames

`encodeTunnelFrame` and `decodeTunnelFrame` turn a `TunnelFrame` into JSON text
and back; both throw on a frame that breaks the rules.

- Relay to host: `enrolled`, `stream_open`, `stream_cancel`, `ping`, `error`.
- Host to relay: `host_facts`, `res_head`, `stream_data`, `stream_end`,
  `stream_reset`, `pong`.

Many streams share one socket and are told apart by their `streamId`.
`sanitizeTunnelHeaders` keeps credentials and hop-by-hop headers out of the
tunnel. `MAX_TUNNEL_CHUNK_BYTES`, `MAX_TUNNEL_STREAMS_PER_HOST` and
`MAX_HOST_FACTS_BYTES` are the limits.

## Tokens

`@constructive-db/machine-protocol/token` needs Node.js. `hashMachineToken` gives
the hash that is stored for a machine's token, and `machineTokenHashMatches`
compares two hashes in constant time.
