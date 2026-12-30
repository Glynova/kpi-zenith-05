import { describe, expect, it } from "vitest";

import { csvTextCell } from "./csv-escape";

describe("csvTextCell", () => {
  it.each(["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", "\t=1+1"])(
    "neutralizes formula-leading text %s",
    (value) => {
      expect(csvTextCell(value)).toBe(`"'${value.replace(/"/g, '""')}"`);
    },
  );

  it("quotes and escapes ordinary text without changing its value", () => {
    expect(csvTextCell('Acme "North"')).toBe('"Acme ""North"""');
    expect(csvTextCell("Plain supplier")).toBe('"Plain supplier"');
  });
});
