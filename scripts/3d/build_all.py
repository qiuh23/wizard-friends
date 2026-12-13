"""From repository root: blender -b --python-exit-code 1 --python scripts/3d/build_all.py"""
import sys
sys.dont_write_bytecode = True
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import json, struct, hashlib
from common import *
from pack import compact
import table_stage, hero_props, ambient_props, figurines

EXT = 'EXT_meshopt_compression'

def inspect(path,target):
    data = path.read_bytes()
    size = struct.unpack_from('<I',data,12)[0]
    doc = json.loads(data[20:20+size])
    assert EXT in doc['extensionsRequired'] and not doc.get('images')
    count = sum(doc['accessors'][p['indices']]['count']//3
                for mesh in doc['meshes'] for p in mesh['primitives'])
    # Compact updates POSITION bounds after quantization. Each part is
    # translation-only beneath the identity root, so union its local bounds.
    limits = []
    for node in doc['nodes']:
        if 'mesh' not in node:
            continue
        offset = V(node.get('translation',(0,0,0)))
        for primitive in doc['meshes'][node['mesh']]['primitives']:
            position = doc['accessors'][primitive['attributes']['POSITION']]
            limits.extend(offset+V(position[key]) for key in ('min','max'))
    dims = [max(v[i] for v in limits)-min(v[i] for v in limits) for i in range(3)]
    assert all(abs(a-b)<.0007 for a,b in zip(dims,target))
    return dict(file=path.relative_to(OUT).as_posix(),bytes=len(data),
                sha256=hashlib.sha256(data).hexdigest(),triangles=count,
                dimensions_gltf_xyz=dims,nodes=[n['name'] for n in doc['nodes']],
                materials=[m['name'] for m in doc['materials']],meshopt=True)

def master(filename,assets,manifest):
    from io_scene_gltf2.io.exp import meshopt
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = "NONE"
    for lod in manifest['lods']:
        for i,(short,(dims,build)) in enumerate(assets.items()):
            name = 'wizard_'+short
            collection = bpy.data.collections.new(lod+'/'+name)
            bpy.context.scene.collection.children.link(collection)
            model = Sculpt(lod=='low')
            build(model)
            root = model.finish(name,dims,collection)
            bpy.ops.object.select_all(action='DESELECT')
            for ob in collection.objects:
                ob.select_set(True)
            path = OUT/lod/(name+'.glb')
            # EXP shares an exponent across XYZ. Long horizontal rails and
            # very shallow relief need more mantissa bits than the small props.
            meshopt.EXP_FILTER_BITS = {
                'table_carved_frame': 18, 'table_felt': 17, 'table_rune_inlay': 20,
            }.get(short,15)
            bpy.ops.export_scene.gltf(
                filepath=str(path),export_format='GLB',use_selection=True,
                export_meshopt_compression_enable=True,export_meshopt_extension=EXT,
                export_yup=True,export_cameras=False,export_lights=False,
                export_vertex_color='ACTIVE',export_all_vertex_colors=False,
                export_shared_accessors=True,export_texcoords=True,export_normals=True)
            compact(path)
            stats = inspect(path,dims)
            manifest['assets'].setdefault(name,{})[lod] = stats
            print('BUILT',short,lod,stats['bytes'],stats['triangles'])
            # Store a separated gallery, keeping exported pivots local.
            root.location = ((i%4)*2.4,(i//4)*2.6,0)
            if filename=='wizard_table_stage':
                root.location = (0,i*10,0)
            if lod=='low':
                root.location.y -= 42 if filename=='wizard_table_stage' else 9
    # In the .blend preview, reproduce glTF baseColorFactor * COLOR_0.
    for mat in bpy.data.materials:
        tree = mat.node_tree
        if not tree or mat.name not in SWATCHES:
            continue
        attr = tree.nodes.new('ShaderNodeVertexColor')
        attr.layer_name = 'AO'
        attr.location = (-650,280)
        mix = tree.nodes.new('ShaderNodeMixRGB')
        mix.location = (-380,300)
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1
        mix.inputs[1].default_value = mat.diffuse_color
        tree.links.new(attr.outputs[0],mix.inputs[2])
        tree.links.new(mix.outputs[0],tree.nodes['Principled BSDF'].inputs['Base Color'])
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTERS/(filename+'.blend')),compress=True)

def main():
    assert bpy.app.version == (5,3,0), 'Use Blender 5.3.0'
    manifest = dict(version=6,lods=['high','low'],assets={})
    for folder in [MASTERS,OUT/'high',OUT/'low']:
        folder.mkdir(parents=True,exist_ok=True)
    master('wizard_table_stage',table_stage.ASSETS,manifest)
    master('wizard_props',{**hero_props.ASSETS,**ambient_props.ASSETS},manifest)
    master('wizard_figurines',figurines.ASSETS,manifest)
    sums = {v['file']:v['sha256'] for asset in manifest['assets'].values() for v in asset.values()}
    manifest['bundle_hash'] = hashlib.sha256(''.join(f'{sums[p]}  {p}\n' for p in sorted(sums)).encode()).hexdigest()
    for file,obj in [('manifest',manifest),('checksums',sums)]:
        (OUT/(file+'.json')).write_text(json.dumps(obj,indent=2)+'\n')

if __name__=='__main__':
    main()
