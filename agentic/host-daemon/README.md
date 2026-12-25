# Constructive Host Daemon

Run coding sessions on a headless machine and connect to them through the
Constructive v2 machine relay. The daemon exposes its Control API on loopback
and connects outbound to the configured relay.

Use the pairing command from your Constructive client to enroll the machine,
then use `constructive-host start` to connect and `constructive-host status`
to inspect the local enrollment. Node.js 22.19 or newer is required.

A turn that fails on the network waits and is tried again; the log and the
chat's `retrying` field say why. Turns still open when the host stops continue
once it is back, but one that was running for the third time ends with an error.

Pi is the default harness. The standalone CLI also supports Codex,
Antigravity, a custom ACP command, and a scripted harness for testing.
Applications embedding the daemon can inject additional drivers with
`createExternalDriverRegistry({ drivers })`.

An application that brings its own agent can import only the part it needs:
`@constructive-db/host-daemon/core` is the tunnel, the Control API and the
workspace file access, without any agent SDK, and
`@constructive-db/host-daemon/drivers` is the external CLI drivers.
