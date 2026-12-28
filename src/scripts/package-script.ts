import {join} from 'path';
import {platform, tmpdir} from 'os';
import {execSync} from 'child_process';
import {copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'fs';

const isMacOS: boolean = platform() === 'darwin';
const bundleFile: string = join('build', 'index.js');
const appName: string = isMacOS ? 'google-workspace' : 'google-workspace.exe';
const outputFile: string = join('dist', appName);

const targets: string = isMacOS
    // ? 'node26-macos-arm64,node26-win-x64'
    ? 'node26-macos-arm64'
    : 'node26-win-x64';

console.log('Step 1: Building TypeScript...');
execSync('npm run build', {stdio: 'inherit'});

console.log('\nStep 2: Bundling with ncc...');
execSync('npm run bundle', {stdio: 'inherit'});

// the packaged app can't start with import.meta in the bundle
const bundle: string = readFileSync(bundleFile, 'utf8').replace(/import\.meta\.resolve\(/g, 'require.resolve(');
if (bundle.includes('import.meta')) throw new Error(`${bundleFile} still has import.meta, so the packaged app would not start`);
writeFileSync(bundleFile, bundle);

console.log('\nStep 3: Creating executable with pkg...');
// pkg runs in a temp folder without node_modules. the bundle already has all the code, and pkg would add node_modules once more.
// on the Mac the project is on a network drive, and pkg also damages the app when it writes there directly
const tempFolder: string = mkdtempSync(join(tmpdir(), 'google-workspace-'));
cpSync('build', join(tempFolder, 'build'), {recursive: true});
copyFileSync('package.json', join(tempFolder, 'package.json'));
execSync(`pkg . --target ${targets} --output ${appName}`, {stdio: 'inherit', cwd: tempFolder});
copyFileSync(join(tempFolder, appName), outputFile);
rmSync(tempFolder, {recursive: true});

console.log(`\n✓ Package created successfully in ${outputFile}`);
