// Works out a company page off the main thread (compute.js), so the page stays responsive while it runs.
// Parts that are the saved company's own objects aren't sent back; the page puts them back from its copy.
import {computeCtx} from './compute.js';
onmessage = ({data: {id, sym, co, o}}) => {
  try {
    const {co: _, ...ctx} = computeCtx(co, o), same = [];
    if (ctx.deep === co.deep) { delete ctx.deep; same.push('deep'); }
    if (ctx.p === co.stm) { delete ctx.p; same.push('p'); }
    postMessage({id, sym, ctx, same});
  } catch (e) { postMessage({id, sym, error: String(e?.message || e)}); }
};
