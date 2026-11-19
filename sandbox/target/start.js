// Downloads the student's code (if CODE_URL is set) and runs it.
// Otherwise runs the built-in sample target (app.js).
import { writeFile } from 'node:fs/promises';

const CODE_URL = process.env.CODE_URL || '';
const MAX_BYTES = 200 * 1024; // 200 KB limit for student code

if (CODE_URL) {
  const res = await fetch(CODE_URL, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    console.error(`Could not download student code: ${res.status}`);
    process.exit(1);
  }
  const code = await res.text();
  if (code.length > MAX_BYTES) {
    console.error('Student code is too large');
    process.exit(1);
  }
  await writeFile('/app/student/app.js', code);
  console.log('Running student code');
  await import('/app/student/app.js');
} else {
  console.log('Running built-in sample target');
  await import('./app.js');
}