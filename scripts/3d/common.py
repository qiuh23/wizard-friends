"""Studio geometry in Blender XYZ (front = -Y). All distances in game units."""
from math import cos, sin, pi, tau, atan2, sqrt
from pathlib import Path
import bpy
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'public/assets/wizard-v6'
MASTERS = ROOT/'assets/blender'
REVIEW = ROOT/'var/3d-review'

# sRGB swatches, metallic, roughness, emission
SWATCHES = {
    'Walnut': ('3b2417',0,.43,0), 'Dark_wood': ('281810',0,.5,0),
    'Wood_recess': ('170d0a',0,.61,0), 'Felt_emerald': ('13382e',0,.94,0),
    'Thread_olive': ('97965c',0,.67,0), 'Antique_brass': ('b59049',.81,.36,0),
    'Brass_highlight': ('e6c486',.88,.24,0), 'Warm_wax': ('dec28c',0,.48,0),
    'Flame_emissive': ('ffac50',0,.3,4), 'Orb_jade': ('6ad8ff',.19,.14,.32),
    'Oxblood_leather': ('4a1d24',0,.41,0), 'Ivory_pages': ('e6d8bd',0,.74,0),
    'Arcane_ink': ('17202b',.15,.24,0), 'Bottle_emerald': ('119771',.28,.16,.055),
    'Bottle_amethyst': ('904aa8',.27,.14,.04), 'Bottle_amber': ('db6821',.26,.16,.05),
    'Staff_crystal': ('6ad8ff',.24,.14,.42), 'Wizard_robe': ('4c62b5',0,.55,0),
    'Wizard_cloak_trim': ('c8a557',.43,.4,0), 'Jester_plum': ('8c477c',.04,.38,0),
    'Jester_teal': ('3f9b8d',.04,.38,0), 'Jester_gold_cloth': ('e0b75e',.22,.49,0),
    'Ivory_resin': ('f1d6b8',0,.4,0),
}
(W,D,R,F,T,B,G,WAX,FIRE,JADE,L,P,I,EM,AM,AB,CR,BLUE,TRIM,PLUM,TEAL,YELLOW,SKIN) = SWATCHES

def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    rgb, metal, rough, glow = SWATCHES[name]
    color = tuple((int(rgb[i:i+2],16)/255/1.055+.055/1.055)**2.4 for i in (0,2,4))+(1,)
    m = bpy.data.materials.new(name)
    m.diffuse_color = color
    m.metallic, m.roughness = metal, rough
    tree = m.node_tree
    bs = tree.nodes.get('Principled BSDF')
    for key,value in [('Base Color',color),('Metallic',metal),('Roughness',rough),
                      ('Emission Color',color),('Emission Strength',glow)]:
        bs.inputs[key].default_value = value
    return m

def angles(n, phase=0):
    return [phase+tau*i/n for i in range(n)]

def polar(a,r,z):
    return (cos(a)*r,sin(a)*r,z)

def lerp(a,b,t):
    return a+(b-a)*t

def arc(c,r,start,end,n):
    return [(c[0]+r*cos(a),c[1]+r*sin(a),c[2])
            for a in [lerp(start,end,i/n) for i in range(n+1)]]

def rect(w,d,r,n=1):
    return [(sx*(w/2-r)+r*cos(a),sy*(d/2-r)+r*sin(a))
            for k,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)])
            for a in [(k+i/n)*pi/2 for i in range(n+1)]]

def bake(points, faces, distance):
    """Cosine hemisphere visibility with distance falloff and signed one-ring curvature."""
    bvh = BVHTree.FromPolygons(points,faces)
    offsets = [(sqrt(t)*cos(i*2.39996),sqrt(t)*sin(i*2.39996),sqrt(1-t))
               for i in range(16) for t in [(i+.5)/16]]
    def shade(v,normal,neighbors,h):
        u = normal.orthogonal().normalized()
        w = normal.cross(u)
        start = v+normal*distance*.001
        occ = 0
        for x,y,z in offsets:
            hit = bvh.ray_cast(start,u*x+w*y+normal*z,distance)[3]
            if hit is not None:
                occ += (1-hit/distance)**.65
        k = sum(normal.dot((v-q).normalized()) for q in neighbors)/max(1,len(neighbors))
        return min(1,max(.21,.79+.13*h+min(.13,k*.48)-.64*occ/len(offsets)))
    return shade

class Sculpt:
    """A vertex pool per asset. Each named part gets its own transform at export."""
    def __init__(self,low):
        self.low = low
        self.points, self.faces, self.info = [], [], []
        self.pivots = {'Body':(0,0,0)}
        self.part = 'Body'

    def n(self,high,low):
        return low if self.low else high

    def group(self,name='Body',pivot=(0,0,0)):
        self.part = name
        self.pivots[name] = pivot

    def row(self,points):
        start = len(self.points)
        self.points.extend(map(V,points))
        return list(range(start,len(self.points)))

    def face(self,m,ids,smooth=True):
        self.faces.append(ids)
        self.info.append((self.part,m,smooth))

    def loft(self,m,rows,caps=True,loop=False,smooth=True):
        rings = [self.row(r) for r in rows]
        if caps:
            self.face(m[0] if isinstance(m,list) else m,rings[0][::-1],False)
            self.face(m[-1] if isinstance(m,list) else m,rings[-1],False)
        for i,(a,b) in enumerate(zip(rings,rings[1:]+rings[:int(loop)])):
            for j in range(len(a)):
                mat = m[i] if isinstance(m,list) else m
                self.face(mat,[a[j-1],a[j],b[j],b[j-1]],smooth)

    def lathe(self,m,profile,n=None,c=(0,0),loop=False,phase=0,smooth=True):
        self.loft(m,[[(c[0]+r*cos(a),c[1]+r*sin(a),z) for a in angles(n or self.n(32,16),phase)]
                     for r,z in profile],not loop,loop,smooth)

    def ball(self,m,c,r,n=None,k=None):
        n = n or self.n(10,6)
        k = k or self.n(6,4)
        if self.low and n<=8 and k<=4:
            n,k = min(6,n),3
        x,y,z = c
        rx,ry,rz = r if isinstance(r,tuple) else (r,r,r)
        rows = [[(x+rx*cos(t)*cos(a),y+ry*cos(t)*sin(a),z+rz*sin(t))
                 for a in angles(n)] for t in [pi*(i/k-.5) for i in range(1,k)]]
        rings = [self.row(row) for row in rows]
        bot,top = self.row([(x,y,z-rz),(x,y,z+rz)])
        for j in range(n):
            self.face(m,[bot,rings[0][j],rings[0][j-1]])
            for a,b in zip(rings,rings[1:]):
                self.face(m,[a[j-1],a[j],b[j],b[j-1]])
            self.face(m,[rings[-1][j-1],rings[-1][j],top])

    def tube(self,m,path,r,n=None,loop=False):
        pts = list(map(V,path))
        rows = []
        u = None
        for i,p in enumerate(pts):
            a = pts[i-1] if loop or i else p
            b = pts[(i+1)%len(pts)] if loop or i+1<len(pts) else p
            axis = (b-a).normalized()
            u = axis.orthogonal().normalized() if u is None else (u-axis*axis.dot(u)).normalized()
            v = axis.cross(u)
            radius = r[i] if isinstance(r,list) else r
            rows.append([p+radius*(u*cos(t)+v*sin(t)) for t in angles(n or self.n(6,4))])
        self.loft(m,rows,not loop,loop)

    def ring(self,m,c,r,t,n=None,axis=(0,0,1),sides=None):
        normal = V(axis).normalized()
        u = normal.orthogonal().normalized()
        v = normal.cross(u)
        self.tube(m,[V(c)+r*(u*cos(a)+v*sin(a)) for a in angles(n or self.n(36,20))],t,sides,True)

    def box(self,m,c,size,b=.01,turn=0):
        x,y,z = c
        w,d,h = size
        b = min(b,min(w,d,h)*.42)
        profile = [(b,-h/2),(0,-h/2+b),(0,h/2-b),(b,h/2)]
        if self.low:
            profile = profile[1:]
            profile[0] = (0,-h/2)
        self.loft(m,[[(x+u*cos(turn)-v*sin(turn),y+v*cos(turn)+u*sin(turn),z+t)
                      for u,v in rect(w-2*s,d-2*s,1.4*b-s,self.n(2,1))] for s,t in profile],smooth=False)

    def gem(self,m,c,r,h,points=4,ratio=.38,turn=0,front=False):
        """Faceted raised star or lozenge."""
        x,y,z = c
        rx,ry = r if isinstance(r,tuple) else (r,r)
        rim = []
        for i,a in enumerate(angles(points*2,turn)):
            f = ratio if i%2 else 1
            u,v = rx*f*cos(a),ry*f*sin(a)
            rim.append((x+u,y,z+v) if front else (x+u,y+v,z))
        ids = self.row(rim)
        tip = self.row([(x,y-h,z) if front else (x,y,z+h)])[0]
        for i in range(len(ids)):
            self.face(m,[ids[i-1],ids[i],tip],False)

    def finish(self,name,dims,collection):
        # Map the sculpture and its animation origins together, preserving the stage datum.
        lo,hi = [V(fn(p[i] for p in self.points) for i in range(3)) for fn in (min,max)]
        origin = V(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z))
        scale = V(d/(hi-lo)[i] for i,d in enumerate((dims[0],dims[2],dims[1])))
        def fit(p):
            return (V(p)-origin)*scale
        pts = list(map(fit,self.points))
        shade = bake(pts,self.faces,min(.22,max(dims)*.135))
        root = bpy.data.objects.new(name,None)
        collection.objects.link(root)
        for part,pivot in self.pivots.items():
            records = [(f,m,s) for f,(p,m,s) in zip(self.faces,self.info) if p==part]
            ids = sorted({i for f,_,_ in records for i in f})
            index = {k:i for i,k in enumerate(ids)}
            center = fit(pivot) if part!='Body' else V()
            mesh = bpy.data.meshes.new(part)
            mesh.from_pydata([pts[i]-center for i in ids],[],[[index[i] for i in f] for f,_,_ in records])
            mats = list(dict.fromkeys(m for _,m,_ in records))
            for m in mats:
                mesh.materials.append(material(m))
            mesh.update()
            uv = mesh.uv_layers.new(name='UVMap')
            # Box projection with shared scale per face axis. Adjacent planar panels
            # and the crowned felt share coordinates, including across material seams.
            for face,(_,m,smooth) in zip(mesh.polygons,records):
                face.material_index = mats.index(m)
                face.use_smooth = smooth
                axis = max(range(3),key=lambda i:abs(face.normal[i]))
                if m not in (W,D,R,F,P):
                    axis = 2
                for j in face.loop_indices:
                    p = pts[ids[mesh.loops[j].vertex_index]]
                    x,y,z = p.x/dims[0]+.5,p.y/dims[2]+.5,p.z/dims[1]
                    uv.data[j].uv = ((y,z),(x,z),(x,y))[axis]
            mesh.update()
            adj = [[] for _ in ids]
            for edge in mesh.edges:
                a,b = edge.vertices
                adj[a].append(pts[ids[b]])
                adj[b].append(pts[ids[a]])
            col = mesh.color_attributes.new(name='AO',type='BYTE_COLOR',domain='POINT')
            for i,v in enumerate(mesh.vertices):
                p = pts[ids[i]]
                value = shade(p,v.normal,adj[i],p.z/dims[1])
                tint = (1,1,1)
                if part in ('Orb','StaffCrystal'):
                    # A blue-depth gradient and pale horizon under the polished surface.
                    f = (v.co.z/.34 if part=='Orb' else v.co.z/.085)
                    glint = max(0,1-abs(f+.4)*1.7)
                    tint = (.18+.61*glint,.21+.63*glint,.68+.28*glint)
                col.data[i].color = tuple(value*c for c in tint)+(1,)
            ob = bpy.data.objects.new(part,mesh)
            collection.objects.link(ob)
            ob.parent = root
            ob.location = center
        return root
