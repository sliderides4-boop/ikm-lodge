import fs from 'node:fs';
const base='android/app/src/main';
const manifest=base+'/AndroidManifest.xml';
let xml=fs.readFileSync(manifest,'utf8');
// Private financial guest records are not eligible for Android auto-backup.
xml=xml.replace(/android:allowBackup="[^"]*"/,'android:allowBackup="false"');
xml=xml.replace('<application','<application android:usesCleartextTraffic="false"');
xml=xml.replace(/android:icon="@mipmap\/ic_launcher"/,'android:icon="@drawable/lodge_icon"').replace(/android:roundIcon="@mipmap\/ic_launcher_round"/,'android:roundIcon="@drawable/lodge_icon"');
fs.writeFileSync(manifest,xml);
fs.mkdirSync(base+'/res/drawable',{recursive:true});
fs.writeFileSync(base+'/res/drawable/lodge_icon.xml','<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="#111D36" android:pathData="M0,0h108v108h-108z"/><path android:fillColor="#80B5FF" android:pathData="M29,32h50v50h-50zM23,82h62v5h-62zM36,25h36v7h-36z"/><path android:fillColor="#111D36" android:pathData="M37,39h9v9h-9zM50,39h9v9h-9zM63,39h9v9h-9zM37,53h9v9h-9zM50,53h9v9h-9zM63,53h9v9h-9zM49,68h11v14h-11z"/></vector>');
const gradle='android/app/build.gradle';
let g=fs.readFileSync(gradle,'utf8').replace(/versionCode\s+1\b/,'versionCode 2').replace(/versionName\s+"1\.0"/,'versionName "0.2.1-connected-pilot"');
fs.writeFileSync(gradle,g);
