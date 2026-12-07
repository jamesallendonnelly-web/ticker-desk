// What the company page's modules share: values that change while the page runs, and the page's own machinery
// (redraw, refresh, the open company), which app.js puts here so a tab can reach it without importing app.js.
export const st = {MARKET: {}, lastCtx: null, commod: null, commodP: null, idx: null};
