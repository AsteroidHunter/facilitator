// "Report to developer" before the board exists (the setup box and the app's start screens):
// the app sends the report to PostHog itself, the one way a report goes from these places.
// The board never sends one of these, and the app never sends one of the board's: a send
// that does not get through is said on the page with its reason, and nothing is kept or
// tried another way. The report is built in the board's one shape (pure/failure-report.js),
// under the install id the board keeps in data/usage-install.json when there is one, else
// under an id made for that report alone, which is not kept. Only the main process sends,
// and only fields it holds itself: the page asks to see the report (preview) and to send
// it, and hands in nothing of it. The log line says the place's step kind and the outcome,
// never a word of the report
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { reportProperties, reportPayload, reportEndpoint, installIdOf, sendOutcome } =
  require("./pure/failure-report");

const SEND_MS = 10000;   // the most one send may take, as the board's (TIMEOUT in app/usage_counts.py)

class AppReports {
  // folder is the board folder, whose data/usage-install.json may hold the install id;
  // version is the app's own (the board's label it was built with), macos the Mac's
  constructor({ folder, version, macos, log, env = process.env, fetcher = fetch, newId = () => crypto.randomUUID() }) {
    Object.assign(this, { folder, version, macos, log, env, fetcher, newId });
  }

  // the properties exactly as send would send them
  preview(fields) {
    return reportProperties(fields, this.version ? "v" + this.version : "unknown", this.macos);
  }

  installId() {
    if (!this.folder) return this.newId();
    let text = null;
    try { text = fs.readFileSync(path.join(this.folder, "data", "usage-install.json"), "utf8"); } catch (e) { text = null; }
    return installIdOf(text) || this.newId();
  }

  // one "something failed" event, now: {ok, report}, or {ok: false, error, report} with the
  // reason it did not get through
  async send(fields, kind) {
    const report = this.preview(fields);
    const body = JSON.stringify(reportPayload(this.installId(), report));
    let status = null, why = "";
    try {
      const answer = await this.fetcher(reportEndpoint(this.env), {
        method: "POST", body, headers: { "Content-Type": "application/json", "User-Agent": "Facilitator" },
        signal: AbortSignal.timeout(SEND_MS),
      });
      status = answer.status;
    } catch (error) {
      why = error && (error).name ? (error).name : "Error";
    }
    const { outcome, error } = sendOutcome(status, why);
    this.log({ kind: "report", place: kind, outcome,
               ...(outcome === "sent" ? {} : { reason: status !== null ? String(status) : why, level: "error" }) });
    return outcome === "sent" ? { ok: true, report } : { ok: false, error, report };
  }
}

// the Mac's version as it reports it, 26.5 for 26.5.0, as the board's Python reads it
function macosVersion(raw) {
  return String(raw || "").replace(/^(\d+\.\d+)\.0$/, "$1");
}

module.exports = { AppReports, macosVersion };
