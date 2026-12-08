import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Run the scene modules against the same three.js file the browser loads.
const page = new URL('../index.html', import.meta.url);
const html = readFileSync(page, 'utf8');
const importMap = html.match(/<script type="importmap">\s*([\s\S]*?)<\/script>/);
assert.ok(importMap, 'index.html must contain the browser import map');
const { imports } = JSON.parse(importMap[1]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = Object.hasOwn(imports, specifier) ? new URL(imports[specifier], page).href : specifier;
    return nextResolve(resolved, context);
  },
});
