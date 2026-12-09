// Moving between screens: the address after # names the screen, so the phone's back gesture works.
export const go = path => { location.hash = "#/" + path; };
// back to where you came from in Card Vault, or to a screen if you arrived here directly
export const back = fallback => {
  let came = false;
  try { came = !!sessionStorage.getItem("mtgv.nav"); } catch (e) { /* (off) */ }
  if (came && history.length > 1) history.back(); else go(fallback || "cards");
};
