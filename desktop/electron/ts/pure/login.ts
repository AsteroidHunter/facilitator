// Open at Login (C1), as rules: only the person's own copy (the personal profile)
// ever registers with macOS's Login Items, and it turns the item on once, at its
// first launch, then leaves it to the person; a launch macOS made at login starts
// with no window. test and scratch runs register nothing, and stand in for a login
// launch with FACILITATOR_APP_AS_LOGIN=1, read only while FACILITATOR_APP_PROFILE is
// set. loginSettings is what app.getLoginItemSettings() answers
const SETTINGS_PANE = "x-apple.systempreferences:com.apple.LoginItems-Settings.extension";

function mayRegister(profileKind: ProfileKind): boolean {
  return profileKind === "default";
}

function turnOnAtFirstLaunch(profileKind: ProfileKind, settings: { loginTurnedOn?: boolean } | null): boolean {
  return mayRegister(profileKind) && !(settings && settings.loginTurnedOn);
}

function openedAtLogin(loginSettings: LoginSettings | null, env: EnvVars, testRun: boolean): boolean {
  if (testRun) return env.FACILITATOR_APP_AS_LOGIN === "1";
  return !!(loginSettings && loginSettings.wasOpenedAtLogin);
}

// the item in the app menu and the menu bar item's menu: a checkbox, or, while
// macOS waits for the person's approval, a way to the Login Items pane
function loginItem(loginSettings: LoginSettings | null, profileKind: ProfileKind): LoginItem {
  const s = loginSettings || {};
  if (s.status === "requires-approval")
    return { label: "Allow Facilitator in System Settings", checked: false, action: "settings" };
  return { label: "Open at Login", checked: s.status === "enabled" || !!s.openAtLogin,
           action: mayRegister(profileKind) ? "toggle" : "skip" };
}

module.exports = { mayRegister, turnOnAtFirstLaunch, openedAtLogin, loginItem, SETTINGS_PANE } satisfies Api;
export type Api = { mayRegister: typeof mayRegister; turnOnAtFirstLaunch: typeof turnOnAtFirstLaunch; openedAtLogin: typeof openedAtLogin; loginItem: typeof loginItem; SETTINGS_PANE: typeof SETTINGS_PANE };
