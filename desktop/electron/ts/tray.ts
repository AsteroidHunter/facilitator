// the menu bar item (C2): the board's mark as a template image, which macOS draws
// from its alpha in the menu bar's own colour, and a menu (pure/tray-menu.js) built
// again whenever the board's state or the login setting changes. its menu is only
// ever popped up by a click on the item; a test reads it and clicks its items
// through the menu object. trayTemplate.png and its @2x sit side by side, which
// electron picks between by itself. with no image there is no item at all, only the
// menu, for a test run that must leave the Mac's menu bar alone
const { Menu, Tray, nativeImage }: typeof import("electron") = require("electron");

class BoardTray {
  declare tray: Electron.Tray | null;
  declare menu: Electron.Menu | null;
  constructor(image: string | null) {
    this.tray = image ? new Tray(nativeImage.createFromPath(image)) : null;
    if (this.tray) this.tray.setToolTip("Facilitator");
    this.menu = null;
  }

  update(template: MenuItem[]) {
    this.menu = Menu.buildFromTemplate(template);
    if (this.tray) this.tray.setContextMenu(this.menu);
  }

  // the items as a test reads them back
  items() {
    return this.menu ? this.menu.items.filter(i => i.type !== "separator")
      .map(i => ({ id: i.id, label: i.label, enabled: i.enabled, type: i.type, checked: i.checked })) : [];
  }

  click(id: string) {
    const item = this.menu && this.menu.getMenuItemById(id);
    if (!item) throw new Error("no such item in the menu bar item's menu");
    item.click();
  }

  destroy() {
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
  }
}

module.exports = { BoardTray } satisfies Api;
export type Api = { BoardTray: typeof BoardTray };
