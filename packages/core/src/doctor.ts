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

// VERIFY: winget OpenJS.NodeJS.LTS and Google.Chrome checked 2026-12-16 against winget.run. brew node@22 (keg-only, needs brew link), brew uv, brew cask google-chrome and pipx uv are not checked yet. No winget id for uv: the guide points to the official docs instead.
// Check each one on a clean machine before a release.
const GUIDES: Record<string, Record<"node" | "uv" | "chrome", string>> = {
  linux: {
    node: "Install Node.js 22.18 or newer from https://nodejs.org/, or with a version manager such as fnm or nvm. Distribution packages are often older.",
    uv: "Install uv with `pipx install uv`, or see https://docs.astral.sh/uv/getting-started/installation/.",
    chrome: "Install Google Chrome from https://www.google.com/chrome/, or Chromium from your package manager (for example `sudo apt install chromium`).",
  },
  darwin: {
    node: "Install Node.js 22.18 or newer with `brew install node@22` and `brew link --force node@22` (keg-only, so it is not on PATH by default), or from https://nodejs.org/.",
    uv: "Install uv with `brew install uv`, or see https://docs.astral.sh/uv/getting-started/installation/.",
    chrome: "Install Google Chrome with `brew install --cask google-chrome`, or from https://www.google.com/chrome/.",
  },
  win32: {
    node: "Install Node.js 22.18 or newer with `winget install OpenJS.NodeJS.LTS`, or from https://nodejs.org/.",
    uv: "Install uv from https://docs.astral.sh/uv/getting-started/installation/.",
    chrome: "Install Google Chrome with `winget install Google.Chrome`, or from https://www.google.com/chrome/.",
  },
};

const GENERIC = {
  node: "Install Node.js 22.18 or newer from https://nodejs.org/. This platform has no specific command.",
  uv: "Install uv from https://docs.astral.sh/uv/. This platform has no specific command.",
  chrome: "Install Google Chrome from https://www.google.com/chrome/. This platform has no specific command.",
};

export function doctorReport(input: DoctorInput): DoctorReport {
  const node = nodeOk(input.nodeVersion) ? "ok" : "missing";
  const uv = input.uvVersion ? "ok" : "missing";
  const chrome = input.chromePath ? "ok" : "missing";
  const dataDir = input.dataDirWritable ? "ok" : "missing";
  const guide = GUIDES[input.platform] ?? GENERIC;
  const installGuidance: string[] = [];
  if (node === "missing") installGuidance.push(`Node.js: ${guide.node}`);
  if (uv === "missing") installGuidance.push(`uv: ${guide.uv}`);
  if (chrome === "missing") installGuidance.push(`Chrome: ${guide.chrome}`);
  if (dataDir === "missing") installGuidance.push("Data directory: it is not writable. Create it in the project folder or set AWESOME_SEO_DB to a writable path.");
  return { node, uv, chrome, dataDir, installGuidance };
}
