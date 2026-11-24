const JavaScriptObfuscator = require('javascript-obfuscator');
const fs = require('fs');
const path = require('path');

// WHERE YOUR CODE IS
const SRC_DIR = path.join(__dirname, 'server', 'src');

// WHERE THE READABLE DISTRIBUTION CODE WILL GO
const OUT_DIR = path.join(__dirname, 'dist', 'server', 'src');
const PUBLIC_SRC_DIR = path.join(__dirname, 'server', 'public');
const PUBLIC_OUT_DIR = path.join(__dirname, 'dist', 'server', 'public');
const WIDGET_SRC_DIR = path.join(__dirname, 'widget');
const WIDGET_OUT_DIR = path.join(__dirname, 'dist', 'widget');

// Keep server source readable in the distribution so it is easy to review,
// explain, debug, and maintain.
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.cpSync(SRC_DIR, OUT_DIR, { recursive: true });

console.log('Copied server source files in readable format.');
console.log('Output folder: dist/server/src/');

fs.cpSync(PUBLIC_SRC_DIR, PUBLIC_OUT_DIR, { recursive: true });

function copyWidgetAssets(sourceDirectory, outputDirectory) {
  fs.mkdirSync(outputDirectory, { recursive: true });

  for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name === 'dist') {
      continue;
    }

    const sourcePath = path.join(sourceDirectory, entry.name);
    const outputPath = path.join(outputDirectory, entry.name);

    if (entry.isDirectory()) {
      copyWidgetAssets(sourcePath, outputPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, outputPath);
    }
  }
}

copyWidgetAssets(WIDGET_SRC_DIR, WIDGET_OUT_DIR);

const widgetCode = fs.readFileSync(path.join(WIDGET_SRC_DIR, 'embed.js'), 'utf8');
const obfuscatedWidget = JavaScriptObfuscator.obfuscate(widgetCode, { compact: true });
const widgetBundlePath = path.join(WIDGET_OUT_DIR, 'dist', 'embed.js');
fs.mkdirSync(path.dirname(widgetBundlePath), { recursive: true });
fs.writeFileSync(widgetBundlePath, obfuscatedWidget.getObfuscatedCode());

console.log('Copied server public pages to dist/server/public/');
console.log('Built widget bundle and copied assets to dist/widget/');