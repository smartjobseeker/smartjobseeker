/**
 * Close codes of a live view's websocket that say why the server ended it, for
 * the page to tell the user. The tunnel server sends them, `VncView` reads them.
 */

/** The owner of the device took the browser back. */
export const VIEW_TAKEN_BACK = 4409;
