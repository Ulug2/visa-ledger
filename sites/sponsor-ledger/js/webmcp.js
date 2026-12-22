// Offers this page's actions to the visitor's own browser agent through WebMCP, and says so
// on the page. ../webmcp.js is the agentify-website skill's template, unchanged (challenge
// repository, pull request #107): it registers the same actions site-actions.js gives the
// site's own assistant, with window.toolManager where the browser has it, or the
// modelContext of earlier Chromium builds.
//
// It is optional: in browsers without WebMCP nothing happens, and the page and its own
// assistant work as before. No action here is irreversible, so no confirm function is given,
// and the template would not offer one that was.
import { SiteWebMCP } from "../webmcp.js";

/** Register the actions, then name them in the page's WebMCP line. */
async function start() {
  const names = await SiteWebMCP.register();
  const note = document.querySelector("#webmcp-status");
  if (note && names.length) {
    note.textContent = `This browser has WebMCP: ${names.length} tools are offered to your browser agent now (${names.join(", ")}).`;
  }
}

if (typeof document !== "undefined") {
  start();
}
