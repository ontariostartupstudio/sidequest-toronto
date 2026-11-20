// Screen-layout constants shared by the HUD and its tests (no imports, so Playwright can load it).

/** Lower share of the screen kept free for thumbs (joystick, look-drag): no edge pill may enter it. */
export const THUMB_ZONE = 0.42

/** Where the character is drawn: centred, between these shares of the screen height. No pill covers it. */
export const CHARACTER_ZONE = { halfWidth: 45, top: 0.42, bottom: 0.64 }
