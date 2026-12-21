// The worker script used by json/index.js. It runs fetchJSON inside a worker so that the network request and the parsing happen off the main thread.

import { expose } from "../worker/index.js";
import { applyQuery } from "./query.js";

expose({
  // Fetches the URL with the given init, throws when the status is not OK, parses the body and applies the query. The result is sent back to the caller through the worker RPC layer.
  async fetchJSON(url, init, query) {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    const data = await response.json();
    return query === null ? data : applyQuery(data, query);
  },
});
