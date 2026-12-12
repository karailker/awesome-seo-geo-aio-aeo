// Readiness checks for /seo-doctor. Pure: the caller supplies what it detected. Nothing is installed.
export type DoctorInput = {
  nodeVersion: string | null;
  uvVersion: string | null;
  chromePath: string | null;
  dataDirWritable: boolean;
  platform: NodeJS.Platform;
};

export type DoctorReport = {
  node: "ok" | "missing";
  uv: "ok" | "missing";
  chrome: "ok" | "missing";
  dataDir: "ok" | "missing";
  installGuidance: string[];
};

const NODE_MIN = [22, 18] as const;

function nodeOk(version: string | null): boolean {
  if (!version) return false;
  const parts = version.replace(/^v/, "").split(".").map((n) => Number(n));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return false;
  if (parts[0]! > NODE_MIN[0]) return true;
  return parts[0] === NODE_MIN[0] && parts[1]! >= NODE_MIN[1];
}

const HINTS: Record<string, string> = {
  linux: "Node: install 22.18 or newer from https://nodejs.org. uv: https://docs.astral.sh/uv/. Chrome: https://www.google.com/chrome/.",
  darwin: "Node: install 22.18 or newer from https://nodejs.org. uv: https://docs.astral.sh/uv/. Chrome: https://www.google.com/chrome/.",
  win32: "Node: install 22.18 or newer from https://nodejs.org. uv: https://docs.astral.sh/uv/. Chrome: https://www.google.com/chrome/.",
};

export function doctorReport(input: DoctorInput): DoctorReport {
  const node = nodeOk(input.nodeVersion) ? "ok" : "missing";
  const uv = input.uvVersion ? "ok" : "missing";
  const chrome = input.chromePath ? "ok" : "missing";
  const dataDir = input.dataDirWritable ? "ok" : "missing";
  const installGuidance = [HINTS[input.platform] ?? "Install Node.js 22.18 or newer, uv, and Google Chrome. This platform has no specific command."];
  if (dataDir === "missing") installGuidance.push("The data directory is not writable. Create it in the project folder or choose a writable path.");
  return { node, uv, chrome, dataDir, installGuidance };
}
