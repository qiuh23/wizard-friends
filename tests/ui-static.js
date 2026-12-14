import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const compiled = buildSync({
  stdin: { contents: `export * from './src/ui/entry.tsx';
    export * from './src/ui/scores.tsx';
    export * from './src/ui/settlement.tsx';`, resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, jsx: 'automatic',
  define: { 'import.meta.url': JSON.stringify(new URL('../src/card-art.js', import.meta.url).href) },
}).outputFiles[0].text;
const components = { exports: {} };
runInNewContext(compiled, { module: components, require: createRequire(import.meta.url), URL });
export const { HomeScreen, JoinRoomModal, LobbyScreen, LobbyStart, RuleSetup, Scores, Settlement, FinishedShell } = components.exports;
export const render = (Component, model) => renderToStaticMarkup(createElement(Component, { model }));
