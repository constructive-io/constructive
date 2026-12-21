# Constructive Host Daemon

Run coding sessions on a headless machine and connect to them through the
Constructive v2 machine relay. The daemon exposes its Control API on loopback
and connects outbound to the configured relay.

Use the pairing command from your Constructive client to enroll the machine,
then use `constructive-host start` to connect and `constructive-host status`
to inspect the local enrollment. Node.js 22.19 or newer is required.

Pi is the default harness. The standalone CLI also supports Codex,
Antigravity, a custom ACP command, and a scripted harness for testing.
Applications embedding the daemon can inject additional drivers with
`createExternalDriverRegistry({ drivers })`.
