import { describe, expect, it } from "vitest";
import { doctorReport } from "./doctor.js";

const base = { nodeVersion: "v22.18.0", uvVersion: "0.11.0", chromePath: "/usr/bin/google-chrome", dataDirWritable: true, platform: "linux" as const };

describe("doctorReport", () => {
  it("reports every present tool as ok and suggests nothing", () => {
    expect(doctorReport(base)).toEqual({ node: "ok", uv: "ok", chrome: "ok", dataDir: "ok", installGuidance: [] });
  });

  it("rejects Node older than 22.18", () => {
    expect(doctorReport({ ...base, nodeVersion: "v20.19.0" }).node).toBe("missing");
  });

  it("gives the macOS commands for each missing tool", () => {
    const report = doctorReport({ ...base, nodeVersion: null, uvVersion: null, chromePath: null, platform: "darwin" });
    const text = report.installGuidance.join("\n");
    expect(text).toContain("brew install node@22");
    expect(text).toContain("brew install uv");
    expect(text).toContain("brew install --cask google-chrome");
  });

  it("gives the Windows commands for each missing tool", () => {
    const report = doctorReport({ ...base, uvVersion: null, chromePath: null, platform: "win32" });
    const text = report.installGuidance.join("\n");
    expect(text).toContain("docs.astral.sh/uv");
    expect(text).not.toContain("astral-sh.uv");
    expect(text).toContain("winget install Google.Chrome");
    expect(report.installGuidance).toHaveLength(2);
  });

  it("names the data directory problem with the AWESOME_SEO_DB fix", () => {
    const report = doctorReport({ ...base, dataDirWritable: false });
    expect(report.dataDir).toBe("missing");
    expect(report.installGuidance.join("\n")).toContain("AWESOME_SEO_DB");
  });

  it("gives a generic hint on an unknown platform", () => {
    const report = doctorReport({ ...base, nodeVersion: null, platform: "aix" });
    expect(report.installGuidance[0]).toContain("no specific command");
  });
});
