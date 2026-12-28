import {join} from 'path';
import {platform, tmpdir} from 'os';
import {execSync} from 'child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'fs';

const isMacOS: boolean = platform() === 'darwin';
const bundleFile: string = join('build', 'index.js');
const outputFile: string = join('dist', 'google-workspace');

const targets: string = isMacOS
    // ? 'node26-macos-arm64,node26-win-x64'
    ? 'node26-macos-arm64'
    : 'node26-win-x64';

console.log('Step 1: Building TypeScript...');
execSync('npm run build', {stdio: 'inherit'});

console.log('\nStep 2: Bundling with ncc...');
execSync('npm run bundle', {stdio: 'inherit'});

// unpdf uses import.meta.resolve, and with it in the bundle the packaged app can't start
const bundle: string = readFileSync(bundleFile, 'utf8').replace(/import\.meta\.resolve\(/g, 'require.resolve(');
if (bundle.includes('import.meta')) throw new Error(`${bundleFile} still has import.meta, so the packaged app would not start`);
writeFileSync(bundleFile, bundle);

console.log('\nStep 3: Creating executable with pkg...');
if (isMacOS) {
    // on the Mac the project is on a network drive, and pkg damages the app when it writes there directly
    const tempFolder: string = mkdtempSync(join(tmpdir(), 'google-workspace-'));
    const tempFile: string = join(tempFolder, 'google-workspace');
    execSync(`pkg . --target ${targets} --output "${tempFile}"`, {stdio: 'inherit'});
    copyFileSync(tempFile, outputFile);
    rmSync(tempFolder, {recursive: true});
} else {
    execSync(`pkg . --target ${targets} --output ${outputFile}`, {stdio: 'inherit'});
}

console.log(`\n✓ Package created successfully in ${outputFile}`);
