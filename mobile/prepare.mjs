import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const site = 'https://hichemdooor-dot.github.io/chariots-elevateurs/';
const read = path => fs.readFileSync(path, 'utf8');
const write = fs.writeFileSync;
const cap = (...args) => execFileSync(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', ...args], {stdio:'inherit'});

// Pin copies of the website's external scripts. Never load remote JS with native privileges.
const scripts = [
  ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', 'supabase.js', '90a3eea1cb439431762c31ab0a852858873aab907dbb41a37227823eb3388709', '@2.121.0'],
  ['https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js', 'tesseract.min.js', 'a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8', '@5.1.1'],
  ['https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js', 'qrcode.min.js', 'c541ef06327885a8415bca8df6071e14189b4855336def4f36db54bde8484f36'],
  ['https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'xlsx.js', 'c9506197caf809a075b6dee1da0d36fb19da7158ffe8a88e7b0c96c5d8623c99'],
  ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'sheet.js', 'cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41'],
  ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf.umd.min.js', '98ccf17aa10c20bb1301762618fcc9b6ab3a4e7f26b6071d64d0b41154df3875'],
  ['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'jspdf.plugin.autotable.min.js', '27a9c3b61843c6312b87f142d40fe77c0f0f054c9f3cdeccc4bfd5f3322859c8']
];
fs.mkdirSync('.cache', {recursive:true});
await Promise.all(scripts.map(async ([url, name, hash, version]) => {
  const file = '.cache/' + name;
  if (!fs.existsSync(file)) {
    const response = await fetch(version ? url.replace(/@\d+/,version) : url);
    if (!response.ok) throw Error(name + ': HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Unexpected download: ' + name);
    write(file, bytes);
  }
  if (createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== hash) throw Error('Check ' + file);
}));

// Rebuild only the generated web directory. Do not package SQL, admin functions or test files.
fs.rmSync('www', {recursive:true, force:true});
fs.mkdirSync('www');
for (const dir of ['css','assets','js']) fs.cpSync('../'+dir, 'www/'+dir, {recursive:true});
for (const file of fs.readdirSync('..')) {
  if (/\.(html|js|png|webmanifest)$/.test(file) && !['testxlsx.html','service-worker.js'].includes(file)) {
    fs.copyFileSync('../'+file,'www/'+file);
  }
}
for (const file of [...fs.readdirSync('www'), ...fs.readdirSync('www/js').map(f=>'js/'+f)]) {
  if (!/\.(html|js)$/.test(file)) continue;
  let src = read('www/'+file);
  for (const [url,name] of scripts) src = src.replaceAll(url, 'js/vendor/'+name);
  if (file.endsWith('.html')) {
    if (file === 'offline-fleet.html' && !src.includes('<head>')) {
      src = src.replace('<meta charset', '<head><meta charset').replace('</style>', '</style></head>');
    }
    src = src.replace(/<head\b[^>]*>/i, '$&<script src="js/android.js"></script><script src="js/refresh.js"></script><script defer data-sbi-drafts="1" src="js/drafts.js?v=1"></script>')
      .replaceAll("new URL('maintenance-config.js?emergency='+Date.now(),location.href)", "new URL('"+site+"maintenance-config.js?emergency='+Date.now())")
      .replace("location.origin+location.pathname.replace('fiche-livraison.html','digital-business-card/index.html')", "'"+site+"digital-business-card/index.html'");
  }
  if (file === 'index.html') {
    // Keep the shared form, session handlers and maintenance gate intact.
    fs.copyFileSync('login.webp', 'www/assets/android-login.webp');
    fs.copyFileSync('login.css', 'www/css/android-login.css');
    fs.copyFileSync('login.js', 'www/js/android-login.js');
    src = src.replace('</head>', '<link rel="stylesheet" href="css/android-login.css"><script defer src="js/android-login.js"></script></head>')
      .replace(/<aside class="login-welcome-side"[\s\S]*?<\/aside>/, '')
      .replace(/class="login-(?!submit-modern)[^"]+"/g, classes => classes.replaceAll('login-', 'apk-'))
      .replace('class="industrial ip-standalone"', 'class="industrial ip-standalone apk-entry"')
      .replace('<h1>Se connecter</h1>', '<h1><span>Connexion</span><span>Bienvenue sur SBI</span></h1>')
      .replace('placeholder="Email"', 'placeholder="Adresse e-mail"')
      .replace('Remember me', 'Se souvenir de moi')
      .replace('SE CONNECTER', 'Se connecter')
      .replace('</section>', '<small id="apkVersion"></small></section>');
    if (!src.includes('class="apk-page"') || !src.includes('id="apkVersion"')) throw Error('Check Android login template');
  }
  if (file === 'js/app.js') {
    src = src.replace("new URL('maintenance-config.js',location.href)", "new URL('"+site+"maintenance-config.js')")
      .replace("new URL('chariot.html',location.href)", "new URL('"+site+"chariot.html')")
      .replace("location.origin+location.pathname.replace('qr-codes.html','chariot.html')", "'"+site+"chariot.html'")
      .replace(/if\('serviceWorker' in navigator\)navigator.serviceWorker.register\([^;]+;/g,'');
  }
  if (file === 'js/app.js') {
    for (const [needle, replacement] of [
      ['verifyLicense();startSbiGlobalSync();return true', 'verifyLicense();startSbiGlobalSync();window.sbiPushStart(currentUser.id,supabaseClient);return true'],
      ['async function logout(){', 'async function logout(){await window.sbiPushStop();']
    ]) {
      if (!src.includes(needle)) throw Error('SBI session hook missing');
      src = src.replace(needle,replacement);
    }
  }
  if (file === 'js/pwa.js') src = read('updates.js');
  if (file === 'js/shell.js') src = src.replace('>Version 4.3</small>', '>Version Android</small>');
  write('www/'+file, src);
}
for (const [,name] of scripts) fs.copyFileSync('.cache/'+name, 'www/js/vendor/'+name);
write('www/js/refresh.js', read('refresh.js'));
write('www/js/android.js', read('bridge.js')+'\n'+read('push.js')+'\n'+read('health.js'));

if (!fs.existsSync('android')) cap('add', 'android');
const main = 'android/app/src/main/';
const java = main+'java/dz/benouatas/sbi/';
function patch(file, from, to) {
  const src = read(file);
  if (src.includes(to)) return;
  if (!src.includes(from)) throw Error('Unexpected Android template in ' + file);
  write(file, src.replace(from, to));
}
patch('android/variables.gradle','minSdkVersion = 24','minSdkVersion = 26');
const gradle = 'android/app/build.gradle';
const {version, androidVersionCode} = JSON.parse(read('package.json'));
if (!/^\d+\.\d+\.\d+$/.test(version) || !Number.isSafeInteger(androidVersionCode) || androidVersionCode < 2) throw Error('Invalid Android version');
const updated = read(gradle).replace(/versionCode \d+/, 'versionCode '+androidVersionCode)
  .replace(/versionName "[^"]+"(?:\s+applicationIdSuffix "\.preview")?/, 'versionName "'+version+'-preview"\n        applicationIdSuffix ".preview"');
if (!updated.includes('versionCode '+androidVersionCode) || !updated.includes('applicationIdSuffix ".preview"')) throw Error('Unexpected version configuration');
write(gradle, updated);
patch(main+'AndroidManifest.xml','android:allowBackup="true"', 'android:allowBackup="false" android:usesCleartextTraffic="false"');
patch(main+'AndroidManifest.xml','android:name=".MainActivity"', 'android:name=".MainActivity" android:screenOrientation="portrait" android:windowSoftInputMode="adjustResize"');
patch(main+'AndroidManifest.xml','<!-- Permissions -->',`<uses-permission android:name="android.permission.CAMERA"/>
    <uses-feature android:name="android.hardware.camera" android:required="false"/>
    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false"/>`);
patch(main+'AndroidManifest.xml','</application>',`    <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />
<service android:name=".SbiMessagingService" android:exported="false">
        <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
    </service>
    <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false"/>
    </application>`);
patch(java+'MainActivity.java', 'extends BridgeActivity {}', `extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(SbiDocuments.class);
        registerPlugin(SbiPush.class);
        super.onCreate(state);
    }
}`);
patch(java+'MainActivity.java', '        super.onCreate(state);', `        registerPlugin(SbiWeb.class);
        String web = SbiWeb.start(this);
        if (web != null) bridgeBuilder.setServerPath(new com.getcapacitor.ServerPath(
            com.getcapacitor.ServerPath.PathType.BASE_PATH, web));
        super.onCreate(state);`);
for (const file of ['SbiWeb.java','WebBundle.java']) fs.copyFileSync(file,java+file);
fs.copyFileSync('SbiDocuments.java',java+'SbiDocuments.java');

// Render the repository icon, leaving room for adaptive launcher masks.
const svg = read('../assets/sbi-pwa-icon.svg').replace('font-family="Arial,sans-serif"', 'font-family="Arial,Liberation Sans,DejaVu Sans"');
const icon = (size, inset=0) => new Resvg(svg.replace('0 0 512 512',[-inset,-inset,512+2*inset,512+2*inset].join(' ')), {
  fitTo:{mode:'width',value:size}, background:'#0b2940'
}).render().asPng();
const res = main+'res/';
for (const [density,scale] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})) {
  const out = res+'mipmap-'+density+'/ic_launcher';
  for (const suffix of ['', '_round']) write(out+suffix+'.png', icon(48*scale));
  write(out+'_foreground.png', icon(108*scale,90));
}
for (const dir of fs.readdirSync(res).filter(d=>d.startsWith('drawable'))) {
  // Remove the generated template's density-specific Capacitor logo.
  fs.rmSync(res+dir+'/splash.png',{force:true});
}
patch(res+'values/ic_launcher_background.xml','#FFFFFF','#0b2940');
patch(res+'values/styles.xml','<item name="android:background">@drawable/splash</item>',
  `<item name="windowSplashScreenBackground">#0b2940</item>
        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>`);
cap('sync','android');

// Use the Android client configuration only. Never package sender credentials.
const clientFile = 'android/app/google-services.json';
if (process.env.SBI_FIREBASE_ANDROID_JSON) write('google-services.json',process.env.SBI_FIREBASE_ANDROID_JSON);
if (fs.existsSync('google-services.json')) {
  const config = JSON.parse(read('google-services.json'));
  if (!config.client?.some(c => c.client_info?.android_client_info?.package_name === 'dz.benouatas.sbi.preview')
      || config.private_key) throw Error('Wrong Firebase Android client');
  fs.copyFileSync('google-services.json',clientFile);
} else {
  fs.rmSync(clientFile,{force:true});
  if (process.env.GITHUB_REF_TYPE === 'tag') throw Error('Firebase client required for release');
}
patch(gradle, 'dependencies {', `dependencies {
    implementation 'com.google.firebase:firebase-messaging:24.1.2'`);
for (const file of ['SbiPush.java','SbiMessagingService.java']) fs.copyFileSync(file,java+file);

// Native or pinned library changes require a fresh APK. Ignore CI version bumps.
const runtime = createHash('sha256');
for (const file of [...fs.readdirSync('.').filter(f=>f.endsWith('.java') || f.startsWith('capacitor.config.')),
    'prepare.mjs', 'package-lock.json', '../assets/sbi-pwa-icon.svg',
    ...fs.readdirSync('www/js/vendor',{recursive:true}).map(f=>'www/js/vendor/'+f)].sort()) {
  if (fs.statSync(file).isFile()) runtime.update(file).update(createHash('sha256').update(fs.readFileSync(file)).digest());
}
if (fs.existsSync(clientFile)) runtime.update(fs.readFileSync(clientFile));
write(main+'assets/sbi-runtime', runtime.digest('hex'));
