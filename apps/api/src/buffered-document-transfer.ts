import type { RequestHandler } from "express";

// One budget is shared by every buffered file route in this API process. The
// Parser, storage and response buffers stay inside the same lease.
const maximumTransfers = 2;
let activeTransfers = 0;

export function bufferedDocumentTransfer(handler: RequestHandler, parser?: RequestHandler): RequestHandler {
  return (request, response, next) => {
    if (activeTransfers >= maximumTransfers) {
      request.resume();
      response.setHeader("retry-after", "2");
      response.status(503).json({ error: "DOCUMENTS_BUSY", message: "Several documents are being processed. Please try again in a moment." });
      return;
    }
    activeTransfers++;
    let handled = false, closed = false, released = false;
    const release = () => {
      if (released || !handled || !closed) return;
      released = true; activeTransfers--; clearTimeout(deadline);
      response.off("finish", finished); response.off("close", finished);
    };
    const finished = () => { closed = true; release(); };
    const deadline = setTimeout(() => {
      if (!response.headersSent) {
        response.setHeader("connection", "close");
        response.once("finish", () => request.destroy());
        response.status(408).json({ error: "DOCUMENT_TRANSFER_TIMEOUT", message: "This document transfer took too long. Please try again." });
      } else { response.destroy(); request.destroy(); }
    }, 120000);
    deadline.unref();
    response.once("finish", finished); response.once("close", finished);
    const run = () => {
      Promise.resolve().then(() => handler(request, response, next)).catch(next)
        .finally(() => { handled = true; release(); });
    };
    if (parser) {
      try { parser(request, response, error => {
        if (error) { handled = true; next(error); release(); }
        else if (closed || request.destroyed) { handled = true; release(); }
        else run();
      }); } catch (error) { handled = true; next(error); release(); }
    } else run();
  };
}
