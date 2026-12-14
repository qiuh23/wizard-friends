import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import postcss from 'postcss';
const cssFiles = dir => fs.readdirSync(new URL('../' + dir, import.meta.url)).filter(file => file.endsWith('.css'));
const files = cssFiles('src/styles/').map(file => 'src/styles/' + file);
const roots = new Map(files.map(f => [f, postcss.parse(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'))]));
const theme = roots.get('src/styles/tokens.css'), tokens = new Map();
theme.walkDecls(d => {
    if (d.parent.selector === ':root' && d.parent.parent.type === 'root')
        tokens.set(d.prop, d.value);
});
const stage5 = JSON.parse(fs.readFileSync(new URL('fixtures/stage5-art-updates.json', import.meta.url), 'utf8'));
const design = JSON.parse(fs.readFileSync(new URL('../.impeccable/design.json', import.meta.url), 'utf8'));
const designDoc = fs.readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8');
const art = JSON.parse(fs.readFileSync(new URL('fixtures/stage4-art-preservation.json', import.meta.url), 'utf8'));
const artUpdate = row => stage5.find(update => ['file', 'context', 'property', 'nth', 'value'].every(key => update[key] === row[key]));
function context(n) {
    const a = [];
    for (let p = n.parent; p; p = p.parent) {
        if (p.type === 'rule')
            a.unshift(p.selector);
        if (p.type === 'atrule')
            a.unshift('@' + p.name + ' ' + p.params);
    }
    return a.join(' | ');
}

function originalValue(v) {
    return v?.replace(/var\((--(?:art-[\w-]+|effect-[\w-]+|glow-candle|cream|card-paper))\)/g, (_, name) => tokens.get(name) ?? _);
}
const lookup = new Map();
for (const [file, ast] of roots) {
    const ord = new Map();
    ast.walkDecls(d => {
        const ctx = context(d), key = ctx + '|' + d.prop, nth = ord.get(key) || 0;
        ord.set(key, nth + 1);
        lookup.set([file, ctx, d.prop, nth].join('\n'), d.value);
    });
}
const read = (file, selector, property) => {
    let result;
    roots.get(file).walkRules(r => {
        if (r.selectors.includes(selector))
            r.walkDecls(property, d => result = d.value);
    });
    return result;
};
test('loads the six stylesheets in order and limits important overrides to accessibility and state', () => {
    assert.deepEqual(cssFiles('src/'), []);
    assert.deepEqual(cssFiles('src/ui/'), []);
    const imports = ['tokens', 'base', 'entry-lobby', 'table-stage', 'hand-actions', 'overlays'].map(name => './styles/' + name + '.css');
    const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
    assert.deepEqual([...main.matchAll(/^import '([^']+\.css)';/gm)].map(([, path]) => path), imports);
    assert.deepEqual([...files].sort(), imports.map(path => path.replace('./', 'src/')).sort());
    assert.doesNotMatch(fs.readFileSync(new URL('../src/ui/root.tsx', import.meta.url), 'utf8'), /import .*\.css/);
    let overrides = 0;
    for (const [file, ast] of roots) {
        ast.walkAtRules('layer', () => assert.fail('Component selectors must remain unlayered'));
        ast.walkDecls(d => {
            if (!d.important) return;
            overrides++;
            assert.equal(file, 'src/styles/base.css');
            assert.match(context(d), /prefers-reduced-motion|\[hidden\]|\[data-paused="true"\]/);
            assert.equal(d.next()?.type, 'comment');
            assert.equal(d.next().source.start.line, d.source.start.line);
        });
    }
    assert.ok(overrides <= 4, `Found ${overrides} !important declarations`);
});
test('preserves artwork and tracks the approved felt, fallback glow and compact table HUD', () => {
    for (const row of art) {
        const update = artUpdate(row);
        const current = lookup.get([row.file, update?.stage5Context || row.context, row.property, row.nth].join('\n'));
        const value = update?.stage5Value || row.value;
        // Keep the historical artwork values for deleted selectors and overwritten declarations.
        if (row.retired === 'selector') assert.equal(current, undefined, JSON.stringify(row));
        else if (row.retired === 'overwritten') assert.notEqual(originalValue(current), value, JSON.stringify(row));
        else assert.equal(originalValue(current), value, JSON.stringify(row));
    }
});
test('semantic UI roles have one canonical definition, independent of raw color count', () => {
    for (const [name, value] of Object.entries({
        '--ui-text': '#f5efe2', '--ui-text-muted': '#a8b2aa',
        '--ui-surface': 'rgba(14, 20, 18, .90)', '--ui-control': 'rgba(23, 34, 30, .88)',
        '--ui-control-hover': '#22332d', '--ui-control-active': '#2b4038',
        '--ui-border': 'rgba(216, 186, 128, .24)', '--ui-control-border': 'rgba(216, 186, 128, .34)',
        '--gold': '#e6c486', '--gold-bright': '#f5dfaf', '--gold-ink': '#221b10', '--gold-edge': '#8a6d3b',
        '--accent': '#c8aef0', '--table-selection': '#a9d6ce', '--score-plus': '#7ccba0', '--score-minus': '#e08272',
        '--ui-hud-surface': 'rgba(12, 18, 16, .78)', '--ui-hud-chip': 'rgba(12, 18, 16, .84)',
        '--ui-toolbar-idle': 'rgba(14, 20, 18, .44)', '--ui-toolbar-idle-border': 'rgba(216, 186, 128, .18)',
        '--ui-focus': '#fff4b8', '--table-panel': 'var(--ui-surface)', '--table-brass': 'var(--gold)', '--table-parchment': '#f3ead6'
    }))
        assert.equal(tokens.get(name), value);
    for (const [file, ast] of roots)
        ast.walkDecls(d => {
            if (/^--(?:ui-text|ui-text-muted|ui-surface|ui-control|ui-border|ui-control-border|gold|gold-ink|ui-focus)$/.test(d.prop))
                assert.equal(file + ' ' + d.parent.selector, 'src/styles/tokens.css :root');
        });
    assert.equal(read('src/styles/entry-lobby.css', '.menu-options .menu-tile:hover:not(:disabled)', 'background'), 'var(--ui-control-hover)');
    assert.equal(read('src/styles/entry-lobby.css', '.menu-options .menu-tile:disabled', 'color'), 'var(--ui-text-muted)');
});
test('responsive surfaces avoid blur and always provide adjacent vh fallbacks', () => {
    for (const [file, ast] of roots) {
        ast.walkAtRules('media', r => assert.doesNotMatch(r.params, /\b(580|850|851|540|541)px/, file));
        ast.walkDecls(d => {
            assert.doesNotMatch(d.prop, /backdrop-filter$/, file);
            if (!d.value.includes('dvh')) return;
            const where = file + ':' + d.source.start.line;
            assert.equal(d.prev()?.prop, d.prop, where);
            assert.equal(d.prev()?.value, d.value.replaceAll('dvh', 'vh'), where);
        });
    }
});

test('UI type uses approved scales with exact compact badge sizes', () => {
    const compactSizes = ['.prediction i', '.north-badge',
        'body[data-screen="game"] .seat-details .avatar :is(.dealer-badge, .lead-badge, .bid-state-mark)'];
    for (const selector of compactSizes)
        assert.equal(read('src/styles/table-stage.css', selector, 'font-size'), 'var(--font-size-11)', selector);
    for (const n of [11, 12, 13, 14, 16, 18, 20, 24, 32])
        assert.equal(tokens.get(`--font-size-${n}`), `${n}px`);
    for (const [file, ast] of roots)
        ast.walkDecls(d => {
            if (d.prop.startsWith('--') || d.value === '0' || d.value === 'inherit')
                return;
            const scale = /^var\(--font-size-(?:11|12|13|14|16|18|20|24|32)\)$/;
            if (d.prop === 'font-size')
                assert.match(d.value, scale, file + ' ' + d.value);
            if (d.prop === 'font' && d.parent.type === 'rule')
                assert.match(d.value, /var\(--font-size-(?:11|12|13|14|16|18|20|24|32)\)/, file + ' ' + d.value);
            if (d.prop === 'font-weight' && /^\d+$/.test(d.value))
                assert.ok([400, 500, 600, 700, 800].includes(+d.value));
        });
});
test('UI shadows are elevations or explicit exact-valued art effects', () => {
    assert.equal(tokens.get('--shadow-1'), '0 2px 8px rgba(0, 0, 0, .18)');
    assert.equal(tokens.get('--shadow-2'), '0 8px 24px rgba(0, 0, 0, .28)');
    assert.equal(tokens.get('--shadow-3'), '0 18px 54px rgba(0, 0, 0, .42)');
    const exactNewEffects = new Map([
        ['src/styles/base.css|.lobby-return-header .lobby-return-button', 'var(--shadow-1), inset 0 1px 0 rgba(255, 240, 203, .12)'],
        ['src/styles/hand-actions.css|body[data-screen="game"] :is(.hand-section, .action-panel)[data-your-turn="true"]', 'inset 0 0 0 1px var(--gold)'],
        ['src/styles/hand-actions.css|@keyframes your-turn-arrival | 0%, 100%', 'inset 0 0 0 1px var(--gold)'],
        ['src/styles/hand-actions.css|@keyframes your-turn-arrival | 35%', 'inset 0 0 0 1px var(--gold), 0 0 16px color-mix(in srgb, var(--gold) 24%, transparent)'],
    ]);
    for (const row of art) {
        if (row.reason === 'compact table HUD' && row.property === 'box-shadow')
            exactNewEffects.set(row.file + '|' + row.context, row.value);
    }
    for (const [file, ast] of roots)
        ast.walkDecls('box-shadow', d => {
            const exact = exactNewEffects.get(file + '|' + context(d));
            if (exact) assert.equal(originalValue(d.value), exact);
            assert.match(d.value, /^(?:none|var\(--(?:shadow-|ui-shadow|effect-|glow-candle)[^)]*\))$/, file + ' ' + d.value);
        });
});
test('keyboard focus and tokens agree across CSS, DESIGN.md and Impeccable', () => {
    const {outline, outlineOffset, width, offset} = design.extensions.focus;
    const { typography, components } = design.extensions.frontmatter;
    assert.deepEqual([width, offset], ['3px', '3px']);
    assert.deepEqual([typography.body.fontSize, typography.body.lineHeight], ['14px', 1.5]);
    assert.deepEqual([typography.title.fontSize, typography.title.fontWeight], ['24px', 700]);
    assert.equal(components['button-primary'].padding, '10px 18px');
    assert.equal(outline, '3px solid var(--ui-focus)');
    assert.equal(outlineOffset, '3px');
    assert.equal(read('src/styles/base.css', ':focus-visible', 'outline'), outline);
    assert.equal(read('src/styles/base.css', ':focus-visible', 'outline-offset'), outlineOffset);
    assert.deepEqual(design.extensions.frontmatter.focus, design.extensions.focus);
    assert.match(designDoc, /focus:\n  outline: 3px solid var\(--ui-focus\)\n  outlineOffset: 3px/);
    assert.match(designDoc, /焦点轮廓为 `3px solid var\(--ui-focus\)`，outline-offset 为 `3px`/);

    const tokenTable = designDoc.split('## Tokens')[1].split('###')[0];
    const markdown = Object.fromEntries([...tokenTable.matchAll(/^\| `(--[^`]+)` \| `([^`]+)` \|$/gm)].map(([,name,value])=>[name,value]));
    assert.deepEqual(markdown, Object.fromEntries(tokens));
    assert.deepEqual(design.extensions.tokens, Object.fromEntries(tokens));
    const frontmatter = designDoc.match(/\ncolors:\n([\s\S]*?)\ntypography:/)[1];
    const palette = Object.fromEntries([...frontmatter.matchAll(/^  (\w+): '([^']+)'$/gm)].map(([, name, value]) => [name, value]));
    assert.deepEqual(palette, design.extensions.frontmatter.colors);
    const colors = designDoc.split('## Colors')[1].split('## Typography')[0];
    const colorRows = [...colors.matchAll(/^\| [^|]+ \| `(--[^`]+)` \| `([^`]+)` \|$/gm)];
    assert.deepEqual(colorRows.map(([, , value]) => value), Object.values(palette));
    for (const [, name, value] of colorRows) assert.equal(tokens.get(name), value);
    assert.equal(tokens.get('--effect-home-title'), '0 4px 24px #0006');
    const tokenPath = 'src/styles/tokens.css';
    assert.equal(design.extensions.source.path, tokenPath);
    assert.ok(designDoc.includes(`\`${tokenPath}\``));
    for (const [file, ast] of roots) {
        if (file === tokenPath) continue;
        ast.walkDecls(d => assert.ok(!tokens.has(d.prop), `${file} redefines ${d.prop}`));
    }
    const motion = {};
    theme.walkAtRules('media', rule => {
        if (rule.params !== '(prefers-reduced-motion: reduce)') return;
        assert.equal(rule.first.selector, ':root');
        rule.first.walkDecls(d => motion[d.prop] = d.value);
    });
    assert.deepEqual(motion, { '--duration-1': '0ms', '--duration-2': '0ms', '--duration-3': '0ms' });
    assert.deepEqual(['--gold', '--art-family-sage', '--cream', '--art-family-jade'].map(name => tokens.get(name)),
        ['#e6c486', '#9acbaf', '#fff0cb', '#4e8a7c']);
    assert.equal(tokens.get('--ui-paper'), '#0e1412');
    assert.equal(tokens.get('--radius-circle'), '50%');
    assert.equal(tokens.get('--radius-pill'), '999px');
    assert.equal(design.extensions.frontmatter.rounded.pill, '999px');
    assert.match(designDoc, /  pill: 999px/);
    const weights = [400, 500, 600, 700, 800];
    assert.deepEqual(design.extensions.frontmatter.typography.weights, weights);
    assert.match(designDoc, /  weights: \[400, 500, 600, 700, 800\]/);
    for (const weight of weights) assert.equal(tokens.get(`--font-weight-${weight}`), String(weight));

    for (const [, ast] of roots)
        ast.walkDecls(d => {
            if (/:focus-visible/.test(d.parent.selector || '') && d.prop === 'outline')
                assert.equal(d.value, outline);
            if (/:focus-visible/.test(d.parent.selector || '') && d.prop === 'outline-offset')
                assert.equal(d.value, outlineOffset);
            if (d.prop === 'border-radius') assert.notEqual(d.value, '999px');
        });
    const winner = 'body[data-screen="game"][data-table-layout] .table .played-cards .played.winner .card';
    assert.equal(read('src/styles/table-stage.css', winner, 'outline'), '2px solid var(--gold)');
    assert.equal(read('src/styles/table-stage.css', winner, 'box-shadow'), 'var(--effect-played-winner-gold)');
});
test('touch controls and hand CSS have 44px floors, choice glyphs keep their original size', () => {
    assert.equal(tokens.get('--ui-touch-size'), '44px');
    for (const dimension of ['min-width', 'min-height'])
        assert.equal(read('src/styles/overlays.css', '#table-menu-panel .table-menu-header > #close-table-menu', dimension), 'var(--ui-touch-size)');
    const decision = 'body[data-game-theme="wizard"][data-screen="game"] .action-panel.your-action button';
    for (const dimension of ['min-width', 'min-height'])
        assert.equal(read('src/styles/hand-actions.css', decision, dimension), 'var(--ui-touch-size)');
    const difficulty = '.lobby-content .bot-controls #bot-difficulty';
    assert.equal(read('src/styles/entry-lobby.css', difficulty, 'padding-inline'), 'var(--space-3)');
    assert.equal(read('src/styles/entry-lobby.css', '.lobby-content .bot-controls select', 'background-image'), undefined);
    assert.equal(read('src/styles/entry-lobby.css', '.lobby-content .bot-controls :is(select,button)', 'min-height'), '46px');
    assert.equal(read('src/styles/base.css', '.check input', 'width'), '17px');
    assert.equal(read('src/styles/entry-lobby.css', '.rule-choices input', 'width'), '18px');
    const hand = 'body[data-screen="game"] .hand .card';
    assert.equal(read('src/styles/hand-actions.css', hand, 'width'), 'max(var(--ui-touch-size), var(--hand-card-width))');
    assert.equal(read('src/styles/hand-actions.css', hand, 'height'), 'calc(max(var(--ui-touch-size), var(--hand-card-width)) * 1.5)');
    let labels = false;
    roots.get('src/styles/base.css').walkRules(r => {
        if (r.selector.includes('label:has(input[type="radio"])'))
            labels = r.nodes.some(d => d.prop === 'min-height' && d.value === 'var(--ui-touch-size)');
    });
    assert(labels);
});
test('literal UI color declarations match the artwork and approved compact HUD', () => {
    for (const [key, value] of lookup) {
        const [file, ctx, property] = key.split('\n');
        if (property.startsWith('--') || !/^(?:color|background(?:-color)?|border(?:-[\w-]+)?|outline(?:-color)?|text-shadow|scrollbar-color|accent-color|fill|stroke)$/.test(property) || !/#[\da-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/i.test(value) || /gradient\(|url\(/.test(value))
            continue;
        assert.fail(`Unclassified literal UI color: ${file} ${ctx} ${property}: ${value}`);
    }
    for (const [, ast] of roots)
        ast.walkDecls('scrollbar-color', d => assert.match(d.value, /^var\(--ui-control-border\) (?:var\(--ui-surface\)|transparent)$/));
    assert.equal(read('src/styles/table-stage.css', '.round-score-bubble', 'color'), 'var(--score-plus)');
    assert.equal(read('src/styles/table-stage.css', '.round-score-bubble.score-loss', 'color'), 'var(--score-minus)');
    for (const name of ['--effect-cinematic-player-active-6', '--effect-table-ui-own-status-active-49', '--effect-table-polish-effect-43', '--effect-table-polish-effect-44']) {
        assert.match(tokens.get(name), /var\(--gold\)/);
        assert.doesNotMatch(tokens.get(name), /#[\da-f]+/i);
    }
    assert.equal(read('src/styles/table-stage.css', '.card', 'border-radius'), 'var(--radius-sm)');
});
