// the board window's one preload, for its own page only (not the frames in it): Chrome
// on the Mac gives a page navigator.share and navigator.canShare, and the token
// chart's pop-up hands its picture to them, which opens the Mac's share menu
// (app/home-widgets.js, sharePicture). electron leaves both out, so the page would
// copy the picture instead. this puts the two in the page's own world before its
// scripts run, for pictures alone (pure/share.js says which): share sends the files
// to the app, which opens the share menu with them (share.js). as in Chrome, share
// needs a press it is answering, takes one share at a time, and gives no answer
// until the menu is put away
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.executeInMainWorld({
  args: [request => ipcRenderer.invoke("facilitator-share", request)],
  func: send => {
    const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
    const MOST_FILES = 10;
    const MOST_BYTES = 50 * 1024 * 1024;
    // the pictures of a share's data, or null when it holds anything else
    const pictures = data => {
      if (!data || typeof data !== "object" || data.text !== undefined || data.url !== undefined) return null;
      const files = Array.isArray(data.files) ? data.files : null;
      if (!files || !files.length || files.length > MOST_FILES) return null;
      let total = 0;
      for (const file of files) {
        if (!(file instanceof File) || !TYPES.includes(file.type)) return null;
        total += file.size;
      }
      return total <= MOST_BYTES ? files : null;
    };
    let sharing = false;
    function canShare(data) {
      return !!pictures(data);
    }
    async function share(data) {
      const files = pictures(data);
      if (!files) throw new TypeError("Failed to execute 'share' on 'Navigator': only pictures can be shared.");
      if (!navigator.userActivation || !navigator.userActivation.isActive)
        throw new DOMException("Must be handling a user gesture to perform a share request.", "NotAllowedError");
      if (sharing) throw new DOMException("An earlier share has not yet completed.", "InvalidStateError");
      sharing = true;
      try {
        const sent = await Promise.all(files.map(async file =>
          ({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })));
        const answer = await send({ files: sent });
        if (answer !== "done") throw new DOMException("The pictures could not be shared.", "DataError");
      } finally {
        sharing = false;
      }
    }
    for (const [name, value] of [["canShare", canShare], ["share", share]])
      Object.defineProperty(Navigator.prototype, name, { value, writable: true, configurable: true, enumerable: true });
  },
});
