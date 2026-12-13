"""Keep Blender's EXT streams, repack expensive float UVs and raw RGBA16.
Uses only Blender 5.3's bundled meshoptimizer bridge. Buffer 1 is the
spec-required virtual fallback, never a second BIN chunk or external URI.
"""
import json, struct, re
from types import SimpleNamespace
import numpy as np

EXT = 'EXT_meshopt_compression'

def compact(path):
    from io_scene_gltf2.io.exp.meshopt import MeshoptEncoder
    from io_scene_gltf2.io.imp.gltf2_io_binary_meshopt import MeshoptDecoder
    raw = path.read_bytes()
    size = struct.unpack_from('<I',raw,12)[0]
    doc = json.loads(raw[20:20+size])
    for group in ('nodes','meshes'):
        for item in doc[group]:
            item['name'] = re.sub(r'\.\d{3}$','',item['name'])
    for kind in ['extensionsUsed','extensionsRequired']:
        doc[kind].append('KHR_mesh_quantization')
    views = doc['bufferViews']
    binary = raw[28+size:]
    proxy = SimpleNamespace(buffers={0:binary},data=SimpleNamespace(
        buffer_views=[SimpleNamespace(extensions=v.get('extensions')) for v in views]))
    settings = {'gltf_meshopt_extension':EXT}
    output = bytearray()
    virtual = 0
    for idx,view in enumerate(views):
        accessor = next(a for a in doc['accessors'] if a['bufferView']==idx)
        ext = view.get('extensions',{}).get(EXT)
        if ext:
            start = ext.get('byteOffset',0)
            chunk = binary[start:start+ext['byteLength']]
        else:
            start = view.get('byteOffset',0)
            chunk = binary[start:start+view['byteLength']]
        if 'max' in accessor and accessor['type']=='VEC3':
            positions = np.frombuffer(MeshoptDecoder.get_buffer_view(proxy,idx),'<f4').reshape(-1,3)
            accessor.update(min=positions.min(axis=0).tolist(),max=positions.max(axis=0).tolist())
        if accessor['type'] in ('VEC2','VEC4') or (accessor['type']=='VEC3' and 'max' not in accessor):
            values = MeshoptDecoder.get_buffer_view(proxy,idx) if ext else chunk
            if accessor['type']=='VEC2':
                uv = np.frombuffer(values,'<f4').reshape(-1,2)
                packed = np.rint(uv.clip(0,1)*65535).astype('<u2')
                accessor['componentType'] = 5123
            elif accessor['type']=='VEC4':
                rgba = np.frombuffer(values,'<u2').reshape(-1,4)
                packed = np.rint(rgba/257).astype('u1')
                accessor['componentType'] = 5121
            else:
                normals = np.frombuffer(values,'<f4').reshape(-1,3)
                packed = np.zeros((len(normals),4),dtype='i1')
                packed[:,:3] = np.rint(normals.clip(-1,1)*127)
                accessor['componentType'] = 5120
            chunk,_ = MeshoptEncoder.encode_attribute('PACKED',packed,4,settings)
            accessor['normalized'] = True
            ext = dict(buffer=0,byteStride=4,byteLength=len(chunk),count=len(packed),mode='ATTRIBUTES')
            view.update(byteLength=packed.nbytes,buffer=1,byteStride=4,extensions={EXT:ext})
        assert ext is not None
        ext['byteOffset'] = len(output)
        view['byteOffset'] = virtual
        virtual += (view['byteLength']+3)&~3
        output.extend(chunk)
        output.extend(bytes(-len(output)%4))
    doc['buffers'][0]['byteLength'] = len(output)
    doc['buffers'][1]['byteLength'] = virtual
    text = json.dumps(doc,separators=(',',':')).encode()
    text += b' '*(-len(text)%4)
    header = struct.pack('<4sIII4s',b'glTF',2,28+len(text)+len(output),len(text),b'JSON')
    path.write_bytes(header+text+struct.pack('<I4s',len(output),b'BIN\0')+output)
