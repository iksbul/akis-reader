// PDFDocumentProxy has no destroy() in current PDF.js versions; documents are
// closed through the loading task that created them. Cleanup must never block
// opening the next document, so a proxy that is already closed is ignored.
export async function closePdf(pdf) {
  try {
    await pdf?.loadingTask?.destroy();
  } catch {
    // A document may already be closed or fail to close.
  }
}
