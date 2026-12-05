// the error page's words for a refusal: the guard's text once, a line when the same
// refusal comes back, and a line for the guard's own calm try
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { refusalWords }: import("../../ts/pure/refusal").Api = require("../../src/pure/refusal");

const clock: (d: Date) => string = d => d.toISOString().slice(11, 19);
const NOW = new Date("2026-10-19T22:21:45Z");
const TEXT = "The board server stopped while starting (exit status 1).";

test("a first refusal is its text alone, and says when the guard tries again", () => {
  assert.equal(refusalWords({ reason: "port-foreign", text: "Another program is using port 18850." } as GuardEvent, null, NOW, clock),
               "Another program is using port 18850.");
  assert.equal(refusalWords({ reason: "server-exited", text: TEXT, again_in: 30 } as GuardEvent, null, NOW, clock),
               `${TEXT}\n\nThe app tries again by itself at 22:22:15.`);
});

test("the same refusal again says when it was tried, once, beside the text", () => {
  assert.equal(refusalWords({ reason: "server-exited", text: TEXT, again_in: 60 } as GuardEvent, TEXT, NOW, clock),
               `${TEXT}\n\nTried again at 22:21:45, with the same result.\n\nThe app tries again by itself at 22:22:45.`);
  assert.equal(refusalWords({ reason: "port-foreign", text: "Another program is using port 18850." } as GuardEvent, TEXT, NOW, clock),
               "Another program is using port 18850.");
});

test("a refusal without text has the plain words", () => {
  assert.equal(refusalWords({ reason: "server-exited" } as GuardEvent, null, NOW, clock), "The board could not start.");
  assert.equal(refusalWords({ reason: "server-exited" } as GuardEvent, "The board could not start.", NOW, clock),
               "The board could not start.\n\nTried again at 22:21:45, with the same result.");
});
