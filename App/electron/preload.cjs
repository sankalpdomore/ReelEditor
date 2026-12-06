// The bridge the page sees as window.native in the Electron app (src/native.ts), as in Canvas Studio. In a browser
// tab there is none.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('native', {
  platform: process.platform,
  // a menu item was picked: its action, such as edit.undo or set.ui.framer
  onMenu: (cb) => {
    const h = (_e, action) => cb(action);
    ipcRenderer.on('menu', h);
    return () => ipcRenderer.removeListener('menu', h);
  },
  // what the page shows, for the menu's checkmarks
  setState: (state) => ipcRenderer.send('app:state', state),
  // where a file dropped on the page is on this Mac, for a video or project file dropped on Open a reel
  pathForFile: (file) => webUtils.getPathForFile(file),
  // the window buttons the app draws itself (src/ui/WindowLights.tsx): what they do, and the window's focus and full screen
  windowControl: (action, alt) => ipcRenderer.send('win:control', action, !!alt),
  windowState: () => ipcRenderer.invoke('win:state'),
  onWindowState: (cb) => {
    const h = (_e, st) => cb(st);
    ipcRenderer.on('win:state', h);
    return () => ipcRenderer.removeListener('win:state', h);
  },
});
