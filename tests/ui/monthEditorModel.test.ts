import { describe, expect, it, vi } from "vitest";
import { AssetTrackError } from "../../src/application/errors";
import { MAX_STATEMENT_FILE_BYTES, readImportFile } from "../../src/ui/monthEditorModel";

describe("standard statement file loading", () => {
  it("accepts files up to the 20 MiB limit", async () => {
    const content = new ArrayBuffer(2);
    const read = vi.fn(async () => content);
    const file = {
      size: MAX_STATEMENT_FILE_BYTES,
      arrayBuffer: read
    } as unknown as File;

    await expect(readImportFile(file)).resolves.toBe(content);
    expect(read).toHaveBeenCalledOnce();
  });

  it("rejects files larger than the 20 MiB limit", async () => {
    const read = vi.fn();
    const file = {
      size: MAX_STATEMENT_FILE_BYTES + 1,
      arrayBuffer: read
    } as unknown as File;

    await expect(readImportFile(file)).rejects.toMatchObject({
      code: "import.file_too_large"
    } satisfies Partial<AssetTrackError>);
    expect(read).not.toHaveBeenCalled();
  });
});
