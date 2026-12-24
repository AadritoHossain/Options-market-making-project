// Reproduce the archived outputs without overwriting the published data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "dealer-research-"));
try {
  for (const file of ["engine.js", "experiment.js"]) {
    fs.copyFileSync(path.join(__dirname, file), path.join(scratch, file));
  }
  execFileSync(process.execPath, [path.join(scratch, "experiment.js")], { stdio: "ignore" });

  for (const file of ["results.json", "research_paths.csv"]) {
    const expected = fs.readFileSync(path.join(__dirname, file));
    const actual = fs.readFileSync(path.join(scratch, file));
    assert.ok(expected.equals(actual), file + " differs from the published output");
    console.log(file + ": " + crypto.createHash("sha256").update(actual).digest("hex"));
  }
  console.log("PASS: all 24 scenarios reproduced byte-for-byte.");
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
