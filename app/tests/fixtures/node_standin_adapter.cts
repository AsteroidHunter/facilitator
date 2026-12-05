// A stand-in for an ACP agent's adapter, for the operator's tests that need a real
// Node in front: it starts the scripted agent (fixtures/fake_acp_agent.py) as its own
// child, with its input, output and error passed straight through, and ends with it.
// node node_standin_adapter.cts <the scripted agent's file>; STANDIN_PYTHON names the
// Python that runs it. It never forwards a signal, so ending it takes its group and its
// children, as ending the real adapter does.
const { spawn }: typeof import("node:child_process") = require("node:child_process");

const child = spawn(process.env.STANDIN_PYTHON || "python3", [process.argv[2]], { stdio: "inherit", env: process.env });
child.on("exit", code => process.exit(code === null ? 1 : code));
