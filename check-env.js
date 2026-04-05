import { execSync } from 'child_process';
try {
  console.log('Java:', execSync('java -version 2>&1').toString());
} catch (e) {
  console.log('Java not found');
}
try {
  console.log('Android:', execSync('ls -la /opt/android-sdk || echo "no sdk"').toString());
} catch (e) {
  console.log('Android SDK not found');
}
