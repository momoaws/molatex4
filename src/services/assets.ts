export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "svg", "webp"] as const;
export const IMAGE_ACCEPT = IMAGE_EXTENSIONS.map((ext) => `.${ext}`).join(",");
/** Images live next to the sources as data URLs, so one image stays small enough to save locally. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  webp: "image/webp",
};

export function isImageFile(name: string): boolean {
  return /\.(png|jpe?g|svg|webp)$/i.test(name);
}

export function imageMime(name: string): string {
  return MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

export function isImageDataUrl(value: string | undefined): value is string {
  return typeof value === "string" && value.startsWith("data:image/");
}

export function splitFiles(files: Record<string, string>): {
  text: Record<string, string>;
  images: Record<string, string>;
} {
  const text: Record<string, string> = {};
  const images: Record<string, string> = {};
  for (const [name, value] of Object.entries(files))
    (isImageFile(name) ? images : text)[name] = value;
  return { text, images };
}

/** Cheap fingerprint of the images, so they are only re-saved when one is added, changed or removed. */
export function imageSignature(files: Record<string, string>): string {
  return Object.entries(files)
    .filter(([name]) => isImageFile(name))
    .map(([name, value]) => `${name}:${value.length}`)
    .join("|");
}

export function dataUrlBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  const head = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  return head.includes(";base64") ? payload : btoa(decodeURIComponent(payload));
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "application/octet-stream";
  const binary = atob(dataUrlBase64(dataUrl));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

/** A file name that is safe inside \includegraphics{} and unique within the project. */
export function safeImageName(name: string, existing: Record<string, string>): string {
  const dot = name.lastIndexOf(".");
  const ext = name.slice(dot + 1).toLowerCase();
  const base =
    name
      .slice(0, dot)
      .normalize("NFD")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "bild";
  let candidate = `${base}.${ext}`;
  let suffix = 2;
  while (existing[candidate] !== undefined) candidate = `${base}-${suffix++}.${ext}`;
  return candidate;
}

export function figureSnippet(name: string): string {
  const label = name.replace(/\.[^.]+$/, "");
  return `\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\textwidth]{${name}}\n  \\caption{Beschreibung der Abbildung}\n  \\label{fig:${label}}\n\\end{figure}\n`;
}

/** Shrinks a profile picture to a small square JPEG so it fits in the profile row. */
export async function resizeAvatar(file: File, size = 160): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Bild konnte nicht verarbeitet werden.");
  const side = Math.min(bitmap.width, bitmap.height);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
