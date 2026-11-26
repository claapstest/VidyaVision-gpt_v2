const { execFileSync } = require('child_process');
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

// Files to skip obfuscation (test files, debug files)
const SKIP_OBF = (name) => name.endsWith('.test.js') || name.includes('._dbg.');

// Obfuscate a single file in a child process to keep memory low (~512MB safe)
function obfuscateFile(srcPath, outPath) {
  const script = `
    const JO = require('javascript-obfuscator');
    const fs = require('fs');
    const code = fs.readFileSync(process.argv[1], 'utf8');
    const r = JO.obfuscate(code, {
      compact: true,
      controlFlowFlattening: true,
      controlFlowFlatteningThreshold: 0.5,
      stringArray: true,
      stringArrayRotate: true,
      stringArrayShuffle: true,
      renameGlobals: false,
      splitStrings: true,
      splitStringsChunkLength: 5,
    });
    fs.writeFileSync(process.argv[2], r.getObfuscatedCode());
    console.log(process.argv[1].split(/[\\/]/).pop() + ': ' + code.length + ' -> ' + r.getObfuscatedCode().length + ' bytes');
  `;
  execFileSync(process.execPath, ['--max-old-space-size=384', '-e', script, srcPath, outPath], {
    stdio: 'inherit',
  });
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });

// Copy all server source files, obfuscate .js ones one at a time
function copyAndObfuscate(srcDir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const outPath = path.join(outDir, entry.name);
    if (entry.isDirectory()) {
      copyAndObfuscate(srcPath, outPath);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.js') && !SKIP_OBF(entry.name)) {
        obfuscateFile(srcPath, outPath);
      } else {
        fs.copyFileSync(srcPath, outPath);
        console.log(`  copied: ${entry.name}`);
      }
    }
  }
}

copyAndObfuscate(SRC_DIR, OUT_DIR);
console.log('Server source files obfuscated into dist/server/src/');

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

const widgetBundlePath = path.join(WIDGET_OUT_DIR, 'dist', 'embed.js');
fs.mkdirSync(path.dirname(widgetBundlePath), { recursive: true });
obfuscateFile(path.join(WIDGET_SRC_DIR, 'embed.js'), widgetBundlePath);

// Create a root package.json for the dist build (Render needs this)
const distRoot = path.join(__dirname, 'dist');
fs.writeFileSync(path.join(distRoot, 'package.json'), JSON.stringify({
  name: "vidyavision-chatbot",
  private: true,
  scripts: {
    start: "npm --prefix server start",
  },
}, null, 2));

// Copy .env.example for reference
fs.copyFileSync(
  path.join(__dirname, 'server', '.env.example'),
  path.join(distRoot, 'server', '.env.example')
);

console.log('Copied server public pages to dist/server/public/');
console.log('Built widget bundle and copied assets to dist/widget/');
console.log('Created dist/package.json (root entry point)');
console.log('\nDist build complete! Deploy the dist/ folder to Render.');