/**
 * Close codes of a live view's websocket that say why the server ended it, for
 * the page to tell the user. The tunnel server sends them, `VncView` reads them.
 */

/** The owner of the device took the browser back. */
export const VIEW_TAKEN_BACK = 4409;

/**
 * The view was open as long as one may be. The page asks for a new one at once,
 * so nobody notices who may still have it (SEC-072).
 */
export const VIEW_EXPIRED = 4410;

/** The same person opened it somewhere else, and a device has one live view. */
export const VIEW_ELSEWHERE = 4411;
