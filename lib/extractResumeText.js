// Server-side: turn an uploaded resume (PDF / DOCX / TXT) into plain text.
import zlib from "node:zlib";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024; // 5 MB

// ---------- DOCX (zip + xml, no extra package needed) ----------

function readZipEntry(buf, wantedName) {
  // End Of Central Directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error("Not a valid .docx file");

  const totalEntries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16); // start of central directory

  for (let n = 0; n < totalEntries; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);

    if (name === wantedName) {
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error("Unsupported compression in .docx");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("word/document.xml not found - is this a real .docx file?");
}

function decodeXmlEntities(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, "&");
}

export function extractDocxText(buffer) {
  const xml = readZipEntry(buffer, "word/document.xml").toString("utf8");
  const withBreaks = xml
    .replace(/<w:tab\s*\/>/g, "\t")
    .replace(/<w:br\s*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, "")
    .replace(/<[^>]+>/g, "");
  return decodeXmlEntities(withBreaks);
}

// ---------- PDF (needs the `unpdf` package: npm install unpdf) ----------

export async function extractPdfText(buffer) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

// ---------- shared ----------

export function cleanText(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export async function extractResumeText(buffer, fileName = "") {
  const name = fileName.toLowerCase();

  let text;
  if (name.endsWith(".pdf") || buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
    text = await extractPdfText(buffer);
  } else if (name.endsWith(".docx")) {
    text = extractDocxText(buffer);
  } else if (name.endsWith(".txt") || name.endsWith(".md")) {
    text = buffer.toString("utf8");
  } else if (name.endsWith(".doc")) {
    throw new Error("Old .doc files are not supported. Please save it as .docx or PDF (or paste the text).");
  } else {
    throw new Error("Unsupported file type. Please upload a PDF, DOCX or TXT resume.");
  }

  return cleanText(text);
}

// ---------- small helpers to pre-fill candidate details ----------

export function guessEmail(text) {
  const m = String(text || "").match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return m ? m[0] : "";
}

export function guessName(text) {
  const lines = String(text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  for (const line of lines) {
    if (/@|\d|http|www\./i.test(line)) continue;
    const words = line.split(/\s+/);
    if (words.length >= 1 && words.length <= 4 && /^[\p{L}.'-]+(\s[\p{L}.'-]+){0,3}$/u.test(line)) {
      return line;
    }
  }
  return "";
}
