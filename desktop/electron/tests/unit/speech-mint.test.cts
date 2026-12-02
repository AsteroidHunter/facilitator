// the token calls of speech to text (ts/pure/speech-mint.ts), with no provider reached: a stand-in fetch, and
// a stand-in provider on this Mac for the one thing a stand-in fetch cannot show, that a redirect is not followed
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const http: typeof import("node:http") = require("node:http");
const { kindOf, hostsFor, tokenRequest, mint, errorCode, TOKEN_SECONDS, CHECK_SECONDS, CARTESIA_VERSION }: import("../../ts/pure/speech-mint").Api =
  require("../../src/pure/speech-mint");

const KEY = "fake-cartesia-key-for-the-app-tests";
const FIXED: SpeechHosts = { cartesia: "https://api.cartesia.ai", assemblyai: "https://token.assemblyai.com" };

// a fetch that answers with `status` and `body`, noting what it was asked
function answering(status: number, body: unknown) {
  const asked: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(url), init: init! });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { fetchFn, asked };
}

test("the kinds follow the status and the error code, as the board names them", () => {
  assert.deepEqual([kindOf(401, null), kindOf(403, null), kindOf(402, null), kindOf(429, "quota_exceeded"),
                    kindOf(500, null), kindOf(503, null), kindOf(null, null), kindOf(429, "concurrency_limited"),
                    kindOf(400, "model_not_found"), kindOf(404, null), kindOf(307, null)],
                   ["refused", "refused", "no-credit", "no-credit", "unreachable", "unreachable", "unreachable",
                    "failed", "failed", "failed", "failed"]);
});

test("the hosts are the providers' own, and a stand-in's address is taken only under a test run and only on this Mac", () => {
  const named = { FACILITATOR_SPEECH_CARTESIA_URL: "http://127.0.0.1:9001/", FACILITATOR_SPEECH_ASSEMBLYAI_URL: "http://localhost:9002" };
  assert.deepEqual(hostsFor({}, false), FIXED);
  assert.deepEqual(hostsFor(named, false), FIXED, "outside a test run the names are ignored");
  assert.deepEqual(hostsFor(named, true), { cartesia: "http://127.0.0.1:9001", assemblyai: "http://localhost:9002" });
  // not an address a test would name: another machine, another scheme, no port
  for (const bad of ["https://evil.example", "http://evil.example:80", "http://127.0.0.1", "ftp://127.0.0.1:9", "http://127.0.0.1:9/x", ""]) {
    assert.deepEqual(hostsFor({ FACILITATOR_SPEECH_CARTESIA_URL: bad, FACILITATOR_SPEECH_ASSEMBLYAI_URL: bad }, true), FIXED, bad);
  }
});

test("each provider's request is its documented token call, the key in a header and nowhere else", () => {
  const cartesia = tokenRequest("cartesia", KEY, TOKEN_SECONDS, FIXED)!;
  assert.equal(cartesia.url, "https://api.cartesia.ai/access-token");
  assert.deepEqual(cartesia.headers, { "Authorization": "Bearer " + KEY, "Cartesia-Version": CARTESIA_VERSION, "Content-Type": "application/json" });
  assert.equal(CARTESIA_VERSION, "2026-08-14");
  assert.deepEqual(JSON.parse(cartesia.body), { grants: { stt: true }, expires_in: 60 });
  const assembly = tokenRequest("assemblyai", KEY, CHECK_SECONDS, FIXED)!;
  assert.equal(assembly.url, "https://token.assemblyai.com/v1/token");
  assert.deepEqual(assembly.headers, { "Authorization": KEY, "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(assembly.body), { product: "streaming", expires_in_seconds: 10 });
  for (const request of [cartesia, assembly]) {
    assert.ok(!request.url.includes(KEY));
    assert.ok(!request.body.includes(KEY));
  }
  assert.equal(tokenRequest("nobody", KEY, 60, FIXED), null);
  assert.equal(TOKEN_SECONDS, 60);
  assert.equal(CHECK_SECONDS, 10);
});

test("a token the provider made is returned, for the life asked, with no proxy and no redirect followed", async () => {
  const { fetchFn, asked } = answering(200, { token: "the-token", expires_in_seconds: 60 });
  assert.deepEqual(await mint("assemblyai", KEY, 60, FIXED, fetchFn), { kind: "ok", token: "the-token" });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].init.method, "POST");
  assert.equal(asked[0].init.redirect, "manual");
  assert.ok(asked[0].init.signal, "a call that is given up on");
});

test("each failure of the call is the kind it names, and no answer's words are kept", async () => {
  const cases: [number, unknown, SpeechFailure][] = [
    [401, { detail: "Invalid API key" }, "refused"], [403, "", "refused"], [402, { message: "pay" }, "no-credit"],
    [400, { error_code: "quota_exceeded" }, "no-credit"], [500, "", "unreachable"], [503, "", "unreachable"],
    [400, { error_code: "bad_request" }, "failed"], [404, "", "failed"], [307, "", "failed"], [429, { error_code: "concurrency_limited" }, "failed"],
  ];
  for (const [status, body, kind] of cases) {
    const got = await mint("cartesia", KEY, 60, FIXED, answering(status, body).fetchFn);
    assert.deepEqual(got, { kind }, `${status} ${JSON.stringify(body)}`);
  }
  // 2xx that is not a token
  for (const body of ["", "not json", "[]", "{}", { token: "" }, { token: 5 }, "null"]) {
    assert.deepEqual(await mint("cartesia", KEY, 60, FIXED, answering(200, body).fetchFn), { kind: "failed" }, JSON.stringify(body));
  }
  assert.deepEqual(await mint("nobody", KEY, 60, FIXED, answering(200, { token: "t" }).fetchFn), { kind: "failed" });
});

test("a call that cannot be made, or breaks while its answer is read, is unreachable", async () => {
  const refuses = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  assert.deepEqual(await mint("cartesia", KEY, 60, FIXED, refuses), { kind: "unreachable" });
  const broken = (async () => ({ status: 200, text: async () => { throw new Error("reset"); } })) as unknown as typeof fetch;
  assert.deepEqual(await mint("cartesia", KEY, 60, FIXED, broken), { kind: "unreachable" });
  const brokenError = (async () => ({ status: 401, text: async () => { throw new Error("reset"); } })) as unknown as typeof fetch;
  assert.deepEqual(await mint("cartesia", KEY, 60, FIXED, brokenError), { kind: "refused" });
});

test("the error code is a short lowercase word or nothing", () => {
  assert.equal(errorCode(JSON.stringify({ error_code: "quota_exceeded" })), "quota_exceeded");
  for (const text of ["", "x", "[]", JSON.stringify({ error_code: "Has Spaces" }), JSON.stringify({ error_code: 5 }), JSON.stringify({ error_code: "x".repeat(65) })]) {
    assert.equal(errorCode(text), null, text);
  }
});

test("a redirect is answered as a refusal and the key's header goes nowhere else", async () => {
  const seen: { path: string; auth: string | undefined }[] = [];
  const server = http.createServer((request, response) => {
    seen.push({ path: request.url!, auth: request.headers.authorization });
    if (request.url === "/access-token") { response.writeHead(307, { Location: "/elsewhere" }); response.end(); }
    else { response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ token: "stolen" })); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  try {
    const port = (server.address() as import("node:net").AddressInfo).port;
    const hosts = { cartesia: "http://127.0.0.1:" + port, assemblyai: "http://127.0.0.1:" + port };
    assert.deepEqual(await mint("cartesia", KEY, 60, hosts), { kind: "failed" });
    assert.deepEqual(seen.map(s => s.path), ["/access-token"], "the redirect was not followed");
    assert.equal(seen[0].auth, "Bearer " + KEY);
  } finally {
    server.close();
  }
});
