// Run in Node, without a DOM, renderer or browser.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const base = new URL('../../public/assets/wizard-v6/', import.meta.url)
const read = file => readFileSync(new URL(file, base))
const hash = data => createHash('sha256').update(data).digest('hex')
const manifest = JSON.parse(read('manifest.json'))
const checksums = JSON.parse(read('checksums.json'))
const ext = 'EXT_meshopt_compression'
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const contracts = {
  table_carved_frame: [[13, .7425, 8.8], 'Walnut Dark_wood Wood_recess Antique_brass Brass_highlight'],
  table_felt: [[10.35, .0275, 6.5], 'Felt_emerald Thread_olive'],
  table_rune_inlay: [[5.618, .018, 5.618], 'Antique_brass Brass_highlight'],
  table_corner_plate: [[.62, .063, .62], 'Antique_brass Brass_highlight Arcane_ink'],
  orb_stand: [[1.2, .985, 1.2], 'Antique_brass Orb_jade', {Orb: 'Orb_jade'}],
  card_casket: [[1.06, .99, 1.555], 'Walnut Ivory_pages Arcane_ink Oxblood_leather Brass_highlight'],
  open_tome: [[1.3, .192, 1.8], 'Ivory_pages Arcane_ink Brass_highlight Oxblood_leather'],
  astrolabe: [[.92, 1.12, .92], 'Walnut Antique_brass Staff_crystal', {AstrolabeRings: null, AstrolabeCore: null}],
  candle: [[.78, 2.045, .78], 'Warm_wax Arcane_ink Antique_brass Flame_emissive', {Flame: 'Flame_emissive'}],
  rune_lantern: [[.5, .912, .58], 'Antique_brass Orb_jade'],
  potion_tray: [[1.26, .785, 1.26], 'Dark_wood Bottle_emerald Bottle_amethyst Bottle_amber Ivory_pages'],
  ink_quill: [[.59, 1.19, .58], 'Walnut Arcane_ink Ivory_pages Antique_brass'],
  scroll: [[1.16, .21, 1.51], 'Ivory_pages Arcane_ink Oxblood_leather Brass_highlight'],
  trick_token: [[.28, .055, .28], 'Bottle_emerald Brass_highlight Antique_brass'],
  figurine_wizard: [[.58, 1.12, .53], 'Wizard_robe Wizard_cloak_trim Ivory_resin Dark_wood Staff_crystal',
    {StaffCrystal: 'Staff_crystal'}],
  figurine_jester: [[.62, 1.06, .53], 'Jester_teal Jester_plum Jester_gold_cloth Ivory_resin Brass_highlight',
    {JesterBells: 'Brass_highlight'}],
}
const core = new Set(['table_carved_frame', 'table_felt', 'table_rune_inlay', 'orb_stand', 'card_casket'])
const names = Object.keys(contracts).map(key => 'wizard_' + key)
const paths = names.flatMap(name => ['high/', 'low/'].map(folder => folder + name + '.glb')).sort()
assert.equal(manifest.version, 6)
assert.deepEqual(manifest.lods, ['high', 'low'])
assert.deepEqual(Object.keys(manifest.assets).sort(), names.slice().sort())
assert.deepEqual(Object.keys(checksums).sort(), paths)
assert.equal(manifest.bundle_hash, hash(paths.map(p => checksums[p] + '  ' + p + '\n').join('')))
for (const lod of manifest.lods) {
  assert.deepEqual(readdirSync(new URL(lod, base)).filter(p => p.endsWith('.glb')).sort(),
    names.map(n => n + '.glb').sort())
}

function container(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
  assert.equal(bytes.readUInt32LE(4), 2)
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  const end = 20 + bytes.readUInt32LE(12)
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON')
  assert.equal(bytes.toString('ascii', end + 4, end + 8), 'BIN\0')
  assert.equal(end + 8 + bytes.readUInt32LE(end), bytes.length)
  const doc = JSON.parse(bytes.toString('utf8', 20, end))
  assert.ok(doc.extensionsUsed.includes(ext) && doc.extensionsRequired.includes(ext))
  assert.ok(!doc.cameras?.length && !doc.images?.length && !doc.textures?.length)
  assert.ok(!doc.extensionsUsed.includes('KHR_lights_punctual'))
  assert.equal(doc.buffers[0].byteLength, bytes.length - end - 8)
  assert.ok(doc.buffers.every((b, i) => !b.uri && (!i || b.extensions?.[ext]?.fallback)))
  for (const view of doc.bufferViews) {
    const stream = view.extensions?.[ext]
    assert.equal(stream?.buffer, 0)
    assert.ok(stream.byteLength > 0 && stream.byteOffset + stream.byteLength <= doc.buffers[0].byteLength)
    assert.equal(stream.byteStride * stream.count, view.byteLength)
  }
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    assert.deepEqual(Object.keys(p.attributes).sort(), ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0'])
  }
  return doc
}

function attributes(mesh) {
  const {position, normal, uv, color} = mesh.geometry.attributes
  const count = position.count
  assert.ok(count > 0 && mesh.material.vertexColors)
  for (const attr of [position, normal, uv, color]) {
    assert.equal(attr.count, count)
    assert.ok(attr.array.every(Number.isFinite))
  }
  let light = 0, dark = 1
  for (let i = 0; i < count; i++) {
    const magnitude = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
    assert.ok(Math.abs(magnitude - 1) < .015, 'invalid normal')
    for (const value of [color.getX(i), color.getY(i), color.getZ(i), uv.getX(i), uv.getY(i)]) {
      assert.ok(value >= 0 && value <= 1)
    }
    light = Math.max(light, color.getX(i))
    dark = Math.min(dark, color.getX(i))
  }
  return light - dark
}

async function validate(name, lod, [target, required, pivots = {}]) {
  const stats = manifest.assets[name][lod]
  assert.equal(stats.file, lod + '/' + name + '.glb')
  const bytes = read(stats.file)
  assert.equal(stats.bytes, bytes.length)
  assert.equal(stats.sha256, hash(bytes))
  assert.equal(stats.sha256, checksums[stats.file])
  assert.equal(stats.meshopt, true)
  const doc = container(bytes)
  assert.deepEqual(doc.nodes.map(o => o.name), stats.nodes)
  assert.deepEqual(doc.materials.map(o => o.name), stats.materials)
  assert.equal(new Set(stats.nodes).size, stats.nodes.length)
  assert.ok(stats.materials.every(m => !/\.\d+$/.test(m)))
  const {scene, cameras} = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
  assert.equal(cameras.length, 0)
  const materials = new Set(), checked = new Set()
  let triangles = 0, contrast = 0
  scene.traverse(o => {
    assert.ok(!o.isLight && !o.isCamera)
    if (!o.isMesh) return
    materials.add(o.material.name)
    const {index, attributes: {position}} = o.geometry
    assert.ok(index.count > 0 && index.count % 3 === 0 && index.array.every(i => i < position.count))
    if (['Felt_emerald', 'Ivory_pages', 'Walnut', 'Dark_wood', 'Wood_recess'].includes(o.material.name)) {
      const uv = o.geometry.attributes.uv
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
        const area = (uv.getX(a) - uv.getX(b)) * (uv.getY(a) - uv.getY(c))
          - (uv.getY(a) - uv.getY(b)) * (uv.getX(a) - uv.getX(c))
        assert.ok(area !== 0, 'degenerate microtexture UV')
      }
    }
    triangles += index.count / 3
    if (!checked.has(position)) contrast = Math.max(contrast, attributes(o))
    checked.add(position)
  })
  assert.ok(contrast > .035, 'missing baked vertex shading')
  assert.deepEqual([...materials].sort(), stats.materials.slice().sort())
  for (const mat of required.split(' ')) assert.ok(materials.has(mat), 'missing ' + mat)
  assert.equal(triangles, stats.triangles)
  const bounds = new Box3().setFromObject(scene, true)
  const dims = bounds.getSize(new Vector3()).toArray()
  const center = bounds.getCenter(new Vector3())
  assert.ok(!bounds.isEmpty() && Math.abs(bounds.min.y) < .0002)
  assert.ok(Math.hypot(center.x, center.z) < .0005)
  dims.forEach((v, i) => assert.ok(Number.isFinite(v) && Math.abs(v - target[i]) < .0007, dims.join(', ')))
  dims.forEach((v, i) => assert.ok(Math.abs(v - stats.dimensions_gltf_xyz[i]) < 1e-6))
  if (name === 'wizard_table_rune_inlay') assert.ok(bounds.max.y <= .018 && .352 + bounds.max.y < .382)
  for (const [node, material] of Object.entries(pivots)) {
    const child = scene.getObjectByName(node)
    assert.equal(child?.parent?.name, name)
    if (material) assert.ok(child.isMesh && child.material.name === material)
    if (node.startsWith('Astrolabe')) {
      assert.ok(child.position.distanceTo(new Vector3(0, .64, 0)) < .001)
      assert.ok(!new Box3().setFromObject(child, true).isEmpty())
    }
    if (node === 'Orb') {
      child.geometry.computeBoundingSphere()
      assert.ok(Math.abs(child.geometry.boundingSphere.radius - .34) < .001)
      assert.ok(child.position.distanceTo(new Vector3(0, .645, 0)) < .001)
    }
  }
  return stats
}

await MeshoptDecoder.ready
const rows = {}
let high = 0, low = 0, coreHigh = 0, coreLow = 0, highTris = 0, lowTris = 0
for (const [key, spec] of Object.entries(contracts)) {
  const name = 'wizard_' + key
  for (const lod of manifest.lods) {
    try {
      await validate(name, lod, spec)
    } catch (err) {
      throw new Error(lod + '/' + name + '.glb', {cause: err})
    }
  }
  const {high: h, low: l} = manifest.assets[name]
  const ratio = l.triangles / h.triangles
  assert.ok(ratio >= .30 && ratio <= .45, name + ' LOD ratio ' + ratio)
  rows[name] = {highBytes: h.bytes, lowBytes: l.bytes, highTris: h.triangles,
    lowTris: l.triangles, retained: (100 * ratio).toFixed(1) + '%'}
  high += h.bytes
  low += l.bytes
  highTris += h.triangles
  lowTris += l.triangles
  if (core.has(key)) {
    coreHigh += h.bytes
    coreLow += l.bytes
  }
}
console.table(rows)
console.log({high, low, highTris, lowTris, coreHigh, coreLow, totalBytes: high + low})
assert.ok(coreHigh < 450_000 && coreLow < 220_000 && high + low < 1_600_000)
console.log('PASS — 32 GLBs decoded and verified', manifest.bundle_hash)
