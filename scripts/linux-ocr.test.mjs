import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { recognizePdfImages } from "../apps/api/src/features/materials/ocr.mjs";

test("Linux OCR reads uploaded pages in order with Korean and English", async () => {
  const paths = ["tmp page 2.png", "tmp page 9.png"];
  const recognized = ["첫 번째 스캔 페이지", "Second scanned page"];
  let index = 0;
  const pages = await recognizePdfImages(paths, undefined, {
    platform: "linux",
    async run(command, args) {
      assert.equal(command, "tesseract");
      if (args[0] === "--list-langs")
        return { stdout: "List of available languages (2):\r\neng\r\nkor\r\n" };
      assert.deepEqual(args, [
        resolve(paths[index]),
        "stdout",
        "-l",
        "kor+eng",
      ]);
      return { stdout: ` ${recognized[index++]}\n` };
    },
  });
  assert.deepEqual(pages, recognized);
});

test("Linux OCR explains when Tesseract or a language pack is missing", async () => {
  const missingSetup = (error) =>
    error.code === "OCR_REQUIRED" && /Tesseract/.test(error.message);
  await assert.rejects(
    recognizePdfImages(["page.png"], undefined, {
      platform: "linux",
      async run() {
        throw Object.assign(new Error("missing executable"), {
          code: "ENOENT",
        });
      },
    }),
    missingSetup,
  );
  await assert.rejects(
    recognizePdfImages(["page.png"], undefined, {
      platform: "linux",
      async run(_command, args) {
        assert.deepEqual(args, ["--list-langs"]);
        return { stdout: "List of available languages (1):\neng\n" };
      },
    }),
    missingSetup,
  );
});
