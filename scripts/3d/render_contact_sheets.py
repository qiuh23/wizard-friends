"""Headless CPU review of the shipped GLBs. Run from repo root after build_all.py."""
import sys, json, subprocess, tempfile
from pathlib import Path
sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import *

def load(asset,lod='high',position=(0,0,0),yaw=0):
    bpy.ops.import_scene.gltf(filepath=str(OUT/lod/('wizard_'+asset+'.glb')))
    root = next(o for o in bpy.context.selected_objects if not o.parent)
    root.location = position
    root.rotation_euler.z = yaw

def light(name,c,location,power,size,color):
    lamp = bpy.data.lights.new(name,'AREA')
    lamp.color = color
    lamp.energy = power
    lamp.shape = 'DISK'
    lamp.size = size
    obj = bpy.data.objects.new(name,lamp)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (c-location).to_track_quat('-Z','Y').to_euler()

def render(path,asset,w,h,az,alt,lod='high',focus=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.resolution_x,scene.render.resolution_y = w,h
    scene.render.resolution_percentage = 100
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Midnight')
    scene.world.color = (.21,.25,.33)
    if asset=='stage':
        load('table_carved_frame')
        load('table_felt',position=(0,0,.7175))
        load('table_rune_inlay',position=(0,0,.747))
        for i,(x,y) in enumerate([(-1,-1),(1,-1),(1,1),(-1,1)]):
            load('table_corner_plate',position=(x*5.91,y*3.82,.726),yaw=i*pi/2)
    elif asset=='stack':
        for i in range(4):
            load('trick_token',position=(-.091,.03,i*.055),yaw=.31*i)
        load('trick_token',position=(.146,-.146,0))
    else:
        load(asset,lod)
    bpy.context.view_layer.update()
    verts = [o.matrix_world@p.co for o in scene.objects if o.type=='MESH' for p in o.data.vertices]
    az,alt = az*pi/180,alt*pi/180
    direction = V((sin(az)*cos(alt),-cos(az)*cos(alt),sin(alt)))
    q = (-direction).to_track_quat('-Z','Y')
    projected = [q.inverted()@v for v in verts]
    lo,hi = [V(f(p[i] for p in projected) for i in range(3)) for f in [min,max]]
    center = q@((lo+hi)*.5)
    span = max((hi.x-lo.x)/w,(hi.y-lo.y)/h)*max(w,h)*1.15
    if focus:
        center,span = V(focus[:3]),focus[3]
    bpy.ops.object.camera_add(location=center+direction*span*4)
    camera = scene.camera = bpy.context.object
    camera.rotation_euler = q.to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = span
    camera.data.clip_end = 100*span
    bpy.ops.mesh.primitive_plane_add(size=span*80,location=(0,0,-.0004))
    mat = bpy.data.materials.new('Slate')
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.012,.019,.031,1)
    mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .81
    bpy.context.object.data.materials.append(mat)
    for name,local,power,size,color in [
            ('Honey',(-.82,.92,.74),35,1,(1,.739,.47)),
            ('Ice',(.48,.76,-.76),50,.72,(.44,.69,1)),
            ('Bounce',(.63,.1,.81),13,.77,(1,.83,.68))]:
        light(name,center,center+(q@V(local))*span,power*span**2,span*size,color)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)

# Sharp is already a repository dependency. Typeset labels outside the image windows.
COMPOSE = """
const sharp=require('sharp'), data=JSON.parse(require('fs').readFileSync(0,'utf8'))
const {width,height,title,tiles,out}=data
let layers=[], labels=''
for (const {file,x,y,w,h,label} of tiles) {
 layers.push({input:file,left:x,top:y})
 labels+='<text x="'+(x+12)+'" y="'+(y+h+31)+'" font-size="22" letter-spacing="2">'+label+'</text>'
}
layers.push({input:Buffer.from('<svg width="'+width+'" height="'+height+'" xmlns="http://www.w3.org/2000/svg"><g fill="#e7cb94" font-family="Georgia,serif"><text x="38" y="57" font-size="34" letter-spacing="5">'+title+'</text>'+labels+'</g><path d="M36 78H'+(width-36)+'" stroke="#826534"/></svg>'),left:0,top:0})
sharp({create:{width,height,channels:3,background:'#090f17'}}).composite(layers).png().toFile(out).catch(e=>{console.error(e);process.exitCode=1})
"""

def sheet(name,title,columns,rows,w,h,items):
    tiles = []
    with tempfile.TemporaryDirectory(dir=REVIEW) as scratch:
        index = 0
        for asset,label,az,alt,wide,lod,focus in items:
            file = str(Path(scratch)/f'{index}.png')
            x,y = 32+(index%columns)*(w+12),96+(index//columns)*(h+56)
            width = wide*(w+12)-12
            render(file,asset,width,h,az,alt,lod,focus)
            tiles.append(dict(x=x,y=y,file=file,w=width,h=h,label=label))
            index += wide
        data = dict(width=52+columns*(w+12),height=119+rows*(h+56),tiles=tiles,
                    title=title,out=str(REVIEW/f'sheet_{name}.png'))
        subprocess.run(['node','-e',COMPOSE],cwd=ROOT,input=json.dumps(data),text=True,check=True)

def tile(asset,label,az,alt,wide=1,lod='high',focus=None):
    return (asset,label,az,alt,wide,lod,focus)

def main():
    REVIEW.mkdir(exist_ok=True,parents=True)
    wanted = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['stage','props','figurines']
    if 'stage' in wanted:
        sheet('stage_hero','I    /    THE CELESTIAL TABLE',3,3,720,568,[
            tile('stage','01   WALNUT  /  FELT  /  INLAY',14,44,2),
            tile('table_corner_plate','02   CORNER ARMOUR',-32,52),
            tile('orb_stand','03   CRYSTAL ORB',19,20),
            tile('card_casket','04   CARD CASKET',31,27),
            tile('open_tome','05   STAR ATLAS',-24,55),
            tile('astrolabe','06   ARMILLARY',30,19),
            tile('stage','07   CARVED APRON',-18,21,focus=(.05,-4,.42,3.45)),
            tile('stage','08   DIAL DETAIL',10,62,focus=(.52,-2.43,.75,2.4))])
    if 'props' in wanted:
        views = [('candle','CANDLE',24,12),('rune_lantern','LANTERN',-16,15),
                 ('potion_tray','APOTHECARY',20,32),('ink_quill','QUILL',-21,17),
                 ('scroll','STAR MAP',-36,54),('stack','TRICK COUNTERS',25,37)]
        sheet('props','II    /    INSTRUMENTS OF THE STUDY',4,3,532,554,[
            tile(asset,f'{i+1:02}   {label}   /   {suffix}',a,b)
            for i,(asset,label,az,alt) in enumerate(views)
            for suffix,a,b in [('A',az,alt),('B',az+124,alt+19)]])
    if 'figurines' in wanted:
        sheet('figurines','III    /    THE MAGUS AND THE FOOL',5,2,550,840,[
            tile('figurine_'+who,label,az,alt,lod=lod)
            for who in ['wizard','jester']
            for label,az,alt,lod in [('FRONT',0,6,'high'),('PROFILE',88,9,'high'),
             ('REVERSE',166,13,'high'),('THREE QUARTER   /   HIGH',-33,12,'high'),
             ('THREE QUARTER   /   LOW',-33,12,'low')]])

if __name__=='__main__':
    main()
