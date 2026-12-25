import { join } from 'node:path';
export const venvPython = (root) => join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
