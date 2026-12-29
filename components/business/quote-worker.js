// Runs the whole-job calculation off the page's main thread. The page terminates this worker when the inputs change
// again, which cancels a calculation that is no longer wanted. Progress is the number of rooms actually planned.
import { prepareQuote } from "../../lib/business/quote-input.js";

self.onmessage = (event) => {
  const { requestId, input, products, settings } = event.data;
  try {
    const result = prepareQuote({ input, products, settings, onProgress: (progress) => self.postMessage({ requestId, progress }) });
    self.postMessage({ requestId, result });
  } catch (error) {
    self.postMessage({ requestId, failed: error?.message || "The calculation failed." });
  }
};
