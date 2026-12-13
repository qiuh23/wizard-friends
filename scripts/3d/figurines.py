"""Two painted character miniatures. Pose and costume are built around a shared scale."""
from common import *

def base(s):
    s.lathe([B,G,B,D,B,G,B],[(.236,0),(.257,.012),(.265,.033),(.249,.048),
            (.246,.061),(.257,.069),(.242,.084),(.219,.086)],s.n(48,24))
    for a in angles(16):
        s.gem(G,polar(a,.219,.087),.021,.006,4,.42,a)

def face(s,x,y,z,wise):
    s.ball(SKIN,(x,y,z),(.109,.098,.132),s.n(24,14),s.n(14,8))
    for k in (-1,1):
        s.ball(SKIN,(x+.105*k,y,z-.008),(.022,.018,.032))
        s.ball(I,(x+.043*k,y-.089,z+.012),(.014,.01,.019))
        s.ball(P,(x+.043*k-.004,y-.098,z+.019),.004,6,4)
        s.tube(P if wise else L,[(x+.017*k,y-.094,z+.037),(x+.047*k,y-.088,z+.05),
                       (x+.078*k,y-.07,z+.046)],[.009,.014,.004] if wise else [.003,.006,.002])
        if not wise:
            s.gem(PLUM,(x+.062*k,y-.081,z-.02),(.013,.018),.005,2,1,front=True)
    s.ball(SKIN,(x,y-.099,z-.013),(.018,.023,.023))
    if not wise:
        s.tube(L,[(x+u,y-.09+abs(u)*.23,z+v) for u,v in
                  [(-.042,-.04),(-.022,-.055),(.005,-.058),(.03,-.049),(.045,-.032)]],
               [.002,.006,.007,.006,.002])

def hand(s,c,up=False):
    x,y,z = c
    s.ball(SKIN,c,(.035,.032,.038))
    for i in range(3):
        if up:
            s.tube(SKIN,[(x+.013*i,y-.014,z+.005),(x+.023*i,y-.025,z+.039),
                         (x+.021*i,y-.03,z+.065-.01*i)],[.012,.011,.006])
        else:
            s.ball(SKIN,(x+.006,y-.019,z+.019-.018*i),(.031,.018,.012),8,4)
    s.ball(SKIN,(x-.021,y-.022,z+.012),(.014,.015,.023))

def wizard(s):
    base(s)
    n = s.n(48,20)
    def folds(r,z,d):
        return [(-.039+(r+d*cos(10*a+z*5))*cos(a),.024+(r+d*cos(10*a+z*5))*sin(a),
                 z+.008*sin(5*a+z*6)) for a in angles(n)]
    s.loft([TRIM,G,BLUE,TRIM,BLUE,BLUE,BLUE,BLUE,BLUE], [folds(*row) for row in [
           (.183,.087,.014),(.187,.107,.02),(.181,.124,.02),(.177,.143,.019),(.174,.153,.019),
           (.146,.228,.016),(.107,.372,.009),(.092,.442,.008),(.128,.542,.007),(.074,.588,.006)]])
    s.lathe([TRIM,L,G],[(.104,.386),(.106,.398),(.101,.427),(.1,.435)],s.n(24,12),(-.039,.024))
    # Paired embroidered stole panels with braided edges follow the bell of the robe.
    for k in (-1,1):
        path = [(-.039+k*x,y,z) for x,y,z in [(.077,-.077,.565),(.045,-.096,.476),
                (.036,-.08,.39),(.048,-.107,.297),(.066,-.148,.19),(.083,-.159,.114)]]
        s.tube(TRIM,path,.021,s.n(8,5))
        s.tube(G,[(x,y-.019,z) for x,y,z in path],.004,4)
    for t in (.185,.27,.346):
        y = -.145+.35*(t-.185)
        s.ball(TRIM,(-.039,y+.012,t),.018,8,4)
        s.gem(G,(-.039,y-.005,t),.023,.008,front=True)
    for k in (-1,1):
        x = -.039+k*.152
        grip = (.211,-.123,.492) if k==1 else (-.214,-.135,.547)
        elbow = (x,.002,.411 if k==1 else .438)
        cuff = (grip[0]-.023*k,grip[1]+.039,grip[2]-.029)
        s.tube([BLUE,BLUE,BLUE,TRIM,G],[(-.039+k*.072,.014,.526),(x,.012,.505),elbow,
             cuff,V(cuff).lerp(V(grip),.19),V(cuff).lerp(V(grip),.37)],[.063,.076,.063,.081,.08,.053],s.n(16,8))
        hand(s,grip,k<0)
    # Mantle falls lower in back.
    s.loft([TRIM,BLUE,BLUE,TRIM],[[(-.039+r*cos(a),.017+.78*r*sin(a),z-d*sin(a)+.007*cos(8*a))
            for a in angles(n)] for r,z,d in [(.202,.479,.059),(.2,.501,.063),
            (.162,.558,.021),(.097,.596,0),(.088,.604,0)]])
    s.ball(G,(-.145,-.12,.538),.034)
    s.ball(EM,(-.145,-.138,.539),.022)
    face(s,-.039,-.028,.665,True)
    for i in range(-3,4):
        f = abs(i)/3
        x = -.039+.024*i
        s.tube(P,[(x,-.105+.023*f,.641),(x,-.124+.025*f,.6),(x+.014,-.154+.021*f,.557),
                  (x-.003,-.154,.502+.042*f),(x+.012,-.165,.444+.077*f)],
               [.023,.032,.025,.017,.002],s.n(9,5))
    for k in (-1,1):
        s.tube(SKIN,[(-.039,-.143,.636),(-.039+k*.041,-.149,.628),(-.039+k*.073,-.129,.602),
                     (-.039+k*.091,-.12,.614)],[.012,.022,.014,.002])
        s.tube(P,[(-.039+k*.089,.011,.709),(-.039+k*.1,.013,.656),(-.039+k*.119,.019,.59),
                  (-.039+k*.118,-.031,.546)],[.031,.038,.025,.004])
    # Rippling brim with a wired gold edge and bent, folded crown.
    s.loft([BLUE,TRIM,BLUE,BLUE],[[(-.039+r*cos(a),.012+r*sin(a),z+.021*sin(2*a)+.027*cos(a))
             for a in angles(n)] for r,z in [(.117,.742),(.221,.736),(.225,.75),(.116,.763)]],False,True)
    s.loft([BLUE,TRIM,TRIM,G,BLUE,BLUE,BLUE,BLUE,BLUE,BLUE],
           [[(x+r*cos(a),y+r*sin(a),z+.009*cos(a*3)) for a in angles(s.n(28,12))]
            for x,y,z,r in [(-.039,.008,.735,.15),(-.039,.008,.768,.144),(-.039,.008,.789,.135),
            (-.04,.008,.811,.133),(-.04,.008,.819,.132),(-.049,.016,.884,.103),
            (-.035,.021,.923,.088),(-.055,.028,.953,.082),(-.112,.032,1.039,.058),
            (-.166,.033,1.083,.031),(-.214,.033,1.078,.005)]])
    for a in angles(9):
        s.ball(G,(-.039+.14*cos(a),.008+.14*sin(a),.794),.012,8,4)
    s.gem(G,(-.039,-.139,.802),.052,.008,5,.42,pi/2,True)
    # Lay the enamel star along the taper of the crown.
    start = len(s.points)
    s.gem(TRIM,(-.062,-.088,.889),.034,.008,5,.45,pi/2,True)
    for p in s.points[start:]:
        p.y += .45*(p.z-.889)
    s.ball(G,(-.212,.033,1.072),.019)
    path = [(.184,-.105,.086),(.188,-.118,.225),(.214,-.113,.33),(.209,-.116,.49),
            (.217,-.122,.635),(.2,-.12,.704),(.221,-.12,.762)]
    s.tube(D,path,[.014,.017,.015,.019,.016,.023,.019],s.n(10,6))
    for z in (.536,.56,.727):
        s.tube(G,[(.213,-.12,z),(.213,-.12,z+.011)],.022)
    s.tube(B,[(.222+r*cos(t),-.12+r*sin(t),.74+.01*t)
              for t in [i*3*pi/s.n(27,14) for i in range(s.n(27,14)+1)]
              for r in [.018+.004*t]],.009)
    s.group('StaffCrystal',(.222,-.12,.836))
    s.lathe(CR,[(.009,.763),(.049,.831),(.038,.866),(.002,.938)],7,(.222,-.12),smooth=False)

def jester(s):
    base(s)
    for k,m in [(-1,PLUM),(1,TEAL)]:
        foot = (.103*k,-.094 if k<0 else .092,.124)
        ankle = V(foot)+V((0,.026,.03))
        knee = (.128*k,-.107 if k<0 else .007,.275)
        s.tube(m,[ankle,knee,(.032+.061*k,0,.422)],[.032,.049,.062],s.n(16,8))
        s.ball(D,foot,(.053,.079,.046))
        s.tube(m,[foot,(.127*k,foot[1]-.062,.122),(.156*k,foot[1]-.089,.15),
                 (.158*k,foot[1]-.098,.178)],[.045,.037,.021,.005])
        s.ball(G,(.158*k,foot[1]-.098,.178),.014)
        s.tube(YELLOW,[ankle,ankle.lerp(V(knee),.23)],.044,s.n(12,7))
    n = s.n(32,16)
    rows = [s.row([(x+r*cos(a),y+r*.83*sin(a),z+d*cos(8*a)) for a in angles(n)])
            for x,y,z,r,d in [(.035,0,.369,.146,.027),(.035,0,.389,.14,.025),(.034,0,.44,.093,0),
            (.026,-.008,.484,.091,0),(-.003,-.031,.558,.12,0),(-.031,-.038,.611,.131,0),
            (-.037,-.044,.643,.079,0)]]
    for i,(u,v) in enumerate(zip(rows,rows[1:])):
        for j in range(n):
            mat = (TEAL,PLUM)[(4*j//n+(i>=3))%2]
            s.face(YELLOW if i==0 else mat,[u[j-1],u[j],v[j],v[j-1]])
    s.lathe([G,L,G],[(.106,.446),(.103,.454),(.097,.478),(.1,.485)],s.n(24,12),(.029,-.005))
    for j in (-1,0,1):
        s.gem(YELLOW,(.003+.055*j,-.136+.016*abs(j),.559),(.027,.046),.008,2,1,front=True)
    s.gem(G,(.027,-.113,.465),.032,.009,4,.65,front=True)
    for k,m in [(-1,TEAL),(1,PLUM)]:
        elbow = (-.222,-.026,.501) if k<0 else (.178,.012,.594)
        wrist = (-.253,-.099,.643) if k<0 else (.263,.012,.701)
        s.tube([m,m,m,YELLOW,m,YELLOW],[(-.016+.073*k,-.034,.594),(-.016+.139*k,-.03,.579),
                elbow,V(elbow).lerp(V(wrist),.46),V(elbow).lerp(V(wrist),.53),
                V(elbow).lerp(V(wrist),.86),wrist],[.05,.069,.043,.038,.038,.057,.034],s.n(16,8))
        hand(s,wrist,True)
    bells = []
    for i,a in enumerate(angles(10)):
        def collar(t,r,z):
            return (-.041+r*cos(t),-.046+r*sin(t),z)
        tip = collar(a,.174,.568+.02*cos(3*a))
        points = [collar(a-.322,.086,.681),collar(a-.32,.148,.641),tip,
                  collar(a+.32,.148,.641),collar(a+.322,.086,.681)]
        s.face(PLUM if i%2 else TEAL,s.row(points),False)
        s.tube(YELLOW,points[1:4],.009,4)
        bells.append(tip)
    face(s,-.057,-.079,.754,False)
    s.ball(PLUM,(-.056,-.039,.811),(.133,.124,.109),s.n(22,12),s.n(12,6))
    s.ring(YELLOW,(-.056,-.052,.819),.124,.012)
    for i,(m,path) in enumerate([
          (PLUM,[(-.093,-.047,.854),(-.149,-.049,.909),(-.216,-.051,.938),(-.269,-.045,.911),(-.286,-.054,.858)]),
          (TEAL,[(-.042,-.016,.867),(-.023,.004,.957),(.012,.032,1.011),(.072,.062,1.024),(.128,.084,.982)]),
          (PLUM,[(.023,-.057,.854),(.107,-.065,.896),(.183,-.068,.886),(.219,-.072,.848),(.233,-.079,.801)])]):
        s.tube([m,m,m,YELLOW],path,[.079,.063,.042,.024,.01],s.n(16,8))
        bells.append(path[-1])
    s.gem(G,(-.056,-.159,.835),.032,.012,2,1,front=True)
    s.group('JesterBells',(-.044,-.042,.795))
    for i,c in enumerate(bells):
        r = .029 if i>=10 else .014
        x,y,z = c
        s.ball(G,(x,y,z-r*.65),r,s.n(12,7) if i>=10 else s.n(8,5),s.n(6,4))
        if i>=10:
            s.ring(G,(x,y,z-r*.85),r,.003,s.n(14,8),sides=4)

ASSETS = {'figurine_wizard':((.58,1.12,.53),wizard),'figurine_jester':((.62,1.06,.53),jester)}
