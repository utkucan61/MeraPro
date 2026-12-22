import fs from 'node:fs';
import path from 'node:path';

/**
 * Configures the freshly generated Capacitor Android project inside GitHub Actions:
 * 1. Injects GPS + ACCESS_NETWORK_STATE permissions & networkSecurityConfig (system + user CA trust for AdGuard/VPN)
 * 2. Sets strictly increasing versionCode + clean versionName
 * 3. Configures release signingConfigs using environment variables
 * 4. Sets dark ocean launcher background color
 */

const root = process.cwd();
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const buildGradlePath = path.join(root, 'android', 'app', 'build.gradle');
const colorsPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'ic_launcher_background.xml');
const xmlDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
const netSecPath = path.join(xmlDir, 'network_security_config.xml');

// 1. Write network_security_config.xml trusting system + user CAs (fixes HTTPS filtering / AdGuard / VPN on Android)
fs.mkdirSync(xmlDir, { recursive: true });
const netSecXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;
fs.writeFileSync(netSecPath, netSecXml, 'utf8');
console.log('[configure-android] Wrote network_security_config.xml (system + user CA trust).');

// 2. AndroidManifest.xml permissions + networkSecurityConfig attribute
let manifest = fs.readFileSync(manifestPath, 'utf8');
const permsToAdd = [
  '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
];

for (const perm of permsToAdd) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      `<uses-permission android:name="android.permission.INTERNET" />\n    ${perm}`
    );
  }
}

if (!manifest.includes('android:networkSecurityConfig')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('[configure-android] Updated AndroidManifest.xml permissions & networkSecurityConfig.');

// 3. build.gradle versionCode, versionName, and release signingConfigs
const runNum = Number(process.env.GITHUB_RUN_NUMBER || '1');
const versionCode = Math.max(1, runNum);
const versionName = `1.0.${versionCode}`;

let gradle = fs.readFileSync(buildGradlePath, 'utf8');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);

if (!gradle.includes('signingConfigs')) {
  const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("KEYSTORE_PATH")
            if (ksPath != null && file(ksPath).exists()) {
                storeFile file(ksPath)
                storePassword System.getenv("KEYSTORE_PASSWORD") ?: "merapro2026"
                keyAlias System.getenv("KEY_ALIAS") ?: "merapro"
                keyPassword System.getenv("KEY_PASSWORD") ?: "merapro2026"
            }
        }
    }
    buildTypes {`;
  gradle = gradle.replace(/^\s*buildTypes\s*\{/m, signingBlock);
}

if (!gradle.includes('signingConfig signingConfigs.release')) {
  gradle = gradle.replace(
    /release\s*\{([\s\S]*?)minifyEnabled\s+false/,
    `release {$1minifyEnabled false\n            signingConfig signingConfigs.release`
  );
}

if (!gradle.includes('signingConfig signingConfigs.release')) {
  throw new Error('[configure-android] Failed to inject signingConfig into android/app/build.gradle!');
}

fs.writeFileSync(buildGradlePath, gradle, 'utf8');
console.log(`[configure-android] Configured build.gradle (v${versionName}, code ${versionCode}, release signing).`);

// 4. Adaptive icon background color matching MeraPro dark ocean theme
if (fs.existsSync(colorsPath)) {
  const bgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#071426</color>
</resources>
`;
  fs.writeFileSync(colorsPath, bgXml, 'utf8');
  console.log('[configure-android] Updated ic_launcher_background.xml.');
}
