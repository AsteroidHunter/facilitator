// types for the app's unit tests (tests/unit), global, types only

// a menu item as the tests drive it: its click is called with no arguments, since the
// app's own handlers ignore the ones electron passes (pure/menu-template.js,
// pure/tray-menu.js, pure/context-menu.js)
type ClickedItem = Omit<MenuItem, "click"> & { click?: (...args: any[]) => void; menu?: string };

// a stand-in for electron's session that keeps the two handlers installPermissions
// gives it, so a test can ask them (permissions.js)
interface FakeSession {
  setPermissionRequestHandler(fn: FakeSession["request"]): void;
  setPermissionCheckHandler(fn: FakeSession["check"]): void;
  request?: (contents: null, permission: string, callback: (granted: boolean) => void, details: { requestingUrl: string; mediaTypes?: string[] }) => void;
  check?: (contents: null, permission: string, origin: string, details?: { mediaType?: string }) => boolean;
}

// the modifier keys a terminal key test holds (terminal.test.cts)
interface KeyMods {
  meta?: boolean;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
}
