// Vite injects module-relative paths so subpath deployments share the same map.
const builtPaths = typeof __WIZARD_ASSET_PATHS__ === 'undefined' ? null : __WIZARD_ASSET_PATHS__;

export function wizardAssetURL(name, baseUrl, optionsOrPaths, moduleURL = import.meta.url) {
  const options = optionsOrPaths && ['lod', 'paths', 'moduleURL'].some(key => Object.hasOwn(optionsOrPaths, key))
    ? optionsOrPaths : { paths: optionsOrPaths };
  const { lod = 'high', paths = builtPaths } = options;
  if (lod !== 'high' && lod !== 'low') throw Error(`Invalid wizard LOD: ${lod}`);
  if (baseUrl !== undefined) {
    const base = baseUrl && !baseUrl.endsWith('/') ? baseUrl + '/' : baseUrl;
    const nested = !/(?:^|\/)(high|low)\/$/.test(base) && (options.lod || /wizard-v6\/$/.test(base));
    return `${base}${nested ? lod + '/' : ''}${name}.glb`;
  }
  const path = paths?.[`${lod}/${name}`] ?? paths?.[name];
  if (path) return new URL(path, options.moduleURL ?? moduleURL).href;
  return `${import.meta.env?.BASE_URL || '/'}assets/wizard-v6/${lod}/${name}.glb`;
}
