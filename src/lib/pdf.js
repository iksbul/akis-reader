import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, EncryptedPDFError, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const A4 = [595.28, 841.89];
const MARGIN = 48;
const MAX_PAGES = 1000;
const FONT_URL = new URL('../assets/NotoSans-Regular.ttf', import.meta.url);
let fontBytesPromise;

function copyBytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
  }
  if (Array.isArray(value)) return Uint8Array.from(value);
  throw new Error('PDF dosyasının verisi okunamadı.');
}

function pdfError(error) {
  if (error?.name === 'PasswordException') {
    return new Error('Bu PDF parola korumalı. Bu sürümde parola ile açma desteklenmiyor.', { cause: error });
  }
  if (error instanceof EncryptedPDFError || error?.name === 'EncryptedPDFError') {
    return new Error('Şifreli PDF dosyasına not eklenemiyor. Şifrelenmemiş bir kopyasını açın.', { cause: error });
  }
  return error;
}

// Preserve content-stream order. Sorting every item by x/y can interleave columns.
// Coordinates are used only to detect line changes and gaps within adjacent runs.
function textFromItems(items) {
  const lines = [];
  let line = '';
  let previous = null;
  const flush = () => {
    if (line.trim()) lines.push(line.trimEnd());
    line = '';
    previous = null;
  };

  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    if (!item.str) {
      if (item.hasEOL) flush();
      continue;
    }
    const [a = 1, b = 0, c = 0, d = 1, x = 0, y = 0] = item.transform || [];
    const axis = Math.hypot(a, b) || 1;
    const cos = a / axis;
    const sin = b / axis;
    const run = {
      start: cos * x + sin * y,
      baseline: -sin * x + cos * y,
      height: Math.abs(item.height) || Math.hypot(c, d) || axis,
      width: Math.abs(item.width) || 0,
      cos,
      sin,
      dir: item.dir || 'ltr',
    };

    if (previous) {
      const tolerance = Math.max(2, Math.min(previous.height, run.height) * 0.35);
      const changedDirection = Math.abs(previous.cos - cos) + Math.abs(previous.sin - sin) > 0.15;
      if (changedDirection || Math.abs(previous.baseline - run.baseline) > tolerance) {
        flush();
      } else {
        const gap = run.dir === 'rtl'
          ? previous.start - (run.start + run.width)
          : run.start - (previous.start + previous.width);
        if (gap > Math.max(previous.height, run.height) * 2.5) {
          flush();
        } else if (gap > Math.max(0.5, Math.min(previous.height, run.height) * 0.12)
          && !/\s$/u.test(line) && !/^\s/u.test(item.str)) {
          line += ' ';
        }
      }
    }

    line += item.str;
    previous = run;
    if (item.hasEOL) flush();
  }
  flush();
  return lines.join('\n');
}

function cleanChapterTitle(title) {
  return String(title || '').replace(/[\u200B-\u200D\uFEFF]/gu, '').replace(/\s+/gu, ' ').trim();
}

// PDF outline entries are the only reliable chapter source in a PDF. Only
// destinations that resolve to a real page are kept so the picker never jumps
// to a missing target.
async function pdfChapters(pdf) {
  const chapters = [];
  let outline;
  try {
    outline = await pdf.getOutline();
  } catch {
    return chapters;
  }
  if (!Array.isArray(outline)) return chapters;
  const walk = async (items, depth) => {
    for (const item of items || []) {
      if (!item) continue;
      let destination = item.dest;
      try {
        if (typeof destination === 'string') destination = await pdf.getDestination(destination);
        if (Array.isArray(destination) && destination.length) {
          const reference = destination[0];
          let page = null;
          if (typeof reference === 'number' && Number.isFinite(reference)) page = reference + 1;
          else if (reference && typeof reference === 'object') page = (await pdf.getPageIndex(reference)) + 1;
          if (Number.isFinite(page) && page > 0) {
            const title = cleanChapterTitle(item.title);
            if (title) chapters.push({ title, page, depth });
          }
        }
      } catch { /* Skip entries whose destination cannot be resolved. */ }
      if (item.items?.length) await walk(item.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return chapters;
}

export async function openPdf(bytes) {
  const originalBytes = copyBytes(bytes);
  if (!originalBytes.length) throw new Error('PDF dosyası boş.');
  // PDF.js transfers this array to its worker. Never transfer the caller's bytes.
  const loadingTask = pdfjsLib.getDocument({ data: originalBytes.slice() });
  let pdf;
  try {
    pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PAGES) {
      throw new Error(`Bu sürüm en fazla ${MAX_PAGES} sayfalık PDF dosyalarını açabilir.`);
    }
    const pageTexts = [];
    const pageRatios = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      pageRatios.push(viewport.height / viewport.width);
      const content = await page.getTextContent();
      pageTexts.push(textFromItems(content.items));
    }
    const permissions = await pdf.getPermissions();
    let chapters = [];
    try {
      chapters = await pdfChapters(pdf);
    } catch { /* PDF outline is optional. */ }
    return {
      pdf,
      text: pageTexts.join('\n\n'),
      pageTexts,
      pageRatios,
      isEncrypted: permissions !== null,
      chapters,
    };
  } catch (error) {
    try { await loadingTask.destroy(); } catch { /* Keep the original error. */ }
    throw pdfError(error);
  }
}

export async function renderPdfPage(pdf, pageNumber, canvas, scale = 1.2) {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('PDF yakınlaştırma değeri geçersiz.');
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const ratio = globalThis.devicePixelRatio || 1;
  canvas.width = Math.ceil(viewport.width * ratio);
  canvas.height = Math.ceil(viewport.height * ratio);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  return page.render({
    canvas,
    viewport,
    transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0],
  });
}

async function loadFontBytes() {
  if (!fontBytesPromise) {
    fontBytesPromise = fetch(FONT_URL)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Yazı tipi yüklenemedi (${response.status}).`);
        return new Uint8Array(await response.arrayBuffer());
      })
      .catch((error) => {
        fontBytesPromise = null;
        throw new Error('PDF yazı tipi yüklenemedi. Uygulamayı yeniden açıp tekrar deneyin.', { cause: error });
      });
  }
  return fontBytesPromise;
}

async function embedUnicodeFont(document) {
  document.registerFontkit(fontkit);
  return document.embedFont(await loadFontBytes(), { subset: true });
}

function normalizeText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
}

function assertSupportedText(font, text) {
  const supported = new Set(font.getCharacterSet());
  for (const character of text) {
    if (character === '\n' || character === '\r' || character === '\t') continue;
    if (!supported.has(character.codePointAt(0))) {
      throw new Error(`PDF yazı tipinde “${character}” karakteri bulunmuyor. Bu karakteri değiştirin veya metni TXT olarak kaydedin.`);
    }
  }
}

function graphemes(text) {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('tr', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), ({ segment }) => segment);
  }
  return Array.from(text);
}

// Break a long word at a grapheme boundary without adding or dropping characters.
// Prefer a whitespace boundary when a complete word fits on the next line.
function wrapLine(line, font, size, width) {
  if (!line.trim()) return [''];
  const output = [];
  let remaining = graphemes(line);
  while (remaining.length) {
    if (font.widthOfTextAtSize(remaining.join(''), size) <= width) {
      output.push(remaining.join(''));
      break;
    }
    let low = 1;
    let high = remaining.length;
    let fit = 0;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      if (font.widthOfTextAtSize(remaining.slice(0, middle).join(''), size) <= width) {
        fit = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    if (!fit) throw new Error('Bir karakter PDF sayfasına sığmıyor.');
    let cut = fit;
    // If fit lands immediately before whitespace, the whole word already fits.
    if (!/^\s$/u.test(remaining[fit] || '')) {
      for (let index = fit - 1; index > 0; index -= 1) {
        if (/^\s$/u.test(remaining[index]) && remaining.slice(0, index).join('').trim()) {
          cut = index;
          break;
        }
      }
    }
    output.push(remaining.slice(0, cut).join('').trimEnd());
    remaining = remaining.slice(cut);
    while (remaining.length && /^\s$/u.test(remaining[0])) remaining.shift();
  }
  return output;
}

function createTextWriter(document, font) {
  let page;
  let y = 0;
  const width = A4[0] - MARGIN * 2;
  const addPage = () => {
    page = document.addPage(A4);
    y = A4[1] - MARGIN;
    page.drawText(String(document.getPageCount()), {
      x: A4[0] - MARGIN - 14,
      y: 24,
      font,
      size: 9,
      color: rgb(0.45, 0.45, 0.45),
    });
  };
  const ensureSpace = (height) => {
    if (!page || y - height < MARGIN) addPage();
  };
  const writeBlock = (text, { size = 11, lineHeight = 17, gapAfter = 0, color = rgb(0.12, 0.14, 0.17) } = {}) => {
    const normalized = normalizeText(text);
    assertSupportedText(font, normalized);
    for (const inputLine of normalized.split('\n')) {
      for (const line of wrapLine(inputLine, font, size, width)) {
        ensureSpace(Math.max(size, lineHeight));
        if (line) page.drawText(line, { x: MARGIN, y, size, font, color });
        y -= lineHeight;
      }
    }
    y -= gapAfter;
  };
  return { writeBlock, ensureSpace };
}

export async function exportTextPdf(text, title = 'Metin') {
  const document = await PDFDocument.create();
  const font = await embedUnicodeFont(document);
  const writer = createTextWriter(document, font);
  const documentTitle = normalizeText(title || 'Metin');
  document.setTitle(documentTitle.replace(/\n/g, ' '));
  document.setCreator('Akış');
  writer.writeBlock(documentTitle, { size: 18, lineHeight: 25, gapAfter: 16 });
  writer.writeBlock(text);
  return new Uint8Array(await document.save());
}

export async function exportPdfWithNotes(originalBytes, notes = []) {
  const bytes = copyBytes(originalBytes);
  let document;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    throw pdfError(error);
  }
  if (!Array.isArray(notes)) throw new Error('PDF notları okunamadı.');
  const nonemptyNotes = notes.filter((note) => String(note?.text ?? '').trim());
  if (!nonemptyNotes.length) return bytes;
  const originalPageCount = document.getPageCount();
  for (const note of nonemptyNotes) {
    if (!Number.isInteger(note.page) || note.page < 1 || note.page > originalPageCount) {
      throw new Error('Notun sayfa numarası geçersiz.');
    }
  }
  const font = await embedUnicodeFont(document);
  const writer = createTextWriter(document, font);
  writer.writeBlock('Notlar', { size: 20, lineHeight: 28, gapAfter: 16 });
  for (const note of nonemptyNotes) {
    writer.ensureSpace(54);
    writer.writeBlock(`Sayfa ${note.page}`, { size: 13, lineHeight: 21, gapAfter: 4 });
    writer.writeBlock(note.text, { gapAfter: 18 });
  }
  document.setModificationDate(new Date());
  return new Uint8Array(await document.save());
}
