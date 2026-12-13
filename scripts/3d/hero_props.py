"""Openwork brasswork, lacquered cabinetry and an illustrated vellum atlas."""
from common import *

def orb(s):
    s.lathe([B,G,B,D,B,G,B,B,G,B,B,G,B,B],
            [(.53,0),(.59,.022),(.6,.044),(.56,.071),(.52,.076),(.51,.094),(.47,.102),
             (.39,.103),(.27,.13),(.19,.16),(.155,.226),(.19,.25),(.21,.269),
             (.274,.315),(.241,.347)],s.n(48,24))
    for a in angles(12):
        s.gem(G,polar(a,.442,.105),.04,.008)
    for a in angles(3,pi/2):
        def pt(r,t,z):
            return (r*cos(a)-t*sin(a),r*sin(a)+t*cos(a),z)
        # Two branches form an open crescent with the claws curling back over the globe.
        path = [(.49,.09),(.46,.138),(.389,.165),(.342,.26),(.306,.32),
                (.344,.375),(.396,.432),(.405,.51),(.378,.571),(.345,.602)]
        s.tube(B,[pt(r,0,z) for r,z in path],[.04,.055,.043,.034,.046,.037,.039,.032,.02,.005],
               s.n(10,6))
        s.tube(G,[pt(r+.031,0,z) for r,z in path[1:-1]],.009)
        for k in (-1,1):
            s.tube(B,[pt(r,k*t,z) for r,t,z in [(.18,.187,.157),(.248,.16,.19),
                    (.31,.112,.255),(.34,.07,.355),(.39,.016,.44)]],[.038,.021,.014,.024,.031])
        s.ball(G,pt(.43,0,.458),.033)
        s.ball(EM,pt(.448,0,.458),.021,8,4)
        s.tube(G,[pt(.354,.073*cos(t),.277+.073*sin(t)) for t in angles(s.n(20,10))],.009,4,True)
        star = s.row([pt(.362,r*cos(t),.277+r*sin(t))
                      for j,t in enumerate(angles(10,pi/2)) for r in [.071 if j%2==0 else .032]])
        tip = s.row([pt(.383,0,.277)])[0]
        for j in range(10):
            s.face(G,[star[j-1],star[j],tip],False)
    s.group('Orb',(0,0,.645))
    s.ball(JADE,(0,0,.645),.34,s.n(40,20),s.n(24,12))

def casket(s):
    s.box(W,(0,0,.313),(1,1.44,.59),.049)
    s.box(D,(0,0,.065),(1.06,1.51,.13),.034)
    s.box(B,(0,0,.117),(1.057,1.491,.035),.011)
    s.box(B,(0,0,.54),(1.038,1.49,.06),.015)
    s.box(L,(0,0,.59),(1.018,1.475,.088),.022)
    for i in range(s.n(5,3)):
        z = .65+i*.14/s.n(5,3)
        s.box(P,(0,-.02,z),(.9,1.34,.135/s.n(5,3)),.007)
    s.box(I,(0,-.02,.79),(.895,1.34,.02),.007)
    for x in (-.337,.337):
        s.gem(G,(x,-.6,.801),.082,.005,6,.36)
    s.tube(G,[(x,y-.02,.801) for x,y in rect(.849,1.292,.035)],.004,4,True)
    # Hinge the lid along the rear; lid detail follows the same rotation.
    start = len(s.points)
    s.box(W,(0,0,.852),(1.05,1.5,.107),.033)
    s.box(L,(0,0,.904),(.9,1.33,.035),.014)
    for k in (-1,1):
        s.box(B,(k*.392,0,.905),(.079,1.484,.042),.013)
        for j in (-1,1):
            s.ball(G,(k*.392,j*.633,.928),.017,8,4)
    for r in (.221,.262):
        s.ring(B,(0,0,.921),r,.011)
    s.gem(G,(0,0,.923),(.3,.498),.024,8,.42)
    s.ball(EM,(0,0,.946),(.067,.067,.032))
    for v in s.points[start:]:
        v.z -= v.y*.071
    for k in (-1,1):
        s.tube(G,[(k*.24,.738,.667),(k*.43,.738,.667)],.045,s.n(12,7))
        for j in (-1,1):
            s.box(B,(k*.443,j*.693,.32),(.114,.08,.45),.017)
            for z in (.18,.47):
                s.ball(G,(k*.443,j*.739,z),.021,8,4)
        if not s.low:
            s.box(D,(k*.501,0,.329),(.018,1.112,.282),.008)
            s.tube(B,[(k*.513,u,v+.33) for u,v in rect(1.08,.25,.055,2)],.008,4,True)
            for j in range(5):
                s.ball(G,(k*.511,.187*(j-2),.33),.022,8,4)
        s.box(D,(k*.234,-.716,.332),(.298,.022,.292),.009)
        s.gem(B,(k*.234,-.73,.332),.113,.013,4,.52,front=True)
    s.box(B,(0,-.748,.539),(.121,.056,.324),.019)
    s.ring(G,(0,-.776,.423),.118,.021,axis=(0,1,0))
    s.ball(B,(0,-.761,.423),(.11,.034,.11))
    s.ball(I,(0,-.796,.45),.029,8,4)
    s.gem(I,(0,-.796,.403),(.018,.057),.01,2,1,front=True)

def chart(s,x,y,height,r):
    """Ecliptic, compass rose and a navigational constellation, bent with the sheet."""
    for radius,m in [(r,I),(.81*r,G)]:
        s.tube(m,[(x+radius*cos(a),y+radius*sin(a),height(x+radius*cos(a),y+radius*sin(a))+.003)
                  for a in angles(s.n(32,16))],.004,4,True)
    for a in angles(8):
        u,v = x+.9*r*cos(a),y+.9*r*sin(a)
        s.gem(G,(u,v,height(u,v)+.003),.022,.005)
    path = [(x+u*r,y+v*r,height(x+u*r,y+v*r)+.006)
            for u,v in [(-.66,.12),(-.29,.54),(.16,.34),(.51,-.23),(.17,-.51),(-.13,-.26),(-.29,.54)]]
    s.tube(I,path,.005,4)
    for p in path[:-1]:
        s.ball(G,p,.016,6,4)
    s.gem(I,(x,y,height(x,y)+.006),r*.39,.009,8,.32)

def tome(s):
    def height(x,y):
        return .113+.066*sin(pi*(abs(x)/.61)**.76)+.004*cos(4*y)
    for k in (-1,1):
        s.box(L,(k*.327,.068,.036),(.646,1.648,.072),.026)
        for j in (-1,1):
            s.box(B,(k*.582,.068+j*.748,.054),(.136,.146,.067),.019)
        s.box(G,(k*.613,.042,.069),(.073,.16,.029),.011)
        for layer in range(s.n(6,3)):
            f = (layer+1)/s.n(6,3)
            rows = []
            for i in range(s.n(16,10)+1):
                x = k*(.009+(.607-.024*f)*i/s.n(16,10))
                line = []
                for j in range(s.n(6,3)+1):
                    y = .065+(.78-.02*f)*(2*j/s.n(6,3)-1)
                    z = .062+f*(height(x,y)-.062)
                    line.append((x,y,z))
                rows.append(s.row(line))
            for a,b in zip(rows,rows[1:]):
                for j in range(len(a)-1):
                    face = [a[j],b[j],b[j+1],a[j+1]]
                    s.face(P,face[::k])
            # Fan out the fore edge and the exposed signatures.
            border = [r[0] for r in rows]+rows[-1][1:]+[r[-1] for r in rows[-2::-1]]
            bottom = s.row([(s.points[i].x,s.points[i].y,s.points[i].z-.115/s.n(6,3)) for i in border])
            for j in range(1,len(border)):
                s.face(P,[bottom[j-1],bottom[j],border[j],border[j-1]][::k],False)
        if k==1:
            chart(s,.302,.198,height,.21)
        else:
            # The facing plate shows the lunar phases and planetary orbits.
            for r in (.084,.143,.207):
                s.tube(I,[(x,y,height(x,y)+.003) for t in angles(s.n(30,16))
                          for x,y in [(-.302+r*cos(t),.198+r*sin(t))]],.004,4,True)
            for j,t in enumerate(angles(8)):
                x,y = -.302+.171*cos(t),.198+.171*sin(t)
                s.ball(G if j%2 else I,(x,y,height(x,y)+.004),(.021,.021,.006),8,4)
            s.gem(G,(-.302,.198,height(-.302,.198)+.005),.091,.006,12,.55)
        for j in range(6):
            y = -.178-.061*j
            path = [(.102*k+.062*k*i,y,height(.102*k+.062*k*i,y)+.003) for i in range(5+j%3)]
            s.tube(G if j==0 else I,path,.004,3)
        for y in (.57,-.567):
            s.gem(G,(.3*k,y,height(.3*k,y)+.003),(.092,.042),.006)
    s.tube(L,[(0,-.78,.06),(0,.908,.06)],.06,12)
    for y in (-.67,-.37,.35,.72):
        s.tube(B,[(0,y,.061),(0,y+.06,.061)],.062,10)
    s.tube(L,[(.013,.68,.139),(.017,-.49,.137),(.019,-.69,.129),
              (.024,-.769,.103),(.066,-.837,.039),(.105,-.892,.013)],.019,5)

def astrolabe(s):
    s.lathe([D,W,B,G,W,B,B,G,B,B],[(.356,0),(.409,.024),(.398,.071),(.413,.086),
            (.395,.111),(.324,.128),(.163,.143),(.094,.172),(.086,.22),(.132,.244),(.056,.278)])
    s.ring(G,(0,0,.13),.308,.011)
    for a in angles(16):
        s.gem(B,polar(a,.257,.134),.039,.01)
    c = (0,0,.64)
    s.group('AstrolabeRings',c)
    for i,(r,axis) in enumerate([(.446,(0,1,0)),(.4,(1,.2,0)),(.364,(.35,-.42,1)),(.302,(-.6,1,.44))]):
        normal = V(axis).normalized()
        u = normal.orthogonal().normalized()
        v = normal.cross(u)
        rows = []
        for a in angles(s.n(64,26)):
            radial = u*cos(a)+v*sin(a)
            rows.append([V(c)+radial*(r+x)+normal*y for x,y in
                         [(-.013,-.017),(-.013,.017),(.013,.017),(.013,-.017)]])
        s.loft(B if i!=2 else G,rows,False,True,False)
        if i in (0,2):
            for j,a in enumerate(angles(s.n(48,16))):
                radial = u*cos(a)+v*sin(a)
                s.tube(G if i==0 else I,[V(c)+radial*d-normal*.017 for d in
                        (r-.012,r+(.012 if j%3==0 else .002))],.003,3)
    s.tube(G,[(0,0,.196),(0,0,1.098)],.012)
    s.ball(G,(0,0,1.084),.036)
    s.tube(G,arc((.231,0,.64),.073,.4,5.89,s.n(14,8)),.016)
    s.group('AstrolabeCore',c)
    s.ball(CR,c,.122,s.n(16,10),s.n(10,6))
    for a in angles(12):
        s.tube(G,[polar(a,.11,.64),polar(a,.193 if cos(a*6)>0 else .157,.64)],[.027,.003],5)

ASSETS = {'orb_stand':((1.2,.985,1.2),orb),'card_casket':((1.06,.99,1.555),casket),
          'open_tome':((1.3,.192,1.8),tome),'astrolabe':((.92,1.12,.92),astrolabe)}
