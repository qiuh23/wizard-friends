"""Walnut joinery, upholstery and chased astronomical inlays."""
from common import *

def frame(s):
    # Paired (half-width, height) samples travel from the underside round
    # the ogee, across the sunken channel and down the inner reveal.
    steps = [(6.29,0,D),(6.38,.044,W),(6.4,.09,B),(6.39,.12,D),
             (6.31,.17,W),(6.31,.43,R),(6.35,.46,B),(6.36,.49,W),
             (6.43,.53,D),(6.5,.61,W),(6.5,.68,W),(6.47,.72,B),
             (6.43,.735,W),(6.33,.7425,W),(6.28,.724,R),(6.27,.716,B),
             (6.22,.716,R),(6.21,.733,W),(6.16,.7425,W),(5.53,.7425,W),
             (5.48,.73,B),(5.44,.73,D),(5.42,.74,W),(5.28,.74,G),
             (5.24,.73,W),(5.175,.70,D),(5.175,0,D)]
    if s.low:
        steps = [v for i,v in enumerate(steps) if i not in (2,7,12,14,18,22)]
    s.loft([m for _,_,m in steps],
           [[(x,y,z) for x,y in rect(2*r,6.5+(r-5.175)*2.3/1.325,
                                      .045+(r-5.175)*.18,s.n(5,2))] for r,z,_ in steps],False,True)
    for side in range(4):
        a = side*pi/2
        length,depth = [(5.6,4.235),(3.6,6.31)][side%2]
        def local(x,y,z):
            return (x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),z)
        for j in range(3 if side%2 else 5):
            x = (j-(1 if side%2 else 2))*2.26
            for sign in (-1,1):
                # Tapered S volutes with a round terminal on the carved fascia.
                count = s.n(18,8)
                path = []
                for k in range(count+1):
                    t = k/count
                    u = .74*t
                    v = -.102*sin(2*pi*t)
                    if t>.56:
                        alpha = (t-.56)*13.5
                        radius = .116-.075*(t-.56)/.44
                        u = .526-radius*cos(alpha)
                        v = .037+radius*sin(alpha)
                    path.append(local(x+sign*u,-depth-.009,.3+v))
                s.tube(B,path,[.032-.019*k/count for k in range(count+1)],s.n(5,3))
                s.ball(G,path[-1],.027,6,4)
            s.ball(D,local(x,-depth,.3),(.126,.063,.129) if side%2==0 else (.063,.126,.129),8,4)
            s.ball(B,local(x,-depth-.056,.3),.067,8,4)
            s.gem(B,local(x,-depth+.55,.743),(.31,.125) if side%2==0 else (.125,.31),.002,4,.46)
        for t in (-.23,.23):
            s.ball(G,local(length+t,-depth+.45,.731),(.058,.058,.017),8,4)

def felt(s):
    # Concentric upholstery courses support a shallow crown.
    profile = [(1,0),(1,.014),(.998,.021),(.991,.024)]
    profile += [(1-i/s.n(24,12),.0275-.003*(1-i/s.n(24,12))**3)
                for i in range(1,s.n(24,12))]
    s.loft(F,[[(x,y,z) for x,y in rect(10.35*k,6.5*k,.075*k,s.n(5,3))]
              for k,z in profile])
    for offset in (.038,.072):
        s.tube(T,[(x,y,.024) for x,y in rect(10.35-2*offset,6.5-2*offset,.066,s.n(6,3))],
               .0035,s.n(5,3),True)
    for a in range(4):
        w,d = [(5,3.195),(3.1,5.119)][a%2]
        n = s.n(52,26) if a%2==0 else s.n(32,16)
        for i in range(n):
            x = w*((2*i+1)/n-1)
            y = d if a>=2 else -d
            s.gem(T,(y,x,.0245) if a%2 else (x,y,.0245),
                  (.006,.043) if a%2 else (.043,.006),.002,2,1)

def inlay(s):
    for r,w in [(2.789,.02),(2.666,.008),(2.57,.023),(2.32,.007)]:
        s.lathe([B,G,B,B],[(r+w,0),(r+w,.009),(r-w,.009),(r-w,0)],s.n(120,52),loop=True)
    for i,a in enumerate(angles(12)):
        s.gem(G,polar(a,2.567,.01),.22 if i%3==0 else .126,.008,4,.34,a)
        s.gem(B,polar(a,2.567,.015),.048,.003,4,.66,a)
        c = V(polar(a+pi/12,2.95,.006))
        s.tube(B,arc(c,.636,a+pi+pi/12-.84,a+pi+pi/12+.84,s.n(14,7)),.006,s.n(5,3))
        for j in range(s.n(10,5)):
            t = a+pi*j/(6*s.n(10,5))
            r = .049 if j==0 else .028
            p = V(polar(t,2.763-r,.003))
            u,v = V(polar(t,r,0)),V(polar(t+pi/2,.011,0))
            s.face(G if j==0 else B,s.row([p-u-v,p+u-v,p+u+v,p-u+v]),False)

def plate(s):
    outline = [(-.31,-.22),(-.22,-.31),(.26,-.31),(.31,-.23),(.225,-.154),
               (.08,-.13),(.015,-.025),(-.025,.015),(-.13,.08),(-.154,.225),
               (-.23,.31),(-.31,.26)]
    s.loft([B,G,B], [[(x*k,y*k,z) for x,y in outline] for k,z in
                     [(.96,0),(1,.009),(1,.03),(.965,.038)]],smooth=False)
    s.tube(I,[(x*.94,y*.94,.038) for x,y in outline],.006,4,True)
    for swap in (False,True):
        for i in range(2):
            pts = []
            for j in range(s.n(20,10)+1):
                t = j/s.n(20,10)
                r = .078-.061*t
                x,y = .105-.137*i+r*cos(t*8),-.211+r*sin(t*8)
                pts.append((y,x,.042) if swap else (x,y,.042))
            s.tube(G,pts,.01)
    s.gem(G,(-.155,-.155,.039),.107,.019,8,.42)
    for x,y in [(-.246,-.246),(.237,-.233),(-.233,.237),(-.155,-.155)]:
        s.ring(R,(x,y,.038),.031,.007,s.n(16,8))
        s.ball(G,(x,y,.037),(.029,.029,.026))

ASSETS = {
    'table_carved_frame': ((13,.7425,8.8),frame),
    'table_felt': ((10.35,.0275,6.5),felt),
    'table_rune_inlay': ((5.618,.018,5.618),inlay),
    'table_corner_plate': ((.62,.063,.62),plate),
}
