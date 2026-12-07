// What an uploaded artwork file really is, from its first bytes (the name and the browser's
// type can say anything). SVG is text a browser can run scripts from, so an SVG with scripts,
// event handlers or links to other files is refused. Returns the extension to store it under,
// or null when the file is not an accepted kind.

const ascii = (buf, from, to) => buf.subarray(from, to).toString("latin1");

export function artworkKind(buffer, ext) {
  if (!buffer || buffer.length < 8) return null;
  if (buffer[0] === 0x89 && ascii(buffer, 1, 4) === "PNG") return ".png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (ascii(buffer, 0, 4) === "RIFF" && ascii(buffer, 8, 12) === "WEBP") return ".webp";
  if (ascii(buffer, 0, 5) === "%PDF-") return ext === ".ai" ? ".ai" : ".pdf"; // modern .ai files are PDFs
  if (ascii(buffer, 0, 4) === "%!PS" || (buffer[0] === 0xc5 && buffer[1] === 0xd0 && buffer[2] === 0xd3 && buffer[3] === 0xc6)) {
    return ext === ".ai" ? ".ai" : ".eps";
  }
  if (ext === ".svg") {
    const text = buffer.toString("utf8");
    if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text)) return null;
    if (/<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|<!ENTITY|(xlink:)?href\s*=\s*["']?\s*(?!#|data:image\/)[a-z]/i.test(text)) return null;
    return ".svg";
  }
  return null;
}
