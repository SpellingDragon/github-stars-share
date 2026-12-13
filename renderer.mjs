import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ["playwright", "playwright-core"];
  try {
    const globalRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
    if (globalRoot) {
      candidates.push(path.join(globalRoot, "playwright"), path.join(globalRoot, "playwright-core"));
    }
  } catch {
    // Ignore if npm is unavailable; fall back to known Homebrew path below.
  }
  candidates.push(
    "/opt/homebrew/lib/node_modules/playwright",
    "/usr/local/lib/node_modules/playwright"
  );

  for (const modPath of candidates) {
    try {
      return require(modPath);
    } catch {
      continue;
    }
  }
  throw new Error(
    "Playwright Node package not found. Install it globally via `npm install -g playwright`."
  );
}

function findChromeExecutable() {
  const envBin = process.env.CHROME_PATH;
  if (envBin && fs.existsSync(envBin)) return envBin;

  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function main() {
  const manifestPath = process.argv[2];
  if (!manifestPath) {
    throw new Error("Usage: node renderer.mjs <manifest.json>");
  }
  const jobs = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(jobs) || jobs.length === 0) return;

  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const launchOpts = {
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
  };
  if (executablePath) launchOpts.executablePath = executablePath;

  const browser = await chromium.launch(launchOpts);
  try {
    const context = await browser.newContext({
      viewport: { width: 1400, height: 1000 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    for (const job of jobs) {
      const htmlContent = fs.readFileSync(job.htmlPath, "utf8");
      await page.setViewportSize({ width: job.width || 1280, height: 900 });
      await page.setContent(htmlContent, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);

      const box = await page.evaluate(() => {
        const rect = document.body.getBoundingClientRect();
        return {
          width: Math.ceil(rect.width),
          height: Math.ceil(rect.height),
        };
      });

      await page.setViewportSize({
        width: Math.max(box.width, 320),
        height: Math.max(box.height, 200),
      });

      fs.mkdirSync(path.dirname(job.pngPath), { recursive: true });
      await page.locator("body").screenshot({ path: job.pngPath });
      console.log(`RENDERED ${job.pngPath} (${box.width * 2}x${box.height * 2}px)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
