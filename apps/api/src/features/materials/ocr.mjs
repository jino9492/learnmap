import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { AiError } from "../../ai/core/errors.ts";

const execute = promisify(execFile);

export async function recognizePdfImages(
  paths,
  directory,
  { platform = process.platform, run = execute } = {},
) {
  if (platform === "linux") return recognizeWithTesseract(paths, run);
  if (platform !== "win32") {
    throw new AiError(
      "OCR_REQUIRED",
      "이미지 기반 PDF입니다. 자동 OCR은 Windows와 Linux 서버에서 지원합니다. OCR로 텍스트를 추가한 PDF를 업로드해 주세요.",
    );
  }
  const manifest = join(directory, "pages.json");
  await writeFile(manifest, JSON.stringify(paths.map((path) => resolve(path))));
  try {
    const script = await readFile(
      new URL("./ocr.ps1", import.meta.url),
      "utf8",
    );
    const quotedManifest = resolve(manifest).replaceAll("'", "''");
    const { stdout } = await run(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `& { ${script} } -Manifest '${quotedManifest}'`,
      ],
      {
        windowsHide: true,
        timeout: Math.max(60000, paths.length * 15000),
        maxBuffer: 16 * 1024 * 1024,
        encoding: "utf8",
      },
    );
    const pages = JSON.parse(stdout.replace(/^\uFEFF/, "").trim());
    if (
      !Array.isArray(pages) ||
      pages.length !== paths.length ||
      pages.some((page) => typeof page !== "string")
    )
      throw new Error("Invalid OCR output");
    return pages;
  } catch {
    throw new AiError(
      "OCR_REQUIRED",
      "PDF 본문을 읽기 위한 OCR을 완료하지 못했습니다. Windows 한국어 OCR 언어 팩을 확인하거나, OCR로 텍스트를 추가한 PDF를 업로드해 주세요.",
    );
  }
}

async function recognizeWithTesseract(paths, run) {
  const languages = ["kor", "eng"];
  const options = {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
    env: { ...process.env, OMP_THREAD_LIMIT: "1" },
  };
  const missingSetup = () =>
    new AiError(
      "OCR_REQUIRED",
      "서버에 스캔 PDF를 읽는 데 필요한 Tesseract OCR 또는 한국어·영어 언어 팩이 없습니다. 관리자가 설치하거나 텍스트가 포함된 PDF를 업로드해 주세요.",
    );

  try {
    const { stdout } = await run("tesseract", ["--list-langs"], {
      ...options,
      timeout: 5000,
    });
    const installed = new Set(stdout.split(/\s+/));
    if (languages.some((language) => !installed.has(language)))
      throw missingSetup();

    // Process pages in order and avoid starting one OCR process per page at once.
    const pages = [];
    for (const path of paths) {
      const { stdout: text } = await run(
        "tesseract",
        [resolve(path), "stdout", "-l", languages.join("+")],
        {
          ...options,
          timeout: 60000,
        },
      );
      pages.push(text.trim());
    }
    return pages;
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (error?.code === "ENOENT") throw missingSetup();
    throw new AiError(
      "OCR_REQUIRED",
      "스캔 PDF의 OCR을 완료하지 못했습니다. 페이지 화질을 확인하거나 텍스트가 포함된 PDF를 업로드해 주세요.",
    );
  }
}
