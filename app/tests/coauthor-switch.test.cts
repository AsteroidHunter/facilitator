// The co-author switch: Settings, General, "Credit Facilitator on commits", on by default, on the Mac's page and in
// the phone's drawer. It is the board's coauthor setting ("0" when off), kept like the usage counts switch, refused to
// an agent, and sent to the operators in each poll (coauthor.py in agent_operator keeps the line off the commits of
// the agents it starts when it says 0). Static: the pages, the server and the operator are read as text.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { isSetting }: BoardSettingsModule = require("../board-settings.js");

const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html");
const PHONE = read("m.html");
const SERVER = read("server.py");
const LINK = read("operator_link.py");
const OPERATOR = read("agent_operator/agent_operator.py");
const SETTINGS_DOC = readFileSync(path.join(ROOT, "..", "docs", "settings.md"), "utf8");

const ROW = /<div class="setrow">\s*<label class="setlabel" for="setcoauthor"><span>Credit Facilitator on commits<\/span>\s*<small class="sethelp">New commits your agents make name facilitator\.build as co-author\. Nothing is added to your project files\.<\/small><\/label>\s*<input type="checkbox" role="switch" id="setcoauthor" checked>\s*<\/div>/;

function general(page: string) {
  const at = page.indexOf('data-section="general"');
  return page.slice(at, page.indexOf('data-section="profile"', at));
}

for (const [name, page] of [["Mac", MAC], ["phone", PHONE]] as const) {
  test(`the ${name} settings hold the switch in General, on, between the updates row and Version`, () => {
    const section = general(page);
    assert.match(section, ROW);
    assert.ok(section.indexOf('id="setupdates"') < section.indexOf('id="setcoauthor"'));
    assert.ok(section.indexOf('id="setcoauthor"') < section.indexOf('id="setcheckrow"'));
    assert.equal(page.split('id="setcoauthor"').length, 2, "the switch stands more than once");
    assert.doesNotMatch(section, /#432BFF|—/);
  });
}

test("the setting is one of the board's, on the Mac page and the phone's drawer follow it, off is 0", () => {
  assert.equal(isSetting("coauthor"), true);
  assert.match(MAC, /settingsStore\.getItem\("coauthor"\) !== "0"/);
  assert.match(MAC, /settingsStore\.removeItem\("coauthor"\)/);
  assert.match(MAC, /settingsStore\.setItem\("coauthor", "0"\)/);
  assert.match(PHONE, /answer\.values\.coauthor !== "0"/);
  assert.match(PHONE, /JSON\.stringify\(\{ coauthor: on \? null : "0" \}\)/);
});

test("the server keeps it, refuses an agent's change and sends it in every poll, to this Mac's operator and each server's", () => {
  assert.match(SERVER, /COAUTHOR_SETTING = "coauthor"/);
  assert.match(SERVER, /\|autohandoff\|coauthor\|approvedaddresses\|/);
  assert.match(SERVER, /if q\.agent and COAUTHOR_SETTING in changes:\s*return 403/);
  assert.match(SERVER, /answer\["coauthor"\] = _coauthor_now\(\)/);
  assert.match(SERVER, /HANDOFF_SETTING, COAUTHOR_SETTING\)\)/);
  assert.match(LINK, /found\["coauthor"\] = coauthor\(\)/);
  assert.match(OPERATOR, /lanes\.follow_coauthor\(said\.get\("coauthor"\)\)/);
});

test("the settings help page names the switch", () => {
  assert.match(SETTINGS_DOC, /Credit Facilitator on commits/);
});
