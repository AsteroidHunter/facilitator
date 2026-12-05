// the token calls of speech to text, the parts with no electron in them. the keys are kept in the app
// (speech-keys.js) and never go to the board: for each dictation the app makes the board a token that
// lives 60 seconds, with a call to the provider that carries the key, and the board opens the provider's
// socket with the token (app/speech_to_text.py). the calls are exactly the board's key check of before:
//   Cartesia      POST <host>/access-token, Authorization: Bearer <key>, Cartesia-Version 2026-08-14,
//                 body {"grants": {"stt": true}, "expires_in": N}, answered {"token"}
//   AssemblyAI    POST <token host>/v1/token, Authorization: <key>, body {"product": "streaming",
//                 "expires_in_seconds": N}, answered {"token"}
// there is no proxy and no redirect is followed (a redirect is answered as the refusal it came as, since the
// key's header would otherwise go on to wherever it pointed), and the hosts are fixed: the stand-in addresses
// the tests use are taken only under a test profile, since an agent that could relaunch the app pointed at its
// own server would catch the key in the header. nothing here logs or returns a key, and a token is returned
// only to the caller that asked for it
const CARTESIA_HOST = "https://api.cartesia.ai";
const CARTESIA_VERSION = "2026-08-14";
const ASSEMBLYAI_TOKEN_HOST = "https://token.assemblyai.com";
const TOKEN_SECONDS = 60;   // the life of a dictation's token
const CHECK_SECONDS = 10;   // the life of the token a key's check makes, and a moved key's proof
const CALL_MS = 10000;      // how long a call to the provider is waited for
const BODY_MAX = 8192;      // bytes of the provider's answer that are read
const ERROR_CODE = /^[a-z0-9_]{1,64}$/;
const PROVIDER_NAMES = ["cartesia", "assemblyai"];

// the kind a provider's answer is, as app/speech_to_text.py names them: 402 or a quota_exceeded code is no
// credit, 401 and 403 a key the provider does not take, a 5xx or no answer at all unreachable, and anything
// else failed
function kindOf(status: number | null, code: string | null): SpeechFailure {
  if (code === "quota_exceeded" || status === 402) return "no-credit";
  if (status === 401 || status === 403) return "refused";
  if (status === null || status >= 500) return "unreachable";
  return "failed";
}

// the provider's hosts: its own, and the stand-ins' (FACILITATOR_SPEECH_CARTESIA_URL and
// FACILITATOR_SPEECH_ASSEMBLYAI_URL, the names the board reads) only when this is a test run
function hostsFor(env: Record<string, string | undefined>, testRun: boolean): SpeechHosts {
  const own = (name: string, fixed: string): string => {
    const named = testRun ? (env[name] || "").replace(/\/+$/, "") : "";
    return named && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(named) ? named : fixed;
  };
  const assemblyai = own("FACILITATOR_SPEECH_ASSEMBLYAI_URL", ASSEMBLYAI_TOKEN_HOST);
  return { cartesia: own("FACILITATOR_SPEECH_CARTESIA_URL", CARTESIA_HOST), assemblyai };
}

// the request for a token of the provider's, or null for a provider it does not have
function tokenRequest(provider: string, key: string, seconds: number, hosts: SpeechHosts): { url: string; headers: Record<string, string>; body: string } | null {
  if (provider === "cartesia") {
    return {
      url: hosts.cartesia + "/access-token",
      headers: { "Authorization": "Bearer " + key, "Cartesia-Version": CARTESIA_VERSION, "Content-Type": "application/json" },
      body: JSON.stringify({ grants: { stt: true }, expires_in: seconds }),
    };
  }
  if (provider === "assemblyai") {
    return {
      url: hosts.assemblyai + "/v1/token",
      headers: { "Authorization": key, "Content-Type": "application/json" },
      body: JSON.stringify({ product: "streaming", expires_in_seconds: seconds }),
    };
  }
  return null;
}

// the machine-readable code in an error body the provider sent, when it is one: a short lowercase word,
// never any of its other words
function errorCode(text: string): string | null {
  try {
    const said = JSON.parse(text);
    const code = said && typeof said === "object" ? (said as Record<string, unknown>).error_code : null;
    return typeof code === "string" && ERROR_CODE.test(code) ? code : null;
  } catch (e) {
    return null;
  }
}

// a token of `seconds` life for the provider, made with the key: {kind: "ok", token}, or the kind the call failed
// as, with no token. the answer's body is read up to BODY_MAX bytes and only a string `token` of it is kept
async function mint(provider: string, key: string, seconds: number, hosts: SpeechHosts, fetchFn: typeof fetch = fetch): Promise<SpeechMinted> {
  const request = tokenRequest(provider, key, seconds, hosts);
  if (!request) return { kind: "failed" };
  let answer: Response;
  try {
    answer = await fetchFn(request.url, {
      method: "POST", headers: request.headers, body: request.body, redirect: "manual",
      signal: AbortSignal.timeout(CALL_MS),
    });
  } catch (e) {
    return { kind: "unreachable" };
  }
  let text = "";
  try {
    text = (await answer.text()).slice(0, BODY_MAX);
  } catch (e) {
    return { kind: answer.status >= 200 && answer.status < 300 ? "unreachable" : kindOf(answer.status, null) };
  }
  if (answer.status >= 200 && answer.status < 300) {
    try {
      const said = JSON.parse(text);
      const token = said && typeof said === "object" ? (said as Record<string, unknown>).token : null;
      return typeof token === "string" && token ? { kind: "ok", token } : { kind: "failed" };
    } catch (e) {
      return { kind: "failed" };
    }
  }
  return { kind: kindOf(answer.status, errorCode(text)) };
}

module.exports = { kindOf, hostsFor, tokenRequest, mint, errorCode, TOKEN_SECONDS, CHECK_SECONDS, CALL_MS, PROVIDER_NAMES, CARTESIA_VERSION } satisfies Api;
export type Api = { kindOf: typeof kindOf; hostsFor: typeof hostsFor; tokenRequest: typeof tokenRequest; mint: typeof mint; errorCode: typeof errorCode; TOKEN_SECONDS: typeof TOKEN_SECONDS; CHECK_SECONDS: typeof CHECK_SECONDS; CALL_MS: typeof CALL_MS; PROVIDER_NAMES: typeof PROVIDER_NAMES; CARTESIA_VERSION: typeof CARTESIA_VERSION };
