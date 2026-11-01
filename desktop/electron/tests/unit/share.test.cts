// the share menu's rules (src/pure/share.js): only pictures, whose first bytes match
// their type, within the limits, kept under plain names with their type's extension
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { sharedPictures, pictureName, MOST_FILES, MOST_BYTES }: import("../../ts/pure/share").Api = require("../../src/pure/share");

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

test("the chart's picture is shared under the board's own name", () => {
  const got = sharedPictures({ files: [{ name: "facilitator_20261021_Robin_2.png", type: "image/png", bytes: PNG }] });
  assert.deepEqual(got, [{ name: "facilitator_20261021_Robin_2.png", bytes: PNG }]);
  assert.deepEqual(sharedPictures({ files: [{ name: "a.jpeg", type: "image/jpeg", bytes: JPEG },
                                            { name: "b", type: "image/webp", bytes: WEBP }] })!.map(f => f.name),
                   ["a.jpeg", "b.webp"]);
});

test("a name is made plain and given its type's extension", () => {
  assert.equal(pictureName("../../etc/passwd", "image/png"), "passwd.png");
  assert.equal(pictureName(".hidden.png", "image/png"), "hidden.png");
  assert.equal(pictureName("", "image/png"), "download.png");
  assert.equal(pictureName("photo.JPG", "image/jpeg"), "photo.JPG");
  assert.equal(pictureName("chart.png", "image/jpeg"), "chart.png.jpg");
});

test("anything but pictures within the limits is refused", () => {
  const png = { name: "p.png", type: "image/png", bytes: PNG };
  for (const request of [null, {}, { files: [] }, { files: "p.png" }, { files: [null] },
                         { files: [{ ...png, type: "text/plain" }] },
                         { files: [{ ...png, type: "image/svg+xml" }] },
                         { files: [{ ...png, bytes: JPEG }] },
                         { files: [{ ...png, type: "image/jpeg" }] },
                         { files: [{ ...png, bytes: new Uint8Array(0) }] },
                         { files: [{ ...png, bytes: [0x89, 0x50] }] },
                         { files: Array.from({ length: MOST_FILES + 1 }, () => png) }])
    assert.equal(sharedPictures(request), null, JSON.stringify(request));
  const big = new Uint8Array(MOST_BYTES + 1);
  big.set(PNG);
  assert.equal(sharedPictures({ files: [{ ...png, bytes: big }] }), null);
  assert.equal(sharedPictures({ files: Array.from({ length: MOST_FILES }, () => png) })!.length, MOST_FILES);
});
