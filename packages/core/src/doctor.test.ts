import { describe, expect, it } from "vitest";
import { doctorReport } from "./doctor.js";

const base = { nodeVersion: "v22.18.0", uvVersion: "0.11.0", chromePath: "/usr/bin/google-chrome", dataDirWritable: true, platform: "linux" as const };

describe("doctorReport", () => {
  it("accepts Node 22.18 and reports each present tool as ok", () => {
    expect(doctorReport(base)).toMatchObject({ node: "ok", uv: "ok", chrome: "ok", dataDir: "ok" });
  });

  it("rejects Node older than 22.18 and a missing uv or Chrome", () => {
    const report = doctorReport({ ...base, nodeVersion: "v20.19.0", uvVersion: null, chromePath: null, dataDirWritable: false, platform: "darwin" });
    expect(report.node).toBe("missing");
    expect(report.uv).toBe("missing");
    expect(report.chrome).toBe("missing");
    expect(report.dataDir).toBe("missing");
    expect(report.installGuidance[0]).toContain("nodejs.org");
    expect(report.installGuidance.join("\n")).toContain("not writable");
  });

  it("gives a generic hint on an unknown platform", () => {
    const report = doctorReport({ ...base, platform: "aix" });
    expect(report.installGuidance[0]).toContain("no specific command");
  });
});
