import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  escapeCdata,
  escapeXmlAttr,
  escapeXmlText,
  formatJson,
  minifyJson,
  parseNumberBase,
} from "../lib/tool-logic";

describe("Number Base converter (M1)", () => {
  it("keeps precision beyond Number.MAX_SAFE_INTEGER", () => {
    const rows = parseNumberBase("9007199254740993", 10);
    assert.equal(rows.Decimal, "9007199254740993");
    assert.equal(rows.Binary, "100000000000000000000000000000000000000000000000000001");
  });

  it("rejects digits that are invalid for the selected base", () => {
    assert.throws(() => parseNumberBase("2", 2), /not valid/i);
    assert.throws(() => parseNumberBase("8", 8), /not valid/i);
    assert.throws(() => parseNumberBase("g", 16), /not valid/i);
  });

  it("supports negative values and 0x prefixes", () => {
    assert.equal(parseNumberBase("-ff", 16).Decimal, "-255");
    assert.equal(parseNumberBase("0xff", 16).Decimal, "255");
    assert.equal(parseNumberBase("FF", 16).Hexadecimal, "FF");
  });

  it("rejects an unsupported base", () => {
    assert.throws(() => parseNumberBase("10", 7), /Unsupported base/i);
  });
});

describe("XML formatter escaping (M1)", () => {
  it("escapes text, attributes and CDATA terminators", () => {
    assert.equal(escapeXmlText("a & b < c > d"), "a &amp; b &lt; c &gt; d");
    assert.equal(escapeXmlAttr(`"x" & 'y'`), "&quot;x&quot; &amp; &apos;y&apos;");
    assert.equal(escapeCdata("a]]>b"), "a]]]]><![CDATA[>b");
  });
});

describe("JSON formatter tab option (M1)", () => {
  it("uses a real tab when the visitor selects 1 tab", () => {
    assert.equal(formatJson('{"a":1}', "\t"), '{\n\t"a": 1\n}');
  });

  it("minifies without changing values", () => {
    assert.equal(minifyJson('{ "a": [1, 2] }'), '{"a":[1,2]}');
  });
});
