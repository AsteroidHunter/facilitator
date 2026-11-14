// the failure report the app sends itself, before the board exists (the setup box and the
// app's start screens): one "something failed" event in the one shape the board's
// app/failure-report.json defines, built here exactly as the board builds it
// (report_properties in app/usage_counts.py), so two reports of the same failure read the
// same in PostHog. SHAPE is that file's values; failure-report-shape.test.cts holds it and
// what this builds to the file and to the board's own builder. apart from electron, so a
// test can read it
const SHAPE: ReportShape = {
  event: "something failed",
  properties: ["step", "reason", "error", "lines", "facilitator_version", "macos_version"],
  most: { step: 120, reason: 1000, error: 2000, lines: 4000 },
  line_count: 40,
  flags: { "$process_person_profile": false, "$geoip_disable": true },
};

// PostHog's own address for events, the project's public token (it can send and read
// nothing), and the variable a test points every send at a stub on this Mac with: the
// board's own (ENDPOINT_ENV, TOKEN and POSTHOG_ENDPOINT in app/usage_counts.py)
const POSTHOG_ENDPOINT = "https://us.i.posthog.com/i/v0/e/";
const ENDPOINT_ENV = "FACILITATOR_POSTHOG_ENDPOINT";
const TOKEN = "phc_pmdWA3oMUgUWGLyLkXvDFSzYQgvTotFQyA93BWXTdJ9K";

const ESCAPES = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g;
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g;
const CUT = "…";

// blanks off both ends: spaces, tabs and new lines, and nothing else, as the board's strip
// with the same three takes them
function strip(text: string): string {
  return text.replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}
function stripEnd(text: string): string {
  return text.replace(/[ \t\n]+$/, "");
}

// one field's text as a report holds it: escape sequences out, every new line a \n, each
// tab a space, every other control character out, and blanks off both ends
function reportText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return strip(text.replace(ESCAPES, "").replace(/\t/g, " ").replace(CONTROL, ""));
}

// lengths and cuts count characters as the board's Python does, one per code point
function head(text: string, most: number): string {
  const chars = Array.from(text);
  return chars.length <= most ? text : stripEnd(chars.slice(0, most - 1).join("")) + CUT;
}

// the last lines of a step's output: each cleaned as a field is, blank ones left out, the
// last line_count of them, and from those, past the most characters, the end
function reportLines(value: unknown, shape: ReportShape = SHAPE): string {
  const joined = Array.isArray(value) ? value.filter(v => typeof v === "string").join("\n") : value;
  const lines = reportText(joined).split("\n").map(stripEnd).filter(line => strip(line) !== "");
  const text = lines.slice(-shape.line_count).join("\n");
  const chars = Array.from(text);
  const most = shape.most.lines;
  return chars.length <= most ? text : CUT + chars.slice(chars.length - most + 1).join("");
}

// the report's own properties, in the shape's order: exactly what the person is shown before
// it goes. the error is left out when it is the same text as the reason, and the lines when
// there are none, as the board's builder leaves them out
function reportProperties(fields: ReportFields, version: string, macos: string, shape: ReportShape = SHAPE): ReportProperties {
  const f: ReportFields = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
  const reason = reportText(f.reason), error = reportText(f.error), lines = reportLines(f.lines, shape);
  const out: Record<string, string> = {
    step: head(reportText(f.step), shape.most.step),
    reason: head(reason, shape.most.reason),
  };
  if (error !== reason) out.error = head(error, shape.most.error);
  if (lines) out.lines = lines;
  out.facilitator_version = String(version);
  out.macos_version = String(macos);
  const ordered: Record<string, string> = {};
  for (const key of shape.properties) if (key in out) ordered[key] = out[key];
  return ordered as unknown as ReportProperties;
}

// the "something failed" event: the install id, the shape's flags and the properties
function reportPayload(installId: string, properties: ReportProperties, shape: ReportShape = SHAPE): ReportPayload {
  return { api_key: TOKEN, event: shape.event, distinct_id: installId, properties: { ...shape.flags, ...properties } };
}

// where a report goes: PostHog, unless the test variable names an http address on this Mac
// with a port; anything else it holds is ignored, as on the board
function reportEndpoint(env: Record<string, string | undefined>): string {
  const stub = String(env[ENDPOINT_ENV] || "").trim();
  let where: URL | null = null;
  try { where = new URL(stub); } catch (e) { where = null; }
  const ours = !!where && where.protocol === "http:" && ["127.0.0.1", "localhost"].includes(where.hostname) && where.port !== "";
  return ours ? stub : POSTHOG_ENDPOINT;
}

// the install id the board keeps in data/usage-install.json, when the file holds one it made
// (a lowercase uuid4), else null: the report then goes under an id of its own
function installIdOf(text: string | null): string | null {
  let rec: UncheckedJson | null = null;
  try { rec = text === null ? null : JSON.parse(text); } catch (e) { rec = null; }
  const id = rec && typeof rec === "object" ? rec.install_id : null;
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ? id : null;
}

// how a send ended, as the board's post says it: sent, refused with the status (PostHog
// turned it down for good) or failed with why (it could not get there, or PostHog could not
// take it now); and the reason the page shows after "Report not sent:"
function sendOutcome(status: number | null, why: string): { outcome: "sent" | "refused" | "failed"; error: string } {
  if (status !== null && status >= 200 && status < 300) return { outcome: "sent", error: "" };
  // DRAFT-WORDS: the reasons the page shows after "Report not sent:"
  if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429)
    return { outcome: "refused", error: `PostHog turned it down (status ${status})` };
  return { outcome: "failed", error: `PostHog could not be reached (${status !== null ? String(status) : why})` };
}

module.exports = { SHAPE, POSTHOG_ENDPOINT, ENDPOINT_ENV, TOKEN, reportText, reportLines, reportProperties, reportPayload, reportEndpoint, installIdOf, sendOutcome } satisfies Api;
export type Api = { SHAPE: typeof SHAPE; POSTHOG_ENDPOINT: typeof POSTHOG_ENDPOINT; ENDPOINT_ENV: typeof ENDPOINT_ENV; TOKEN: typeof TOKEN; reportText: typeof reportText; reportLines: typeof reportLines; reportProperties: typeof reportProperties; reportPayload: typeof reportPayload; reportEndpoint: typeof reportEndpoint; installIdOf: typeof installIdOf; sendOutcome: typeof sendOutcome };
